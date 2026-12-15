from __future__ import annotations

import logging
import re

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.db.database import get_db
from app.models.autoservice_invoice_email import AutoserviceInvoiceEmail
from app.models.autoservice_settings import AutoserviceSettings
from app.models.repair_order import RepairOrder
from app.models.user import User
from app.services.autoservice_audit import log_autoservice
from app.services.invoice_email_service import (
    deliver_invoice_email,
    generate_message_id,
    generate_reference_token,
)
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_ORDERS,
    require_autoservice_permission,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Autoservice invoice emails"])

MAX_PDF_SIZE = 10 * 1024 * 1024  # 10 МБ
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@router.get("/autoservice/invoice-email-config")
def get_invoice_email_config(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Доступность отправки счетов по email для текущей организации.

    Отдельный лёгкий endpoint: у сотрудника может не быть доступа
    к /autoservice/settings, но кнопка «Поделиться» должна корректно
    блокироваться/разблокироваться.
    """
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    settings_row = (
        db.query(AutoserviceSettings)
        .filter(AutoserviceSettings.organization_id == org_id)
        .first()
    )
    from app.utils.site_settings_db import get_or_create_site_settings

    site_settings = get_or_create_site_settings(db)
    return {
        "forwarding_configured": bool(settings_row and settings_row.forwarding_email),
        "telegram_configured": bool(
            (getattr(site_settings, "telegram_invoice_bot_token", None) or "").strip()
            and (getattr(site_settings, "telegram_invoice_bot_username", None) or "").strip()
        ),
        "max_configured": bool(
            (getattr(site_settings, "max_invoice_bot_token", None) or "").strip()
            and (getattr(site_settings, "max_invoice_bot_username", None) or "").strip()
        ),
        "sms_configured": bool(
            (getattr(site_settings, "smsgold_user", None) or "").strip()
            or (getattr(site_settings, "smsc_login", None) or "").strip()
        ),
    }


class InvoiceEmailConfigUpdate(BaseModel):
    forwarding_email: str = Field(max_length=255)


@router.put("/autoservice/invoice-email-config")
def put_invoice_email_config(
    payload: InvoiceEmailConfigUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Сохранение почты переадресации прямо из модалки отправки счёта.

    Права как у отправки счетов (orders), а не как у общих настроек
    автосервиса: сотрудник, выставляющий счета, должен иметь возможность
    указать почту, не запрашивая доступ к /autoservice/settings.
    """
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    email = (payload.forwarding_email or "").strip().lower()
    if not email or not EMAIL_RE.match(email) or len(email) > 255:
        raise HTTPException(status_code=422, detail="Некорректный email для переадресации")
    row = (
        db.query(AutoserviceSettings)
        .filter(AutoserviceSettings.organization_id == org_id)
        .first()
    )
    if not row:
        row = AutoserviceSettings(organization_id=org_id)
        db.add(row)
    row.forwarding_email = email
    db.commit()
    log_autoservice(
        db,
        event_type="autoservice_invoice_forwarding_email_set",
        summary=f"Почта переадресации счетов: {email}",
        user=current_user,
        organization_id=org_id,
        entity_type="autoservice_settings",
        entity_id=row.id,
        details={"forwarding_email": email},
    )
    return {"forwarding_configured": True, "forwarding_email": email}


@router.post("/autoservice/repair-orders/{order_id}/invoice/send-email")
async def send_invoice_email_endpoint(
    order_id: int,
    recipient_email: str = Form(...),
    subject: str = Form(...),
    body: str = Form(""),
    invoice_number: str = Form(""),
    invoice_date: str = Form(""),
    invoice_total: str = Form(""),
    pdf: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)

    order = (
        db.query(RepairOrder)
        .filter(RepairOrder.id == order_id, RepairOrder.organization_id == org_id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Заказ-наряд не найден")

    recipient = (recipient_email or "").strip().lower()
    if not recipient or not EMAIL_RE.match(recipient):
        raise HTTPException(status_code=422, detail="Некорректный email получателя")

    subject = (subject or "").strip()[:500]
    if not subject:
        raise HTTPException(status_code=422, detail="Укажите тему письма")

    settings_row = (
        db.query(AutoserviceSettings)
        .filter(AutoserviceSettings.organization_id == org_id)
        .first()
    )
    if not settings_row or not settings_row.forwarding_email:
        raise HTTPException(
            status_code=400,
            detail="Укажите почту для переадресации в настройках автосервиса (раздел «Почта»)",
        )

    pdf_bytes = await pdf.read()
    if not pdf_bytes:
        raise HTTPException(status_code=422, detail="Пустой PDF-файл")
    if len(pdf_bytes) > MAX_PDF_SIZE:
        raise HTTPException(status_code=422, detail="PDF-файл слишком большой (более 10 МБ)")
    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(status_code=422, detail="Файл не является PDF")

    seller_name = ""
    if order.organization:
        seller_name = order.organization.legal_name or order.organization.name or ""

    number = (invoice_number or "").strip() or str(order.order_number or "")
    pdf_filename = f"Счёт на оплату №{number or order.id}.pdf"

    reference_token = generate_reference_token()
    message_id = generate_message_id(reference_token)

    record = AutoserviceInvoiceEmail(
        organization_id=org_id,
        repair_order_id=order.id,
        recipient_email=recipient,
        subject=subject,
        message_id=message_id,
        reference_token=reference_token,
        status="sent",
        sent_by_user_id=current_user.id,
    )

    sent = deliver_invoice_email(
        recipient=recipient,
        subject=subject,
        user_text=(body or "")[:5000],
        invoice_number=number,
        invoice_date=(invoice_date or "").strip(),
        invoice_total=(invoice_total or "").strip(),
        seller_name=seller_name,
        pdf_bytes=pdf_bytes,
        pdf_filename=pdf_filename,
        reference_token=reference_token,
    )
    if not sent:
        record.status = "failed"
        record.error = "SMTP отправка не удалась"
        db.add(record)
        db.commit()
        raise HTTPException(
            status_code=502,
            detail="Не удалось отправить письмо: ошибка почтового сервера",
        )

    db.add(record)
    db.commit()

    log_autoservice(
        db,
        event_type="autoservice_invoice_email_sent",
        summary=f"Счёт №{number or order.id} отправлен на {recipient}",
        user=current_user,
        organization_id=org_id,
        entity_type="repair_order",
        entity_id=order.id,
        details={"recipient_email": recipient, "subject": subject},
    )

    return {"status": "sent", "recipient_email": recipient}
