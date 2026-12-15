"""Telegram-бот выдачи счетов: Bot API вызовы + разбор webhook-обновлений."""
from __future__ import annotations

import logging
from typing import Any, Optional

import requests

logger = logging.getLogger(__name__)

TG_API_BASE = "https://api.telegram.org"
TG_TIMEOUT_SECONDS = 30

GREETING_TEXT = (
    "Здравствуйте! Этот бот выдаёт счета автосервисов платформы «Свой Гараж». "
    "Чтобы получить счёт, перейдите по ссылке, которую вам отправил автосервис."
)
FALLBACK_TEXT = (
    "Этот бот только выдаёт счета и не принимает сообщения. "
    "Свяжитесь с автосервисом напрямую."
)
INVOICE_CAPTION = "Ваш счёт на оплату"
TOKEN_NOT_FOUND_TEXT = (
    "Счёт по этой ссылке не найден или срок её действия истёк. "
    "Попросите автосервис отправить новую ссылку."
)


def api_url(token: str, method: str) -> str:
    return f"{TG_API_BASE}/bot{token}/{method}"


def tg_get_me(token: str) -> dict[str, Any] | None:
    try:
        resp = requests.get(api_url(token, "getMe"), timeout=TG_TIMEOUT_SECONDS)
        data = resp.json()
        if data.get("ok"):
            return data.get("result")
    except Exception:
        logger.exception("Telegram getMe failed")
    return None


def tg_set_webhook(token: str, url: str, secret_token: str | None = None) -> tuple[bool, str]:
    payload: dict[str, Any] = {"url": url, "drop_pending_updates": True}
    if secret_token:
        payload["secret_token"] = secret_token
    try:
        resp = requests.post(api_url(token, "setWebhook"), json=payload, timeout=TG_TIMEOUT_SECONDS)
        data = resp.json()
        if data.get("ok"):
            return True, "Webhook зарегистрирован"
        return False, str(data.get("description") or "unknown error")
    except Exception as exc:
        logger.exception("Telegram setWebhook failed")
        return False, str(exc)


def tg_delete_webhook(token: str) -> bool:
    try:
        resp = requests.post(
            api_url(token, "deleteWebhook"),
            json={"drop_pending_updates": False},
            timeout=TG_TIMEOUT_SECONDS,
        )
        return bool(resp.json().get("ok"))
    except Exception:
        logger.exception("Telegram deleteWebhook failed")
        return False


def tg_send_message(token: str, chat_id: int, text: str) -> bool:
    try:
        resp = requests.post(
            api_url(token, "sendMessage"),
            json={"chat_id": chat_id, "text": text},
            timeout=TG_TIMEOUT_SECONDS,
        )
        return bool(resp.json().get("ok"))
    except Exception:
        logger.exception("Telegram sendMessage failed")
        return False


def tg_send_document(
    token: str,
    chat_id: int,
    pdf_bytes: bytes,
    filename: str,
    caption: str = "",
) -> bool:
    try:
        resp = requests.post(
            api_url(token, "sendDocument"),
            data={"chat_id": chat_id, "caption": caption or INVOICE_CAPTION},
            files={"document": (filename, pdf_bytes, "application/pdf")},
            timeout=TG_TIMEOUT_SECONDS,
        )
        data = resp.json()
        if not data.get("ok"):
            logger.warning("Telegram sendDocument failed: %s", data.get("description"))
        return bool(data.get("ok"))
    except Exception:
        logger.exception("Telegram sendDocument failed")
        return False


def parse_update_message(body: dict[str, Any]) -> tuple[Optional[int], str]:
    """Из webhook-update достать (chat_id, text) первого текстового сообщения."""
    message = body.get("message") or body.get("edited_message")
    if not isinstance(message, dict):
        return None, ""
    chat = message.get("chat") or {}
    chat_id = chat.get("id")
    if chat_id is None:
        return None, ""
    text = message.get("text") or ""
    try:
        chat_id = int(chat_id)
    except (TypeError, ValueError):
        return None, ""
    return chat_id, text.strip()
