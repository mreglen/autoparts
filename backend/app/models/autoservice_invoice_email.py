from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import relationship

from app.db.database import Base


class AutoserviceInvoiceEmail(Base):
    """Журнал отправленных по email счетов на оплату.

    message_id (RFC Message-ID письма) и reference_token (маркер в теле
    письма) используются конвейером переадресации, чтобы сопоставить
    входящий ответ клиента конкретной организации-автосервису.
    """

    __tablename__ = "autoservice_invoice_emails"

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        String(10),
        ForeignKey("organizations.id"),
        nullable=False,
        index=True,
    )
    repair_order_id = Column(
        Integer,
        ForeignKey("repair_orders.id"),
        nullable=False,
        index=True,
    )
    recipient_email = Column(String(255), nullable=False)
    subject = Column(String(500), nullable=False)
    message_id = Column(String(255), nullable=False, unique=True, index=True)
    reference_token = Column(String(32), nullable=False, unique=True, index=True)
    status = Column(String(16), nullable=False, default="sent")
    error = Column(Text, nullable=True)
    replied_at = Column(DateTime, nullable=True)
    sent_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    organization = relationship("Organization", foreign_keys=[organization_id])
    sent_by = relationship("User", foreign_keys=[sent_by_user_id])
