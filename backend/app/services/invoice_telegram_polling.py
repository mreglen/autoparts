"""Long polling Telegram-бота выдачи счетов.

Telegram-серверы не всегда могут достучаться до webhook на хостинге в РФ
(таймауты доставки, Telegram сбрасывает webhook). Long polling не требует
входящей доступности сервера — backend сам опрашивает getUpdates.

Запускается один раз в scheduler-leader-процессе gunicorn как daemon-поток.
Offset хранится в var/tg_invoice_offset.json, чтобы после рестарта не
перечитывать старые апдейты. При конфликте 409 (кто-то зарегистрировал
webhook) webhook удаляется — polling имеет приоритет.
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time

logger = logging.getLogger(__name__)

_POLL_THREAD: threading.Thread | None = None
_OFFSET_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "var",
    "tg_invoice_offset.json",
)

_IDLE_SLEEP = 10  # нет токена / серия ошибок
_ERROR_SLEEP = 5


def _read_offset() -> int | None:
    try:
        with open(_OFFSET_FILE, encoding="utf-8") as fh:
            value = json.load(fh).get("offset")
        return int(value) if value else None
    except Exception:
        return None


def _write_offset(offset: int) -> None:
    try:
        os.makedirs(os.path.dirname(_OFFSET_FILE), exist_ok=True)
        tmp = f"{_OFFSET_FILE}.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump({"offset": offset}, fh)
        os.replace(tmp, _OFFSET_FILE)
    except Exception:
        logger.exception("Не удалось сохранить offset telegram polling")


def _load_bot_token() -> str:
    from app.db.database import SessionLocal
    from app.utils.site_settings_db import get_or_create_site_settings

    db = SessionLocal()
    try:
        row = get_or_create_site_settings(db)
        return (getattr(row, "telegram_invoice_bot_token", None) or "").strip()
    except Exception:
        logger.exception("Не удалось прочитать токен telegram-бота")
        return ""
    finally:
        db.close()


def _poll_cycle(bot_token: str, offset: int | None) -> tuple[int | None, bool]:
    """Один цикл getUpdates + обработка. Возвращает (new_offset, ok)."""
    from app.db.database import SessionLocal
    from app.services.invoice_bot_chats import process_telegram_update
    from app.services.invoice_telegram_bot import tg_delete_webhook, tg_get_updates

    updates, conflict = tg_get_updates(bot_token, offset, timeout=25)
    if conflict:
        logger.warning("Telegram polling: конфликт 409 — удаляю webhook, polling приоритетнее")
        tg_delete_webhook(bot_token)
        return offset, True

    db = SessionLocal()
    try:
        max_id = None
        for update in updates:
            update_id = update.get("update_id")
            try:
                process_telegram_update(db, bot_token, update)
            except Exception:
                logger.exception("Telegram polling: ошибка обработки апдейта %s", update_id)
            if isinstance(update_id, int):
                max_id = max(max_id or 0, update_id)
        if max_id is not None:
            new_offset = max_id + 1
            _write_offset(new_offset)
            return new_offset, True
        return offset, True
    finally:
        db.close()


def _polling_loop() -> None:
    logger.info("Telegram invoice polling started")
    offset = _read_offset()
    errors = 0
    while True:
        try:
            token = _load_bot_token()
            if not token:
                time.sleep(_IDLE_SLEEP)
                continue
            offset, ok = _poll_cycle(token, offset)
            if ok:
                errors = 0
            else:
                errors += 1
                time.sleep(min(_ERROR_SLEEP * errors, 60))
        except Exception:
            errors += 1
            logger.exception("Telegram polling loop error")
            time.sleep(min(_ERROR_SLEEP * errors, 60))


def start_telegram_invoice_polling() -> None:
    """Идемпотентный запуск daemon-потока polling (только в leader-процессе)."""
    global _POLL_THREAD
    if _POLL_THREAD and _POLL_THREAD.is_alive():
        return
    _POLL_THREAD = threading.Thread(
        target=_polling_loop, name="tg-invoice-polling", daemon=True
    )
    _POLL_THREAD.start()
