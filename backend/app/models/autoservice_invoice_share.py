from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import relationship

from app.db.database import Base


class AutoserviceInvoiceShare(Base):
    """Подготовленные к отправке счета на оплату (Telegram/MAX/SMS).

    PDF хранится на диске в var/invoice_shares/<token>.pdf, публичная
    выдача — GET /api/invoice-share/<token>. Диплинки ботов ведут на тот же
    токен: бот по /start inv_<token> находит запись и отправляет PDF клиенту.
    """

    __tablename__ = "autoservice_invoice_shares"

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
    token = Column(String(64), nullable=False, unique=True, index=True)
    channel = Column(String(16), nullable=False)  # telegram / max / sms
    file_path = Column(String(500), nullable=False)
    invoice_number = Column(String(64), nullable=True)
    recipient_phone = Column(String(40), nullable=True)
    status = Column(String(16), nullable=False, default="pending")
    delivered_at = Column(DateTime, nullable=True)
    expires_at = Column(DateTime, nullable=False)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    organization = relationship("Organization", foreign_keys=[organization_id])
    created_by = relationship("User", foreign_keys=[created_by_user_id])
