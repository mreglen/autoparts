from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator


ACTIVE_STATUSES = ("pending", "in_progress", "done")
HISTORY_STATUSES = ("completed", "cancelled")
REVIEW_STATUSES = ("review",)
ALL_STATUSES = ACTIVE_STATUSES + HISTORY_STATUSES + REVIEW_STATUSES
# Legacy aliases kept for migration/display
LEGACY_STATUS_MAP = {
    "accepted": "pending",
    "ready": "completed",
    "issued": "completed",
    "open": "pending",
}
SHOP_PART_SOURCES = ("manual", "warehouse", "rossko", "autoservice_stock")
SHOP_PART_UNITS = ("pcs", "l", "kg")


class RepairOrderUserBrief(BaseModel):
    id: int
    name: str


class RepairOrderVehicleBrief(BaseModel):
    id: int
    make: str
    model: Optional[str] = None
    year: Optional[int] = None
    vin: Optional[str] = None
    plate: Optional[str] = None


class RepairOrderClientBrief(BaseModel):
    id: int
    name: str
    phone: str
    email: Optional[str] = None
    user_id: Optional[int] = None
    person_type: str = "individual"
    legal_name: Optional[str] = None
    address: Optional[str] = None
    inn: Optional[str] = None
    kpp: Optional[str] = None
    ogrn: Optional[str] = None


class RepairOrderWorkZoneBrief(BaseModel):
    id: int
    name: str
    sort_order: int

    model_config = {"from_attributes": True}


class RepairOrderEmployeeBrief(BaseModel):
    id: int
    name: str


class RepairOrderWorkExecutorIn(BaseModel):
    employee_id: int
    percent: Decimal = Field(ge=0, le=100)


class RepairOrderWorkExecutorView(BaseModel):
    employee_id: int
    employee: RepairOrderEmployeeBrief
    percent: Decimal
    pay_amount: Decimal


class RepairOrderContractorBrief(BaseModel):
    id: int
    name: str


class RepairOrderWorkContractorIn(BaseModel):
    contractor_id: int
    amount: Decimal = Field(ge=0)


class RepairOrderWorkContractorView(BaseModel):
    contractor_id: int
    contractor: RepairOrderContractorBrief
    amount: Decimal


class RepairOrderWorkIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    catalog_work_id: Optional[int] = None
    qty: int = Field(ge=1)
    unit_price: Decimal = Field(ge=0)
    executors: list[RepairOrderWorkExecutorIn] = Field(default_factory=list)
    contractors: list[RepairOrderWorkContractorIn] = Field(default_factory=list)
    executor_user_id: Optional[int] = None


class RepairOrderClientPartIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    qty: int = Field(ge=1)
    unit: Literal["pcs", "l", "kg"] = "pcs"


class RepairOrderDeliveryIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    price: Decimal = Field(ge=0)


class RepairOrderShopPartIn(BaseModel):
    id: Optional[int] = None
    title: str = Field(min_length=1, max_length=255)
    qty: Decimal = Field(default=Decimal("1"), ge=Decimal("0.001"))
    unit: Literal["pcs", "l", "kg"] = "pcs"
    unit_price: Decimal = Field(ge=0)
    markup_percent: Decimal = Field(default=Decimal("5"), ge=0)
    client_unit_price_override: Optional[Decimal] = Field(None, ge=0)
    source: Literal["manual", "warehouse", "rossko", "autoservice_stock"] = "manual"
    product_id: Optional[int] = None
    autoservice_stock_item_id: Optional[int] = None
    brand: Optional[str] = Field(None, max_length=120)
    partnumber: Optional[str] = Field(None, max_length=120)
    rossko_brand: Optional[str] = Field(None, max_length=120)
    rossko_partnumber: Optional[str] = Field(None, max_length=120)
    receipt_date: Optional[date] = None


class ManualShopPartUpdate(BaseModel):
    brand: str = Field("", max_length=120)
    article: str = Field("", max_length=120)
    name: str = Field(min_length=1, max_length=255)
    quantity: Decimal = Field(gt=0)
    unit: Literal["pcs", "l", "kg"] = "pcs"
    unit_price: Decimal = Field(ge=0)
    receipt_date: Optional[date] = None


class RepairOrderShopPartReturnIn(BaseModel):
    quantity: int = Field(ge=1)
    reason: Optional[str] = Field(default=None, max_length=32)
    comment: Optional[str] = Field(default=None, max_length=4000)
    photo_urls: list[str] = Field(default_factory=list, max_length=5)


class RepairOrderPurchaseImportItemIn(BaseModel):
    item_type: Literal["new", "used"]
    item_id: int
    # ge=0 не ставим: отрицательное значение проверяется в сервисе как 400.
    client_unit_price_override: Optional[Decimal] = None


class RepairOrderPurchaseImportIn(BaseModel):
    items: Optional[list[RepairOrderPurchaseImportItemIn]] = None
    # legacy-формат: один тип позиций за запрос.
    order_type: Optional[Literal["new", "used"]] = None
    item_ids: Optional[list[int]] = None
    item_price_overrides: dict[int, Decimal] = Field(default_factory=dict)
    markup_percent: Decimal = Field(default=Decimal("0"), ge=0, le=500)

    @model_validator(mode="after")
    def _check_shape(self):
        if self.items:
            if self.order_type is not None or self.item_ids:
                raise ValueError("Укажите либо items, либо order_type + item_ids")
        elif not (self.order_type and self.item_ids):
            raise ValueError("Укажите items либо order_type + item_ids")
        return self

    def normalized_items(self) -> list[RepairOrderPurchaseImportItemIn]:
        if self.items:
            return self.items
        return [
            RepairOrderPurchaseImportItemIn(
                item_type=self.order_type,
                item_id=item_id,
                client_unit_price_override=self.item_price_overrides.get(item_id),
            )
            for item_id in (self.item_ids or [])
        ]


class RepairOrderCartImportItemIn(BaseModel):
    item_id: int
    item_type: Literal["new", "used"]


class RepairOrderCartImportIn(BaseModel):
    items: list[RepairOrderCartImportItemIn] = Field(min_length=1)
    markup_percent: Decimal = Field(default=Decimal("0"), ge=0, le=500)


class RepairOrderWorkView(BaseModel):
    id: int
    position: int
    catalog_work_id: Optional[int] = None
    title: str
    qty: int
    unit_price: Decimal
    line_sum: Decimal
    executors: list[RepairOrderWorkExecutorView] = Field(default_factory=list)
    contractors: list[RepairOrderWorkContractorView] = Field(default_factory=list)
    executor_user_id: Optional[int] = None
    executor: Optional[RepairOrderUserBrief] = None


class RepairOrderClientWorkView(BaseModel):
    """Client-facing work line without executor."""

    id: int
    position: int
    title: str
    qty: int
    unit_price: Decimal
    line_sum: Decimal


class RepairOrderClientPartView(BaseModel):
    id: int
    position: int
    title: str
    qty: int
    unit: str = "pcs"


class RepairOrderDeliveryView(BaseModel):
    id: int
    position: int
    title: str
    price: Decimal


class RepairOrderShopPartView(BaseModel):
    id: int
    position: int
    title: str
    display_name: str
    qty: Decimal
    unit: str
    unit_price: Decimal
    markup_percent: Decimal
    client_unit_price_override: Optional[Decimal] = None
    price_with_markup: Decimal
    line_sum: Decimal
    source: str
    product_id: Optional[int] = None
    autoservice_stock_item_id: Optional[int] = None
    brand: Optional[str] = None
    partnumber: Optional[str] = None
    rossko_brand: Optional[str] = None
    rossko_partnumber: Optional[str] = None
    is_imported: bool = False
    is_in_cart: bool = False
    is_manual_editable: bool = False
    stock_max_qty: Optional[int] = None
    receipt_date: Optional[date] = None
    return_kind: Optional[str] = None


class RepairOrderClientShopPartView(BaseModel):
    """Client-facing shop part without markup/source internals."""

    id: int
    position: int
    title: str
    display_name: str
    qty: Decimal
    unit: str
    price_with_markup: Decimal
    line_sum: Decimal


class RepairOrderCreate(BaseModel):
    client_id: Optional[int] = Field(None, ge=1)
    vehicle_id: Optional[int] = Field(None, ge=1)
    client_name: Optional[str] = Field(None, min_length=2, max_length=120)
    client_phone: Optional[str] = Field(None, min_length=5, max_length=40)
    vehicle_make: Optional[str] = Field(None, min_length=1, max_length=80)
    vehicle_model: Optional[str] = Field(None, min_length=1, max_length=80)
    inspection_booking_id: Optional[int] = Field(None, ge=1)
    scheduled_at: Optional[datetime] = None
    scheduled_end_at: Optional[datetime] = None
    inspection_scheduled_at: Optional[datetime] = None
    mileage_km: Optional[int] = Field(None, ge=0, le=9_999_999)
    client_comment: Optional[str] = Field(None, max_length=4000)
    staff_comment: Optional[str] = Field(None, max_length=4000)
    work_zone_id: Optional[int] = None
    discount_percent: Optional[Decimal] = Field(None, ge=0, le=100)
    markup_percent: Optional[Decimal] = Field(None, ge=0, le=500)
    assignee_user_ids: list[int] = Field(default_factory=list)
    works: list[RepairOrderWorkIn] = Field(default_factory=list)
    client_parts: list[RepairOrderClientPartIn] = Field(default_factory=list)
    shop_parts: list[RepairOrderShopPartIn] = Field(default_factory=list)
    deliveries: list[RepairOrderDeliveryIn] = Field(default_factory=list)


class RepairOrderUpdate(BaseModel):
    client_id: Optional[int] = None
    vehicle_id: Optional[int] = None
    scheduled_at: Optional[datetime] = None
    scheduled_end_at: Optional[datetime] = None
    inspection_scheduled_at: Optional[datetime] = None
    mileage_km: Optional[int] = Field(None, ge=0, le=9_999_999)
    client_comment: Optional[str] = Field(None, max_length=4000)
    staff_comment: Optional[str] = Field(None, max_length=4000)
    work_zone_id: Optional[int] = None
    discount_percent: Optional[Decimal] = Field(None, ge=0, le=100)
    markup_percent: Optional[Decimal] = Field(None, ge=0, le=500)
    assignee_user_ids: Optional[list[int]] = None
    works: Optional[list[RepairOrderWorkIn]] = None
    client_parts: Optional[list[RepairOrderClientPartIn]] = None
    shop_parts: Optional[list[RepairOrderShopPartIn]] = None
    deliveries: Optional[list[RepairOrderDeliveryIn]] = None


class RepairOrderStatusPatch(BaseModel):
    status: Literal["pending", "in_progress", "done", "completed", "cancelled"]


class RepairOrderAutoserviceStockItemIn(BaseModel):
    item_id: int
    qty: int = Field(ge=1)


class RepairOrderAutoserviceStockImportIn(BaseModel):
    items: list[RepairOrderAutoserviceStockItemIn] = Field(min_length=1)
    markup_percent: Decimal = Field(default=Decimal("0"), ge=0, le=500)


class RepairOrderStaffView(BaseModel):
    id: int
    organization_id: str
    order_number: Optional[str] = None
    client_id: int
    vehicle_id: Optional[int] = None
    client_comment: Optional[str] = None
    staff_comment: Optional[str] = None
    work_zone_id: Optional[int] = None
    work_zone: Optional[RepairOrderWorkZoneBrief] = None
    scheduled_at: datetime
    scheduled_end_at: Optional[datetime] = None
    inspection_scheduled_at: Optional[datetime] = None
    mileage_km: Optional[int] = None
    accepted_by_user_id: int
    created_by_user_id: Optional[int] = None
    status: str
    status_pending_at: Optional[datetime] = None
    status_in_progress_at: Optional[datetime] = None
    status_done_at: Optional[datetime] = None
    status_completed_at: Optional[datetime] = None
    status_cancelled_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    client: RepairOrderClientBrief
    vehicle: Optional[RepairOrderVehicleBrief] = None
    accepted_by: RepairOrderUserBrief
    created_by: Optional[RepairOrderUserBrief] = None
    assignees: list[RepairOrderUserBrief] = Field(default_factory=list)
    works: list[RepairOrderWorkView] = Field(default_factory=list)
    client_parts: list[RepairOrderClientPartView] = Field(default_factory=list)
    shop_parts: list[RepairOrderShopPartView] = Field(default_factory=list)
    deliveries: list[RepairOrderDeliveryView] = Field(default_factory=list)
    vat_rate: Decimal = Decimal("22")
    discount_percent: Decimal = Decimal("0")
    markup_percent: Optional[Decimal] = None
    works_total: Decimal = Decimal("0.00")
    shop_parts_total: Decimal = Decimal("0.00")
    deliveries_total: Decimal = Decimal("0.00")
    grand_total: Decimal = Decimal("0.00")
    paid_amount: Decimal = Decimal("0.00")
    remaining_amount: Decimal = Decimal("0.00")
    is_paid: bool = False


class RepairOrderPurchaseImportView(RepairOrderStaffView):
    import_warnings: list[str] = Field(default_factory=list)


class RepairOrderListPage(BaseModel):
    items: list[RepairOrderStaffView] = Field(default_factory=list)
    total: int = 0
    has_more: bool = False


class RepairOrderClientView(BaseModel):
    id: int
    order_number: Optional[str] = None
    organization_id: Optional[str] = None
    organization_name: Optional[str] = None
    vehicle_id: Optional[int] = None
    client_comment: Optional[str] = None
    work_zone_id: Optional[int] = None
    work_zone: Optional[RepairOrderWorkZoneBrief] = None
    scheduled_at: datetime
    scheduled_end_at: Optional[datetime] = None
    status: str
    created_at: datetime
    vehicle: Optional[RepairOrderVehicleBrief] = None
    works: list[RepairOrderClientWorkView] = Field(default_factory=list)
    client_parts: list[RepairOrderClientPartView] = Field(default_factory=list)
    shop_parts: list[RepairOrderClientShopPartView] = Field(default_factory=list)
    deliveries: list[RepairOrderDeliveryView] = Field(default_factory=list)
    vat_rate: Decimal = Decimal("22")
    discount_percent: Decimal = Decimal("0")
    works_total: Decimal = Decimal("0.00")
    shop_parts_total: Decimal = Decimal("0.00")
    deliveries_total: Decimal = Decimal("0.00")
    grand_total: Decimal = Decimal("0.00")


class RepairOrderServiceEmployeeOption(BaseModel):
    id: int
    name: str
    work_percent: Decimal


class RepairOrderWorkZonesMeta(BaseModel):
    work_zones: list[RepairOrderWorkZoneBrief] = Field(default_factory=list)
    vat_rate: Decimal = Decimal("22")


class WarehouseProductOption(BaseModel):
    id: int
    title: str
    price: Decimal
    article: Optional[str] = None
    brand: Optional[str] = None
    internal_code: Optional[str] = None
    available_qty: int = 0
