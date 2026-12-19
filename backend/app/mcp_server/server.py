from __future__ import annotations

import base64
from typing import Annotated, Literal, Optional
from urllib.parse import urlparse

from mcp.server import MCPServer
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field
from starlette.applications import Starlette

from app.core.config import settings
from app.db.database import SessionLocal
from app.models.mcp_tasks import DevTaskAttachment, McpUser
from app.schemas.mcp_tasks import DevTaskAttachmentOut, DevTaskListOut, DevTaskOut, DownloadChunkOut, DownloadStartOut, UploadChunkOut, UploadStartOut
from app.services.mcp_task_attachment_service import (
    CHUNK_SIZE,
    cancel_upload,
    delete_attachment_file,
    delete_task_files,
    finish_upload,
    read_attachment_chunk,
    save_chunk,
    start_upload,
)
from app.services.mcp_task_service import create_agent_event, create_task, delete_task, get_task, list_tasks, mcp_actor, serialize_agent_event, serialize_attachment, serialize_task, update_task
from app.mcp_server.auth import McpTokenVerifier

TaskStatusLiteral = Literal["pending", "in_progress", "done", "cancelled"]
TaskPriorityLiteral = Literal["low", "medium", "high"]
TaskDueLiteral = Literal["overdue", "today", "week"]


def mcp_public_url() -> str:
    if settings.MCP_PUBLIC_URL:
        return settings.MCP_PUBLIC_URL.rstrip("/") + "/"
    return settings.PUBLIC_BASE_URL.rstrip("/") + "/server/api/mcp/"


def _origin(url: str) -> str | None:
    parsed = urlparse(url)
    if not parsed.scheme or not parsed.hostname:
        return None
    port = f":{parsed.port}" if parsed.port else ""
    return f"{parsed.scheme}://{parsed.hostname}{port}"


def _transport_security() -> TransportSecuritySettings:
    public = mcp_public_url()
    host = urlparse(public).hostname or "svoygarage.ru"
    hosts = {host, f"{host}:*", "127.0.0.1:*", "localhost:*", "[::1]:*"}
    origins = {_origin(settings.PUBLIC_BASE_URL) or "", "http://localhost:3000", "http://127.0.0.1:3000"}
    return TransportSecuritySettings(allowed_hosts=sorted(h for h in hosts if h), allowed_origins=sorted(o for o in origins if o))


mcp = MCPServer(
    "svoygarage",
    instructions=(
        "Сервер задач проекта Свой Гараж. Если пользователь просит записать или сохранить задачу, "
        "используй create_task и обязательно заполни title, goals, description и expected_result. "
        "Публичные идентификаторы задач имеют вид svg-N. Доска общая."
    ),
    token_verifier=McpTokenVerifier(),
    auth=AuthSettings(
        issuer_url=settings.PUBLIC_BASE_URL.rstrip("/") or "http://localhost",
        resource_server_url=mcp_public_url(),
        required_scopes=["svg:tasks"],
        validate_token_resource=False,
    ),
)


def _db():
    return SessionLocal()


def _current_user(db) -> McpUser:
    token = get_access_token()
    if token is None or not token.client_id.startswith("mcp-user-"):
        raise ToolError("Требуется активный MCP-токен")
    user = db.get(McpUser, int(token.client_id.removeprefix("mcp-user-")))
    if user is None or not user.is_active:
        raise ToolError("MCP-пользователь отключён или не найден")
    return user


def _err(exc: ValueError) -> ToolError:
    return ToolError(str(exc))


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def whoami() -> dict[str, str]:
    """Проверить подключение и вернуть имя текущего MCP-пользователя."""
    with _db() as db:
        user = _current_user(db)
        return {"user": user.name, "server": "svoygarage"}


@mcp.tool(name="create_task")
def create_task_tool(
    title: Annotated[str, Field(min_length=1, max_length=300, description="Название задачи")],
    goals: Annotated[str, Field(min_length=1, description="Цели задачи")],
    description: Annotated[str, Field(min_length=1, description="Подробное описание")],
    expected_result: Annotated[str, Field(min_length=1, description="Ожидаемый итог/результат")],
    priority: Annotated[TaskPriorityLiteral, Field(description="Приоритет: low, medium или high")] = "medium",
    tags: Annotated[Optional[list[str]], Field(description="Метки задачи, например [\"bug\", \"mobile\"]")] = None,
    assignee: Annotated[Optional[str], Field(description="Исполнитель: имя MCP-пользователя или свободный текст")] = None,
    due_date: Annotated[Optional[str], Field(description="Дедлайн в формате ГГГГ-ММ-ДД")] = None,
) -> DevTaskOut:
    """Создать задачу svg-N со всеми обязательными полями."""
    with _db() as db:
        user = _current_user(db)
        try:
            row = create_task(
                db, mcp_actor(user), title=title, goals=goals, description=description,
                expected_result=expected_result, priority=priority, tags=tags,
                assignee=assignee, due_date=due_date,
            )
        except ValueError as exc:
            raise _err(exc) from exc
        return serialize_task(row)


@mcp.tool(name="list_tasks", annotations=ToolAnnotations(read_only_hint=True))
def list_tasks_tool(
    status: Optional[TaskStatusLiteral] = None,
    query: Annotated[Optional[str], Field(description="Поиск по названию, целям, описанию, итогу и тегам")] = None,
    due: Annotated[Optional[TaskDueLiteral], Field(description="Фильтр по сроку: overdue (просроченные), today (на сегодня), week (на неделю)")] = None,
    priority: Annotated[Optional[TaskPriorityLiteral], Field(description="Фильтр по приоритету")] = None,
    tag: Annotated[Optional[str], Field(description="Фильтр по тегу")] = None,
    assignee: Annotated[Optional[str], Field(description="Фильтр по исполнителю (имя или текст метки)")] = None,
    limit: Annotated[int, Field(ge=1, le=100)] = 50,
    offset: Annotated[int, Field(ge=0)] = 0,
) -> DevTaskListOut:
    """Получить список задач и счётчики по четырём статусам."""
    with _db() as db:
        _current_user(db)
        return list_tasks(db, status=status, query=query, due=due, priority=priority, tag=tag, assignee=assignee, limit=limit, offset=offset)


@mcp.tool(name="get_task", annotations=ToolAnnotations(read_only_hint=True))
def get_task_tool(task_id: Annotated[str, Field(pattern=r"^svg-\d+$")]) -> DevTaskOut:
    """Получить задачу по публичному id вида svg-N."""
    with _db() as db:
        _current_user(db)
        try:
            return serialize_task(get_task(db, task_id))
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool(name="update_task", annotations=ToolAnnotations(idempotent_hint=True))
def update_task_tool(
    task_id: Annotated[str, Field(pattern=r"^svg-\d+$")],
    title: Optional[str] = None,
    goals: Optional[str] = None,
    description: Optional[str] = None,
    expected_result: Optional[str] = None,
    priority: Annotated[Optional[TaskPriorityLiteral], Field(description="Приоритет: low, medium или high")] = None,
    tags: Annotated[Optional[list[str]], Field(description="Полная замена списка тегов; [] очищает")] = None,
    assignee: Annotated[Optional[str], Field(description="Исполнитель: имя MCP-пользователя или текст; пустая строка снимает назначение")] = None,
    due_date: Annotated[Optional[str], Field(description="Дедлайн ГГГГ-ММ-ДД; пустая строка снимает срок")] = None,
) -> DevTaskOut:
    """Обновить поля задачи: текст, приоритет, теги, исполнителя и дедлайн."""
    with _db() as db:
        _current_user(db)
        fields = {"title": title, "goals": goals, "description": description, "expected_result": expected_result, "priority": priority, "tags": tags, "assignee": assignee, "due_date": due_date}
        try:
            row = update_task(db, task_id, **{k: v for k, v in fields.items() if v is not None})
            return serialize_task(row)
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool(annotations=ToolAnnotations(idempotent_hint=True))
def set_task_status(task_id: Annotated[str, Field(pattern=r"^svg-\d+$")], status: Annotated[TaskStatusLiteral, Field(description="pending, in_progress, done или cancelled")]) -> DevTaskOut:
    """Изменить статус задачи."""
    with _db() as db:
        _current_user(db)
        try:
            return serialize_task(update_task(db, task_id, status=status))
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool(name="delete_task", annotations=ToolAnnotations(destructive_hint=True))
def delete_task_tool(task_id: Annotated[str, Field(pattern=r"^svg-\d+$")]) -> dict[str, bool]:
    """Удалить задачу вместе со вложениями."""
    with _db() as db:
        _current_user(db)
        try:
            row = delete_task(db, task_id)
            delete_task_files(row.id)
            return {"ok": True}
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool(name="report_agent_event")
def report_agent_event_tool(
    kind: Annotated[str, Field(min_length=1, max_length=40, description="Тип события: job_fetched, task_created, task_updated, error, ...")],
    message: Annotated[str, Field(min_length=1, max_length=4000, description="Человекочитаемое описание события")],
    task_id: Annotated[Optional[str], Field(pattern=r"^svg-\d+$", description="svg-N задачи, если событие про задачу")] = None,
    payload: Annotated[Optional[dict], Field(description="Доп. JSON-данные")] = None,
) -> dict:
    """Записать событие агента — отображается в админке в блоке «События агента»."""
    with _db() as db:
        user = _current_user(db)
        row = create_agent_event(db, user, kind=kind, message=message, task_id=task_id, payload=payload)
        return {"ok": True, "event_id": row.id}


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def list_task_attachments(task_id: Annotated[str, Field(pattern=r"^svg-\d+$")]) -> list[DevTaskAttachmentOut]:
    """Список вложений задачи."""
    with _db() as db:
        _current_user(db)
        try:
            return [serialize_attachment(a) for a in (get_task(db, task_id).attachments or [])]
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool()
def start_attachment_upload(
    task_id: Annotated[str, Field(pattern=r"^svg-\d+$")],
    filename: Annotated[str, Field(min_length=1, max_length=255)],
    size_bytes: Annotated[int, Field(gt=0, le=50 * 1024 * 1024)],
    content_type: Optional[str] = None,
    sha256: Optional[str] = None,
) -> UploadStartOut:
    """Начать загрузку вложения чанками по 2 МиБ."""
    with _db() as db:
        user = _current_user(db)
        try:
            task = get_task(db, task_id)
            row = start_upload(db, task, user, filename=filename, size_bytes=size_bytes, content_type=content_type, sha256=sha256)
            return UploadStartOut(upload_id=row.id, chunk_size=row.chunk_size, total_chunks=row.total_chunks, expires_at=row.expires_at)
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool()
def upload_attachment_chunk(upload_id: str, chunk_index: Annotated[int, Field(ge=0)], content_base64: Annotated[str, Field(min_length=4)]) -> UploadChunkOut:
    """Отправить один base64-чанк ранее начатой загрузки."""
    with _db() as db:
        user = _current_user(db)
        try:
            row = save_chunk(db, upload_id, chunk_index, content_base64, mcp_user_id=user.id)
            return UploadChunkOut(upload_id=row.id, chunk_index=chunk_index, received_chunks=row.received_chunks, total_chunks=row.total_chunks)
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool()
def finish_attachment_upload(upload_id: str) -> DevTaskAttachmentOut:
    """Проверить все чанки, собрать файл и прикрепить его к задаче."""
    with _db() as db:
        user = _current_user(db)
        try:
            return serialize_attachment(finish_upload(db, upload_id, mcp_user_id=user.id))
        except ValueError as exc:
            raise _err(exc) from exc


@mcp.tool(annotations=ToolAnnotations(destructive_hint=True))
def cancel_attachment_upload(upload_id: str) -> dict[str, bool]:
    """Отменить незавершённую загрузку вложения."""
    with _db() as db:
        user = _current_user(db)
        cancel_upload(db, upload_id, mcp_user_id=user.id)
        return {"ok": True}


def _attachment_or_error(db, attachment_id: int) -> DevTaskAttachment:
    row = db.get(DevTaskAttachment, attachment_id)
    if row is None:
        raise ToolError("Вложение не найдено")
    return row


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def start_attachment_download(attachment_id: Annotated[int, Field(gt=0)]) -> DownloadStartOut:
    """Получить метаданные для скачивания вложения чанками."""
    with _db() as db:
        _current_user(db)
        row = _attachment_or_error(db, attachment_id)
        total = (int(row.size_bytes) + CHUNK_SIZE - 1) // CHUNK_SIZE
        return DownloadStartOut(
            attachment_id=row.id,
            filename=row.original_filename,
            content_type=row.content_type,
            size_bytes=int(row.size_bytes),
            sha256=row.sha256,
            chunk_size=CHUNK_SIZE,
            total_chunks=total,
        )


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def download_attachment_chunk(attachment_id: Annotated[int, Field(gt=0)], chunk_index: Annotated[int, Field(ge=0)]) -> DownloadChunkOut:
    """Скачать один base64-чанк вложения."""
    with _db() as db:
        _current_user(db)
        row = _attachment_or_error(db, attachment_id)
        try:
            data, _total, is_last = read_attachment_chunk(row, chunk_index)
        except ValueError as exc:
            raise _err(exc) from exc
        return DownloadChunkOut(
            attachment_id=attachment_id,
            chunk_index=chunk_index,
            content_base64=base64.b64encode(data).decode("ascii"),
            is_last=is_last,
        )


@mcp.tool(annotations=ToolAnnotations(destructive_hint=True))
def delete_attachment(attachment_id: Annotated[int, Field(gt=0)]) -> dict[str, bool]:
    """Удалить вложение задачи."""
    with _db() as db:
        _current_user(db)
        row = _attachment_or_error(db, attachment_id)
        db.delete(row)
        db.commit()
        delete_attachment_file(row)
        return {"ok": True}


mcp_app: Starlette = mcp.streamable_http_app(
    streamable_http_path="/",
    json_response=True,
    stateless_http=True,
    transport_security=_transport_security(),
)
