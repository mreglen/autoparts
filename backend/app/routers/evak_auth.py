"""Авторизация продукта «Эвакуатор» + SSO из кабинета автосервиса."""
import secrets
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.security import get_password_hash, verify_password
from app.db.database import get_db
from app.models.evak import EvakCompany, EvakSsoToken, EvakUser
from app.models.user import User
from app.schemas.evak import (
    EvakLoginRequest,
    EvakLoginResponse,
    EvakSsoExchangeRequest,
    EvakSsoMintResponse,
    EvakUserResponse,
)
from app.utils.evak_auth import create_evak_token, get_evak_user
from app.utils.rate_limit import check_rate_limit, client_ip

router = APIRouter(prefix="/evak/auth", tags=["EvakAuth"])
sso_router = APIRouter(prefix="/evak/sso", tags=["EvakSSO"])

SSO_TOKEN_TTL_SECONDS = 120


def evak_user_response(user: EvakUser) -> EvakUserResponse:
    return EvakUserResponse(
        id=user.id,
        company_id=user.company_id,
        company_name=user.company.name if user.company else None,
        username=user.username,
        first_name=user.first_name,
        last_name=user.last_name,
        phone=user.phone,
        role=user.role,
        is_active=user.is_active,
    )


def build_login_response(user: EvakUser) -> EvakLoginResponse:
    return EvakLoginResponse(access_token=create_evak_token(user), user=evak_user_response(user))


def normalize_username(value: str) -> str:
    return value.strip().lower()


def can_admin_evak(sg_user: User) -> bool:
    return bool(sg_user and (sg_user.is_director or sg_user.is_admin))


def sync_linked_admin_identity(evak_user: EvakUser, sg_user: User, db: Session) -> None:
    email = normalize_username(sg_user.email or "")
    if email and evak_user.username != email:
        conflict = db.query(EvakUser).filter(
            EvakUser.username == email,
            EvakUser.id != evak_user.id,
        ).first()
        if not conflict:
            evak_user.username = email
    evak_user.first_name = sg_user.first_name
    evak_user.last_name = sg_user.last_name
    evak_user.phone = sg_user.phone


def get_or_create_linked_admin(db: Session, sg_user: User, organization_name: Optional[str] = None) -> EvakUser:
    evak_user = db.query(EvakUser).filter(EvakUser.linked_sg_user_id == sg_user.id).first()
    if evak_user:
        sync_linked_admin_identity(evak_user, sg_user, db)
        return evak_user

    email = normalize_username(sg_user.email or "")
    if not email:
        raise HTTPException(status_code=400, detail="У пользователя не указан email")
    conflict = db.query(EvakUser).filter(EvakUser.username == email).first()
    if conflict:
        raise HTTPException(status_code=409, detail="Этот email уже используется как логин в сервисе эвакуатора")

    company_name = organization_name or (sg_user.organization.name if sg_user.organization_id and sg_user.organization else None) or "Моя компания"
    company = EvakCompany(name=company_name.strip())
    db.add(company)
    db.flush()

    evak_user = EvakUser(
        company_id=company.id,
        username=email,
        password_hash=get_password_hash(secrets.token_urlsafe(24)),
        first_name=sg_user.first_name,
        last_name=sg_user.last_name,
        phone=sg_user.phone,
        role="admin",
        linked_sg_user_id=sg_user.id,
        is_active=True,
    )
    db.add(evak_user)
    db.flush()
    return evak_user


def verify_evak_password(db: Session, user: EvakUser, password: str) -> bool:
    if user.role != "admin":
        return verify_password(password, user.password_hash)
    if not user.linked_sg_user_id:
        return False
    sg_user = db.query(User).filter(User.id == user.linked_sg_user_id).first()
    if not sg_user or not can_admin_evak(sg_user) or not sg_user.hashed_password:
        return False
    return verify_password(password, sg_user.hashed_password)


@router.post("/login", response_model=EvakLoginResponse)
def login(payload: EvakLoginRequest, request: Request, db: Session = Depends(get_db)):
    login_hash = payload.username.strip().lower()[:32]
    rl = check_rate_limit(key=f"evak-login:{login_hash}:{client_ip(request)}", max_requests=30, window_seconds=900)
    if not rl.allowed:
        raise HTTPException(status_code=429, detail="Слишком много попыток входа. Подождите немного.")

    username = normalize_username(payload.username)
    sg_user = db.query(User).filter(func.lower(User.email) == username).first() if "@" in username else None
    user = None
    if sg_user and can_admin_evak(sg_user):
        user = db.query(EvakUser).filter(EvakUser.linked_sg_user_id == sg_user.id).first()
    if not user:
        user = db.query(EvakUser).filter(EvakUser.username == username).first()

    if not user and sg_user and can_admin_evak(sg_user) and sg_user.hashed_password and verify_password(payload.password, sg_user.hashed_password):
        user = get_or_create_linked_admin(db, sg_user)
    elif not user or not verify_evak_password(db, user, payload.password):
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")

    if not user.is_active:
        raise HTTPException(status_code=403, detail="Учётная запись отключена")
    if user.role == "admin" and user.linked_sg_user_id:
        linked_sg_user = db.query(User).filter(User.id == user.linked_sg_user_id).first()
        if linked_sg_user:
            sync_linked_admin_identity(user, linked_sg_user, db)
    db.commit()
    db.refresh(user)
    return build_login_response(user)


@router.get("/me", response_model=EvakUserResponse)
def me(user: EvakUser = Depends(get_evak_user)):
    return evak_user_response(user)


# === SSO из кабинета автосервиса ===

@sso_router.post("/mint", response_model=EvakSsoMintResponse)
def sso_mint(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Одноразовый токен для перехода директора автосервиса в админку эвакуатора."""
    if not (user.is_director or user.is_admin):
        raise HTTPException(status_code=403, detail="Переход доступен только директору организации")

    organization_name = user.organization.name if user.organization_id and user.organization else None
    token = secrets.token_urlsafe(32)
    db.add(EvakSsoToken(
        token=token,
        sg_user_id=user.id,
        organization_name=organization_name,
        expires_at=datetime.utcnow() + timedelta(seconds=SSO_TOKEN_TTL_SECONDS),
    ))
    db.commit()
    return EvakSsoMintResponse(token=token, sso_url=f"/эвакуатор/sso?token={token}")


@sso_router.post("/exchange", response_model=EvakLoginResponse)
def sso_exchange(payload: EvakSsoExchangeRequest, db: Session = Depends(get_db)):
    """Обмен одноразового токена: находим или создаём компанию и админа эвакуатора."""
    row = db.query(EvakSsoToken).filter(EvakSsoToken.token == payload.token).first()
    now = datetime.utcnow()
    if not row or row.used_at is not None or row.expires_at < now:
        raise HTTPException(status_code=401, detail="Ссылка устарела или уже использована. Повторите переход из кабинета.")

    sg_user = db.query(User).filter(User.id == row.sg_user_id).first()
    if not sg_user:
        raise HTTPException(status_code=401, detail="Пользователь не найден")

    if not can_admin_evak(sg_user):
        raise HTTPException(status_code=403, detail="Переход доступен только директору организации")
    evak_user = get_or_create_linked_admin(db, sg_user, row.organization_name)
    if not evak_user.is_active:
        raise HTTPException(status_code=403, detail="Учётная запись отключена")

    row.used_at = now
    db.commit()
    db.refresh(evak_user)
    return build_login_response(evak_user)
