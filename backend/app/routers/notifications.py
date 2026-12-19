import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from pywebpush import webpush, WebPushException
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.config import settings
from app.db.database import get_db
from app.models.notification import ExpoPushToken, PushSubscription, UserNotification
from app.models.user import User
from app.schemas.notification import (
    ExpoPushTokenRegister,
    ExpoPushTokenUnregister,
    NotificationPreferencesResponse,
    NotificationPreferencesUpdate,
    NotificationPrefs,
    PushSubscriptionCreate,
    UserNotificationFeedResponse,
    UserNotificationView,
)
from app.services.notification_service import (
    CATEGORY_AUTOSERVICE,
    DEFAULT_NOTIFICATION_PREFS,
    EVENT_AVITO_MESSENGER,
    EVENT_CHAT_MESSAGE,
    event_category,
    get_user_notification_prefs,
    merge_notification_prefs_patch,
)

# Рабочие события кабинетов: не должны протекать в чужие scope ленты.
SELLER_STAFF_EVENTS = {
    "new_order_seller",
    "return_request_seller",
    "stock_low",
    EVENT_AVITO_MESSENGER,
}
AUTOSERVICE_STAFF_EVENTS = {
    "autoservice_new_inspection",
    "autoservice_booking_cancelled_staff",
    "autoservice_planner_daily",
}
NOTIFICATION_SCOPES = {"buyer", "seller", "autoservice"}

router = APIRouter(prefix="/api/notifications", tags=["notifications"])
logger = logging.getLogger(__name__)


def _vapid_claims() -> dict:
    email = (settings.EMAIL_FROM or "support@svoygarage.ru").strip()
    if not email.startswith("mailto:"):
        email = f"mailto:{email}"
    return {"sub": email}


def _prefs_response(user: User, db: Session) -> NotificationPreferencesResponse:
    return NotificationPreferencesResponse(
        notification_prefs=NotificationPrefs.model_validate(get_user_notification_prefs(user)),
        has_push_subscription=_user_has_push_subscription(db, user.id),
    )


@router.post("/subscribe")
def subscribe_to_push(
    subscription_data: PushSubscriptionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Save push subscription for user"""
    
    # Check if subscription already exists
    existing = db.query(PushSubscription).filter(
        PushSubscription.user_id == current_user.id,
        PushSubscription.endpoint == subscription_data.endpoint
    ).first()
    
    if existing:
        existing.is_active = True
        existing.p256dh = subscription_data.p256dh
        existing.auth = subscription_data.auth
        db.commit()
        return {"message": "Subscription updated"}
    
    new_sub = PushSubscription(
        user_id=current_user.id,
        endpoint=subscription_data.endpoint,
        p256dh=subscription_data.p256dh,
        auth=subscription_data.auth,
        user_agent=subscription_data.user_agent
    )
    
    db.add(new_sub)
    db.commit()
    
    return {"message": "Subscription created"}


@router.post("/unsubscribe")
def unsubscribe_from_push(
    endpoint: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Remove push subscription"""
    
    subscription = db.query(PushSubscription).filter(
        PushSubscription.user_id == current_user.id,
        PushSubscription.endpoint == endpoint
    ).first()
    
    if subscription:
        subscription.is_active = False
        db.commit()
    
    return {"message": "Unsubscribed"}


@router.post("/expo-push/register")
def register_expo_push_token(
    payload: ExpoPushTokenRegister,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Сохранить Expo push-токен мобильного приложения пользователя."""
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Пустой push-токен")

    existing = db.query(ExpoPushToken).filter(ExpoPushToken.token == token).first()
    if existing:
        existing.user_id = current_user.id
        existing.platform = payload.platform[:16]
        existing.app_kind = payload.app_kind[:32]
        existing.is_active = True
    else:
        db.add(
            ExpoPushToken(
                user_id=current_user.id,
                token=token[:255],
                platform=payload.platform[:16],
                app_kind=payload.app_kind[:32],
            )
        )
    db.commit()
    return {"message": "Push token registered"}


@router.post("/expo-push/unregister")
def unregister_expo_push_token(
    payload: ExpoPushTokenUnregister,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Деактивировать push-токен (logout/удаление приложения)."""
    db.query(ExpoPushToken).filter(
        ExpoPushToken.user_id == current_user.id,
        ExpoPushToken.token == payload.token,
    ).update({"is_active": False}, synchronize_session=False)
    db.commit()
    return {"ok": True}


@router.get("/vapid-public-key")
def get_vapid_public_key():
    """Return VAPID public key for client subscription"""
    return {"public_key": settings.VAPID_PUBLIC_KEY}


def _user_has_push_subscription(db: Session, user_id: int) -> bool:
    return (
        db.query(PushSubscription.id)
        .filter(
            PushSubscription.user_id == user_id,
            PushSubscription.is_active.is_(True),
        )
        .first()
        is not None
    )


@router.get("/preferences", response_model=NotificationPreferencesResponse)
def get_notification_preferences(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _prefs_response(current_user, db)


@router.patch("/preferences", response_model=NotificationPreferencesResponse)
def update_notification_preferences(
    payload: NotificationPreferencesUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    caldav_changed = False
    if payload.notification_prefs is not None:
        current_prefs = get_user_notification_prefs(current_user)
        patch = payload.notification_prefs.model_dump(exclude_unset=True)
        merged = merge_notification_prefs_patch(current_prefs, patch)
        caldav_changed = current_prefs.get(CATEGORY_AUTOSERVICE, {}).get(
            "caldav"
        ) != merged.get(CATEGORY_AUTOSERVICE, {}).get("caldav")
        current_user.notification_prefs = merged
    db.commit()
    db.refresh(current_user)
    if caldav_changed and current_user.organization_id:
        # Канал «Календарь» переключили — сразу пересобираем коллекции CalDAV,
        # чтобы события появились/исчезли без ожидания фонового синка.
        from app.services.autoservice_caldav import request_org_sync

        request_org_sync(current_user.organization_id)
    return _prefs_response(current_user, db)


def send_push_notification(user_id: int, message_data: dict, db: Session):
    """Send push notification to all user's active subscriptions"""
    if not settings.VAPID_PRIVATE_KEY or not settings.VAPID_PUBLIC_KEY:
        return

    subscriptions = db.query(PushSubscription).filter(
        PushSubscription.user_id == user_id,
        PushSubscription.is_active == True
    ).all()
    
    for sub in subscriptions:
        try:
            subscription_info = {
                "endpoint": sub.endpoint,
                "keys": {
                    "p256dh": sub.p256dh,
                    "auth": sub.auth
                }
            }
            
            webpush(
                subscription_info=subscription_info,
                data=json.dumps(message_data),
                vapid_private_key=settings.VAPID_PRIVATE_KEY,
                vapid_claims=_vapid_claims()
            )
            
            # Update last_used
            db.query(PushSubscription).filter(
                PushSubscription.id == sub.id
            ).update({"last_used": func.now()})
            
        except WebPushException as e:
            logger.warning("Push notification failed for user %s: %s", user_id, e)
            # Mark subscription as inactive if it's expired
            if e.response and e.response.status_code in [404, 410]:
                sub.is_active = False
                db.commit()
        except Exception as e:
            logger.exception("Unexpected error sending push to user %s: %s", user_id, e)
    
    db.commit()


def _allowed_event_types_for_categories(
    db: Session, user_id: int, categories: set[str]
) -> list[str] | None:
    """Event types пользователя, попадающие в выбранные категории. None — без фильтра."""
    if not categories or categories >= set(DEFAULT_NOTIFICATION_PREFS):
        return None
    rows = (
        db.query(UserNotification.event_type)
        .filter(UserNotification.user_id == user_id)
        .distinct()
        .all()
    )
    return [
        event_type
        for (event_type,) in rows
        if event_category(event_type) in categories
    ]


def _apply_scope_filter(query, scope: str | None):
    """Строгое разделение ленты по кабинетам: рабочие события и чужие чаты не протекают."""
    if scope not in NOTIFICATION_SCOPES:
        return query

    def _url_without_source(source: str):
        pattern = f"%source={source}%"
        return or_(
            UserNotification.url.is_(None),
            ~UserNotification.url.like(pattern),
        )

    chat_events = (EVENT_CHAT_MESSAGE, EVENT_AVITO_MESSENGER)
    if scope == "buyer":
        query = query.filter(
            ~UserNotification.event_type.in_(SELLER_STAFF_EVENTS | AUTOSERVICE_STAFF_EVENTS)
        )
        # Рабочие групповые чаты организации не видны покупателю.
        query = query.filter(
            or_(
                ~UserNotification.event_type.in_(chat_events),
                _url_without_source("organization"),
            )
        )
    elif scope == "seller":
        query = query.filter(~UserNotification.event_type.in_(AUTOSERVICE_STAFF_EVENTS))
        # Чаты автосервиса (в т.ч. клиентские) живут только в autoservice/buyer scope.
        query = query.filter(
            or_(
                ~UserNotification.event_type.in_(chat_events),
                _url_without_source("autoservice"),
            )
        )
    elif scope == "autoservice":
        query = query.filter(~UserNotification.event_type.in_(SELLER_STAFF_EVENTS))
    return query


@router.get("/feed", response_model=UserNotificationFeedResponse)
def list_notification_feed(
    limit: int = 50,
    offset: int = 0,
    categories: str | None = Query(None),
    scope: str | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """In-app лента уведомлений текущего пользователя."""
    limit = max(1, min(limit, 200))
    offset = max(0, offset)
    category_filter = (
        {part.strip() for part in categories.split(",") if part.strip()} & set(DEFAULT_NOTIFICATION_PREFS)
        if categories
        else set()
    )
    allowed_types = _allowed_event_types_for_categories(
        db, current_user.id, category_filter
    )
    base = db.query(UserNotification).filter(UserNotification.user_id == current_user.id)
    if allowed_types is not None:
        base = base.filter(UserNotification.event_type.in_(allowed_types))
    base = _apply_scope_filter(base, scope)
    items = (
        base.order_by(UserNotification.created_at.desc(), UserNotification.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    unread_query = db.query(func.count(UserNotification.id)).filter(
        UserNotification.user_id == current_user.id,
        UserNotification.is_read.is_(False),
    )
    if allowed_types is not None:
        unread_query = unread_query.filter(UserNotification.event_type.in_(allowed_types))
    unread_query = _apply_scope_filter(unread_query, scope)
    unread_count = unread_query.scalar() or 0
    views = []
    for row in items:
        view = UserNotificationView.model_validate(row)
        view.category = event_category(row.event_type)
        views.append(view)
    return UserNotificationFeedResponse(
        items=views,
        unread_count=unread_count,
    )


@router.post("/feed/{notification_id}/read", response_model=UserNotificationView)
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    row = (
        db.query(UserNotification)
        .filter(
            UserNotification.id == notification_id,
            UserNotification.user_id == current_user.id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Уведомление не найдено")
    row.is_read = True
    db.commit()
    db.refresh(row)
    view = UserNotificationView.model_validate(row)
    view.category = event_category(row.event_type)
    return view


@router.post("/feed/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    db.query(UserNotification).filter(
        UserNotification.user_id == current_user.id,
        UserNotification.is_read.is_(False),
    ).update({"is_read": True}, synchronize_session=False)
    db.commit()
    return {"ok": True}
