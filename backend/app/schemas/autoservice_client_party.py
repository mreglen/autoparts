from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field


PartyPersonType = Literal["individual", "legal", "ie"]


class AutoserviceClientPartyBase(BaseModel):
    person_type: PartyPersonType = "legal"
    legal_name: Optional[str] = Field(default=None, max_length=255)
    address: Optional[str] = None
    inn: Optional[str] = Field(default=None, max_length=12)
    kpp: Optional[str] = Field(default=None, max_length=9)
    ogrn: Optional[str] = Field(default=None, max_length=15)


class AutoserviceClientPartyCreate(AutoserviceClientPartyBase):
    pass


class AutoserviceClientPartyUpdate(BaseModel):
    person_type: Optional[PartyPersonType] = None
    legal_name: Optional[str] = Field(default=None, max_length=255)
    address: Optional[str] = None
    inn: Optional[str] = Field(default=None, max_length=12)
    kpp: Optional[str] = Field(default=None, max_length=9)
    ogrn: Optional[str] = Field(default=None, max_length=15)


class AutoserviceClientPartyView(AutoserviceClientPartyBase):
    id: int
    client_id: int
    position: int
    created_at: Optional[datetime] = None

    model_config = {"from_attributes": True}
