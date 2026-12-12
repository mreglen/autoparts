"""Allocate repair order numbers: plain 1, 2, 3… per organization per year."""
from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session

from app.services.autoservice_counters import (
    COUNTER_REPAIR_ORDER,
    next_counter_value,
)


def allocate_repair_order_number(db: Session, organization_id: str) -> str:
    kind = f"{COUNTER_REPAIR_ORDER}:{date.today().year}"
    return str(next_counter_value(db, organization_id, kind))
