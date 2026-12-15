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
            self.assertGreaterEqual(len(token), 30)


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
        text = svc.build_sms_text(
            invoice_number="42",
            invoice_total="15 000,00",
            seller_name="Автосервис",
            public_url="https://svoygarage.ru/server/api/invoice-share/abc",
        )
        self.assertIn("№42", text)
        self.assertIn("15 000,00", text)
        self.assertIn("Автосервис", text)
        self.assertIn("https://svoygarage.ru/server/api/invoice-share/abc", text)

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
