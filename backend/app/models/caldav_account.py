from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import relationship

from app.db.database import Base


class CaldavAccount(Base):
    """CalDAV-аккаунт сотрудника для синхронизации записей на осмотр
    в Календарь и Напоминания iPhone (Radicale). Пароль хранится в htpasswd
    Radicale (хэш) и в caldav_password_cipher (Fernet) — нужен в открытом
    виде для повторной выдачи iOS-профилей и данных DAVx⁵."""

    __tablename__ = "caldav_accounts"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False, index=True)
    organization_id = Column(String(10), ForeignKey("organizations.id"), nullable=False, index=True)
    caldav_username = Column(String(64), unique=True, nullable=False)
    caldav_password_cipher = Column(Text, nullable=True)
    last_synced_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    user = relationship("User", foreign_keys=[user_id])
    organization = relationship("Organization", foreign_keys=[organization_id])
