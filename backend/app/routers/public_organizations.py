import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.organization import Organization as OrganizationModel
from app.models.product import Product as ProductModel
from app.models.storage_location import StorageLocation as StorageLocationModel
from app.schemas.public_organization import (
    PublicOrganizationCatalogSummary,
    PublicOrganizationDetail,
    PublicOrganizationListItem,
    PublicOrganizationBrandSummary,
    PublicOrganizationTrustStats,
)
from app.services.organization_trust_service import get_organization_trust_stats
from app.utils.slug_utils import slugify_brand

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Public organizations"])


def _public_org_filter(query):
    """Только организации с заполненным названием — для публичного каталога."""
    return query.filter(
        OrganizationModel.name.isnot(None),
        func.length(func.trim(OrganizationModel.name)) > 0,
    )


def _catalog_product_filter(query):
    return query.filter(func.coalesce(ProductModel.quantity, 0) > 0)


def _build_public_org(
    org: OrganizationModel,
    *,
    has_catalog_items: bool = False,
) -> PublicOrganizationListItem:
    return PublicOrganizationListItem(
        id=org.id,
        name=(org.name or "").strip(),
        address=(org.address or "").strip() or None,
        phone=org.phone,
        logo_organization=org.logo_organization,
        description=(org.description or "").strip() or None,
        has_catalog_items=has_catalog_items,
    )


def _city_from_address(address: str | None) -> str | None:
    parts = [part.strip() for part in (address or "").split(",")]
    return parts[0] if parts and parts[0] else None


def _catalog_flags_by_org(db: Session, org_ids: list[str]) -> dict[str, bool]:
    if not org_ids:
        return {}
    rows = (
        db.query(ProductModel.organization_id)
        .filter(
            ProductModel.organization_id.in_(org_ids),
            func.coalesce(ProductModel.quantity, 0) > 0,
        )
        .distinct()
        .all()
    )
    return {str(row[0]): True for row in rows if row[0]}


def _org_types_by_id(db: Session, org_ids: list[str]) -> dict[str, list[str]]:
    if not org_ids:
        return {}
    rows = (
        db.query(OrganizationModel.id, OrganizationModel.is_autoservice, OrganizationModel.is_seller_business)
        .filter(OrganizationModel.id.in_(org_ids))
        .all()
    )
    result: dict[str, list[str]] = {}
    for org_id, is_autoservice, is_seller_business in rows:
        types = []
        if is_autoservice:
            types.append("autoservice")
        if is_seller_business:
            types.append("seller")
        result[str(org_id)] = types
    return result


def _coords_by_org(db: Session, org_ids: list[str]) -> dict[str, tuple[float, float]]:
    if not org_ids:
        return {}
    rows = (
        db.query(StorageLocationModel.organization_id, StorageLocationModel.latitude, StorageLocationModel.longitude)
        .filter(
            StorageLocationModel.organization_id.in_(org_ids),
            StorageLocationModel.latitude.isnot(None),
            StorageLocationModel.longitude.isnot(None),
        )
        .order_by(StorageLocationModel.id.asc())
        .all()
    )
    result: dict[str, tuple[float, float]] = {}
    for org_id, lat, lon in rows:
        if org_id and 41 <= lat <= 82 and 19 <= lon <= 180 and str(org_id) not in result:
            result[str(org_id)] = (float(lat), float(lon))
    return result


def _enrich_public_org(org: OrganizationModel, *, has_catalog_items: bool, types: list[str], coords) -> PublicOrganizationListItem:
    item = _build_public_org(org, has_catalog_items=has_catalog_items)
    item.types = types
    item.city = _city_from_address(org.address)
    if coords:
        item.latitude, item.longitude = coords
    return item


@router.get("/public/organizations", response_model=list[PublicOrganizationListItem])
def list_public_organizations(
    kind: str | None = None,
    db: Session = Depends(get_db),
):
    try:
        orgs = (
            _public_org_filter(db.query(OrganizationModel))
            .order_by(OrganizationModel.name.asc(), OrganizationModel.id.asc())
            .all()
        )
        if not orgs:
            return []

        org_ids = [org.id for org in orgs]
        catalog_flags = _catalog_flags_by_org(db, org_ids)
        type_map = _org_types_by_id(db, org_ids)
        coords_map = _coords_by_org(db, org_ids)

        kind_filter = kind if kind in ("seller", "autoservice") else None
        result = []
        for org in orgs:
            types = type_map.get(org.id, [])
            if kind_filter and kind_filter not in types:
                continue
            result.append(
                _enrich_public_org(
                    org,
                    has_catalog_items=catalog_flags.get(org.id, False),
                    types=types,
                    coords=coords_map.get(org.id),
                )
            )
        return result
    except Exception:
        logger.exception("list_public_organizations failed")
        raise HTTPException(status_code=500, detail="Не удалось загрузить список организаций")


@router.get("/public/organizations/{org_id}", response_model=PublicOrganizationDetail)
def get_public_organization(org_id: str, db: Session = Depends(get_db)):
    try:
        org = (
            _public_org_filter(db.query(OrganizationModel))
            .filter(OrganizationModel.id == org_id)
            .first()
        )
        if not org:
            raise HTTPException(status_code=404, detail="Организация не найдена")

        has_items = (
            _catalog_product_filter(
                db.query(ProductModel.id).filter(ProductModel.organization_id == org_id)
            )
            .first()
            is not None
        )

        types = _org_types_by_id(db, [org.id]).get(org.id, [])
        coords = _coords_by_org(db, [org.id]).get(org.id)
        enriched = _enrich_public_org(
            org, has_catalog_items=has_items, types=types, coords=coords
        )
        return PublicOrganizationDetail(**enriched.model_dump())
    except HTTPException:
        raise
    except Exception:
        logger.exception("get_public_organization failed org_id=%s", org_id)
        raise HTTPException(status_code=500, detail="Не удалось загрузить организацию")


@router.get(
    "/public/organizations/{org_id}/catalog-summary",
    response_model=PublicOrganizationCatalogSummary,
)
def get_public_organization_catalog_summary(org_id: str, db: Session = Depends(get_db)):
    try:
        org = (
            _public_org_filter(db.query(OrganizationModel))
            .filter(OrganizationModel.id == org_id)
            .first()
        )
        if not org:
            raise HTTPException(status_code=404, detail="Организация не найдена")

        rows = (
            _catalog_product_filter(
                db.query(ProductModel.brand, func.count(ProductModel.id))
                .filter(ProductModel.organization_id == org_id)
            )
            .group_by(ProductModel.brand)
            .order_by(func.count(ProductModel.id).desc(), ProductModel.brand.asc())
            .limit(20)
            .all()
        )

        total_count = (
            _catalog_product_filter(
                db.query(func.count(ProductModel.id)).filter(ProductModel.organization_id == org_id)
            ).scalar()
            or 0
        )

        brands: list[PublicOrganizationBrandSummary] = []
        for brand_name, count in rows:
            name = (brand_name or "").strip()
            if not name:
                continue
            qty = int(count or 0)
            slug = slugify_brand(name) or name.lower().replace(" ", "-")
            brands.append(PublicOrganizationBrandSummary(name=name, slug=slug, count=qty))

        return PublicOrganizationCatalogSummary(total_count=int(total_count), brands=brands)
    except HTTPException:
        raise
    except Exception:
        logger.exception("get_public_organization_catalog_summary failed org_id=%s", org_id)
        raise HTTPException(status_code=500, detail="Не удалось загрузить каталог организации")


@router.get(
    "/public/organizations/{org_id}/trust-stats",
    response_model=PublicOrganizationTrustStats,
)
def get_public_organization_trust_stats(org_id: str, db: Session = Depends(get_db)):
    try:
        org = (
            _public_org_filter(db.query(OrganizationModel))
            .filter(OrganizationModel.id == org_id)
            .first()
        )
        if not org:
            raise HTTPException(status_code=404, detail="Организация не найдена")

        stats = get_organization_trust_stats(db, org_id)
        if not stats:
            raise HTTPException(status_code=404, detail="Организация не найдена")

        return PublicOrganizationTrustStats(
            organization_id=stats.organization_id,
            completed_sales_count=stats.completed_sales_count,
            catalog_products_count=stats.catalog_products_count,
            avg_response_minutes=stats.avg_response_minutes,
            is_verified_seller=stats.is_verified_seller,
            profile_complete=stats.profile_complete,
            has_moderated_products=stats.has_moderated_products,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("get_public_organization_trust_stats failed org_id=%s", org_id)
        raise HTTPException(status_code=500, detail="Не удалось загрузить данные продавца")
