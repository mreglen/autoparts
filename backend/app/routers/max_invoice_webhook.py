"""Публичный webhook MAX-бота выдачи счетов (без JWT)."""
from __future__ import annotations

import logging
import re
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.autoservice_invoice_share import AutoserviceInvoiceShare
from app.services.invoice_max_bot import (
    FALLBACK_TEXT,
    GREETING_TEXT,
    TOKEN_NOT_FOUND_TEXT,
    max_send_document,
    max_send_message,
    parse_update,
)
from app.services.invoice_share_service import resolve_share_path
from app.utils.site_settings_db import get_or_create_site_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/webhooks/max", tags=["MAX invoice webhook"])

INV_PAYLOAD_RE = re.compile(r"^inv_([A-Za-z0-9_\-]{10,64})$")


def extract_inv_token_from_payload(payload: str) -> str | None:
    if not payload:
        return None
    match = INV_PAYLOAD_RE.match(payload.strip())
    return match.group(1) if match else None


def build_webhook_secret(bot_token: str) -> str:
    """Стабильный секрет для проверки запросов на webhook (query-param)."""
    import hashlib

    return hashlib.sha256(f"sgmax:{bot_token}".encode()).hexdigest()[:48]


def _check_secret(query_secret: str | None, bot_token: str) -> bool:
    expected = build_webhook_secret(bot_token)
    return bool(query_secret) and secrets.compare_digest(query_secret, expected)


def deliver_share_pdf_max(db: Session, bot_token: str, chat_id: int, token: str) -> None:
    share = (
        db.query(AutoserviceInvoiceShare)
        .filter(AutoserviceInvoiceShare.token == token)
        .first()
    )
    now = datetime.now(timezone.utc)
    if not share or (share.expires_at and share.expires_at < now):
        max_send_message(bot_token, chat_id, TOKEN_NOT_FOUND_TEXT)
        return

    path = resolve_share_path(share.file_path)
    if not path.is_file():
        max_send_message(bot_token, chat_id, TOKEN_NOT_FOUND_TEXT)
        return

    filename = f"Счёт на оплату №{share.invoice_number or share.repair_order_id}.pdf"
    sent = max_send_document(bot_token, chat_id, path.read_bytes(), filename)
    if sent and share.status == "pending":
        share.status = "delivered"
        share.delivered_at = now
        db.commit()


@router.post("/invoice-bot")
async def max_invoice_webhook(
    request: Request,
    db: Session = Depends(get_db),
    secret: str | None = Query(default=None),
):
    site_settings = get_or_create_site_settings(db)
    bot_token = (getattr(site_settings, "max_invoice_bot_token", None) or "").strip()
    if not bot_token:
        logger.warning("MAX invoice webhook: бот не настроен")
        return {"ok": True, "ignored": True}

    if not _check_secret(secret, bot_token):
        logger.warning("MAX invoice webhook: неверный secret")
        return {"ok": True, "ignored": True}

    try:
        body = await request.json()
    except Exception:
        return {"ok": True, "ignored": True}
    if not isinstance(body, dict):
        return {"ok": True, "ignored": True}

    update_type, chat_id, payload_or_text = parse_update(body)
    if chat_id is None:
        return {"ok": True, "ignored": True}

    if update_type == "bot_started":
        inv_token = extract_inv_token_from_payload(payload_or_text)
        if inv_token:
            deliver_share_pdf_max(db, bot_token, chat_id, inv_token)
        else:
            max_send_message(bot_token, chat_id, GREETING_TEXT)
    elif update_type == "message_created" and payload_or_text:
        max_send_message(bot_token, chat_id, FALLBACK_TEXT)
    return {"ok": True}
