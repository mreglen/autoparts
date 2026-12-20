from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, String, Text, Time, func
from sqlalchemy.orm import relationship

from app.db.database import Base


class InspectionBooking(Base):
    __tablename__ = "inspection_bookings"

    id = Column(Integer, primary_key=True)
    organization_id = Column(String(10), ForeignKey("organizations.id"), nullable=False, index=True)
    client_id = Column(
        Integer,
        ForeignKey("autoservice_clients.id"),
        nullable=True,
        index=True,
    )
    garage_vehicle_id = Column(
        Integer,
        ForeignKey("garage_vehicles.id"),
        nullable=True,
        index=True,
    )
    legacy_repair_booking_id = Column(Integer, nullable=True, unique=True, index=True)
    client_request_id = Column(String(64), nullable=True, index=True)
    name = Column(String(120), nullable=False)
    phone = Column(String(32), nullable=True)
    preferred_date = Column(Date, nullable=False)
    preferred_time = Column(Time, nullable=True)
    vehicle_make = Column(String(80), nullable=True)
    vehicle_model = Column(String(120), nullable=True)
    status = Column(String(32), nullable=False, default="new")
    source = Column(String(32), nullable=False)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    work_zone_id = Column(
        Integer,
        ForeignKey("autoservice_work_zones.id"),
        nullable=True,
        index=True,
    )
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)

    organization = relationship("Organization", foreign_keys=[organization_id])
    client = relationship("AutoserviceClient", foreign_keys=[client_id])
    vehicle = relationship("GarageVehicle", foreign_keys=[garage_vehicle_id])
    created_by = relationship("User", foreign_keys=[created_by_user_id])
    work_zone = relationship("AutoserviceWorkZone", foreign_keys=[work_zone_id])
