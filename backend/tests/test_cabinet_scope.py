"""Scope-фильтрация ленты уведомлений и кабинеты сотрудников главной организации."""

import unittest
from datetime import datetime, timezone

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401
from app.models.notification import UserNotification
from app.models.user import User
from app.routers import notifications as notif_router
from app.routers.admin import (
    MainOrgEmployeeCabinetsUpdate,
    get_main_org_employees,
    update_main_org_employee_cabinets,
)
from fastapi import HTTPException


USERS_DDL = """
CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    public_code VARCHAR(10) NOT NULL UNIQUE,
    last_name VARCHAR(100),
    first_name VARCHAR(100),
    patronymic VARCHAR(100),
    email VARCHAR(255),
    phone VARCHAR(20),
    is_buyer BOOLEAN DEFAULT 0,
    is_seller BOOLEAN DEFAULT 0,
    is_admin BOOLEAN DEFAULT 0,
    is_director BOOLEAN DEFAULT 0,
    is_employee BOOLEAN DEFAULT 0,
    cabinet_seller_enabled BOOLEAN NOT NULL DEFAULT 0,
    cabinet_autoservice_enabled BOOLEAN NOT NULL DEFAULT 0,
    must_change_password BOOLEAN NOT NULL DEFAULT 0,
    hashed_password VARCHAR,
    avatar_url VARCHAR(512),
    notify_push_enabled BOOLEAN NOT NULL DEFAULT 1,
    notify_email_enabled BOOLEAN NOT NULL DEFAULT 1,
    notification_prefs TEXT,
    organization_id VARCHAR(10)
)
"""

NOTIF_DDL = """
CREATE TABLE user_notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    title VARCHAR(200) NOT NULL,
    body TEXT,
    url VARCHAR(500),
    data JSON,
    is_read BOOLEAN NOT NULL DEFAULT 0,
    created_at DATETIME
)
"""

EVENT_LOG_DDL = """
CREATE TABLE event_log (
    id INTEGER PRIMARY KEY,
    event_type VARCHAR(50) NOT NULL,
    user_id INTEGER,
    email VARCHAR,
    details TEXT,
    created_at DATETIME,
    organization_id VARCHAR(10),
    category VARCHAR(50),
    summary VARCHAR(500),
    actor_name VARCHAR(255),
    ip_address VARCHAR(45),
    entity_type VARCHAR(50),
    entity_id VARCHAR(64)
)
"""

def _insert_user(db, user_id, **kw):
    row = User(
        id=user_id,
        email=kw.get("email", f"u{user_id}@test.ru"),
        public_code=f"P{user_id}",
        is_admin=kw.get("is_admin", False),
        is_director=kw.get("is_director", False),
        is_employee=kw.get("is_employee", False),
        organization_id=kw.get("organization_id"),
        cabinet_seller_enabled=kw.get("cabinet_seller_enabled", False),
        cabinet_autoservice_enabled=kw.get("cabinet_autoservice_enabled", False),
    )
    db.add(row)
    db.commit()
    return row


def _insert_notif(db, user_id, event_type, url=None, is_read=False):
    row = UserNotification(
        user_id=user_id,
        event_type=event_type,
        title=event_type,
        url=url,
        is_read=is_read,
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    db.add(row)
    db.commit()
    return row


class ScopedFeedTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        with self.engine.begin() as conn:
            conn.execute(text(USERS_DDL))
            conn.execute(text(NOTIF_DDL))
        self.Session = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = self.Session()
        self.user = _insert_user(self.db, 1)
        # Рабочие события продавца и автосервиса + клиентские + чаты разных источников
        _insert_notif(self.db, 1, "new_order_seller", "/sales/orders?order=1")
        _insert_notif(self.db, 1, "return_request_seller", "/sales/returns")
        _insert_notif(self.db, 1, "stock_low", "/my-parts")
        _insert_notif(self.db, 1, "avito_messenger", "/chats?source=organization&chatId=9")
        _insert_notif(self.db, 1, "autoservice_new_inspection", "/autoservice/inspections?booking=2")
        _insert_notif(self.db, 1, "autoservice_planner_daily", "/autoservice/planner")
        _insert_notif(self.db, 1, "autoservice_booking_cancelled_staff", "/autoservice/inspections")
        _insert_notif(self.db, 1, "order_status_buyer", "/purchases/orders?order=3")
        _insert_notif(self.db, 1, "autoservice_booking_accepted", "/garage/repairs")
        _insert_notif(self.db, 1, "chat_message", "/chats?source=autoservice&chatId=5")
        _insert_notif(self.db, 1, "chat_message", "/chats?source=organization&chatId=6")
        _insert_notif(self.db, 1, "chat_message", "/chats?source=garage&chatId=7")
        _insert_notif(self.db, 1, "chat_message", None)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _feed_types(self, scope):
        result = notif_router.list_notification_feed(
            limit=100, offset=0, categories=None, scope=scope,
            db=self.db, current_user=self.user,
        )
        return result.items, result.unread_count

    def test_no_scope_returns_everything(self):
        items, unread = self._feed_types(None)
        self.assertEqual(len(items), 13)
        self.assertEqual(unread, 13)

    def test_buyer_scope_excludes_staff_events_and_org_chats(self):
        items, _ = self._feed_types("buyer")
        types_urls = [(i.event_type, i.url) for i in items]
        types = [t for t, _ in types_urls]
        self.assertNotIn("new_order_seller", types)
        self.assertNotIn("stock_low", types)
        self.assertNotIn("avito_messenger", types)
        self.assertNotIn("autoservice_new_inspection", types)
        self.assertNotIn("autoservice_planner_daily", types)
        self.assertNotIn("autoservice_booking_cancelled_staff", types)
        # клиентские события остаются
        self.assertIn("order_status_buyer", types)
        self.assertIn("autoservice_booking_accepted", types)
        # чаты: organization скрыт, garage/autoservice/без url — видны
        chat_urls = [u for t, u in types_urls if t == "chat_message"]
        self.assertNotIn("/chats?source=organization&chatId=6", chat_urls)
        self.assertIn("/chats?source=garage&chatId=7", chat_urls)
        self.assertIn("/chats?source=autoservice&chatId=5", chat_urls)
        self.assertIn(None, chat_urls)

    def test_seller_scope_excludes_autoservice_staff_and_chats(self):
        items, _ = self._feed_types("seller")
        types = [i.event_type for i in items]
        self.assertNotIn("autoservice_new_inspection", types)
        self.assertNotIn("autoservice_planner_daily", types)
        self.assertNotIn("autoservice_booking_cancelled_staff", types)
        # рабочие события продавца остаются
        self.assertIn("new_order_seller", types)
        self.assertIn("stock_low", types)
        chat_urls = [i.url for i in items if i.event_type == "chat_message"]
        self.assertNotIn("/chats?source=autoservice&chatId=5", chat_urls)
        self.assertIn("/chats?source=organization&chatId=6", chat_urls)
        self.assertIn("/chats?source=garage&chatId=7", chat_urls)

    def test_autoservice_scope_excludes_seller_staff_events(self):
        items, _ = self._feed_types("autoservice")
        types = [i.event_type for i in items]
        self.assertNotIn("new_order_seller", types)
        self.assertNotIn("return_request_seller", types)
        self.assertNotIn("stock_low", types)
        self.assertNotIn("avito_messenger", types)
        self.assertIn("autoservice_new_inspection", types)
        self.assertIn("autoservice_planner_daily", types)
        chat_urls = [i.url for i in items if i.event_type == "chat_message"]
        self.assertIn("/chats?source=autoservice&chatId=5", chat_urls)

    def test_unread_count_respects_scope(self):
        _, unread_buyer = self._feed_types("buyer")
        _, unread_all = self._feed_types(None)
        self.assertLess(unread_buyer, unread_all)


class MainOrgEmployeeCabinetsTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        with self.engine.begin() as conn:
            conn.execute(text(USERS_DDL))
            conn.execute(text(EVENT_LOG_DDL))
        self.Session = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = self.Session()
        # директор-админ главной организации
        self.admin = _insert_user(
            self.db, 1, is_admin=True, is_director=True, organization_id="ORG1"
        )
        # сотрудник главной организации
        self.employee = _insert_user(
            self.db, 2, is_employee=True, organization_id="ORG1", email="emp@test.ru"
        )
        # сотрудник другой организации
        self.outsider = _insert_user(
            self.db, 3, is_employee=True, organization_id="ORG2", email="out@test.ru"
        )

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_list_returns_only_main_org_employees(self):
        rows = get_main_org_employees(current_user=self.admin, db=self.db)
        ids = [r["id"] for r in rows]
        self.assertEqual(ids, [2])
        self.assertFalse(rows[0]["cabinet_seller_enabled"])
        self.assertFalse(rows[0]["cabinet_autoservice_enabled"])

    def test_patch_enables_and_disables_cabinets(self):
        payload = MainOrgEmployeeCabinetsUpdate(cabinet_seller_enabled=True)
        row = update_main_org_employee_cabinets(
            self.employee.id, payload, current_user=self.admin, db=self.db
        )
        self.assertTrue(row["cabinet_seller_enabled"])
        self.assertFalse(row["cabinet_autoservice_enabled"])

        payload = MainOrgEmployeeCabinetsUpdate(
            cabinet_seller_enabled=False, cabinet_autoservice_enabled=True
        )
        row = update_main_org_employee_cabinets(
            self.employee.id, payload, current_user=self.admin, db=self.db
        )
        self.assertFalse(row["cabinet_seller_enabled"])
        self.assertTrue(row["cabinet_autoservice_enabled"])

    def test_patch_outsider_returns_404(self):
        payload = MainOrgEmployeeCabinetsUpdate(cabinet_seller_enabled=True)
        with self.assertRaises(HTTPException) as ctx:
            update_main_org_employee_cabinets(
                self.outsider.id, payload, current_user=self.admin, db=self.db
            )
        self.assertEqual(ctx.exception.status_code, 404)

    def test_patch_missing_user_returns_404(self):
        payload = MainOrgEmployeeCabinetsUpdate(cabinet_seller_enabled=True)
        with self.assertRaises(HTTPException):
            update_main_org_employee_cabinets(
                999, payload, current_user=self.admin, db=self.db
            )


if __name__ == "__main__":
    unittest.main()
