from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, Field


class AutoserviceUpdDocumentCreate(BaseModel):
    repair_order_id: int
    doc_date: Optional[date] = None
    number: Optional[int] = Field(None, ge=1)
    buyer_party_id: Optional[int] = None


class AutoserviceUpdDocumentUpdate(BaseModel):
    number: Optional[int] = Field(None, ge=1)
    doc_date: Optional[date] = None


class AutoserviceUpdDocumentView(BaseModel):
    id: int
    year: int
    number: int
    doc_date: date
    repair_order_id: Optional[int] = None
    order_number: Optional[str] = None
    buyer_name: Optional[str] = None
    buyer_inn: Optional[str] = None
    buyer_party_id: Optional[int] = None
    total_amount: Optional[Decimal] = None
    created_by_user_id: Optional[int] = None
    created_by_name: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
