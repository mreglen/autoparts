from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

TaskStatus = Literal["pending", "in_progress", "done", "cancelled"]


class McpUserOut(BaseModel):
    id: int
    name: str
    token_prefix: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    last_used_at: Optional[datetime] = None
    revoked_at: Optional[datetime] = None


class McpUserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class McpUserPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    is_active: Optional[bool] = None


class McpUserCreatedOut(BaseModel):
    user: McpUserOut
    token: str
    config_snippet: str


class DevTaskAttachmentOut(BaseModel):
    id: int
    original_filename: str
    content_type: str
    size_bytes: int
    sha256: str
    uploaded_by_label: str
    created_at: datetime


class DevTaskOut(BaseModel):
    id: str
    title: str
    goals: str
    description: str
    expected_result: str
    status: TaskStatus
    created_by_label: str
    created_at: datetime
    updated_at: datetime
    status_changed_at: datetime
    attachments: list[DevTaskAttachmentOut] = Field(default_factory=list)


class DevTaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    goals: str = Field(min_length=1, max_length=10000)
    description: str = Field(min_length=1, max_length=20000)
    expected_result: str = Field(min_length=1, max_length=10000)


class DevTaskPatch(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=300)
    goals: Optional[str] = Field(default=None, min_length=1, max_length=10000)
    description: Optional[str] = Field(default=None, min_length=1, max_length=20000)
    expected_result: Optional[str] = Field(default=None, min_length=1, max_length=10000)
    status: Optional[TaskStatus] = None


class McpAgentEventOut(BaseModel):
    id: int
    mcp_user_name: str
    kind: str
    message: str
    task_id: Optional[str] = None
    payload: Optional[dict] = None
    created_at: datetime


class DevTaskListOut(BaseModel):
    total: int
    counts: dict[str, int]
    tasks: list[DevTaskOut]


class UploadStartOut(BaseModel):
    upload_id: str
    chunk_size: int
    total_chunks: int
    expires_at: datetime


class UploadChunkOut(BaseModel):
    upload_id: str
    chunk_index: int
    received_chunks: int
    total_chunks: int


class DownloadStartOut(BaseModel):
    attachment_id: int
    filename: str
    content_type: str
    size_bytes: int
    sha256: str
    chunk_size: int
    total_chunks: int


class DownloadChunkOut(BaseModel):
    attachment_id: int
    chunk_index: int
    content_base64: str
    is_last: bool
