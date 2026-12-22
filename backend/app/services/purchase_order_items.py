"""Общий загрузчик и нормализатор позиций оформленных заказов покупок.

Используется двумя импортёрами:
- import_purchase_groups_to_warehouse (приход на склад автосервиса);
- append_purchase_items_to_repair_order (приход + резерв + позиция заказ-наряда).
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy.orm import Session, joinedload

from app.models.garage_new_orders import GarageNewOrder, GarageNewOrderItem
from app.models.garage_used_orders import GarageUsedOrderItem
from app.models.user import User
from app.utils.purchase_buyer_access import fetch_used_purchase_items_for_buyer

_TWOPLACES = Decimal("0.01")


@dataclass
class PurchaseLine:
    cart_item_type: str  # "new" | "used"
    cart_item_id: int
    order_id: int
    brand: str
    article: str
    name: str
    quantity: int
    unit_price: Decimal
    status_code: str
    order_status_code: str


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(_TWOPLACES, rounding=ROUND_HALF_UP)


def _norm_key(value: str | None) -> str:
    return (value or "").strip()[:120]


def _norm_name(value: str | None) -> str:
    return (value or "").strip()[:255]


def _new_line(row: GarageNewOrderItem) -> PurchaseLine:
    brand = _norm_key(row.brand)
    article = _norm_key(row.partnumber)
    name = _norm_name(row.name) or article or brand or "Запчасть"
    order = row.order
    return PurchaseLine(
        cart_item_type="new",
        cart_item_id=row.id,
        order_id=row.order_id,
        brand=brand,
        article=article,
        name=name,
        quantity=int(row.quantity or 1),
        unit_price=_money(row.price),
        status_code=str(row.status_code or ""),
        order_status_code=str(getattr(order, "status_code", "") or ""),
    )


def _used_line(row: GarageUsedOrderItem) -> PurchaseLine:
    product = row.product
    brand = _norm_key(row.brand or (product.brand if product else ""))
    article = _norm_key(
        row.partnumber
        or (product.article if product else "")
        or (product.internal_code if product else "")
    )
    name = (
        _norm_name(row.name)
        or _norm_name(product.name if product else "")
        or article
        or brand
        or "Б/У запчасть"
    )
    order = row.order
    return PurchaseLine(
        cart_item_type="used",
        cart_item_id=row.id,
        order_id=row.order_id,
        brand=brand,
        article=article,
        name=name,
        quantity=int(row.quantity or 1),
        unit_price=_money(row.price),
        status_code=str(row.status_code or ""),
        order_status_code=str(getattr(order, "status_code", "") or ""),
    )


def fetch_new_purchase_lines(
    db: Session,
    *,
    user: User,
    item_ids: list[int],
) -> tuple[dict[int, PurchaseLine], set[int]]:
    """Позиции заказов новых запчастей покупателя: (lines по item_id, missing ids)."""
    if not item_ids:
        return {}, set()
    rows = (
        db.query(GarageNewOrderItem)
        .join(GarageNewOrder, GarageNewOrderItem.order_id == GarageNewOrder.id)
        .options(joinedload(GarageNewOrderItem.order))
        .filter(
            GarageNewOrder.user_id == user.id,
            GarageNewOrderItem.id.in_(item_ids),
        )
        .all()
    )
    lines = {row.id: _new_line(row) for row in rows}
    return lines, set(item_ids) - set(lines)


def fetch_used_purchase_lines(
    db: Session,
    *,
    user: User,
    item_ids: list[int],
) -> tuple[dict[int, PurchaseLine], set[int]]:
    """Позиции заказов Б/У покупателя: (lines по item_id, missing ids)."""
    if not item_ids:
        return {}, set()
    rows = fetch_used_purchase_items_for_buyer(db, user=user, item_ids=item_ids)
    lines = {row.id: _used_line(row) for row in rows}
    return lines, set(item_ids) - set(lines)
