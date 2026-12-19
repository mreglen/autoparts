from __future__ import annotations

import hashlib
import json
import secrets
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.mcp_tasks import DevTask, DevTaskAttachment, McpAgentEvent, McpUser
from app.models.user import User
from app.schemas.mcp_tasks import DevTaskAttachmentOut, DevTaskListOut, DevTaskOut, McpAgentEventOut, McpUserOut

STATUSES = ("pending", "in_progress", "done", "cancelled")


@dataclass(frozen=True)
class TaskActor:
    actor_type: str
    label: str
    admin_id: Optional[int] = None
    mcp_user_id: Optional[int] = None


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def admin_actor(user: User) -> TaskActor:
    label = " ".join(x for x in [user.last_name, user.first_name] if x).strip() or user.email or f"admin#{user.id}"
    return TaskActor("admin", label, admin_id=user.id)


def mcp_actor(user: McpUser) -> TaskActor:
    return TaskActor("mcp", user.name, mcp_user_id=user.id)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_token() -> str:
    return "svgmcp_" + secrets.token_urlsafe(32)


def serialize_mcp_user(row: McpUser) -> McpUserOut:
    return McpUserOut(
        id=row.id, name=row.name, token_prefix=row.token_prefix, is_active=bool(row.is_active),
        created_at=row.created_at, updated_at=row.updated_at, last_used_at=row.last_used_at, revoked_at=row.revoked_at,
    )


def serialize_attachment(row: DevTaskAttachment) -> DevTaskAttachmentOut:
    return DevTaskAttachmentOut(
        id=row.id, original_filename=row.original_filename, content_type=row.content_type,
        size_bytes=int(row.size_bytes), sha256=row.sha256, uploaded_by_label=row.uploaded_by_label,
        created_at=row.created_at,
    )


def serialize_task(row: DevTask) -> DevTaskOut:
    return DevTaskOut(
        id=f"svg-{row.id}", title=row.title, goals=row.goals, description=row.description,
        expected_result=row.expected_result, status=row.status, created_by_label=row.created_by_label,
        created_at=row.created_at, updated_at=row.updated_at, status_changed_at=row.status_changed_at,
        attachments=[serialize_attachment(a) for a in (row.attachments or [])],
    )


def parse_public_id(public_id: str) -> int:
    if not isinstance(public_id, str) or not public_id.startswith("svg-") or not public_id[4:].isdigit():
        raise ValueError("Задача не найдена")
    return int(public_id[4:])


def get_task(db: Session, public_id: str) -> DevTask:
    row = db.get(DevTask, parse_public_id(public_id))
    if row is None:
        raise ValueError("Задача не найдена")
    return row


def list_tasks(db: Session, status: Optional[str] = None, query: Optional[str] = None, limit: int = 100, offset: int = 0) -> DevTaskListOut:
    q = db.query(DevTask)
    if status:
        q = q.filter(DevTask.status == status)
    if query:
        needle = f"%{query.strip()}%"
        q = q.filter(or_(DevTask.title.ilike(needle), DevTask.description.ilike(needle), DevTask.goals.ilike(needle), DevTask.expected_result.ilike(needle)))
    total = q.count()
    rows = q.order_by(DevTask.id.desc()).offset(offset).limit(min(limit, 200)).all()
    counts = {s: 0 for s in STATUSES}
    for st, cnt in db.query(DevTask.status, func.count(DevTask.id)).group_by(DevTask.status).all():
        if st in counts:
            counts[st] = int(cnt)
    return DevTaskListOut(total=total, counts=counts, tasks=[serialize_task(r) for r in rows])


def create_task(db: Session, actor: TaskActor, *, title: str, goals: str, description: str, expected_result: str) -> DevTask:
    row = DevTask(
        title=title.strip(), goals=goals.strip(), description=description.strip(), expected_result=expected_result.strip(),
        status="pending", created_by_type=actor.actor_type, created_by_admin_id=actor.admin_id,
        created_by_mcp_user_id=actor.mcp_user_id, created_by_label=actor.label,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def update_task(db: Session, public_id: str, **fields) -> DevTask:
    row = get_task(db, public_id)
    now = utcnow()
    for key in ("title", "goals", "description", "expected_result"):
        value = fields.get(key)
        if value is not None:
            cleaned = value.strip()
            if not cleaned:
                raise ValueError("Обязательные текстовые поля задачи не могут быть пустыми")
            setattr(row, key, cleaned)
    status = fields.get("status")
    if status is not None:
        if status not in STATUSES:
            raise ValueError("Недопустимый статус задачи")
        if row.status != status:
            row.status = status
            row.status_changed_at = now
    row.updated_at = now
    db.commit()
    db.refresh(row)
    return row


def delete_task(db: Session, public_id: str) -> DevTask:
    row = get_task(db, public_id)
    db.delete(row)
    db.commit()
    return row


def serialize_agent_event(row: McpAgentEvent, task_public_id: Optional[str] = None) -> McpAgentEventOut:
    payload = None
    if row.payload:
        try:
            payload = json.loads(row.payload)
        except Exception:
            payload = {"raw": row.payload[:1000]}
    return McpAgentEventOut(
        id=row.id, mcp_user_name=row.mcp_user.name if row.mcp_user else "",
        kind=row.kind, message=row.message, task_id=task_public_id,
        payload=payload, created_at=row.created_at,
    )


def create_agent_event(db: Session, user: McpUser, *, kind: str, message: str,
                       task_id: Optional[str] = None, payload: Optional[dict] = None) -> McpAgentEvent:
    internal_task_id = None
    task_public_id = None
    if task_id:
        try:
            task = get_task(db, task_id)
            internal_task_id = task.id
            task_public_id = task.public_id
        except ValueError:
            pass  # событие всё равно пишем, просто без привязки
    row = McpAgentEvent(
        mcp_user_id=user.id, kind=kind.strip()[:40], message=message.strip()[:4000],
        task_id=internal_task_id,
        payload=json.dumps(payload, ensure_ascii=False)[:8000] if payload else None,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    row.mcp_user = user
    return row


def list_agent_events(db: Session, limit: int = 50, offset: int = 0) -> list[McpAgentEventOut]:
    rows = (
        db.query(McpAgentEvent)
        .outerjoin(DevTask, McpAgentEvent.task_id == DevTask.id)
        .order_by(McpAgentEvent.id.desc())
        .offset(offset).limit(min(limit, 200)).all()
    )
    return [serialize_agent_event(r, f"svg-{r.task_id}" if r.task_id else None) for r in rows]


def create_mcp_user(db: Session, name: str, admin_id: Optional[int]) -> tuple[McpUser, str]:
    token = generate_token()
    row = McpUser(name=name.strip(), token_hash=token_hash(token), token_prefix=token[:16], is_active=True, created_by_admin_id=admin_id)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row, token


def rotate_mcp_token(db: Session, user: McpUser) -> str:
    token = generate_token()
    user.token_hash = token_hash(token)
    user.token_prefix = token[:16]
    if user.is_active:
        user.revoked_at = None
    user.updated_at = utcnow()
    db.commit()
    return token


def find_mcp_user_by_token(db: Session, token: str) -> Optional[McpUser]:
    row = db.query(McpUser).filter(McpUser.token_hash == token_hash(token), McpUser.is_active == True).first()  # noqa: E712
    if row is None:
        return None
    now = utcnow()
    last = row.last_used_at
    if last is not None and last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    if last is None or (now - last).total_seconds() > 60:
        row.last_used_at = now
        db.commit()
    return row
