from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.core.auth import get_current_user
from app.models.user import User
from app.services.checko_service import lookup_by_inn

router = APIRouter(tags=["Checko"])


@router.get("/checko/company-by-inn")
async def checko_company_by_inn(
    inn: str = Query(..., min_length=10, max_length=12),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Поиск реквизитов контрагента по ИНН (checko.ru)."""
    return await lookup_by_inn(inn)
