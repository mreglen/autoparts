"""Гео-прокси для продукта «Эвакуатор»: подсказки адресов (Nominatim) и расчёт маршрута (OSRM).

Публичные серверы ограничены по частоте, поэтому всё кешируем в памяти процесса,
а при недоступности OSRM считаем fallback по прямой с коэффициентом 1.3.
"""
import math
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
REQUEST_TIMEOUT = 6

_suggest_cache: dict = {}
_route_cache: dict = {}
_last_nominatim_ts = 0.0
CACHE_TTL = 86400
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


@router.get("/suggest")
def suggest_addresses(
    q: str = Query(min_length=3, max_length=200),
    limit: int = Query(default=5, le=10),
    user: EvakUser = Depends(get_evak_user),
):
    """Подсказки адресов через Nominatim (OSM). Результат: [{address, lat, lon}]."""
    global _last_nominatim_ts
    key = q.strip().lower()
    cached = _cache_get(_suggest_cache, key)
    if cached is not None:
        return cached

    # Nominatim usage policy: не чаще 1 запроса в секунду
    delta = time.time() - _last_nominatim_ts
    if delta < 1.0:
        time.sleep(1.0 - delta)
    _last_nominatim_ts = time.time()

    try:
        resp = requests.get(
            NOMINATIM_URL,
            params={
                "q": q,
                "format": "jsonv2",
                "limit": limit,
                "countrycodes": "ru",
                "accept-language": "ru",
            },
            headers={"User-Agent": USER_AGENT},
            timeout=REQUEST_TIMEOUT,
        )
        resp.raise_for_status()
        rows = resp.json()
    except Exception:
        raise HTTPException(status_code=502, detail="Сервис адресов временно недоступен, введите адрес вручную")

    result = [
        {
            "address": row.get("display_name", ""),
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
    """Расчёт расстояния и времени в пути по точкам с координатами через OSRM."""
    points = [p for p in payload.points if p.lat is not None and p.lon is not None]
    if len(points) < 2:
        raise HTTPException(status_code=400, detail="Нужны минимум две точки с координатами")

    coords = ";".join(f"{p.lon},{p.lat}" for p in points)
    cache_key = ";".join(f"{round(p.lon, 4)},{round(p.lat, 4)}" for p in points)
    cached = _cache_get(_route_cache, cache_key)
    if cached is not None:
        return cached

    try:
        resp = requests.get(
            OSRM_URL.format(coords=coords),
            params={"overview": "false"},
            headers={"User-Agent": USER_AGENT},
            timeout=REQUEST_TIMEOUT,
        )
        resp.raise_for_status()
        data = resp.json()
        route = (data.get("routes") or [None])[0]
        if not route:
            raise ValueError("no route")
        result = EvakGeoRouteResponse(
            distance_km=Decimal(str(round(route["distance"] / 1000, 1))),
            duration_min=int(round(route["duration"] / 60)),
            source="osrm",
        )
    except Exception:
        total_km = 0.0
        for first, second in zip(points, points[1:]):
            total_km += haversine_km(first.lat, first.lon, second.lat, second.lon)
        total_km *= 1.3
        result = EvakGeoRouteResponse(
            distance_km=Decimal(str(round(total_km, 1))),
            duration_min=int(round(total_km / 50 * 60)),
            source="fallback",
        )

    _cache_put(_route_cache, cache_key, result)
    return result
