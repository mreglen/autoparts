from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.auth import get_current_admin_user
from app.core.config import settings
from app.db.database import get_db
from app.models.mcp_tasks import DevTaskAttachment, McpUser
from app.models.user import User
from app.schemas.mcp_tasks import (
    DevTaskCreate, DevTaskListOut, DevTaskOut, DevTaskPatch, McpUserCreate,
    McpUserCreatedOut, McpUserOut, McpUserPatch, TaskDueFilter, TaskPriority, TaskStatus,
)
from app.services.audit_service import log_audit
from app.services.mcp_task_attachment_service import (
    attachment_abs_path, create_attachment_from_bytes, delete_attachment_file, delete_task_files,
)
from app.services.mcp_task_service import (
    admin_actor, create_mcp_user, create_task, delete_task, get_task, list_agent_events,
    list_tasks, rotate_mcp_token, serialize_mcp_user, serialize_task, update_task, utcnow,
)

router = APIRouter(prefix="/admin/mcp", tags=["Admin MCP"])


def mcp_public_url() -> str:
    if settings.MCP_PUBLIC_URL:
        return settings.MCP_PUBLIC_URL.rstrip("/") + "/"
    return settings.PUBLIC_BASE_URL.rstrip("/") + "/server/api/mcp/"


def config_snippet(token: str) -> str:
    return (
        '{\n  "mcpServers": {\n    "svoygarage": {\n'
        f'      "url": "{mcp_public_url()}",\n'
        '      "transport": "http",\n      "headers": {\n'
        f'        "Authorization": "Bearer {token}"\n'
        '      }\n    }\n  }\n}'
    )


def bad_request(exc: ValueError) -> HTTPException:
    msg = str(exc)
    code = 404 if "не найдена" in msg else 400
    return HTTPException(status_code=code, detail=msg)


@router.get("/config")
def get_mcp_config(admin: User = Depends(get_current_admin_user)):
    return {"mcp_url": mcp_public_url(), "transport": "http", "authorization": "Bearer static token"}


@router.get("/users", response_model=list[McpUserOut])
def list_mcp_users(db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    rows = db.query(McpUser).order_by(McpUser.id.desc()).all()
    return [serialize_mcp_user(r) for r in rows]


@router.post("/users", response_model=McpUserCreatedOut, status_code=201)
def create_user(payload: McpUserCreate, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    try:
        row, token = create_mcp_user(db, payload.name, admin.id)
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail="Не удалось создать MCP-пользователя (возможно, имя занято)") from exc
    log_audit(db, event_type="mcp_user_created", category="admin", summary=f"Создан MCP-пользователь {row.name}", user=admin, entity_type="mcp_user", entity_id=row.id)
    return {"user": serialize_mcp_user(row), "token": token, "config_snippet": config_snippet(token)}


@router.patch("/users/{user_id}", response_model=McpUserOut)
def patch_user(user_id: int, payload: McpUserPatch, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    row = db.get(McpUser, user_id)
    if not row:
        raise HTTPException(status_code=404, detail="MCP-пользователь не найден")
    if payload.name is not None:
        row.name = payload.name.strip()
        if not row.name:
            raise HTTPException(status_code=400, detail="Имя MCP-пользователя не может быть пустым")
    if payload.is_active is not None:
        row.is_active = payload.is_active
        row.revoked_at = None if payload.is_active else utcnow()
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail="Имя MCP-пользователя уже занято") from exc
    db.refresh(row)
    log_audit(db, event_type="mcp_user_updated", category="admin", summary=f"Обновлён MCP-пользователь {row.name}", user=admin, entity_type="mcp_user", entity_id=row.id)
    return serialize_mcp_user(row)


@router.post("/users/{user_id}/rotate-token", response_model=McpUserCreatedOut)
def rotate_user_token(user_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    row = db.get(McpUser, user_id)
    if not row:
        raise HTTPException(status_code=404, detail="MCP-пользователь не найден")
    token = rotate_mcp_token(db, row)
    db.refresh(row)
    log_audit(db, event_type="mcp_user_token_rotated", category="admin", summary=f"Перевыпущен токен MCP-пользователя {row.name}", user=admin, entity_type="mcp_user", entity_id=row.id)
    return {"user": serialize_mcp_user(row), "token": token, "config_snippet": config_snippet(token)}


@router.get("/agent-events")
def admin_agent_events(limit: int = 50, offset: int = 0, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    return {"events": list_agent_events(db, limit=limit, offset=offset)}


@router.get("/tasks", response_model=DevTaskListOut)
def admin_list_tasks(
    status: Optional[TaskStatus] = None,
    q: Optional[str] = None,
    due: Optional[TaskDueFilter] = None,
    priority: Optional[TaskPriority] = None,
    tag: Optional[str] = None,
    assignee: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin_user),
):
    return list_tasks(db, status=status, query=q, due=due, priority=priority, tag=tag, assignee=assignee, limit=limit, offset=offset)


@router.post("/tasks", response_model=DevTaskOut, status_code=201)
def admin_create_task(payload: DevTaskCreate, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    try:
        row = create_task(db, admin_actor(admin), **payload.model_dump())
    except ValueError as exc:
        raise bad_request(exc) from exc
    log_audit(db, event_type="mcp_task_created", category="admin", summary=f"Создана задача svg-{row.id}", user=admin, entity_type="dev_task", entity_id=row.id)
    return serialize_task(row)


@router.get("/tasks/{public_id}", response_model=DevTaskOut)
def admin_get_task(public_id: str, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    try:
        return serialize_task(get_task(db, public_id))
    except ValueError as exc:
        raise bad_request(exc) from exc


@router.patch("/tasks/{public_id}", response_model=DevTaskOut)
def admin_patch_task(public_id: str, payload: DevTaskPatch, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    try:
        row = update_task(db, public_id, **payload.model_dump(exclude_unset=True))
    except ValueError as exc:
        raise bad_request(exc) from exc
    log_audit(db, event_type="mcp_task_updated", category="admin", summary=f"Обновлена задача {public_id}", user=admin, entity_type="dev_task", entity_id=row.id)
    return serialize_task(row)


@router.delete("/tasks/{public_id}")
def admin_delete_task(public_id: str, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    try:
        row = delete_task(db, public_id)
    except ValueError as exc:
        raise bad_request(exc) from exc
    delete_task_files(row.id)
    log_audit(db, event_type="mcp_task_deleted", category="admin", summary=f"Удалена задача {public_id}", user=admin, entity_type="dev_task", entity_id=row.id)
    return {"ok": True}


@router.post("/tasks/{public_id}/attachments", status_code=201)
async def admin_upload_attachment(public_id: str, file: UploadFile = File(...), db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    try:
        task = get_task(db, public_id)
        content = await file.read()
        row = create_attachment_from_bytes(db, task, admin_actor(admin), filename=file.filename or "file", content_type=file.content_type, content=content)
        return {"id": row.id, "original_filename": row.original_filename, "size_bytes": row.size_bytes, "sha256": row.sha256}
    except ValueError as exc:
        raise bad_request(exc) from exc


def _get_attachment(db: Session, attachment_id: int) -> DevTaskAttachment:
    row = db.get(DevTaskAttachment, attachment_id)
    if not row:
        raise HTTPException(status_code=404, detail="Вложение не найдено")
    return row


@router.get("/attachments/{attachment_id}/download")
def admin_download_attachment(attachment_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    row = _get_attachment(db, attachment_id)
    path = attachment_abs_path(row)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Файл вложения не найден")
    return FileResponse(str(path), media_type=row.content_type, filename=row.original_filename)


@router.delete("/attachments/{attachment_id}")
def admin_delete_attachment(attachment_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    row = _get_attachment(db, attachment_id)
    db.delete(row)
    db.commit()
    delete_attachment_file(row)
    log_audit(db, event_type="mcp_task_attachment_deleted", category="admin", summary=f"Удалено вложение #{attachment_id}", user=admin, entity_type="dev_task_attachment", entity_id=attachment_id)
    return {"ok": True}
