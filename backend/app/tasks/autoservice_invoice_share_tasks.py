from __future__ import annotations

import logging
from datetime import datetime, timezone
from pathlib import Path

from app.celery_app import celery_app
from app.db.database import SessionLocal
from app.models.autoservice_invoice_share import AutoserviceInvoiceShare

logger = logging.getLogger(__name__)


def cleanup_expired_invoice_shares(db) -> dict:
    """Удалить просроченные PDF-счета (файлы + строки в БД)."""
    stats = {"expired_rows": 0, "files_removed": 0, "errors": 0}
    try:
        now = datetime.now(timezone.utc)
        rows = (
            db.query(AutoserviceInvoiceShare)
            .filter(AutoserviceInvoiceShare.expires_at < now)
            .all()
        )
        for row in rows:
            stats["expired_rows"] += 1
            try:
                path = Path(row.file_path)
                if path.is_file():
                    path.unlink()
                    stats["files_removed"] += 1
            except Exception as exc:
                stats["errors"] += 1
                logger.warning("Не удалось удалить файл счёта %s: %s", row.file_path, exc)
            db.delete(row)
        db.commit()
        if stats["expired_rows"]:
            logger.info("Invoice shares cleanup: %s", stats)
        return stats
    except Exception as exc:
        db.rollback()
        logger.exception("Invoice shares cleanup failed: %s", exc)
        stats["errors"] += 1
        return stats


@celery_app.task(name="autoservice.cleanup_invoice_shares")
def cleanup_invoice_shares() -> dict:
    db = SessionLocal()
    try:
        return cleanup_expired_invoice_shares(db)
    finally:
        db.close()
