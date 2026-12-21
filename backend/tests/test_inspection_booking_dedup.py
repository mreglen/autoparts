import sys
import types
import unittest
from datetime import date, time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.ModuleType("fcntl")

import app.models  # noqa: F401

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.routers import autoservice_inspections as inspections_router
from app.schemas.inspection_booking import InspectionBookingStaffCreate

MOD = "app.routers.autoservice_inspections"


def _booking(**kwargs):
    data = {
        "id": 1,
        "organization_id": "ORG1",
        "client_id": 77,
        "name": "Марат",
        "preferred_date": date(2026, 10, 28),
        "preferred_time": time(11, 0),
        "status": "new",
    }
    data.update(kwargs)
    return SimpleNamespace(**data)


def _payload(**kw):
    base = dict(
        name="Марат",
        phone="+7 999 123-45-67",
        preferred_date=date(2026, 10, 28),
        preferred_time=time(11, 0),
        client_request_id="req-1",
        allow_duplicate=False,
    )
    base.update(kw)
    return InspectionBookingStaffCreate(**base)


def _request_id_query(existing):
    """Мок цепочки _booking_by_request_id: query().options().filter().first()."""
    q = MagicMock()
    q.options.return_value.filter.return_value.first.return_value = existing
    return q


def _dup_query(dup):
    """Мок цепочки _find_booking_duplicate: query().filter().order_by().first()."""
    q = MagicMock()
    q.filter.return_value.order_by.return_value.first.return_value = dup
    return q


class DedupCheckTests(unittest.TestCase):
    def test_same_request_id_returns_existing(self):
        """Повтор с тем же client_request_id — идемпотентный ответ."""
        db = MagicMock()
        existing = _booking()
        db.query.return_value = _request_id_query(existing)

        result = inspections_router._dedup_check_before_create(
            db,
            "ORG1",
            _payload(client_request_id="req-1"),
            client_id=77,
            phone="+79991234567",
            name="Марат",
        )

        self.assertIs(result, existing)

    def test_duplicate_raises_409_with_payload(self):
        """Живая заявка того же клиента на тот же слот → 409 duplicate_booking."""
        db = MagicMock()
        dup = _booking(id=42)
        db.query.side_effect = [_request_id_query(None), _dup_query(dup)]

        with self.assertRaises(HTTPException) as ctx:
            inspections_router._dedup_check_before_create(
                db,
                "ORG1",
                _payload(),
                client_id=77,
                phone="+79991234567",
                name="Марат",
            )

        self.assertEqual(ctx.exception.status_code, 409)
        self.assertEqual(ctx.exception.detail["code"], "duplicate_booking")
        self.assertEqual(ctx.exception.detail["duplicate_id"], 42)

    def test_allow_duplicate_skips_dup_check(self):
        """allow_duplicate=True — проверка дублей не выполняется вовсе."""
        db = MagicMock()
        db.query.return_value = _request_id_query(None)

        result = inspections_router._dedup_check_before_create(
            db,
            "ORG1",
            _payload(allow_duplicate=True),
            client_id=77,
            phone="+79991234567",
            name="Марат",
        )

        self.assertIsNone(result)
        # Только lookup по request_id — dup-search не вызывался.
        self.assertEqual(db.query.call_count, 1)

    def test_no_duplicate_passes(self):
        """Нет существующей записи — None, создание продолжается."""
        db = MagicMock()
        db.query.side_effect = [_request_id_query(None), _dup_query(None)]

        result = inspections_router._dedup_check_before_create(
            db,
            "ORG1",
            _payload(),
            client_id=77,
            phone="+79991234567",
            name="Марат",
        )

        self.assertIsNone(result)


class FindDuplicateTests(unittest.TestCase):
    def test_no_identity_skips_query(self):
        """Ни client_id, ни телефона, ни имени — искать нечего."""
        db = MagicMock()

        result = inspections_router._find_booking_duplicate(
            db,
            "ORG1",
            preferred_date=date(2026, 10, 28),
            preferred_time=None,
            client_id=None,
            phone=None,
            name=None,
        )

        self.assertIsNone(result)
        db.query.assert_not_called()


class CommitDedupTests(unittest.TestCase):
    def test_integrity_error_returns_existing(self):
        """Гонка по уникальному индексу → отдаём уже созданную заявку."""
        db = MagicMock()
        existing = _booking()
        db.commit.side_effect = IntegrityError("INSERT", {}, Exception("dup"))
        db.query.return_value = _request_id_query(existing)

        result = inspections_router._commit_inspection_booking(db, "ORG1", "req-1")

        self.assertIs(result, existing)
        db.rollback.assert_called_once()

    def test_clean_commit_returns_none(self):
        db = MagicMock()

        result = inspections_router._commit_inspection_booking(db, "ORG1", "req-1")

        self.assertIsNone(result)


class StaffCreateDedupTests(unittest.TestCase):
    def test_retry_with_same_request_id_does_not_insert(self):
        """Повторный POST с тем же ключом возвращает первую запись без INSERT."""
        db = MagicMock()
        user = MagicMock()
        user.id = 5
        existing = _booking()
        db.query.return_value = _request_id_query(existing)

        with patch(f"{MOD}._booking_to_view", side_effect=lambda r: r):
            row = inspections_router._create_staff_inspection_booking(
                _payload(client_request_id="req-1"), db, user, "ORG1", MagicMock()
            )

        self.assertIs(row, existing)
        db.add.assert_not_called()
        db.commit.assert_not_called()


if __name__ == "__main__":
    unittest.main()
