"""Нативные push-уведомления мобильных приложений через Expo Push API."""
from __future__ import annotations

import logging
from typing import Any, Iterable

import requests
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.notification import ExpoPushToken

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
EXPO_PUSH_CHUNK_SIZE = 100
EXPO_PUSH_TIMEOUT = 10


def _chunked(items: list, size: int) -> Iterable[list]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def send_expo_push(db: Session, user_id: int, push_data: dict[str, Any]) -> None:
    """Отправить push на все активные мобильные токены пользователя."""
    if not getattr(settings, "EXPO_PUSH_ENABLED", True):
        return

    rows = (
        db.query(ExpoPushToken)
        .filter(
            ExpoPushToken.user_id == user_id,
            ExpoPushToken.is_active.is_(True),
        )
        .all()
    )
    if not rows:
        return

    title = str(push_data.get("title") or "Свой Гараж")[:200]
    body = str(push_data.get("body") or "")[:2000]
    pairs = [
        (
            row,
            {
                "to": row.token,
                "title": title,
                "body": body,
                "data": push_data,
                "sound": "default",
                "channelId": "default",
                "priority": "high",
            },
        )
        for row in rows
    ]

    for chunk in _chunked(pairs, EXPO_PUSH_CHUNK_SIZE):
        chunk_messages = [message for _, message in chunk]
        try:
            resp = requests.post(
                EXPO_PUSH_URL, json=chunk_messages, timeout=EXPO_PUSH_TIMEOUT
            )
        except Exception:
            logger.exception("Expo push request failed for user %s", user_id)
            continue
        if resp.status_code != 200:
            logger.warning(
                "Expo push HTTP %s for user %s: %s",
                resp.status_code,
                user_id,
                resp.text[:300],
            )
            continue
        try:
            tickets = resp.json().get("data") or []
        except Exception:
            logger.warning("Expo push: bad JSON response for user %s", user_id)
            continue

        for ticket, (row, _message) in zip(tickets, chunk):
            status = ticket.get("status")
            if status == "ok":
                row.last_used = func.now()
            elif status == "error":
                error = (ticket.get("details") or {}).get("error")
                if error == "DeviceNotRegistered":
                    row.is_active = False
                else:
                    logger.warning(
                        "Expo push error for user %s: %s %s",
                        user_id,
                        error,
                        ticket.get("message", "")[:200],
                    )
    db.commit()
