from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import func

from app.celery_app import celery_app
from app.db.database import SessionLocal
from app.models.notification import PushSubscription, UserNotification
from app.models.user import User
from app.services.notification_service import (
    should_send_email_for_event,
    should_send_push_for_event,
)
from app.utils.email import send_notification_email

logger = logging.getLogger(__name__)


CHAT_AGGREGATE_EVENTS = {"chat_message", "avito_messenger"}


def _chat_dedupe_key(push_data: dict | None) -> str | None:
    data = push_data or {}
    key = data.get("chatId") or data.get("avitoChatId")
    return str(key) if key is not None else None


def _upsert_chat_feed_row(
    db,
    *,
    user_id: int,
    event_type: str,
    title: str,
    body: str | None,
    url: str | None,
    data: dict | None,
    dedupe_key: str,
) -> bool:
    """Обновить существующее непрочитанное уведомление этого чата вместо новой строки."""
    rows = (
        db.query(UserNotification)
        .filter(
            UserNotification.user_id == user_id,
            UserNotification.event_type == event_type,
            UserNotification.is_read.is_(False),
        )
        .order_by(UserNotification.id.desc())
        .limit(20)
        .all()
    )
    match = next(
        (
            row
            for row in rows
            if _chat_dedupe_key(row.data) == dedupe_key
        ),
        None,
    )
    if match is None:
        return False
    match.title = title
    match.body = body
    match.url = url
    match.data = data
    match.created_at = func.now()
    db.commit()
    return True


def deliver_user_notification(
    user_id: int,
    event_type: str,
    push_data: dict[str, Any] | None,
    email_subject: str,
    email_body: str,
    in_app_only: bool = False,
) -> None:
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            logger.warning("Notification skipped: user %s not found (%s)", user_id, event_type)
            return

        # In-app лента — всегда, независимо от push/email предпочтений.
        push = push_data or {}
        title = str(push.get("title") or email_subject or event_type)[:200]
        body = str(push.get("body") or email_body or "")[:2000]
        url = str(push.get("url"))[:500] if push.get("url") else None
        try:
            dedupe_key = (
                _chat_dedupe_key(push)
                if event_type in CHAT_AGGREGATE_EVENTS
                else None
            )
            upserted = False
            if dedupe_key:
                try:
                    upserted = _upsert_chat_feed_row(
                        db,
                        user_id=user_id,
                        event_type=event_type,
                        title=title,
                        body=body or None,
                        url=url,
                        data=push or None,
                        dedupe_key=dedupe_key,
                    )
                except Exception:
                    db.rollback()
                    logger.exception(
                        "Chat notification dedupe failed for user %s", user_id
                    )
            if not upserted:
                db.add(
                    UserNotification(
                        user_id=user_id,
                        event_type=event_type[:80],
                        title=title,
                        body=body or None,
                        url=url,
                        data=push or None,
                    )
                )
                db.commit()
        except Exception:
            db.rollback()
            logger.exception("In-app notification feed write failed for user %s", user_id)

        if in_app_only:
            return

        notify_push = should_send_push_for_event(user, event_type)
        notify_email = should_send_email_for_event(user, event_type)

        if notify_push and push_data:
            has_subscription = (
                db.query(PushSubscription.id)
                .filter(
                    PushSubscription.user_id == user_id,
                    PushSubscription.is_active.is_(True),
                )
                .first()
            )
            if has_subscription:
                try:
                    from app.routers.notifications import send_push_notification

                    send_push_notification(user_id, push_data, db)
                    logger.info("Push sent to user %s (%s)", user_id, event_type)
                except Exception:
                    logger.exception("Push failed for user %s (%s)", user_id, event_type)
            else:
                logger.info("Push skipped for user %s (%s): no active subscription", user_id, event_type)

            try:
                from app.services.expo_push import send_expo_push

                send_expo_push(db, user_id, push_data)
            except Exception:
                logger.exception("Expo push failed for user %s (%s)", user_id, event_type)

        if notify_email and user.email:
            try:
                sent = send_notification_email(user.email, email_subject, email_body)
                if sent:
                    logger.info("Email sent to user %s (%s)", user_id, event_type)
                else:
                    logger.warning("Email not sent to user %s (%s)", user_id, event_type)
            except Exception:
                logger.exception("Email failed for user %s (%s)", user_id, event_type)
        elif not notify_email:
            logger.info("Email skipped for user %s (%s): category disabled", user_id, event_type)
    finally:
        db.close()


@celery_app.task(name="notifications.send_user_notification")
def send_user_notification(
    user_id: int,
    event_type: str,
    push_data: dict[str, Any] | None,
    email_subject: str,
    email_body: str,
    in_app_only: bool = False,
) -> None:
    deliver_user_notification(
        user_id, event_type, push_data, email_subject, email_body,
        in_app_only=in_app_only,
    )
