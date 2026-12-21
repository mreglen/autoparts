from __future__ import annotations

import logging

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.auth import get_current_user, get_current_user_optional
from app.db.database import SessionLocal, get_db
from app.models.autoservice_client import AutoserviceClient
from app.models.autoservice_work_zone import AutoserviceWorkZone
from app.models.garage_vehicle import GarageVehicle
from app.models.inspection_booking import InspectionBooking
from app.models.organization import Organization
from app.models.user import User
from app.schemas.sms import SmsSendResult
from app.schemas.page import Page
from app.utils.pagination import PageParams, build_page
from app.services.sms_gateway import send_sms
from app.services.autoservice_caldav import request_org_sync
from app.services.autoservice_audit import (
    booking_status_label,
    inspection_booking_label,
    log_autoservice,
)
from app.schemas.inspection_booking import (
    InspectionBookingClientCreate,
    InspectionBookingPatch,
    InspectionBookingPublicCreate,
    InspectionBookingStaffCreate,
    InspectionBookingVehicleBrief,
    InspectionBookingView,
)
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_INSPECTIONS,
    AUTOSERVICE_PERMISSION_INSPECTIONS_CONFIRM,
    AUTOSERVICE_PERMISSION_PLANNER,
    has_autoservice_permission,
    get_or_create_autoservice_client_for_user,
    normalize_phone_or_400,
    related_autoservice_client_ids,
    require_autoservice_permission,
    require_my_active_autoservice_client,
    resolve_active_autoservice_org_or_404,
)
from app.utils.org_access import resolve_autoservice_organization_id
from app.utils.phone import normalize_to_storage_format
from app.utils.site_settings_db import autoservice_enabled
from app.services.autoservice_notifications import (
    notify_booking_cancelled_by_client,
    notify_inspection_booking_client,
    notify_new_inspection_booking,
)

router = APIRouter(tags=["Autoservice inspections"])

logger = logging.getLogger(__name__)

VALID_STATUSES = frozenset({"new", "confirmed", "processed", "cancelled"})

# Заявки в этих статусах считаем «живыми» для проверки дублей.
_DUP_ACTIVE_STATUSES = ("new", "confirmed")


def _booking_by_request_id(
    db: Session, org_id: str, request_id: str | None
) -> InspectionBooking | None:
    """Идемпотентность: повтор запроса с тем же client_request_id (ретрай сети,
    двойной тап) возвращает уже созданную заявку вместо новой."""
    if not request_id:
        return None
    return (
        db.query(InspectionBooking)
        .options(
            joinedload(InspectionBooking.vehicle),
            joinedload(InspectionBooking.organization),
        )
        .filter(
            InspectionBooking.organization_id == org_id,
            InspectionBooking.client_request_id == request_id,
        )
        .first()
    )


def _find_booking_duplicate(
    db: Session,
    org_id: str,
    *,
    preferred_date,
    preferred_time,
    client_id: int | None,
    phone: str | None,
    name: str | None,
) -> InspectionBooking | None:
    """Живая заявка того же клиента на тот же слот (дата+время).
    Клиент определяем по client_id, телефону или имени — что есть."""
    identity = []
    if client_id is not None:
        identity.append(InspectionBooking.client_id == client_id)
    if phone:
        identity.append(InspectionBooking.phone == phone)
    trimmed = (name or "").strip()
    if trimmed:
        identity.append(func.lower(InspectionBooking.name) == trimmed.lower())
    if not identity:
        return None
    time_cond = (
        InspectionBooking.preferred_time.is_(None)
        if preferred_time is None
        else InspectionBooking.preferred_time == preferred_time
    )
    return (
        db.query(InspectionBooking)
        .filter(
            InspectionBooking.organization_id == org_id,
            InspectionBooking.preferred_date == preferred_date,
            time_cond,
            InspectionBooking.status.in_(_DUP_ACTIVE_STATUSES),
            or_(*identity),
        )
        .order_by(InspectionBooking.id)
        .first()
    )


def _duplicate_booking_409(dup: InspectionBooking) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "duplicate_booking",
            "message": f"Запись уже существует: {inspection_booking_label(dup)}",
            "duplicate_id": dup.id,
        },
    )


def _commit_inspection_booking(
    db: Session, org_id: str, request_id: str | None
) -> InspectionBooking | None:
    """Commit новой заявки; при гонке по client_request_id (уникальный индекс)
    возвращает уже созданную строку — повтор идемпотентен."""
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _booking_by_request_id(db, org_id, request_id)
        if existing is None:
            raise
        return existing
    return None


_SIDE_EFFECT_SUMMARIES = {
    "staff": "Создана запись на осмотр",
    "client": "Заявка на осмотр от клиента",
    "site": "Заявка на осмотр с сайта",
}


def _run_booking_side_effects(
    booking_id: int, source: str, actor_user_id: int | None
) -> None:
    """Всё, что не нужно для ответа клиенту, после commit: push/email-уведомления
    (синхронные при недоступном Celery и по 0.4 c на получателя), CalDAV-синк и
    аудит. Выполняется в фоне со своей сессией и никогда не падает наружу —
    иначе медленный/упавший побочный эффект превращал уже созданную запись
    в таймаут или 500 на устройстве."""
    db = SessionLocal()
    try:
        row = (
            db.query(InspectionBooking)
            .options(
                joinedload(InspectionBooking.vehicle),
                joinedload(InspectionBooking.organization),
            )
            .filter(InspectionBooking.id == booking_id)
            .first()
        )
        if row is None:
            return
        actor = db.get(User, actor_user_id) if actor_user_id else None

        def step(label: str, fn) -> None:
            try:
                fn()
            except Exception:  # noqa: BLE001
                db.rollback()
                logger.exception(
                    "Inspection booking %s: side effect '%s' failed", booking_id, label
                )

        step(
            "notify_staff",
            lambda: notify_new_inspection_booking(
                db,
                row,
                exclude_user_id=actor_user_id if source == "staff" else None,
            ),
        )
        if source == "staff":
            if row.status == "confirmed":
                step(
                    "notify_client",
                    lambda: notify_inspection_booking_client(db, row, "confirmed"),
                )
        else:
            step(
                "notify_client",
                lambda: notify_inspection_booking_client(db, row, "accepted"),
            )
        step("caldav_sync", lambda: request_org_sync(row.organization_id))
        step(
            "audit",
            lambda: log_autoservice(
                db,
                event_type="inspection_booking_created",
                summary=f"{_SIDE_EFFECT_SUMMARIES[source]}: {inspection_booking_label(row)}",
                user=actor,
                organization_id=row.organization_id,
                entity_type="inspection_booking",
                entity_id=row.id,
                details={"source": source, "status": row.status, "phone": row.phone},
            ),
        )
    except Exception:  # noqa: BLE001
        logger.exception("Inspection booking %s: side effects failed", booking_id)
    finally:
        db.close()


def _dedup_check_before_create(
    db: Session,
    org_id: str,
    payload,
    *,
    client_id: int | None,
    phone: str | None,
    name: str | None,
) -> InspectionBooking | None:
    """Возвращает готовый ответ для раннего выхода из create-эндпоинта:
    повтор request_id → та же заявка; дубль без allow_duplicate → 409."""
    existing = _booking_by_request_id(db, org_id, payload.client_request_id)
    if existing is not None:
        return existing
    if payload.allow_duplicate:
        return None
    dup = _find_booking_duplicate(
        db,
        org_id,
        preferred_date=payload.preferred_date,
        preferred_time=payload.preferred_time,
        client_id=client_id,
        phone=phone,
        name=name,
    )
    if dup is not None:
        raise _duplicate_booking_409(dup)
    return None


def _require_autoservice_enabled(db: Session) -> None:
    if not autoservice_enabled(db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Автосервис временно отключён",
        )


def _require_autoservice_org_id(db: Session) -> str:
    org_id = resolve_autoservice_organization_id(db)
    if not org_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Организация автосервиса не настроена",
        )
    return org_id


def _normalize_phone_or_400(phone: str) -> str:
    normalized = normalize_to_storage_format(phone)
    if not normalized:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Неверный формат телефона",
        )
    return normalized


def _resolve_garage_vehicle(
    db: Session,
    *,
    client: AutoserviceClient,
    garage_vehicle_id: int | None,
) -> GarageVehicle | None:
    if garage_vehicle_id is None:
        return None
    related_ids = related_autoservice_client_ids(db, client, include_phone_matches=False)
    vehicle = (
        db.query(GarageVehicle)
        .filter(
            GarageVehicle.id == garage_vehicle_id,
            GarageVehicle.client_id.in_(related_ids),
            GarageVehicle.organization_id == client.organization_id,
        )
        .first()
    )
    if not vehicle:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Автомобиль не найден",
        )
    return vehicle


def _booking_to_view(row: InspectionBooking) -> InspectionBookingView:
    vehicle_brief = None
    if row.vehicle is not None:
        vehicle_brief = InspectionBookingVehicleBrief.model_validate(row.vehicle)
    return InspectionBookingView(
        id=row.id,
        organization_id=row.organization_id,
        client_id=row.client_id,
        garage_vehicle_id=row.garage_vehicle_id,
        vehicle=vehicle_brief,
        name=row.name,
        phone=row.phone,
        preferred_date=row.preferred_date,
        preferred_time=row.preferred_time,
        vehicle_make=row.vehicle_make or (row.vehicle.make if row.vehicle else None),
        vehicle_model=row.vehicle_model or (row.vehicle.model if row.vehicle else None),
        status=row.status,
        source=row.source,
        organization_name=row.organization.name if row.organization else None,
        created_by_user_id=row.created_by_user_id,
        work_zone_id=row.work_zone_id,
        notes=row.notes,
        created_at=row.created_at,
    )


@router.post(
    "/public/autoservice/inspection-bookings",
    response_model=InspectionBookingView,
    status_code=status.HTTP_201_CREATED,
)
def create_public_inspection_booking(
    payload: InspectionBookingPublicCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
):
    _require_autoservice_enabled(db)
    org_id = _require_autoservice_org_id(db)
    phone = _normalize_phone_or_400(payload.phone)
    early = _dedup_check_before_create(
        db, org_id, payload, client_id=None, phone=phone, name=payload.name
    )
    if early is not None:
        return _booking_to_view(early)
    row = InspectionBooking(
        organization_id=org_id,
        client_request_id=payload.client_request_id,
        name=payload.name.strip(),
        phone=phone,
        preferred_date=payload.preferred_date,
        preferred_time=payload.preferred_time,
        vehicle_make=(payload.vehicle_make or "").strip() or None,
        vehicle_model=(payload.vehicle_model or "").strip() or None,
        status="new",
        source="site",
        created_by_user_id=current_user.id if current_user else None,
        notes=None,
    )
    db.add(row)
    replayed = _commit_inspection_booking(db, org_id, payload.client_request_id)
    if replayed is not None:
        return _booking_to_view(replayed)
    db.refresh(row)
    background_tasks.add_task(
        _run_booking_side_effects,
        row.id,
        "site",
        current_user.id if current_user else None,
    )
    return _booking_to_view(row)


def _my_inspection_booking_or_404(
    db: Session, current_user: User, booking_id: int
) -> InspectionBooking:
    """Запись, видимая клиенту: его client_id из активных карточек
    (с родственными) или заявка, созданная им самим — как в /me-списке."""
    my_clients = (
        db.query(AutoserviceClient)
        .filter(
            AutoserviceClient.user_id == current_user.id,
            AutoserviceClient.status == "active",
        )
        .all()
    )
    related_ids: set[int] = set()
    for client in my_clients:
        related_ids.update(
            related_autoservice_client_ids(db, client, include_phone_matches=False)
        )
    row = (
        db.query(InspectionBooking)
        .options(
            joinedload(InspectionBooking.vehicle),
            joinedload(InspectionBooking.organization),
        )
        .filter(
            InspectionBooking.id == booking_id,
            or_(
                InspectionBooking.client_id.in_(related_ids),
                InspectionBooking.created_by_user_id == current_user.id,
            ),
        )
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заявка не найдена",
        )
    return row


@router.get(
    "/autoservice/inspection-bookings/me",
    response_model=list[InspectionBookingView],
)
def list_my_inspection_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    my_clients = (
        db.query(AutoserviceClient)
        .filter(
            AutoserviceClient.user_id == current_user.id,
            AutoserviceClient.status == "active",
        )
        .all()
    )
    related_ids: set[int] = set()
    for client in my_clients:
        related_ids.update(
            related_autoservice_client_ids(db, client, include_phone_matches=False)
        )
    rows = (
        db.query(InspectionBooking)
        .options(
            joinedload(InspectionBooking.vehicle),
            joinedload(InspectionBooking.organization),
        )
        .filter(
            or_(
                InspectionBooking.client_id.in_(related_ids),
                InspectionBooking.created_by_user_id == current_user.id,
            ),
        )
        .order_by(InspectionBooking.preferred_date.desc(), InspectionBooking.id.desc())
        .all()
    )
    return [_booking_to_view(row) for row in rows]


@router.post(
    "/autoservice/inspection-bookings/me",
    response_model=InspectionBookingView,
    status_code=status.HTTP_201_CREATED,
)
def create_client_inspection_booking(
    payload: InspectionBookingClientCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.organization_id:
        org = resolve_active_autoservice_org_or_404(db, payload.organization_id)
        client = get_or_create_autoservice_client_for_user(
            db,
            current_user,
            org.id,
            name=payload.name,
            phone=payload.phone,
        )
    else:
        client = require_my_active_autoservice_client(db, current_user)
    name = (payload.name or "").strip() or client.name
    raw_phone = (payload.phone or "").strip() or client.phone
    phone = normalize_phone_or_400(raw_phone)
    vehicle = _resolve_garage_vehicle(
        db,
        client=client,
        garage_vehicle_id=payload.garage_vehicle_id,
    )
    early = _dedup_check_before_create(
        db,
        client.organization_id,
        payload,
        client_id=client.id,
        phone=phone,
        name=name,
    )
    if early is not None:
        return _booking_to_view(early)
    row = InspectionBooking(
        organization_id=client.organization_id,
        client_id=client.id,
        client_request_id=payload.client_request_id,
        garage_vehicle_id=vehicle.id if vehicle else None,
        name=name[:120],
        phone=phone,
        preferred_date=payload.preferred_date,
        preferred_time=payload.preferred_time,
        vehicle_make=(payload.vehicle_make or "").strip() or None,
        vehicle_model=(payload.vehicle_model or "").strip() or None,
        status="new",
        source="client",
        created_by_user_id=current_user.id,
        notes=(payload.notes or "").strip() or None,
    )
    db.add(row)
    replayed = _commit_inspection_booking(
        db, client.organization_id, payload.client_request_id
    )
    if replayed is not None:
        return _booking_to_view(replayed)
    db.refresh(row)
    if vehicle:
        row.vehicle = vehicle
    background_tasks.add_task(
        _run_booking_side_effects, row.id, "client", current_user.id
    )
    return _booking_to_view(row)


@router.get(
    "/autoservice/inspection-bookings",
    response_model=list[InspectionBookingView],
)
def list_inspection_bookings(
    status_filter: str | None = Query(None, alias="status"),
    client_id: int | None = Query(None),
    sort_by: str = Query("created_at", pattern="^(created_at|preferred_date)$"),
    sort_dir: str = Query("desc", pattern="^(asc|desc)$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows, _total = _query_inspection_bookings(
        db, current_user, status_filter, client_id, sort_by, sort_dir
    )
    return [_booking_to_view(row) for row in rows]


@router.get(
    "/autoservice/inspection-bookings/page",
    response_model=Page[InspectionBookingView],
)
def list_inspection_bookings_page(
    status_filter: str | None = Query(None, alias="status"),
    client_id: int | None = Query(None),
    sort_by: str = Query("created_at", pattern="^(created_at|preferred_date)$"),
    sort_dir: str = Query("desc", pattern="^(asc|desc)$"),
    page: PageParams = Depends(),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows, total = _query_inspection_bookings(
        db, current_user, status_filter, client_id, sort_by, sort_dir
    )
    window = rows[page.offset : page.offset + page.limit]
    return build_page([_booking_to_view(row) for row in window], total, page)


@router.get(
    "/autoservice/inspection-bookings/{booking_id}",
    response_model=InspectionBookingView,
)
def get_inspection_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS)
    row = (
        db.query(InspectionBooking)
        .options(
            joinedload(InspectionBooking.vehicle),
            joinedload(InspectionBooking.organization),
        )
        .filter(
            InspectionBooking.id == booking_id,
            InspectionBooking.organization_id == org_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись не найдена")
    return _booking_to_view(row)


def _query_inspection_bookings(
    db: Session,
    current_user: User,
    status_filter: str | None,
    client_id: int | None,
    sort_by: str,
    sort_dir: str,
) -> tuple[list[InspectionBooking], int]:
    from app.utils.autoservice_access import (
        AUTOSERVICE_PERMISSION_INSPECTIONS_OWN,
        get_employee_work_zone_ids,
    )

    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS)

    show_own_only = has_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS_OWN)

    q = (
        db.query(InspectionBooking)
        .options(
            joinedload(InspectionBooking.vehicle),
            joinedload(InspectionBooking.organization),
        )
        .filter(InspectionBooking.organization_id == org_id)
    )

    if show_own_only:
        assigned_zone_ids = get_employee_work_zone_ids(db, current_user, org_id)

        if assigned_zone_ids:
            q = q.filter(
                or_(
                    InspectionBooking.created_by_user_id == current_user.id,
                    InspectionBooking.work_zone_id.in_(assigned_zone_ids),
                )
            )
        else:
            q = q.filter(InspectionBooking.created_by_user_id == current_user.id)

    if client_id is not None:
        client = (
            db.query(AutoserviceClient)
            .filter(
                AutoserviceClient.id == client_id,
                AutoserviceClient.organization_id == org_id,
            )
            .first()
        )
        if not client:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Клиент не найден")
        related_ids = related_autoservice_client_ids(db, client)
        phone_clauses = [InspectionBooking.client_id.in_(related_ids)]
        phone = (client.phone or "").strip()
        if phone:
            phone_clauses.append(InspectionBooking.phone == phone)
        q = q.filter(or_(*phone_clauses))
    if status_filter:
        if status_filter not in VALID_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Недопустимый статус",
            )
        q = q.filter(InspectionBooking.status == status_filter)
    return q.order_by(*_booking_order_by(sort_by, sort_dir)).all(), q.count()


def _booking_order_by(sort_by: str, sort_dir: str):
    if sort_by == "preferred_date":
        date_column = InspectionBooking.preferred_date
        time_column = InspectionBooking.preferred_time
        if sort_dir == "desc":
            return (
                date_column.desc(),
                time_column.desc().nulls_last(),
                InspectionBooking.id.desc(),
            )
        return (
            date_column.asc(),
            time_column.asc().nulls_last(),
            InspectionBooking.id.desc(),
        )
    return (InspectionBooking.created_at.desc(), InspectionBooking.id.desc())


def _create_staff_inspection_booking(
    payload: InspectionBookingStaffCreate,
    db: Session,
    current_user: User | None,
    org_id: str,
    background_tasks: BackgroundTasks,
):
    raw_phone = (payload.phone or "").strip()
    phone = _normalize_phone_or_400(raw_phone) if raw_phone else None
    notes = (payload.notes or "").strip() or None
    garage_vehicle_id = payload.garage_vehicle_id
    client_id = payload.client_id
    vehicle = None
    work_zone_id = None
    if client_id is not None:
        client = (
            db.query(AutoserviceClient)
            .filter(
                AutoserviceClient.id == client_id,
                AutoserviceClient.organization_id == org_id,
                AutoserviceClient.status == "active",
            )
            .first()
        )
        if not client:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Клиент не найден",
            )
    if garage_vehicle_id is not None:
        vehicle = (
            db.query(GarageVehicle)
            .filter(
                GarageVehicle.id == garage_vehicle_id,
                GarageVehicle.organization_id == org_id,
            )
            .first()
        )
        if not vehicle:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Автомобиль не найден",
            )
        if client_id is not None and vehicle.client_id != client_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Автомобиль не принадлежит выбранному клиенту",
            )
        client_id = vehicle.client_id
    if payload.work_zone_id is not None:
        zone = (
            db.query(AutoserviceWorkZone)
            .filter(
                AutoserviceWorkZone.id == payload.work_zone_id,
                AutoserviceWorkZone.organization_id == org_id,
                AutoserviceWorkZone.is_active.is_(True),
            )
            .first()
        )
        if not zone:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Рабочая зона не найдена",
            )
        work_zone_id = zone.id
    early = _dedup_check_before_create(
        db,
        org_id,
        payload,
        client_id=client_id,
        phone=phone,
        name=payload.name,
    )
    if early is not None:
        return _booking_to_view(early)
    row = InspectionBooking(
        organization_id=org_id,
        client_id=client_id,
        client_request_id=payload.client_request_id,
        garage_vehicle_id=vehicle.id if vehicle else None,
        name=payload.name.strip(),
        phone=phone,
        preferred_date=payload.preferred_date,
        preferred_time=payload.preferred_time,
        vehicle_make=(payload.vehicle_make or "").strip() or None,
        vehicle_model=(payload.vehicle_model or "").strip() or None,
        status=(
            "confirmed"
            if has_autoservice_permission(
                db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS_CONFIRM
            )
            else "new"
        ),
        source="staff",
        created_by_user_id=current_user.id if current_user else None,
        work_zone_id=work_zone_id,
        notes=notes,
    )
    db.add(row)
    replayed = _commit_inspection_booking(db, org_id, payload.client_request_id)
    if replayed is not None:
        return _booking_to_view(replayed)
    db.refresh(row)
    if vehicle:
        row.vehicle = vehicle
    background_tasks.add_task(
        _run_booking_side_effects,
        row.id,
        "staff",
        current_user.id if current_user else None,
    )
    return _booking_to_view(row)


@router.post(
    "/autoservice/inspection-bookings",
    response_model=InspectionBookingView,
    status_code=status.HTTP_201_CREATED,
)
def create_staff_inspection_booking(
    payload: InspectionBookingStaffCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS)
    return _create_staff_inspection_booking(
        payload, db, current_user, org_id, background_tasks
    )


@router.patch(
    "/autoservice/inspection-bookings/{booking_id}",
    response_model=InspectionBookingView,
)
def patch_inspection_booking(
    booking_id: int,
    payload: InspectionBookingPatch,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS)
    data = payload.model_dump(exclude_unset=True)
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Нет полей для обновления",
        )
    row = (
        db.query(InspectionBooking)
        .options(joinedload(InspectionBooking.vehicle))
        .filter(
            InspectionBooking.id == booking_id,
            InspectionBooking.organization_id == org_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заявка не найдена",
        )
    previous_status = row.status
    if "status" in data and data["status"] is not None:
        if data["status"] not in VALID_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Недопустимый статус",
            )
        if data["status"] == "confirmed" and row.status != "confirmed":
            if not has_autoservice_permission(
                db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS_CONFIRM
            ):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Нет права подтверждать заявки",
                )
        row.status = data["status"]
    if "name" in data and data["name"] is not None:
        name = data["name"].strip()
        if len(name) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Имя должно содержать минимум 2 символа",
            )
        row.name = name[:120]
    if "phone" in data:
        raw_phone = (data["phone"] or "").strip()
        row.phone = _normalize_phone_or_400(raw_phone) if raw_phone else None
    if "preferred_date" in data and data["preferred_date"] is not None:
        row.preferred_date = data["preferred_date"]
    if "preferred_time" in data:
        row.preferred_time = data["preferred_time"]
    if "vehicle_make" in data:
        row.vehicle_make = (data["vehicle_make"] or "").strip() or None
    if "vehicle_model" in data:
        row.vehicle_model = (data["vehicle_model"] or "").strip() or None
    if "client_id" in data or "garage_vehicle_id" in data:
        client_id = data.get("client_id", row.client_id)
        garage_vehicle_id = data.get("garage_vehicle_id", row.garage_vehicle_id)
        if client_id is not None:
            client = (
                db.query(AutoserviceClient)
                .filter(
                    AutoserviceClient.id == client_id,
                    AutoserviceClient.organization_id == org_id,
                    AutoserviceClient.status == "active",
                )
                .first()
            )
            if not client:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Клиент не найден",
                )
        if garage_vehicle_id is not None:
            vehicle = (
                db.query(GarageVehicle)
                .filter(
                    GarageVehicle.id == garage_vehicle_id,
                    GarageVehicle.organization_id == org_id,
                )
                .first()
            )
            if not vehicle:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Автомобиль не найден",
                )
            if client_id is not None and vehicle.client_id != client_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Автомобиль не принадлежит выбранному клиенту",
                )
            client_id = vehicle.client_id
        row.client_id = client_id
        row.garage_vehicle_id = garage_vehicle_id
    if "work_zone_id" in data:
        work_zone_id = data["work_zone_id"]
        if work_zone_id is not None:
            zone = (
                db.query(AutoserviceWorkZone)
                .filter(
                    AutoserviceWorkZone.id == work_zone_id,
                    AutoserviceWorkZone.organization_id == org_id,
                    AutoserviceWorkZone.is_active.is_(True),
                )
                .first()
            )
            if not zone:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Рабочая зона не найдена",
                )
        row.work_zone_id = work_zone_id
    if "notes" in data:
        notes = data["notes"]
        row.notes = (notes or "").strip() or None
    db.commit()
    db.refresh(row)
    if row.status == "confirmed" and previous_status != "confirmed":
        notify_inspection_booking_client(db, row, "confirmed")
    elif row.status == "cancelled" and previous_status != "cancelled":
        notify_inspection_booking_client(db, row, "cancelled")
    request_org_sync(row.organization_id)
    status_changed = row.status != previous_status
    log_autoservice(
        db,
        event_type="inspection_booking_status_changed" if status_changed else "inspection_booking_updated",
        summary=(
            f"Статус записи на осмотр {inspection_booking_label(row)}: "
            f"{booking_status_label(previous_status)} → {booking_status_label(row.status)}"
            if status_changed
            else f"Изменена запись на осмотр: {inspection_booking_label(row)}"
        ),
        user=current_user,
        organization_id=org_id,
        entity_type="inspection_booking",
        entity_id=row.id,
        details={
            "changed_fields": sorted(data),
            "status": row.status,
            "previous_status": previous_status,
        },
    )
    return _booking_to_view(row)


@router.get(
    "/autoservice/inspection-bookings/me/{booking_id}",
    response_model=InspectionBookingView,
)
def get_my_inspection_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _booking_to_view(_my_inspection_booking_or_404(db, current_user, booking_id))


@router.post(
    "/autoservice/inspection-bookings/me/{booking_id}/cancel",
    response_model=InspectionBookingView,
)
def cancel_my_inspection_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    row = _my_inspection_booking_or_404(db, current_user, booking_id)
    if row.status not in ("new", "confirmed"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Эту запись уже нельзя отменить",
        )
    row.status = "cancelled"
    db.commit()
    db.refresh(row)
    notify_booking_cancelled_by_client(db, row)
    request_org_sync(row.organization_id)
    log_autoservice(
        db,
        event_type="inspection_booking_status_changed",
        summary=f"Клиент отменил запись на осмотр: {inspection_booking_label(row)}",
        user=current_user,
        organization_id=row.organization_id,
        entity_type="inspection_booking",
        entity_id=row.id,
        details={"status": row.status, "by": "client"},
    )
    return _booking_to_view(row)


@router.delete(
    "/autoservice/inspection-bookings/me/{booking_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_my_inspection_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Клиент удаляет свою заявку — только пока сервис её не подтвердил.
    Подтверждённая запись удаляться не может: для неё есть отмена."""
    row = _my_inspection_booking_or_404(db, current_user, booking_id)
    if row.status != "new":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Удалить можно только неподтверждённую заявку — подтверждённую запись можно отменить",
        )
    org_id = row.organization_id
    label = inspection_booking_label(row)
    notify_booking_cancelled_by_client(db, row)
    db.delete(row)
    db.commit()
    request_org_sync(org_id)
    log_autoservice(
        db,
        event_type="inspection_booking_deleted",
        summary=f"Клиент удалил заявку на осмотр: {label}",
        user=current_user,
        organization_id=org_id,
        entity_type="inspection_booking",
        entity_id=booking_id,
        details={"status": "new", "by": "client"},
    )


@router.delete(
    "/autoservice/inspection-bookings/{booking_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_inspection_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_INSPECTIONS)
    row = (
        db.query(InspectionBooking)
        .filter(
            InspectionBooking.id == booking_id,
            InspectionBooking.organization_id == org_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заявка не найдена",
        )
    org_id_for_sync = row.organization_id
    label = inspection_booking_label(row)
    booking_status = row.status
    db.delete(row)
    db.commit()
    request_org_sync(org_id_for_sync)
    log_autoservice(
        db,
        event_type="inspection_booking_deleted",
        summary=f"Удалена запись на осмотр: {label}",
        user=current_user,
        organization_id=org_id_for_sync,
        entity_type="inspection_booking",
        entity_id=booking_id,
        details={"status": booking_status},
    )


@router.post(
    "/autoservice/inspection-bookings/{booking_id}/sms",
    response_model=SmsSendResult,
)
def send_inspection_booking_sms(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Send a fixed-template SMS about the booking to its phone via SMSC."""
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_PLANNER)
    row = (
        db.query(InspectionBooking)
        .filter(
            InspectionBooking.id == booking_id,
            InspectionBooking.organization_id == org_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Запись не найдена",
        )
    if not (row.phone or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="В записи нет телефона",
        )

    org = db.query(Organization).filter(Organization.id == org_id).first()
    org_address = (org.address or "").strip() if org else ""
    date_label = row.preferred_date.strftime("%d.%m.%Y") if row.preferred_date else ""
    time_label = row.preferred_time.strftime("%H:%M") if row.preferred_time else ""
    when = " ".join(part for part in (date_label, f"в {time_label}" if time_label else "") if part)
    text = f"Здравствуйте! Вы записаны в автосервис на {when}."
    if org_address:
        text += f" По адресу: {org_address}."

    message = send_sms(
        db,
        row.phone,
        text,
        organization_id=org_id,
        inspection_booking_id=row.id,
        user_id=current_user.id,
    )
    db.commit()
    log_autoservice(
        db,
        event_type="inspection_booking_sms_sent",
        summary=f"SMS по записи на осмотр {inspection_booking_label(row)}: {row.phone} ({message.status})",
        user=current_user,
        organization_id=org_id,
        entity_type="inspection_booking",
        entity_id=row.id,
        details={"phone": row.phone, "status": message.status, "cost": str(message.cost)},
    )
    return SmsSendResult(
        status=message.status,
        cost=message.cost,
        error_message=message.error_message,
    )
