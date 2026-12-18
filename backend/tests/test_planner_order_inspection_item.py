import sys
import types
import unittest
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import MagicMock

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.ModuleType("fcntl")

import app.models  # noqa: F401

from app.services.autoservice_planner_items import planner_order_inspection_item


def _order(**kwargs):
    data = {
        "id": 55,
        "order_number": "55",
        "client_id": 77,
        "client": SimpleNamespace(name="Марат", phone="+79000000000"),
        "vehicle": SimpleNamespace(make="Kia", model="Rio", plate="А123ВС77"),
        "status": "pending",
        "scheduled_at": datetime(2026, 12, 20, 9, 0),
        "scheduled_end_at": None,
        "inspection_scheduled_at": datetime(2026, 12, 19, 14, 0),
        "work_zone_id": 3,
        "work_zone": SimpleNamespace(name="Подъёмник 1"),
    }
    data.update(kwargs)
    return SimpleNamespace(**data)


class PlannerOrderInspectionItemTests(unittest.TestCase):
    def test_item_links_to_order(self):
        item = planner_order_inspection_item(_order())

        self.assertEqual(item.kind, "inspection")
        self.assertEqual(item.id, 55)
        self.assertEqual(item.order_id, 55)
        self.assertEqual(item.order_number, "Осмотр")
        self.assertEqual(item.scheduled_at, datetime(2026, 12, 19, 14, 0))
        self.assertEqual(item.work_zone_id, 3)
        self.assertEqual(item.client_name, "Марат")
        self.assertEqual(item.vehicle, "Kia Rio (А123ВС77)")

    def test_order_without_client_and_vehicle(self):
        item = planner_order_inspection_item(
            _order(client=None, client_id=None, vehicle=None, work_zone=None)
        )

        self.assertEqual(item.client_name, "—")
        self.assertEqual(item.vehicle, "—")
        self.assertIsNone(item.work_zone_name)


if __name__ == "__main__":
    unittest.main()
