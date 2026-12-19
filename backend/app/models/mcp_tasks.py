from __future__ import annotations

from sqlalchemy import BigInteger, Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship

from app.db.database import Base


class McpUser(Base):
    __tablename__ = "mcp_users"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(200), nullable=False, unique=True, index=True)
    token_hash = Column(String(64), nullable=False, unique=True, index=True)
    token_prefix = Column(String(24), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    last_used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    revoked_at = Column(DateTime(timezone=True), nullable=True)


class DevTask(Base):
    __tablename__ = "dev_tasks"

    id = Column(Integer, primary_key=True, autoincrement=True)
    title = Column(String(300), nullable=False)
    goals = Column(Text, nullable=False)
    description = Column(Text, nullable=False)
    expected_result = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="pending", server_default="pending", index=True)
    created_by_type = Column(String(10), nullable=False)
    created_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_by_mcp_user_id = Column(Integer, ForeignKey("mcp_users.id"), nullable=True)
    created_by_label = Column(String(255), nullable=False)
    due_date = Column(Date, nullable=True, index=True)
    priority = Column(String(10), nullable=False, default="medium", server_default="medium")
    tags = Column(JSONB, nullable=True)
    assignee_label = Column(String(255), nullable=True)
    assignee_mcp_user_id = Column(Integer, ForeignKey("mcp_users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), index=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    status_changed_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    attachments = relationship("DevTaskAttachment", back_populates="task", cascade="all, delete-orphan", lazy="selectin")

    @property
    def public_id(self) -> str:
        return f"svg-{self.id}"


class DevTaskAttachment(Base):
    __tablename__ = "dev_task_attachments"

    id = Column(Integer, primary_key=True, autoincrement=True)
    task_id = Column(Integer, ForeignKey("dev_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = Column(String(255), nullable=False)
    stored_filename = Column(String(128), nullable=False)
    content_type = Column(String(120), nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    sha256 = Column(String(64), nullable=False)
    storage_path = Column(String(512), nullable=False)
    uploaded_by_type = Column(String(10), nullable=False)
    uploaded_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    uploaded_by_mcp_user_id = Column(Integer, ForeignKey("mcp_users.id"), nullable=True)
    uploaded_by_label = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    task = relationship("DevTask", back_populates="attachments")


class McpAgentEvent(Base):
    __tablename__ = "mcp_agent_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    mcp_user_id = Column(Integer, ForeignKey("mcp_users.id"), nullable=False, index=True)
    kind = Column(String(40), nullable=False, index=True)
    message = Column(Text, nullable=False)
    task_id = Column(Integer, ForeignKey("dev_tasks.id", ondelete="SET NULL"), nullable=True, index=True)
    payload = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), index=True)

    mcp_user = relationship("McpUser", lazy="joined")


class McpTaskUploadSession(Base):
    __tablename__ = "mcp_task_upload_sessions"

    id = Column(String(36), primary_key=True)
    task_id = Column(Integer, ForeignKey("dev_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    mcp_user_id = Column(Integer, ForeignKey("mcp_users.id"), nullable=False)
    filename = Column(String(255), nullable=False)
    content_type = Column(String(120), nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    chunk_size = Column(Integer, nullable=False)
    total_chunks = Column(Integer, nullable=False)
    received_chunks = Column(Integer, nullable=False, default=0, server_default="0")
    sha256 = Column(String(64), nullable=True)
    status = Column(String(20), nullable=False, default="active", server_default="active", index=True)
    temp_dir = Column(String(512), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
