"""CRUD водителей, эвакуаторов, рейсов, расходов + дашборд продукта «Эвакуатор»."""
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import get_password_hash
from app.db.database import get_db
from app.models.evak import EvakCompany, EvakExpense, EvakRide, EvakTruck, EvakUser
from app.models.user import User
from app.schemas.evak import (
    EvakCompanySettingsUpdate,
    EvakDriverCreate,
    EvakDriverUpdate,
    EvakExpenseCreate,
    EvakExpenseResponse,
    EvakRideCreate,
    EvakRideFinishRequest,
    EvakRideResponse,
    EvakRideUpdate,
    EvakTruckCreate,
    EvakTruckResponse,
    EvakTruckUpdate,
    EvakUserResponse,
)
from app.utils.evak_auth import evak_user_display_name, get_evak_user, require_evak_admin

router = APIRouter(prefix="/evak", tags=["Evak"])

EXPENSE_CATEGORIES = {"fuel", "repair", "wash", "tires", "other"}


# === helpers ===

def truck_label(truck: Optional[EvakTruck]) -> Optional[str]:
    if not truck:
        return None
    parts = [p for p in [truck.plate_number, truck.model] if p]
    return " · ".join(parts) if parts else None


def ride_response(ride: EvakRide) -> EvakRideResponse:
    return EvakRideResponse(
        id=ride.id,
        status=ride.status,
        driver_id=ride.driver_id,
        driver_name=evak_user_display_name(ride.driver),
        truck_id=ride.truck_id,
        truck_label=truck_label(ride.truck),
        client_name=ride.client_name,
        client_phone=ride.client_phone,
        client_car=ride.client_car,
        points=ride.points or [],
        distance_km=ride.distance_km,
        duration_min=ride.duration_min,
        price=ride.price,
        comment=ride.comment,
        started_at=ride.started_at,
        finished_at=ride.finished_at,
    )


def expense_response(expense: EvakExpense) -> EvakExpenseResponse:
    return EvakExpenseResponse(
        id=expense.id,
        category=expense.category,
        amount=expense.amount,
        comment=expense.comment,
        expense_date=expense.expense_date,
        driver_id=expense.driver_id,
        driver_name=evak_user_display_name(expense.driver),
        truck_id=expense.truck_id,
        truck_label=truck_label(expense.truck),
    )


def period_bounds(period: str) -> datetime:
    now = datetime.utcnow()
    days = {"week": 7, "month": 31, "quarter": 92, "all": 3650}.get(period, 31)
    return now - timedelta(days=days)


# === настройки компании ===

@router.get("/company")
def get_company(user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    company = db.query(EvakCompany).filter(EvakCompany.id == user.company_id).first()
    return {
        "id": company.id,
        "name": company.name,
        "phone": company.phone,
        "tariff_per_km": company.tariff_per_km,
    }


@router.patch("/company")
def update_company(
    payload: EvakCompanySettingsUpdate,
    user: EvakUser = Depends(require_evak_admin),
    db: Session = Depends(get_db),
):
    company = db.query(EvakCompany).filter(EvakCompany.id == user.company_id).first()
    if payload.name is not None:
        company.name = payload.name.strip() or company.name
    if payload.phone is not None:
        company.phone = payload.phone
    if payload.tariff_per_km is not None:
        company.tariff_per_km = payload.tariff_per_km
    db.commit()
    return {"id": company.id, "name": company.name, "phone": company.phone, "tariff_per_km": company.tariff_per_km}


# === водители ===

@router.get("/drivers", response_model=list[EvakUserResponse])
def list_drivers(user: EvakUser = Depends(require_evak_admin), db: Session = Depends(get_db)):
    rows = db.query(EvakUser).filter(EvakUser.company_id == user.company_id).order_by(EvakUser.id).all()
    result = []
    for row in rows:
        result.append(EvakUserResponse(
            id=row.id, company_id=row.company_id, username=row.username,
            first_name=row.first_name, last_name=row.last_name, phone=row.phone,
            role=row.role, is_active=row.is_active,
        ))
    return result


@router.post("/drivers", response_model=EvakUserResponse)
def create_driver(payload: EvakDriverCreate, user: EvakUser = Depends(require_evak_admin), db: Session = Depends(get_db)):
    username = payload.username.strip().lower()
    if db.query(EvakUser).filter(EvakUser.username == username).first():
        raise HTTPException(status_code=400, detail="Пользователь с таким логином уже существует")
    sg_user = db.query(User).filter(func.lower(User.email) == username).first() if "@" in username else None
    if sg_user and (sg_user.is_director or sg_user.is_admin):
        raise HTTPException(status_code=400, detail="Этот email зарезервирован для входа администратора")
    driver = EvakUser(
        company_id=user.company_id,
        username=username,
        password_hash=get_password_hash(payload.password),
        first_name=payload.first_name,
        last_name=payload.last_name,
        phone=payload.phone,
        role="driver",
        is_active=True,
    )
    db.add(driver)
    db.commit()
    db.refresh(driver)
    return EvakUserResponse(
        id=driver.id, company_id=driver.company_id, username=driver.username,
        first_name=driver.first_name, last_name=driver.last_name, phone=driver.phone,
        role=driver.role, is_active=driver.is_active,
    )


@router.patch("/drivers/{driver_id}", response_model=EvakUserResponse)
def update_driver(driver_id: int, payload: EvakDriverUpdate, user: EvakUser = Depends(require_evak_admin), db: Session = Depends(get_db)):
    driver = db.query(EvakUser).filter(EvakUser.id == driver_id, EvakUser.company_id == user.company_id).first()
    if not driver:
        raise HTTPException(status_code=404, detail="Водитель не найден")
    if payload.first_name is not None:
        driver.first_name = payload.first_name
    if payload.last_name is not None:
        driver.last_name = payload.last_name
    if payload.phone is not None:
        driver.phone = payload.phone
    if payload.password:
        driver.password_hash = get_password_hash(payload.password)
    if payload.is_active is not None:
        if driver.id == user.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="Нельзя отключить самого себя")
        driver.is_active = payload.is_active
    db.commit()
    return EvakUserResponse(
        id=driver.id, company_id=driver.company_id, username=driver.username,
        first_name=driver.first_name, last_name=driver.last_name, phone=driver.phone,
        role=driver.role, is_active=driver.is_active,
    )


@router.delete("/drivers/{driver_id}")
def delete_driver(driver_id: int, user: EvakUser = Depends(require_evak_admin), db: Session = Depends(get_db)):
    driver = db.query(EvakUser).filter(
        EvakUser.id == driver_id,
        EvakUser.company_id == user.company_id,
        EvakUser.role == "driver",
    ).first()
    if not driver:
        raise HTTPException(status_code=404, detail="Водитель не найден")
    has_history = (
        db.query(EvakRide).filter(EvakRide.driver_id == driver_id).first()
        or db.query(EvakExpense).filter(EvakExpense.driver_id == driver_id).first()
    )
    if has_history:
        raise HTTPException(status_code=409, detail="У водителя есть рейсы или расходы — вместо удаления отключите его")
    db.query(EvakTruck).filter(EvakTruck.driver_user_id == driver_id).update({"driver_user_id": None})
    db.delete(driver)
    db.commit()
    return {"ok": True}


# === эвакуаторы ===

@router.get("/trucks", response_model=list[EvakTruckResponse])
def list_trucks(user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    rows = db.query(EvakTruck).filter(EvakTruck.company_id == user.company_id).order_by(EvakTruck.id).all()
    return [
        EvakTruckResponse(
            id=t.id, plate_number=t.plate_number, model=t.model,
            driver_user_id=t.driver_user_id,
            driver_name=evak_user_display_name(t.driver) if t.driver else None,
            is_active=t.is_active,
        )
        for t in rows
    ]


@router.post("/trucks", response_model=EvakTruckResponse)
def create_truck(payload: EvakTruckCreate, user: EvakUser = Depends(require_evak_admin), db: Session = Depends(get_db)):
    if payload.driver_user_id:
        driver = db.query(EvakUser).filter(EvakUser.id == payload.driver_user_id, EvakUser.company_id == user.company_id).first()
        if not driver:
            raise HTTPException(status_code=400, detail="Водитель не найден")
    truck = EvakTruck(
        company_id=user.company_id,
        plate_number=payload.plate_number.strip().upper(),
        model=payload.model,
        driver_user_id=payload.driver_user_id,
        is_active=True,
    )
    db.add(truck)
    db.commit()
    db.refresh(truck)
    return EvakTruckResponse(
        id=truck.id, plate_number=truck.plate_number, model=truck.model,
        driver_user_id=truck.driver_user_id,
        driver_name=evak_user_display_name(truck.driver) if truck.driver else None,
        is_active=truck.is_active,
    )


@router.patch("/trucks/{truck_id}", response_model=EvakTruckResponse)
def update_truck(truck_id: int, payload: EvakTruckUpdate, user: EvakUser = Depends(require_evak_admin), db: Session = Depends(get_db)):
    truck = db.query(EvakTruck).filter(EvakTruck.id == truck_id, EvakTruck.company_id == user.company_id).first()
    if not truck:
        raise HTTPException(status_code=404, detail="Эвакуатор не найден")
    if payload.plate_number is not None:
        truck.plate_number = payload.plate_number.strip().upper()
    if payload.model is not None:
        truck.model = payload.model
    if "driver_user_id" in payload.model_fields_set:
        if payload.driver_user_id:
            driver = db.query(EvakUser).filter(EvakUser.id == payload.driver_user_id, EvakUser.company_id == user.company_id).first()
            if not driver:
                raise HTTPException(status_code=400, detail="Водитель не найден")
        truck.driver_user_id = payload.driver_user_id
    if payload.is_active is not None:
        truck.is_active = payload.is_active
    db.commit()
    return EvakTruckResponse(
        id=truck.id, plate_number=truck.plate_number, model=truck.model,
        driver_user_id=truck.driver_user_id,
        driver_name=evak_user_display_name(truck.driver) if truck.driver else None,
        is_active=truck.is_active,
    )


# === рейсы ===

@router.post("/rides", response_model=EvakRideResponse)
def create_ride(payload: EvakRideCreate, user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    if len(payload.points) < 2:
        raise HTTPException(status_code=400, detail="Нужны минимум две точки маршрута")

    driver_id = user.id
    if payload.driver_id and payload.driver_id != user.id:
        if user.role != "admin":
            raise HTTPException(status_code=403, detail="Назначить рейс другому водителю может только администратор")
        driver = db.query(EvakUser).filter(
            EvakUser.id == payload.driver_id,
            EvakUser.company_id == user.company_id,
            EvakUser.is_active == True,
        ).first()
        if not driver:
            raise HTTPException(status_code=400, detail="Водитель не найден")
        driver_id = driver.id

    truck_id = payload.truck_id
    if truck_id is None:
        truck = db.query(EvakTruck).filter(EvakTruck.driver_user_id == driver_id, EvakTruck.is_active == True).first()
        truck_id = truck.id if truck else None

    price = payload.price
    if price is None and payload.distance_km is not None:
        company = db.query(EvakCompany).filter(EvakCompany.id == user.company_id).first()
        if company and company.tariff_per_km:
            price = (Decimal(payload.distance_km) * company.tariff_per_km).quantize(Decimal("1"))

    ride = EvakRide(
        company_id=user.company_id,
        driver_id=driver_id,
        truck_id=truck_id,
        status="active",
        client_name=payload.client_name,
        client_phone=payload.client_phone,
        client_car=payload.client_car,
        points=[p.model_dump() for p in payload.points],
        distance_km=payload.distance_km,
        duration_min=payload.duration_min,
        price=price,
        comment=payload.comment,
        started_at=datetime.utcnow(),
    )
    db.add(ride)
    db.commit()
    db.refresh(ride)
    return ride_response(ride)


@router.get("/rides", response_model=list[EvakRideResponse])
def list_rides(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    driver_id: Optional[int] = None,
    period: str = "month",
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    limit: int = Query(default=100, le=500),
    user: EvakUser = Depends(get_evak_user),
    db: Session = Depends(get_db),
):
    q = db.query(EvakRide).filter(EvakRide.company_id == user.company_id)
    if user.role != "admin":
        q = q.filter(EvakRide.driver_id == user.id)
    elif driver_id:
        q = q.filter(EvakRide.driver_id == driver_id)
    if status_filter in ("active", "completed", "cancelled"):
        q = q.filter(EvakRide.status == status_filter)
    for cond in _range_filter(EvakRide.started_at, date_from, date_to, period):
        q = q.filter(cond)
    rows = q.order_by(EvakRide.started_at.desc()).limit(limit).all()
    return [ride_response(r) for r in rows]


@router.get("/rides/active/current", response_model=Optional[EvakRideResponse])
def current_active_ride(user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    q = db.query(EvakRide).filter(EvakRide.company_id == user.company_id, EvakRide.status == "active")
    if user.role != "admin":
        q = q.filter(EvakRide.driver_id == user.id)
    ride = q.order_by(EvakRide.started_at.desc()).first()
    return ride_response(ride) if ride else None


@router.post("/rides/{ride_id}/finish", response_model=EvakRideResponse)
def finish_ride(ride_id: int, payload: EvakRideFinishRequest, user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    ride = db.query(EvakRide).filter(EvakRide.id == ride_id, EvakRide.company_id == user.company_id).first()
    if not ride:
        raise HTTPException(status_code=404, detail="Рейс не найден")
    if user.role != "admin" and ride.driver_id != user.id:
        raise HTTPException(status_code=403, detail="Можно завершать только свои рейсы")
    if ride.status != "active":
        raise HTTPException(status_code=400, detail="Рейс уже завершён")
    if payload.status not in ("completed", "cancelled"):
        raise HTTPException(status_code=400, detail="Недопустимый статус")
    ride.status = payload.status
    if payload.status == "completed" and "price" in payload.model_fields_set:
        ride.price = payload.price
    if payload.status == "cancelled":
        ride.price = None
    ride.finished_at = datetime.utcnow()
    db.commit()
    db.refresh(ride)
    return ride_response(ride)


@router.patch("/rides/{ride_id}", response_model=EvakRideResponse)
def update_ride(ride_id: int, payload: EvakRideUpdate, user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    """Правка рейса (сейчас — цены) на любом этапе: водитель правит свои, админ — любые в компании."""
    ride = db.query(EvakRide).filter(EvakRide.id == ride_id, EvakRide.company_id == user.company_id).first()
    if not ride:
        raise HTTPException(status_code=404, detail="Рейс не найден")
    if user.role != "admin" and ride.driver_id != user.id:
        raise HTTPException(status_code=403, detail="Можно править только свои рейсы")
    if ride.status == "cancelled":
        raise HTTPException(status_code=400, detail="Отменённый рейс нельзя править")
    if "price" in payload.model_fields_set:
        ride.price = payload.price
    for field in ("client_name", "client_phone", "client_car", "comment", "distance_km"):
        if field in payload.model_fields_set:
            value = getattr(payload, field)
            if isinstance(value, str):
                value = value.strip() or None
            setattr(ride, field, value)
    if "driver_id" in payload.model_fields_set and payload.driver_id is not None:
        if user.role != "admin":
            raise HTTPException(status_code=403, detail="Переназначать рейс может только админ")
        driver = db.query(EvakUser).filter(EvakUser.id == payload.driver_id, EvakUser.company_id == user.company_id).first()
        if not driver:
            raise HTTPException(status_code=400, detail="Водитель не найден")
        ride.driver_id = driver.id
    db.commit()
    db.refresh(ride)
    return ride_response(ride)


# === расходы ===

@router.post("/expenses", response_model=EvakExpenseResponse)
def create_expense(payload: EvakExpenseCreate, user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    if payload.category not in EXPENSE_CATEGORIES:
        raise HTTPException(status_code=400, detail="Неизвестная категория расхода")
    owner = user
    if payload.driver_id is not None and payload.driver_id != user.id:
        if user.role != "admin":
            raise HTTPException(status_code=403, detail="Записывать расход на другого водителя может только админ")
        owner = db.query(EvakUser).filter(EvakUser.id == payload.driver_id, EvakUser.company_id == user.company_id).first()
        if not owner:
            raise HTTPException(status_code=400, detail="Водитель не найден")
    truck_id = payload.truck_id
    if truck_id is None:
        truck = db.query(EvakTruck).filter(EvakTruck.driver_user_id == owner.id, EvakTruck.is_active == True).first()
        truck_id = truck.id if truck else None
    expense = EvakExpense(
        company_id=user.company_id,
        driver_id=owner.id,
        truck_id=truck_id,
        category=payload.category,
        amount=payload.amount,
        comment=payload.comment,
        expense_date=payload.expense_date or datetime.utcnow(),
    )
    db.add(expense)
    db.commit()
    db.refresh(expense)
    return expense_response(expense)


@router.get("/expenses", response_model=list[EvakExpenseResponse])
def list_expenses(
    driver_id: Optional[int] = None,
    period: str = "month",
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    limit: int = Query(default=100, le=500),
    user: EvakUser = Depends(get_evak_user),
    db: Session = Depends(get_db),
):
    q = db.query(EvakExpense).filter(EvakExpense.company_id == user.company_id)
    if user.role != "admin":
        q = q.filter(EvakExpense.driver_id == user.id)
    elif driver_id:
        q = q.filter(EvakExpense.driver_id == driver_id)
    if date_from or date_to:
        if date_from:
            q = q.filter(EvakExpense.expense_date >= date_from)
        if date_to:
            q = q.filter(EvakExpense.expense_date <= date_to)
    elif period != "all":
        q = q.filter(EvakExpense.expense_date >= period_bounds(period))
    rows = q.order_by(EvakExpense.expense_date.desc()).limit(limit).all()
    return [expense_response(e) for e in rows]


@router.delete("/expenses/{expense_id}")
def delete_expense(expense_id: int, user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    expense = db.query(EvakExpense).filter(EvakExpense.id == expense_id, EvakExpense.company_id == user.company_id).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Расход не найден")
    if user.role != "admin" and expense.driver_id != user.id:
        raise HTTPException(status_code=403, detail="Можно удалять только свои расходы")
    db.delete(expense)
    db.commit()
    return {"ok": True}


# === дашборд ===

def _range_filter(column, date_from, date_to, period):
    """Фильтр по датам: явный диапазон приоритетнее пресета period."""
    conditions = []
    if date_from or date_to:
        if date_from:
            conditions.append(column >= date_from)
        if date_to:
            conditions.append(column <= date_to)
    elif period != "all":
        conditions.append(column >= period_bounds(period))
    return conditions


@router.get("/dashboard")
def dashboard(
    period: str = "month",
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    user: EvakUser = Depends(get_evak_user),
    db: Session = Depends(get_db),
):
    company_filter_ride = [EvakRide.company_id == user.company_id] + _range_filter(EvakRide.started_at, date_from, date_to, period)
    company_filter_exp = [EvakExpense.company_id == user.company_id] + _range_filter(EvakExpense.expense_date, date_from, date_to, period)
    if user.role != "admin":
        company_filter_ride.append(EvakRide.driver_id == user.id)
        company_filter_exp.append(EvakExpense.driver_id == user.id)

    revenue = db.query(func.coalesce(func.sum(EvakRide.price), 0)).filter(
        *company_filter_ride, EvakRide.status == "completed"
    ).scalar()
    expenses_total = db.query(func.coalesce(func.sum(EvakExpense.amount), 0)).filter(*company_filter_exp).scalar()
    rides_count = db.query(func.count(EvakRide.id)).filter(
        *company_filter_ride, EvakRide.status == "completed"
    ).scalar()
    distance_sum = db.query(func.coalesce(func.sum(EvakRide.distance_km), 0)).filter(
        *company_filter_ride, EvakRide.status == "completed"
    ).scalar()

    active_q = db.query(EvakRide).filter(EvakRide.company_id == user.company_id, EvakRide.status == "active")
    if user.role != "admin":
        active_q = active_q.filter(EvakRide.driver_id == user.id)
    active_rides = active_q.order_by(EvakRide.started_at.desc()).all()

    revenue = Decimal(revenue or 0)
    expenses_total = Decimal(expenses_total or 0)
    distance_sum = Decimal(distance_sum or 0)

    daily_rows = db.query(
        func.date(EvakRide.started_at).label("day"),
        func.coalesce(func.sum(EvakRide.price), 0).label("total"),
    ).filter(
        *company_filter_ride, EvakRide.status == "completed"
    ).group_by(func.date(EvakRide.started_at)).order_by(func.date(EvakRide.started_at)).all()

    expenses_by_category = dict(
        db.query(EvakExpense.category, func.coalesce(func.sum(EvakExpense.amount), 0))
        .filter(*company_filter_exp)
        .group_by(EvakExpense.category)
        .all()
    )

    per_truck_rows = []
    if user.role == "admin":
        per_truck_rows = db.query(
            EvakExpense.truck_id,
            func.coalesce(func.sum(EvakExpense.amount), 0).label("total"),
        ).filter(*company_filter_exp, EvakExpense.truck_id.isnot(None)).group_by(EvakExpense.truck_id).all()

    truck_ids = [r[0] for r in per_truck_rows if r[0]]
    trucks_map = {t.id: t for t in db.query(EvakTruck).filter(EvakTruck.id.in_(truck_ids)).all()} if truck_ids else {}

    completed_count = int(rides_count or 0)
    avg_check = (revenue / completed_count).quantize(Decimal("1")) if completed_count else Decimal(0)
    cost_per_km = None
    if distance_sum and distance_sum > 0:
        cost_per_km = (expenses_total / distance_sum).quantize(Decimal("0.1"))

    return {
        "revenue": revenue,
        "expenses_total": expenses_total,
        "profit": revenue - expenses_total,
        "rides_count": completed_count,
        "distance_km": distance_sum,
        "avg_check": avg_check,
        "cost_per_km": cost_per_km,
        "active_count": len(active_rides),
        "active_rides": [ride_response(r) for r in active_rides],
        "revenue_by_day": [{"day": str(row.day), "total": row.total} for row in daily_rows],
        "expenses_by_category": [{"category": k, "total": v} for k, v in expenses_by_category.items()],
        "expenses_by_truck": [
            {"truck_id": row[0], "truck_label": truck_label(trucks_map.get(row[0])), "total": row[1]}
            for row in per_truck_rows
        ],
    }


# === клиенты (агрегация по рейсам) ===

def _client_key(ride: EvakRide) -> Optional[str]:
    phone = (ride.client_phone or "").strip()
    if phone:
        return f"phone:{phone}"
    name = (ride.client_name or "").strip().lower()
    if name:
        return f"name:{name}"
    return None


@router.get("/clients")
def list_clients(user: EvakUser = Depends(get_evak_user), db: Session = Depends(get_db)):
    """Клиенты компании, вычисленные из рейсов: группировка по телефону (или имени, если телефона нет)."""
    q = db.query(EvakRide).filter(EvakRide.company_id == user.company_id)
    if user.role != "admin":
        q = q.filter(EvakRide.driver_id == user.id)

    clients: dict = {}
    for ride in q.all():
        key = _client_key(ride)
        if not key:
            continue
        client = clients.setdefault(key, {
            "key": key,
            "name": None,
            "phone": None,
            "car": None,
            "rides_count": 0,
            "completed_count": 0,
            "total": Decimal("0"),
            "last_ride_at": None,
        })
        client["rides_count"] += 1
        if ride.status == "completed":
            client["completed_count"] += 1
            if ride.price is not None:
                client["total"] += Decimal(ride.price)
        ride_dt = ride.finished_at or ride.started_at
        if client["last_ride_at"] is None or (ride_dt and ride_dt > client["last_ride_at"]):
            client["last_ride_at"] = ride_dt
            # берём самые свежие данные о клиенте
            client["name"] = ride.client_name or client["name"]
            client["phone"] = ride.client_phone or client["phone"]
            client["car"] = ride.client_car or client["car"]
        else:
            client["name"] = client["name"] or ride.client_name
            client["phone"] = client["phone"] or ride.client_phone
            client["car"] = client["car"] or ride.client_car

    result = []
    for client in clients.values():
        result.append({
            "key": client["key"],
            "name": client["name"],
            "phone": client["phone"],
            "car": client["car"],
            "rides_count": client["rides_count"],
            "completed_count": client["completed_count"],
            "total": client["total"],
            "last_ride_at": client["last_ride_at"].isoformat() if client["last_ride_at"] else None,
        })
    result.sort(key=lambda c: (c["last_ride_at"] or ""), reverse=True)
    return result


# === история-лента ===

@router.get("/history")
def history(
    period: str = "month",
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    limit: int = Query(default=100, le=500),
    user: EvakUser = Depends(get_evak_user),
    db: Session = Depends(get_db),
):
    ride_q = db.query(EvakRide).filter(EvakRide.company_id == user.company_id, *_range_filter(EvakRide.started_at, date_from, date_to, period))
    exp_q = db.query(EvakExpense).filter(EvakExpense.company_id == user.company_id, *_range_filter(EvakExpense.expense_date, date_from, date_to, period))
    if user.role != "admin":
        ride_q = ride_q.filter(EvakRide.driver_id == user.id)
        exp_q = exp_q.filter(EvakExpense.driver_id == user.id)

    items = []
    for ride in ride_q.order_by(EvakRide.started_at.desc()).limit(limit).all():
        kind = "ride_completed" if ride.status == "completed" else ("ride_cancelled" if ride.status == "cancelled" else "ride_started")
        items.append({
            "kind": kind,
            "date": (ride.finished_at or ride.started_at).isoformat(),
            "ride": ride_response(ride).model_dump(),
            "expense": None,
        })
    for expense in exp_q.order_by(EvakExpense.expense_date.desc()).limit(limit).all():
        items.append({
            "kind": "expense",
            "date": expense.expense_date.isoformat(),
            "ride": None,
            "expense": expense_response(expense).model_dump(),
        })
    items.sort(key=lambda x: x["date"], reverse=True)
    return items[:limit]
