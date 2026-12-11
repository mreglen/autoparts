from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.auth import get_current_user
from app.db.database import get_db
from app.models.autoservice_payment import AutoservicePayment
from app.models.autoservice_expense import AutoserviceExpense, AutoserviceExpenseArticle
from app.models.autoservice_payroll_accrual import AutoservicePayrollAccrual
from app.models.autoservice_service_employee import AutoserviceServiceEmployee
from app.models.repair_order import RepairOrder
from app.models.user import User
from app.schemas.autoservice_finance import (
    AutoserviceEmployeePayrollInfo,
    AutoserviceExpenseCreate,
    AutoserviceExpenseRow,
    AutoserviceExpenseUpdate,
    AutoserviceExpensesResponse,
    AutoserviceFinanceReceiptRow,
    AutoserviceFinanceReceiptsResponse,
    AutoserviceOrderEconomicsResponse,
    AutoserviceOrderEconomicsRow,
    AutoserviceOrderEconomicsSummary,
    AutoservicePaymentUpdate,
    AutoservicePayrollReportEmployeeRow,
    AutoservicePayrollReportResponse,
    RosskoSalesReportResponse,
    RosskoSalesReportRow,
    RosskoSalesReportSummary,
)
from app.schemas.autoservice_warehouse import (
    WarehouseStockReportResponse,
    WarehouseStockReportRow,
    WarehouseStockReportSummary,
)
from app.services.autoservice_expense_service import (
    autoservice_expense_row,
    expense_type_label,
    list_autoservice_expenses,
)
from app.services.autoservice_finance_expenses_xlsx import build_finance_expenses_workbook_bytes
from app.routers.autoservice_expense_articles import find_or_create_expense_article
from app.services.autoservice_finance_receipts_xlsx import build_finance_receipts_workbook_bytes
from app.services.autoservice_audit import log_autoservice, repair_order_label
from app.services.autoservice_order_economics import (
    OrderEconomicsFilters,
    build_order_economics_report,
)
from app.services.autoservice_order_economics_xlsx import build_order_economics_workbook_bytes
from app.services.autoservice_warehouse_stock_report import WarehouseStockReportFilters, build_warehouse_stock_report
from app.services.autoservice_warehouse_stock_report_xlsx import build_warehouse_stock_workbook_bytes
from app.services.autoservice_payment_service import (
    delete_autoservice_payment,
    list_finance_receipts,
    update_autoservice_payment,
)
from app.services.autoservice_payroll import compute_org_monthly_payroll
from app.services.autoservice_payroll_report_xlsx import build_payroll_report_workbook_bytes
from app.services.autoservice_rossko_sales_report import RosskoSalesReportFilters, build_rossko_sales_report
from app.services.autoservice_rossko_sales_report_xlsx import build_rossko_sales_workbook_bytes
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_FINANCE,
    AUTOSERVICE_PERMISSION_ORDERS,
    AUTOSERVICE_PERMISSION_REPORTS,
    require_any_autoservice_permission,
    require_autoservice_director,
    require_autoservice_permission,
    require_rossko_sales_report_access,
)

router = APIRouter(tags=["Autoservice finance"])

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
# Схема бинарного ответа нужна кодогену: без неё клиентский метод типизируется как unknown.
XLSX_RESPONSES = {200: {"content": {XLSX_MEDIA_TYPE: {}}, "description": "Файл Excel"}}


def _require_expense_employee(db: Session, org_id: str, employee_id: int) -> None:
    employee = (
        db.query(AutoserviceServiceEmployee.id)
        .filter(
            AutoserviceServiceEmployee.id == employee_id,
            AutoserviceServiceEmployee.organization_id == org_id,
            AutoserviceServiceEmployee.is_active == True,  # noqa: E712
        )
        .first()
    )
    if not employee:
        raise HTTPException(status_code=400, detail="Сотрудник не найден")


def _resolve_expense_article(
    db: Session,
    org_id: str,
    article_id: int | None,
    article_name: str | None,
) -> AutoserviceExpenseArticle | None:
    if article_id is not None:
        row = (
            db.query(AutoserviceExpenseArticle)
            .filter(
                AutoserviceExpenseArticle.id == article_id,
                AutoserviceExpenseArticle.organization_id == org_id,
            )
            .first()
        )
        if not row:
            raise HTTPException(status_code=400, detail="Статья расхода не найдена")
        return row
    return find_or_create_expense_article(db, org_id, article_name)


def _log_report_export(
    db: Session,
    current_user: User,
    org_id: str,
    report: str,
    period: str,
) -> None:
    log_autoservice(
        db,
        event_type="autoservice_report_exported",
        summary=f"Экспорт отчёта «{report}» ({period})",
        user=current_user,
        organization_id=org_id,
        entity_type="autoservice_report",
        details={"report": report, "period": period},
    )


@router.get(
    "/autoservice/finance/receipts",
    response_model=AutoserviceFinanceReceiptsResponse,
)
def get_autoservice_finance_receipts(
    date_from: date = Query(...),
    date_to: date = Query(...),
    limit: int | None = Query(None, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )
    return list_finance_receipts(
        db,
        org_id=org_id,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )


@router.patch(
    "/autoservice/finance/receipts/{payment_id}",
    response_model=AutoserviceFinanceReceiptRow,
)
def patch_autoservice_finance_receipt(
    payment_id: int,
    payload: AutoservicePaymentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_ORDERS,
    )
    row = update_autoservice_payment(
        db,
        org_id=org_id,
        payment_id=payment_id,
        paid_at=payload.paid_at,
        amount=payload.amount,
        method=payload.method,
    )
    db.commit()
    log_autoservice(
        db,
        event_type="finance_payment_updated",
        summary=(
            f"Изменено поступление №{row.sequential_number}: {row.method} {row.amount} ₽ "
            f"от {row.paid_at} по заказ-наряду №{row.repair_order_number}"
        ),
        user=current_user,
        organization_id=org_id,
        entity_type="autoservice_payment",
        entity_id=row.id,
        details={
            "paid_at": str(payload.paid_at) if payload.paid_at else None,
            "amount": str(payload.amount) if payload.amount is not None else None,
            "method": payload.method,
        },
    )
    return row


@router.delete(
    "/autoservice/finance/receipts/{payment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_autoservice_finance_receipt(
    payment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_ORDERS,
    )
    payment = (
        db.query(AutoservicePayment)
        .options(joinedload(AutoservicePayment.order).joinedload(RepairOrder.client))
        .filter(
            AutoservicePayment.id == payment_id,
            AutoservicePayment.organization_id == org_id,
        )
        .first()
    )
    label = (
        f"№{payment.sequential_number} ({payment.amount} ₽)"
        if payment
        else f"id {payment_id}"
    )
    order_label = repair_order_label(payment.order) if payment and payment.order else ""
    delete_autoservice_payment(
        db, org_id=org_id, payment_id=payment_id, user_id=current_user.id
    )
    db.commit()
    log_autoservice(
        db,
        event_type="finance_payment_cancelled",
        summary=f"Отменено поступление {label}"
        + (f" по заказ-наряду {order_label}" if order_label else ""),
        user=current_user,
        organization_id=org_id,
        entity_type="autoservice_payment",
        entity_id=payment_id,
    )


@router.get(
    "/autoservice/finance/receipts.xlsx",
    response_class=Response,
    responses=XLSX_RESPONSES,
)
def export_autoservice_finance_receipts_xlsx(
    date_from: date = Query(...),
    date_to: date = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )
    content = build_finance_receipts_workbook_bytes(db, org_id, date_from, date_to)
    _log_report_export(
        db, current_user, org_id, "Поступления", f"{date_from.isoformat()}—{date_to.isoformat()}"
    )
    filename = f"autoservice_payments_{date_from.isoformat()}_{date_to.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/autoservice/reports/payroll",
    response_model=AutoservicePayrollReportResponse,
)
def get_autoservice_payroll_report(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_director(db, current_user)
    data = compute_org_monthly_payroll(db, org_id, year, month)
    return AutoservicePayrollReportResponse(
        year=data["year"],
        month=data["month"],
        total=data["total"],
        total_paid=data["total_paid"],
        total_remaining=data["total_remaining"],
        employees=[AutoservicePayrollReportEmployeeRow.model_validate(row) for row in data["employees"]],
    )


@router.get(
    "/autoservice/reports/payroll.xlsx",
    response_class=Response,
    responses=XLSX_RESPONSES,
)
def export_autoservice_payroll_report_xlsx(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_director(db, current_user)
    content = build_payroll_report_workbook_bytes(db, org_id, year, month)
    _log_report_export(db, current_user, org_id, "Зарплата", f"{year}-{month:02d}")
    filename = f"payroll_{year}_{month:02d}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _economics_multi_values(values: list[str] | None) -> tuple[str, ...]:
    if not values:
        return ()
    result: list[str] = []
    for raw in values:
        for part in str(raw).split(","):
            part = part.strip()
            if part and part != "all" and part not in result:
                result.append(part)
    return tuple(result)


@router.get(
    "/autoservice/reports/order-economics",
    response_model=AutoserviceOrderEconomicsResponse,
)
def get_autoservice_order_economics_report(
    date_from: date = Query(...),
    date_to: date = Query(...),
    status: list[str] | None = Query(None, explode=True),
    payment: list[str] | None = Query(None, explode=True),
    work_zone_id: list[str] | None = Query(None, explode=True),
    q: str | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_REPORTS)
    filters = OrderEconomicsFilters(
        date_from=date_from,
        date_to=date_to,
        statuses=_economics_multi_values(status),
        payments=_economics_multi_values(payment),
        work_zone_ids=_economics_multi_values(work_zone_id),
        q=q,
    )
    data = build_order_economics_report(db, org_id, filters)
    return AutoserviceOrderEconomicsResponse(
        date_from=data["date_from"],
        date_to=data["date_to"],
        summary=AutoserviceOrderEconomicsSummary.model_validate(data["summary"]),
        items=[AutoserviceOrderEconomicsRow.model_validate(row) for row in data["items"]],
    )


@router.get(
    "/autoservice/reports/order-economics.xlsx",
    response_class=Response,
    responses=XLSX_RESPONSES,
)
def export_autoservice_order_economics_xlsx(
    date_from: date = Query(...),
    date_to: date = Query(...),
    status: list[str] | None = Query(None, explode=True),
    payment: list[str] | None = Query(None, explode=True),
    work_zone_id: list[str] | None = Query(None, explode=True),
    q: str | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_REPORTS)
    filters = OrderEconomicsFilters(
        date_from=date_from,
        date_to=date_to,
        statuses=_economics_multi_values(status),
        payments=_economics_multi_values(payment),
        work_zone_ids=_economics_multi_values(work_zone_id),
        q=q,
    )
    content = build_order_economics_workbook_bytes(db, org_id, filters)
    _log_report_export(
        db,
        current_user,
        org_id,
        "Экономика заказ-нарядов",
        f"{date_from.isoformat()}—{date_to.isoformat()}",
    )
    filename = f"order_economics_{date_from.isoformat()}_{date_to.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/autoservice/reports/warehouse-stock",
    response_model=WarehouseStockReportResponse,
)
def get_autoservice_warehouse_stock_report(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    q: str | None = Query(None),
    hide_zero: bool = Query(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_REPORTS)
    filters = WarehouseStockReportFilters(
        year=year,
        month=month,
        q=q,
        hide_zero=hide_zero,
    )
    data = build_warehouse_stock_report(db, org_id, filters)
    return WarehouseStockReportResponse(
        year=data["year"],
        month=data["month"],
        as_of=data["as_of"],
        is_current_month=data["is_current_month"],
        summary=WarehouseStockReportSummary.model_validate(data["summary"]),
        items=[WarehouseStockReportRow.model_validate(row) for row in data["items"]],
    )


@router.get(
    "/autoservice/reports/warehouse-stock.xlsx",
    response_class=Response,
    responses=XLSX_RESPONSES,
)
def export_autoservice_warehouse_stock_xlsx(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    q: str | None = Query(None),
    hide_zero: bool = Query(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_REPORTS)
    filters = WarehouseStockReportFilters(
        year=year,
        month=month,
        q=q,
        hide_zero=hide_zero,
    )
    content = build_warehouse_stock_workbook_bytes(db, org_id, filters)
    _log_report_export(db, current_user, org_id, "Остатки склада", f"{year}-{month:02d}")
    filename = f"warehouse_stock_{year}_{month:02d}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/autoservice/reports/rossko-sales",
    response_model=RosskoSalesReportResponse,
)
def get_autoservice_rossko_sales_report(
    date_from: date = Query(...),
    date_to: date = Query(...),
    q: str | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_rossko_sales_report_access(db, current_user)
    filters = RosskoSalesReportFilters(date_from=date_from, date_to=date_to, q=q)
    data = build_rossko_sales_report(db, org_id, filters)
    return RosskoSalesReportResponse(
        date_from=data["date_from"],
        date_to=data["date_to"],
        summary=RosskoSalesReportSummary.model_validate(data["summary"]),
        items=[RosskoSalesReportRow.model_validate(row) for row in data["items"]],
    )


@router.get(
    "/autoservice/reports/rossko-sales.xlsx",
    response_class=Response,
    responses=XLSX_RESPONSES,
)
def export_autoservice_rossko_sales_xlsx(
    date_from: date = Query(...),
    date_to: date = Query(...),
    q: str | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_rossko_sales_report_access(db, current_user)
    filters = RosskoSalesReportFilters(date_from=date_from, date_to=date_to, q=q)
    content = build_rossko_sales_workbook_bytes(db, org_id, filters)
    _log_report_export(
        db,
        current_user,
        org_id,
        "Продажи Rossko",
        f"{date_from.isoformat()}—{date_to.isoformat()}",
    )
    filename = f"rossko_sales_{date_from.isoformat()}_{date_to.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/autoservice/finance/expenses",
    response_model=AutoserviceExpensesResponse,
)
def get_autoservice_expenses(
    date_from: date = Query(...),
    date_to: date = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )
    expenses, total_amount = list_autoservice_expenses(db, org_id, date_from, date_to)
    items = [autoservice_expense_row(exp) for exp in expenses]

    return AutoserviceExpensesResponse(
        total_amount=total_amount,
        count=len(items),
        items=items,
    )


@router.get(
    "/autoservice/finance/expenses.xlsx",
    response_class=Response,
    responses=XLSX_RESPONSES,
)
def export_autoservice_finance_expenses_xlsx(
    date_from: date = Query(...),
    date_to: date = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )
    content = build_finance_expenses_workbook_bytes(db, org_id, date_from, date_to)
    _log_report_export(
        db, current_user, org_id, "Расходы", f"{date_from.isoformat()}—{date_to.isoformat()}"
    )
    filename = f"autoservice_expenses_{date_from.isoformat()}_{date_to.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post(
    "/autoservice/finance/expenses",
    response_model=AutoserviceExpenseRow,
    status_code=status.HTTP_201_CREATED,
)
def create_autoservice_expense(
    payload: AutoserviceExpenseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )

    article = _resolve_expense_article(db, org_id, payload.article_id, payload.article_name)
    expense_type = payload.type or ("salary" if payload.employee_id else "other")

    if payload.employee_id and expense_type == "salary":
        _require_expense_employee(db, org_id, payload.employee_id)

    expense = AutoserviceExpense(
        organization_id=org_id,
        type=expense_type,
        article_id=article.id if article else None,
        amount=payload.amount,
        expense_date=datetime.combine(payload.expense_date, datetime.min.time()),
        description=payload.description,
        employee_id=payload.employee_id if expense_type == "salary" else None,
        created_by_user_id=current_user.id,
    )
    db.add(expense)
    db.commit()
    db.refresh(expense)

    log_autoservice(
        db,
        event_type="expense_created",
        summary=f"Создан расход: {expense_type_label(expense.type)} {expense.amount} ₽",
        user=current_user,
        organization_id=org_id,
        entity_type="autoservice_expense",
        entity_id=expense.id,
        details={
            "type": expense.type,
            "article_id": expense.article_id,
            "amount": str(expense.amount),
            "expense_date": str(expense.expense_date.date()),
            "employee_id": expense.employee_id,
        },
    )

    return autoservice_expense_row(expense)


@router.get(
    "/autoservice/finance/expenses/{expense_id}",
    response_model=AutoserviceExpenseRow,
)
def get_autoservice_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )
    expense = (
        db.query(AutoserviceExpense)
        .options(
            joinedload(AutoserviceExpense.article),
            joinedload(AutoserviceExpense.employee),
            joinedload(AutoserviceExpense.created_by),
        )
        .filter(
            AutoserviceExpense.id == expense_id,
            AutoserviceExpense.organization_id == org_id,
            AutoserviceExpense.is_deleted == False,
        )
        .first()
    )
    if not expense:
        raise HTTPException(status_code=404, detail="Расход не найден")

    return autoservice_expense_row(expense)


@router.patch(
    "/autoservice/finance/expenses/{expense_id}",
    response_model=AutoserviceExpenseRow,
)
def update_autoservice_expense(
    expense_id: int,
    payload: AutoserviceExpenseUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )

    expense = (
        db.query(AutoserviceExpense)
        .options(
            joinedload(AutoserviceExpense.article),
            joinedload(AutoserviceExpense.employee),
            joinedload(AutoserviceExpense.created_by),
        )
        .filter(
            AutoserviceExpense.id == expense_id,
            AutoserviceExpense.organization_id == org_id,
            AutoserviceExpense.is_deleted == False,
        )
        .first()
    )
    if not expense:
        raise HTTPException(status_code=404, detail="Расход не найден")

    fields = payload.model_fields_set
    if "type" in fields and payload.type is not None:
        expense.type = payload.type
    if "article_id" in fields or "article_name" in fields:
        if payload.article_id is not None:
            article = _resolve_expense_article(db, org_id, payload.article_id, None)
        elif payload.article_name is not None:
            article = _resolve_expense_article(db, org_id, None, payload.article_name)
        else:
            article = None
        expense.article_id = article.id if article else None
        expense.article = article
    if "amount" in fields and payload.amount is not None:
        expense.amount = payload.amount
    if "expense_date" in fields and payload.expense_date is not None:
        expense.expense_date = datetime.combine(payload.expense_date, datetime.min.time())
    if "description" in fields:
        expense.description = payload.description
    if "employee_id" in fields:
        expense.employee_id = payload.employee_id
    if expense.type != "salary":
        expense.employee_id = None
    if expense.type == "salary" and not expense.employee_id:
        raise HTTPException(status_code=400, detail="Для выплаты зарплаты необходимо указать сотрудника")
    if expense.employee_id:
        _require_expense_employee(db, org_id, expense.employee_id)

    db.commit()
    db.refresh(expense)

    log_autoservice(
        db,
        event_type="expense_updated",
        summary=f"Изменён расход: {expense_type_label(expense.type)} {expense.amount} ₽",
        user=current_user,
        organization_id=org_id,
        entity_type="autoservice_expense",
        entity_id=expense.id,
        details={
            "type": expense.type,
            "article_id": expense.article_id,
            "amount": str(expense.amount),
            "expense_date": str(expense.expense_date.date()),
            "employee_id": expense.employee_id,
        },
    )

    return autoservice_expense_row(expense)


@router.delete(
    "/autoservice/finance/expenses/{expense_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_autoservice_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )

    expense = (
        db.query(AutoserviceExpense)
        .options(joinedload(AutoserviceExpense.employee))
        .filter(
            AutoserviceExpense.id == expense_id,
            AutoserviceExpense.organization_id == org_id,
            AutoserviceExpense.is_deleted == False,
        )
        .first()
    )
    if not expense:
        raise HTTPException(status_code=404, detail="Расход не найден")

    expense.is_deleted = True
    expense.deleted_at = datetime.utcnow()
    expense.deleted_by_user_id = current_user.id
    db.commit()

    log_autoservice(
        db,
        event_type="expense_deleted",
        summary=f"Удалён расход: {expense_type_label(expense.type)} {expense.amount} ₽",
        user=current_user,
        organization_id=org_id,
        entity_type="autoservice_expense",
        entity_id=expense.id,
        details={
            "type": expense.type,
            "amount": str(expense.amount),
            "expense_date": str(expense.expense_date.date()),
            "employee_id": expense.employee_id,
        },
    )


@router.get(
    "/autoservice/finance/expenses/employee-payroll/{employee_id}",
    response_model=AutoserviceEmployeePayrollInfo,
)
def get_employee_payroll_info(
    employee_id: int,
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db,
        current_user,
        AUTOSERVICE_PERMISSION_FINANCE,
        AUTOSERVICE_PERMISSION_REPORTS,
    )
    from calendar import monthrange

    employee = (
        db.query(AutoserviceServiceEmployee)
        .filter(
            AutoserviceServiceEmployee.id == employee_id,
            AutoserviceServiceEmployee.organization_id == org_id,
        )
        .first()
    )
    if not employee:
        raise HTTPException(status_code=404, detail="Сотрудник не найден")

    start_of_month = datetime(year, month, 1)
    last_day = monthrange(year, month)[1]
    end_of_month = datetime(year, month, last_day, 23, 59, 59)

    paid_filters = [
        AutoserviceExpense.organization_id == org_id,
        AutoserviceExpense.employee_id == employee_id,
        AutoserviceExpense.type == "salary",
        AutoserviceExpense.expense_date <= end_of_month,
        AutoserviceExpense.is_deleted == False,
    ]
    if employee.salary_type == "fixed":
        total_accrued = (
            employee.salary_amount or Decimal("0.00")
            if employee.is_active
            else Decimal("0.00")
        )
        paid_filters.append(AutoserviceExpense.expense_date >= start_of_month)
    else:
        total_accrued = (
            db.query(AutoservicePayrollAccrual)
            .filter(
                AutoservicePayrollAccrual.organization_id == org_id,
                AutoservicePayrollAccrual.employee_id == employee_id,
                AutoservicePayrollAccrual.accrued_at <= end_of_month,
            )
            .with_entities(func.sum(AutoservicePayrollAccrual.amount))
            .scalar()
            or Decimal("0.00")
        )

    total_paid = (
        db.query(AutoserviceExpense)
        .filter(*paid_filters)
        .with_entities(func.sum(AutoserviceExpense.amount))
        .scalar()
        or Decimal("0.00")
    )

    remaining = total_accrued - total_paid

    return AutoserviceEmployeePayrollInfo(
        employee_id=employee.id,
        employee_name=employee.name,
        total_accrued=total_accrued,
        total_paid=total_paid,
        remaining=remaining,
    )
