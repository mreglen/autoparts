"""Известные чаты ботов выдачи счетов: upsert + общая обработка апдейтов.

И webhook, и long polling используют process_telegram_update — логика
выдачи счетов идентична независимо от способа получения обновлений.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.autoservice_invoice_bot_chat import AutoserviceInvoiceBotChat
from app.services.invoice_share_service import extract_inv_token_from_start
from app.services.invoice_telegram_bot import (
    FALLBACK_TEXT,
    GREETING_TEXT,
    parse_update_message_full,
    tg_send_message,
)

logger = logging.getLogger(__name__)


def upsert_bot_chat(
    db: Session,
    channel: str,
    chat_id: int,
    username: str = "",
    first_name: str = "",
    last_name: str = "",
) -> None:
    now = datetime.now(timezone.utc)
    row = (
        db.query(AutoserviceInvoiceBotChat)
        .filter(
            AutoserviceInvoiceBotChat.channel == channel,
            AutoserviceInvoiceBotChat.chat_id == chat_id,
        )
        .first()
    )
    if row:
        row.last_seen_at = now
        if username:
            row.username = username
        if first_name:
            row.first_name = first_name
        if last_name is not None and last_name:
            row.last_name = last_name
    else:
        db.add(
            AutoserviceInvoiceBotChat(
                channel=channel,
                chat_id=chat_id,
                username=username or None,
                first_name=first_name or None,
                last_name=last_name or None,
                last_seen_at=now,
            )
        )


def process_telegram_update(db: Session, bot_token: str, update: dict) -> None:
    """Обработать один update от Telegram: запомнить чат и выдать счёт.

    Используется и webhook-роутером, и polling-потоком. Ошибки отправки
    не пробрасываются — цикл polling не должен падать на одном апдейте.
    """
    from app.routers.telegram_invoice_webhook import deliver_share_pdf_telegram

    chat_id, text, username, first_name, last_name = parse_update_message_full(update)
    if chat_id is None:
        return
    try:
        upsert_bot_chat(db, "telegram", chat_id, username, first_name, last_name)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Не удалось сохранить telegram-чат %s", chat_id)

    try:
        inv_token = extract_inv_token_from_start(text)
        if inv_token:
            deliver_share_pdf_telegram(db, bot_token, chat_id, inv_token)
        elif text.startswith("/start"):
            tg_send_message(bot_token, chat_id, GREETING_TEXT)
        elif text:
            tg_send_message(bot_token, chat_id, FALLBACK_TEXT)
    except Exception:
        logger.exception("Ошибка обработки telegram-апдейта для чата %s", chat_id)
