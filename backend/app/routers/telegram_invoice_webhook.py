"""Публичный webhook Telegram-бота выдачи счетов (без JWT)."""
from __future__ import annotations

import logging
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.autoservice_invoice_share import AutoserviceInvoiceShare
from app.services.invoice_share_service import extract_inv_token_from_start, resolve_share_path
from app.services.invoice_telegram_bot import (
    FALLBACK_TEXT,
    GREETING_TEXT,
    TOKEN_NOT_FOUND_TEXT,
    parse_update_message,
    tg_send_document,
    tg_send_message,
)
from app.utils.site_settings_db import get_or_create_site_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/webhooks/telegram", tags=["Telegram invoice webhook"])

TG_WEBHOOK_SECRET_PREFIX = "sgtg"


def build_webhook_secret(token: str) -> str:
    """Стабильный secret_token для setWebhook (производный от токена бота)."""
    import hashlib

    digest = hashlib.sha256(f"{TG_WEBHOOK_SECRET_PREFIX}:{token}".encode()).hexdigest()
    return digest[:64]


def _check_secret(request: Request, bot_token: str) -> bool:
    header = request.headers.get("X-Telegram-Bot-Api-Secret-Token") or ""
    expected = build_webhook_secret(bot_token)
    return bool(header) and secrets.compare_digest(header, expected)


def deliver_share_pdf_telegram(db: Session, bot_token: str, chat_id: int, token: str) -> None:
    share = (
        db.query(AutoserviceInvoiceShare)
        .filter(AutoserviceInvoiceShare.token == token)
        .first()
    )
    now = datetime.now(timezone.utc)
    if not share or (share.expires_at and share.expires_at < now):
        tg_send_message(bot_token, chat_id, TOKEN_NOT_FOUND_TEXT)
        return

    path = resolve_share_path(share.file_path)
    if not path.is_file():
        tg_send_message(bot_token, chat_id, TOKEN_NOT_FOUND_TEXT)
        return

    filename = f"Счёт на оплату №{share.invoice_number or share.repair_order_id}.pdf"
    sent = tg_send_document(bot_token, chat_id, path.read_bytes(), filename)
    if sent and share.status == "pending":
        share.status = "delivered"
        share.delivered_at = now
        db.commit()


@router.post("/invoice-bot")
async def telegram_invoice_webhook(request: Request, db: Session = Depends(get_db)):
    site_settings = get_or_create_site_settings(db)
    bot_token = (getattr(site_settings, "telegram_invoice_bot_token", None) or "").strip()
    if not bot_token:
        logger.warning("Telegram invoice webhook: бот не настроен")
        return {"ok": True, "ignored": True}

    if not _check_secret(request, bot_token):
        logger.warning("Telegram invoice webhook: неверный secret token")
        return {"ok": True, "ignored": True}

    try:
        body = await request.json()
    except Exception:
        return {"ok": True, "ignored": True}
    if not isinstance(body, dict):
        return {"ok": True, "ignored": True}

    chat_id, text = parse_update_message(body)
    if chat_id is None:
        return {"ok": True, "ignored": True}

    inv_token = extract_inv_token_from_start(text)
    if inv_token:
        deliver_share_pdf_telegram(db, bot_token, chat_id, inv_token)
    elif text.startswith("/start"):
        tg_send_message(bot_token, chat_id, GREETING_TEXT)
    elif text:
        tg_send_message(bot_token, chat_id, FALLBACK_TEXT)
    return {"ok": True}
