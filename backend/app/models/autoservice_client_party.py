from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import relationship

from app.db.database import Base


class AutoserviceClientParty(Base):
    """Юрлицо/ИП клиента для печатных документов (УПД и др.)."""

    __tablename__ = "autoservice_client_parties"

    id = Column(Integer, primary_key=True)
    organization_id = Column(String(10), ForeignKey("organizations.id"), nullable=False, index=True)
    client_id = Column(
        Integer,
        ForeignKey("autoservice_clients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    person_type = Column(String(16), nullable=False, default="legal")
    legal_name = Column(String(255), nullable=True)
    address = Column(Text, nullable=True)
    inn = Column(String(12), nullable=True)
    kpp = Column(String(9), nullable=True)
    ogrn = Column(String(15), nullable=True)
    position = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now(), nullable=False)

    client = relationship("AutoserviceClient", back_populates="parties")
