"""Отправка счетов на оплату через Telegram/MAX/SMS + публичная выдача PDF."""
from __future__ import annotations

import logging
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.db.database import get_db
from app.models.autoservice_invoice_bot_chat import AutoserviceInvoiceBotChat
from app.models.autoservice_invoice_share import AutoserviceInvoiceShare
from app.models.repair_order import RepairOrder
from app.models.user import User
from app.services.autoservice_audit import log_autoservice
from app.services.invoice_share_service import (
    CHANNEL_MAX,
    CHANNEL_SMS,
    CHANNEL_TELEGRAM,
    build_max_deep_link,
    build_public_share_url,
    build_sms_text,
    build_telegram_deep_link,
    default_expires_at,
    generate_share_token,
    resolve_share_path,
    save_share_pdf,
    validate_pdf_bytes,
)
from app.services.sms_gateway import send_sms
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_ORDERS,
    require_autoservice_permission,
)
from app.utils.site_settings_db import get_or_create_site_settings

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Autoservice invoice shares"])

BOT_USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,64}$")


def _load_order(db: Session, order_id: int, org_id: str) -> RepairOrder:
    order = (
        db.query(RepairOrder)
        .filter(RepairOrder.id == order_id, RepairOrder.organization_id == org_id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Заказ-наряд не найден")
    return order


def _seller_name(order: RepairOrder) -> str:
    if order.organization:
        return order.organization.legal_name or order.organization.name or ""
    return ""


def _create_share(
    db: Session,
    *,
    org_id: str,
    order: RepairOrder,
    channel: str,
    pdf_bytes: bytes,
    invoice_number: str,
    user_id: int,
    recipient_phone: str | None = None,
) -> AutoserviceInvoiceShare:
    validate_pdf_bytes(pdf_bytes)
    token = generate_share_token()
    file_path = save_share_pdf(token, pdf_bytes)
    share = AutoserviceInvoiceShare(
        organization_id=org_id,
        repair_order_id=order.id,
        token=token,
        channel=channel,
        file_path=file_path,
        invoice_number=(invoice_number or "").strip()[:64] or None,
        recipient_phone=(recipient_phone or "").strip()[:40] or None,
        status="pending",
        expires_at=default_expires_at(),
        created_by_user_id=user_id,
    )
    db.add(share)
    db.flush()
    return share


@router.post("/autoservice/repair-orders/{order_id}/invoice/share-link")
async def create_invoice_share_link(
    order_id: int,
    channel: str = Form(...),
    invoice_number: str = Form(""),
    pdf: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Создать диплинк бота (Telegram/MAX) для выдачи PDF счёта клиенту."""
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    order = _load_order(db, order_id, org_id)

    channel = (channel or "").strip().lower()
    if channel not in (CHANNEL_TELEGRAM, CHANNEL_MAX):
        raise HTTPException(status_code=422, detail="Канал должен быть telegram или max")

    site_settings = get_or_create_site_settings(db)
    if channel == CHANNEL_TELEGRAM:
        bot_username = (getattr(site_settings, "telegram_invoice_bot_username", None) or "").strip()
    else:
        bot_username = (getattr(site_settings, "max_invoice_bot_username", None) or "").strip()
    if not bot_username or not BOT_USERNAME_RE.match(bot_username):
        raise HTTPException(
            status_code=400,
            detail="Бот не настроен: задайте username бота в админке (раздел SMS/мессенджеры)",
        )

    pdf_bytes = await pdf.read()
    number = (invoice_number or "").strip() or str(order.order_number or "")
    share = _create_share(
        db,
        org_id=org_id,
        order=order,
        channel=channel,
        pdf_bytes=pdf_bytes,
        invoice_number=number,
        user_id=current_user.id,
    )

    if channel == CHANNEL_TELEGRAM:
        deep_link = build_telegram_deep_link(bot_username, share.token)
    else:
        deep_link = build_max_deep_link(bot_username, share.token)

    log_autoservice(
        db,
        event_type="autoservice_invoice_share_link_created",
        summary=f"Ссылка на счёт №{number or order.id} ({channel}) создана",
        user=current_user,
        organization_id=org_id,
        entity_type="repair_order",
        entity_id=order.id,
        details={"channel": channel, "token": share.token},
    )
    db.commit()

    return {
        "token": share.token,
        "channel": channel,
        "deep_link": deep_link,
        "public_url": build_public_share_url(share.token),
        "expires_at": share.expires_at.isoformat() if share.expires_at else None,
    }


@router.get("/autoservice/invoice-bot-chats")
def list_invoice_bot_chats(
    channel: str = "telegram",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Известные чаты клиентов с ботом — для прямой отправки счёта без диплинка."""
    require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    channel = (channel or "").strip().lower()
    if channel not in (CHANNEL_TELEGRAM, CHANNEL_MAX):
        raise HTTPException(status_code=422, detail="Канал должен быть telegram или max")
    rows = (
        db.query(AutoserviceInvoiceBotChat)
        .filter(AutoserviceInvoiceBotChat.channel == channel)
        .order_by(AutoserviceInvoiceBotChat.last_seen_at.desc())
        .limit(500)
        .all()
    )
    return {
        "chats": [
            {
                "chat_id": row.chat_id,
                "username": row.username or "",
                "first_name": row.first_name or "",
                "last_name": row.last_name or "",
                "last_seen_at": row.last_seen_at.isoformat() if row.last_seen_at else None,
            }
            for row in rows
        ]
    }


@router.post("/autoservice/repair-orders/{order_id}/invoice/send-bot")
async def send_invoice_to_bot_chat(
    order_id: int,
    channel: str = Form(...),
    chat_id: int = Form(...),
    invoice_number: str = Form(""),
    pdf: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Отправить PDF счёта напрямую в чат клиента с ботом (Telegram).

    Работает только для чатов, которые уже писали боту (клиент однажды
    нажал Start) — иначе Telegram запрещает боту писать первым.
    """
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    order = _load_order(db, order_id, org_id)

    channel = (channel or "").strip().lower()
    if channel != CHANNEL_TELEGRAM:
        raise HTTPException(status_code=422, detail="Прямая отправка пока поддерживается только в Telegram")

    site_settings = get_or_create_site_settings(db)
    bot_token = (getattr(site_settings, "telegram_invoice_bot_token", None) or "").strip()
    if not bot_token:
        raise HTTPException(status_code=400, detail="Telegram-бот не настроен")

    known_chat = (
        db.query(AutoserviceInvoiceBotChat)
        .filter(
            AutoserviceInvoiceBotChat.channel == channel,
            AutoserviceInvoiceBotChat.chat_id == chat_id,
        )
        .first()
    )
    if not known_chat:
        raise HTTPException(
            status_code=400,
            detail="Этот чат неизвестен боту: клиент должен сначала написать боту",
        )

    pdf_bytes = await pdf.read()
    validate_pdf_bytes(pdf_bytes)
    number = (invoice_number or "").strip() or str(order.order_number or "")

    from app.services.invoice_telegram_bot import tg_send_document

    filename = f"Счёт на оплату №{number or order.id}.pdf"
    sent = tg_send_document(bot_token, chat_id, pdf_bytes, filename)
    if not sent:
        raise HTTPException(
            status_code=502,
            detail="Telegram не принял отправку: возможно, клиент заблокировал бота",
        )

    log_autoservice(
        db,
        event_type="autoservice_invoice_bot_sent",
        summary=f"Счёт №{number or order.id} отправлен в telegram-чат {chat_id}",
        user=current_user,
        organization_id=org_id,
        entity_type="repair_order",
        entity_id=order.id,
        details={"channel": channel, "chat_id": chat_id},
    )
    db.commit()
    return {"status": "sent", "chat_id": chat_id}


@router.post("/autoservice/repair-orders/{order_id}/invoice/send-sms")
async def send_invoice_sms(
    order_id: int,
    phone: str = Form(...),
    invoice_number: str = Form(""),
    invoice_date: str = Form(""),
    invoice_total: str = Form(""),
    pdf: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Отправить SMS со ссылкой на PDF счёта через настроенный SMS-шлюз."""
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    order = _load_order(db, order_id, org_id)

    phone = (phone or "").strip()
    if not phone:
        raise HTTPException(status_code=422, detail="Укажите телефон получателя")

    pdf_bytes = await pdf.read()
    number = (invoice_number or "").strip() or str(order.order_number or "")
    share = _create_share(
        db,
        org_id=org_id,
        order=order,
        channel=CHANNEL_SMS,
        pdf_bytes=pdf_bytes,
        invoice_number=number,
        user_id=current_user.id,
        recipient_phone=phone,
    )

    public_url = build_public_share_url(share.token)
    text = build_sms_text(
        invoice_number=number,
        invoice_total=(invoice_total or "").strip(),
        seller_name=_seller_name(order),
        public_url=public_url,
    )

    message = send_sms(
        db,
        phone,
        text,
        organization_id=org_id,
        user_id=current_user.id,
    )
    if message.status == "sent":
        share.status = "delivered"
        share.delivered_at = datetime.now(timezone.utc)

    log_autoservice(
        db,
        event_type="autoservice_invoice_sms_sent",
        summary=f"SMS со счётом №{number or order.id} на {phone}: {message.status}",
        user=current_user,
        organization_id=org_id,
        entity_type="repair_order",
        entity_id=order.id,
        details={"phone": phone, "status": message.status, "cost": str(message.cost)},
    )
    db.commit()

    return {
        "status": message.status,
        "cost": str(message.cost) if message.cost is not None else None,
        "error_message": message.error_message,
        "public_url": public_url,
    }


def _as_utc(value):
    """Привести datetime из БД к aware UTC: naive считаем UTC.

    sqlite и часть конфигураций драйверов отдают naive datetime даже для
    TIMESTAMPTZ — без этого сравнение падает с TypeError и клиент по
    публичной ссылке получает 500 вместо PDF.
    """
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


@router.get("/invoice-share/{token}")
@router.get("/i/{token}")
def get_invoice_share_pdf(token: str, db: Session = Depends(get_db)):
    """Публичная выдача PDF счёта по токену (без авторизации).

    Дублирована на коротком пути /api/i/<token> — SMS со ссылкой должна
    умещаться в один сегмент.
    """
    try:
        share = (
            db.query(AutoserviceInvoiceShare)
            .filter(AutoserviceInvoiceShare.token == token)
            .first()
        )
        if not share:
            raise HTTPException(status_code=404, detail="Счёт не найден")

        expires_at = _as_utc(share.expires_at)
        now = datetime.now(timezone.utc)
        if expires_at and expires_at < now:
            if share.status != "expired":
                share.status = "expired"
                db.commit()
            raise HTTPException(status_code=410, detail="Ссылка на счёт истекла")

        path = resolve_share_path(share.file_path)
        if not path.is_file():
            raise HTTPException(status_code=404, detail="Файл не найден")

        filename = f"invoice-{share.invoice_number or share.repair_order_id}.pdf"
        return FileResponse(
            path=str(path),
            media_type="application/pdf",
            filename=filename,
            headers={"Cache-Control": "private, no-store"},
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("invoice-share: ошибка выдачи PDF по токену %s", token[:8])
        raise
