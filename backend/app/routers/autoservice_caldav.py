from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.database import get_db
from app.models.caldav_account import CaldavAccount
from app.models.user import User
from app.core.auth import get_current_user
from app.schemas.caldav import CaldavCredentialsView, CaldavStatusView, CaldavSyncTaskView
from app.services.autoservice_caldav import (
    build_ios_profile,
    decrypt_password,
    disconnect_account,
    make_profile_token,
    provision_account,
    regenerate_password,
    verify_profile_token,
)
from app.tasks.autoservice_caldav_tasks import sync_calendar_to_bookings
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_PLANNER,
    AUTOSERVICE_PERMISSION_INSPECTIONS_CALENDAR_CREATE,
    require_autoservice_permission,
)
from app.utils.task_ownership import remember_task_owner

router = APIRouter(tags=["Autoservice CalDAV"])


def _account_or_404(db: Session, user: User, org_id: str) -> CaldavAccount:
    account = (
        db.query(CaldavAccount)
        .filter(
            CaldavAccount.user_id == user.id,
            CaldavAccount.organization_id == org_id,
        )
        .first()
    )
    if not account:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="CalDAV не подключён",
        )
    return account


@router.get("/autoservice/calendar-sync", response_model=CaldavStatusView)
def get_calendar_sync_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_PLANNER)
    account = (
        db.query(CaldavAccount)
        .filter(
            CaldavAccount.user_id == current_user.id,
            CaldavAccount.organization_id == org_id,
        )
        .first()
    )
    return CaldavStatusView(
        enabled=bool(account),
        configured=settings.CALDAV_SYNC_ENABLED,
        username=account.caldav_username if account else None,
        server_url=settings.CALDAV_PUBLIC_URL if account else None,
        last_synced_at=account.last_synced_at if account else None,
    )


@router.post("/autoservice/calendar-sync/connect", response_model=CaldavCredentialsView)
def connect_calendar_sync(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_PLANNER)
    account, password = provision_account(db, current_user, org_id)
    db.commit()
    return CaldavCredentialsView(
        server_url=settings.CALDAV_PUBLIC_URL,
        username=account.caldav_username,
        password=password,
    )


@router.post("/autoservice/calendar-sync/regenerate", response_model=CaldavCredentialsView)
def regenerate_calendar_sync_password(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_PLANNER)
    account = _account_or_404(db, current_user, org_id)
    password = regenerate_password(db, account)
    db.commit()
    return CaldavCredentialsView(
        server_url=settings.CALDAV_PUBLIC_URL,
        username=account.caldav_username,
        password=password,
    )


@router.get("/autoservice/calendar-sync/credentials", response_model=CaldavCredentialsView)
def get_calendar_sync_credentials(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Действующие логин/пароль — чтобы приложение могло подключить
    CalDAV на этом устройстве без повторной выдачи."""
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_PLANNER)
    account = _account_or_404(db, current_user, org_id)
    password = decrypt_password(account.caldav_password_cipher)
    if password is None:
        # Старые аккаунты без шифра — одноразово перегенерируем, чтобы
        # устройство можно было подключить прямо из приложения.
        password = regenerate_password(db, account)
        db.commit()
    return CaldavCredentialsView(
        server_url=settings.CALDAV_PUBLIC_URL,
        username=account.caldav_username,
        password=password,
    )


@router.post("/autoservice/calendar-sync/profile-link")
def create_calendar_profile_link(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Подписанная ссылка на iOS .mobileconfig — приложение открывает её
    в Safari, iOS предлагает установить профиль CalDAV сам."""
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_PLANNER)
    _account_or_404(db, current_user, org_id)
    token = make_profile_token(current_user.id, org_id)
    base = settings.PUBLIC_BASE_URL.rstrip("/")
    return {"profile_url": f"{base}/server/api/autoservice/calendar-sync/profile.ios?token={token}"}


@router.get("/autoservice/calendar-sync/profile.ios")
def download_ios_calendar_profile(
    token: str = Query(..., min_length=10),
    db: Session = Depends(get_db),
):
    """Выдача .mobileconfig по одноразовому HMAC-токену (Safari не шлёт Bearer)."""
    parsed = verify_profile_token(token)
    if parsed is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Ссылка на профиль недействительна или истекла — сгенерируйте новую",
        )
    user_id, org_id = parsed
    account = (
        db.query(CaldavAccount)
        .filter(
            CaldavAccount.user_id == user_id,
            CaldavAccount.organization_id == org_id,
        )
        .first()
    )
    if not account:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="CalDAV не подключён",
        )
    password = decrypt_password(account.caldav_password_cipher)
    if password is None:
        password = regenerate_password(db, account)
        db.commit()
    plist = build_ios_profile(account, password)
    return Response(
        content=plist,
        media_type="application/x-apple-aspen-config",
        headers={
            "Content-Disposition": 'attachment; filename="svoygarage-caldav.mobileconfig"',
            "Cache-Control": "no-store",
        },
    )


@router.delete("/autoservice/calendar-sync", response_model=CaldavStatusView)
def disconnect_calendar_sync(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_PLANNER)
    account = _account_or_404(db, current_user, org_id)
    disconnect_account(db, account)
    db.commit()
    return CaldavStatusView(enabled=False, configured=settings.CALDAV_SYNC_ENABLED)


@router.post(
    "/autoservice/calendar-sync/sync-from-calendar",
    response_model=CaldavSyncTaskView,
)
def sync_from_calendar(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS_CALENDAR_CREATE)
    task = sync_calendar_to_bookings.delay(current_user.id, org_id)
    remember_task_owner(task.id, current_user.id)
    return {"task_id": task.id, "message": "Синхронизация запущена"}

