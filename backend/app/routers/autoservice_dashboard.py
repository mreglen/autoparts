from __future__ import annotations

from datetime import datetime, time, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session, joinedload

from app.core.auth import get_current_user
from app.db.database import get_db
from app.models.autoservice_client import AutoserviceClient
from app.models.autoservice_payment import AutoservicePayment
from app.models.autoservice_work_zone import AutoserviceWorkZone
from app.models.employee_work_zone import EmployeeWorkZone
from app.models.inspection_booking import InspectionBooking
from app.models.repair_order import RepairOrder
from app.models.user import User
from app.schemas.autoservice_dashboard import (
    AutoserviceDashboardEmployee,
    AutoserviceDashboardPayrollBlock,
    AutoserviceDashboardSummary,
)
from app.schemas.repair_order import ACTIVE_STATUSES, REVIEW_STATUSES
from app.services.autoservice_client_stats import client_stats_map
from app.services.autoservice_payroll import compute_employee_monthly_payroll
from app.services.autoservice_planner_items import (
    planner_inspection_item,
    planner_order_item,
)
from app.services.organization_employee_sync import (
    get_card_by_user_id,
    person_name,
    service_employee_id_for_user,
    user_is_service_executor,
)
from app.routers.autoservice_repair_orders import _own_orders_visibility_clause
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_CLIENTS,
    AUTOSERVICE_PERMISSION_FINANCE,
    AUTOSERVICE_PERMISSION_INSPECTIONS,
    AUTOSERVICE_PERMISSION_INSPECTIONS_OWN,
    AUTOSERVICE_PERMISSION_ORDERS_OWN,
    get_employee_work_zone_ids,
    has_autoservice_permission,
    orders_access_level,
    require_autoservice_staff,
)

router = APIRouter(tags=["Autoservice dashboard"])


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _employee_block(db: Session, org_id: str, user: User) -> AutoserviceDashboardEmployee:
    """Карточка текущего сотрудника для персонального мобильного рабочего стола."""
    card = get_card_by_user_id(db, org_id, user.id)
    last_name = _text(getattr(card, "last_name", None)) or _text(getattr(user, "last_name", None))
    first_name = _text(getattr(card, "first_name", None)) or _text(getattr(user, "first_name", None))
    patronymic = _text(getattr(card, "patronymic", None)) or _text(getattr(user, "patronymic", None))
    display_name = person_name(last_name, first_name, patronymic) or _text(getattr(user, "email", None)) or "Сотрудник"

    position = _text(getattr(card, "position", None))
    legacy = getattr(card, "legacy_service_employee", None) if card else None
    if not position and legacy:
        position = _text(getattr(legacy, "position", None))

    zone_names: list[str] = []
    if card:
        rows = (
            db.query(AutoserviceWorkZone.name)
            .join(EmployeeWorkZone, EmployeeWorkZone.work_zone_id == AutoserviceWorkZone.id)
            .filter(
                EmployeeWorkZone.organization_employee_id == card.id,
                EmployeeWorkZone.can_view.is_(True),
            )
            .order_by(AutoserviceWorkZone.sort_order.asc(), AutoserviceWorkZone.name.asc())
            .all()
        )
        zone_names = [name for (name,) in rows if name]

    return AutoserviceDashboardEmployee(
        display_name=display_name,
        first_name=first_name or None,
        last_name=last_name or None,
        position=position or None,
        is_executor=bool(card and card.is_service_executor and card.is_active),
        work_zone_names=zone_names,
    )


def _personal_order_counts(db: Session, org_id: str, user: User, summary: AutoserviceDashboardSummary) -> None:
    """Персональные счётчики сотрудника независимо от ширины его прав на все заказы."""
    if not user.is_employee:
        return
    orders_q = db.query(RepairOrder).filter(
        RepairOrder.organization_id == org_id,
        _own_orders_visibility_clause(db, org_id, user),
    )
    summary.my_active_orders = orders_q.filter(
        RepairOrder.status.in_(ACTIVE_STATUSES)
    ).count()
    summary.my_in_progress_orders = orders_q.filter(
        RepairOrder.status == "in_progress"
    ).count()

    now = datetime.now()
    day_start = datetime.combine(now.date(), time.min)
    day_end = day_start + timedelta(days=1)
    summary.my_completed_today = orders_q.filter(
        or_(
            and_(
                RepairOrder.status == "done",
                RepairOrder.status_done_at >= day_start,
                RepairOrder.status_done_at < day_end,
            ),
            and_(
                RepairOrder.status == "completed",
                RepairOrder.status_completed_at >= day_start,
                RepairOrder.status_completed_at < day_end,
            ),
        )
    ).count()


def _inspections_own_only(db: Session, user: User) -> bool:
    # inspections.own — ограничивающее право сотрудника. Роли с bypass
    # (директор/продавец/админ) не должны случайно попадать в «own»-режим.
    if user.is_admin or user.is_director or user.is_seller:
        return False
    return has_autoservice_permission(db, user, AUTOSERVICE_PERMISSION_INSPECTIONS_OWN)


def _inspections_scope_clause(db: Session, org_id: str, user: User):
    assigned_zone_ids = get_employee_work_zone_ids(db, user, org_id)
    if assigned_zone_ids:
        return or_(
            InspectionBooking.created_by_user_id == user.id,
            InspectionBooking.work_zone_id.in_(assigned_zone_ids),
        )
    return InspectionBooking.created_by_user_id == user.id


def _payroll_month_block(db: Session, org_id: str, user: User):
    if user.is_admin or user.is_director:
        return None
    if not has_autoservice_permission(db, user, AUTOSERVICE_PERMISSION_ORDERS_OWN):
        return None
    if not user_is_service_executor(db, user):
        return None
    employee_id = service_employee_id_for_user(db, org_id, user.id)
    if not employee_id:
        return None
    today = datetime.now()
    data = compute_employee_monthly_payroll(db, org_id, employee_id, today.year, today.month)
    if not data:
        return None
    return AutoserviceDashboardPayrollBlock(
        year=today.year,
        month=today.month,
        total=data.get("total", 0),
        completed_orders=data.get("completed_orders", 0),
    )


def _today_items(db: Session, org_id: str, user: User, level: str | None, force_own: bool = False) -> list:
    now = datetime.now()
    range_start = datetime.combine(now.date(), time.min)
    range_end = range_start + timedelta(days=1)
    items = []

    if level:
        orders_query = (
            db.query(RepairOrder)
            .options(
                joinedload(RepairOrder.client),
                joinedload(RepairOrder.vehicle),
                joinedload(RepairOrder.work_zone),
            )
            .filter(
                RepairOrder.organization_id == org_id,
                RepairOrder.scheduled_at < range_end,
                or_(
                    RepairOrder.scheduled_end_at > range_start,
                    RepairOrder.status == "in_progress",
                    and_(
                        RepairOrder.scheduled_end_at.is_(None),
                        RepairOrder.scheduled_at >= range_start,
                    ),
                ),
                RepairOrder.status.notin_(("cancelled",) + REVIEW_STATUSES),
            )
        )
        if level == "own" or force_own:
            orders_query = orders_query.filter(
                _own_orders_visibility_clause(db, org_id, user)
            )
        orders = orders_query.order_by(
            RepairOrder.scheduled_at.asc(), RepairOrder.id.asc()
        ).all()
        items.extend(planner_order_item(row) for row in orders)

    if has_autoservice_permission(db, user, AUTOSERVICE_PERMISSION_INSPECTIONS):
        bookings_query = db.query(InspectionBooking).options(
            joinedload(InspectionBooking.vehicle),
            joinedload(InspectionBooking.work_zone),
        )
        if force_own or _inspections_own_only(db, user):
            bookings_query = bookings_query.filter(
                _inspections_scope_clause(db, org_id, user)
            )
        bookings = (
            bookings_query.filter(
                InspectionBooking.organization_id == org_id,
                InspectionBooking.preferred_date == now.date(),
                InspectionBooking.status == "confirmed",
            )
            .order_by(InspectionBooking.preferred_time.asc())
            .all()
        )
        items.extend(planner_inspection_item(row) for row in bookings)

    items.sort(key=lambda item: item.scheduled_at)
    return items


@router.get(
    "/autoservice/dashboard/summary",
    response_model=AutoserviceDashboardSummary,
)
def get_autoservice_dashboard_summary(
    personal: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_staff(db, current_user)
    level = orders_access_level(db, current_user)
    summary = AutoserviceDashboardSummary(level=level)
    # personal=1 — мобильный рабочий стол сотрудника: всё scoped до его
    # собственных заказов/записей независимо от ширины прав в организации.
    own_scope = personal or level == "own"

    if level:
        orders_q = db.query(RepairOrder).filter(RepairOrder.organization_id == org_id)
        if own_scope:
            orders_q = orders_q.filter(
                _own_orders_visibility_clause(db, org_id, current_user)
            )
        summary.active_orders = orders_q.filter(
            RepairOrder.status.in_(ACTIVE_STATUSES)
        ).count()
        summary.in_progress_orders = orders_q.filter(
            RepairOrder.status == "in_progress"
        ).count()
        if level == "full" and not personal:
            summary.review_orders = orders_q.filter(
                RepairOrder.status.in_(REVIEW_STATUSES)
            ).count()

    if has_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS):
        bookings_q = db.query(InspectionBooking).filter(
            InspectionBooking.organization_id == org_id,
            InspectionBooking.status == "new",
        )
        if personal or _inspections_own_only(db, current_user):
            bookings_q = bookings_q.filter(
                _inspections_scope_clause(db, org_id, current_user)
            )
        summary.new_bookings = bookings_q.count()

    if not personal and (
        has_autoservice_permission(
            db, current_user, AUTOSERVICE_PERMISSION_CLIENTS
        )
        or has_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_FINANCE)
    ):
        client_ids = [
            row.id
            for row in db.query(AutoserviceClient.id)
            .filter(AutoserviceClient.organization_id == org_id)
            .all()
        ]
        stats = client_stats_map(db, org_id, client_ids)
        debtors = [b for b in stats.values() if b["debt_amount"] > 0]
        summary.debt_total = sum(b["debt_amount"] for b in debtors) if debtors else Decimal("0.00")
        summary.debtors_count = len(debtors)

    if not personal and has_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_FINANCE):
        since = datetime.now() - timedelta(days=30)
        summary.revenue_30d = (
            db.query(func.coalesce(func.sum(AutoservicePayment.amount), 0))
            .filter(
                AutoservicePayment.organization_id == org_id,
                AutoservicePayment.cancelled_at.is_(None),
                AutoservicePayment.created_at >= since,
            )
            .scalar()
        )

    summary.payroll_month = _payroll_month_block(db, org_id, current_user)
    summary.employee = _employee_block(db, org_id, current_user)
    _personal_order_counts(db, org_id, current_user, summary)
    summary.today = _today_items(db, org_id, current_user, level, force_own=personal)
    return summary
