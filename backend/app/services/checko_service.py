"""Прокси к API checko.ru — поиск реквизитов организации по ИНН."""
from __future__ import annotations

import logging
from typing import Any

import httpx
from fastapi import HTTPException, status

from app.core.config import settings

logger = logging.getLogger(__name__)

CHECKO_API_BASE = "https://api.checko.ru/v2"


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, dict):
        return _text(value.get("value") or value.get("name"))
    if isinstance(value, list):
        for item in value:
            text = _text(item)
            if text:
                return text
        return ""
    return str(value).strip()


def _dig(data: dict[str, Any], *keys: str) -> str:
    for key in keys:
        text = _text(data.get(key))
        if text:
            return text
    return ""


async def _fetch(endpoint: str, inn: str, key: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{CHECKO_API_BASE}/{endpoint}",
                params={"key": key, "inn": inn},
            )
    except httpx.HTTPError as exc:
        logger.exception("checko.ru HTTP error")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Ошибка связи с сервисом проверки контрагентов",
        ) from exc

    if response.status_code in (401, 403):
        logger.error("checko.ru unauthorized — проверьте CHECKO_API_KEY")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Неверный ключ checko.ru",
        )
    if response.status_code >= 400:
        logger.warning("checko.ru API %s: %s", response.status_code, response.text[:300])
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Сервис проверки контрагентов вернул ошибку",
        )

    payload = response.json()
    if not isinstance(payload, dict):
        return {}
    meta = payload.get("meta") if isinstance(payload.get("meta"), dict) else {}
    if meta.get("status") == "error":
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=_text(meta.get("message")) or "Ошибка checko.ru",
        )
    data = payload.get("data")
    return data if isinstance(data, dict) else {}


def _company_result(data: dict[str, Any], digits: str) -> dict[str, Any]:
    if not _dig(data, "ИНН", "ОГРН"):
        return {"found": False}
    manager = ""
    leaders = data.get("Руковод")
    if isinstance(leaders, list) and leaders and isinstance(leaders[0], dict):
        manager = _dig(leaders[0], "ФИО")
    address = ""
    legal_address = data.get("ЮрАдрес")
    if isinstance(legal_address, dict):
        address = _dig(legal_address, "АдресРФ")
    status_name = ""
    status = data.get("Статус")
    if isinstance(status, dict):
        status_name = _dig(status, "Наим")
    return {
        "found": True,
        "kind": "company",
        "name": _dig(data, "НаимСокр", "НаимПолн"),
        "inn": _dig(data, "ИНН") or digits,
        "kpp": _dig(data, "КПП"),
        "ogrn": _dig(data, "ОГРН"),
        "address": address,
        "director": manager,
        "status": status_name,
    }


def _entrepreneur_result(data: dict[str, Any], digits: str) -> dict[str, Any]:
    if not _dig(data, "ИНН", "ОГРНИП"):
        return {"found": False}
    region = ""
    region_data = data.get("Регион")
    if isinstance(region_data, dict):
        region = _dig(region_data, "Наим")
    settlement = _dig(data, "НасПункт")
    address = ", ".join(part for part in (region, settlement) if part)
    status_name = ""
    status = data.get("Статус")
    if isinstance(status, dict):
        status_name = _dig(status, "Наим")
    fio = _dig(data, "ФИО")
    return {
        "found": True,
        "kind": "ip",
        "name": fio,
        "inn": _dig(data, "ИНН") or digits,
        "kpp": "",
        "ogrn": _dig(data, "ОГРНИП"),
        "address": address,
        "director": fio,
        "status": status_name,
    }


async def lookup_by_inn(inn: str) -> dict[str, Any]:
    """Поиск по ИНН: 10 цифр — юрлицо (ЕГРЮЛ), 12 — ИП (ЕГРИП)."""
    digits = "".join(ch for ch in str(inn or "") if ch.isdigit())
    if len(digits) not in (10, 12):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ИНН должен содержать 10 или 12 цифр",
        )

    key = (settings.CHECKO_API_KEY or "").strip()
    if not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Поиск по ИНН не настроен (CHECKO_API_KEY)",
        )

    endpoint = "company" if len(digits) == 10 else "entrepreneur"
    data = await _fetch(endpoint, digits, key)
    result = _company_result(data, digits) if len(digits) == 10 else _entrepreneur_result(data, digits)
    return result
