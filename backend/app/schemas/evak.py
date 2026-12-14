from datetime import datetime
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, Field


class EvakLoginRequest(BaseModel):
    username: str
    password: str


class EvakUserResponse(BaseModel):
    id: int
    company_id: int
    company_name: Optional[str] = None
    username: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    phone: Optional[str] = None
    role: str
    is_active: bool = True


class EvakLoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: EvakUserResponse


class EvakDriverCreate(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    phone: Optional[str] = None


class EvakDriverUpdate(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    phone: Optional[str] = None
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    is_active: Optional[bool] = None


class EvakTruckCreate(BaseModel):
    plate_number: str = Field(min_length=4, max_length=16)
    model: Optional[str] = None
    driver_user_id: Optional[int] = None


class EvakTruckUpdate(BaseModel):
    plate_number: Optional[str] = None
    model: Optional[str] = None
    driver_user_id: Optional[int] = None
    is_active: Optional[bool] = None


class EvakTruckResponse(BaseModel):
    id: int
    plate_number: str
    model: Optional[str] = None
    driver_user_id: Optional[int] = None
    driver_name: Optional[str] = None
    is_active: bool = True


class EvakRidePoint(BaseModel):
    address: str
    lat: Optional[float] = None
    lon: Optional[float] = None
    kind: str = "waypoint"  # start | waypoint | end


class EvakRideCreate(BaseModel):
    points: List[EvakRidePoint]
    client_name: Optional[str] = None
    client_phone: Optional[str] = None
    client_car: Optional[str] = None
    distance_km: Optional[Decimal] = None
    duration_min: Optional[int] = None
    price: Optional[Decimal] = None
    comment: Optional[str] = None
    truck_id: Optional[int] = None
    driver_id: Optional[int] = None


class EvakRideFinishRequest(BaseModel):
    status: str = "completed"  # completed | cancelled
    price: Optional[Decimal] = None


class EvakRideUpdate(BaseModel):
    """Правка рейса. Поля обновляются только если явно переданы (null = очистить)."""
    price: Optional[Decimal] = Field(default=None, ge=0)
    client_name: Optional[str] = None
    client_phone: Optional[str] = None
    client_car: Optional[str] = None
    comment: Optional[str] = None
    distance_km: Optional[Decimal] = Field(default=None, ge=0)
    driver_id: Optional[int] = None


class EvakRideResponse(BaseModel):
    id: int
    status: str
    driver_id: int
    driver_name: Optional[str] = None
    truck_id: Optional[int] = None
    truck_label: Optional[str] = None
    client_name: Optional[str] = None
    client_phone: Optional[str] = None
    client_car: Optional[str] = None
    points: list = []
    distance_km: Optional[Decimal] = None
    duration_min: Optional[int] = None
    price: Optional[Decimal] = None
    comment: Optional[str] = None
    started_at: datetime
    finished_at: Optional[datetime] = None


class EvakExpenseCreate(BaseModel):
    category: str = "other"
    amount: Decimal = Field(gt=0)
    comment: Optional[str] = None
    expense_date: Optional[datetime] = None
    truck_id: Optional[int] = None
    driver_id: Optional[int] = None  # только админ: записать расход на водителя


class EvakExpenseResponse(BaseModel):
    id: int
    category: str
    amount: Decimal
    comment: Optional[str] = None
    expense_date: datetime
    driver_id: int
    driver_name: Optional[str] = None
    truck_id: Optional[int] = None
    truck_label: Optional[str] = None


class EvakCompanySettingsUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    tariff_per_km: Optional[Decimal] = Field(default=None, gt=0)


class EvakGeoRouteRequest(BaseModel):
    points: List[EvakRidePoint]


class EvakGeoRouteResponse(BaseModel):
    distance_km: Decimal
    duration_min: int
    source: str  # osrm | fallback


class EvakSsoMintResponse(BaseModel):
    token: str
    sso_url: str


class EvakSsoExchangeRequest(BaseModel):
    token: str
