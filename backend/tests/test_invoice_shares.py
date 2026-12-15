import sys
import types
import unittest

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.ModuleType("fcntl")

from fastapi import HTTPException

from app.services import invoice_share_service as svc
from app.services.invoice_telegram_bot import parse_update_message
from app.services.invoice_max_bot import parse_update
from app.routers.max_invoice_webhook import (
    build_webhook_secret as build_max_secret,
    extract_inv_token_from_payload,
)
from app.routers.telegram_invoice_webhook import build_webhook_secret as build_tg_secret


class ValidatePdfTests(unittest.TestCase):
    def test_valid_pdf(self):
        svc.validate_pdf_bytes(b"%PDF-1.4 test content")

    def test_empty_rejected(self):
        with self.assertRaises(HTTPException):
            svc.validate_pdf_bytes(b"")

    def test_non_pdf_rejected(self):
        with self.assertRaises(HTTPException):
            svc.validate_pdf_bytes(b"<html>not a pdf</html>")

    def test_too_large_rejected(self):
        with self.assertRaises(HTTPException):
            svc.validate_pdf_bytes(b"%PDF" + b"x" * (svc.MAX_PDF_SIZE))


class TokenTests(unittest.TestCase):
    def test_token_unique_and_urlsafe(self):
        tokens = {svc.generate_share_token() for _ in range(100)}
        self.assertEqual(len(tokens), 100)
        for token in tokens:
            self.assertTrue(all(c.isalnum() or c in "-_" for c in token))
            self.assertGreaterEqual(len(token), 14)


class StartTokenExtractionTests(unittest.TestCase):
    def test_valid_start(self):
        token = "abcDEF123_-xyz"
        self.assertEqual(svc.extract_inv_token_from_start(f"/start inv_{token}"), token)

    def test_plain_start(self):
        self.assertIsNone(svc.extract_inv_token_from_start("/start"))

    def test_other_text(self):
        self.assertIsNone(svc.extract_inv_token_from_start("привет"))
        self.assertIsNone(svc.extract_inv_token_from_start(""))

    def test_bad_payload(self):
        self.assertIsNone(svc.extract_inv_token_from_start("/start inv_x"))
        self.assertIsNone(svc.extract_inv_token_from_start("/start other_token123456"))


class SmsTextTests(unittest.TestCase):
    def test_full_text(self):
        url = svc.build_public_share_url(svc.generate_share_token())
        text = svc.build_sms_text(
            invoice_number="42",
            invoice_total="15 000,00",
            seller_name="Автосервис",
            public_url=url,
        )
        self.assertIn(" 42", text)
        self.assertIn("15 000,00р", text)
        self.assertIn(url, text)
        self.assertNotIn("Автосервис", text)  # продавец убран ради одного сегмента
        self.assertLessEqual(len(text), 70)  # один SMS-сегмент UCS-2

    def test_minimal_text(self):
        text = svc.build_sms_text(
            invoice_number="", invoice_total="", seller_name="", public_url="https://x/abc"
        )
        self.assertEqual(text, "Счёт: https://x/abc")


class DeepLinkTests(unittest.TestCase):
    def test_telegram_link(self):
        link = svc.build_telegram_deep_link("my_bot", "tok123")
        self.assertEqual(link, "https://t.me/my_bot?start=inv_tok123")

    def test_max_link(self):
        link = svc.build_max_deep_link("mybot", "tok123")
        self.assertEqual(link, "https://max.ru/mybot?start=inv_tok123")


class TelegramUpdateParsingTests(unittest.TestCase):
    def test_start_with_token(self):
        body = {"message": {"chat": {"id": 12345}, "text": "/start inv_abc123def456"}}
        chat_id, text = parse_update_message(body)
        self.assertEqual(chat_id, 12345)
        self.assertEqual(text, "/start inv_abc123def456")

    def test_no_message(self):
        chat_id, text = parse_update_message({"update_id": 1})
        self.assertIsNone(chat_id)
        self.assertEqual(text, "")

    def test_non_text_message(self):
        body = {"message": {"chat": {"id": 7}, "photo": []}}
        chat_id, text = parse_update_message(body)
        self.assertEqual(chat_id, 7)
        self.assertEqual(text, "")


class MaxUpdateParsingTests(unittest.TestCase):
    def test_bot_started_with_payload(self):
        body = {
            "update_type": "bot_started",
            "chat_id": 999,
            "payload": "inv_abc123def456",
        }
        update_type, chat_id, payload = parse_update(body)
        self.assertEqual(update_type, "bot_started")
        self.assertEqual(chat_id, 999)
        self.assertEqual(payload, "inv_abc123def456")

    def test_message_created(self):
        body = {
            "update_type": "message_created",
            "message": {"recipient": {"chat_id": 5}, "text": "привет"},
        }
        update_type, chat_id, text = parse_update(body)
        self.assertEqual(update_type, "message_created")
        self.assertEqual(chat_id, 5)
        self.assertEqual(text, "привет")

    def test_unknown_update(self):
        update_type, chat_id, payload = parse_update({"update_type": "bot_added"})
        self.assertEqual(update_type, "bot_added")
        self.assertIsNone(chat_id)


class MaxPayloadExtractionTests(unittest.TestCase):
    def test_valid_payload(self):
        self.assertEqual(extract_inv_token_from_payload("inv_abc123def45"), "abc123def45")

    def test_invalid_payload(self):
        self.assertIsNone(extract_inv_token_from_payload("hello"))
        self.assertIsNone(extract_inv_token_from_payload(""))
        self.assertIsNone(extract_inv_token_from_payload("inv_x"))


class WebhookSecretTests(unittest.TestCase):
    def test_tg_secret_stable(self):
        self.assertEqual(build_tg_secret("token1"), build_tg_secret("token1"))
        self.assertNotEqual(build_tg_secret("token1"), build_tg_secret("token2"))
        self.assertLessEqual(len(build_tg_secret("token1")), 64)

    def test_max_secret_stable(self):
        self.assertEqual(build_max_secret("token1"), build_max_secret("token1"))
        self.assertNotEqual(build_max_secret("token1"), build_max_secret("token2"))


class ResolveSharePathTests(unittest.TestCase):
    def test_traversal_rejected(self):
        with self.assertRaises(HTTPException):
            svc.resolve_share_path("../../etc/passwd")

    def test_absolute_inside_ok(self):
        path = svc.UPLOADS_DIR / "abc.pdf"
        resolved = svc.resolve_share_path(str(path))
        self.assertEqual(resolved.name, "abc.pdf")


if __name__ == "__main__":
    unittest.main()


class ParseUpdateFullTests(unittest.TestCase):
    def test_full_parse_with_user_fields(self):
        from app.services.invoice_telegram_bot import parse_update_message_full

        body = {
            "update_id": 100,
            "message": {
                "chat": {
                    "id": 123456,
                    "username": "ivan",
                    "first_name": "Иван",
                    "last_name": "Петров",
                },
                "text": "/start inv_abc",
            },
        }
        chat_id, text, username, first, last = parse_update_message_full(body)
        self.assertEqual(chat_id, 123456)
        self.assertEqual(text, "/start inv_abc")
        self.assertEqual(username, "ivan")
        self.assertEqual(first, "Иван")
        self.assertEqual(last, "Петров")

    def test_full_parse_no_message(self):
        from app.services.invoice_telegram_bot import parse_update_message_full

        chat_id, text, _u, _f, _l = parse_update_message_full({"update_id": 1})
        self.assertIsNone(chat_id)
        self.assertEqual(text, "")

    def test_backward_compatible_parse(self):
        body = {"message": {"chat": {"id": 5}, "text": "привет"}}
        chat_id, text = parse_update_message(body)
        self.assertEqual(chat_id, 5)
        self.assertEqual(text, "привет")


class PollingOffsetTests(unittest.TestCase):
    def test_offset_roundtrip(self):
        import os
        import tempfile

        from app.services import invoice_telegram_polling as polling

        with tempfile.TemporaryDirectory() as tmp:
            original = polling._OFFSET_FILE
            polling._OFFSET_FILE = os.path.join(tmp, "offset.json")
            try:
                self.assertIsNone(polling._read_offset())
                polling._write_offset(777)
                self.assertEqual(polling._read_offset(), 777)
            finally:
                polling._OFFSET_FILE = original


class UpsertBotChatTests(unittest.TestCase):
    def _make_db(self):
        import os
        import tempfile

        os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
        fd, path = tempfile.mkstemp(suffix=".db")
        os.close(fd)
        os.unlink(path)  # sqlite создаст сам при connect
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker

        from app.db.database import Base
        from app.models.autoservice_invoice_bot_chat import AutoserviceInvoiceBotChat  # noqa

        engine = create_engine(f"sqlite:///{path}")
        Base.metadata.create_all(engine, tables=[AutoserviceInvoiceBotChat.__table__])
        session = sessionmaker(bind=engine)()
        self.addCleanup(lambda: (session.close(), engine.dispose(), os.path.exists(path) and os.unlink(path)))
        return session

    def test_insert_and_update(self):
        from app.models.autoservice_invoice_bot_chat import AutoserviceInvoiceBotChat
        from app.services.invoice_bot_chats import upsert_bot_chat

        db = self._make_db()
        upsert_bot_chat(db, "telegram", 42, username="ivan", first_name="Иван")
        db.commit()
        row = db.query(AutoserviceInvoiceBotChat).filter_by(channel="telegram", chat_id=42).one()
        self.assertEqual(row.username, "ivan")
        first_seen = row.created_at

        upsert_bot_chat(db, "telegram", 42, username="", first_name="Иван")
        db.commit()
        rows = db.query(AutoserviceInvoiceBotChat).filter_by(channel="telegram", chat_id=42).all()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].username, "ivan")  # пустой апдейт не затирает
        self.assertIsNotNone(rows[0].last_seen_at)
        self.assertIsNotNone(first_seen)

    def test_channels_isolated(self):
        from app.models.autoservice_invoice_bot_chat import AutoserviceInvoiceBotChat
        from app.services.invoice_bot_chats import upsert_bot_chat

        db = self._make_db()
        upsert_bot_chat(db, "telegram", 42)
        upsert_bot_chat(db, "max", 42)
        db.commit()
        count = db.query(AutoserviceInvoiceBotChat).filter_by(chat_id=42).count()
        self.assertEqual(count, 2)
