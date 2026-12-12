from sqlalchemy import (
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import relationship

from app.db.database import Base


class AutoserviceUpdDocument(Base):
    """Реестр УПД (универсальных передаточных документов) организации.

    Нумерация сквозная внутри календарного года: UniqueConstraint
    (organization_id, year, number). УПД создаётся на основании
    счёта-фактуры заказ-наряда.
    """

    __tablename__ = "autoservice_upd_documents"
    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "year",
            "number",
            name="uq_autoservice_upd_org_year_number",
        ),
    )

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        String(10),
        ForeignKey("organizations.id"),
        nullable=False,
        index=True,
    )
    year = Column(Integer, nullable=False)
    number = Column(Integer, nullable=False)
    doc_date = Column(Date, nullable=False)
    repair_order_id = Column(
        Integer,
        ForeignKey("repair_orders.id"),
        nullable=True,
        index=True,
    )
    order_number = Column(String(32), nullable=True)
    buyer_name = Column(String(255), nullable=True)
    buyer_inn = Column(String(12), nullable=True)
    buyer_party_id = Column(
        Integer,
        ForeignKey("autoservice_client_parties.id"),
        nullable=True,
        index=True,
    )
    total_amount = Column(Numeric(12, 2), nullable=True)
    created_by_user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=True,
        index=True,
    )
    created_at = Column(DateTime, server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime,
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    organization = relationship("Organization", foreign_keys=[organization_id])
    repair_order = relationship("RepairOrder", foreign_keys=[repair_order_id])
    created_by = relationship("User", foreign_keys=[created_by_user_id])
