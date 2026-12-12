from decimal import Decimal

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, JSON, Numeric, String, func
from sqlalchemy.orm import relationship

from app.db.database import Base


class EvakCompany(Base):
    __tablename__ = "evak_companies"

    id = Column(Integer, primary_key=True)
    name = Column(String(255), nullable=False)
    phone = Column(String(32), nullable=True)
    tariff_per_km = Column(Numeric(10, 2), nullable=False, default=Decimal("50.00"))
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    users = relationship("EvakUser", back_populates="company")
    trucks = relationship("EvakTruck", back_populates="company")


class EvakUser(Base):
    __tablename__ = "evak_users"

    id = Column(Integer, primary_key=True)
    company_id = Column(Integer, ForeignKey("evak_companies.id"), nullable=False, index=True)
    username = Column(String(255), nullable=False, unique=True, index=True)
    password_hash = Column(String(255), nullable=False)
    first_name = Column(String(120), nullable=True)
    last_name = Column(String(120), nullable=True)
    phone = Column(String(32), nullable=True)
    role = Column(String(16), nullable=False, default="driver")  # admin | driver
    # связь с пользователем Свой Гараж для SSO-входа директора (без FK — продукт независим)
    linked_sg_user_id = Column(Integer, nullable=True, index=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    company = relationship("EvakCompany", back_populates="users")


class EvakTruck(Base):
    __tablename__ = "evak_trucks"

    id = Column(Integer, primary_key=True)
    company_id = Column(Integer, ForeignKey("evak_companies.id"), nullable=False, index=True)
    plate_number = Column(String(16), nullable=False)
    model = Column(String(120), nullable=True)
    driver_user_id = Column(Integer, ForeignKey("evak_users.id", ondelete="SET NULL"), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    company = relationship("EvakCompany", back_populates="trucks")
    driver = relationship("EvakUser", foreign_keys=[driver_user_id])


class EvakRide(Base):
    __tablename__ = "evak_rides"

    id = Column(Integer, primary_key=True)
    company_id = Column(Integer, ForeignKey("evak_companies.id"), nullable=False, index=True)
    driver_id = Column(Integer, ForeignKey("evak_users.id"), nullable=False, index=True)
    truck_id = Column(Integer, ForeignKey("evak_trucks.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(16), nullable=False, default="active", index=True)  # active | completed | cancelled
    client_name = Column(String(120), nullable=True)
    client_phone = Column(String(32), nullable=True)
    client_car = Column(String(120), nullable=True)
    # [{address, lat, lon, kind: start|waypoint|end}]
    points = Column(JSON, nullable=False, default=list)
    distance_km = Column(Numeric(8, 1), nullable=True)
    duration_min = Column(Integer, nullable=True)
    price = Column(Numeric(10, 2), nullable=True)
    comment = Column(String(255), nullable=True)
    started_at = Column(DateTime, server_default=func.now(), nullable=False)
    finished_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    driver = relationship("EvakUser", foreign_keys=[driver_id])
    truck = relationship("EvakTruck", foreign_keys=[truck_id])


class EvakExpense(Base):
    __tablename__ = "evak_expenses"

    id = Column(Integer, primary_key=True)
    company_id = Column(Integer, ForeignKey("evak_companies.id"), nullable=False, index=True)
    driver_id = Column(Integer, ForeignKey("evak_users.id"), nullable=False, index=True)
    truck_id = Column(Integer, ForeignKey("evak_trucks.id", ondelete="SET NULL"), nullable=True)
    category = Column(String(16), nullable=False, default="other")  # fuel | repair | wash | tires | other
    amount = Column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    comment = Column(String(255), nullable=True)
    expense_date = Column(DateTime, nullable=False, index=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    driver = relationship("EvakUser", foreign_keys=[driver_id])
    truck = relationship("EvakTruck", foreign_keys=[truck_id])


class EvakSsoToken(Base):
    __tablename__ = "evak_sso_tokens"

    id = Column(Integer, primary_key=True)
    token = Column(String(64), nullable=False, unique=True, index=True)
    sg_user_id = Column(Integer, nullable=False, index=True)
    organization_name = Column(String(255), nullable=True)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)
