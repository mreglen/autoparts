from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal, ROUND_CEILING, ROUND_HALF_UP

from fastapi import HTTPException, status
from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.autoservice_client import AutoserviceClient
from app.models.autoservice_contractor import AutoserviceContractor
from app.models.autoservice_contractor_payout import AutoserviceContractorPayout
from app.models.autoservice_payroll_accrual import AutoservicePayrollAccrual
from app.models.autoservice_service_employee import AutoserviceServiceEmployee
from app.models.garage_vehicle import GarageVehicle
from app.models.repair_order import (
    RepairOrder,
    RepairOrderDelivery,
    RepairOrderShopPart,
    RepairOrderWork,
    RepairOrderWorkExecutor,
)
from app.schemas.repair_order import LEGACY_STATUS_MAP
from app.services.autoservice_payment_service import batch_paid_amounts
from app.utils.autoservice_access import display_client_phone

_TWOPLACES = Decimal("0.01")
_THREEPLACES = Decimal("0.001")
_COMPLETED_STATUSES = {"completed", "ready", "issued"}


def _money(value: Decimal | int | float | str) -> Decimal:
    return Decimal(str(value)).quantize(_TWOPLACES, rounding=ROUND_HALF_UP)


def _qty(value: Decimal | int | float | str) -> Decimal:
    return Decimal(str(value)).quantize(_THREEPLACES, rounding=ROUND_HALF_UP)


def _line_sum(qty: int, unit_price: Decimal | int | float | str) -> Decimal:
    return _money(Decimal(qty) * _money(unit_price))


def _price_with_markup(
    unit_price: Decimal | int | float | str,
    markup_percent: Decimal | int | float | str,
) -> Decimal:
    price = _money(unit_price)
    markup = Decimal(str(markup_percent))
    result = price * (Decimal("1") + markup / Decimal("100"))
    return result.quantize(Decimal("1"), rounding=ROUND_CEILING).quantize(_TWOPLACES)


def _effective_shop_unit_price(part: RepairOrderShopPart) -> Decimal:
    override = getattr(part, "client_unit_price_override", None)
    if override is not None:
        return _money(override)
    return _price_with_markup(part.unit_price, part.markup_percent)


def _shop_line_sum(
    qty: Decimal | int | float | str,
    client_unit_price: Decimal | int | float | str,
) -> Decimal:
    return _money(_qty(qty) * _money(client_unit_price))


def _normalize_status(status: str) -> str:
    return LEGACY_STATUS_MAP.get(status, status)


def _is_completed(status: str) -> bool:
    return _normalize_status(status) == "completed"


def _status_label(status: str) -> str:
    labels = {
        "pending": "Ожидание",
        "in_progress": "В работе",
        "done": "Выполнен",
        "completed": "Закрыт",
        "cancelled": "Отменён",
    }
    return labels.get(_normalize_status(status), status)


def _payment_status(paid_amount: Decimal, remaining_amount: Decimal) -> str:
    if remaining_amount <= Decimal("0.00"):
        return "paid"
    if paid_amount > Decimal("0.00"):
        return "partial"
    return "unpaid"


def _payment_status_label(payment_status: str) -> str:
    return {
        "paid": "Оплачено",
        "partial": "Частично",
        "unpaid": "Дебит",
    }.get(payment_status, payment_status)


@dataclass
class OrderEconomicsFilters:
    date_from: date
    date_to: date
    statuses: tuple[str, ...] = ()
    payments: tuple[str, ...] = ()
    work_zone_ids: tuple[str, ...] = ()
    q: str | None = None


def _period_bounds(date_from: date, date_to: date) -> tuple[datetime, datetime]:
    start = datetime.combine(date_from, time.min)
    end = datetime.combine(date_to, time.max)
    if end < start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Некорректный период",
        )
    return start, end


def _order_economics_query(db: Session):
    return db.query(RepairOrder).options(
        joinedload(RepairOrder.client),
        joinedload(RepairOrder.vehicle),
        selectinload(RepairOrder.works)
        .selectinload(RepairOrderWork.executors)
        .joinedload(RepairOrderWorkExecutor.employee),
        selectinload(RepairOrder.shop_parts),
        selectinload(RepairOrder.deliveries),
    )


def _apply_search_filter(query, q: str | None):
    if not q or not q.strip():
        return query
    vehicle_text = func.concat_ws(" ", GarageVehicle.make, GarageVehicle.model)
    for token in q.split():
        term = f"%{token}%"
        query = query.filter(
            or_(
                RepairOrder.order_number.ilike(term),
                RepairOrder.client.has(AutoserviceClient.name.ilike(term)),
                RepairOrder.vehicle.has(
                    or_(
                        vehicle_text.ilike(term),
                        GarageVehicle.vin.ilike(term),
                        GarageVehicle.plate.ilike(term),
                    )
                ),
            )
        )
    return query


def _sorted_works(order: RepairOrder) -> list[RepairOrderWork]:
    return sorted(order.works or [], key=lambda work: (work.position, work.id))


def _sorted_shop_parts(order: RepairOrder) -> list[RepairOrderShopPart]:
    return sorted(order.shop_parts or [], key=lambda part: (part.position, part.id))


def _sorted_deliveries(order: RepairOrder) -> list[RepairOrderDelivery]:
    return sorted(getattr(order, "deliveries", None) or [], key=lambda delivery: (delivery.position, delivery.id))


def _order_discount_factor(order: RepairOrder) -> Decimal:
    pct = _money(getattr(order, "discount_percent", None) or 0)
    if pct <= Decimal("0"):
        return Decimal("1")
    if pct > Decimal("100"):
        pct = Decimal("100")
    return Decimal("1") - pct / Decimal("100")


def _order_grand_total(order: RepairOrder) -> Decimal:
    works_total = _money(
        sum(
            (_line_sum(work.qty, work.unit_price) for work in _sorted_works(order)),
            Decimal("0.00"),
        )
    )
    shop_total = _money(
        sum(
            (
                _shop_line_sum(part.qty, _effective_shop_unit_price(part))
                for part in _sorted_shop_parts(order)
            ),
            Decimal("0.00"),
        )
    )
    deliveries_total = _money(
        sum(
            (_money(delivery.price) for delivery in _sorted_deliveries(order)),
            Decimal("0.00"),
        )
    )
    return _money((works_total + shop_total + deliveries_total) * _order_discount_factor(order))


def _order_parts_cost(order: RepairOrder) -> Decimal:
    return _money(
        sum(
            (_shop_line_sum(part.qty, part.unit_price) for part in _sorted_shop_parts(order)),
            Decimal("0.00"),
        )
    )


def _preview_order_payroll(
    order: RepairOrder,
    employees_by_id: dict[int, AutoserviceServiceEmployee],
) -> Decimal:
    daily_employees: set[int] = set()
    total = Decimal("0.00")
    for work in _sorted_works(order):
        line_total = _line_sum(work.qty, work.unit_price)
        for row in work.executors or []:
            employee = employees_by_id.get(row.employee_id)
            if employee is not None and employee.salary_type == "fixed":
                continue
            amount = _money(line_total * _money(row.percent) / Decimal("100"))
            if amount <= 0:
                continue
            total += amount
            daily_employees.add(row.employee_id)
    for employee_id in daily_employees:
        employee = employees_by_id.get(employee_id)
        if employee is None or employee.salary_type != "daily_rate":
            continue
        rate = _money(employee.salary_amount)
        if rate > 0:
            total += rate
    return _money(total)


def _work_line_total(work: RepairOrderWork) -> Decimal:
    return _money(Decimal(work.qty or 0) * _money(work.unit_price))


def _preview_order_contractor_cost(
    order: RepairOrder,
    contractors_by_id: dict[int, AutoserviceContractor],
) -> Decimal:
    total = Decimal("0.00")
    for work in _sorted_works(order):
        line_total = _work_line_total(work)
        for row in work.contractors or []:
            contractor = contractors_by_id.get(row.contractor_id)
            if contractor is None:
                continue
            if contractor.salary_type == "percent_work":
                amount = _money(line_total * _money(contractor.work_percent) / Decimal("100"))
            else:
                amount = _money(row.amount)
            if amount > 0:
                total += amount
    return _money(total)


def _batch_payroll_totals(db: Session, order_ids: list[int]) -> dict[int, Decimal]:
    if not order_ids:
        return {}
    rows = (
        db.query(
            AutoservicePayrollAccrual.order_id,
            func.coalesce(func.sum(AutoservicePayrollAccrual.amount), 0),
        )
        .join(
            AutoserviceServiceEmployee,
            AutoserviceServiceEmployee.id == AutoservicePayrollAccrual.employee_id,
        )
        .filter(
            AutoservicePayrollAccrual.order_id.in_(order_ids),
            AutoserviceServiceEmployee.salary_type != "fixed",
        )
        .group_by(AutoservicePayrollAccrual.order_id)
        .all()
    )
    return {order_id: _money(amount) for order_id, amount in rows}


def _batch_contractor_payout_totals(db: Session, order_ids: list[int]) -> dict[int, Decimal]:
    if not order_ids:
        return {}
    rows = (
        db.query(
            AutoserviceContractorPayout.order_id,
            func.coalesce(func.sum(AutoserviceContractorPayout.amount), 0),
        )
        .filter(AutoserviceContractorPayout.order_id.in_(order_ids))
        .group_by(AutoserviceContractorPayout.order_id)
        .all()
    )
    return {order_id: _money(amount) for order_id, amount in rows}


def _order_report_date(order: RepairOrder) -> datetime:
    status = _normalize_status(order.status)
    if status == "cancelled":
        moment = getattr(order, "status_cancelled_at", None)
        if moment:
            return moment
    moment = getattr(order, "scheduled_end_at", None) or order.scheduled_at
    if moment:
        return moment
    if status == "completed":
        completed_moment = getattr(order, "status_completed_at", None)
        if completed_moment:
            return completed_moment
    return moment


def _vehicle_brief(vehicle: GarageVehicle | None) -> dict | None:
    if vehicle is None:
        return None
    return {
        "id": vehicle.id,
        "make": vehicle.make,
        "model": vehicle.model,
        "year": vehicle.year,
        "plate": vehicle.plate,
    }


def _build_order_row(
    order: RepairOrder,
    *,
    paid_amount: Decimal,
    payroll_total: Decimal,
    is_preliminary: bool,
) -> dict:
    grand_total = _order_grand_total(order)
    parts_cost = _order_parts_cost(order)
    payroll = _money(payroll_total)
    net_profit = _money(grand_total - parts_cost - payroll)
    paid = _money(paid_amount)
    remaining = _money(max(Decimal("0.00"), grand_total - paid))
    payment_status = _payment_status(paid, remaining)
    client = order.client
    return {
        "order_id": order.id,
        "order_number": order.order_number,
        "status": _normalize_status(order.status),
        "client_name": client.name if client else "—",
        "client_phone": display_client_phone(client.phone) if client else "",
        "vehicle": _vehicle_brief(order.vehicle),
        "scheduled_at": order.scheduled_at,
        "report_date": _order_report_date(order),
        "grand_total": grand_total,
        "parts_cost": parts_cost,
        "payroll_total": payroll,
        "net_profit": net_profit,
        "paid_amount": paid,
        "remaining_amount": remaining,
        "is_paid": remaining <= Decimal("0.00"),
        "payment_status": payment_status,
        "is_preliminary": is_preliminary,
        "works_count": len(order.works or []),
        "shop_parts_count": len(order.shop_parts or []),
    }


def _matches_payment_filter(row: dict, payment_filter: tuple[str, ...]) -> bool:
    if not payment_filter:
        return True
    return row["payment_status"] in payment_filter


def _matches_status_filter(status_value: str, status_filter: tuple[str, ...]) -> bool:
    if not status_filter:
        return True
    normalized = _normalize_status(status_value)
    return normalized in {_normalize_status(value) for value in status_filter}


def _apply_work_zone_filter(query, db: Session, org_id: str, zone_values: tuple[str, ...]):
    from app.models.autoservice_work_zone import AutoserviceWorkZone

    zone_ids: list[int] = []
    zone_clauses = []
    for raw_zone in zone_values:
        if raw_zone == "none":
            zone_clauses.append(RepairOrder.work_zone_id.is_(None))
            continue
        if not str(raw_zone).isdigit():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Недопустимый идентификатор рабочей зоны",
            )
        zone_ids.append(int(raw_zone))
    if zone_ids:
        zone_ids = list({*zone_ids})
        matched = (
            db.query(AutoserviceWorkZone.id)
            .filter(
                AutoserviceWorkZone.id.in_(zone_ids),
                AutoserviceWorkZone.organization_id == org_id,
            )
            .count()
        )
        if matched != len(zone_ids):
            raise HTTPException(status_code=404, detail="Рабочая зона не найдена")
        zone_clauses.append(RepairOrder.work_zone_id.in_(zone_ids))
    return query.filter(or_(*zone_clauses))


def build_order_economics_report(
    db: Session,
    org_id: str,
    filters: OrderEconomicsFilters,
) -> dict:
    start, end = _period_bounds(filters.date_from, filters.date_to)
    report_date = case(
        (
            RepairOrder.status == "cancelled",
            func.coalesce(
                RepairOrder.status_cancelled_at,
                RepairOrder.scheduled_end_at,
                RepairOrder.scheduled_at,
            ),
        ),
        (
            RepairOrder.status.in_(tuple(_COMPLETED_STATUSES)),
            func.coalesce(
                RepairOrder.scheduled_end_at,
                RepairOrder.scheduled_at,
                RepairOrder.status_completed_at,
            ),
        ),
        else_=func.coalesce(RepairOrder.scheduled_end_at, RepairOrder.scheduled_at),
    )
    query = (
        _order_economics_query(db)
        .filter(
            RepairOrder.organization_id == org_id,
            report_date >= start,
            report_date <= end,
        )
    )
    if filters.work_zone_ids:
        query = _apply_work_zone_filter(query, db, org_id, filters.work_zone_ids)
    query = _apply_search_filter(query, filters.q)
    orders = query.order_by(report_date.desc(), RepairOrder.id.desc()).all()

    order_ids = [order.id for order in orders]
    paid_map = batch_paid_amounts(db, order_ids)
    completed_ids = [order.id for order in orders if _is_completed(order.status)]
    payroll_map = _batch_payroll_totals(db, completed_ids)
    contractor_map = _batch_contractor_payout_totals(db, completed_ids)

    preview_employee_ids: set[int] = set()
    preview_contractor_ids: set[int] = set()
    for order in orders:
        if _is_completed(order.status):
            continue
        for work in _sorted_works(order):
            for row in work.executors or []:
                preview_employee_ids.add(row.employee_id)
            for row in work.contractors or []:
                preview_contractor_ids.add(row.contractor_id)
    employees_by_id: dict[int, AutoserviceServiceEmployee] = {}
    if preview_employee_ids:
        employees = (
            db.query(AutoserviceServiceEmployee)
            .filter(
                AutoserviceServiceEmployee.organization_id == org_id,
                AutoserviceServiceEmployee.id.in_(preview_employee_ids),
            )
            .all()
        )
        employees_by_id = {employee.id: employee for employee in employees}
    contractors_by_id: dict[int, AutoserviceContractor] = {}
    if preview_contractor_ids:
        contractors = (
            db.query(AutoserviceContractor)
            .filter(
                AutoserviceContractor.organization_id == org_id,
                AutoserviceContractor.id.in_(preview_contractor_ids),
            )
            .all()
        )
        contractors_by_id = {contractor.id: contractor for contractor in contractors}

    items: list[dict] = []
    summary = {
        "count": 0,
        "revenue": Decimal("0.00"),
        "parts_cost": Decimal("0.00"),
        "payroll_total": Decimal("0.00"),
        "net_profit": Decimal("0.00"),
        "paid_amount": Decimal("0.00"),
        "debt_amount": Decimal("0.00"),
        "unpaid_count": 0,
    }

    for order in orders:
        is_preliminary = not _is_completed(order.status)
        if is_preliminary:
            payroll_total = _money(
                _preview_order_payroll(order, employees_by_id)
                + _preview_order_contractor_cost(order, contractors_by_id)
            )
        else:
            payroll_total = _money(
                payroll_map.get(order.id, Decimal("0.00"))
                + contractor_map.get(order.id, Decimal("0.00"))
            )
        row = _build_order_row(
            order,
            paid_amount=paid_map.get(order.id, Decimal("0.00")),
            payroll_total=payroll_total,
            is_preliminary=is_preliminary,
        )
        if not _matches_payment_filter(row, filters.payments):
            continue
        if not _matches_status_filter(order.status, filters.statuses):
            continue
        items.append(row)
        summary["count"] += 1
        summary["revenue"] += row["grand_total"]
        summary["parts_cost"] += row["parts_cost"]
        summary["payroll_total"] += row["payroll_total"]
        summary["net_profit"] += row["net_profit"]
        summary["paid_amount"] += row["paid_amount"]
        summary["debt_amount"] += row["remaining_amount"]
        if row["remaining_amount"] > Decimal("0.00"):
            summary["unpaid_count"] += 1

    for key in ("revenue", "parts_cost", "payroll_total", "net_profit", "paid_amount", "debt_amount"):
        summary[key] = _money(summary[key])

    return {
        "date_from": filters.date_from,
        "date_to": filters.date_to,
        "summary": summary,
        "items": items,
    }


def order_economics_status_label(status: str) -> str:
    return _status_label(status)


def order_economics_payment_label(payment_status: str) -> str:
    return _payment_status_label(payment_status)
