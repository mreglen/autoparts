from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.db.database import get_db
from app.models.autoservice_client import AutoserviceClient
from app.models.autoservice_client_party import AutoserviceClientParty
from app.models.user import User
from app.routers.autoservice_clients import (
    _clients_org_id,
    _digits_or_none,
    _get_org_client_or_404,
    _inn_or_none,
    _text_or_none,
)
from app.schemas.autoservice_client_party import (
    AutoserviceClientPartyCreate,
    AutoserviceClientPartyUpdate,
    AutoserviceClientPartyView,
)
from app.utils.autoservice_access import (
    AUTOSERVICE_PERMISSION_CLIENTS,
    require_autoservice_permission,
)

router = APIRouter(tags=["Autoservice client parties"])


def _get_org_party_or_404(
    db: Session, org_id: str, client_id: int, party_id: int
) -> AutoserviceClientParty:
    row = (
        db.query(AutoserviceClientParty)
        .filter(
            AutoserviceClientParty.id == party_id,
            AutoserviceClientParty.client_id == client_id,
            AutoserviceClientParty.organization_id == org_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Контрагент не найден")
    return row


def _apply_party_fields(row: AutoserviceClientParty, data: dict) -> None:
    if "person_type" in data and data["person_type"]:
        row.person_type = data["person_type"]
    if "legal_name" in data:
        row.legal_name = _text_or_none(data["legal_name"])
    if "address" in data:
        row.address = _text_or_none(data["address"])
    if "inn" in data:
        row.inn = _inn_or_none(data["inn"])
    if "kpp" in data:
        row.kpp = _digits_or_none(data["kpp"], 9)
    if "ogrn" in data:
        row.ogrn = _digits_or_none(data["ogrn"], 15)
    if row.person_type != "legal":
        row.kpp = None
    if row.person_type == "individual":
        row.ogrn = None


def sync_client_requisites_from_parties(db: Session, client: AutoserviceClient) -> None:
    """Основные реквизиты клиента = первая добавленная сторона (для старых печатных форм)."""
    party = (
        db.query(AutoserviceClientParty)
        .filter(AutoserviceClientParty.client_id == client.id)
        .order_by(AutoserviceClientParty.position, AutoserviceClientParty.id)
        .first()
    )
    if party is None:
        client.person_type = "individual"
        client.legal_name = None
        client.kpp = None
        client.ogrn = None
        return
    client.person_type = party.person_type
    client.legal_name = party.legal_name
    client.address = party.address
    client.inn = party.inn
    client.kpp = party.kpp if party.person_type == "legal" else None
    client.ogrn = party.ogrn


@router.get(
    "/autoservice/clients/{client_id}/parties",
    response_model=list[AutoserviceClientPartyView],
)
def list_client_parties(
    client_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = _clients_org_id(db, current_user)
    client = _get_org_client_or_404(db, org_id, client_id)
    return (
        db.query(AutoserviceClientParty)
        .filter(AutoserviceClientParty.client_id == client.id)
        .order_by(AutoserviceClientParty.position, AutoserviceClientParty.id)
        .all()
    )


@router.post(
    "/autoservice/clients/{client_id}/parties",
    response_model=AutoserviceClientPartyView,
    status_code=status.HTTP_201_CREATED,
)
def create_client_party(
    client_id: int,
    payload: AutoserviceClientPartyCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_CLIENTS)
    client = _get_org_client_or_404(db, org_id, client_id)
    max_position = (
        db.query(func.max(AutoserviceClientParty.position))
        .filter(AutoserviceClientParty.client_id == client.id)
        .scalar()
    )
    row = AutoserviceClientParty(
        organization_id=org_id,
        client_id=client.id,
        position=(max_position if max_position is not None else -1) + 1,
    )
    _apply_party_fields(row, payload.model_dump(exclude_unset=True))
    db.add(row)
    db.flush()
    sync_client_requisites_from_parties(db, client)
    db.commit()
    db.refresh(row)
    return row


@router.patch(
    "/autoservice/clients/{client_id}/parties/{party_id}",
    response_model=AutoserviceClientPartyView,
)
def update_client_party(
    client_id: int,
    party_id: int,
    payload: AutoserviceClientPartyUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_CLIENTS)
    client = _get_org_client_or_404(db, org_id, client_id)
    row = _get_org_party_or_404(db, org_id, client_id, party_id)
    _apply_party_fields(row, payload.model_dump(exclude_unset=True))
    sync_client_requisites_from_parties(db, client)
    db.commit()
    db.refresh(row)
    return row


@router.delete(
    "/autoservice/clients/{client_id}/parties/{party_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_client_party(
    client_id: int,
    party_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = require_autoservice_permission(db, current_user, AUTOSERVICE_PERMISSION_CLIENTS)
    client = _get_org_client_or_404(db, org_id, client_id)
    row = _get_org_party_or_404(db, org_id, client_id, party_id)
    db.delete(row)
    db.flush()
    sync_client_requisites_from_parties(db, client)
    db.commit()
    return None
