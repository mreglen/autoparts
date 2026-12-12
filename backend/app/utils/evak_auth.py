"""Авторизация продукта «Эвакуатор».

Свои пользователи (evak_users) и JWT (kind='evak'); пароль администратора
проверяется через связанный аккаунт основного сайта, без user_sessions.
"""
from datetime import datetime, timedelta
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.database import get_db
from app.models.evak import EvakUser

settings = Settings()

evak_oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/evak/auth/login")

EVAK_TOKEN_EXPIRE_DAYS = 30


def create_evak_token(user: EvakUser) -> str:
    expire = datetime.utcnow() + timedelta(days=EVAK_TOKEN_EXPIRE_DAYS)
    payload = {
        "sub": str(user.id),
        "kind": "evak",
        "company_id": user.company_id,
        "role": user.role,
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_evak_token(token: str) -> Optional[dict]:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except JWTError:
        return None
    if payload.get("kind") != "evak":
        return None
    return payload


def get_evak_user(
    token: str = Depends(evak_oauth2_scheme),
    db: Session = Depends(get_db),
) -> EvakUser:
    payload = decode_evak_token(token)
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Недействительный токен")
    user_id = payload.get("sub")
    user = db.query(EvakUser).filter(EvakUser.id == int(user_id or 0)).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Пользователь не найден или отключён")
    return user


def require_evak_admin(user: EvakUser = Depends(get_evak_user)) -> EvakUser:
    if user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Требуются права администратора")
    return user


def evak_user_display_name(user: Optional[EvakUser]) -> str:
    if not user:
        return ""
    parts = [p for p in [user.first_name, user.last_name] if p]
    if parts:
        return " ".join(parts)
    return user.username or ""
