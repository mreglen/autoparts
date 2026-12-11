import sys
import types
import unittest
from decimal import Decimal
from unittest.mock import MagicMock

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.ModuleType("fcntl")

import app.models  # noqa: F401
import app.models.autoservice_client  # noqa: F401
import app.models.repair_order  # noqa: F401

from fastapi import HTTPException

from app.models.autoservice_warehouse import AutoserviceWarehouseItem, AutoserviceWarehouseReceipt
from app.models.repair_order import RepairOrderShopPart
from app.services.autoservice_warehouse_service import update_manual_shop_part


def _query(result):
    q = MagicMock()
    q.filter.return_value.first.return_value = result
    q.filter.return_value.with_for_update.return_value.first.return_value = result
    return q


def _make_part(*, qty, receipt_id):
    part = MagicMock(spec=RepairOrderShopPart)
    part.id = 11
    part.order_id = 7
    part.source = "autoservice_stock"
    part.autoservice_stock_item_id = 5
    part.warehouse_receipt_id = receipt_id
    part.cart_item_type = None
    part.cart_item_id = None
    part.qty = Decimal(str(qty))
    return part


def _make_receipt(*, receipt_id, quantity):
    receipt = MagicMock(spec=AutoserviceWarehouseReceipt)
    receipt.id = receipt_id
    receipt.quantity = quantity
    receipt.returned_qty = 0
    receipt.return_reserved_qty = 0
    return receipt


def _make_item(*, quantity, reserved_qty):
    item = MagicMock(spec=AutoserviceWarehouseItem)
    item.id = 5
    item.brand = ""
    item.article = ""
    item.name = "Крышка клапанная"
    item.quantity = quantity
    item.reserved_qty = reserved_qty
    item.return_reserved_qty = 0
    return item


def _run_update(*, part, receipt, item, new_qty):
    db = MagicMock()
    db.query.side_effect = [
        _query(part),      # позиция заказ-наряда
        _query(receipt),   # manual_receipt_for_shop_part (проверка editable)
        _query(receipt),   # manual_receipt_for_shop_part (основной вызов)
        _query(item),      # блокировка позиции склада
        _query(item),      # release_shop_part_reservation
        _query(item),      # apply_shop_part_reservation
    ]
    return update_manual_shop_part(
        db,
        org_id="ORG1",
        order_id=7,
        part_id=11,
        brand="",
        article="",
        name="Крышка клапанная",
        quantity=Decimal(str(new_qty)),
        unit="pcs",
        unit_price=Decimal("100.00"),
    )


class UpdateManualShopPartQtyTests(unittest.TestCase):
    def test_decrease_qty_allowed_when_reservation_is_own(self):
        # Поступление создано вместе с заказ-нарядом и зарезервировано им целиком:
        # уменьшение количества не должно блокироваться собственным резервом.
        part = _make_part(qty=2, receipt_id=21)
        receipt = _make_receipt(receipt_id=21, quantity=2)
        item = _make_item(quantity=2, reserved_qty=2)

        result = _run_update(part=part, receipt=receipt, item=item, new_qty=1)

        self.assertIs(result, part)
        self.assertEqual(part.qty, Decimal("1"))
        self.assertEqual(item.quantity, 1)
        self.assertEqual(item.reserved_qty, 1)
        self.assertEqual(receipt.quantity, 1)

    def test_decrease_qty_blocked_by_other_reservations(self):
        # Резерв других заказов (2 шт.) реально не покрывается новым остатком.
        part = _make_part(qty=2, receipt_id=21)
        receipt = _make_receipt(receipt_id=21, quantity=2)
        item = _make_item(quantity=3, reserved_qty=4)

        with self.assertRaises(HTTPException) as ctx:
            _run_update(part=part, receipt=receipt, item=item, new_qty=1)

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("зарезервированного остатка", ctx.exception.detail)

    def test_increase_qty_allowed(self):
        part = _make_part(qty=1, receipt_id=21)
        receipt = _make_receipt(receipt_id=21, quantity=1)
        item = _make_item(quantity=1, reserved_qty=1)

        _run_update(part=part, receipt=receipt, item=item, new_qty=3)

        self.assertEqual(part.qty, Decimal("3"))
        self.assertEqual(item.quantity, 3)
        self.assertEqual(item.reserved_qty, 3)


if __name__ == "__main__":
    unittest.main()
