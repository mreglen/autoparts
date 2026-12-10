# app/routers/admin.py
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload, selectinload
from app.models.user import User
from app.models.organization import Organization
from app.models.pending_seller import PendingSeller
from app.models.autoservice_tariff_application import AutoserviceTariffApplication
from app.models.autoservice_settings import AutoserviceSettings
from app.models.product import Product
from app.models.stock_out import StockOut
from app.services.stock_out_sales import list_warehouse_sales, warehouse_sales_totals
from app.services.autoservice_notifications import notify_tariff_application_reviewed
from app.db.database import get_db
from app.utils.site_settings_db import get_or_create_site_settings
from app.utils.admin_org_access import get_seller_organization
from app.utils.org_markup import (
    apply_global_markup_to_organizations,
    build_org_markup_info,
    effective_markup_percent,
    effective_markup_tier,
    global_markup_percent,
)
from app.models.client import Client as ClientModel
from app.models.vehicle import Vehicle as VehicleModel
from app.models.storage_location import StorageLocation as StorageLocationModel
from app.schemas.event_log import EventLogResponse
from app.schemas.user import (
    AdminUserAuditResponse,
    AdminUserDetail,
    AdminUserListItem,
    AdminUserMarkupInfo,
    UserResponse,
    UserSessionBrief,
    UserUpdate,
)
from app.schemas.audit import AuditEventRow
from app.models.user_session import UserSession
from app.services.audit_service import (
    events_to_dicts,
    list_user_audit_events,
)
from app.utils.user_avatar import avatar_public_url
from app.schemas.organization import Organization as OrganizationSchema, OrganizationCreate, OrganizationUpdate
from typing import List, Literal, Optional
from pydantic import BaseModel, Field
from app.core.auth import get_current_admin_user, get_current_user
from app.core.security import get_password_hash
from app.utils.id_generator import random_id
from app.services.organization_clients import (
    get_buyer_orders_for_organization,
    list_buyers_for_organization,
)
from app.services.photo_localization import (
    format_failures_for_output,
    list_orgs_with_avito_photos,
    migrate_external_product_photos,
)
from app.services.product_photo_thumbs import (
    generate_thumbs,
    get_thumbs_stats,
)
from app.services.product_photo_reprocess import (
    get_reprocess_stats,
    reprocess_stuck_photos,
)
from app.services.internal_code_migration import (
    format_changes_for_output,
    migrate_internal_codes,
)
from app.services.product_price_migration import (
    format_price_changes_for_output,
    migrate_product_prices,
)
from app.services.sitemap_service import (
    DEFAULT_PRODUCT_URLS_LIMIT,
    generate_latest_product_urls_download,
    get_new_parts_sitemap_cache_meta,
    get_products_sitemap_cache_meta,
    get_site_sitemap_files,
    summarize_site_page_counts,
    rebuild_all_sitemaps_cache,
    rebuild_new_parts_sitemap_cache,
    rebuild_products_sitemap_cache,
)
from app.core.config import settings
from app.utils.yandex_integration_db import get_or_create_yandex_integration
from app.schemas.client import ClientBuyerOrdersResponse, ClientListItemResponse
from app.utils.event_logger import log_event
from app.utils.user_public_code import assign_public_code
from app.services.audit_service import (
    AuditListFilters,
    list_audit_events,
    log_audit,
    require_audit_access,
)
from app.utils.email import send_verification_email, send_welcome_email
from app.schemas.server_stats import ServerStatsOut
from app.services.server_stats_service import collect_server_stats
from app.services.deploy_update_service import (
    get_deploy_update_status,
    start_deploy_update,
)
import math
import secrets
import string
from datetime import datetime, timedelta, timezone

router = APIRouter(prefix="/admin", tags=["Admin"])


def _new_parts_markup_percent_value(row) -> float:
    v = getattr(row, "new_parts_markup_percent", None)
    return float(v) if v is not None else 15.0


def _mobile_setting_value(row, name: str) -> Optional[str]:
    v = getattr(row, name, None)
    v = (str(v) if v is not None else "").strip()
    return v or None


class SiteSettingsResponse(BaseModel):
    show_new_autoparts: bool
    show_site_reviews: bool = True
    show_yandex_badge: bool = True
    show_warehouse_inventory: bool = False
    show_autoservice: bool = False
    new_parts_markup_percent: float
    used_parts_purchase_mode: str = "both"
    round_product_prices: bool = False
    mobile_min_app_version: Optional[str] = None
    mobile_apk_version: Optional[str] = None
    mobile_apk_url: Optional[str] = None
    mobile_apk_notes: Optional[str] = None


class SiteSettingsPatch(BaseModel):
    show_new_autoparts: Optional[bool] = None
    show_site_reviews: Optional[bool] = None
    show_yandex_badge: Optional[bool] = None
    show_warehouse_inventory: Optional[bool] = None
    show_autoservice: Optional[bool] = None
    new_parts_markup_percent: Optional[float] = Field(None, ge=0, le=500)
    used_parts_purchase_mode: Optional[str] = None
    round_product_prices: Optional[bool] = None
    mobile_min_app_version: Optional[str] = Field(None, max_length=32)
    mobile_apk_version: Optional[str] = Field(None, max_length=32)
    mobile_apk_url: Optional[str] = Field(None, max_length=500)
    mobile_apk_notes: Optional[str] = None
    global_markup_apply_mode: Optional[str] = Field(
        None,
        description="all — применить глобальную наценку ко всем организациям; skip_manual — пропустить организации с ручной наценкой",
    )


class OrdersV2MigrationResponse(BaseModel):
    used_created: int
    new_created: int
    avito_created: int
    skipped: int


class PhotoLocalizationAdminRequest(BaseModel):
    dry_run: bool = False
    org_id: Optional[str] = None
    org_ids: Optional[List[str]] = None
    all_external: bool = False
    limit: Optional[int] = Field(None, ge=1, le=50000)
    failure_limit: int = Field(30, ge=1, le=200)
    per_photo_timeout_s: float = Field(25.0, ge=1.0, le=120.0)
    celery_timeout_s: int = Field(120, ge=5, le=600)


class PhotoLocalizationFailure(BaseModel):
    photo_id: int
    old_url: str
    reason: str


class PhotoLocalizationOrgResult(BaseModel):
    org_id: str
    org_name: str = ""
    avito_photo_count: int = 0
    scanned: int = 0
    matched: int = 0
    migrated: int = 0
    failed: int = 0
    skipped: int = 0


class PhotoLocalizationAdminResponse(BaseModel):
    dry_run: bool
    scanned: int
    matched: int
    migrated: int
    failed: int
    skipped: int
    failures: List[PhotoLocalizationFailure]
    by_org: List[PhotoLocalizationOrgResult] = []


class PhotoLocalizationOrgPreview(BaseModel):
    org_id: str
    org_name: str = ""
    avito_photo_count: int = 0


class PhotoLocalizationOrgsResponse(BaseModel):
    organizations: List[PhotoLocalizationOrgPreview]
    total_avito_photos: int = 0


class ProductPhotoThumbsStatsResponse(BaseModel):
    total: int
    with_thumb: int
    missing_thumb: int
    external_skipped: int


class ProductPhotoThumbsGenerateRequest(BaseModel):
    mode: str = Field("missing", description="missing | force")
    limit: int = Field(500, ge=1, le=5000)
    batch_size: int = Field(50, ge=1, le=500)
    failure_limit: int = Field(30, ge=1, le=200)


class ProductPhotoThumbsFailure(BaseModel):
    photo_id: int
    photo_url: str
    reason: str


class ProductPhotoThumbsGenerateResponse(BaseModel):
    mode: str
    processed: int
    created: int
    linked_existing_file: int
    skipped: int
    failed: int
    failures: List[ProductPhotoThumbsFailure]


class ProductPhotoReprocessStatsResponse(BaseModel):
    total_photos: int
    temp_url: int
    unfinished_status: int
    reprocess_candidates: int


class ProductPhotoReprocessRequest(BaseModel):
    limit: int = Field(50, ge=1, le=500)
    only_temp: bool = True
    failure_limit: int = Field(30, ge=1, le=200)


class ProductPhotoReprocessFailure(BaseModel):
    photo_id: int
    photo_url: str
    reason: str


class ProductPhotoReprocessResponse(BaseModel):
    processed: int
    queued: int
    skipped: int
    failed: int
    task_ids: List[str] = []
    failures: List[ProductPhotoReprocessFailure] = []


class InternalCodeMigrationRequest(BaseModel):
    dry_run: bool = True
    org_id: Optional[str] = None
    limit: Optional[int] = Field(None, ge=1, le=50000)
    change_limit: int = Field(50, ge=1, le=200)


class InternalCodeMigrationChange(BaseModel):
    entity_type: str
    entity_id: int
    organization_id: Optional[str] = None
    old_code: str
    new_code: str
    prefix: Optional[str] = None


class InternalCodeMigrationFailure(BaseModel):
    entity_type: str
    entity_id: int
    reason: str


class InternalCodeMigrationResponse(BaseModel):
    dry_run: bool
    scanned: int
    migrated: int
    skipped: int
    failed: int
    changes: List[InternalCodeMigrationChange]
    failures: List[InternalCodeMigrationFailure]


class ProductPriceMigrationRequest(BaseModel):
    dry_run: bool = True
    org_id: Optional[str] = None
    limit: Optional[int] = Field(None, ge=1, le=50000)
    change_limit: int = Field(50, ge=1, le=200)


class ProductPriceMigrationChange(BaseModel):
    product_id: int
    organization_id: Optional[str] = None
    old_price: float
    new_price: float


class ProductPriceMigrationFailure(BaseModel):
    product_id: int
    reason: str


class ProductPriceMigrationResponse(BaseModel):
    dry_run: bool
    scanned: int
    migrated: int
    skipped: int
    failed: int
    changes: List[ProductPriceMigrationChange]
    failures: List[ProductPriceMigrationFailure]


@router.get("/server-stats", response_model=ServerStatsOut)
def get_server_stats(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    return collect_server_stats(db)


@router.get("/deploy-update")
def get_deploy_update(
    current_user: User = Depends(get_current_admin_user),
):
    del current_user
    return get_deploy_update_status()


@router.post("/deploy-update")
def post_deploy_update(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    try:
        result = start_deploy_update(user_id=current_user.id)
    except RuntimeError as exc:
        msg = str(exc)
        code = (
            status.HTTP_409_CONFLICT
            if "уже выполняется" in msg.lower()
            else status.HTTP_503_SERVICE_UNAVAILABLE
        )
        raise HTTPException(status_code=code, detail=msg) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Не удалось запустить update: {exc}",
        ) from exc

    log_audit(
        db,
        event_type="deploy_update_started",
        category="admin",
        summary="Запущено production-обновление (update)",
        user=current_user,
        details={"status": result.get("status"), "started_at": result.get("started_at")},
        entity_type="system",
        entity_id="update",
    )
    return result


@router.get("/site-settings", response_model=SiteSettingsResponse)
def get_site_settings_admin(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    row = get_or_create_site_settings(db)
    mode = getattr(row, "used_parts_purchase_mode", None) or "both"
    return SiteSettingsResponse(
        show_new_autoparts=row.show_new_autoparts,
        show_site_reviews=getattr(row, "show_site_reviews", True) is not False,
        show_yandex_badge=getattr(row, "show_yandex_badge", True) is not False,
        show_warehouse_inventory=getattr(row, "show_warehouse_inventory", False) is True,
        show_autoservice=getattr(row, "show_autoservice", False) is True,
        new_parts_markup_percent=_new_parts_markup_percent_value(row),
        used_parts_purchase_mode=mode,
        round_product_prices=getattr(row, "round_product_prices", False) is True,
        mobile_min_app_version=_mobile_setting_value(row, "mobile_min_app_version"),
        mobile_apk_version=_mobile_setting_value(row, "mobile_apk_version"),
        mobile_apk_url=_mobile_setting_value(row, "mobile_apk_url"),
        mobile_apk_notes=_mobile_setting_value(row, "mobile_apk_notes"),
    )


@router.patch("/site-settings", response_model=SiteSettingsResponse)
def patch_site_settings_admin(
    payload: SiteSettingsPatch,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    data = payload.dict(exclude_unset=True)
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Нет полей для обновления",
        )
    row = get_or_create_site_settings(db)
    if "show_new_autoparts" in data:
        row.show_new_autoparts = data["show_new_autoparts"]
    if "show_site_reviews" in data:
        row.show_site_reviews = data["show_site_reviews"]
    if "show_yandex_badge" in data:
        row.show_yandex_badge = data["show_yandex_badge"]
    if "show_warehouse_inventory" in data:
        row.show_warehouse_inventory = bool(data["show_warehouse_inventory"])
    if "show_autoservice" in data:
        row.show_autoservice = bool(data["show_autoservice"])
    # Важно: наценки «на новые» редактируются только в `/admin/rossko/markup-settings`.
    # `/admin/site-settings` оставляем для флагов и прочих параметров, чтобы не было
    # двух конкурирующих источников правды.
    if "new_parts_markup_percent" in data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Наценка «на новые» редактируется только в /admin/rossko",
        )
    if "global_markup_apply_mode" in data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Применение глобальной наценки редактируется только в /admin/rossko",
        )
    if "used_parts_purchase_mode" in data:
        mode = data["used_parts_purchase_mode"]
        if mode not in ("cart_only", "cta_only", "both"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="used_parts_purchase_mode must be cart_only, cta_only, or both",
            )
        row.used_parts_purchase_mode = mode
    if "round_product_prices" in data:
        row.round_product_prices = bool(data["round_product_prices"])
    for mobile_field in (
        "mobile_min_app_version",
        "mobile_apk_version",
        "mobile_apk_url",
        "mobile_apk_notes",
    ):
        if mobile_field in data:
            value = (str(data[mobile_field]) if data[mobile_field] is not None else "").strip()
            setattr(row, mobile_field, value or None)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        event_type="site_settings_updated",
        category="settings",
        summary="Настройки сайта обновлены",
        user=current_user,
        details={"updated_fields": list(data.keys())},
    )
    mode = getattr(row, "used_parts_purchase_mode", None) or "both"
    return SiteSettingsResponse(
        show_new_autoparts=row.show_new_autoparts,
        show_site_reviews=getattr(row, "show_site_reviews", True) is not False,
        show_yandex_badge=getattr(row, "show_yandex_badge", True) is not False,
        show_warehouse_inventory=getattr(row, "show_warehouse_inventory", False) is True,
        show_autoservice=getattr(row, "show_autoservice", False) is True,
        new_parts_markup_percent=_new_parts_markup_percent_value(row),
        used_parts_purchase_mode=mode,
        round_product_prices=getattr(row, "round_product_prices", False) is True,
        mobile_min_app_version=_mobile_setting_value(row, "mobile_min_app_version"),
        mobile_apk_version=_mobile_setting_value(row, "mobile_apk_version"),
        mobile_apk_url=_mobile_setting_value(row, "mobile_apk_url"),
        mobile_apk_notes=_mobile_setting_value(row, "mobile_apk_notes"),
    )


@router.post("/migrations/orders-v2/up", response_model=OrdersV2MigrationResponse)
def migrate_orders_v2_up(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Миграции заказов отключены (таблицы и ORM-модели заказов удалены)",
    )


@router.post("/migrations/orders-v2/down")
def migrate_orders_v2_down(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Миграции заказов отключены (таблицы и ORM-модели заказов удалены)",
    )


@router.get("/photos/localize-external/orgs", response_model=PhotoLocalizationOrgsResponse)
def list_photo_localization_orgs(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    rows = list_orgs_with_avito_photos(db)
    organizations = [
        PhotoLocalizationOrgPreview(
            org_id=row.org_id,
            org_name=row.org_name,
            avito_photo_count=row.avito_photo_count,
        )
        for row in rows
    ]
    return PhotoLocalizationOrgsResponse(
        organizations=organizations,
        total_avito_photos=sum(row.avito_photo_count for row in rows),
    )


@router.post("/photos/localize-external", response_model=PhotoLocalizationAdminResponse)
def localize_external_product_photos_admin(
    payload: PhotoLocalizationAdminRequest,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_ids = [str(v).strip() for v in (payload.org_ids or []) if str(v or "").strip()]
    if not org_ids and not (payload.org_id or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Выберите хотя бы одну организацию (org_ids)",
        )
    result = migrate_external_product_photos(
        db,
        dry_run=payload.dry_run,
        org_id=payload.org_id,
        org_ids=org_ids or None,
        process_all_external=payload.all_external,
        row_limit=payload.limit,
        per_photo_timeout_s=payload.per_photo_timeout_s,
        celery_timeout_s=payload.celery_timeout_s,
    )
    counters = result.counters
    failures = format_failures_for_output(result.failures, limit=payload.failure_limit)
    by_org = [
        PhotoLocalizationOrgResult(
            org_id=row.org_id,
            org_name=row.org_name,
            avito_photo_count=row.avito_photo_count,
            scanned=row.scanned,
            matched=row.matched,
            migrated=row.migrated,
            failed=row.failed,
            skipped=row.skipped,
        )
        for row in result.by_org
    ]
    log_audit(
        db,
        event_type="admin_photo_localization_run",
        category="admin",
        summary="Запущена локализация внешних ссылок фото",
        user=current_user,
        details={
            "dry_run": payload.dry_run,
            "org_id": payload.org_id,
            "org_ids": org_ids or ([payload.org_id] if payload.org_id else []),
            "all_external": payload.all_external,
            "limit": payload.limit,
            "scanned": counters.scanned,
            "matched": counters.matched,
            "migrated": counters.migrated,
            "failed": counters.failed,
            "skipped": counters.skipped,
        },
    )
    return PhotoLocalizationAdminResponse(
        dry_run=payload.dry_run,
        scanned=counters.scanned,
        matched=counters.matched,
        migrated=counters.migrated,
        failed=counters.failed,
        skipped=counters.skipped,
        failures=failures,
        by_org=by_org,
    )


@router.get("/photos/thumbs/stats", response_model=ProductPhotoThumbsStatsResponse)
def product_photo_thumbs_stats(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    stats = get_thumbs_stats(db)
    return ProductPhotoThumbsStatsResponse(
        total=stats.total,
        with_thumb=stats.with_thumb,
        missing_thumb=stats.missing_thumb,
        external_skipped=stats.external_skipped,
    )


@router.post("/photos/thumbs/generate", response_model=ProductPhotoThumbsGenerateResponse)
def product_photo_thumbs_generate(
    payload: ProductPhotoThumbsGenerateRequest,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    mode = (payload.mode or "missing").strip().lower()
    if mode not in ("missing", "force"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="mode must be 'missing' or 'force'",
        )
    result = generate_thumbs(
        db,
        mode=mode,
        limit=payload.limit,
        batch_size=payload.batch_size,
        failure_limit=payload.failure_limit,
        invalidate_cache=True,
    )
    log_audit(
        db,
        event_type="admin_product_photo_thumbs_run",
        category="admin",
        summary="Запущена генерация превью фото товаров",
        user=current_user,
        details={
            "mode": result.mode,
            "limit": payload.limit,
            "batch_size": payload.batch_size,
            "processed": result.processed,
            "created": result.created,
            "linked_existing_file": result.linked_existing_file,
            "skipped": result.skipped,
            "failed": result.failed,
        },
    )
    return ProductPhotoThumbsGenerateResponse(
        mode=result.mode,
        processed=result.processed,
        created=result.created,
        linked_existing_file=result.linked_existing_file,
        skipped=result.skipped,
        failed=result.failed,
        failures=[
            ProductPhotoThumbsFailure(
                photo_id=f.photo_id,
                photo_url=f.photo_url,
                reason=f.reason,
            )
            for f in result.failures
        ],
    )


@router.get("/photos/reprocess/stats", response_model=ProductPhotoReprocessStatsResponse)
def product_photo_reprocess_stats(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    stats = get_reprocess_stats(db)
    return ProductPhotoReprocessStatsResponse(
        total_photos=stats.total_photos,
        temp_url=stats.temp_url,
        unfinished_status=stats.unfinished_status,
        reprocess_candidates=stats.reprocess_candidates,
    )


@router.post("/photos/reprocess", response_model=ProductPhotoReprocessResponse)
def product_photo_reprocess(
    payload: ProductPhotoReprocessRequest,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    result = reprocess_stuck_photos(
        db,
        limit=payload.limit,
        only_temp=payload.only_temp,
        failure_limit=payload.failure_limit,
        invalidate_cache=True,
    )
    log_audit(
        db,
        event_type="admin_product_photo_reprocess_run",
        category="admin",
        summary="Запущена повторная обработка застрявших фото товаров",
        user=current_user,
        details={
            "limit": payload.limit,
            "only_temp": payload.only_temp,
            "processed": result.processed,
            "queued": result.queued,
            "skipped": result.skipped,
            "failed": result.failed,
        },
    )
    return ProductPhotoReprocessResponse(
        processed=result.processed,
        queued=result.queued,
        skipped=result.skipped,
        failed=result.failed,
        task_ids=result.task_ids,
        failures=[
            ProductPhotoReprocessFailure(
                photo_id=f.photo_id,
                photo_url=f.photo_url,
                reason=f.reason,
            )
            for f in result.failures
        ],
    )


@router.post("/products/migrate-internal-codes", response_model=InternalCodeMigrationResponse)
def migrate_product_internal_codes_admin(
    payload: InternalCodeMigrationRequest,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    result = migrate_internal_codes(
        db,
        dry_run=payload.dry_run,
        org_id=payload.org_id,
        limit=payload.limit,
        change_limit=payload.change_limit,
    )
    counters = result.counters
    changes = format_changes_for_output(result.changes, limit=payload.change_limit)
    failures = [
        InternalCodeMigrationFailure(entity_type=entity_type, entity_id=entity_id, reason=reason)
        for entity_type, entity_id, reason in result.failures[: payload.change_limit]
    ]
    log_audit(
        db,
        event_type="admin_internal_code_migration_run",
        category="admin",
        summary="Запущена миграция внутренних кодов товаров",
        user=current_user,
        details={
            "dry_run": payload.dry_run,
            "org_id": payload.org_id,
            "limit": payload.limit,
            "scanned": counters.scanned,
            "migrated": counters.migrated,
            "skipped": counters.skipped,
            "failed": counters.failed,
            "changes_preview": changes[:10],
        },
    )
    return InternalCodeMigrationResponse(
        dry_run=payload.dry_run,
        scanned=counters.scanned,
        migrated=counters.migrated,
        skipped=counters.skipped,
        failed=counters.failed,
        changes=[InternalCodeMigrationChange(**row) for row in changes],
        failures=failures,
    )


@router.post("/products/round-prices", response_model=ProductPriceMigrationResponse)
def round_product_prices_admin(
    payload: ProductPriceMigrationRequest,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    result = migrate_product_prices(
        db,
        dry_run=payload.dry_run,
        org_id=payload.org_id,
        limit=payload.limit,
        change_limit=payload.change_limit,
    )
    counters = result.counters
    changes = format_price_changes_for_output(result.changes, limit=payload.change_limit)
    failures = [
        ProductPriceMigrationFailure(product_id=product_id, reason=reason)
        for product_id, reason in result.failures[: payload.change_limit]
    ]
    log_audit(
        db,
        event_type="admin_product_price_rounding_run",
        category="admin",
        summary="Запущено округление цен товаров до целых рублей",
        user=current_user,
        details={
            "dry_run": payload.dry_run,
            "org_id": payload.org_id,
            "limit": payload.limit,
            "scanned": counters.scanned,
            "migrated": counters.migrated,
            "skipped": counters.skipped,
            "failed": counters.failed,
            "changes_preview": changes[:10],
        },
    )
    return ProductPriceMigrationResponse(
        dry_run=payload.dry_run,
        scanned=counters.scanned,
        migrated=counters.migrated,
        skipped=counters.skipped,
        failed=counters.failed,
        changes=[ProductPriceMigrationChange(**row) for row in changes],
        failures=failures,
    )


def _admin_user_list_item(user: User, db: Session) -> AdminUserListItem:
    org = user.organization
    active_count = (
        db.query(UserSession)
        .filter(UserSession.user_id == user.id, UserSession.is_active.is_(True))
        .count()
    )
    return AdminUserListItem(
        id=user.id,
        public_code=user.public_code,
        last_name=user.last_name,
        first_name=user.first_name,
        patronymic=user.patronymic,
        email=user.email,
        phone=user.phone,
        avatar_url=avatar_public_url(user.avatar_url),
        is_buyer=bool(user.is_buyer),
        is_seller=bool(user.is_seller),
        is_admin=bool(user.is_admin),
        is_director=bool(user.is_director),
        is_employee=bool(user.is_employee),
        organization_id=user.organization_id,
        organization_name=org.name if org else None,
        organization_phone=org.phone if org else None,
        active_sessions_count=active_count,
    )


@router.get("/users", response_model=List[AdminUserListItem])
def get_all_users(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    users = db.query(User).options(joinedload(User.organization)).order_by(User.last_name, User.first_name).all()
    return [_admin_user_list_item(u, db) for u in users]


@router.get("/users/{user_id}", response_model=AdminUserDetail)
def get_admin_user_detail(
    user_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).options(joinedload(User.organization)).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == user_id)
        .order_by(UserSession.last_activity.desc())
        .limit(50)
        .all()
    )
    session_briefs = [
        UserSessionBrief(
            id=s.id,
            device_info=s.device_info,
            ip_address=s.ip_address,
            is_active=bool(s.is_active),
            created_at=s.created_at.isoformat() if s.created_at else None,
            last_activity=s.last_activity.isoformat() if s.last_activity else None,
        )
        for s in sessions
    ]

    log_audit(
        db,
        event_type="admin_user_viewed",
        category="users",
        summary=f"Админ просмотрел пользователя #{user_id}",
        user=current_user,
        organization_id=user.organization_id,
        details={
            "target_user_id": user.id,
            "target_public_code": user.public_code,
            "target_email": user.email,
        },
        entity_type="user",
        entity_id=user.id,
    )

    base = _admin_user_list_item(user, db)
    settings_row = get_or_create_site_settings(db)
    markup = None
    if user.organization:
        markup = AdminUserMarkupInfo(**build_org_markup_info(user.organization, settings_row))
    return AdminUserDetail(**base.model_dump(), sessions=session_briefs, markup=markup)


class UserMarkupTierPatch(BaseModel):
    tier: Literal["auto", "buyer", "seller", "autoservice"]


@router.patch("/users/{user_id}/markup", response_model=AdminUserMarkupInfo)
def patch_admin_user_markup(
    user_id: int,
    payload: UserMarkupTierPatch,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).options(joinedload(User.organization)).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")
    if not user.organization_id or not user.organization:
        raise HTTPException(status_code=400, detail="У пользователя нет организации — наценка не применяется")

    org = user.organization
    settings_row = get_or_create_site_settings(db)

    if payload.tier == "auto":
        org.new_parts_markup_tier = None
        org.new_parts_markup_manual = False
    else:
        org.new_parts_markup_tier = payload.tier
        org.new_parts_markup_manual = True

    org.new_parts_markup_percent = effective_markup_percent(org, settings_row)

    db.commit()
    db.refresh(org)

    log_audit(
        db,
        event_type="admin_user_markup_changed",
        category="users",
        summary=f"Наценка пользователя #{user_id} ({org.name}): {payload.tier}",
        user=current_user,
        organization_id=org.id,
        details={
            "target_user_id": user.id,
            "tier": payload.tier,
            "tier_effective": effective_markup_tier(org),
            "markup_percent": effective_markup_percent(org, settings_row),
        },
        entity_type="user",
        entity_id=user.id,
    )

    return AdminUserMarkupInfo(**build_org_markup_info(org, settings_row))


@router.get("/users/{user_id}/audit", response_model=AdminUserAuditResponse)
def get_admin_user_audit(
    user_id: int,
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    rows, total = list_user_audit_events(db, user_id, page=page, limit=limit)
    pages = math.ceil(total / limit) if total else 0
    return AdminUserAuditResponse(
        rows=[AuditEventRow(**d) for d in events_to_dicts(db, rows)],
        total=total,
        page=page,
        limit=limit,
        pages=pages,
    )


@router.post("/users/{user_id}/revoke-sessions")
def revoke_user_sessions(
    user_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    active_sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == user_id, UserSession.is_active.is_(True))
        .all()
    )
    count = len(active_sessions)
    for session in active_sessions:
        session.is_active = False
    db.commit()

    log_audit(
        db,
        event_type="admin_user_sessions_revoked",
        category="users",
        summary=f"Админ завершил {count} сессий пользователя #{user_id}",
        user=current_user,
        organization_id=user.organization_id,
        details={
            "target_user_id": user.id,
            "target_public_code": user.public_code,
            "target_email": user.email,
            "sessions_revoked": count,
        },
        entity_type="user",
        entity_id=user.id,
    )

    return {"msg": f"Завершено сессий: {count}", "sessions_revoked": count}


@router.get("/events", response_model=List[EventLogResponse])
def get_event_log(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    limit: int = Query(200, ge=1, le=500),
):
    """Legacy endpoint; prefer GET /audit/events."""
    require_audit_access(db, current_user)
    rows, _total = list_audit_events(db, AuditListFilters(), page=1, limit=limit)
    return rows

@router.get("/organizations", response_model=List[OrganizationSchema])
def get_all_organizations(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db)
):
    organizations = db.query(Organization).all()
    return organizations

@router.put("/organizations/{org_id}", response_model=OrganizationSchema)
def update_organization_admin(
    org_id: str,
    org_update: OrganizationUpdate,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db)
):
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Организация не найдена")

    # Обновляем поля
    update_data = org_update.dict(exclude_unset=True)
    for key, value in update_data.items():
        setattr(org, key, value)

    db.commit()
    db.refresh(org)
    log_audit(
        db,
        event_type="organization_updated",
        category="settings",
        summary=f"Организация обновлена (админ): {org.name or org_id}",
        user=current_user,
        organization_id=org_id,
        details={"organization_id": org_id, "updated_fields": list(update_data.keys())},
        entity_type="organization",
        entity_id=org_id,
    )
    return org


class UnpaidCheckoutOrgView(BaseModel):
    id: str
    name: Optional[str] = None
    allow_unpaid_checkout: bool = False


class UnpaidCheckoutOrgPatch(BaseModel):
    is_enabled: bool


class UnpaidCheckoutBulkPayload(BaseModel):
    organization_ids: list[str] = Field(..., min_length=1)
    is_enabled: bool


def _unpaid_checkout_org_view(org: Organization) -> UnpaidCheckoutOrgView:
    return UnpaidCheckoutOrgView(
        id=org.id,
        name=org.name,
        allow_unpaid_checkout=bool(org.allow_unpaid_checkout),
    )


@router.get("/unpaid-checkout/organizations", response_model=List[UnpaidCheckoutOrgView])
def list_unpaid_checkout_organizations(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    orgs = db.query(Organization).order_by(Organization.name.asc()).all()
    return [_unpaid_checkout_org_view(org) for org in orgs]


@router.put("/unpaid-checkout/organizations/{org_id}", response_model=UnpaidCheckoutOrgView)
def set_unpaid_checkout_organization(
    org_id: str,
    payload: UnpaidCheckoutOrgPatch,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if org is None:
        raise HTTPException(status_code=404, detail="Организация не найдена")

    org.allow_unpaid_checkout = bool(payload.is_enabled)
    db.commit()
    db.refresh(org)
    log_audit(
        db,
        event_type="unpaid_checkout_org_updated",
        category="settings",
        summary=f"Оформление без оплаты для org {org_id}: {'вкл' if org.allow_unpaid_checkout else 'выкл'}",
        user=current_user,
        organization_id=org_id,
        details={"organization_id": org_id, "is_enabled": org.allow_unpaid_checkout},
        entity_type="organization",
        entity_id=org_id,
    )
    return _unpaid_checkout_org_view(org)


@router.post("/unpaid-checkout/organizations/bulk", response_model=List[UnpaidCheckoutOrgView])
def bulk_set_unpaid_checkout_organizations(
    payload: UnpaidCheckoutBulkPayload,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_ids = [oid.strip() for oid in payload.organization_ids if oid and oid.strip()]
    if not org_ids:
        raise HTTPException(status_code=400, detail="Список организаций пуст")

    orgs = db.query(Organization).filter(Organization.id.in_(org_ids)).all()
    results: list[UnpaidCheckoutOrgView] = []
    for org in orgs:
        org.allow_unpaid_checkout = bool(payload.is_enabled)
        results.append(_unpaid_checkout_org_view(org))

    db.commit()
    log_audit(
        db,
        event_type="unpaid_checkout_org_bulk",
        category="settings",
        summary=f"Массовое обновление оформления без оплаты: {len(results)} org",
        user=current_user,
        details={"organization_ids": [row.id for row in results], "is_enabled": payload.is_enabled},
    )
    return results


@router.get("/pending-sellers")
def get_pending_sellers(
    direction: str | None = None,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db)
):
    pending_sellers = db.query(PendingSeller).all()
    rows = [_serialize_pending_seller(row) for row in pending_sellers]
    if direction == "seller":
        rows = [row for row in rows if row["wants_seller"]]
    elif direction == "autoservice":
        rows = [row for row in rows if row["wants_autoservice"]]
    return rows


def _pending_seller_wants(row: PendingSeller) -> tuple[bool, bool]:
    """Resolve requested directions; legacy rows default to seller only."""
    wants_seller = getattr(row, "wants_seller", None)
    wants_autoservice = getattr(row, "wants_autoservice", None)
    if wants_seller is None and wants_autoservice is None:
        return True, False
    return bool(wants_seller), bool(wants_autoservice)


def _serialize_pending_seller(row: PendingSeller) -> dict:
    wants_seller, wants_autoservice = _pending_seller_wants(row)
    return {
        "id": row.id,
        "email": row.email,
        "phone": row.phone,
        "created_at": row.created_at,
        "last_name": row.last_name,
        "first_name": row.first_name,
        "patronymic": row.patronymic,
        "name_organization": row.name_organization,
        "description_organization": row.description_organization,
        "address_organization": row.address_organization,
        "wants_seller": wants_seller,
        "wants_autoservice": wants_autoservice,
    }


def _main_org_ids(db: Session) -> list[str]:
    """Organizations whose director is an admin — the platform main organization(s)."""
    rows = (
        db.query(User.organization_id)
        .filter(
            User.is_director == True,  # noqa: E712
            User.is_admin == True,  # noqa: E712
            User.organization_id.isnot(None),
        )
        .distinct()
        .all()
    )
    return [row[0] for row in rows]


def _serialize_main_org_employee(user: User) -> dict:
    return {
        "id": user.id,
        "last_name": user.last_name,
        "first_name": user.first_name,
        "patronymic": user.patronymic,
        "email": user.email,
        "phone": user.phone,
        "organization_id": user.organization_id,
        "cabinet_seller_enabled": bool(getattr(user, "cabinet_seller_enabled", False)),
        "cabinet_autoservice_enabled": bool(getattr(user, "cabinet_autoservice_enabled", False)),
    }


@router.get("/main-org-employees")
def get_main_org_employees(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_ids = _main_org_ids(db)
    if not org_ids:
        return []
    employees = (
        db.query(User)
        .filter(
            User.organization_id.in_(org_ids),
            User.is_employee == True,  # noqa: E712
            User.is_admin == False,  # noqa: E712
        )
        .order_by(User.last_name, User.first_name)
        .all()
    )
    return [_serialize_main_org_employee(row) for row in employees]


class MainOrgEmployeeCabinetsUpdate(BaseModel):
    cabinet_seller_enabled: Optional[bool] = None
    cabinet_autoservice_enabled: Optional[bool] = None


@router.patch("/main-org-employees/{user_id}/cabinets")
def update_main_org_employee_cabinets(
    user_id: int,
    payload: MainOrgEmployeeCabinetsUpdate,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_ids = _main_org_ids(db)
    target = db.query(User).filter(User.id == user_id).first()
    if (
        not target
        or not target.organization_id
        or target.organization_id not in org_ids
        or not target.is_employee
        or target.is_admin
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Сотрудник главной организации не найден",
        )

    changed: dict[str, bool] = {}
    if payload.cabinet_seller_enabled is not None:
        value = bool(payload.cabinet_seller_enabled)
        if bool(getattr(target, "cabinet_seller_enabled", False)) != value:
            target.cabinet_seller_enabled = value
            changed["cabinet_seller_enabled"] = value
    if payload.cabinet_autoservice_enabled is not None:
        value = bool(payload.cabinet_autoservice_enabled)
        if bool(getattr(target, "cabinet_autoservice_enabled", False)) != value:
            target.cabinet_autoservice_enabled = value
            changed["cabinet_autoservice_enabled"] = value

    if changed:
        db.commit()
        db.refresh(target)
        log_audit(
            db,
            event_type="main_org_employee_cabinets_updated",
            category="admin",
            summary=f"Обновлены кабинеты сотрудника главной организации #{target.id}",
            user=current_user,
            details={
                "target_user_id": target.id,
                "target_email": target.email,
                **changed,
            },
            entity_type="user",
            entity_id=str(target.id),
        )
    return _serialize_main_org_employee(target)


@router.get("/sellers")
def get_all_sellers(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db)
):
    sellers = db.query(User).filter(User.is_seller == True).all()
    settings_row = get_or_create_site_settings(db)
    # Convert to dict format with organization names
    sellers_data = []
    for seller in sellers:
        org = seller.organization
        seller_dict = {
            "id": seller.id,
            "last_name": seller.last_name,
            "first_name": seller.first_name,
            "patronymic": seller.patronymic,
            "email": seller.email,
            "phone": seller.phone,
            "organization_name": org.name if org else None,
            "organization_id": seller.organization_id,
            "is_director": bool(seller.is_director),
            "is_employee": bool(seller.is_employee),
            "is_seller": bool(seller.is_seller),
            "new_parts_markup_percent": effective_markup_percent(org, settings_row),
            "new_parts_markup_manual": bool(getattr(org, "new_parts_markup_manual", False)) if org else False,
            "global_new_parts_markup_percent": global_markup_percent(settings_row),
        }
        sellers_data.append(seller_dict)
    return sellers_data


@router.get("/public/sellers")
def get_public_sellers(
    db: Session = Depends(get_db)
):
    """Public endpoint to get all sellers with their organization information"""
    sellers = db.query(User).filter(User.is_seller == True).all()
    # Convert to dict format with organization names
    sellers_data = []
    for seller in sellers:
        seller_dict = {
            "id": seller.id,
            "last_name": seller.last_name,
            "first_name": seller.first_name,
            "patronymic": seller.patronymic,
            "email": seller.email,
            "phone": seller.phone,
            "organization_name": seller.organization.name if seller.organization else None,
            "organization_id": seller.organization_id,
            "logo_organization": seller.organization.logo_organization if seller.organization else None
        }
        sellers_data.append(seller_dict)
    return sellers_data


class SellerDashboardStats(BaseModel):
    seller_id: str
    seller_name: str
    organization_name: Optional[str]
    activeOrders: int
    totalProducts: int
    totalWarehouseValue: float
    totalWarehouseQuantity: int
    totalSales: float
    newOrders: int
    pendingOrders: int
    completedOrders: int
    warehouseSalesCount: int


@router.get("/sellers/{seller_id}/dashboard", response_model=SellerDashboardStats)
def get_seller_dashboard_stats(
    seller_id: str,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db)
):
    """Get dashboard statistics for a specific seller (admin only)"""
    seller = db.query(User).filter(User.id == seller_id, User.is_seller == True).first()
    if not seller:
        raise HTTPException(status_code=404, detail="Продавец не найден")
    
    # Get seller's organization
    organization_id = seller.organization_id
    
    # Orders disabled: order tables/models removed.
    active_orders = []
    new_orders = []
    pending_orders = []
    completed_orders = []
    
    # Get products for this organization
    products = db.query(Product).filter(Product.organization_id == organization_id).all()
    total_products = len(products)
    total_warehouse_value = sum((p.price or 0) * (p.quantity or 0) for p in products)
    total_warehouse_quantity = sum(p.quantity or 0 for p in products)
    
    warehouse_sales = list_warehouse_sales(db, organization_id)
    warehouse_sales_count, total_sales = warehouse_sales_totals(warehouse_sales)
    
    seller_name = f"{seller.last_name} {seller.first_name}".strip()
    if seller.patronymic:
        seller_name += f" {seller.patronymic}"
    
    return SellerDashboardStats(
        seller_id=str(seller.id),
        seller_name=seller_name,
        organization_name=seller.organization.name if seller.organization else None,
        activeOrders=len(active_orders),
        totalProducts=total_products,
        totalWarehouseValue=total_warehouse_value,
        totalWarehouseQuantity=total_warehouse_quantity,
        totalSales=total_sales,
        newOrders=len(new_orders),
        pendingOrders=len(pending_orders),
        completedOrders=len(completed_orders),
        warehouseSalesCount=warehouse_sales_count
    )


def generate_random_password(length=10):
    """Generate a random password with letters and digits"""
    alphabet = string.ascii_letters + string.digits
    return ''.join(secrets.choice(alphabet) for _ in range(length))


@router.post("/pending-sellers/{seller_id}/approve")
def approve_pending_seller(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db)
):
    # Find pending seller
    pending_seller = db.query(PendingSeller).filter(PendingSeller.id == seller_id).first()
    if not pending_seller:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    
    try:
        wants_seller, wants_autoservice = _pending_seller_wants(pending_seller)

        # Generate random password
        password = generate_random_password(10)
        hashed_password = get_password_hash(password)

        # Create organization
        org_id = random_id(10)
        organization = Organization(
            id=org_id,
            name=pending_seller.name_organization,
            address=pending_seller.address_organization,
            description=pending_seller.description_organization,
            is_seller_business=wants_seller,
            is_autoservice=wants_autoservice,
        )
        db.add(organization)
        db.flush()

        if wants_autoservice:
            _ensure_autoservice_settings(db, organization)

        # Create user
        user = User(
            last_name=pending_seller.last_name,
            first_name=pending_seller.first_name,
            patronymic=pending_seller.patronymic,
            email=pending_seller.email,
            phone=pending_seller.phone,
            is_seller=wants_seller,
            is_director=True,
            organization_id=org_id,
            hashed_password=hashed_password
        )
        assign_public_code(user, db)
        db.add(user)
        
        # Remove from pending sellers
        db.delete(pending_seller)
        db.commit()
        db.refresh(user)

        from app.services.organization_chat_service import on_user_joined_organization
        on_user_joined_organization(db, user)
        db.commit()
        
        # Log event
        log_event(
            db,
            event_type="seller_approved",
            user_id=user.id,
            email=user.email,
            details={
                "approved_by": current_user.email,
                "organization_name": organization.name,
                "wants_seller": wants_seller,
                "wants_autoservice": wants_autoservice,
            }
        )
        
        # Send welcome email to seller with credentials
        try:
            from app.utils.email import send_welcome_email
            send_welcome_email(
                email=user.email,
                full_name=f"{pending_seller.first_name} {pending_seller.last_name}".strip(),
                login=user.email,
                password=password,  # Send the auto-generated password
                organization_name=pending_seller.name_organization
            )
        except Exception as email_error:
            # Log email error but don't fail the approval
            print(f"Failed to send welcome email to {user.email}: {email_error}")
        
        return {
            "msg": "Продавец одобрен и уведомлен по email",
            "user_id": user.id,
            "email": user.email
        }
        
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail="Ошибка при одобрении заявки")


class RejectSellerRequest(BaseModel):
    reason: Optional[str] = None

@router.post("/pending-sellers/{seller_id}/reject")
def reject_pending_seller(
    seller_id: int,
    request: RejectSellerRequest,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db)
):
    # Find pending seller
    pending_seller = db.query(PendingSeller).filter(PendingSeller.id == seller_id).first()
    if not pending_seller:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    
    try:
        # Send rejection email to seller
        rejection_reason = request.reason or "Причина не указана"
        email_subject = "Ваша заявка на регистрацию продавца отклонена"
        email_body = f"""
Здравствуйте, {pending_seller.first_name}!

К сожалению, ваша заявка на регистрацию продавца была отклонена.

Причина отказа:
{rejection_reason}

Если у вас возникли вопросы, вы можете связаться с нашей службой поддержки.

С уважением,
Команда AutoParts
"""
        
        try:
            send_verification_email(pending_seller.email, "", subject=email_subject, body=email_body)
        except Exception as email_error:
            # Log email error but don't fail the rejection
            print(f"Failed to send rejection email to {pending_seller.email}: {email_error}")
        
        # Log event
        log_event(
            db,
            event_type="seller_rejected",
            email=pending_seller.email,
            details={
                "rejected_by": current_user.email,
                "reason": rejection_reason
            }
        )
        
        # Remove from pending sellers
        db.delete(pending_seller)
        db.commit()
        
        return {"msg": "Заявка отклонена и уведомление отправлено"}
        
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail="Ошибка при отклонении заявки")


def _application_requested_flags(row: AutoserviceTariffApplication) -> tuple[bool, bool]:
    """Resolve requested directions; legacy rows default to autoservice only."""
    requested_seller = getattr(row, "requested_seller", None)
    requested_autoservice = getattr(row, "requested_autoservice", None)
    if requested_seller is None and requested_autoservice is None:
        return False, True
    return bool(requested_seller), bool(requested_autoservice)


def _serialize_autoservice_application(db: Session, row: AutoserviceTariffApplication) -> dict:
    org = db.query(Organization).filter(Organization.id == row.organization_id).first()
    applicant = db.query(User).filter(User.id == row.applicant_user_id).first()
    requested_seller, requested_autoservice = _application_requested_flags(row)
    applicant_name = None
    if applicant:
        parts = [applicant.last_name or "", applicant.first_name or "", applicant.patronymic or ""]
        applicant_name = " ".join(p for p in parts if p).strip() or applicant.email
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "organization_name": org.name if org else None,
        "applicant_user_id": row.applicant_user_id,
        "applicant_name": applicant_name,
        "contact_name": row.contact_name,
        "contact_phone": row.contact_phone,
        "message": row.message,
        "status": row.status,
        "rejection_reason": row.rejection_reason,
        "reviewed_at": row.reviewed_at,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
        "organization_is_autoservice": (
            bool(getattr(org, "is_autoservice", False)) and not bool(getattr(org, "autoservice_paused", False))
        ) if org else False,
        "organization_is_seller_business": bool(getattr(org, "is_seller_business", False)) if org else False,
        "requested_seller": requested_seller,
        "requested_autoservice": requested_autoservice,
    }


def _ensure_autoservice_settings(db: Session, org: Organization) -> None:
    existing = (
        db.query(AutoserviceSettings)
        .filter(AutoserviceSettings.organization_id == org.id)
        .first()
    )
    if existing:
        return
    db.add(
        AutoserviceSettings(
            organization_id=org.id,
            public_name=org.name,
            public_description=org.description,
        )
    )


@router.get("/autoservice-applications")
def list_autoservice_applications(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(AutoserviceTariffApplication)
        .order_by(AutoserviceTariffApplication.created_at.desc())
        .all()
    )
    return [_serialize_autoservice_application(db, row) for row in rows]


@router.get("/autoservice-organizations")
def list_autoservice_organizations(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    orgs = (
        db.query(Organization)
        .filter(Organization.is_autoservice.is_(True))
        .order_by(Organization.name)
        .all()
    )
    result = []
    for org in orgs:
        app = (
            db.query(AutoserviceTariffApplication)
            .filter(
                AutoserviceTariffApplication.organization_id == org.id,
                AutoserviceTariffApplication.status == "approved",
            )
            .order_by(AutoserviceTariffApplication.reviewed_at.desc())
            .first()
        )
        result.append(
            {
                "organization_id": org.id,
                "organization_name": org.name,
                "organization_phone": org.phone,
                "application_id": app.id if app else None,
                "approved_at": app.reviewed_at if app else None,
                "is_paused": bool(getattr(org, "autoservice_paused", False)),
                "is_active": not bool(getattr(org, "autoservice_paused", False)),
            }
        )
    return result


@router.post("/autoservice-applications/{application_id}/approve")
def approve_autoservice_application(
    application_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    row = (
        db.query(AutoserviceTariffApplication)
        .filter(AutoserviceTariffApplication.id == application_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    org = db.query(Organization).filter(Organization.id == row.organization_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Организация не найдена")

    requested_seller, requested_autoservice = _application_requested_flags(row)

    now = datetime.now(timezone.utc)
    row.status = "approved"
    row.reviewed_by_user_id = current_user.id
    row.reviewed_at = now
    row.rejection_reason = None
    if requested_autoservice:
        org.is_autoservice = True
        org.autoservice_paused = False
        _ensure_autoservice_settings(db, org)
    if requested_seller:
        org.is_seller_business = True
        (
            db.query(User)
            .filter(
                User.organization_id == org.id,
                User.is_director.is_(True),
                User.is_seller.is_(False),
            )
            .update({"is_seller": True}, synchronize_session=False)
        )
    db.commit()
    db.refresh(row)
    notify_tariff_application_reviewed(db, application=row, org=org, approved=True)
    log_audit(
        db,
        event_type="autoservice_application_approved",
        category="settings",
        summary=f"Автосервис подключён: {org.name}",
        user=current_user,
        organization_id=org.id,
        details={
            "application_id": row.id,
            "organization_id": org.id,
            "requested_seller": requested_seller,
            "requested_autoservice": requested_autoservice,
        },
        entity_type="autoservice_tariff_application",
        entity_id=str(row.id),
    )
    return _serialize_autoservice_application(db, row)


@router.post("/autoservice-applications/{application_id}/reject")
def reject_autoservice_application(
    application_id: int,
    request: RejectSellerRequest,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    row = (
        db.query(AutoserviceTariffApplication)
        .filter(AutoserviceTariffApplication.id == application_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Заявка не найдена")

    now = datetime.now(timezone.utc)
    row.status = "rejected"
    row.reviewed_by_user_id = current_user.id
    row.reviewed_at = now
    row.rejection_reason = request.reason or "Причина не указана"
    db.commit()
    db.refresh(row)
    notify_tariff_application_reviewed(db, application=row, org=None, approved=False)
    log_audit(
        db,
        event_type="autoservice_application_rejected",
        category="settings",
        summary=f"Заявка на автосервис отклонена: {row.organization_id}",
        user=current_user,
        organization_id=row.organization_id,
        details={"application_id": row.id, "reason": row.rejection_reason},
        entity_type="autoservice_tariff_application",
        entity_id=str(row.id),
    )
    return _serialize_autoservice_application(db, row)


@router.post("/autoservice-organizations/{org_id}/disable")
def disable_autoservice_organization(
    org_id: str,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Организация не найдена")
    org.is_autoservice = False
    org.autoservice_paused = False
    db.commit()
    log_audit(
        db,
        event_type="autoservice_organization_disabled",
        category="settings",
        summary=f"Автосервис отключён: {org.name}",
        user=current_user,
        organization_id=org.id,
        details={"organization_id": org.id},
        entity_type="organization",
        entity_id=org.id,
    )
    return {"ok": True, "organization_id": org.id, "is_autoservice": False}


@router.post("/autoservice-organizations/{org_id}/pause")
def pause_autoservice_organization(
    org_id: str,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Организация не найдена")
    org.autoservice_paused = True
    db.commit()
    log_audit(
        db,
        event_type="autoservice_organization_paused",
        category="settings",
        summary=f"Автосервис приостановлен: {org.name}",
        user=current_user,
        organization_id=org.id,
        details={"organization_id": org.id},
        entity_type="organization",
        entity_id=org.id,
    )
    return {"ok": True, "organization_id": org.id, "is_paused": True}


@router.post("/autoservice-organizations/{org_id}/resume")
def resume_autoservice_organization(
    org_id: str,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Организация не найдена")
    org.autoservice_paused = False
    org.is_autoservice = True
    db.commit()
    log_audit(
        db,
        event_type="autoservice_organization_resumed",
        category="settings",
        summary=f"Автосервис возобновлён: {org.name}",
        user=current_user,
        organization_id=org.id,
        details={"organization_id": org.id},
        entity_type="organization",
        entity_id=org.id,
    )
    return {"ok": True, "organization_id": org.id, "is_paused": False}


class SellerMarkupPatch(BaseModel):
    new_parts_markup_percent: float = Field(..., ge=0, le=500)


class SellerWorkspaceResponse(BaseModel):
    seller_id: int
    seller_name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    is_director: bool = False
    is_employee: bool = False
    organization_id: Optional[str] = None
    organization_name: Optional[str] = None
    organization_address: Optional[str] = None
    organization_phone: Optional[str] = None
    organization_description: Optional[str] = None
    global_new_parts_markup_percent: float
    new_parts_markup_percent: float
    new_parts_markup_manual: bool
    stats: SellerDashboardStats
    employees_count: int = 0
    clients_count: int = 0
    vehicles_count: int = 0
    storage_locations_count: int = 0


@router.get("/sellers/{seller_id}", response_model=SellerWorkspaceResponse)
def get_seller_workspace(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    seller, org = get_seller_organization(db, seller_id)
    settings_row = get_or_create_site_settings(db)
    stats = get_seller_dashboard_stats(seller_id, current_user, db)

    seller_name = f"{seller.last_name} {seller.first_name}".strip()
    if seller.patronymic:
        seller_name += f" {seller.patronymic}"

    employees_count = db.query(User).filter(
        User.organization_id == org.id,
        User.is_employee.is_(True),
    ).count()
    clients_count = db.query(ClientModel).filter(ClientModel.organization_id == org.id).count()
    vehicles_count = db.query(VehicleModel).filter(VehicleModel.organization_id == org.id).count()
    storage_locations_count = db.query(StorageLocationModel).filter(
        StorageLocationModel.organization_id == org.id
    ).count()

    return SellerWorkspaceResponse(
        seller_id=seller.id,
        seller_name=seller_name,
        email=seller.email,
        phone=seller.phone,
        is_director=bool(seller.is_director),
        is_employee=bool(seller.is_employee),
        organization_id=org.id,
        organization_name=org.name,
        organization_address=org.address,
        organization_phone=org.phone,
        organization_description=org.description,
        global_new_parts_markup_percent=global_markup_percent(settings_row),
        new_parts_markup_percent=effective_markup_percent(org, settings_row),
        new_parts_markup_manual=bool(getattr(org, "new_parts_markup_manual", False)),
        stats=stats,
        employees_count=employees_count,
        clients_count=clients_count,
        vehicles_count=vehicles_count,
        storage_locations_count=storage_locations_count,
    )


@router.patch("/sellers/{seller_id}/markup")
def patch_seller_markup(
    seller_id: int,
    payload: SellerMarkupPatch,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    _seller, org = get_seller_organization(db, seller_id)
    org.new_parts_markup_percent = float(payload.new_parts_markup_percent)
    org.new_parts_markup_manual = True
    db.commit()
    db.refresh(org)
    settings_row = get_or_create_site_settings(db)
    return {
        "organization_id": org.id,
        "new_parts_markup_percent": effective_markup_percent(org, settings_row),
        "new_parts_markup_manual": True,
        "global_new_parts_markup_percent": global_markup_percent(settings_row),
    }


@router.post("/sellers/{seller_id}/markup/reset")
def reset_seller_markup(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    _seller, org = get_seller_organization(db, seller_id)
    settings_row = get_or_create_site_settings(db)
    global_value = global_markup_percent(settings_row)
    org.new_parts_markup_percent = global_value
    org.new_parts_markup_manual = False
    db.commit()
    db.refresh(org)
    return {
        "organization_id": org.id,
        "new_parts_markup_percent": global_value,
        "new_parts_markup_manual": False,
        "global_new_parts_markup_percent": global_value,
    }


def _org_id_from_seller(db: Session, seller_id: int) -> str:
    _seller, org = get_seller_organization(db, seller_id)
    return org.id


def _seller_product_query_options():
    from app.models.product import Product as ProductModel

    return (
        selectinload(ProductModel.photos),
        selectinload(ProductModel.videos),
        selectinload(ProductModel.compatible_vehicles).options(
            selectinload(VehicleModel.vin_row),
            selectinload(VehicleModel.mileage_row),
        ),
        selectinload(ProductModel.storage_location),
        selectinload(ProductModel.organization),
        selectinload(ProductModel.avito_listing_links),
        selectinload(ProductModel.drom_listing_links),
    )


def _apply_product_flags(product) -> None:
    if product is None:
        return
    product.is_on_avito = len(product.avito_listing_links or []) > 0
    product.is_on_drom = len(product.drom_listing_links or []) > 0


@router.get("/sellers/{seller_id}/products")
def get_seller_products(
    seller_id: int,
    storage_location_id: Optional[int] = None,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    from app.models.product import Product as ProductModel

    org_id = _org_id_from_seller(db, seller_id)
    query = (
        db.query(ProductModel)
        .options(*_seller_product_query_options())
        .filter(ProductModel.organization_id == org_id)
    )
    if storage_location_id is not None:
        query = query.filter(ProductModel.storage_location_id == storage_location_id)
    products = query.all()
    for product in products:
        _apply_product_flags(product)
    return products


@router.get("/sellers/{seller_id}/products/{product_id}")
def get_seller_product(
    seller_id: int,
    product_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    from app.models.product import Product as ProductModel

    org_id = _org_id_from_seller(db, seller_id)
    product = (
        db.query(ProductModel)
        .options(*_seller_product_query_options())
        .filter(
            ProductModel.id == product_id,
            ProductModel.organization_id == org_id,
        )
        .first()
    )
    if not product:
        raise HTTPException(status_code=404, detail="Запчасть не найдена")
    _apply_product_flags(product)
    return product


@router.get("/sellers/{seller_id}/clients", response_model=List[ClientListItemResponse])
def get_seller_clients(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    """Buyers with orders for the seller's organization."""
    _, org = get_seller_organization(db, seller_id)
    return list_buyers_for_organization(db, org.id, org.name)


@router.get("/sellers/{seller_id}/clients/buyer-orders", response_model=ClientBuyerOrdersResponse)
def get_seller_client_buyer_orders(
    seller_id: int,
    client_id: Optional[int] = Query(None),
    email: Optional[str] = Query(None),
    phone: Optional[str] = Query(None),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    """Orders of a buyer for the seller's organization."""
    _, org = get_seller_organization(db, seller_id)
    return get_buyer_orders_for_organization(
        db,
        org.id,
        client_id=client_id,
        email=email,
        phone=phone,
    )


@router.get("/sellers/{seller_id}/vehicles")
def get_seller_vehicles(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_id = _org_id_from_seller(db, seller_id)
    return (
        db.query(VehicleModel)
        .options(
            selectinload(VehicleModel.vin_row),
            selectinload(VehicleModel.mileage_row),
            selectinload(VehicleModel.photos),
        )
        .filter(VehicleModel.organization_id == org_id)
        .all()
    )


@router.get("/sellers/{seller_id}/storage-locations")
def get_seller_storage_locations(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_id = _org_id_from_seller(db, seller_id)
    return db.query(StorageLocationModel).filter(StorageLocationModel.organization_id == org_id).all()


@router.get("/sellers/{seller_id}/stock-ins")
def get_seller_stock_ins(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    from app.models.stock_in import StockIn as StockInModel

    org_id = _org_id_from_seller(db, seller_id)
    rows = (
        db.query(StockInModel)
        .options(
            joinedload(StockInModel.product).options(*_seller_product_query_options()),
            joinedload(StockInModel.storage_location),
            joinedload(StockInModel.creator),
        )
        .filter(StockInModel.organization_id == org_id)
        .all()
    )
    for row in rows:
        _apply_product_flags(row.product)
    return rows


@router.get("/sellers/{seller_id}/stock-outs")
def get_seller_stock_outs(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_id = _org_id_from_seller(db, seller_id)
    rows = (
        db.query(StockOut)
        .options(
            joinedload(StockOut.product).options(*_seller_product_query_options()),
            joinedload(StockOut.storage_location),
            joinedload(StockOut.user),
        )
        .filter(StockOut.organization_id == org_id)
        .all()
    )
    for row in rows:
        _apply_product_flags(row.product)
    return rows


@router.get("/sellers/{seller_id}/warehouse-sales")
def get_seller_warehouse_sales(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_id = _org_id_from_seller(db, seller_id)
    rows = list_warehouse_sales(db, org_id)
    for row in rows:
        _apply_product_flags(row.product)
    return rows


@router.get("/sellers/{seller_id}/employees")
def get_seller_employees(
    seller_id: int,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    org_id = _org_id_from_seller(db, seller_id)
    return db.query(User).filter(User.organization_id == org_id).all()


@router.get("/seo/sitemaps")
def list_site_sitemaps(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    integration = get_or_create_yandex_integration(db)
    site_origin = integration.host_url or "https://svoygarage.ru"
    items = get_site_sitemap_files(db, preferred_host_url=integration.host_url)
    return {
        "site_origin": site_origin.rstrip("/"),
        "items": items,
        "total_pages": summarize_site_page_counts(items),
        "products_cache": get_products_sitemap_cache_meta(db),
        "new_parts_cache": get_new_parts_sitemap_cache_meta(db),
    }


@router.post("/seo/sitemaps/rebuild")
def rebuild_sitemaps(
    scope: str = Query(
        "new_parts",
        description="new_parts — только Rossko (/autoparts/new); products — каталог; all — оба",
    ),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    normalized_scope = (scope or "new_parts").strip().lower()
    if normalized_scope not in {"new_parts", "products", "all"}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="scope must be one of: new_parts, products, all",
        )

    integration = get_or_create_yandex_integration(db)
    host = integration.host_url
    result: dict[str, object] = {"ok": True, "scope": normalized_scope}

    if normalized_scope in {"products", "all"}:
        products_snapshot = rebuild_products_sitemap_cache(db, preferred_host_url=host)
        result["products"] = {
            "url_count": products_snapshot.url_count,
            "generated_at": products_snapshot.generated_at.isoformat(),
        }

    if normalized_scope in {"new_parts", "all"}:
        new_parts_snapshot = rebuild_new_parts_sitemap_cache(db, preferred_host_url=host)
        result["new_parts"] = {
            "url_count": new_parts_snapshot.url_count,
            "generated_at": new_parts_snapshot.generated_at.isoformat(),
        }

    return result


@router.get("/seo/quota-status")
def get_seo_quota_status(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_quota_service import get_quota_status

    return get_quota_status(db)


@router.post("/seo/seed-queue/populate")
def populate_seo_seed_queue(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_rossko_seed_service import populate_seed_queue_from_catalog

    return populate_seed_queue_from_catalog(db, loop_tecdoc_harvest=True)


@router.post("/seo/seed-queue/precheck")
async def precheck_seo_seed_queue(
    limit: int = Query(
        50,
        ge=1,
        le=200,
        description="Максимум проверок за один HTTP-запрос (полный дневной лимит — у планировщика)",
    ),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_rossko_seed_service import run_seed_precheck_batch

    return await run_seed_precheck_batch(db, max_checks=limit)


@router.get("/seo/seed-queue")
def get_seo_seed_queue_overview(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_rossko_seed_service import get_seed_queue_overview

    return get_seed_queue_overview(db)


@router.get("/seo/seed-queue/items")
def list_seo_seed_queue_items(
    source: str = Query(..., min_length=1, max_length=32),
    status: str | None = Query(
        None,
        description="Фильтр: pending, ready, not_found, created",
    ),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_rossko_seed_service import SEED_QUEUE_STATUSES, list_seed_queue_items

    if status and status not in SEED_QUEUE_STATUSES:
        raise HTTPException(status_code=400, detail=f"status must be one of: {', '.join(SEED_QUEUE_STATUSES)}")
    return list_seed_queue_items(db, source=source, status=status, page=page, page_size=page_size)


@router.get("/seo/new-parts/stats")
def get_new_parts_seo_stats(
    days: int = Query(14, ge=1, le=90),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.new_parts_seo_sync_service import get_new_parts_seo_dashboard_stats

    integration = get_or_create_yandex_integration(db)
    stats = get_new_parts_seo_dashboard_stats(db, days=days)
    new_parts_cache = get_new_parts_sitemap_cache_meta(db)
    stats["sitemap"] = {
        "url_count": int(new_parts_cache.get("url_count") or 0),
        "generated_at": new_parts_cache.get("generated_at"),
        "is_stale": bool(new_parts_cache.get("is_stale")),
    }
    stats["site_origin"] = (integration.host_url or "https://svoygarage.ru").rstrip("/")
    return stats


class SeoNewPartsSyncSettingsUpdate(BaseModel):
    daily_limit: Optional[int] = Field(None, ge=1, le=100000)
    batch_interval_minutes: Optional[int] = Field(None, ge=1, le=1440)
    batch_size: Optional[int] = Field(None, ge=0, le=5000)
    rossko_delay_sec: Optional[float] = Field(None, ge=0, le=60)
    seed_precheck_daily: Optional[int] = Field(None, ge=0, le=100000)
    seed_precheck_interval_minutes: Optional[int] = Field(None, ge=1, le=1440)


def _apply_seo_settings_and_reschedule(db: Session, payload: dict, *, user_id: int | None) -> dict:
    from app.services.seo_sync_settings_service import (
        resolve_effective_seo_sync_settings,
        update_seo_sync_settings,
    )
    from app.utils.apscheduler_runtime import reschedule_seo_jobs

    result = update_seo_sync_settings(db, payload, user_id=user_id)
    eff = resolve_effective_seo_sync_settings(db)
    result["reschedule"] = reschedule_seo_jobs(
        batch_interval_minutes=eff.batch_interval_minutes,
        precheck_interval_minutes=eff.seed_precheck_interval_minutes,
    )
    return result


@router.get("/seo/new-parts/settings")
def get_new_parts_seo_settings(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_sync_settings_service import get_seo_sync_settings_payload

    return get_seo_sync_settings_payload(db)


@router.patch("/seo/new-parts/settings")
def patch_new_parts_seo_settings(
    payload: SeoNewPartsSyncSettingsUpdate,
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    from app.services.seo_sync_settings_service import validate_seo_sync_settings_payload

    raw = payload.model_dump(exclude_unset=True)
    if not raw:
        raise HTTPException(status_code=400, detail="Нет полей для обновления")
    try:
        cleaned = validate_seo_sync_settings_payload(raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _apply_seo_settings_and_reschedule(db, cleaned, user_id=current_user.id)


@router.post("/seo/new-parts/settings/reset")
def reset_new_parts_seo_settings(
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    from app.services.seo_sync_settings_service import (
        reset_seo_sync_settings,
        resolve_effective_seo_sync_settings,
    )
    from app.utils.apscheduler_runtime import reschedule_seo_jobs

    result = reset_seo_sync_settings(db, user_id=current_user.id)
    eff = resolve_effective_seo_sync_settings(db)
    result["reschedule"] = reschedule_seo_jobs(
        batch_interval_minutes=eff.batch_interval_minutes,
        precheck_interval_minutes=eff.seed_precheck_interval_minutes,
    )
    return result


@router.post("/seo/new-parts/sync-from-products")
async def sync_new_parts_seo_from_products_endpoint(
    limit: int | None = Query(
        None,
        ge=1,
        le=1000,
        description="Максимум новых SEO-карточек за сутки (по умолчанию из настроек)",
    ),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    from dataclasses import asdict

    from app.services.new_parts_seo_sync_service import (
        append_created_cards_to_new_parts_sitemap,
        sync_new_parts_seo_from_products,
    )
    from app.services.seo_sync_settings_service import resolve_effective_seo_sync_settings
    from app.services.sitemap_service import get_new_parts_sitemap_cache_meta

    integration = get_or_create_yandex_integration(db)
    host = integration.host_url
    effective_limit = (
        limit if limit is not None else resolve_effective_seo_sync_settings(db).daily_limit
    )
    sync_stats = await sync_new_parts_seo_from_products(
        db,
        daily_limit=effective_limit,
    )
    append_created_cards_to_new_parts_sitemap(
        db,
        sync_stats.created_card_ids,
        preferred_host_url=host,
    )
    new_parts_cache = get_new_parts_sitemap_cache_meta(db)
    return {
        "ok": True,
        "sync": asdict(sync_stats),
        "new_parts": {
            "url_count": int(new_parts_cache.get("url_count") or 0),
            "generated_at": new_parts_cache.get("generated_at"),
        },
    }


@router.post("/seo/new-parts/refresh")
async def refresh_new_parts_seo_cards_endpoint(
    batch_size: int | None = Query(None, ge=1, le=500),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    from dataclasses import asdict

    from app.services.new_parts_seo_refresh_service import refresh_new_parts_seo_cards

    del current_user
    refresh_stats = await refresh_new_parts_seo_cards(
        db,
        batch_size=batch_size,
    )
    return {"ok": True, "refresh": asdict(refresh_stats)}


@router.get("/seo/product-card-urls")
def download_product_card_urls(
    limit: int = Query(None, ge=1, le=500),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    integration = get_or_create_yandex_integration(db)
    effective_limit = limit if limit is not None else DEFAULT_PRODUCT_URLS_LIMIT
    content, items, export_date = generate_latest_product_urls_download(
        db,
        limit=effective_limit,
        preferred_host_url=integration.host_url,
    )
    if not items:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Нет рабочих карточек б/у в таблице products для формирования списка URL",
        )

    total_count = len(items)
    filename = f"seo-product-urls-{export_date.isoformat()}-{total_count}.txt"
    return Response(
        content=content,
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/seo/popular-queries-export")
def download_popular_seo_queries(
    limit: int = Query(200, ge=1, le=1000),
    days: int = Query(30, ge=1, le=90),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_query_export import build_seo_queries_export

    content, total_count, export_date = build_seo_queries_export(
        db,
        limit=limit,
        days=days,
    )
    if total_count == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Нет данных для формирования списка SEO-запросов",
        )

    filename = f"seo-queries-{export_date.isoformat()}-{total_count}.txt"
    return Response(
        content=content.encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/seo/kpi/dashboard")
def get_seo_kpi_dashboard(
    days: int = Query(14, ge=1, le=90),
    current_user: User = Depends(get_current_admin_user),
    db: Session = Depends(get_db),
):
    del current_user
    from app.services.seo_kpi_service import build_seo_kpi_dashboard

    return build_seo_kpi_dashboard(db, days=days)