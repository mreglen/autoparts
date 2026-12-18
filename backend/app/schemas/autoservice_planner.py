from datetime import date, datetime, time
from typing import Literal, Optional

from pydantic import BaseModel, Field

PlannerItemKind = Literal["order", "inspection"]


class PlannerRepairOrder(BaseModel):
    id: int
    kind: PlannerItemKind = "order"
    order_id: Optional[int] = None
    order_number: Optional[str] = None
    client_id: Optional[int] = None
    garage_vehicle_id: Optional[int] = None
    client_name: str
    client_phone: str
    vehicle: str
    status: str
    scheduled_at: datetime
    scheduled_end_at: Optional[datetime] = None
    inspection_scheduled_at: Optional[datetime] = None
    preferred_time: Optional[time] = None
    vehicle_make: Optional[str] = None
    vehicle_model: Optional[str] = None
    work_zone_id: Optional[int] = None
    work_zone_name: Optional[str] = None
    notes: Optional[str] = None


class PlannerWeekDayHeader(BaseModel):
    date: date


class PlannerWeekZoneDay(BaseModel):
    date: date
    orders: list[PlannerRepairOrder] = Field(default_factory=list)


class PlannerWeekZoneRow(BaseModel):
    id: Optional[int] = None
    name: str
    sort_order: int
    is_unassigned: bool = False
    days: list[PlannerWeekZoneDay] = Field(default_factory=list)


class PlannerWeekResponse(BaseModel):
    week_start: date
    week_end: date
    days: list[PlannerWeekDayHeader] = Field(default_factory=list)
    zones: list[PlannerWeekZoneRow] = Field(default_factory=list)


class PlannerMonthDay(BaseModel):
    date: date
    orders: list[PlannerRepairOrder] = Field(default_factory=list)


class PlannerZoneRef(BaseModel):
    id: Optional[int] = None
    name: str


class PlannerMonthResponse(BaseModel):
    month_start: date
    grid_start: date
    grid_end: date
    days: list[PlannerMonthDay] = Field(default_factory=list)
    zones: list[PlannerZoneRef] = Field(default_factory=list)


class PlannerEmployeeWorkZoneView(BaseModel):
    work_zone_id: Optional[int] = None
    work_zone_name: str
    can_view: bool
    can_edit: bool
    can_caldav: bool


class PlannerEmployeeWorkZonesResponse(BaseModel):
    full_access: bool
    zones: list[PlannerEmployeeWorkZoneView] = Field(default_factory=list)
