from __future__ import annotations

from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, Field

from app.schemas.autoservice_planner import PlannerRepairOrder


class AutoserviceDashboardPayrollBlock(BaseModel):
    year: int
    month: int
    total: Decimal = Decimal("0.00")
    completed_orders: int = 0


class AutoserviceDashboardEmployee(BaseModel):
    display_name: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    position: Optional[str] = None
    is_executor: bool = False
    work_zone_names: list[str] = Field(default_factory=list)


class AutoserviceDashboardSummary(BaseModel):
    level: Optional[str] = None
    active_orders: Optional[int] = None
    in_progress_orders: Optional[int] = None
    review_orders: Optional[int] = None
    new_bookings: Optional[int] = None
    debt_total: Optional[Decimal] = None
    debtors_count: Optional[int] = None
    revenue_30d: Optional[Decimal] = None
    payroll_month: Optional[AutoserviceDashboardPayrollBlock] = None
    employee: Optional[AutoserviceDashboardEmployee] = None
    my_active_orders: Optional[int] = None
    my_in_progress_orders: Optional[int] = None
    my_completed_today: Optional[int] = None
    today: list[PlannerRepairOrder] = Field(default_factory=list)
