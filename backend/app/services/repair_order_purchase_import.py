from __future__ import annotations

from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.repair_order import RepairOrder, RepairOrderShopPart
from app.models.user import User
from app.schemas.repair_order import RepairOrderPurchaseImportIn
from app.services.autoservice_warehouse_service import ReceiptDocumentBatch
from app.services.purchase_order_items import (
    PurchaseLine,
    fetch_new_purchase_lines,
    fetch_used_purchase_lines,
)
from app.services.repair_order_cart_import import (
    _money,
    _next_position,
    _qty,
)
from app.services.repair_order_stock_reserve import (
    release_shop_part_reservation,
    reserve_autoservice_item_for_repair,
)

def _validate_price_override(value: Decimal | None) -> Decimal | None:
    if value is None:
        return None
    if value < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Итоговая цена не может быть отрицательной",
        )
    return _money(value)


def _existing_purchase_keys(order: RepairOrder) -> set[tuple[str, int]]:
    return {
        (part.cart_item_type, part.cart_item_id)
        for part in (order.shop_parts or [])
        if part.cart_item_type and part.cart_item_id is not None
    }


def _reindex_shop_parts(db: Session, order_id: int) -> None:
    remaining = (
        db.query(RepairOrderShopPart)
        .filter(RepairOrderShopPart.order_id == order_id)
        .order_by(RepairOrderShopPart.position, RepairOrderShopPart.id)
        .all()
    )
    for idx, part in enumerate(remaining, start=1):
        part.position = idx


def detach_purchase_items_from_other_orders(
    db: Session,
    *,
    target_order_id: int,
    org_id: str,
    order_type: str,
    item_ids: list[int],
) -> int:
    """Remove imported purchase lines from other repair orders in the same org."""
    if not item_ids:
        return 0

    stale_parts = (
        db.query(RepairOrderShopPart)
        .join(RepairOrder, RepairOrderShopPart.order_id == RepairOrder.id)
        .filter(
            RepairOrder.organization_id == org_id,
            RepairOrder.id != target_order_id,
            RepairOrderShopPart.cart_item_type == order_type,
            RepairOrderShopPart.cart_item_id.in_(item_ids),
        )
        .all()
    )
    if not stale_parts:
        return 0

    affected_order_ids = {part.order_id for part in stale_parts}
    for part in stale_parts:
        release_shop_part_reservation(db, part)
        db.delete(part)
    db.flush()
    for order_id in affected_order_ids:
        _reindex_shop_parts(db, order_id)
    return len(stale_parts)


def append_purchase_items_to_repair_order(
    db: Session,
    *,
    order: RepairOrder,
    org_id: str,
    user: User,
    payload: RepairOrderPurchaseImportIn,
) -> tuple[int, list[str]]:
    """Append completed purchase order lines to repair order shop parts.

    Returns (added_count, import_warnings). Any missing item or invalid
    override aborts the whole import before mutations — all-or-nothing.
    """
    items = payload.normalized_items()
    for item in items:
        _validate_price_override(item.client_unit_price_override)

    new_ids = [item.item_id for item in items if item.item_type == "new"]
    used_ids = [item.item_id for item in items if item.item_type == "used"]

    new_lines, new_missing = fetch_new_purchase_lines(db, user=user, item_ids=new_ids)
    used_lines, used_missing = fetch_used_purchase_lines(db, user=user, item_ids=used_ids)
    if new_missing or used_missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Некоторые позиции заказа не найдены или недоступны",
        )

    lines: dict[tuple[str, int], PurchaseLine] = {}
    for item_id, line in new_lines.items():
        lines[("new", item_id)] = line
    for item_id, line in used_lines.items():
        lines[("used", item_id)] = line

    if new_ids:
        detach_purchase_items_from_other_orders(
            db,
            target_order_id=order.id,
            org_id=org_id,
            order_type="new",
            item_ids=new_ids,
        )
    if used_ids:
        detach_purchase_items_from_other_orders(
            db,
            target_order_id=order.id,
            org_id=org_id,
            order_type="used",
            item_ids=used_ids,
        )

    existing = _existing_purchase_keys(order)
    position = _next_position(order)
    added = 0
    warnings: list[str] = []
    markup_percent = _money(payload.markup_percent)
    receipt_batch = ReceiptDocumentBatch(
        db,
        org_id=org_id,
        user_id=user.id,
        repair_order_id=order.id,
    )

    for item in items:
        key = (item.item_type, item.item_id)
        if key in existing:
            continue
        line = lines.get(key)
        if line is None:
            continue

        qty = _qty(line.quantity)
        stock_item, receipt, _ = receipt_batch.add_purchase(
            cart_item_type=line.cart_item_type,
            cart_item_id=line.cart_item_id,
            brand=line.brand,
            article=line.article,
            name=line.name,
            quantity=line.quantity,
            unit_price=line.unit_price,
            source_order_type=line.cart_item_type,
            source_order_id=line.order_id,
        )
        reserve_autoservice_item_for_repair(db, item=stock_item, qty=line.quantity)

        is_new = line.cart_item_type == "new"
        order.shop_parts.append(
            RepairOrderShopPart(
                position=position,
                title=line.name,
                brand=line.brand or None,
                partnumber=line.article or None,
                qty=qty,
                unit="pcs",
                unit_price=line.unit_price,
                markup_percent=markup_percent,
                client_unit_price_override=_validate_price_override(
                    item.client_unit_price_override
                ),
                source="autoservice_stock",
                product_id=None,
                autoservice_stock_item_id=stock_item.id,
                warehouse_receipt_id=receipt.id,
                rossko_brand=line.brand or None if is_new else None,
                rossko_partnumber=line.article or None if is_new else None,
                cart_item_type=line.cart_item_type,
                cart_item_id=line.cart_item_id,
            )
        )
        existing.add(key)
        position += 1
        added += 1

        if line.cart_item_type == "used" and (
            line.status_code == "rejected" or line.order_status_code == "rejected"
        ):
            warnings.append(
                f"{line.name}: заказ Б/У №{line.order_id} отменён"
            )

    receipt_batch.flush()
    return added, warnings


def shop_part_is_imported(part: RepairOrderShopPart) -> bool:
    return (
        part.cart_item_type in ("new", "used")
        and part.cart_item_id is not None
    )


def detach_imported_shop_part_from_repair_order(
    db: Session,
    *,
    org_id: str,
    order_id: int,
    part_id: int,
) -> None:
    """Remove purchase-imported shop part from repair order; keep warehouse receipt and stock."""
    from app.schemas.repair_order import HISTORY_STATUSES

    order = (
        db.query(RepairOrder)
        .filter(
            RepairOrder.id == order_id,
            RepairOrder.organization_id == org_id,
        )
        .first()
    )
    if not order:
        raise HTTPException(status_code=404, detail="Заказ-наряд не найден")
    if order.status in HISTORY_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Нельзя изменять завершённый или отменённый заказ-наряд",
        )

    part = (
        db.query(RepairOrderShopPart)
        .filter(
            RepairOrderShopPart.id == part_id,
            RepairOrderShopPart.order_id == order_id,
        )
        .first()
    )
    if not part:
        raise HTTPException(status_code=404, detail="Позиция заказ-наряда не найдена")
    if not shop_part_is_imported(part):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Можно убрать только позиции из оформленных заказов",
        )

    release_shop_part_reservation(db, part)
    db.delete(part)
    db.flush()
    _reindex_shop_parts(db, order_id)


def lookup_purchase_item_repair_orders(
    db: Session,
    *,
    org_id: str | None,
    order_type: str,
    item_ids: list[int],
) -> dict[int, dict[str, int | str | None]]:
    """Map purchase item id -> {id, order_number} of the linked repair order."""
    if not org_id or not item_ids:
        return {}
    rows = (
        db.query(
            RepairOrderShopPart.cart_item_id,
            RepairOrder.id,
            RepairOrder.order_number,
        )
        .join(RepairOrder, RepairOrderShopPart.order_id == RepairOrder.id)
        .filter(
            RepairOrder.organization_id == org_id,
            RepairOrderShopPart.cart_item_type == order_type,
            RepairOrderShopPart.cart_item_id.in_(item_ids),
        )
        .all()
    )
    return {
        int(item_id): {"id": int(order_id), "order_number": order_number}
        for item_id, order_id, order_number in rows
        if item_id is not None
    }


def apply_purchase_item_repair_order_links(items, links: dict[int, dict]) -> None:
    for item in items or []:
        link = links.get(getattr(item, "id", None)) or {}
        item.repair_order_id = link.get("id")
        item.repair_order_number = link.get("order_number")
