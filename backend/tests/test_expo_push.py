import unittest
from unittest.mock import MagicMock, patch

import app.models  # noqa: F401

from app.schemas.notification import ExpoPushTokenRegister, ExpoPushTokenUnregister
from app.services.expo_push import send_expo_push


def _row(token: str, user_id: int = 1) -> MagicMock:
    row = MagicMock()
    row.token = token
    row.user_id = user_id
    row.is_active = True
    row.last_used = None
    return row


def _db_with_tokens(rows):
    db = MagicMock()
    db.query.return_value.filter.return_value.all.return_value = rows
    return db


class SendExpoPushTests(unittest.TestCase):
    def test_sends_payload_for_active_tokens(self):
        rows = [_row("ExponentPushToken[aaa]"), _row("ExponentPushToken[bbb]")]
        db = _db_with_tokens(rows)
        resp = MagicMock(status_code=200)
        resp.json.return_value = {
            "data": [{"status": "ok"}, {"status": "ok"}]
        }

        with patch("app.services.expo_push.requests.post", return_value=resp) as post:
            send_expo_push(db, 7, {"title": "T", "body": "B", "chatId": 5})

        post.assert_called_once()
        payload = post.call_args.kwargs["json"]
        self.assertEqual(len(payload), 2)
        self.assertEqual(payload[0]["to"], "ExponentPushToken[aaa]")
        self.assertEqual(payload[0]["title"], "T")
        self.assertEqual(payload[0]["data"]["chatId"], 5)
        db.commit.assert_called()

    def test_no_tokens_no_request(self):
        db = _db_with_tokens([])
        with patch("app.services.expo_push.requests.post") as post:
            send_expo_push(db, 7, {"title": "T"})
        post.assert_not_called()

    def test_device_not_registered_deactivates_token(self):
        row = _row("ExponentPushToken[dead]")
        db = _db_with_tokens([row])
        resp = MagicMock(status_code=200)
        resp.json.return_value = {
            "data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}]
        }

        with patch("app.services.expo_push.requests.post", return_value=resp):
            send_expo_push(db, 7, {"title": "T"})

        self.assertFalse(row.is_active)

    def test_http_error_does_not_raise(self):
        db = _db_with_tokens([_row("ExponentPushToken[aaa]")])
        resp = MagicMock(status_code=500, text="boom")
        with patch("app.services.expo_push.requests.post", return_value=resp):
            send_expo_push(db, 7, {"title": "T"})  # не должно кидать

    def test_disabled_by_settings(self):
        db = _db_with_tokens([_row("ExponentPushToken[aaa]")])
        with patch(
            "app.services.expo_push.settings",
            MagicMock(EXPO_PUSH_ENABLED=False),
        ), patch("app.services.expo_push.requests.post") as post:
            send_expo_push(db, 7, {"title": "T"})
        post.assert_not_called()


class ExpoPushEndpointsTests(unittest.TestCase):
    def _import_endpoints(self):
        try:
            from app.routers import notifications as router
        except ModuleNotFoundError as exc:
            self.skipTest(f"notifications router deps not installed: {exc.name}")
        return router

    def test_register_creates_new_token(self):
        register_expo_push_token = self._import_endpoints().register_expo_push_token

        db = MagicMock()
        db.query.return_value.filter.return_value.first.return_value = None
        user = MagicMock(id=42)

        register_expo_push_token(
            ExpoPushTokenRegister(token="ExponentPushToken[xyz]", platform="ios"),
            db=db,
            current_user=user,
        )

        added = db.add.call_args.args[0]
        self.assertEqual(added.user_id, 42)
        self.assertEqual(added.token, "ExponentPushToken[xyz]")
        self.assertEqual(added.app_kind, "autoservice")
        db.commit.assert_called()

    def test_register_reactivates_existing_token(self):
        register_expo_push_token = self._import_endpoints().register_expo_push_token

        existing = _row("ExponentPushToken[xyz]", user_id=1)
        existing.is_active = False
        db = MagicMock()
        db.query.return_value.filter.return_value.first.return_value = existing
        user = MagicMock(id=42)

        register_expo_push_token(
            ExpoPushTokenRegister(token="ExponentPushToken[xyz]", platform="android"),
            db=db,
            current_user=user,
        )

        self.assertEqual(existing.user_id, 42)
        self.assertEqual(existing.platform, "android")
        self.assertTrue(existing.is_active)
        db.add.assert_not_called()

    def test_register_rejects_empty_token(self):
        from fastapi import HTTPException

        register_expo_push_token = self._import_endpoints().register_expo_push_token

        db = MagicMock()
        with self.assertRaises(HTTPException):
            register_expo_push_token(
                ExpoPushTokenRegister(token="  "),
                db=db,
                current_user=MagicMock(id=1),
            )

    def test_unregister_deactivates(self):
        unregister_expo_push_token = self._import_endpoints().unregister_expo_push_token

        db = MagicMock()
        unregister_expo_push_token(
            ExpoPushTokenUnregister(token="ExponentPushToken[xyz]"),
            db=db,
            current_user=MagicMock(id=1),
        )
        db.query.return_value.filter.return_value.update.assert_called_once_with(
            {"is_active": False}, synchronize_session=False
        )
        db.commit.assert_called()


if __name__ == "__main__":
    unittest.main()
