from decimal import Decimal

from sqlalchemy import Column, DateTime, ForeignKey, Integer, Numeric, String, Text, func
from sqlalchemy.orm import relationship

from app.db.database import Base


class AutoserviceSettings(Base):
    __tablename__ = "autoservice_settings"

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        String(10),
        ForeignKey("organizations.id"),
        nullable=False,
        unique=True,
        index=True,
    )
    lifts_count = Column(Integer, nullable=False, default=0)
    vat_rate = Column(Numeric(5, 2), nullable=False, default=Decimal("22"))
    public_name = Column(String(160), nullable=True)
    public_description = Column(Text, nullable=True)
    forwarding_email = Column(String(255), nullable=True)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime,
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    organization = relationship("Organization", foreign_keys=[organization_id])
