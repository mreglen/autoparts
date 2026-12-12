from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.auth import get_current_user
from app.db.database import get_db
from app.models.autoservice_client_party import AutoserviceClientParty
from app.models.autoservice_upd_document import AutoserviceUpdDocument
from app.models.repair_order import RepairOrder
from app.models.user import User
from app.schemas.autoservice_upd_document import (
    AutoserviceUpdDocumentCreate,
    AutoserviceUpdDocumentUpdate,
    AutoserviceUpdDocumentView,
)
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_ORDERS,
    AUTOSERVICE_PERMISSION_REPORTS,
    require_any_autoservice_permission,
    require_autoservice_permission,
    user_display_name,
)
from app.utils.print_document_format import buyer_name

router = APIRouter(tags=["Autoservice UPD documents"])


def _upd_query(db: Session):
    return db.query(AutoserviceUpdDocument).options(
        joinedload(AutoserviceUpdDocument.created_by),
    )


def _get_org_upd_or_404(db: Session, org_id: str, upd_id: int) -> AutoserviceUpdDocument:
    row = (
        _upd_query(db)
        .filter(
            AutoserviceUpdDocument.id == upd_id,
            AutoserviceUpdDocument.organization_id == org_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="УПД не найден")
    return row


def _get_org_order_or_404(db: Session, org_id: str, order_id: int) -> RepairOrder:
    row = (
        db.query(RepairOrder)
        .options(joinedload(RepairOrder.client))
        .filter(
            RepairOrder.id == order_id,
            RepairOrder.organization_id == org_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Заказ-наряд не найден")
    return row


def _to_view(row: AutoserviceUpdDocument) -> AutoserviceUpdDocumentView:
    view = AutoserviceUpdDocumentView.model_validate(row)
    view.created_by_name = user_display_name(row.created_by) if row.created_by else None
    return view


def _next_number(db: Session, org_id: str, year: int) -> int:
    current = (
        db.query(func.max(AutoserviceUpdDocument.number))
        .filter(
            AutoserviceUpdDocument.organization_id == org_id,
            AutoserviceUpdDocument.year == year,
        )
        .scalar()
    )
    return int(current or 0) + 1


def _check_number_free(
    db: Session,
    org_id: str,
    year: int,
    number: int,
    *,
    exclude_id: int | None = None,
) -> None:
    query = db.query(AutoserviceUpdDocument.id).filter(
        AutoserviceUpdDocument.organization_id == org_id,
        AutoserviceUpdDocument.year == year,
        AutoserviceUpdDocument.number == number,
    )
    if exclude_id is not None:
        query = query.filter(AutoserviceUpdDocument.id != exclude_id)
    if query.first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"УПД №{number} за {year} год уже существует",
        )


def _order_total(db: Session, order: RepairOrder):
    from app.routers.autoservice_repair_orders import _order_grand_total

    return _order_grand_total(order)


@router.get("/autoservice/upd-documents", response_model=list[AutoserviceUpdDocumentView])
def list_upd_documents(
    year: int | None = Query(None),
    repair_order_id: int | None = Query(None),
    q: str = Query(""),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db, current_user, AUTOSERVICE_PERMISSION_ORDERS, AUTOSERVICE_PERMISSION_REPORTS
    )
    query = _upd_query(db).filter(AutoserviceUpdDocument.organization_id == org_id)
    if year is not None:
        query = query.filter(AutoserviceUpdDocument.year == year)
    if repair_order_id is not None:
        query = query.filter(AutoserviceUpdDocument.repair_order_id == repair_order_id)
    term = (q or "").strip()
    if term:
        like = f"%{term}%"
        digits = "".join(ch for ch in term if ch.isdigit())
        clauses = [
            AutoserviceUpdDocument.order_number.ilike(like),
            AutoserviceUpdDocument.buyer_name.ilike(like),
        ]
        if digits:
            clauses.append(AutoserviceUpdDocument.number == int(digits))
        query = query.filter(or_(*clauses))
    rows = (
        query.order_by(
            AutoserviceUpdDocument.year.desc(),
            AutoserviceUpdDocument.number.desc(),
            AutoserviceUpdDocument.id.desc(),
        )
        .all()
    )
    return [_to_view(row) for row in rows]


@router.get("/autoservice/upd-documents/next-number")
def next_upd_number(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db, current_user, AUTOSERVICE_PERMISSION_ORDERS, AUTOSERVICE_PERMISSION_REPORTS
    )
    year = date.today().year
    return {"year": year, "number": _next_number(db, org_id, year)}


@router.get("/autoservice/upd-documents/{upd_id}", response_model=AutoserviceUpdDocumentView)
def get_upd_document(
    upd_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_any_autoservice_permission(
        db, current_user, AUTOSERVICE_PERMISSION_ORDERS, AUTOSERVICE_PERMISSION_REPORTS
    )
    return _to_view(_get_org_upd_or_404(db, org_id, upd_id))


@router.post(
    "/autoservice/upd-documents",
    response_model=AutoserviceUpdDocumentView,
    status_code=status.HTTP_201_CREATED,
)
def create_upd_document(
    payload: AutoserviceUpdDocumentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    order = _get_org_order_or_404(db, org_id, payload.repair_order_id)
    doc_date = payload.doc_date or date.today()
    year = doc_date.year
    number = payload.number if payload.number is not None else _next_number(db, org_id, year)
    _check_number_free(db, org_id, year, number)

    client = order.client
    party = None
    if payload.buyer_party_id is not None and client is not None:
        party = (
            db.query(AutoserviceClientParty)
            .filter(
                AutoserviceClientParty.id == payload.buyer_party_id,
                AutoserviceClientParty.client_id == client.id,
                AutoserviceClientParty.organization_id == org_id,
            )
            .first()
        )
        if party is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Контрагент клиента не найден",
            )
    buyer_source_name = party.legal_name if party else (client.legal_name if client else None)
    buyer_source_type = party.person_type if party else (client.person_type if client else None)
    buyer_source_inn = party.inn if party else (client.inn if client else None)
    buyer_plain_name = client.name if client else None
    if party is not None and party.person_type == "individual":
        buyer_plain_name = party.legal_name or buyer_plain_name
    row = AutoserviceUpdDocument(
        organization_id=org_id,
        year=year,
        number=number,
        doc_date=doc_date,
        repair_order_id=order.id,
        order_number=order.order_number,
        buyer_name=(
            buyer_name(buyer_source_type, buyer_plain_name, buyer_source_name)[:255]
            if client
            else None
        ),
        buyer_inn=(
            "".join(ch for ch in str(buyer_source_inn or "") if ch.isdigit())[:12] or None
        ),
        buyer_party_id=party.id if party else None,
        total_amount=_order_total(db, order),
        created_by_user_id=current_user.id,
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"УПД №{number} за {year} год уже существует",
        )
    db.refresh(row)
    return _to_view(_get_org_upd_or_404(db, org_id, row.id))


@router.patch("/autoservice/upd-documents/{upd_id}", response_model=AutoserviceUpdDocumentView)
def update_upd_document(
    upd_id: int,
    payload: AutoserviceUpdDocumentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    row = _get_org_upd_or_404(db, org_id, upd_id)
    year = row.year
    if payload.doc_date is not None:
        row.doc_date = payload.doc_date
        year = payload.doc_date.year
    if payload.number is not None:
        row.number = payload.number
    row.year = year
    _check_number_free(db, org_id, year, row.number, exclude_id=row.id)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"УПД №{row.number} за {year} год уже существует",
        )
    db.refresh(row)
    return _to_view(_get_org_upd_or_404(db, org_id, row.id))


@router.delete("/autoservice/upd-documents/{upd_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_upd_document(
    upd_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_ORDERS)
    row = _get_org_upd_or_404(db, org_id, upd_id)
    db.delete(row)
    db.commit()
    return None
