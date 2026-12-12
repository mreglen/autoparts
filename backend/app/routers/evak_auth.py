"""Авторизация и регистрация продукта «Эвакуатор» + SSO из кабинета автосервиса."""
import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.security import get_password_hash, verify_password
from app.db.database import get_db
from app.models.evak import EvakCompany, EvakSsoToken, EvakUser
from app.models.user import User
from app.schemas.evak import (
    EvakLoginRequest,
    EvakLoginResponse,
    EvakRegisterCompanyRequest,
    EvakSsoExchangeRequest,
    EvakSsoMintResponse,
    EvakUserResponse,
)
from app.utils.evak_auth import create_evak_token, evak_user_display_name, get_evak_user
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


@router.post("/register-company", response_model=EvakLoginResponse)
def register_company(payload: EvakRegisterCompanyRequest, request: Request, db: Session = Depends(get_db)):
    rl = check_rate_limit(key=f"evak-register:{client_ip(request)}", max_requests=10, window_seconds=3600)
    if not rl.allowed:
        raise HTTPException(status_code=429, detail="Слишком много регистраций. Попробуйте позже.")

    username = payload.username.strip().lower()
    if db.query(EvakUser).filter(EvakUser.username == username).first():
        raise HTTPException(status_code=400, detail="Пользователь с таким логином уже существует")

    company = EvakCompany(name=payload.company_name.strip(), phone=payload.phone)
    db.add(company)
    db.flush()

    user = EvakUser(
        company_id=company.id,
        username=username,
        password_hash=get_password_hash(payload.password),
        first_name=payload.first_name,
        last_name=payload.last_name,
        phone=payload.phone,
        role="admin",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return build_login_response(user)


@router.post("/login", response_model=EvakLoginResponse)
def login(payload: EvakLoginRequest, request: Request, db: Session = Depends(get_db)):
    login_hash = payload.username.strip().lower()[:32]
    rl = check_rate_limit(key=f"evak-login:{login_hash}:{client_ip(request)}", max_requests=30, window_seconds=900)
    if not rl.allowed:
        raise HTTPException(status_code=429, detail="Слишком много попыток входа. Подождите немного.")

    username = payload.username.strip().lower()
    user = db.query(EvakUser).filter(EvakUser.username == username).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Учётная запись отключена")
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

    evak_user = db.query(EvakUser).filter(EvakUser.linked_sg_user_id == sg_user.id).first()
    if not evak_user:
        company = EvakCompany(name=(row.organization_name or "Моя компания").strip())
        db.add(company)
        db.flush()

        base_username = f"sg{sg_user.id}"
        username = base_username
        suffix = 1
        while db.query(EvakUser).filter(EvakUser.username == username).first():
            suffix += 1
            username = f"{base_username}_{suffix}"

        evak_user = EvakUser(
            company_id=company.id,
            username=username,
            # пароль не используется — вход только через SSO, но хэш обязателен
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
    elif not evak_user.is_active:
        raise HTTPException(status_code=403, detail="Учётная запись отключена")

    row.used_at = now
    db.commit()
    db.refresh(evak_user)
    return build_login_response(evak_user)
