"""Общие хелперы отправки счетов через мессенджеры/SMS: токены, PDF, ссылки."""
from __future__ import annotations

import logging
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException

from app.core.config import settings

logger = logging.getLogger(__name__)

MAX_PDF_SIZE = 10 * 1024 * 1024  # 10 МБ
SHARE_TTL_DAYS = 30

CHANNEL_TELEGRAM = "telegram"
CHANNEL_MAX = "max"
CHANNEL_SMS = "sms"
VALID_CHANNELS = (CHANNEL_TELEGRAM, CHANNEL_MAX, CHANNEL_SMS)

# backend/var — вне static-mount /uploads: публичная выдача только через
# endpoint /api/invoice-share/<token> с проверкой срока действия.
UPLOADS_DIR = Path(__file__).parent.parent.parent / "var" / "invoice_shares"


def validate_pdf_bytes(pdf_bytes: bytes) -> None:
    if not pdf_bytes:
        raise HTTPException(status_code=422, detail="Пустой PDF-файл")
    if len(pdf_bytes) > MAX_PDF_SIZE:
        raise HTTPException(status_code=422, detail="PDF-файл слишком большой (более 10 МБ)")
    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(status_code=422, detail="Файл не является PDF")


def generate_share_token() -> str:
    # 12 байт → 16 urlsafe-символов (96 бит): перебор нереален даже без
    # rate-limit, зато ссылка помещается в один SMS-сегмент.
    return secrets.token_urlsafe(12)


def save_share_pdf(token: str, pdf_bytes: bytes) -> str:
    """Сохранить PDF на диск, вернуть относительный путь для БД."""
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    path = UPLOADS_DIR / f"{token}.pdf"
    path.write_bytes(pdf_bytes)
    return str(path)


def resolve_share_path(file_path: str) -> Path:
    """Путь из БД → Path с защитой от выхода за каталог."""
    path = Path(file_path)
    if not path.is_absolute():
        path = UPLOADS_DIR / file_path
    try:
        resolved = path.resolve()
        resolved.relative_to(UPLOADS_DIR.resolve())
    except ValueError:
        raise HTTPException(status_code=404, detail="Файл не найден")
    return resolved


def build_public_share_url(token: str) -> str:
    """Публичная ссылка на PDF. Короткий формат {origin}/api/i/<token>:

    - без префикса /server — nginx проксирует /api/ напрямую в backend;
    - короткий алиас /api/i/ вместо /api/invoice-share/ —
    SMS со ссылкой должна умещаться в один сегмент (70 символов UCS-2).
    """
    from urllib.parse import urlparse

    base = (settings.PUBLIC_BASE_URL or settings.BASE_URL or "").rstrip("/")
    parsed = urlparse(base)
    if parsed.scheme and parsed.netloc:
        origin = f"{parsed.scheme}://{parsed.netloc}"
    else:
        origin = base
    return f"{origin}/api/i/{token}"


def default_expires_at() -> datetime:
    return datetime.now(timezone.utc) + timedelta(days=SHARE_TTL_DAYS)


def build_telegram_deep_link(bot_username: str, token: str) -> str:
    return f"https://t.me/{bot_username}?start=inv_{token}"


def build_max_deep_link(bot_username: str, token: str) -> str:
    return f"https://max.ru/{bot_username}?start=inv_{token}"


def build_sms_text(*, invoice_number: str, invoice_total: str, seller_name: str, public_url: str) -> str:
    """Текст SMS. Цель — один сегмент UCS-2 (70 символов): ссылка ~50 + текст ~20.

    Поэтому без «№», без продавца, сумма компактно. Продавец и так виден
    в самом PDF, а имя отправителя у SMS зарегистрированное.
    """
    number_part = f" {invoice_number}" if invoice_number else ""
    total = (invoice_total or "").replace(" ", " ").replace(" ", " ").strip()
    total_part = f" {total}р" if total else ""
    return f"Счёт{number_part}{total_part}: {public_url}"


def extract_inv_token_from_start(text: str) -> str | None:
    """'/start inv_<token>' → token; прочее → None."""
    if not text:
        return None
    parts = text.strip().split()
    if len(parts) >= 2 and parts[0] == "/start" and parts[1].startswith("inv_"):
        token = parts[1][4:]
        if 10 <= len(token) <= 64 and all(c.isalnum() or c in "-_" for c in token):
            return token
    return None
