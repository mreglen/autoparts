from sqlalchemy import BigInteger, Column, DateTime, Integer, String, func

from app.db.database import Base


class AutoserviceInvoiceBotChat(Base):
    """Известные чаты клиентов с ботами выдачи счетов (Telegram/MAX).

    Запись создаётся при любом входящем сообщении боту (polling/webhook).
    По ней менеджер может отправить счёт напрямую в чат, без диплинка.
    Чат платформенный (бот один на все организации), поэтому без
    organization_id — выбор получателя всегда ручной.
    """

    __tablename__ = "autoservice_invoice_bot_chats"

    id = Column(Integer, primary_key=True)
    channel = Column(String(16), nullable=False)  # telegram / max
    chat_id = Column(BigInteger, nullable=False)
    username = Column(String(128), nullable=True)
    first_name = Column(String(128), nullable=True)
    last_name = Column(String(128), nullable=True)
    last_seen_at = Column(DateTime, nullable=False, server_default=func.now())
    created_at = Column(DateTime, server_default=func.now(), nullable=False)
