from __future__ import annotations

import hashlib
import json
import secrets
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import String, cast, func, or_
from sqlalchemy.orm import Session

from app.models.mcp_tasks import DevTask, DevTaskAttachment, McpAgentEvent, McpUser
from app.models.user import User
from app.schemas.mcp_tasks import DevTaskAttachmentOut, DevTaskListOut, DevTaskOut, McpAgentEventOut, McpUserOut

STATUSES = ("pending", "in_progress", "done", "cancelled")
PRIORITIES = ("low", "medium", "high")
CLOSED_STATUSES = ("done", "cancelled")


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


def normalize_tags(tags) -> list[str]:
    if not tags:
        return []
    seen: set[str] = set()
    result: list[str] = []
    for raw in tags:
        tag = str(raw).strip().lower()
        if tag and tag not in seen:
            seen.add(tag)
            result.append(tag)
    return result[:20]


def is_task_overdue(row: DevTask, today: Optional[date] = None) -> bool:
    if row.due_date is None or row.status in CLOSED_STATUSES:
        return False
    return row.due_date < (today or date.today())


def serialize_task(row: DevTask) -> DevTaskOut:
    return DevTaskOut(
        id=f"svg-{row.id}", title=row.title, goals=row.goals, description=row.description,
        expected_result=row.expected_result, status=row.status, created_by_label=row.created_by_label,
        priority=row.priority or "medium", tags=list(row.tags or []),
        assignee_label=row.assignee_label, due_date=row.due_date, is_overdue=is_task_overdue(row),
        attachment_count=len(row.attachments or []),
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


def list_tasks(
    db: Session,
    status: Optional[str] = None,
    query: Optional[str] = None,
    due: Optional[str] = None,
    priority: Optional[str] = None,
    tag: Optional[str] = None,
    assignee: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> DevTaskListOut:
    q = db.query(DevTask)
    if status:
        q = q.filter(DevTask.status == status)
    if query:
        needle = f"%{query.strip()}%"
        q = q.filter(or_(
            DevTask.title.ilike(needle), DevTask.description.ilike(needle),
            DevTask.goals.ilike(needle), DevTask.expected_result.ilike(needle),
            cast(DevTask.tags, String).ilike(needle),
        ))
    today = date.today()
    if due == "overdue":
        q = q.filter(DevTask.due_date < today, ~DevTask.status.in_(CLOSED_STATUSES))
    elif due == "today":
        q = q.filter(DevTask.due_date == today)
    elif due == "week":
        q = q.filter(DevTask.due_date >= today, DevTask.due_date <= today + timedelta(days=7))
    if priority:
        q = q.filter(DevTask.priority == priority)
    if tag:
        q = q.filter(cast(DevTask.tags, String).ilike(f'%"{tag.strip().lower()}"%'))
    if assignee:
        needle = assignee.strip()
        q = q.outerjoin(McpUser, DevTask.assignee_mcp_user_id == McpUser.id).filter(
            or_(DevTask.assignee_label.ilike(needle), func.lower(McpUser.name) == needle.lower())
        )
    total = q.count()
    rows = q.order_by(DevTask.id.desc()).offset(offset).limit(min(limit, 200)).all()
    counts = {s: 0 for s in STATUSES}
    for st, cnt in db.query(DevTask.status, func.count(DevTask.id)).group_by(DevTask.status).all():
        if st in counts:
            counts[st] = int(cnt)
    return DevTaskListOut(total=total, counts=counts, tasks=[serialize_task(r) for r in rows])


def resolve_assignee(db: Session, raw: Optional[str]) -> tuple[Optional[int], Optional[str]]:
    """Match assignee input against MCP user names; fall back to a free-text label."""
    if raw is None:
        return None, None
    label = raw.strip()
    if not label:
        return None, None
    mcp = db.query(McpUser).filter(func.lower(McpUser.name) == label.lower()).first()
    if mcp is not None:
        return mcp.id, mcp.name
    return None, label


def parse_due_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    cleaned = str(value).strip()
    if not cleaned:
        return None
    try:
        return date.fromisoformat(cleaned[:10])
    except ValueError as exc:
        raise ValueError("Некорректная дата дедлайна (ожидается ГГГГ-ММ-ДД)") from exc


def create_task(
    db: Session,
    actor: TaskActor,
    *,
    title: str,
    goals: str,
    description: str,
    expected_result: str,
    priority: str = "medium",
    tags=None,
    assignee: Optional[str] = None,
    due_date=None,
) -> DevTask:
    if priority not in PRIORITIES:
        raise ValueError("Недопустимый приоритет задачи")
    assignee_mcp_id, assignee_label = resolve_assignee(db, assignee)
    row = DevTask(
        title=title.strip(), goals=goals.strip(), description=description.strip(), expected_result=expected_result.strip(),
        status="pending", created_by_type=actor.actor_type, created_by_admin_id=actor.admin_id,
        created_by_mcp_user_id=actor.mcp_user_id, created_by_label=actor.label,
        priority=priority, tags=normalize_tags(tags), due_date=parse_due_date(due_date),
        assignee_mcp_user_id=assignee_mcp_id, assignee_label=assignee_label,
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
    priority = fields.get("priority")
    if priority is not None:
        if priority not in PRIORITIES:
            raise ValueError("Недопустимый приоритет задачи")
        row.priority = priority
    if "tags" in fields:
        row.tags = normalize_tags(fields["tags"])
    if "due_date" in fields:
        row.due_date = parse_due_date(fields["due_date"])
    if "assignee" in fields:
        row.assignee_mcp_user_id, row.assignee_label = resolve_assignee(db, fields["assignee"])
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
