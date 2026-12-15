"""Переадресация ответов клиентов на счета автосервисов.

Конвейер: клиент отвечает на письмо со счётом → ответ попадает в общий
ящик support@ → этот модуль забирает непрочитанные письма по IMAP,
сопоставляет их с записями autoservice_invoice_emails (по заголовкам
In-Reply-To/References, затем по маркеру sg-inv-* в теме/теле) и
пересылает письмо на forwarding_email организации.

Письма, не связанные со счетами, не трогаем (остаются непрочитанными).
"""
from __future__ import annotations

import imaplib
import logging
import re
import ssl
from datetime import datetime, timezone
from email import message_from_bytes
from email.header import decode_header, make_header
from email.encoders import encode_base64
from email.message import Message
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.autoservice_invoice_email import AutoserviceInvoiceEmail
from app.models.autoservice_settings import AutoserviceSettings

logger = logging.getLogger(__name__)

TOKEN_RE = re.compile(r"sg-inv-[0-9a-f]{8}", re.IGNORECASE)
MESSAGE_ID_RE = re.compile(r"<[^<>\s]+@[^<>\s]+>")
MAX_BULK_SCAN = 200  # защитный лимит писем за один прогон


def resolve_imap_config() -> tuple[str, int, str, str] | None:
    """IMAP-настройки с fallback на SMTP-креды того же ящика."""
    user = settings.IMAP_USER or settings.EMAIL_HOST_USER
    password = settings.IMAP_PASSWORD or settings.EMAIL_HOST_PASSWORD
    host = settings.IMAP_HOST
    if not host:
        smtp_host = settings.EMAIL_HOST or ""
        host = "imap." + smtp_host[len("smtp."):] if smtp_host.startswith("smtp.") else smtp_host
    if not host or not user or not password:
        return None
    return host, settings.IMAP_PORT, user, password


def extract_message_ids(msg: Message) -> list[str]:
    """Message-ID из In-Reply-To/References (угловые скобки опциональны)."""
    ids: list[str] = []
    for header in ("In-Reply-To", "References"):
        raw = msg.get(header)
        if not raw:
            continue
        for match in MESSAGE_ID_RE.findall(raw):
            ids.append(match)
    return ids


def _decode_text_part(part: Message) -> str:
    payload = part.get_payload(decode=True) or b""
    charset = part.get_content_charset() or "utf-8"
    try:
        return payload.decode(charset, errors="replace")
    except (LookupError, ValueError):
        return payload.decode("utf-8", errors="replace")


def extract_text_body(msg: Message, limit: int = 20000) -> str:
    """Склеенный текст text/plain-частей письма (для поиска маркера)."""
    chunks: list[str] = []
    if msg.is_multipart():
        for part in msg.walk():
            if part.get_content_type() == "text/plain" and part.get_content_disposition() != "attachment":
                chunks.append(_decode_text_part(part))
    elif msg.get_content_type() == "text/plain":
        chunks.append(_decode_text_part(msg))
    text = "\n".join(chunks)
    return text[:limit]


def extract_reference_token(msg: Message) -> str | None:
    subject = decode_str(msg.get("Subject") or "")
    match = TOKEN_RE.search(subject)
    if match:
        return match.group(0).lower()
    body = extract_text_body(msg)
    match = TOKEN_RE.search(body)
    if match:
        return match.group(0).lower()
    return None


def decode_str(value: str) -> str:
    try:
        return str(make_header(decode_header(value)))
    except Exception:
        return value


def find_invoice_email(
    db: Session,
    msg: Message,
) -> AutoserviceInvoiceEmail | None:
    """Сопоставить входящее письмо отправленному счёту."""
    for message_id in extract_message_ids(msg):
        row = (
            db.query(AutoserviceInvoiceEmail)
            .filter(AutoserviceInvoiceEmail.message_id == message_id)
            .first()
        )
        if row:
            return row
    token = extract_reference_token(msg)
    if token:
        return (
            db.query(AutoserviceInvoiceEmail)
            .filter(AutoserviceInvoiceEmail.reference_token == token)
            .first()
        )
    return None


def build_forward_message(
    original: Message,
    invoice: AutoserviceInvoiceEmail,
    forwarding_email: str,
) -> MIMEMultipart:
    """Собрать пересылку ответа клиента на ящик автосервиса."""
    from_addr = decode_str(original.get("From") or "")
    date_str = original.get("Date") or ""
    subject = decode_str(original.get("Subject") or "")
    body_text = extract_text_body(original, limit=100000)

    forward = MIMEMultipart("mixed")
    forward["From"] = settings.EMAIL_FROM
    forward["To"] = forwarding_email
    forward["Subject"] = f"Ответ клиента на счёт: {subject}" if subject else "Ответ клиента на счёт"

    header_text = (
        f"Ответ на счёт (заказ-наряд #{invoice.repair_order_id}).\n"
        f"От: {from_addr}\n"
        f"Кому: {invoice.recipient_email}\n"
        f"Дата: {date_str}\n\n"
        f"----- Исходное письмо -----\n\n"
    )
    forward.attach(MIMEText(header_text + body_text, "plain", "utf-8"))

    # Копируем вложения оригинала
    for part in original.walk() if original.is_multipart() else []:
        if part.get_content_disposition() != "attachment":
            continue
        payload = part.get_payload(decode=True)
        if not payload:
            continue
        maintype, _, subtype = part.get_content_type().partition("/")
        attachment = MIMEBase(maintype or "application", subtype or "octet-stream")
        attachment.set_payload(payload)
        encode_base64(attachment)
        filename = part.get_filename()
        if filename:
            attachment.add_header("Content-Disposition", "attachment", filename=decode_str(filename))
        else:
            attachment.add_header("Content-Disposition", "attachment")
        forward.attach(attachment)

    return forward


def _forward_message(forward: MIMEMultipart, forwarding_email: str) -> bool:
    """Доставка пересылки через SMTP (переиспользуем _deliver_email)."""
    from app.utils.email import _deliver_email

    return _deliver_email(forward, forwarding_email)


def process_inbox(db: Session, *, limit: int = MAX_BULK_SCAN) -> dict:
    """Один прогон по входящим. Возвращает статистику для логов."""
    stats = {"scanned": 0, "forwarded": 0, "unmatched": 0, "errors": 0, "skipped": False}
    if not settings.INVOICE_REPLY_FORWARD_ENABLED:
        stats["skipped"] = True
        return stats

    config = resolve_imap_config()
    if not config:
        logger.warning("IMAP не настроен — переадресация ответов на счета пропущена")
        stats["skipped"] = True
        return stats

    host, port, user, password = config
    conn = None
    try:
        context = ssl.create_default_context()
        conn = imaplib.IMAP4_SSL(host, port, ssl_context=context)
        conn.login(user, password)
        conn.select("INBOX")
        status_, data = conn.search(None, "UNSEEN")
        if status_ != "OK":
            logger.warning("IMAP search failed: %s", status_)
            return stats

        uids = data[0].split()[:limit]
        for uid in uids:
            stats["scanned"] += 1
            try:
                status_, msg_data = conn.fetch(uid, "(RFC822)")
                if status_ != "OK" or not msg_data or not msg_data[0]:
                    stats["errors"] += 1
                    continue
                raw = msg_data[0][1]
                msg = message_from_bytes(raw)

                invoice = find_invoice_email(db, msg)
                if not invoice:
                    stats["unmatched"] += 1
                    continue

                settings_row = (
                    db.query(AutoserviceSettings)
                    .filter(AutoserviceSettings.organization_id == invoice.organization_id)
                    .first()
                )
                forwarding_email = (settings_row.forwarding_email if settings_row else None) or ""
                if not forwarding_email:
                    logger.info(
                        "Ответ на счёт %s: у организации %s нет forwarding_email — пропуск",
                        invoice.reference_token,
                        invoice.organization_id,
                    )
                    stats["unmatched"] += 1
                    continue

                forward = build_forward_message(msg, invoice, forwarding_email)
                if _forward_message(forward, forwarding_email):
                    conn.store(uid, "+FLAGS", "\\Seen")
                    invoice.replied_at = datetime.now(timezone.utc)
                    db.commit()
                    stats["forwarded"] += 1
                    logger.info(
                        "Переадресован ответ на счёт %s → %s",
                        invoice.reference_token,
                        forwarding_email,
                    )
                else:
                    stats["errors"] += 1
            except Exception as exc:
                db.rollback()
                stats["errors"] += 1
                logger.exception("Ошибка обработки входящего письма uid=%s: %s", uid, exc)
    except Exception as exc:
        logger.exception("IMAP-прогон переадресации не удался: %s", exc)
        stats["errors"] += 1
    finally:
        if conn is not None:
            try:
                conn.logout()
            except Exception:
                pass
    return stats
