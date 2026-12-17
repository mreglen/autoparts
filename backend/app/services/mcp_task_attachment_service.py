from __future__ import annotations

import base64
import hashlib
import os
import shutil
import uuid
from datetime import timedelta
from pathlib import Path

from sqlalchemy.orm import Session

from app.models.mcp_tasks import DevTask, DevTaskAttachment, McpTaskUploadSession, McpUser
from app.services.mcp_task_service import TaskActor, get_task, utcnow

BACKEND_ROOT = Path(__file__).resolve().parents[2]
ATTACHMENTS_ROOT = BACKEND_ROOT / "var" / "mcp_task_attachments"
UPLOADS_ROOT = BACKEND_ROOT / "var" / "mcp_task_uploads"
CHUNK_SIZE = 2 * 1024 * 1024
MAX_FILE_SIZE = 50 * 1024 * 1024
MAX_ATTACHMENTS_PER_TASK = 20
ALLOWED_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic",
    ".pdf", ".txt", ".md", ".csv", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".zip",
}


def _safe_ext(filename: str) -> str:
    ext = os.path.splitext(filename or "")[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError("Недопустимый тип файла")
    return ext


def _validate_file_meta(filename: str, size_bytes: int) -> str:
    if not filename or len(filename) > 255:
        raise ValueError("Недопустимое имя файла")
    if size_bytes <= 0 or size_bytes > MAX_FILE_SIZE:
        raise ValueError("Файл слишком большой (максимум 50 МБ)")
    return _safe_ext(filename)


def _abs_attachment_path(storage_path: str) -> Path:
    root = ATTACHMENTS_ROOT.resolve()
    path = (root / storage_path).resolve()
    if root != path.parent.parent and root not in path.parents:
        raise ValueError("Недопустимый путь файла")
    return path


def attachment_abs_path(row: DevTaskAttachment) -> Path:
    return _abs_attachment_path(row.storage_path)


def create_attachment_from_bytes(db: Session, task: DevTask, actor: TaskActor, *, filename: str, content_type: str | None, content: bytes) -> DevTaskAttachment:
    if len(task.attachments or []) >= MAX_ATTACHMENTS_PER_TASK:
        raise ValueError("Слишком много вложений у задачи")
    ext = _validate_file_meta(filename, len(content))
    ATTACHMENTS_ROOT.mkdir(parents=True, exist_ok=True)
    task_dir = ATTACHMENTS_ROOT / str(task.id)
    task_dir.mkdir(parents=True, exist_ok=True)
    stored = f"{uuid.uuid4().hex}{ext}"
    rel = f"{task.id}/{stored}"
    path = task_dir / stored
    path.write_bytes(content)
    row = DevTaskAttachment(
        task_id=task.id, original_filename=os.path.basename(filename), stored_filename=stored,
        content_type=content_type or "application/octet-stream", size_bytes=len(content),
        sha256=hashlib.sha256(content).hexdigest(), storage_path=rel,
        uploaded_by_type=actor.actor_type, uploaded_by_admin_id=actor.admin_id,
        uploaded_by_mcp_user_id=actor.mcp_user_id, uploaded_by_label=actor.label,
    )
    db.add(row)
    try:
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise
    db.refresh(row)
    return row


def delete_attachment_file(row: DevTaskAttachment) -> None:
    try:
        attachment_abs_path(row).unlink(missing_ok=True)
    except Exception:
        pass


def delete_task_files(task_id: int) -> None:
    shutil.rmtree(ATTACHMENTS_ROOT / str(task_id), ignore_errors=True)


def start_upload(db: Session, task: DevTask, mcp_user: McpUser, *, filename: str, size_bytes: int, content_type: str | None, sha256: str | None) -> McpTaskUploadSession:
    cleanup_expired_uploads(db)
    _validate_file_meta(filename, int(size_bytes))
    if len(task.attachments or []) >= MAX_ATTACHMENTS_PER_TASK:
        raise ValueError("Слишком много вложений у задачи")
    total = (int(size_bytes) + CHUNK_SIZE - 1) // CHUNK_SIZE
    upload_id = str(uuid.uuid4())
    temp_dir = UPLOADS_ROOT / upload_id
    temp_dir.mkdir(parents=True, exist_ok=True)
    row = McpTaskUploadSession(
        id=upload_id, task_id=task.id, mcp_user_id=mcp_user.id, filename=os.path.basename(filename),
        content_type=content_type or "application/octet-stream", size_bytes=int(size_bytes),
        chunk_size=CHUNK_SIZE, total_chunks=total, received_chunks=0, sha256=sha256,
        status="active", temp_dir=str(temp_dir), expires_at=utcnow() + timedelta(hours=24),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def get_active_upload(db: Session, upload_id: str) -> McpTaskUploadSession:
    row = db.get(McpTaskUploadSession, upload_id)
    if row is None or row.status != "active":
        raise ValueError("Сессия загрузки не найдена")
    exp = row.expires_at
    now = utcnow()
    if exp is not None and exp.tzinfo is None:
        exp = exp.replace(tzinfo=now.tzinfo)
    if exp and exp < now:
        raise ValueError("Сессия загрузки истекла")
    return row


def save_chunk(db: Session, upload_id: str, chunk_index: int, content_base64: str, mcp_user_id: int | None = None) -> McpTaskUploadSession:
    row = get_active_upload(db, upload_id)
    if mcp_user_id is not None and row.mcp_user_id != mcp_user_id:
        raise ValueError("Сессия загрузки не найдена")
    if chunk_index < 0 or chunk_index >= row.total_chunks:
        raise ValueError("Недопустимый номер чанка")
    try:
        data = base64.b64decode(content_base64, validate=True)
    except Exception as exc:
        raise ValueError("Некорректный base64 чанка") from exc
    if len(data) > row.chunk_size or len(data) == 0:
        raise ValueError("Недопустимый размер чанка")
    path = Path(row.temp_dir) / f"{chunk_index}.part"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    row.received_chunks = len(list(path.parent.glob("*.part")))
    db.commit()
    db.refresh(row)
    return row


def finish_upload(db: Session, upload_id: str, mcp_user_id: int | None = None) -> DevTaskAttachment:
    row = get_active_upload(db, upload_id)
    if mcp_user_id is not None and row.mcp_user_id != mcp_user_id:
        raise ValueError("Сессия загрузки не найдена")
    task = db.get(DevTask, row.task_id)
    if task is None:
        raise ValueError("Задача не найдена")
    parts = []
    total_size = 0
    for idx in range(row.total_chunks):
        p = Path(row.temp_dir) / f"{idx}.part"
        if not p.exists():
            raise ValueError(f"Отсутствует чанк {idx}")
        size = p.stat().st_size
        if idx < row.total_chunks - 1 and size != row.chunk_size:
            raise ValueError(f"Некорректный размер чанка {idx}")
        parts.append(p)
        total_size += size
    if total_size != row.size_bytes:
        raise ValueError("Размер файла не совпадает с заявленным")
    ext = _safe_ext(row.filename)
    digest = hashlib.sha256()
    stored = f"{uuid.uuid4().hex}{ext}"
    rel = f"{task.id}/{stored}"
    task_dir = ATTACHMENTS_ROOT / str(task.id)
    task_dir.mkdir(parents=True, exist_ok=True)
    final = task_dir / stored
    with final.open("wb") as out:
        for p in parts:
            with p.open("rb") as src:
                while True:
                    block = src.read(1024 * 1024)
                    if not block:
                        break
                    digest.update(block)
                    out.write(block)
    hex_digest = digest.hexdigest()
    if row.sha256 and row.sha256.lower() != hex_digest:
        final.unlink(missing_ok=True)
        raise ValueError("SHA-256 файла не совпадает")
    mcp_user = db.get(McpUser, row.mcp_user_id)
    actor = TaskActor("mcp", mcp_user.name if mcp_user else "mcp", mcp_user_id=row.mcp_user_id)
    attachment = DevTaskAttachment(
        task_id=task.id, original_filename=row.filename, stored_filename=stored,
        content_type=row.content_type, size_bytes=total_size, sha256=hex_digest, storage_path=rel,
        uploaded_by_type=actor.actor_type, uploaded_by_admin_id=None,
        uploaded_by_mcp_user_id=actor.mcp_user_id, uploaded_by_label=actor.label,
    )
    db.add(attachment)
    row.status = "completed"
    row.completed_at = utcnow()
    try:
        db.commit()
    except Exception:
        db.rollback()
        final.unlink(missing_ok=True)
        raise
    shutil.rmtree(row.temp_dir, ignore_errors=True)
    db.refresh(attachment)
    return attachment


def cancel_upload(db: Session, upload_id: str, mcp_user_id: int | None = None) -> None:
    row = db.get(McpTaskUploadSession, upload_id)
    if row and (mcp_user_id is None or row.mcp_user_id == mcp_user_id):
        row.status = "cancelled"
        db.commit()
        shutil.rmtree(row.temp_dir, ignore_errors=True)



def cleanup_expired_uploads(db: Session) -> int:
    now = utcnow()
    rows = db.query(McpTaskUploadSession).filter(
        McpTaskUploadSession.status == "active",
        McpTaskUploadSession.expires_at < now,
    ).all()
    for row in rows:
        row.status = "cancelled"
        shutil.rmtree(row.temp_dir, ignore_errors=True)
    if rows:
        db.commit()
    return len(rows)


def read_attachment_chunk(row: DevTaskAttachment, chunk_index: int) -> tuple[bytes, int, bool]:
    total = (int(row.size_bytes) + CHUNK_SIZE - 1) // CHUNK_SIZE
    if chunk_index < 0 or chunk_index >= total:
        raise ValueError("Недопустимый номер чанка")
    path = attachment_abs_path(row)
    if not path.exists():
        raise ValueError("Файл вложения не найден")
    with path.open("rb") as fh:
        fh.seek(chunk_index * CHUNK_SIZE)
        data = fh.read(CHUNK_SIZE)
    return data, total, chunk_index == total - 1
