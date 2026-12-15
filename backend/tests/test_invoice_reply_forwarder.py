import unittest
from email.message import Message
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from unittest.mock import MagicMock, patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.models.autoservice_invoice_email import AutoserviceInvoiceEmail
from app.services import invoice_reply_forwarder as forwarder


def _plain_message(
    subject="Re: Счёт",
    body="Здравствуйте!",
    in_reply_to=None,
    references=None,
) -> Message:
    msg = MIMEText(body, "plain", "utf-8")
    msg["Subject"] = subject
    msg["From"] = "client@example.com"
    if in_reply_to:
        msg["In-Reply-To"] = in_reply_to
    if references:
        msg["References"] = references
    return msg


class ExtractMessageIdsTests(unittest.TestCase):
    def test_extracts_in_reply_to(self):
        msg = _plain_message(in_reply_to="<sg-inv-abcd1234@svoygarage.ru>")
        self.assertEqual(
            forwarder.extract_message_ids(msg),
            ["<sg-inv-abcd1234@svoygarage.ru>"],
        )

    def test_extracts_multiple_references(self):
        msg = _plain_message(
            references="<other@x.ru> <sg-inv-abcd1234@svoygarage.ru>",
        )
        ids = forwarder.extract_message_ids(msg)
        self.assertIn("<sg-inv-abcd1234@svoygarage.ru>", ids)
        self.assertIn("<other@x.ru>", ids)

    def test_no_headers_returns_empty(self):
        self.assertEqual(forwarder.extract_message_ids(_plain_message()), [])


class ExtractReferenceTokenTests(unittest.TestCase):
    def test_token_in_subject(self):
        msg = _plain_message(subject="Re: счёт sg-inv-abcd1234")
        self.assertEqual(forwarder.extract_reference_token(msg), "sg-inv-abcd1234")

    def test_token_in_quoted_body(self):
        body = "мой ответ\n\n> спасибо!\n> ref: sg-inv-cafe0001\n> прочее"
        msg = _plain_message(body=body)
        self.assertEqual(forwarder.extract_reference_token(msg), "sg-inv-cafe0001")

    def test_token_case_insensitive(self):
        msg = _plain_message(body="SG-INV-ABCD1234")
        self.assertEqual(forwarder.extract_reference_token(msg), "sg-inv-abcd1234")

    def test_no_token_returns_none(self):
        self.assertIsNone(forwarder.extract_reference_token(_plain_message()))


class FindInvoiceEmailTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite:///:memory:")
        AutoserviceInvoiceEmail.__table__.create(bind=engine)
        self.session = sessionmaker(bind=engine)()
        self.row = AutoserviceInvoiceEmail(
            organization_id="org1",
            repair_order_id=42,
            recipient_email="client@example.com",
            subject="Счёт",
            message_id="<sg-inv-abcd1234@svoygarage.ru>",
            reference_token="sg-inv-abcd1234",
            status="sent",
        )
        self.session.add(self.row)
        self.session.commit()

    def tearDown(self):
        self.session.close()

    def test_match_by_in_reply_to(self):
        msg = _plain_message(in_reply_to="<sg-inv-abcd1234@svoygarage.ru>")
        found = forwarder.find_invoice_email(self.session, msg)
        self.assertIsNotNone(found)
        self.assertEqual(found.id, self.row.id)

    def test_match_by_token_in_body(self):
        msg = _plain_message(body="ответ\n> ref: sg-inv-abcd1234")
        found = forwarder.find_invoice_email(self.session, msg)
        self.assertIsNotNone(found)
        self.assertEqual(found.id, self.row.id)

    def test_no_match_returns_none(self):
        msg = _plain_message(body="просто письмо")
        self.assertIsNone(forwarder.find_invoice_email(self.session, msg))

    def test_header_match_preferred_over_foreign_token(self):
        msg = _plain_message(
            in_reply_to="<sg-inv-abcd1234@svoygarage.ru>",
            body="> ref: sg-inv-00000000",
        )
        found = forwarder.find_invoice_email(self.session, msg)
        self.assertEqual(found.reference_token, "sg-inv-abcd1234")


class BuildForwardMessageTests(unittest.TestCase):
    def test_forward_contains_original_text_and_headers(self):
        original = _plain_message(subject="Re: Счёт №5", body="Оплатил, проверьте")
        invoice = MagicMock()
        invoice.repair_order_id = 42
        invoice.recipient_email = "client@example.com"
        forward = forwarder.build_forward_message(original, invoice, "service@example.com")
        self.assertEqual(forward["To"], "service@example.com")
        self.assertIn("Re: Счёт №5", forward["Subject"])
        payload = forward.get_payload()
        text_part = payload[0].get_payload(decode=True).decode("utf-8")
        self.assertIn("client@example.com", text_part)
        self.assertIn("Оплатил, проверьте", text_part)

    def test_forward_copies_attachments(self):
        original = MIMEMultipart("mixed")
        original.attach(MIMEText("смотрите вложение", "plain", "utf-8"))
        from email.mime.application import MIMEApplication

        att = MIMEApplication(b"%PDF-fake", _subtype="pdf")
        att.add_header("Content-Disposition", "attachment", filename="pay.pdf")
        original.attach(att)
        original["Subject"] = "Re: Счёт"

        invoice = MagicMock()
        invoice.repair_order_id = 1
        invoice.recipient_email = "c@x.ru"
        forward = forwarder.build_forward_message(original, invoice, "s@x.ru")
        attachments = [
            part for part in forward.walk()
            if part.get_content_disposition() == "attachment"
        ]
        self.assertEqual(len(attachments), 1)
        self.assertEqual(attachments[0].get_payload(decode=True), b"%PDF-fake")


class ResolveImapConfigTests(unittest.TestCase):
    def test_fallback_to_smtp_credentials(self):
        with patch.object(forwarder.settings, "IMAP_HOST", None), \
             patch.object(forwarder.settings, "IMAP_USER", None), \
             patch.object(forwarder.settings, "IMAP_PASSWORD", None), \
             patch.object(forwarder.settings, "EMAIL_HOST", "smtp.example.com"), \
             patch.object(forwarder.settings, "EMAIL_HOST_USER", "u@x.ru"), \
             patch.object(forwarder.settings, "EMAIL_HOST_PASSWORD", "pw"), \
             patch.object(forwarder.settings, "IMAP_PORT", 993):
            host, port, user, password = forwarder.resolve_imap_config()
        self.assertEqual((host, port, user, password), ("imap.example.com", 993, "u@x.ru", "pw"))

    def test_explicit_imap_host_wins(self):
        with patch.object(forwarder.settings, "IMAP_HOST", "imap.custom.ru"), \
             patch.object(forwarder.settings, "IMAP_USER", "iu@x.ru"), \
             patch.object(forwarder.settings, "IMAP_PASSWORD", "ipw"), \
             patch.object(forwarder.settings, "IMAP_PORT", 993):
            host, port, user, password = forwarder.resolve_imap_config()
        self.assertEqual((host, user, password), ("imap.custom.ru", "iu@x.ru", "ipw"))


if __name__ == "__main__":
    unittest.main()
