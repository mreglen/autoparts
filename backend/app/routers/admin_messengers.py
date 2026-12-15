"""Админка мессенджер-ботов выдачи счетов (Telegram/MAX): токены + webhook."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.auth import get_current_admin_user
from app.core.config import settings
from app.db.database import get_db
from app.models.user import User
from app.services.audit_service import log_audit
from app.services.invoice_max_bot import max_get_me, max_subscribe_webhook
from app.services.invoice_telegram_bot import tg_get_me, tg_set_webhook
from app.routers.max_invoice_webhook import build_webhook_secret as build_max_secret
from app.routers.telegram_invoice_webhook import build_webhook_secret as build_tg_secret
from app.utils.site_settings_db import get_or_create_site_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin/messengers", tags=["Admin messengers"])


class MessengersSettingsView(BaseModel):
    telegram_bot_username: str = ""
    telegram_configured: bool = False
    max_bot_username: str = ""
    max_configured: bool = False


class MessengersSettingsUpdate(BaseModel):
    telegram_bot_token: str | None = Field(default=None, max_length=200)
    telegram_bot_username: str | None = Field(default=None, max_length=64)
    max_bot_token: str | None = Field(default=None, max_length=200)
    max_bot_username: str | None = Field(default=None, max_length=64)


def _view(row) -> MessengersSettingsView:
    return MessengersSettingsView(
        telegram_bot_username=(row.telegram_invoice_bot_username or ""),
        telegram_configured=bool(
            (row.telegram_invoice_bot_token or "").strip()
            and (row.telegram_invoice_bot_username or "").strip()
        ),
        max_bot_username=(row.max_invoice_bot_username or ""),
        max_configured=bool(
            (row.max_invoice_bot_token or "").strip()
            and (row.max_invoice_bot_username or "").strip()
        ),
    )


@router.get("/settings", response_model=MessengersSettingsView)
def get_messengers_settings(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    return _view(get_or_create_site_settings(db))


@router.put("/settings", response_model=MessengersSettingsView)
def put_messengers_settings(
    payload: MessengersSettingsUpdate,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    row = get_or_create_site_settings(db)
    if payload.telegram_bot_token and payload.telegram_bot_token.strip():
        row.telegram_invoice_bot_token = payload.telegram_bot_token.strip()
    if payload.telegram_bot_username is not None:
        row.telegram_invoice_bot_username = (
            payload.telegram_bot_username.strip().lstrip("@") or None
        )
    if payload.max_bot_token and payload.max_bot_token.strip():
        row.max_invoice_bot_token = payload.max_bot_token.strip()
    if payload.max_bot_username is not None:
        row.max_invoice_bot_username = payload.max_bot_username.strip().lstrip("@") or None
    if not row.telegram_invoice_bot_username:
        row.telegram_invoice_bot_token = None
    if not row.max_invoice_bot_username:
        row.max_invoice_bot_token = None
    db.commit()
    log_audit(
        db,
        event_type="messenger_settings_updated",
        category="settings",
        summary="Настройки мессенджер-ботов обновлены",
        user=current_user,
        details={
            "telegram_configured": bool(row.telegram_invoice_bot_token),
            "max_configured": bool(row.max_invoice_bot_token),
        },
    )
    return _view(row)


def _webhook_base() -> str:
    base = (settings.PUBLIC_BASE_URL or settings.BASE_URL or "").rstrip("/")
    if not base:
        raise HTTPException(status_code=400, detail="Задайте PUBLIC_BASE_URL в .env")
    return base


@router.post("/telegram/register-webhook")
def register_telegram_webhook(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    row = get_or_create_site_settings(db)
    token = (row.telegram_invoice_bot_token or "").strip()
    if not token:
        raise HTTPException(status_code=400, detail="Сначала сохраните токен Telegram-бота")

    me = tg_get_me(token)
    if not me:
        raise HTTPException(status_code=400, detail="Токен невалиден: Telegram getMe не прошёл")

    url = f"{_webhook_base()}/webhooks/telegram/invoice-bot"
    ok, message = tg_set_webhook(token, url, secret_token=build_tg_secret(token))
    if not ok:
        raise HTTPException(status_code=502, detail=f"setWebhook не удался: {message}")

    username = (me.get("username") or "").strip()
    if username and username != (row.telegram_invoice_bot_username or ""):
        row.telegram_invoice_bot_username = username
        db.commit()

    log_audit(
        db,
        event_type="messenger_webhook_registered",
        category="settings",
        summary=f"Telegram webhook зарегистрирован (@{username})",
        user=current_user,
        details={"url": url, "username": username},
    )
    return {"status": "registered", "url": url, "bot_username": username}


@router.post("/max/register-webhook")
def register_max_webhook(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    row = get_or_create_site_settings(db)
    token = (row.max_invoice_bot_token or "").strip()
    if not token:
        raise HTTPException(status_code=400, detail="Сначала сохраните токен MAX-бота")

    me = max_get_me(token)
    if not me:
        raise HTTPException(status_code=400, detail="Токен невалиден: MAX /me не прошёл")

    url = f"{_webhook_base()}/webhooks/max/invoice-bot?secret={build_max_secret(token)}"
    ok, message = max_subscribe_webhook(token, url)
    if not ok:
        raise HTTPException(status_code=502, detail=f"Подписка не удалась: {message}")

    username = (me.get("username") or me.get("name") or "").strip()
    if username and username != (row.max_invoice_bot_username or ""):
        row.max_invoice_bot_username = username
        db.commit()

    log_audit(
        db,
        event_type="messenger_webhook_registered",
        category="settings",
        summary=f"MAX webhook зарегистрирован ({username})",
        user=current_user,
        details={"url": url.split("?")[0], "username": username},
    )
    return {"status": "registered", "url": url.split("?")[0], "bot_username": username}
