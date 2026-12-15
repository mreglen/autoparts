from __future__ import annotations

import logging

from app.celery_app import celery_app
from app.db.database import SessionLocal
from app.services.invoice_reply_forwarder import process_inbox

logger = logging.getLogger(__name__)


@celery_app.task(name="autoservice.forward_invoice_replies")
def forward_invoice_replies() -> dict:
    db = SessionLocal()
    try:
        result = process_inbox(db)
        if result.get("scanned") or result.get("errors"):
            logger.info("Invoice reply forwarding finished: %s", result)
        return result
    finally:
        db.close()
