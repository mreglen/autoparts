"""Гео-прокси для продукта «Эвакуатор»: подсказки адресов (Nominatim) и расчёт маршрута (OSRM).

Публичные серверы ограничены по частоте, поэтому всё кешируем в памяти процесса,
а при недоступности OSRM считаем fallback по прямой с коэффициентом 1.3.
"""
import math
import re
import time
from decimal import Decimal

import requests
from fastapi import APIRouter, Depends, HTTPException, Query

from app.models.evak import EvakUser
from app.schemas.evak import EvakGeoRouteRequest, EvakGeoRouteResponse
from app.utils.evak_auth import get_evak_user

router = APIRouter(prefix="/evak/geo", tags=["EvakGeo"])

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
OSRM_URL = "https://router.project-osrm.org/route/v1/driving/{coords}"
USER_AGENT = "svoygarage-evak/1.0 (https://svoygarage.ru)"
POSTCODE_RE = re.compile(r"^\d{6}$")


def strip_postcodes(display_name: str) -> str:
    """Убирает почтовые индексы из display_name Nominatim — сегменты из 6 цифр."""
    parts = [p.strip() for p in (display_name or "").split(",")]
    return ", ".join(p for p in parts if p and not POSTCODE_RE.match(p))
REQUEST_TIMEOUT = 6

_suggest_cache: dict = {}
_route_cache: dict = {}
_last_nominatim_ts = 0.0
CACHE_TTL = 86400
FALLBACK_CACHE_TTL = 300
CACHE_MAX = 500


def _cache_get(cache: dict, key: str):
    item = cache.get(key)
    if item and item[0] > time.time():
        return item[1]
    return None


def _cache_put(cache: dict, key: str, value):
    if len(cache) > CACHE_MAX:
        cache.clear()
    cache[key] = (time.time() + CACHE_TTL, value)


def _nominatim_search(params: dict):
    """Запрос к Nominatim с соблюдением usage policy: не чаще 1 запроса в секунду."""
    global _last_nominatim_ts
    delta = time.time() - _last_nominatim_ts
    if delta < 1.0:
        time.sleep(1.0 - delta)
    _last_nominatim_ts = time.time()
    resp = requests.get(
        NOMINATIM_URL,
        params=params,
        headers={"User-Agent": USER_AGENT},
        timeout=REQUEST_TIMEOUT,
    )
    resp.raise_for_status()
    return resp.json()


def _geocode_address(address: str):
    """Геокодинг одного адреса в (lat, lon) или None. Результат кешируется."""
    key = "geo1:" + address.strip().lower()
    cached = _cache_get(_suggest_cache, key)
    if cached is not None:
        return cached or None
    result = None
    try:
        rows = _nominatim_search({
            "q": address.strip(),
            "format": "jsonv2",
            "limit": 1,
            "countrycodes": "ru",
            "accept-language": "ru",
        })
        if rows and rows[0].get("lat") and rows[0].get("lon"):
            result = (float(rows[0]["lat"]), float(rows[0]["lon"]))
    except Exception:
        return None
    _cache_put(_suggest_cache, key, result or "")
    return result


@router.get("/suggest")
def suggest_addresses(
    q: str = Query(min_length=3, max_length=200),
    limit: int = Query(default=5, le=10),
    user: EvakUser = Depends(get_evak_user),
):
    """Подсказки адресов через Nominatim (OSM). Результат: [{address, lat, lon}]."""
    key = q.strip().lower()
    cached = _cache_get(_suggest_cache, key)
    if cached is not None:
        return cached

    try:
        rows = _nominatim_search({
            "q": q,
            "format": "jsonv2",
            "limit": limit,
            "countrycodes": "ru",
            "accept-language": "ru",
        })
    except Exception:
        raise HTTPException(status_code=502, detail="Сервис адресов временно недоступен, введите адрес вручную")

    result = [
        {
            "address": strip_postcodes(row.get("display_name", "")),
            "lat": float(row["lat"]),
            "lon": float(row["lon"]),
        }
        for row in rows
        if row.get("lat") and row.get("lon")
    ]
    _cache_put(_suggest_cache, key, result)
    return result


def haversine_km(lat1, lon1, lat2, lon2) -> float:
    radius = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return radius * 2 * math.asin(math.sqrt(a))


@router.post("/route", response_model=EvakGeoRouteResponse)
def calc_route(payload: EvakGeoRouteRequest, user: EvakUser = Depends(get_evak_user)):
    """Расчёт расстояния и времени в пути по точкам с координатами через OSRM.

    Точки без координат геокодим на сервере — иначе они молча выпадали из маршрута
    и расстояние занижалось. Fallback по прямой кешируем ненадолго, чтобы при
    восстановлении OSRM не отдавать неточный результат сутками.
    """
    resolved = []
    for p in payload.points:
        if p.lat is not None and p.lon is not None:
            resolved.append((p.lat, p.lon))
        elif p.address and p.address.strip():
            geo = _geocode_address(p.address)
            if geo:
                resolved.append(geo)
    if len(resolved) < 2:
        raise HTTPException(status_code=400, detail="Нужны минимум две точки с координатами")

    coords = ";".join(f"{lon},{lat}" for lat, lon in resolved)
    cache_key = ";".join(f"{round(lon, 4)},{round(lat, 4)}" for lat, lon in resolved)
    cached = _cache_get(_route_cache, cache_key)
    if cached is not None:
        return cached

    route = None
    for _ in range(2):
        try:
            resp = requests.get(
                OSRM_URL.format(coords=coords),
                params={"overview": "false"},
                headers={"User-Agent": USER_AGENT},
                timeout=REQUEST_TIMEOUT,
            )
            resp.raise_for_status()
            route = (resp.json().get("routes") or [None])[0]
            if route:
                break
        except Exception:
            route = None

    if route:
        result = EvakGeoRouteResponse(
            distance_km=Decimal(str(round(route["distance"] / 1000, 1))),
            duration_min=int(round(route["duration"] / 60)),
            source="osrm",
        )
        _cache_put(_route_cache, cache_key, result)
        return result

    total_km = 0.0
    for first, second in zip(resolved, resolved[1:]):
        total_km += haversine_km(first[0], first[1], second[0], second[1])
    total_km *= 1.3
    result = EvakGeoRouteResponse(
        distance_km=Decimal(str(round(total_km, 1))),
        duration_min=int(round(total_km / 50 * 60)),
        source="fallback",
    )
    _route_cache[cache_key] = (time.time() + FALLBACK_CACHE_TTL, result)
    return result
