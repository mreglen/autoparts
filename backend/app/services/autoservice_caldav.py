"""Синхронизация записей на осмотр в Календарь и Напоминания iPhone.

Radicale (CalDAV) хранит коллекции в файловой системе — backend пишет .ics
напрямую в storage, поэтому протокольный клиент не нужен. На каждого
сотрудника две коллекции: `inspection-events` (VEVENT → Календарь) и
`inspection-tasks` (VTODO → Напоминания). Доступ ограничен htpasswd +
owner_only на стороне Radicale.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import secrets
import shutil
import threading
import time
import uuid
from base64 import urlsafe_b64decode, urlsafe_b64encode
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

from cryptography.fernet import Fernet, InvalidToken

from fastapi import HTTPException, status
from passlib.hash import apr_md5_crypt
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.models.caldav_account import CaldavAccount
from app.models.inspection_booking import InspectionBooking
from app.models.organization import Organization
from app.models.user import User

logger = logging.getLogger(__name__)

TZ_ID = "Asia/Yekaterinburg"
LOCAL_TZ = ZoneInfo(TZ_ID)
EVENTS_COLLECTION = "inspection-events"
TASKS_COLLECTION = "inspection-tasks"
COLLECTION_TITLE = "Записи на осмотр"
PAST_DAYS = 30
EVENT_DURATION_MINUTES = 60
_SYNC_STATUSES = ("confirmed",)


def _storage_dir(storage_dir: str | None = None) -> Path:
    return Path(storage_dir or settings.CALDAV_STORAGE_DIR)


def _htuser_file(htuser_file: str | None = None) -> Path:
    return Path(htuser_file or settings.RADICALE_HTUSER_FILE)


def _esc(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
    )


def _fold(line: str) -> str:
    if len(line) <= 75:
        return line
    chunks = [line[:75]]
    rest = line[75:]
    while rest:
        chunks.append(" " + rest[:74])
        rest = rest[74:]
    return "\r\n".join(chunks)


def _ics(lines: list[str]) -> str:
    return "\r\n".join(_fold(line) for line in lines) + "\r\n"


def _dtstamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _local_dt(booking: InspectionBooking) -> datetime:
    t = booking.preferred_time
    return datetime.combine(
        booking.preferred_date,
        t if t else datetime.min.time(),
    )


def _rel_dur(delta: timedelta) -> str:
    """Относительный триггер VALARM из timedelta (например '-PT19H')."""
    total = int(delta.total_seconds())
    sign = "-" if total < 0 else ""
    total = abs(total)
    hours, rem = divmod(total, 3600)
    minutes = rem // 60
    if hours and minutes:
        body = f"{hours}H{minutes}M"
    elif hours:
        body = f"{hours}H"
    else:
        body = f"{minutes}M"
    return f"{sign}PT{body}"


def _eve_rel_trigger(booking: InspectionBooking) -> str:
    """Накануне записи в 20:00 — относительно её начала (локальное время)."""
    eve = datetime.combine(booking.preferred_date, datetime.min.time()) + timedelta(hours=20)
    eve -= timedelta(days=1)
    return _rel_dur(eve - _local_dt(booking))


def _morning_rel_trigger(booking: InspectionBooking) -> str:
    """В день записи в 9:00 — для событий без времени (начало = полночь)."""
    morning = datetime.combine(booking.preferred_date, datetime.min.time()) + timedelta(hours=9)
    return _rel_dur(morning - _local_dt(booking))


def _summary(booking: InspectionBooking) -> str:
    vehicle = " ".join(
        p for p in ((booking.vehicle_make or "").strip(), (booking.vehicle_model or "").strip()) if p
    )
    base = f"Осмотр: {booking.name}"
    return f"{base} — {vehicle}" if vehicle else base


def _description(booking: InspectionBooking) -> str:
    parts = []
    if (booking.phone or "").strip():
        parts.append(f"Телефон: {booking.phone.strip()}")
    if (booking.notes or "").strip():
        parts.append(booking.notes.strip())
    zone = getattr(booking, "work_zone", None)
    zone_name = (getattr(zone, "name", "") or "").strip()
    parts.append(f"Рабочая зона: {zone_name or 'не назначено'}")
    return "\n".join(parts)


def _valarm_rel(trigger: str, text: str) -> list[str]:
    return [
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        f"TRIGGER:{trigger}",
        f"DESCRIPTION:{_esc(text)}",
        "END:VALARM",
    ]


def _due_utc(booking: InspectionBooking) -> str:
    return (
        _local_dt(booking)
        .replace(tzinfo=LOCAL_TZ)
        .astimezone(timezone.utc)
        .strftime("%Y%m%dT%H%M%SZ")
    )


def _valarm_at(utc_dt: str, text: str) -> list[str]:
    return [
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        f"TRIGGER;VALUE=DATE-TIME:{utc_dt}",
        f"DESCRIPTION:{_esc(text)}",
        "END:VALARM",
    ]


def _alarms(booking: InspectionBooking, timed: bool, text: str) -> list[str]:
    if timed:
        triggers = ["-PT15M", "-PT1H", _eve_rel_trigger(booking)]
    else:
        triggers = [_eve_rel_trigger(booking), _morning_rel_trigger(booking)]
    lines: list[str] = []
    for trig in triggers:
        lines += _valarm_rel(trig, text)
    return lines


def build_event_ics(booking: InspectionBooking, org: Organization | None) -> str:
    timed = booking.preferred_time is not None
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//SvoyGarage//Inspection Bookings//RU",
        "CALSCALE:GREGORIAN",
        "BEGIN:VEVENT",
        f"UID:booking-{booking.id}-event@svoygarage",
        f"DTSTAMP:{_dtstamp()}",
    ]
    if timed:
        start = _local_dt(booking)
        end = start + timedelta(minutes=EVENT_DURATION_MINUTES)
        lines.append(f"DTSTART;TZID={TZ_ID}:{start.strftime('%Y%m%dT%H%M%S')}")
        lines.append(f"DTEND;TZID={TZ_ID}:{end.strftime('%Y%m%dT%H%M%S')}")
    else:
        lines.append(f"DTSTART;VALUE=DATE:{booking.preferred_date.strftime('%Y%m%d')}")
        lines.append(
            f"DTEND;VALUE=DATE:{(booking.preferred_date + timedelta(days=1)).strftime('%Y%m%d')}"
        )
    lines.append(f"SUMMARY:{_esc(_summary(booking))}")
    address = (org.address or "").strip() if org else ""
    if address:
        lines.append(f"LOCATION:{_esc(address)}")
    lines.append(f"DESCRIPTION:{_esc(_description(booking))}")
    lines += _alarms(booking, timed, _summary(booking))
    lines += ["END:VEVENT", "END:VCALENDAR"]
    return _ics(lines)


def build_todo_ics(booking: InspectionBooking, org: Organization | None) -> str:
    timed = booking.preferred_time is not None
    completed = booking.status == "processed"
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//SvoyGarage//Inspection Bookings//RU",
        "CALSCALE:GREGORIAN",
        "BEGIN:VTODO",
        f"UID:booking-{booking.id}-todo@svoygarage",
        f"DTSTAMP:{_dtstamp()}",
    ]
    if timed:
        due = _local_dt(booking)
        lines.append(f"DUE;TZID={TZ_ID}:{due.strftime('%Y%m%dT%H%M%S')}")
        lines.append(f"DTSTART;TZID={TZ_ID}:{due.strftime('%Y%m%dT%H%M%S')}")
    else:
        lines.append(f"DUE;VALUE=DATE:{booking.preferred_date.strftime('%Y%m%d')}")
    lines.append(f"SUMMARY:{_esc(_summary(booking))}")
    lines.append(f"DESCRIPTION:{_esc(_description(booking))}")
    lines.append(f"STATUS:{'COMPLETED' if completed else 'NEEDS-ACTION'}")
    if completed:
        lines.append(f"COMPLETED:{_dtstamp()}")
    # Один абсолютный будильник ровно в DUE: при нескольких/ранних VALARM
    # iOS Reminders подменяет дату задачи временем самого раннего будильника.
    if timed and not completed:
        lines += _valarm_at(_due_utc(booking), _summary(booking))
    lines += ["END:VTODO", "END:VCALENDAR"]
    return _ics(lines)


def _target_bookings(db: Session, organization_id: str) -> list[InspectionBooking]:
    """Только подтверждённые записи — как в планировщике. Отменённые,
    удалённые и необработанные заявки в календарь не попадают."""
    return (
        db.query(InspectionBooking)
        .options(joinedload(InspectionBooking.work_zone))
        .filter(
            InspectionBooking.organization_id == organization_id,
            InspectionBooking.status.in_(_SYNC_STATUSES),
            InspectionBooking.preferred_date >= date.today() - timedelta(days=PAST_DAYS),
        )
        .all()
    )


def _caldav_visible_bookings(
    db: Session, account: CaldavAccount, bookings: list[InspectionBooking]
) -> list[InspectionBooking]:
    """Записи из зон, на которые у сотрудника есть право can_caldav.
    При выключенном канале «Календарь» в настройках уведомлений — пустой
    набор: синк вычищает коллекции, календарь на устройстве очищается."""
    from app.services.notification_service import should_sync_caldav_for_user
    from app.utils.autoservice_access import planner_zone_rights

    user = db.query(User).filter(User.id == account.user_id).first()
    if user is None:
        return []
    if not should_sync_caldav_for_user(user):
        return []
    full_access, rights = planner_zone_rights(db, user, account.organization_id)
    if full_access:
        return bookings
    zone_ids = {zid for zid, entry in rights.items() if entry["can_caldav"]}
    return [b for b in bookings if b.work_zone_id in zone_ids]


def _ensure_collection(user_dir: Path, name: str, components: str) -> Path:
    coll_dir = user_dir / name
    coll_dir.mkdir(parents=True, exist_ok=True)
    props_file = coll_dir / ".Radicale.props"
    props = {
        "tag": "VCALENDAR",
        "D:displayname": COLLECTION_TITLE,
        "C:supported-calendar-component-set": components,
    }
    if not props_file.exists() or props_file.read_text(encoding="utf-8") != json.dumps(props):
        props_file.write_text(json.dumps(props, ensure_ascii=False), encoding="utf-8")
    return coll_dir


def _sync_collection(coll_dir: Path, items: dict[str, str]) -> tuple[int, int]:
    written = deleted = 0
    for fname, content in items.items():
        path = coll_dir / fname
        if not path.exists() or path.read_text(encoding="utf-8") != content:
            path.write_text(content, encoding="utf-8")
            written += 1
    for path in coll_dir.glob("*.ics"):
        if path.name not in items:
            path.unlink()
            deleted += 1
    return written, deleted


def sync_account(
    db: Session,
    account: CaldavAccount,
    *,
    storage_dir: str | None = None,
) -> dict:
    """Записать актуальный набор записей организации в коллекции сотрудника."""
    user_dir = _storage_dir(storage_dir) / account.caldav_username
    events_dir = _ensure_collection(user_dir, EVENTS_COLLECTION, "VEVENT")
    tasks_dir = _ensure_collection(user_dir, TASKS_COLLECTION, "VTODO")

    org = db.query(Organization).filter(Organization.id == account.organization_id).first()
    bookings = _caldav_visible_bookings(db, account, _target_bookings(db, account.organization_id))

    events = {
        f"b{b.id}-event.ics": build_event_ics(b, org) for b in bookings
    }
    todos = {
        f"b{b.id}-todo.ics": build_todo_ics(b, org) for b in bookings
    }

    w_e, d_e = _sync_collection(events_dir, events)
    w_t, d_t = _sync_collection(tasks_dir, todos)
    account.last_synced_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.flush()
    return {
        "username": account.caldav_username,
        "bookings": len(bookings),
        "events_written": w_e,
        "events_deleted": d_e,
        "todos_written": w_t,
        "todos_deleted": d_t,
    }


def sync_org(db: Session, organization_id: str, *, storage_dir: str | None = None) -> dict:
    accounts = (
        db.query(CaldavAccount).filter(CaldavAccount.organization_id == organization_id).all()
    )
    results, errors = [], []
    for account in accounts:
        try:
            results.append(sync_account(db, account, storage_dir=storage_dir))
        except Exception as exc:  # noqa: BLE001
            logger.exception("CalDAV sync failed for %s", account.caldav_username)
            errors.append({"username": account.caldav_username, "error": str(exc)})
    db.commit()
    return {"organization_id": organization_id, "synced": results, "errors": errors}


def sync_all(db: Session, *, storage_dir: str | None = None) -> dict:
    if not settings.CALDAV_SYNC_ENABLED:
        return {"skipped": True}
    accounts = db.query(CaldavAccount).all()
    synced, errors = 0, 0
    for account in accounts:
        try:
            sync_account(db, account, storage_dir=storage_dir)
            synced += 1
        except Exception:  # noqa: BLE001
            logger.exception("CalDAV sync failed for %s", account.caldav_username)
            errors += 1
    db.commit()
    return {"accounts": len(accounts), "synced": synced, "errors": errors}


def request_org_sync(organization_id: str) -> None:
    """Точечный синк после мутации записи — фоновый поток, без Celery:
    брокерская очередь перегружена чужими задачами и синк терялся."""
    if not settings.CALDAV_SYNC_ENABLED:
        return

    def _run() -> None:
        from app.db.database import SessionLocal

        db = SessionLocal()
        try:
            sync_org(db, organization_id)
        except Exception:  # noqa: BLE001
            logger.exception("CalDAV sync failed for org %s", organization_id)
        finally:
            db.close()

    threading.Thread(target=_run, daemon=True).start()


def _read_htpasswd(path: Path) -> dict[str, str]:
    lines = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if ":" in line:
                user, hashed = line.split(":", 1)
                lines[user] = hashed
    return lines


def _write_htpasswd(path: Path, entries: dict[str, str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(
        "".join(f"{user}:{hashed}\n" for user, hashed in sorted(entries.items())),
        encoding="utf-8",
    )
    tmp.replace(path)


def _set_htpasswd_user(username: str, password: str, htuser_file: str | None = None) -> None:
    path = _htuser_file(htuser_file)
    entries = _read_htpasswd(path)
    entries[username] = apr_md5_crypt.hash(password)
    _write_htpasswd(path, entries)


def _remove_htpasswd_user(username: str, htuser_file: str | None = None) -> None:
    path = _htuser_file(htuser_file)
    entries = _read_htpasswd(path)
    if username in entries:
        del entries[username]
        _write_htpasswd(path, entries)


def _fernet() -> Fernet:
    digest = hashlib.sha256(settings.SECRET_KEY.encode("utf-8")).digest()
    return Fernet(urlsafe_b64encode(digest))


def _encrypt_password(password: str) -> str:
    return _fernet().encrypt(password.encode("utf-8")).decode("utf-8")


def decrypt_password(cipher: str | None) -> str | None:
    if not cipher:
        return None
    try:
        return _fernet().decrypt(cipher.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError):
        return None


PROFILE_TOKEN_TTL_SECONDS = 900


def make_profile_token(user_id: int, organization_id: str) -> str:
    """Одноразовая подписанная ссылка на .mobileconfig — Safari открывает её
    без Bearer-заголовка, поэтому auth проверяется через HMAC-токен."""
    payload = f"{user_id}:{organization_id}:{int(time.time()) + PROFILE_TOKEN_TTL_SECONDS}"
    sig = hmac.new(
        settings.SECRET_KEY.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    return f"{urlsafe_b64encode(payload.encode('utf-8')).decode('utf-8')}.{sig}"


def verify_profile_token(token: str) -> tuple[int, str] | None:
    try:
        raw, sig = token.rsplit(".", 1)
        payload = urlsafe_b64decode(raw.encode("utf-8")).decode("utf-8")
        expected = hmac.new(
            settings.SECRET_KEY.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        user_id, org_id, exp = payload.split(":", 2)
        if int(exp) < int(time.time()):
            return None
        return int(user_id), org_id
    except (ValueError, IndexError, TypeError):
        return None


def build_ios_profile(account: CaldavAccount, password: str) -> str:
    """Apple Configuration Profile с учёткой CalDAV — iOS ставит её как
    «Подписанный профиль» и создаёт учётную запись календаря сам."""
    public = urlparse(settings.CALDAV_PUBLIC_URL)
    host = public.hostname or "svoygarage.ru"
    use_ssl = public.scheme == "https"
    port = public.port or (443 if use_ssl else 80)
    principal = f"{public.path.rstrip('/')}/{account.caldav_username}/"
    plist = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>PayloadContent</key>
    <array>
        <dict>
            <key>PayloadType</key>
            <string>com.apple.caldav.account</string>
            <key>PayloadVersion</key>
            <integer>1</integer>
            <key>PayloadIdentifier</key>
            <string>ru.svoygarage.caldav.{escape(account.caldav_username)}</string>
            <key>PayloadUUID</key>
            <string>{uuid.uuid4()}</string>
            <key>PayloadDisplayName</key>
            <string>Свой Гараж — записи на осмотр</string>
            <key>CalDAVAccountDescription</key>
            <string>Свой Гараж — записи на осмотр</string>
            <key>CalDAVHostName</key>
            <string>{escape(host)}</string>
            <key>CalDAVPort</key>
            <integer>{port}</integer>
            <key>CalDAVUseSSL</key>
            <{"true" if use_ssl else "false"}/>
            <key>CalDAVPrincipalURL</key>
            <string>{escape(principal)}</string>
            <key>CalDAVUsername</key>
            <string>{escape(account.caldav_username)}</string>
            <key>CalDAVPassword</key>
            <string>{escape(password)}</string>
        </dict>
    </array>
    <key>PayloadType</key>
    <string>Configuration</string>
    <key>PayloadVersion</key>
    <integer>1</integer>
    <key>PayloadIdentifier</key>
    <string>ru.svoygarage.caldav.profile.{escape(account.caldav_username)}</string>
    <key>PayloadUUID</key>
    <string>{uuid.uuid4()}</string>
    <key>PayloadDisplayName</key>
    <string>Свой Гараж — Календарь осмотров</string>
    <key>PayloadDescription</key>
    <string>Подключает календарь записей на осмотр (CalDAV)</string>
</dict>
</plist>
"""
    return plist


def provision_account(
    db: Session,
    user: User,
    organization_id: str,
    *,
    storage_dir: str | None = None,
    htuser_file: str | None = None,
) -> tuple[CaldavAccount, str]:
    if not settings.CALDAV_SYNC_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Синхронизация календаря не настроена на сервере",
        )
    existing = db.query(CaldavAccount).filter(CaldavAccount.user_id == user.id).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="CalDAV уже подключён — используйте «Перегенерировать пароль»",
        )
    username = f"u{user.id}"
    password = secrets.token_urlsafe(9)
    _set_htpasswd_user(username, password, htuser_file)
    account = CaldavAccount(
        user_id=user.id,
        organization_id=organization_id,
        caldav_username=username,
        caldav_password_cipher=_encrypt_password(password),
    )
    db.add(account)
    db.flush()
    try:
        sync_account(db, account, storage_dir=storage_dir)
    except Exception:  # noqa: BLE001
        logger.exception("CalDAV initial sync failed for %s", username)
    return account, password


def regenerate_password(
    db: Session,
    account: CaldavAccount,
    *,
    htuser_file: str | None = None,
) -> str:
    password = secrets.token_urlsafe(9)
    _set_htpasswd_user(account.caldav_username, password, htuser_file)
    account.caldav_password_cipher = _encrypt_password(password)
    return password


def disconnect_account(
    db: Session,
    account: CaldavAccount,
    *,
    storage_dir: str | None = None,
    htuser_file: str | None = None,
) -> None:
    _remove_htpasswd_user(account.caldav_username, htuser_file)
    user_dir = _storage_dir(storage_dir) / account.caldav_username
    if user_dir.exists():
        shutil.rmtree(user_dir)
    db.delete(account)


def parse_ics_for_bookings(ics_content: str, organization_id: str) -> list[dict]:
    """Парсит .ics файл и возвращает события с тегом для создания записей."""
    from icalendar import Calendar
    from datetime import datetime

    bookings = []
    try:
        cal = Calendar.from_ical(ics_content)
        tag = settings.CALDAV_CREATE_TAG

        for component in cal.walk():
            if component.name == "VEVENT":
                summary = component.get("summary", "")
                if tag not in summary:
                    continue

                dtstart = component.get("dtstart")
                dtend = component.get("dtend")
                description = component.get("description", "")

                if not dtstart:
                    continue

                if hasattr(dtstart.dt, "date"):
                    preferred_date = (
                        dtstart.dt.date() if hasattr(dtstart.dt, "date") else dtstart.dt
                    )
                    preferred_time = (
                        dtstart.dt.time()
                        if hasattr(dtstart.dt, "time") and dtstart.dt.time() != datetime.min.time()
                        else None
                    )
                else:
                    preferred_date = dtstart.dt
                    preferred_time = None

                name = summary.replace(tag, "").strip()
                phone = None
                notes = description

                for line in description.split("\n"):
                    line = line.strip().lower()
                    if "телефон:" in line or "phone:" in line:
                        phone = line.split(":")[1].strip()
                        break

                bookings.append(
                    {
                        "name": name,
                        "phone": phone,
                        "preferred_date": preferred_date,
                        "preferred_time": preferred_time,
                        "notes": notes,
                        "uid": component.get("uid", ""),
                    }
                )
    except Exception as e:
        logger.exception("Failed to parse ICS: %s", e)

    return bookings

