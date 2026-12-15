"""MAX-бот выдачи счетов: Bot API вызовы + разбор webhook-обновлений.

API: https://platform-api2.max.ru (токен в заголовке Authorization).
Файл отправляется в два шага: POST /uploads → загрузка по url →
POST /messages с attachment type=file.
"""
from __future__ import annotations

import logging
from typing import Any, Optional

import requests

logger = logging.getLogger(__name__)

MAX_API_BASE = "https://platform-api2.max.ru"
MAX_TIMEOUT_SECONDS = 30

GREETING_TEXT = (
    "Здравствуйте! Этот бот выдаёт счета автосервисов платформы «Свой Гараж». "
    "Чтобы получить счёт, перейдите по ссылке, которую вам отправил автосервис."
)
FALLBACK_TEXT = (
    "Этот бот только выдаёт счета и не принимает сообщения. "
    "Свяжитесь с автосервисом напрямую."
)
INVOICE_TEXT = "Ваш счёт на оплату"
TOKEN_NOT_FOUND_TEXT = (
    "Счёт по этой ссылке не найден или срок её действия истёк. "
    "Попросите автосервис отправить новую ссылку."
)


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": token}


def max_get_me(token: str) -> dict[str, Any] | None:
    try:
        resp = requests.get(
            f"{MAX_API_BASE}/me", headers=_headers(token), timeout=MAX_TIMEOUT_SECONDS
        )
        if resp.status_code == 200:
            return resp.json()
    except Exception:
        logger.exception("MAX getMe failed")
    return None


def max_subscribe_webhook(token: str, url: str) -> tuple[bool, str]:
    payload = {"url": url, "update_types": ["bot_started", "message_created"]}
    try:
        resp = requests.post(
            f"{MAX_API_BASE}/subscriptions",
            headers=_headers(token),
            json=payload,
            timeout=MAX_TIMEOUT_SECONDS,
        )
        if resp.status_code in (200, 201):
            return True, "Webhook зарегистрирован"
        return False, f"HTTP {resp.status_code}: {resp.text[:200]}"
    except Exception as exc:
        logger.exception("MAX subscribe webhook failed")
        return False, str(exc)


def max_send_message(token: str, chat_id: int, text: str) -> bool:
    try:
        resp = requests.post(
            f"{MAX_API_BASE}/messages",
            headers=_headers(token),
            params={"chat_id": chat_id},
            json={"text": text},
            timeout=MAX_TIMEOUT_SECONDS,
        )
        return resp.status_code in (200, 201)
    except Exception:
        logger.exception("MAX sendMessage failed")
        return False


def max_upload_file(token: str, pdf_bytes: bytes, filename: str) -> str | None:
    """Загрузить файл в два шага, вернуть attachment token."""
    try:
        resp = requests.post(
            f"{MAX_API_BASE}/uploads",
            headers=_headers(token),
            params={"type": "file"},
            timeout=MAX_TIMEOUT_SECONDS,
        )
        if resp.status_code not in (200, 201):
            logger.warning("MAX /uploads failed: HTTP %s %s", resp.status_code, resp.text[:200])
            return None
        upload_url = resp.json().get("url")
        if not upload_url:
            return None

        upload_resp = requests.post(
            upload_url,
            files={"data": (filename, pdf_bytes, "application/pdf")},
            timeout=MAX_TIMEOUT_SECONDS,
        )
        if upload_resp.status_code not in (200, 201):
            logger.warning(
                "MAX file upload failed: HTTP %s %s", upload_resp.status_code, upload_resp.text[:200]
            )
            return None
        try:
            body = upload_resp.json()
        except ValueError:
            logger.warning("MAX upload: non-JSON response %s", upload_resp.text[:200])
            return None
        file_token = body.get("token")
        if not file_token and isinstance(body.get("files"), dict):
            # multipart-ответ может отдавать карту полей → токенов
            values = list(body["files"].values())
            file_token = values[0] if values else None
        return file_token or None
    except Exception:
        logger.exception("MAX upload file failed")
        return None


def max_send_document(
    token: str,
    chat_id: int,
    pdf_bytes: bytes,
    filename: str,
    text: str = "",
) -> bool:
    file_token = max_upload_file(token, pdf_bytes, filename)
    if not file_token:
        return False
    payload = {
        "text": text or INVOICE_TEXT,
        "attachments": [{"type": "file", "payload": {"token": file_token}}],
    }
    try:
        resp = requests.post(
            f"{MAX_API_BASE}/messages",
            headers=_headers(token),
            params={"chat_id": chat_id},
            json=payload,
            timeout=MAX_TIMEOUT_SECONDS,
        )
        if resp.status_code not in (200, 201):
            logger.warning("MAX sendDocument failed: HTTP %s %s", resp.status_code, resp.text[:200])
        return resp.status_code in (200, 201)
    except Exception:
        logger.exception("MAX sendDocument failed")
        return False


def parse_update(body: dict[str, Any]) -> tuple[Optional[str], Optional[int], str]:
    """Разобрать webhook-обновление MAX.

    Возвращает (update_type, chat_id, payload_or_text).
    """
    update_type = body.get("update_type")
    if not update_type:
        return None, None, ""

    chat_id: Optional[int] = None
    payload_or_text = ""

    if update_type == "bot_started":
        chat_id = body.get("chat_id")
        payload_or_text = body.get("payload") or ""
    elif update_type == "message_created":
        message = body.get("message") or {}
        recipient = message.get("recipient") or {}
        chat_id = recipient.get("chat_id")
        payload_or_text = message.get("text") or ""

    if chat_id is not None:
        try:
            chat_id = int(chat_id)
        except (TypeError, ValueError):
            chat_id = None
    return update_type, chat_id, (payload_or_text or "").strip()
