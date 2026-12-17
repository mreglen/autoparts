from sqlalchemy import Column, Integer, String, DateTime, Boolean, ForeignKey, Text, JSON
from sqlalchemy.sql import func
from app.db.database import Base
from sqlalchemy.orm import relationship


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    endpoint = Column(Text, nullable=False)  # Push service URL
    p256dh = Column(String, nullable=False)  # Client public key
    auth = Column(String, nullable=False)    # Auth secret
    user_agent = Column(String(500))         # Browser/device info
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_used = Column(DateTime(timezone=True))
    
    # Relationships
    user = relationship("User", foreign_keys=[user_id])


class ExpoPushToken(Base):
    """Нативные push-токены мобильных приложений (Expo Push API)."""

    __tablename__ = "expo_push_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    token = Column(String(255), nullable=False, unique=True, index=True)  # ExponentPushToken[...]
    platform = Column(String(16), nullable=False, default="ios")  # ios | android
    app_kind = Column(String(32), nullable=False, default="autoservice")  # autoservice | seller | evacuator
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_used = Column(DateTime(timezone=True))

    user = relationship("User", foreign_keys=[user_id])


class UserNotification(Base):
    """In-app лента уведомлений пользователя (push/email — отдельные каналы)."""

    __tablename__ = "user_notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    event_type = Column(String(80), nullable=False)
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=True)
    url = Column(String(500), nullable=True)
    data = Column(JSON, nullable=True)
    is_read = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", foreign_keys=[user_id])
