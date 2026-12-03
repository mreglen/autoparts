"""End-to-end tests for POST /autoservice/repair-orders/{id}/shop-parts/{pid}/return.

Covers the bug where the return was applied but the endpoint still errored:
post-commit failures (audit log) must not fail the response.
"""
import sys
import types
import unittest
from datetime import datetime as _dt
from unittest.mock import patch

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.ModuleType("fcntl")

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.dialects import postgresql as pg
from sqlalchemy.pool import StaticPool


@compiles(pg.JSONB, "sqlite")
def _jsonb_sqlite(element, compiler, **kw):
    return "JSON"


@compiles(pg.ARRAY, "sqlite")
def _array_sqlite(element, compiler, **kw):
    return "JSON"


@compiles(pg.INET, "sqlite")
def _inet_sqlite(element, compiler, **kw):
    return "VARCHAR(45)"


@compiles(pg.TSVECTOR, "sqlite")
def _tsvector_sqlite(element, compiler, **kw):
    return "TEXT"


@compiles(pg.DOUBLE_PRECISION, "sqlite")
def _dp_sqlite(element, compiler, **kw):
    return "FLOAT"


import app.models  # noqa: F401,E402
import app.models.event_log  # noqa: F401,E402
from app.db.database import Base, get_db  # noqa: E402

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.auth import get_current_user  # noqa: E402
from app.models.autoservice_client import AutoserviceClient  # noqa: E402
from app.models.autoservice_warehouse import (  # noqa: E402
    AutoserviceWarehouseItem,
    AutoserviceWarehouseReceipt,
    AutoserviceWarehouseReceiptDoc,
)
from app.models.garage_new_orders import GarageNewOrder  # noqa: E402
from app.models.organization import Organization  # noqa: E402
from app.models.repair_order import RepairOrder, RepairOrderShopPart  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routers.autoservice_repair_orders import router  # noqa: E402


class RepairOrderReturnEndpointTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        for table in Base.metadata.sorted_tables:
            table.create(self.engine)
        self.Session = sessionmaker(bind=self.engine, expire_on_commit=False)
        db = self.Session()

        org = Organization(id="ORG1", name="Test Org")
        self.user = User(
            id=1, public_code="U1", email="e@x.ru", first_name="T", last_name="U",
            is_employee=True, organization_id="ORG1",
        )
        client = AutoserviceClient(
            id=1, organization_id="ORG1", name="Ivan", phone="+7001",
            source="manual", consented_at=_dt(2024, 1, 1),
        )
        db.add_all([org, self.user, client])
        db.flush()
        order = RepairOrder(
            id=1, organization_id="ORG1", order_number="7", client_id=1,
            status="in_progress", vat_rate=0, scheduled_at=_dt(2024, 6, 1, 10, 0),
            accepted_by_user_id=1, created_by_user_id=1,
        )
        db.add(order)
        db.flush()
        new_order = GarageNewOrder(id=77, organization_id="ORG1", rossko_order_id="RSS-1")
        item = AutoserviceWarehouseItem(
            id=10, organization_id="ORG1", name="Фильтр", brand="MANN",
            article="W712", quantity=5, reserved_qty=2, unit_price=400,
        )
        doc = AutoserviceWarehouseReceiptDoc(
            id=5, organization_id="ORG1", number="D1", supplier_kind="supplier",
            supplier_name="Rossko", source_order_type="new", source_order_id=77,
            created_by=1,
        )
        receipt = AutoserviceWarehouseReceipt(
            id=20, organization_id="ORG1", document_id=5, item_id=10,
            quantity=5, unit_price=400, cart_item_type="new", cart_item_id=33,
            repair_order_id=1, created_by=1,
        )
        db.add_all([
            RepairOrderShopPart(
                id=11, order_id=1, position=1, title="Масляный фильтр",
                brand="MANN", partnumber="W712", qty=2, unit="pcs",
                unit_price=500, markup_percent=0, source="manual",
            ),
            new_order, item, doc, receipt,
            RepairOrderShopPart(
                id=12, order_id=1, position=2, title="Фильтр (rossko)",
                brand="MANN", partnumber="W712", qty=2, unit="pcs",
                unit_price=500, markup_percent=0, source="autoservice_stock",
                autoservice_stock_item_id=10, warehouse_receipt_id=20,
            ),
        ])
        db.commit()
        db.close()

        test_app = FastAPI()
        test_app.include_router(router)
        Session = self.Session

        def _override_db():
            session = Session()
            try:
                yield session
            finally:
                session.close()

        test_app.dependency_overrides[get_db] = _override_db
        test_app.dependency_overrides[get_current_user] = lambda: self.user
        self.client = TestClient(test_app, raise_server_exceptions=True)
        self._access_patch = patch(
            "app.routers.autoservice_repair_orders.require_orders_access",
            return_value=("ORG1", "full"),
        )
        self._access_patch.start()

    def tearDown(self):
        self._access_patch.stop()
        self.engine.dispose()

    def _post_return(self, part_id, qty, reason="defect"):
        return self.client.post(
            f"/autoservice/repair-orders/1/shop-parts/{part_id}/return",
            json={"quantity": qty, "reason": reason, "comment": "test"},
        )

    def test_manual_part_return_ok(self):
        resp = self._post_return(11, 2)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.json()["shop_parts"]), 1)

    def test_rossko_part_return_ok(self):
        resp = self._post_return(12, 2)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.json()["shop_parts"]), 1)

    def test_audit_failure_after_commit_does_not_fail_endpoint(self):
        """Regression: audit-log errors must not mask an already applied return."""
        with patch(
            "app.routers.autoservice_repair_orders.log_autoservice",
            side_effect=RuntimeError("audit boom"),
        ):
            resp = self._post_return(11, 2)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.json()["shop_parts"]), 1)

    def test_audit_failure_after_commit_does_not_fail_rossko_endpoint(self):
        with patch(
            "app.routers.autoservice_repair_orders.log_autoservice",
            side_effect=RuntimeError("audit boom"),
        ):
            resp = self._post_return(12, 2)
        self.assertEqual(resp.status_code, 200)

    def test_order_markup_roundtrip(self):
        """markup_percent: None = общая, значение — своя наценка заказ-наряда."""
        resp = self.client.get("/autoservice/repair-orders/1")
        self.assertEqual(resp.status_code, 200)
        self.assertIsNone(resp.json()["markup_percent"])

        resp = self.client.patch(
            "/autoservice/repair-orders/1", json={"markup_percent": 15}
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(float(resp.json()["markup_percent"]), 15.0)

        resp = self.client.get("/autoservice/repair-orders/1")
        self.assertEqual(float(resp.json()["markup_percent"]), 15.0)

        resp = self.client.patch(
            "/autoservice/repair-orders/1", json={"markup_percent": None}
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIsNone(resp.json()["markup_percent"])


if __name__ == "__main__":
    unittest.main()
