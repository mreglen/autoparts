"""Idempotent schema patches for columns added after initial deploy."""
import logging
import uuid
from pathlib import Path

from sqlalchemy import inspect, text

from app.db.database import engine

logger = logging.getLogger(__name__)


def ensure_organization_markup_columns() -> None:
    """Add per-organization new-parts markup columns if missing."""
    inspector = inspect(engine)
    if "organizations" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("organizations")}
    statements = []

    if "new_parts_markup_percent" not in columns:
        statements.append(
            "ALTER TABLE organizations ADD COLUMN new_parts_markup_percent DOUBLE PRECISION"
        )
    if "new_parts_markup_manual" not in columns:
        statements.append(
            "ALTER TABLE organizations ADD COLUMN new_parts_markup_manual BOOLEAN NOT NULL DEFAULT FALSE"
        )
    if "new_parts_markup_tier" not in columns:
        statements.append(
            "ALTER TABLE organizations ADD COLUMN new_parts_markup_tier VARCHAR(16)"
        )
    if "append_marketplace_site_info" not in columns:
        statements.append(
            "ALTER TABLE organizations ADD COLUMN append_marketplace_site_info BOOLEAN NOT NULL DEFAULT FALSE"
        )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        conn.execute(
            text(
                """
                UPDATE organizations o
                SET new_parts_markup_percent = COALESCE(
                    (SELECT s.new_parts_markup_percent FROM site_settings s WHERE s.id = 1 LIMIT 1),
                    15.0
                )
                WHERE o.new_parts_markup_percent IS NULL
                """
            )
        )

    logger.info("Applied organization markup column patches: %s", statements)


def ensure_organizations_autoservice_columns() -> None:
    """Add is_autoservice flag to organizations."""
    inspector = inspect(engine)
    if "organizations" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("organizations")}
    if "is_autoservice" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = "ALTER TABLE organizations ADD COLUMN is_autoservice BOOLEAN NOT NULL DEFAULT FALSE"
    else:
        stmt = "ALTER TABLE organizations ADD COLUMN is_autoservice BOOLEAN NOT NULL DEFAULT 0"

    with engine.begin() as conn:
        conn.execute(text(stmt))
        # Backfill: first org with admin director (legacy autoservice resolution).
        conn.execute(
            text(
                """
                UPDATE organizations o
                SET is_autoservice = TRUE
                WHERE o.id = (
                    SELECT u.organization_id
                    FROM users u
                    WHERE u.is_director = TRUE AND u.is_admin = TRUE
                      AND u.organization_id IS NOT NULL
                    ORDER BY u.organization_id
                    LIMIT 1
                )
                AND NOT EXISTS (
                    SELECT 1 FROM organizations WHERE is_autoservice = TRUE
                )
                """
            )
        )

    logger.info("Applied organizations is_autoservice column patch")


def ensure_organizations_autoservice_paused_columns() -> None:
    """Add autoservice_paused flag to organizations."""
    inspector = inspect(engine)
    if "organizations" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("organizations")}
    if "autoservice_paused" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = (
            "ALTER TABLE organizations ADD COLUMN autoservice_paused BOOLEAN NOT NULL DEFAULT FALSE"
        )
    else:
        stmt = "ALTER TABLE organizations ADD COLUMN autoservice_paused BOOLEAN NOT NULL DEFAULT 0"

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied organizations autoservice_paused column patch")


def ensure_organizations_allow_unpaid_checkout_column() -> None:
    """Add allow_unpaid_checkout flag to organizations."""
    inspector = inspect(engine)
    if "organizations" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("organizations")}
    if "allow_unpaid_checkout" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = (
            "ALTER TABLE organizations ADD COLUMN allow_unpaid_checkout "
            "BOOLEAN NOT NULL DEFAULT FALSE"
        )
    else:
        stmt = (
            "ALTER TABLE organizations ADD COLUMN allow_unpaid_checkout "
            "BOOLEAN NOT NULL DEFAULT 0"
        )

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied organizations allow_unpaid_checkout column patch")


def ensure_organizations_legal_details_columns() -> None:
    """Add legal requisites used on printed documents."""
    inspector = inspect(engine)
    if "organizations" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("organizations")}
    statements = []
    if "legal_name" not in columns:
        statements.append("ALTER TABLE organizations ADD COLUMN legal_name VARCHAR(255)")
    if "legal_address" not in columns:
        statements.append("ALTER TABLE organizations ADD COLUMN legal_address TEXT")
    if "inn" not in columns:
        statements.append("ALTER TABLE organizations ADD COLUMN inn VARCHAR(12)")
    if "kpp" not in columns:
        statements.append("ALTER TABLE organizations ADD COLUMN kpp VARCHAR(9)")
    if "ogrn" not in columns:
        statements.append("ALTER TABLE organizations ADD COLUMN ogrn VARCHAR(15)")
    if "director_name" not in columns:
        statements.append("ALTER TABLE organizations ADD COLUMN director_name VARCHAR(160)")
    if "accountant_name" not in columns:
        statements.append("ALTER TABLE organizations ADD COLUMN accountant_name VARCHAR(160)")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied organizations legal details column patches: %s", statements)


def ensure_site_settings_markup_tiers_columns() -> None:
    """Add buyer and autoservice markup columns to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    statements = []

    if "buyer_new_parts_markup_percent" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE site_settings ADD COLUMN buyer_new_parts_markup_percent "
                "DOUBLE PRECISION NOT NULL DEFAULT 30"
            )
        else:
            statements.append(
                "ALTER TABLE site_settings ADD COLUMN buyer_new_parts_markup_percent "
                "REAL NOT NULL DEFAULT 30"
            )
    if "autoservice_new_parts_markup_percent" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE site_settings ADD COLUMN autoservice_new_parts_markup_percent "
                "DOUBLE PRECISION NOT NULL DEFAULT 7"
            )
        else:
            statements.append(
                "ALTER TABLE site_settings ADD COLUMN autoservice_new_parts_markup_percent "
                "REAL NOT NULL DEFAULT 7"
            )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied site_settings markup tier column patches: %s", statements)


def ensure_site_settings_mobile_app_columns() -> None:
    """Add mobile app version/APK columns to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    statements = []

    for name, ddl_type in (
        ("mobile_min_app_version", "VARCHAR(32)"),
        ("mobile_apk_version", "VARCHAR(32)"),
        ("mobile_apk_url", "VARCHAR(500)"),
        ("mobile_apk_notes", "TEXT"),
        ("mobile_seller_min_app_version", "VARCHAR(32)"),
        ("mobile_seller_apk_version", "VARCHAR(32)"),
        ("mobile_seller_apk_url", "VARCHAR(500)"),
        ("mobile_seller_apk_notes", "TEXT"),
        ("mobile_evak_min_app_version", "VARCHAR(32)"),
        ("mobile_evak_apk_version", "VARCHAR(32)"),
        ("mobile_evak_apk_url", "VARCHAR(500)"),
        ("mobile_evak_apk_notes", "TEXT"),
    ):
        if name not in columns:
            statements.append(f"ALTER TABLE site_settings ADD COLUMN {name} {ddl_type}")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied site_settings mobile app column patches: %s", statements)


def _index_exists(inspector, table_name: str, index_name: str) -> bool:
    return any(index.get("name") == index_name for index in inspector.get_indexes(table_name))


def _fk_exists(inspector, table_name: str, constraint_name: str) -> bool:
    return any(fk.get("name") == constraint_name for fk in inspector.get_foreign_keys(table_name))


def _has_duplicate_avito_sources(conn) -> bool:
    row = conn.execute(
        text(
            """
            SELECT organization_id, avito_order_id, product_id, COUNT(*) AS cnt
            FROM stock_out
            WHERE source_kind = 'avito' AND avito_order_id IS NOT NULL
            GROUP BY organization_id, avito_order_id, product_id
            HAVING COUNT(*) > 1
            LIMIT 1
            """
        )
    ).first()
    return row is not None


def ensure_stock_out_source_columns() -> None:
    """Add source columns used by the unified stock sale flow."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "stock_out" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("stock_out")}
    statements = []

    if "source_kind" not in columns:
        statements.append("ALTER TABLE stock_out ADD COLUMN source_kind VARCHAR(32)")
    if "garage_used_order_item_id" not in columns:
        statements.append("ALTER TABLE stock_out ADD COLUMN garage_used_order_item_id INTEGER")

    dialect_name = engine.dialect.name
    avito_index = "uq_stock_out_avito_source_product"
    garage_index = "uq_stock_out_garage_used_order_item"

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

        conn.execute(
            text(
                """
                UPDATE stock_out
                SET source_kind = CASE
                    WHEN sale_channel = 'avito' OR avito_order_id IS NOT NULL THEN 'avito'
                    WHEN COALESCE(sale_price, 0) > 0 THEN 'warehouse_manual'
                    ELSE 'writeoff'
                END
                WHERE source_kind IS NULL
                """
            )
        )

        inspector = inspect(engine)
        if dialect_name in {"postgresql", "sqlite"}:
            if not _index_exists(inspector, "stock_out", avito_index):
                if _has_duplicate_avito_sources(conn):
                    logger.warning(
                        "Skipped %s because duplicate Avito stock_out rows already exist",
                        avito_index,
                    )
                else:
                    conn.execute(
                        text(
                            f"""
                            CREATE UNIQUE INDEX {avito_index}
                            ON stock_out (organization_id, avito_order_id, product_id)
                            WHERE source_kind = 'avito' AND avito_order_id IS NOT NULL
                            """
                        )
                    )
            if not _index_exists(inspector, "stock_out", garage_index):
                conn.execute(
                    text(
                        f"""
                        CREATE UNIQUE INDEX {garage_index}
                        ON stock_out (garage_used_order_item_id)
                        WHERE garage_used_order_item_id IS NOT NULL
                        """
                    )
                )

        if (
            dialect_name == "postgresql"
            and "garage_used_order_items" in table_names
            and not _fk_exists(inspector, "stock_out", "fk_stock_out_garage_used_order_item")
        ):
            conn.execute(
                text(
                    """
                    ALTER TABLE stock_out
                    ADD CONSTRAINT fk_stock_out_garage_used_order_item
                    FOREIGN KEY (garage_used_order_item_id)
                    REFERENCES garage_used_order_items(id)
                    ON DELETE SET NULL
                    """
                )
            )

    if statements:
        logger.info("Applied stock_out source column patches: %s", statements)


def ensure_garage_used_order_item_fulfillment_columns() -> None:
    """Link marketplace order lines to stock_out after assembled fulfillment."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "garage_used_order_items" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("garage_used_order_items")}
    statements = []

    if "stock_out_id" not in columns:
        statements.append(
            "ALTER TABLE garage_used_order_items ADD COLUMN stock_out_id INTEGER"
        )
    if "fulfilled_at" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE garage_used_order_items ADD COLUMN fulfilled_at TIMESTAMPTZ"
            )
        else:
            statements.append(
                "ALTER TABLE garage_used_order_items ADD COLUMN fulfilled_at DATETIME"
            )

    fk_name = "fk_garage_used_order_item_stock_out"
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

        inspector = inspect(engine)
        if (
            engine.dialect.name == "postgresql"
            and "stock_out" in table_names
            and not _fk_exists(inspector, "garage_used_order_items", fk_name)
        ):
            conn.execute(
                text(
                    f"""
                    ALTER TABLE garage_used_order_items
                    ADD CONSTRAINT {fk_name}
                    FOREIGN KEY (stock_out_id)
                    REFERENCES stock_out(id)
                    ON DELETE SET NULL
                    """
                )
            )

    if statements:
        logger.info(
            "Applied garage_used_order_items fulfillment column patches: %s",
            statements,
        )


def ensure_garage_used_order_item_payment_columns() -> None:
    """Per-line payment fields for marketplace used orders."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "garage_used_order_items" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("garage_used_order_items")}
    statements = []

    if "is_paid" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE garage_used_order_items "
                "ADD COLUMN is_paid BOOLEAN NOT NULL DEFAULT FALSE"
            )
        else:
            statements.append(
                "ALTER TABLE garage_used_order_items "
                "ADD COLUMN is_paid BOOLEAN NOT NULL DEFAULT 0"
            )
    if "payment_method_id" not in columns:
        statements.append(
            "ALTER TABLE garage_used_order_items ADD COLUMN payment_method_id INTEGER"
        )
    if "payment_method_name" not in columns:
        statements.append(
            "ALTER TABLE garage_used_order_items "
            "ADD COLUMN payment_method_name VARCHAR(255)"
        )
    if "paid_at" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE garage_used_order_items ADD COLUMN paid_at TIMESTAMPTZ"
            )
        else:
            statements.append(
                "ALTER TABLE garage_used_order_items ADD COLUMN paid_at DATETIME"
            )

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        if engine.dialect.name == "postgresql":
            conn.execute(
                text(
                    """
                    UPDATE garage_used_order_items AS i
                    SET
                        is_paid = TRUE,
                        payment_method_id = o.payment_method_id,
                        payment_method_name = o.payment_method_name,
                        paid_at = o.paid_at
                    FROM garage_used_orders AS o
                    WHERE i.order_id = o.id
                      AND o.is_paid = TRUE
                      AND i.is_paid = FALSE
                    """
                )
            )
        else:
            conn.execute(
                text(
                    """
                    UPDATE garage_used_order_items
                    SET
                        is_paid = 1,
                        payment_method_id = (
                            SELECT payment_method_id FROM garage_used_orders
                            WHERE garage_used_orders.id = garage_used_order_items.order_id
                        ),
                        payment_method_name = (
                            SELECT payment_method_name FROM garage_used_orders
                            WHERE garage_used_orders.id = garage_used_order_items.order_id
                        ),
                        paid_at = (
                            SELECT paid_at FROM garage_used_orders
                            WHERE garage_used_orders.id = garage_used_order_items.order_id
                        )
                    WHERE order_id IN (
                        SELECT id FROM garage_used_orders WHERE is_paid = 1
                    )
                    AND is_paid = 0
                    """
                )
            )

    if statements:
        logger.info(
            "Applied garage_used_order_items payment column patches: %s",
            statements,
        )


def ensure_avito_order_fulfillment_columns() -> None:
    """Persist warehouse fulfillment status and skip reasons for Avito orders."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "avito_orders_cache" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("avito_orders_cache")}
    statements = []

    if "stock_fulfillment_status" not in columns:
        statements.append(
            "ALTER TABLE avito_orders_cache ADD COLUMN stock_fulfillment_status VARCHAR(20)"
        )
    if "last_skip_reasons" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE avito_orders_cache ADD COLUMN last_skip_reasons JSONB"
            )
        else:
            statements.append(
                "ALTER TABLE avito_orders_cache ADD COLUMN last_skip_reasons JSON"
            )
    if "last_fulfillment_at" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE avito_orders_cache ADD COLUMN last_fulfillment_at TIMESTAMPTZ"
            )
        else:
            statements.append(
                "ALTER TABLE avito_orders_cache ADD COLUMN last_fulfillment_at DATETIME"
            )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied avito_orders_cache fulfillment column patches: %s", statements)


def ensure_event_log_audit_columns() -> None:
    """Extend event_log for audit journal."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "event_log" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("event_log")}
    statements = []

    col_defs = [
        ("organization_id", "VARCHAR(10)"),
        ("category", "VARCHAR(50)"),
        ("summary", "VARCHAR(500)"),
        ("actor_name", "VARCHAR(255)"),
        ("ip_address", "VARCHAR(45)"),
        ("entity_type", "VARCHAR(50)"),
        ("entity_id", "VARCHAR(64)"),
    ]
    for name, col_type in col_defs:
        if name not in columns:
            statements.append(f"ALTER TABLE event_log ADD COLUMN {name} {col_type}")

    if statements:
        with engine.begin() as conn:
            for stmt in statements:
                conn.execute(text(stmt))
        logger.info("Applied event_log audit column patches: %s", statements)

    index_defs = [
        ("ix_event_log_category", "category"),
        ("ix_event_log_organization_id", "organization_id"),
    ]
    with engine.begin() as conn:
        for index_name, col_name in index_defs:
            if not _index_exists(inspector, "event_log", index_name):
                try:
                    conn.execute(
                        text(f"CREATE INDEX IF NOT EXISTS {index_name} ON event_log ({col_name})")
                    )
                except Exception:
                    pass


def ensure_user_public_code() -> None:
    """Add users.public_code column and unique index (values via remigrate script)."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "users" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("users")}
    if "public_code" not in columns:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ADD COLUMN public_code VARCHAR(10)"))

    if not _index_exists(inspector, "users", "ix_users_public_code"):
        try:
            with engine.begin() as conn:
                conn.execute(
                    text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_public_code ON users (public_code)")
                )
        except Exception:
            pass

    logger.info("Applied users.public_code column patch (run remigrate_user_public_codes.py to assign codes)")


def ensure_garage_order_delivery_columns() -> None:
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    statements: list[str] = []
    for table in ("garage_used_orders", "garage_new_orders"):
        if table not in table_names:
            continue
        columns = {col["name"] for col in inspector.get_columns(table)}
        if "delivery_region_id" not in columns:
            statements.append(f"ALTER TABLE {table} ADD COLUMN delivery_region_id INTEGER")
        if "delivery_region_name" not in columns:
            statements.append(f"ALTER TABLE {table} ADD COLUMN delivery_region_name VARCHAR(255)")
    if not statements:
        return
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied garage order delivery column patches: %s", statements)


def ensure_avito_pro_status_columns() -> None:
    """Persist Avito Pro subscription probe results on organization_avito_integration."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "organization_avito_integration" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("organization_avito_integration")}
    statements: list[str] = []

    if "pro_active" not in columns:
        statements.append(
            "ALTER TABLE organization_avito_integration ADD COLUMN pro_active BOOLEAN NOT NULL DEFAULT TRUE"
        )
    if "pro_status_message" not in columns:
        statements.append(
            "ALTER TABLE organization_avito_integration ADD COLUMN pro_status_message TEXT"
        )
    if "pro_status_checked_at" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE organization_avito_integration ADD COLUMN pro_status_checked_at TIMESTAMPTZ"
            )
        else:
            statements.append(
                "ALTER TABLE organization_avito_integration ADD COLUMN pro_status_checked_at DATETIME"
            )
    if "pro_features_json" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "ALTER TABLE organization_avito_integration ADD COLUMN pro_features_json JSONB"
            )
        else:
            statements.append(
                "ALTER TABLE organization_avito_integration ADD COLUMN pro_features_json TEXT"
            )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied Avito Pro status column patches: %s", statements)


def ensure_site_reviews_table() -> None:
    """Create site_reviews table for public testimonials."""
    inspector = inspect(engine)
    if "site_reviews" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE site_reviews (
            id SERIAL PRIMARY KEY,
            user_id INTEGER REFERENCES users(id),
            author_name VARCHAR(120) NOT NULL,
            author_role VARCHAR(80),
            text TEXT NOT NULL,
            rating INTEGER NOT NULL DEFAULT 5,
            source VARCHAR(32) NOT NULL DEFAULT 'platform',
            review_date TIMESTAMPTZ,
            featured BOOLEAN NOT NULL DEFAULT FALSE,
            enabled BOOLEAN NOT NULL DEFAULT TRUE,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE site_reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER REFERENCES users(id),
            author_name VARCHAR(120) NOT NULL,
            author_role VARCHAR(80),
            text TEXT NOT NULL,
            rating INTEGER NOT NULL DEFAULT 5,
            source VARCHAR(32) NOT NULL DEFAULT 'platform',
            review_date DATETIME,
            featured BOOLEAN NOT NULL DEFAULT 0,
            enabled BOOLEAN NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))

    logger.info("Applied site_reviews table patch")


def ensure_site_reviews_user_id_column() -> None:
    """Add user_id to site_reviews for authenticated submissions."""
    inspector = inspect(engine)
    if "site_reviews" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_reviews")}
    if "user_id" in columns:
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE site_reviews ADD COLUMN user_id INTEGER REFERENCES users(id)"))

    logger.info("Applied site_reviews user_id column patch")


def ensure_site_settings_show_site_reviews_column() -> None:
    """Add show_site_reviews toggle to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    if "show_site_reviews" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = "ALTER TABLE site_settings ADD COLUMN show_site_reviews BOOLEAN NOT NULL DEFAULT TRUE"
    else:
        stmt = "ALTER TABLE site_settings ADD COLUMN show_site_reviews BOOLEAN NOT NULL DEFAULT 1"

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied site_settings show_site_reviews column patch")


def ensure_site_settings_show_yandex_badge_column() -> None:
    """Add show_yandex_badge toggle to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    if "show_yandex_badge" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = "ALTER TABLE site_settings ADD COLUMN show_yandex_badge BOOLEAN NOT NULL DEFAULT TRUE"
    else:
        stmt = "ALTER TABLE site_settings ADD COLUMN show_yandex_badge BOOLEAN NOT NULL DEFAULT 1"

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied site_settings show_yandex_badge column patch")


def ensure_site_settings_used_parts_purchase_mode_column() -> None:
    """Add used_parts_purchase_mode to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    if "used_parts_purchase_mode" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = (
            "ALTER TABLE site_settings ADD COLUMN used_parts_purchase_mode "
            "VARCHAR(20) NOT NULL DEFAULT 'both'"
        )
    else:
        stmt = (
            "ALTER TABLE site_settings ADD COLUMN used_parts_purchase_mode "
            "VARCHAR(20) NOT NULL DEFAULT 'both'"
        )

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied site_settings used_parts_purchase_mode column patch")


def ensure_site_settings_round_product_prices_column() -> None:
    """Add round_product_prices toggle to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    if "round_product_prices" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = "ALTER TABLE site_settings ADD COLUMN round_product_prices BOOLEAN NOT NULL DEFAULT FALSE"
    else:
        stmt = "ALTER TABLE site_settings ADD COLUMN round_product_prices BOOLEAN NOT NULL DEFAULT 0"

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied site_settings round_product_prices column patch")


def ensure_site_settings_show_warehouse_inventory_column() -> None:
    """Add show_warehouse_inventory toggle to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    if "show_warehouse_inventory" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = "ALTER TABLE site_settings ADD COLUMN show_warehouse_inventory BOOLEAN NOT NULL DEFAULT FALSE"
    else:
        stmt = "ALTER TABLE site_settings ADD COLUMN show_warehouse_inventory BOOLEAN NOT NULL DEFAULT 0"

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied site_settings show_warehouse_inventory column patch")


def ensure_site_settings_show_autoservice_column() -> None:
    """Add show_autoservice toggle to site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    if "show_autoservice" in columns:
        return

    if engine.dialect.name == "postgresql":
        stmt = "ALTER TABLE site_settings ADD COLUMN show_autoservice BOOLEAN NOT NULL DEFAULT FALSE"
    else:
        stmt = "ALTER TABLE site_settings ADD COLUMN show_autoservice BOOLEAN NOT NULL DEFAULT 0"

    with engine.begin() as conn:
        conn.execute(text(stmt))

    logger.info("Applied site_settings show_autoservice column patch")


def ensure_group_chat_columns() -> None:
    """Add group chat columns to chats and create chat_participants table."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "chats" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("chats")}
    statements = []

    if "chat_type" not in columns:
        statements.append(
            "ALTER TABLE chats ADD COLUMN chat_type VARCHAR(20) NOT NULL DEFAULT 'direct'"
        )
    if "organization_id" not in columns:
        statements.append(
            "ALTER TABLE chats ADD COLUMN organization_id VARCHAR(10) REFERENCES organizations(id)"
        )
    if "title" not in columns:
        statements.append("ALTER TABLE chats ADD COLUMN title VARCHAR(255)")

    dialect = engine.dialect.name
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

        if dialect == "postgresql":
            conn.execute(text("ALTER TABLE chats ALTER COLUMN buyer_id DROP NOT NULL"))
            conn.execute(text("ALTER TABLE chats ALTER COLUMN seller_id DROP NOT NULL"))
        elif dialect == "sqlite":
            # SQLite cannot drop NOT NULL in-place; create_all handles new installs.
            pass

        inspector = inspect(engine)
        if "chat_participants" not in inspector.get_table_names():
            if dialect == "postgresql":
                conn.execute(
                    text(
                        """
                        CREATE TABLE chat_participants (
                            id SERIAL PRIMARY KEY,
                            chat_id INTEGER NOT NULL REFERENCES chats(id),
                            user_id INTEGER NOT NULL REFERENCES users(id),
                            joined_at TIMESTAMPTZ DEFAULT NOW(),
                            CONSTRAINT uq_chat_participant UNIQUE (chat_id, user_id)
                        )
                        """
                    )
                )
                conn.execute(
                    text("CREATE INDEX IF NOT EXISTS ix_chat_participants_user_id ON chat_participants (user_id)")
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE chat_participants (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            chat_id INTEGER NOT NULL REFERENCES chats(id),
                            user_id INTEGER NOT NULL REFERENCES users(id),
                            joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                            UNIQUE (chat_id, user_id)
                        )
                        """
                    )
                )
                conn.execute(
                    text("CREATE INDEX IF NOT EXISTS ix_chat_participants_user_id ON chat_participants (user_id)")
                )

    if statements:
        logger.info("Applied group chat column patches: %s", statements)
    else:
        logger.info("Group chat schema already up to date")


def ensure_chat_created_by_column() -> None:
    """Колонка создателя для пользовательских групповых чатов."""
    inspector = inspect(engine)
    if "chats" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("chats")}
    if "created_by_id" in columns:
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE chats ADD COLUMN created_by_id INTEGER REFERENCES users(id)"))
    logger.info("Applied chats.created_by_id column patch")


def ensure_chat_autoservice_client_column() -> None:
    """Привязка чата клиент↔автосервис к карточке AutoserviceClient."""
    inspector = inspect(engine)
    if "chats" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("chats")}
    if "autoservice_client_id" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE chats ADD COLUMN autoservice_client_id INTEGER "
                "REFERENCES autoservice_clients(id)"
            )
        )
    logger.info("Applied chats.autoservice_client_id column patch")


def ensure_chat_autoservice_context_columns() -> None:
    """Контекст autoservice-чата: привязка к записи на осмотр или заказ-наряду."""
    inspector = inspect(engine)
    if "chats" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("chats")}
    statements = []
    if "autoservice_booking_id" not in columns:
        statements.append(
            "ALTER TABLE chats ADD COLUMN autoservice_booking_id INTEGER "
            "REFERENCES inspection_bookings(id)"
        )
    if "autoservice_repair_order_id" not in columns:
        statements.append(
            "ALTER TABLE chats ADD COLUMN autoservice_repair_order_id INTEGER "
            "REFERENCES repair_orders(id)"
        )
    if not statements:
        return
    with engine.begin() as conn:
        for statement in statements:
            conn.execute(text(statement))
    logger.info("Applied chats autoservice context column patches: %s", statements)


def ensure_chat_message_reads_table() -> None:
    """Таблица персональных прочтений сообщений (unread/read receipts per user)."""
    inspector = inspect(engine)
    tables = inspector.get_table_names()
    if "chat_message_reads" in tables or "messages" not in tables:
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE chat_message_reads (
            message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id),
            read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (message_id, user_id)
        )
        """
        backfill = """
        INSERT INTO chat_message_reads (message_id, user_id, read_at)
        SELECT m.id, v.uid, m.created_at
        FROM messages m
        JOIN chats c ON c.id = m.chat_id
        JOIN (
            SELECT chat_id, user_id FROM chat_participants
            UNION ALL
            SELECT c2.id, c2.buyer_id FROM chats c2 WHERE c2.buyer_id IS NOT NULL
            UNION ALL
            SELECT c3.id, c3.seller_id FROM chats c3 WHERE c3.seller_id IS NOT NULL
        ) v ON v.chat_id = c.id
        WHERE m.is_read = TRUE AND v.user_id <> m.sender_id
        ON CONFLICT DO NOTHING
        """
    else:
        ddl = """
        CREATE TABLE chat_message_reads (
            message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id),
            read_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (message_id, user_id)
        )
        """
        backfill = """
        INSERT OR IGNORE INTO chat_message_reads (message_id, user_id, read_at)
        SELECT m.id, v.uid, m.created_at
        FROM messages m
        JOIN chats c ON c.id = m.chat_id
        JOIN (
            SELECT chat_id, user_id FROM chat_participants
            UNION ALL
            SELECT c2.id, c2.buyer_id AS user_id FROM chats c2 WHERE c2.buyer_id IS NOT NULL
            UNION ALL
            SELECT c3.id, c3.seller_id AS user_id FROM chats c3 WHERE c3.seller_id IS NOT NULL
        ) v ON v.chat_id = c.id
        WHERE m.is_read = 1 AND v.user_id <> m.sender_id
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))
        try:
            conn.execute(text(backfill))
        except Exception:
            logger.exception("chat_message_reads backfill failed")
    logger.info("Applied chat_message_reads table patch")


def ensure_seo_product_url_exports_table() -> None:
    """Table tracking product URLs already included in daily SEO export batches."""
    inspector = inspect(engine)
    if "seo_product_url_exports" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_product_url_exports (
                        id SERIAL PRIMARY KEY,
                        product_id INTEGER NOT NULL REFERENCES products(id),
                        export_date DATE NOT NULL,
                        exported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        CONSTRAINT uq_seo_product_url_exports_product_id UNIQUE (product_id)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_product_url_exports_export_date "
                    "ON seo_product_url_exports (export_date)"
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_product_url_exports (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        product_id INTEGER NOT NULL REFERENCES products(id),
                        export_date DATE NOT NULL,
                        exported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        UNIQUE (product_id)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_product_url_exports_export_date "
                    "ON seo_product_url_exports (export_date)"
                )
            )

    logger.info("Created seo_product_url_exports table")


def ensure_seo_new_part_url_exports_table() -> None:
    """Table tracking Rossko SEO card URLs in daily SEO export batches."""
    inspector = inspect(engine)
    if "seo_new_part_url_exports" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_new_part_url_exports (
                        id SERIAL PRIMARY KEY,
                        card_id INTEGER NOT NULL REFERENCES new_parts_seo_cards(id),
                        export_date DATE NOT NULL,
                        exported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        CONSTRAINT uq_seo_new_part_url_exports_card_id UNIQUE (card_id)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_new_part_url_exports_export_date "
                    "ON seo_new_part_url_exports (export_date)"
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_new_part_url_exports (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        card_id INTEGER NOT NULL REFERENCES new_parts_seo_cards(id),
                        export_date DATE NOT NULL,
                        exported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        UNIQUE (card_id)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_new_part_url_exports_export_date "
                    "ON seo_new_part_url_exports (export_date)"
                )
            )

    logger.info("Created seo_new_part_url_exports table")


def ensure_autoservice_expenses_table() -> None:
    """Create autoservice_expenses table for expense tracking."""
    inspector = inspect(engine)
    if "autoservice_expenses" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE autoservice_expenses (
                        id SERIAL PRIMARY KEY,
                        organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                        type VARCHAR(32) NOT NULL,
                        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
                        expense_date DATE NOT NULL,
                        description VARCHAR(255),
                        employee_id INTEGER REFERENCES autoservice_service_employees(id) ON DELETE SET NULL,
                        created_by_user_id INTEGER NOT NULL REFERENCES users(id),
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
                        deleted_at TIMESTAMPTZ,
                        deleted_by_user_id INTEGER REFERENCES users(id)
                    )
                    """
                )
            )
            conn.execute(
                text("CREATE INDEX ix_autoservice_expenses_organization_id ON autoservice_expenses (organization_id)")
            )
            conn.execute(
                text("CREATE INDEX ix_autoservice_expenses_employee_id ON autoservice_expenses (employee_id)")
            )
            conn.execute(
                text("CREATE INDEX ix_autoservice_expenses_expense_date ON autoservice_expenses (expense_date)")
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE autoservice_expenses (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                        type VARCHAR(32) NOT NULL,
                        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
                        expense_date DATE NOT NULL,
                        description VARCHAR(255),
                        employee_id INTEGER REFERENCES autoservice_service_employees(id),
                        created_by_user_id INTEGER NOT NULL REFERENCES users(id),
                        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        is_deleted BOOLEAN NOT NULL DEFAULT 0,
                        deleted_at DATETIME,
                        deleted_by_user_id INTEGER REFERENCES users(id)
                    )
                    """
                )
            )
            conn.execute(
                text("CREATE INDEX ix_autoservice_expenses_organization_id ON autoservice_expenses (organization_id)")
            )
            conn.execute(
                text("CREATE INDEX ix_autoservice_expenses_employee_id ON autoservice_expenses (employee_id)")
            )
            conn.execute(
                text("CREATE INDEX ix_autoservice_expenses_expense_date ON autoservice_expenses (expense_date)")
            )

    logger.info("Created autoservice_expenses table")


def ensure_autoservice_expenses_article_column() -> None:
    """Link autoservice expenses to expense articles."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "autoservice_expenses" not in tables or "autoservice_expense_articles" not in tables:
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_expenses")}
    if "article_id" in columns:
        return
    article_ref = (
        "INTEGER REFERENCES autoservice_expense_articles(id) ON DELETE SET NULL"
        if engine.dialect.name == "postgresql"
        else "INTEGER REFERENCES autoservice_expense_articles(id)"
    )
    with engine.begin() as conn:
        conn.execute(text(f"ALTER TABLE autoservice_expenses ADD COLUMN article_id {article_ref}"))
        conn.execute(
            text("CREATE INDEX IF NOT EXISTS ix_autoservice_expenses_article_id ON autoservice_expenses (article_id)")
        )
    logger.info("Applied autoservice_expenses article_id column patch")


def ensure_seo_sitemap_cache_table() -> None:
    """Table storing cached product sitemap XML."""
    inspector = inspect(engine)
    if "seo_sitemap_cache" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_sitemap_cache (
                        id SERIAL PRIMARY KEY,
                        cache_key VARCHAR(32) NOT NULL,
                        xml_content TEXT NOT NULL,
                        url_count INTEGER NOT NULL DEFAULT 0,
                        generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        CONSTRAINT uq_seo_sitemap_cache_cache_key UNIQUE (cache_key)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_sitemap_cache_cache_key "
                    "ON seo_sitemap_cache (cache_key)"
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_sitemap_cache (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        cache_key VARCHAR(32) NOT NULL UNIQUE,
                        xml_content TEXT NOT NULL,
                        url_count INTEGER NOT NULL DEFAULT 0,
                        generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_sitemap_cache_cache_key "
                    "ON seo_sitemap_cache (cache_key)"
                )
            )

    logger.info("Created seo_sitemap_cache table")


def ensure_new_parts_seo_sync_log_table() -> None:
    """Log of product-pair → Rossko SEO card sync attempts."""
    inspector = inspect(engine)
    if "new_parts_seo_sync_log" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE new_parts_seo_sync_log (
                        id SERIAL PRIMARY KEY,
                        lookup_key VARCHAR(255) NOT NULL,
                        lookup_brand VARCHAR(120) NOT NULL,
                        lookup_article VARCHAR(120) NOT NULL,
                        rossko_brand VARCHAR(120),
                        rossko_article VARCHAR(120),
                        seo_card_id INTEGER REFERENCES new_parts_seo_cards(id),
                        status VARCHAR(32) NOT NULL,
                        error_message TEXT,
                        checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        next_retry_at TIMESTAMPTZ,
                        CONSTRAINT uq_new_parts_seo_sync_log_lookup_key UNIQUE (lookup_key)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_new_parts_seo_sync_log_status "
                    "ON new_parts_seo_sync_log (status)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_new_parts_seo_sync_log_checked_at "
                    "ON new_parts_seo_sync_log (checked_at)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_new_parts_seo_sync_log_next_retry_at "
                    "ON new_parts_seo_sync_log (next_retry_at)"
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE new_parts_seo_sync_log (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        lookup_key VARCHAR(255) NOT NULL UNIQUE,
                        lookup_brand VARCHAR(120) NOT NULL,
                        lookup_article VARCHAR(120) NOT NULL,
                        rossko_brand VARCHAR(120),
                        rossko_article VARCHAR(120),
                        seo_card_id INTEGER REFERENCES new_parts_seo_cards(id),
                        status VARCHAR(32) NOT NULL,
                        error_message TEXT,
                        checked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        next_retry_at TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_new_parts_seo_sync_log_status "
                    "ON new_parts_seo_sync_log (status)"
                )
            )

    logger.info("Created new_parts_seo_sync_log table")


def ensure_seo_sync_pending_candidates_table() -> None:
    inspector = inspect(engine)
    if "seo_sync_pending_candidates" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_sync_pending_candidates (
                        lookup_key VARCHAR(255) PRIMARY KEY,
                        brand VARCHAR(120) NOT NULL,
                        article VARCHAR(120) NOT NULL,
                        source VARCHAR(32) NOT NULL DEFAULT 'cross',
                        priority INTEGER NOT NULL DEFAULT 100,
                        discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_sync_pending_candidates_source "
                    "ON seo_sync_pending_candidates (source)"
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_sync_pending_candidates (
                        lookup_key VARCHAR(255) PRIMARY KEY,
                        brand VARCHAR(120) NOT NULL,
                        article VARCHAR(120) NOT NULL,
                        source VARCHAR(32) NOT NULL DEFAULT 'cross',
                        priority INTEGER NOT NULL DEFAULT 100,
                        discovered_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
    logger.info("Created seo_sync_pending_candidates table")


def ensure_seo_rossko_seed_queue_table() -> None:
    inspector = inspect(engine)
    if "seo_rossko_seed_queue" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_rossko_seed_queue (
                        lookup_key VARCHAR(255) PRIMARY KEY,
                        brand VARCHAR(120) NOT NULL,
                        article VARCHAR(120) NOT NULL,
                        source VARCHAR(32) NOT NULL DEFAULT 'product',
                        status VARCHAR(32) NOT NULL DEFAULT 'pending',
                        priority INTEGER NOT NULL DEFAULT 100,
                        rossko_payload_json TEXT,
                        rossko_checked_at TIMESTAMPTZ,
                        next_retry_at TIMESTAMPTZ,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_rossko_seed_queue_status "
                    "ON seo_rossko_seed_queue (status)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_seo_rossko_seed_queue_source "
                    "ON seo_rossko_seed_queue (source)"
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_rossko_seed_queue (
                        lookup_key VARCHAR(255) PRIMARY KEY,
                        brand VARCHAR(120) NOT NULL,
                        article VARCHAR(120) NOT NULL,
                        source VARCHAR(32) NOT NULL DEFAULT 'product',
                        status VARCHAR(32) NOT NULL DEFAULT 'pending',
                        priority INTEGER NOT NULL DEFAULT 100,
                        rossko_payload_json TEXT,
                        rossko_checked_at TIMESTAMP,
                        next_retry_at TIMESTAMP,
                        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
    logger.info("Created seo_rossko_seed_queue table")


def ensure_seo_sync_daily_counters_table() -> None:
    inspector = inspect(engine)
    if "seo_sync_daily_counters" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_sync_daily_counters (
                        stat_date DATE PRIMARY KEY,
                        cross_recurse_calls INTEGER NOT NULL DEFAULT 0,
                        precheck_calls INTEGER NOT NULL DEFAULT 0
                    )
                    """
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_sync_daily_counters (
                        stat_date DATE PRIMARY KEY,
                        cross_recurse_calls INTEGER NOT NULL DEFAULT 0,
                        precheck_calls INTEGER NOT NULL DEFAULT 0
                    )
                    """
                )
            )
    logger.info("Created seo_sync_daily_counters table")


def ensure_seo_sync_daily_counters_created_by_source_column() -> None:
    inspector = inspect(engine)
    if "seo_sync_daily_counters" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("seo_sync_daily_counters")}
    if "created_by_source_json" in columns:
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text("ALTER TABLE seo_sync_daily_counters ADD COLUMN created_by_source_json TEXT")
            )
        else:
            conn.execute(
                text("ALTER TABLE seo_sync_daily_counters ADD COLUMN created_by_source_json TEXT")
            )
    logger.info("Applied seo_sync_daily_counters.created_by_source_json column patch")


def ensure_seo_pipeline_state_table() -> None:
    inspector = inspect(engine)
    if "seo_pipeline_state" in inspector.get_table_names():
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_pipeline_state (
                        id INTEGER PRIMARY KEY DEFAULT 1,
                        tecdoc_direct_cursor INTEGER NOT NULL DEFAULT 0,
                        tecdoc_cross_cursor INTEGER NOT NULL DEFAULT 0
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    INSERT INTO seo_pipeline_state (id, tecdoc_direct_cursor, tecdoc_cross_cursor)
                    VALUES (1, 0, 0)
                    ON CONFLICT (id) DO NOTHING
                    """
                )
            )
        else:
            conn.execute(
                text(
                    """
                    CREATE TABLE seo_pipeline_state (
                        id INTEGER PRIMARY KEY,
                        tecdoc_direct_cursor INTEGER NOT NULL DEFAULT 0,
                        tecdoc_cross_cursor INTEGER NOT NULL DEFAULT 0
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    INSERT OR IGNORE INTO seo_pipeline_state (id, tecdoc_direct_cursor, tecdoc_cross_cursor)
                    VALUES (1, 0, 0)
                    """
                )
            )
    logger.info("Created seo_pipeline_state table")


def ensure_user_avatar_column() -> None:
    """Add avatar_url column to users if missing."""
    inspector = inspect(engine)
    if "users" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("users")}
    if "avatar_url" in columns:
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE users ADD COLUMN avatar_url VARCHAR(512)"))

    logger.info("Applied users.avatar_url column patch")


def ensure_user_notification_preference_columns() -> None:
    """Add notification preference columns to users if missing."""
    inspector = inspect(engine)
    if "users" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("users")}
    patches: list[str] = []
    if "notify_push_enabled" not in columns:
        patches.append("ALTER TABLE users ADD COLUMN notify_push_enabled BOOLEAN NOT NULL DEFAULT TRUE")
    if "notify_email_enabled" not in columns:
        patches.append("ALTER TABLE users ADD COLUMN notify_email_enabled BOOLEAN NOT NULL DEFAULT TRUE")

    if not patches:
        return

    with engine.begin() as conn:
        for stmt in patches:
            conn.execute(text(stmt))

    logger.info("Applied users notification preference columns patch")


def ensure_user_notification_prefs_column() -> None:
    """Add per-category notification_prefs JSONB column and migrate legacy toggles."""
    inspector = inspect(engine)
    if "users" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("users")}
    default_json = (
        '{"orders":{"push":true,"email":true},'
        '"messages":{"push":true,"email":true},'
        '"search":{"push":true,"email":true},'
        '"other":{"push":true,"email":true}}'
    )

    with engine.begin() as conn:
        if "notification_prefs" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE users ADD COLUMN notification_prefs JSONB "
                    "NOT NULL DEFAULT CAST(:default_json AS jsonb)"
                ),
                {"default_json": default_json},
            )
            logger.info("Added users.notification_prefs column")

        conn.execute(
            text(
                """
                UPDATE users
                SET notification_prefs = jsonb_build_object(
                    'orders', jsonb_build_object(
                        'push', COALESCE(notify_push_enabled, TRUE),
                        'email', COALESCE(notify_email_enabled, TRUE)
                    ),
                    'messages', jsonb_build_object(
                        'push', COALESCE(notify_push_enabled, TRUE),
                        'email', COALESCE(notify_email_enabled, TRUE)
                    ),
                    'search', jsonb_build_object(
                        'push', COALESCE(notify_push_enabled, TRUE),
                        'email', COALESCE(notify_email_enabled, TRUE)
                    ),
                    'other', jsonb_build_object(
                        'push', COALESCE(notify_push_enabled, TRUE),
                        'email', COALESCE(notify_email_enabled, TRUE)
                    )
                )
                WHERE notification_prefs IS NULL
                   OR notification_prefs = '{}'::jsonb
                """
            )
        )

    logger.info("Applied users notification_prefs migration patch")


def ensure_product_photo_thumb_url_column() -> None:
    """Add thumb_url column to product_photos if missing."""
    inspector = inspect(engine)
    if "product_photos" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("product_photos")}
    if "thumb_url" in columns:
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE product_photos ADD COLUMN thumb_url TEXT"))

    logger.info("Applied product_photos.thumb_url column patch")


def ensure_rossko_settings_table() -> None:
    """Create rossko_settings table and default row id=1."""
    inspector = inspect(engine)
    if "rossko_settings" not in inspector.get_table_names():
        if engine.dialect.name == "postgresql":
            ddl = """
            CREATE TABLE rossko_settings (
                id INTEGER PRIMARY KEY,
                delivery_id VARCHAR(64),
                address_id VARCHAR(64),
                payment_id INTEGER,
                requisite_id INTEGER,
                contact_name VARCHAR(255) NOT NULL DEFAULT '',
                contact_phone VARCHAR(50) NOT NULL DEFAULT '',
                default_comment TEXT,
                delivery_parts BOOLEAN NOT NULL DEFAULT FALSE,
                delivery_name VARCHAR(255),
                address_label VARCHAR(512),
                payment_name VARCHAR(255),
                requisite_name VARCHAR(255),
                is_pickup BOOLEAN,
                requires_address BOOLEAN,
                requires_requisite BOOLEAN,
                updated_at TIMESTAMPTZ DEFAULT NOW(),
                updated_by_user_id INTEGER REFERENCES users(id)
            )
            """
        else:
            ddl = """
            CREATE TABLE rossko_settings (
                id INTEGER PRIMARY KEY,
                delivery_id VARCHAR(64),
                address_id VARCHAR(64),
                payment_id INTEGER,
                requisite_id INTEGER,
                contact_name VARCHAR(255) NOT NULL DEFAULT '',
                contact_phone VARCHAR(50) NOT NULL DEFAULT '',
                default_comment TEXT,
                delivery_parts BOOLEAN NOT NULL DEFAULT 0,
                delivery_name VARCHAR(255),
                address_label VARCHAR(512),
                payment_name VARCHAR(255),
                requisite_name VARCHAR(255),
                is_pickup BOOLEAN,
                requires_address BOOLEAN,
                requires_requisite BOOLEAN,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_by_user_id INTEGER REFERENCES users(id)
            )
            """
        with engine.begin() as conn:
            conn.execute(text(ddl))
        logger.info("Created rossko_settings table")

    _seed_default_row()


def _rossko_settings_seed_sql() -> str:
    if engine.dialect.name == "postgresql":
        return """
            INSERT INTO rossko_settings (
                id, contact_name, contact_phone, delivery_parts
            )
            SELECT 1, '', '', FALSE
            WHERE NOT EXISTS (SELECT 1 FROM rossko_settings WHERE id = 1)
        """
    return """
        INSERT INTO rossko_settings (
            id, contact_name, contact_phone, delivery_parts
        )
        SELECT 1, '', '', 0
        WHERE NOT EXISTS (SELECT 1 FROM rossko_settings WHERE id = 1)
    """


def _seed_default_row() -> None:
    with engine.begin() as conn:
        conn.execute(text(_rossko_settings_seed_sql()))


def ensure_rossko_settings_row_defaults() -> None:
    """Fix NULLs in default row and add DB defaults if table was created via create_all."""
    inspector = inspect(engine)
    if "rossko_settings" not in inspector.get_table_names():
        return

    columns = {col["name"]: col for col in inspector.get_columns("rossko_settings")}
    statements: list[str] = []

    if "contact_name" in columns:
        statements.append(
            "UPDATE rossko_settings SET contact_name = '' "
            "WHERE id = 1 AND contact_name IS NULL"
        )
    if "contact_phone" in columns:
        statements.append(
            "UPDATE rossko_settings SET contact_phone = '' "
            "WHERE id = 1 AND contact_phone IS NULL"
        )
    if "delivery_parts" in columns:
        if engine.dialect.name == "postgresql":
            statements.append(
                "UPDATE rossko_settings SET delivery_parts = FALSE "
                "WHERE id = 1 AND delivery_parts IS NULL"
            )
        else:
            statements.append(
                "UPDATE rossko_settings SET delivery_parts = 0 "
                "WHERE id = 1 AND delivery_parts IS NULL"
            )

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        conn.execute(text(_rossko_settings_seed_sql()))

    logger.info("Applied rossko_settings row defaults patch")


def ensure_rossko_settings_api_key_columns() -> None:
    """Add encrypted Rossko API key columns to rossko_settings."""
    inspector = inspect(engine)
    if "rossko_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("rossko_settings")}
    statements: list[str] = []
    if "key1_encrypted" not in columns:
        statements.append("ALTER TABLE rossko_settings ADD COLUMN key1_encrypted TEXT")
    if "key2_encrypted" not in columns:
        statements.append("ALTER TABLE rossko_settings ADD COLUMN key2_encrypted TEXT")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied rossko_settings API key columns patch")


def ensure_rossko_settings_warehouse_columns() -> None:
    """Add allowed/known Rossko warehouse columns to rossko_settings."""
    inspector = inspect(engine)
    if "rossko_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("rossko_settings")}
    statements: list[str] = []
    if "allowed_stock_ids" not in columns:
        statements.append("ALTER TABLE rossko_settings ADD COLUMN allowed_stock_ids TEXT")
    if "known_stocks_json" not in columns:
        statements.append("ALTER TABLE rossko_settings ADD COLUMN known_stocks_json TEXT")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied rossko_settings warehouse columns patch")


def ensure_garage_new_order_rossko_columns() -> None:
    """Add Rossko order linkage columns to garage_new_orders."""
    inspector = inspect(engine)
    if "garage_new_orders" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("garage_new_orders")}
    statements: list[str] = []
    if "rossko_order_id" not in columns:
        statements.append("ALTER TABLE garage_new_orders ADD COLUMN rossko_order_id VARCHAR(64)")
    if "rossko_response_raw" not in columns:
        col_type = "TEXT" if engine.dialect.name == "postgresql" else "TEXT"
        statements.append(f"ALTER TABLE garage_new_orders ADD COLUMN rossko_response_raw {col_type}")

    if not statements:
        return
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied garage_new_orders Rossko column patches: %s", statements)


def ensure_garage_new_order_item_seo_card_column() -> None:
    """Ссылка на SEO-карточку новой запчасти в позиции заказа."""
    inspector = inspect(engine)
    if "garage_new_order_items" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("garage_new_order_items")}
    if "seo_card_id" in columns:
        return

    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE garage_new_order_items "
                "ADD COLUMN seo_card_id INTEGER REFERENCES new_parts_seo_cards(id)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_garage_new_order_items_seo_card_id "
                "ON garage_new_order_items (seo_card_id)"
            )
        )
    logger.info("Applied garage_new_order_items.seo_card_id column patch")


def ensure_garage_new_order_user_id_column() -> None:
    """Add user_id column to garage_new_orders for buyer linkage."""
    inspector = inspect(engine)
    if "garage_new_orders" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("garage_new_orders")}
    if "user_id" in columns:
        return

    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            conn.execute(
                text(
                    "ALTER TABLE garage_new_orders "
                    "ADD COLUMN user_id INTEGER REFERENCES users(id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_garage_new_orders_user_id "
                    "ON garage_new_orders (user_id)"
                )
            )
        else:
            conn.execute(text("ALTER TABLE garage_new_orders ADD COLUMN user_id INTEGER"))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_garage_new_orders_user_id "
                    "ON garage_new_orders (user_id)"
                )
            )

    logger.info("Applied garage_new_orders.user_id column patch")


def ensure_garage_used_order_user_id_column() -> None:
    """Add user_id column to garage_used_orders for buyer linkage."""
    inspector = inspect(engine)
    if "garage_used_orders" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("garage_used_orders")}
    if "user_id" in columns:
        return

    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            conn.execute(
                text(
                    "ALTER TABLE garage_used_orders "
                    "ADD COLUMN user_id INTEGER REFERENCES users(id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_garage_used_orders_user_id "
                    "ON garage_used_orders (user_id)"
                )
            )
        else:
            conn.execute(text("ALTER TABLE garage_used_orders ADD COLUMN user_id INTEGER"))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_garage_used_orders_user_id "
                    "ON garage_used_orders (user_id)"
                )
            )

    logger.info("Applied garage_used_orders.user_id column patch")


def ensure_garage_used_order_buyer_comment_column() -> None:
    """Add buyer_comment column to garage_used_orders."""
    inspector = inspect(engine)
    if "garage_used_orders" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("garage_used_orders")}
    if "buyer_comment" in columns:
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE garage_used_orders ADD COLUMN buyer_comment TEXT"))

    logger.info("Applied garage_used_orders.buyer_comment column patch")


def ensure_cart_max_quantity_columns() -> None:
    """Add max_quantity to new-parts cart tables for stock limits."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    statements: list[str] = []

    for table in ("new_parts_cart", "guest_new_parts_cart"):
        if table not in table_names:
            continue
        columns = {col["name"] for col in inspector.get_columns(table)}
        if "max_quantity" not in columns:
            statements.append(f"ALTER TABLE {table} ADD COLUMN max_quantity INTEGER")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied cart max_quantity column patches: %s", statements)


def ensure_cart_purchase_price_columns() -> None:
    """Add purchase_price to new-parts cart tables for client markup display."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    statements: list[str] = []

    for table in ("new_parts_cart", "guest_new_parts_cart"):
        if table not in table_names:
            continue
        columns = {col["name"] for col in inspector.get_columns(table)}
        if "purchase_price" not in columns:
            if engine.dialect.name == "postgresql":
                statements.append(f"ALTER TABLE {table} ADD COLUMN purchase_price DOUBLE PRECISION")
            else:
                statements.append(f"ALTER TABLE {table} ADD COLUMN purchase_price NUMERIC(12, 2)")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied cart purchase_price column patches: %s", statements)


def ensure_new_parts_basket_tables() -> None:
    """Create named new-parts basket tables and backfill existing cart items."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    dialect = engine.dialect.name

    with engine.begin() as conn:
        if "new_parts_baskets" not in table_names:
            if dialect == "postgresql":
                conn.execute(
                    text(
                        """
                        CREATE TABLE new_parts_baskets (
                            id SERIAL PRIMARY KEY,
                            cart_id INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
                            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                            name VARCHAR(100) NOT NULL,
                            is_default BOOLEAN NOT NULL DEFAULT FALSE,
                            sort_order INTEGER NOT NULL DEFAULT 0,
                            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
                            updated_at TIMESTAMP WITH TIME ZONE
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE new_parts_baskets (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            cart_id INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
                            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                            name VARCHAR(100) NOT NULL,
                            is_default BOOLEAN NOT NULL DEFAULT 0,
                            sort_order INTEGER NOT NULL DEFAULT 0,
                            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                            updated_at TIMESTAMP
                        )
                        """
                    )
                )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_new_parts_baskets_cart_id "
                    "ON new_parts_baskets (cart_id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_new_parts_baskets_user_id "
                    "ON new_parts_baskets (user_id)"
                )
            )

        if "guest_new_parts_baskets" not in table_names:
            if dialect == "postgresql":
                conn.execute(
                    text(
                        """
                        CREATE TABLE guest_new_parts_baskets (
                            id SERIAL PRIMARY KEY,
                            guest_cart_id INTEGER NOT NULL REFERENCES guest_carts(id) ON DELETE CASCADE,
                            name VARCHAR(100) NOT NULL,
                            is_default BOOLEAN NOT NULL DEFAULT FALSE,
                            sort_order INTEGER NOT NULL DEFAULT 0,
                            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
                            updated_at TIMESTAMP WITH TIME ZONE
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE guest_new_parts_baskets (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            guest_cart_id INTEGER NOT NULL REFERENCES guest_carts(id) ON DELETE CASCADE,
                            name VARCHAR(100) NOT NULL,
                            is_default BOOLEAN NOT NULL DEFAULT 0,
                            sort_order INTEGER NOT NULL DEFAULT 0,
                            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                            updated_at TIMESTAMP
                        )
                        """
                    )
                )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_guest_new_parts_baskets_guest_cart_id "
                    "ON guest_new_parts_baskets (guest_cart_id)"
                )
            )

        inspector = inspect(engine)
        table_names = set(inspector.get_table_names())

        if "new_parts_cart" in table_names:
            columns = {col["name"] for col in inspector.get_columns("new_parts_cart")}
            if "basket_id" not in columns:
                conn.execute(text("ALTER TABLE new_parts_cart ADD COLUMN basket_id INTEGER"))
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_new_parts_cart_basket_id "
                        "ON new_parts_cart (basket_id)"
                    )
                )

        if "guest_new_parts_cart" in table_names:
            columns = {col["name"] for col in inspector.get_columns("guest_new_parts_cart")}
            if "basket_id" not in columns:
                conn.execute(text("ALTER TABLE guest_new_parts_cart ADD COLUMN basket_id INTEGER"))
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_guest_new_parts_cart_basket_id "
                        "ON guest_new_parts_cart (basket_id)"
                    )
                )

        if "carts" in table_names and "new_parts_baskets" in table_names:
            carts = conn.execute(text("SELECT id, user_id FROM carts")).fetchall()
            for cart_id, user_id in carts:
                default_row = conn.execute(
                    text(
                        """
                        SELECT id FROM new_parts_baskets
                        WHERE cart_id = :cart_id AND user_id = :user_id AND is_default = TRUE
                        LIMIT 1
                        """
                    ),
                    {"cart_id": cart_id, "user_id": user_id},
                ).first()
                if not default_row:
                    default_row = conn.execute(
                        text(
                            """
                            SELECT id FROM new_parts_baskets
                            WHERE cart_id = :cart_id AND user_id = :user_id
                            ORDER BY id ASC
                            LIMIT 1
                            """
                        ),
                        {"cart_id": cart_id, "user_id": user_id},
                    ).first()
                if not default_row:
                    conn.execute(
                        text(
                            """
                            INSERT INTO new_parts_baskets (cart_id, user_id, name, is_default, sort_order)
                            VALUES (:cart_id, :user_id, 'Новые запчасти', TRUE, 0)
                            """
                        ),
                        {"cart_id": cart_id, "user_id": user_id},
                    )
                    default_row = conn.execute(
                        text(
                            """
                            SELECT id FROM new_parts_baskets
                            WHERE cart_id = :cart_id AND user_id = :user_id AND is_default = TRUE
                            LIMIT 1
                            """
                        ),
                        {"cart_id": cart_id, "user_id": user_id},
                    ).first()
                if default_row:
                    conn.execute(
                        text(
                            """
                            UPDATE new_parts_cart
                            SET basket_id = :basket_id
                            WHERE cart_id = :cart_id AND basket_id IS NULL
                            """
                        ),
                        {"basket_id": default_row[0], "cart_id": cart_id},
                    )

        if "guest_carts" in table_names and "guest_new_parts_baskets" in table_names:
            guest_carts = conn.execute(text("SELECT id FROM guest_carts")).fetchall()
            for (guest_cart_id,) in guest_carts:
                default_row = conn.execute(
                    text(
                        """
                        SELECT id FROM guest_new_parts_baskets
                        WHERE guest_cart_id = :guest_cart_id AND is_default = TRUE
                        LIMIT 1
                        """
                    ),
                    {"guest_cart_id": guest_cart_id},
                ).first()
                if not default_row:
                    default_row = conn.execute(
                        text(
                            """
                            SELECT id FROM guest_new_parts_baskets
                            WHERE guest_cart_id = :guest_cart_id
                            ORDER BY id ASC
                            LIMIT 1
                            """
                        ),
                        {"guest_cart_id": guest_cart_id},
                    ).first()
                if not default_row:
                    conn.execute(
                        text(
                            """
                            INSERT INTO guest_new_parts_baskets (guest_cart_id, name, is_default, sort_order)
                            VALUES (:guest_cart_id, 'Новые запчасти', TRUE, 0)
                            """
                        ),
                        {"guest_cart_id": guest_cart_id},
                    )
                    default_row = conn.execute(
                        text(
                            """
                            SELECT id FROM guest_new_parts_baskets
                            WHERE guest_cart_id = :guest_cart_id AND is_default = TRUE
                            LIMIT 1
                            """
                        ),
                        {"guest_cart_id": guest_cart_id},
                    ).first()
                if default_row:
                    conn.execute(
                        text(
                            """
                            UPDATE guest_new_parts_cart
                            SET basket_id = :basket_id
                            WHERE guest_cart_id = :guest_cart_id AND basket_id IS NULL
                            """
                        ),
                        {"basket_id": default_row[0], "guest_cart_id": guest_cart_id},
                    )

    logger.info("Applied new parts basket table patches")


def ensure_yookassa_payment_tables() -> None:
    """Create checkout session and YooKassa payment tables if missing."""
    inspector = inspect(engine)
    existing = set(inspector.get_table_names())

    with engine.begin() as conn:
        if "new_parts_checkout_sessions" not in existing:
            if engine.dialect.name == "postgresql":
                conn.execute(
                    text(
                        """
                        CREATE TABLE new_parts_checkout_sessions (
                            id VARCHAR(36) PRIMARY KEY,
                            user_id INTEGER NOT NULL REFERENCES users(id),
                            status VARCHAR(32) NOT NULL DEFAULT 'awaiting_payment',
                            amount DOUBLE PRECISION NOT NULL DEFAULT 0,
                            currency VARCHAR(3) NOT NULL DEFAULT 'RUB',
                            order_payload TEXT NOT NULL DEFAULT '{}',
                            cart_snapshot TEXT NOT NULL DEFAULT '[]',
                            garage_order_id INTEGER REFERENCES garage_new_orders(id),
                            expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
                            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
                            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE new_parts_checkout_sessions (
                            id VARCHAR(36) PRIMARY KEY,
                            user_id INTEGER NOT NULL REFERENCES users(id),
                            status VARCHAR(32) NOT NULL DEFAULT 'awaiting_payment',
                            amount REAL NOT NULL DEFAULT 0,
                            currency VARCHAR(3) NOT NULL DEFAULT 'RUB',
                            order_payload TEXT NOT NULL DEFAULT '{}',
                            cart_snapshot TEXT NOT NULL DEFAULT '[]',
                            garage_order_id INTEGER REFERENCES garage_new_orders(id),
                            expires_at TIMESTAMP NOT NULL,
                            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                        )
                        """
                    )
                )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_np_checkout_sessions_user_id "
                    "ON new_parts_checkout_sessions (user_id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_np_checkout_sessions_status "
                    "ON new_parts_checkout_sessions (status)"
                )
            )

        if "yookassa_payments" not in existing:
            if engine.dialect.name == "postgresql":
                conn.execute(
                    text(
                        """
                        CREATE TABLE yookassa_payments (
                            id VARCHAR(36) PRIMARY KEY,
                            idempotence_key VARCHAR(36) NOT NULL UNIQUE,
                            session_id VARCHAR(36) NOT NULL
                                REFERENCES new_parts_checkout_sessions(id) ON DELETE CASCADE,
                            user_id INTEGER NOT NULL REFERENCES users(id),
                            yookassa_payment_id VARCHAR(64) UNIQUE,
                            payment_method_type VARCHAR(32) NOT NULL,
                            status VARCHAR(32) NOT NULL DEFAULT 'pending',
                            amount_value DOUBLE PRECISION NOT NULL DEFAULT 0,
                            amount_currency VARCHAR(3) NOT NULL DEFAULT 'RUB',
                            paid_at TIMESTAMP WITH TIME ZONE,
                            description VARCHAR(255),
                            confirmation_type VARCHAR(32),
                            confirmation_url TEXT,
                            qr_payload TEXT,
                            receipt_snapshot TEXT,
                            payment_metadata TEXT,
                            raw_create_response TEXT,
                            raw_webhook_payload TEXT,
                            captured BOOLEAN,
                            refundable BOOLEAN,
                            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
                            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE yookassa_payments (
                            id VARCHAR(36) PRIMARY KEY,
                            idempotence_key VARCHAR(36) NOT NULL UNIQUE,
                            session_id VARCHAR(36) NOT NULL
                                REFERENCES new_parts_checkout_sessions(id) ON DELETE CASCADE,
                            user_id INTEGER NOT NULL REFERENCES users(id),
                            yookassa_payment_id VARCHAR(64) UNIQUE,
                            payment_method_type VARCHAR(32) NOT NULL,
                            status VARCHAR(32) NOT NULL DEFAULT 'pending',
                            amount_value REAL NOT NULL DEFAULT 0,
                            amount_currency VARCHAR(3) NOT NULL DEFAULT 'RUB',
                            paid_at TIMESTAMP,
                            description VARCHAR(255),
                            confirmation_type VARCHAR(32),
                            confirmation_url TEXT,
                            qr_payload TEXT,
                            receipt_snapshot TEXT,
                            payment_metadata TEXT,
                            raw_create_response TEXT,
                            raw_webhook_payload TEXT,
                            captured BOOLEAN,
                            refundable BOOLEAN,
                            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                        )
                        """
                    )
                )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_yookassa_payments_session_id "
                    "ON yookassa_payments (session_id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_yookassa_payments_yk_id "
                    "ON yookassa_payments (yookassa_payment_id)"
                )
            )

    logger.info("Applied YooKassa payment tables patch")


def ensure_yookassa_refund_columns() -> None:
    """Колонки возврата в yookassa_payments."""
    inspector = inspect(engine)
    if "yookassa_payments" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("yookassa_payments")}
    statements: list[str] = []
    if "refund_id" not in columns:
        statements.append("ALTER TABLE yookassa_payments ADD COLUMN refund_id VARCHAR(64)")
    if "refund_status" not in columns:
        statements.append("ALTER TABLE yookassa_payments ADD COLUMN refund_status VARCHAR(32)")

    if not statements:
        return
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied yookassa_payments refund column patches: %s", statements)


def ensure_supplier_unit_price_columns() -> None:
    """Raw Rossko supplier price snapshot for new-parts cart and order lines."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    statements: list[str] = []

    for table in ("new_parts_cart", "guest_new_parts_cart"):
        if table not in table_names:
            continue
        columns = {col["name"] for col in inspector.get_columns(table)}
        if "supplier_unit_price" not in columns:
            if engine.dialect.name == "postgresql":
                statements.append(f"ALTER TABLE {table} ADD COLUMN supplier_unit_price DOUBLE PRECISION")
            else:
                statements.append(f"ALTER TABLE {table} ADD COLUMN supplier_unit_price NUMERIC(12, 2)")

    if "garage_new_order_items" in table_names:
        columns = {col["name"] for col in inspector.get_columns("garage_new_order_items")}
        if "supplier_unit_price" not in columns:
            if engine.dialect.name == "postgresql":
                statements.append(
                    "ALTER TABLE garage_new_order_items ADD COLUMN supplier_unit_price DOUBLE PRECISION"
                )
            else:
                statements.append(
                    "ALTER TABLE garage_new_order_items ADD COLUMN supplier_unit_price NUMERIC(12, 2)"
                )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied supplier_unit_price column patches: %s", statements)


def ensure_yookassa_payment_economics_columns() -> None:
    """Store net income / acquiring fee / refund amounts from YooKassa."""
    inspector = inspect(engine)
    if "yookassa_payments" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("yookassa_payments")}
    statements: list[str] = []
    dialect = engine.dialect.name

    def _add_float(name: str) -> None:
        if name not in columns:
            if dialect == "postgresql":
                statements.append(f"ALTER TABLE yookassa_payments ADD COLUMN {name} DOUBLE PRECISION")
            else:
                statements.append(f"ALTER TABLE yookassa_payments ADD COLUMN {name} REAL")

    def _add_ts(name: str) -> None:
        if name not in columns:
            if dialect == "postgresql":
                statements.append(
                    f"ALTER TABLE yookassa_payments ADD COLUMN {name} TIMESTAMP WITH TIME ZONE"
                )
            else:
                statements.append(f"ALTER TABLE yookassa_payments ADD COLUMN {name} TIMESTAMP")

    _add_float("income_amount")
    _add_float("acquiring_fee_amount")
    _add_float("refund_amount")
    _add_ts("refunded_at")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied yookassa_payments economics column patches: %s", statements)


def ensure_garage_new_order_yookassa_columns() -> None:
    """Add YooKassa linkage columns to garage_new_orders."""
    inspector = inspect(engine)
    if "garage_new_orders" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("garage_new_orders")}
    statements: list[str] = []
    if "checkout_session_id" not in columns:
        statements.append(
            "ALTER TABLE garage_new_orders ADD COLUMN checkout_session_id VARCHAR(36)"
        )
    if "yookassa_payment_id" not in columns:
        statements.append(
            "ALTER TABLE garage_new_orders ADD COLUMN yookassa_payment_id VARCHAR(64)"
        )

    if not statements:
        return
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied garage_new_orders YooKassa column patches: %s", statements)


def ensure_garage_new_order_status_manual_columns() -> None:
    """Флаг ручного статуса: автосинхронизация Rossko его не перетирает."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    bool_default = (
        "BOOLEAN NOT NULL DEFAULT FALSE"
        if engine.dialect.name == "postgresql"
        else "BOOLEAN NOT NULL DEFAULT 0"
    )

    statements: list[str] = []
    for table in ("garage_new_orders", "garage_new_order_items"):
        if table not in table_names:
            continue
        columns = {col["name"] for col in inspector.get_columns(table)}
        if "status_manual" not in columns:
            statements.append(f"ALTER TABLE {table} ADD COLUMN status_manual {bool_default}")

    if not statements:
        return
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied garage new orders status_manual column patches: %s", statements)


def ensure_seo_landing_pages_table() -> None:
    """Create seo_landing_pages table for brand/category/geo SEO landings."""
    inspector = inspect(engine)
    if "seo_landing_pages" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE seo_landing_pages (
            id SERIAL PRIMARY KEY,
            kind VARCHAR(32) NOT NULL,
            slug VARCHAR(120) NOT NULL,
            title_ru VARCHAR(255) NOT NULL,
            search_query VARCHAR(255),
            brand_name VARCHAR(120),
            part_type_id INTEGER REFERENCES part_types(id),
            city VARCHAR(120),
            meta_title VARCHAR(255),
            meta_description VARCHAR(512),
            intro_html TEXT,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            priority INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_seo_landing_pages_kind_slug UNIQUE (kind, slug)
        )
        """
    else:
        ddl = """
        CREATE TABLE seo_landing_pages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kind VARCHAR(32) NOT NULL,
            slug VARCHAR(120) NOT NULL,
            title_ru VARCHAR(255) NOT NULL,
            search_query VARCHAR(255),
            brand_name VARCHAR(120),
            part_type_id INTEGER REFERENCES part_types(id),
            city VARCHAR(120),
            meta_title VARCHAR(255),
            meta_description VARCHAR(512),
            intro_html TEXT,
            is_active BOOLEAN NOT NULL DEFAULT 1,
            priority INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (kind, slug)
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_seo_landing_pages_kind ON seo_landing_pages (kind)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_seo_landing_pages_slug ON seo_landing_pages (slug)"))

    logger.info("Applied seo_landing_pages table patch")


def ensure_openrouter_tables() -> None:
    """Create OpenRouter integration, org allowlist, and generation log tables."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())

    if "site_openrouter_integration" not in table_names:
        if engine.dialect.name == "postgresql":
            ddl = """
            CREATE TABLE site_openrouter_integration (
                id INTEGER PRIMARY KEY,
                api_key_encrypted TEXT,
                model_id VARCHAR(128) NOT NULL DEFAULT 'meta-llama/llama-3.3-70b-instruct:free',
                is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                daily_limit INTEGER NOT NULL DEFAULT 50,
                requests_today INTEGER NOT NULL DEFAULT 0,
                requests_today_date DATE,
                per_org_daily_limit INTEGER NOT NULL DEFAULT 10,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        else:
            ddl = """
            CREATE TABLE site_openrouter_integration (
                id INTEGER PRIMARY KEY,
                api_key_encrypted TEXT,
                model_id VARCHAR(128) NOT NULL DEFAULT 'meta-llama/llama-3.3-70b-instruct:free',
                is_enabled BOOLEAN NOT NULL DEFAULT 0,
                daily_limit INTEGER NOT NULL DEFAULT 50,
                requests_today INTEGER NOT NULL DEFAULT 0,
                requests_today_date DATE,
                per_org_daily_limit INTEGER NOT NULL DEFAULT 10,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            conn.execute(
                text(
                    "INSERT INTO site_openrouter_integration (id, is_enabled, daily_limit, per_org_daily_limit) "
                    "VALUES (1, FALSE, 50, 10)"
                    if engine.dialect.name == "postgresql"
                    else "INSERT INTO site_openrouter_integration (id, is_enabled, daily_limit, per_org_daily_limit) "
                    "VALUES (1, 0, 50, 10)"
                )
            )
        logger.info("Applied site_openrouter_integration table patch")

    if "organization_ai_description_access" not in table_names:
        if engine.dialect.name == "postgresql":
            ddl = """
            CREATE TABLE organization_ai_description_access (
                organization_id VARCHAR(10) PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
                is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
                enabled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                enabled_by_user_id INTEGER REFERENCES users(id),
                notes VARCHAR(255)
            )
            """
        else:
            ddl = """
            CREATE TABLE organization_ai_description_access (
                organization_id VARCHAR(10) PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
                is_enabled BOOLEAN NOT NULL DEFAULT 1,
                enabled_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                enabled_by_user_id INTEGER REFERENCES users(id),
                notes VARCHAR(255)
            )
            """
        with engine.begin() as conn:
            conn.execute(text(ddl))
        logger.info("Applied organization_ai_description_access table patch")

    if "ai_description_generation_log" not in table_names:
        if engine.dialect.name == "postgresql":
            ddl = """
            CREATE TABLE ai_description_generation_log (
                id SERIAL PRIMARY KEY,
                organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                user_id INTEGER NOT NULL REFERENCES users(id),
                product_id INTEGER REFERENCES products(id),
                brand VARCHAR(120),
                article VARCHAR(120),
                model_id VARCHAR(128),
                tokens_used INTEGER,
                status VARCHAR(32) NOT NULL DEFAULT 'success',
                error_message TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        else:
            ddl = """
            CREATE TABLE ai_description_generation_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                user_id INTEGER NOT NULL REFERENCES users(id),
                product_id INTEGER REFERENCES products(id),
                brand VARCHAR(120),
                article VARCHAR(120),
                model_id VARCHAR(128),
                tokens_used INTEGER,
                status VARCHAR(32) NOT NULL DEFAULT 'success',
                error_message TEXT,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_ai_desc_log_org_created "
                    "ON ai_description_generation_log (organization_id, created_at)"
                )
            )
        logger.info("Applied ai_description_generation_log table patch")


def ensure_laximo_cat_tables() -> None:
    """Create Laximo.CAT integration singleton table."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())

    if "site_laximo_cat_integration" not in table_names:
        if engine.dialect.name == "postgresql":
            ddl = """
            CREATE TABLE site_laximo_cat_integration (
                id INTEGER PRIMARY KEY,
                login_encrypted TEXT,
                password_encrypted TEXT,
                base_url VARCHAR(512) NOT NULL DEFAULT 'https://ws.laximo.ru/restApi/v1',
                is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                last_test_ok BOOLEAN NOT NULL DEFAULT FALSE,
                last_tested_at TIMESTAMPTZ,
                last_test_error TEXT,
                last_test_catalogs_count INTEGER,
                daily_request_limit INTEGER NOT NULL DEFAULT 500,
                requests_today INTEGER NOT NULL DEFAULT 0,
                requests_day DATE,
                quota_exhausted_at TIMESTAMPTZ,
                last_upstream_error_at TIMESTAMPTZ,
                last_upstream_error TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
            seed = (
                "INSERT INTO site_laximo_cat_integration "
                "(id, is_enabled, last_test_ok, daily_request_limit, requests_today) "
                "VALUES (1, FALSE, FALSE, 500, 0) "
                "ON CONFLICT (id) DO NOTHING"
            )
        else:
            ddl = """
            CREATE TABLE site_laximo_cat_integration (
                id INTEGER PRIMARY KEY,
                login_encrypted TEXT,
                password_encrypted TEXT,
                base_url VARCHAR(512) NOT NULL DEFAULT 'https://ws.laximo.ru/restApi/v1',
                is_enabled BOOLEAN NOT NULL DEFAULT 0,
                last_test_ok BOOLEAN NOT NULL DEFAULT 0,
                last_tested_at DATETIME,
                last_test_error TEXT,
                last_test_catalogs_count INTEGER,
                daily_request_limit INTEGER NOT NULL DEFAULT 500,
                requests_today INTEGER NOT NULL DEFAULT 0,
                requests_day DATE,
                quota_exhausted_at DATETIME,
                last_upstream_error_at DATETIME,
                last_upstream_error TEXT,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
            seed = (
                "INSERT INTO site_laximo_cat_integration "
                "(id, is_enabled, last_test_ok, daily_request_limit, requests_today) "
                "VALUES (1, 0, 0, 500, 0)"
            )
        with engine.begin() as conn:
            conn.execute(text(ddl))
            conn.execute(text(seed))
        logger.info("Applied site_laximo_cat_integration table patch")

    ensure_laximo_doc_columns()
    ensure_laximo_product_card_quota_columns()
    ensure_laximo_oem_fitment_tables()
    ensure_laximo_snapshot_tables()
    ensure_laximo_snapshots_fallback_column()


def ensure_laximo_snapshots_fallback_column() -> None:
    """Toggle for serving durable snapshots when CAT is unavailable."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "site_laximo_cat_integration" not in table_names:
        return
    columns = {col["name"] for col in inspector.get_columns("site_laximo_cat_integration")}
    if "snapshots_fallback_enabled" in columns:
        return
    is_pg = engine.dialect.name == "postgresql"
    bool_true = "TRUE" if is_pg else "1"
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE site_laximo_cat_integration "
                f"ADD COLUMN snapshots_fallback_enabled BOOLEAN NOT NULL DEFAULT {bool_true}"
            )
        )
    logger.info("Applied Laximo snapshots_fallback_enabled column patch")


def ensure_laximo_snapshot_tables() -> None:
    """Durable VIN/node snapshots + local schema assets for offline CAT browse."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    is_pg = engine.dialect.name == "postgresql"
    ts = "TIMESTAMPTZ" if is_pg else "DATETIME"
    json_type = "JSONB" if is_pg else "TEXT"

    if "laximo_snapshots" not in table_names:
        ddl = f"""
        CREATE TABLE laximo_snapshots (
            id INTEGER PRIMARY KEY{' AUTOINCREMENT' if not is_pg else ''},
            kind VARCHAR(64) NOT NULL,
            resource_key VARCHAR(512) NOT NULL,
            catalog VARCHAR(64),
            vehicle_id VARCHAR(64),
            vin VARCHAR(17),
            payload {json_type} NOT NULL,
            payload_version INTEGER NOT NULL DEFAULT 1,
            source VARCHAR(32) NOT NULL DEFAULT 'live',
            fetched_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            created_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            updated_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            UNIQUE (kind, resource_key)
        )
        """
        with engine.begin() as conn:
            if is_pg:
                conn.execute(
                    text(ddl.replace("INTEGER PRIMARY KEY", "SERIAL PRIMARY KEY"))
                )
            else:
                conn.execute(text(ddl))
            for idx_sql in (
                "CREATE INDEX IF NOT EXISTS ix_laximo_snapshots_kind ON laximo_snapshots (kind)",
                "CREATE INDEX IF NOT EXISTS ix_laximo_snapshots_vin ON laximo_snapshots (vin)",
                "CREATE INDEX IF NOT EXISTS ix_laximo_snapshots_catalog_vehicle "
                "ON laximo_snapshots (catalog, vehicle_id)",
                "CREATE INDEX IF NOT EXISTS ix_laximo_snapshots_kind_updated "
                "ON laximo_snapshots (kind, updated_at)",
            ):
                conn.execute(text(idx_sql))
        logger.info("Applied laximo_snapshots table patch")
        table_names.add("laximo_snapshots")

    if "laximo_snapshot_assets" not in table_names:
        ddl = f"""
        CREATE TABLE laximo_snapshot_assets (
            id INTEGER PRIMARY KEY{' AUTOINCREMENT' if not is_pg else ''},
            url_hash VARCHAR(64) NOT NULL UNIQUE,
            source_url TEXT NOT NULL,
            local_path VARCHAR(512) NOT NULL,
            content_type VARCHAR(128),
            bytes INTEGER,
            fetched_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            created_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'}
        )
        """
        with engine.begin() as conn:
            if is_pg:
                conn.execute(
                    text(ddl.replace("INTEGER PRIMARY KEY", "SERIAL PRIMARY KEY"))
                )
            else:
                conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_laximo_snapshot_assets_url_hash "
                    "ON laximo_snapshot_assets (url_hash)"
                )
            )
        logger.info("Applied laximo_snapshot_assets table patch")


def ensure_laximo_product_card_quota_columns() -> None:
    """Add per-day product-card HTTP budget columns to site_laximo_cat_integration."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "site_laximo_cat_integration" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("site_laximo_cat_integration")}
    is_pg = engine.dialect.name == "postgresql"
    ts = "TIMESTAMPTZ" if is_pg else "DATETIME"
    statements = []
    patches = [
        ("product_card_daily_request_limit", "INTEGER NOT NULL DEFAULT 10"),
        ("product_card_requests_today", "INTEGER NOT NULL DEFAULT 0"),
        ("product_card_requests_day", "DATE"),
        ("product_card_quota_exhausted_at", ts),
    ]
    for name, col_type in patches:
        if name not in columns:
            statements.append(
                f"ALTER TABLE site_laximo_cat_integration ADD COLUMN {name} {col_type}"
            )
    if not statements:
        return
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied Laximo product-card quota columns patch")


def ensure_laximo_oem_fitment_tables() -> None:
    """Persist OEM ↔ vehicle applicability from Laximo.CAT."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    is_pg = engine.dialect.name == "postgresql"
    ts = "TIMESTAMPTZ" if is_pg else "DATETIME"
    json_type = "TEXT"

    if "laximo_oem_articles" not in table_names:
        ddl = f"""
        CREATE TABLE laximo_oem_articles (
            id INTEGER PRIMARY KEY{' AUTOINCREMENT' if not is_pg else ''},
            oem_norm VARCHAR(64) NOT NULL UNIQUE,
            oem_raw VARCHAR(64) NOT NULL,
            brand_hint VARCHAR(64) NOT NULL DEFAULT '',
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            vehicle_count INTEGER NOT NULL DEFAULT 0,
            fetched_at {ts},
            expires_at {ts},
            next_retry_at {ts},
            last_error TEXT,
            created_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            updated_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'}
        )
        """
        with engine.begin() as conn:
            if is_pg:
                conn.execute(
                    text(
                        ddl.replace("INTEGER PRIMARY KEY", "SERIAL PRIMARY KEY")
                    )
                )
            else:
                conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_laximo_oem_articles_status "
                    "ON laximo_oem_articles (status)"
                )
            )
        logger.info("Applied laximo_oem_articles table patch")
        table_names.add("laximo_oem_articles")

    if "laximo_applicable_vehicles" not in table_names:
        ddl = f"""
        CREATE TABLE laximo_applicable_vehicles (
            id INTEGER PRIMARY KEY{' AUTOINCREMENT' if not is_pg else ''},
            catalog VARCHAR(64) NOT NULL,
            vehicle_id VARCHAR(64),
            vehicle_key VARCHAR(128) NOT NULL,
            brand VARCHAR(80),
            name VARCHAR(255),
            year_from VARCHAR(8),
            year_to VARCHAR(8),
            attributes_json {json_type},
            created_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            UNIQUE (catalog, vehicle_key)
        )
        """
        with engine.begin() as conn:
            if is_pg:
                conn.execute(
                    text(
                        ddl.replace("INTEGER PRIMARY KEY", "SERIAL PRIMARY KEY")
                    )
                )
            else:
                conn.execute(text(ddl))
        logger.info("Applied laximo_applicable_vehicles table patch")
        table_names.add("laximo_applicable_vehicles")

    if "laximo_oem_vehicle_links" not in table_names:
        ddl = f"""
        CREATE TABLE laximo_oem_vehicle_links (
            id INTEGER PRIMARY KEY{' AUTOINCREMENT' if not is_pg else ''},
            article_id INTEGER NOT NULL,
            vehicle_id INTEGER NOT NULL,
            created_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            UNIQUE (article_id, vehicle_id),
            FOREIGN KEY (article_id) REFERENCES laximo_oem_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (vehicle_id) REFERENCES laximo_applicable_vehicles(id) ON DELETE CASCADE
        )
        """
        with engine.begin() as conn:
            if is_pg:
                conn.execute(
                    text(
                        ddl.replace("INTEGER PRIMARY KEY", "SERIAL PRIMARY KEY")
                    )
                )
            else:
                conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_laximo_oem_vehicle_links_article "
                    "ON laximo_oem_vehicle_links (article_id)"
                )
            )
        logger.info("Applied laximo_oem_vehicle_links table patch")
        table_names.add("laximo_oem_vehicle_links")

    if "laximo_oem_catalog_scans" not in table_names:
        ddl = f"""
        CREATE TABLE laximo_oem_catalog_scans (
            id INTEGER PRIMARY KEY{' AUTOINCREMENT' if not is_pg else ''},
            article_id INTEGER NOT NULL,
            catalog_code VARCHAR(64) NOT NULL,
            catalog_brand VARCHAR(80),
            has_detailapplicability BOOLEAN NOT NULL DEFAULT {'FALSE' if is_pg else '0'},
            fav_status VARCHAR(32) NOT NULL DEFAULT 'pending',
            vehicles_found INTEGER NOT NULL DEFAULT 0,
            scanned_at {ts},
            created_at {ts} NOT NULL DEFAULT {'NOW()' if is_pg else 'CURRENT_TIMESTAMP'},
            UNIQUE (article_id, catalog_code),
            FOREIGN KEY (article_id) REFERENCES laximo_oem_articles(id) ON DELETE CASCADE
        )
        """
        with engine.begin() as conn:
            if is_pg:
                conn.execute(
                    text(
                        ddl.replace("INTEGER PRIMARY KEY", "SERIAL PRIMARY KEY")
                    )
                )
            else:
                conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_laximo_oem_catalog_scans_article "
                    "ON laximo_oem_catalog_scans (article_id)"
                )
            )
        logger.info("Applied laximo_oem_catalog_scans table patch")


def ensure_laximo_doc_columns() -> None:
    """Add Laximo.DOC credential/gate columns to site_laximo_cat_integration."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "site_laximo_cat_integration" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("site_laximo_cat_integration")}
    is_pg = engine.dialect.name == "postgresql"
    bool_false = "FALSE" if is_pg else "0"
    ts = "TIMESTAMPTZ" if is_pg else "DATETIME"
    statements = []

    patches = [
        ("doc_login_encrypted", "TEXT"),
        ("doc_password_encrypted", "TEXT"),
        (
            "doc_base_url",
            "VARCHAR(512) NOT NULL DEFAULT 'https://ws.laximo.ru/restApi/v1'",
        ),
        ("doc_is_enabled", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("doc_last_test_ok", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("doc_last_tested_at", ts),
        ("doc_last_test_error", "TEXT"),
        ("doc_requests_today", "INTEGER NOT NULL DEFAULT 0"),
        ("doc_requests_day", "DATE"),
        ("doc_quota_exhausted_at", ts),
        ("doc_last_upstream_error_at", ts),
        ("doc_last_upstream_error", "TEXT"),
    ]
    for name, col_type in patches:
        if name not in columns:
            statements.append(
                f"ALTER TABLE site_laximo_cat_integration ADD COLUMN {name} {col_type}"
            )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied Laximo.DOC columns patch")


def ensure_site_analytics_attribution_columns() -> None:
    """Add traffic attribution columns to site_analytics_sessions."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "site_analytics_sessions" not in table_names:
        return

    columns = {col["name"] for col in inspector.get_columns("site_analytics_sessions")}
    statements = []
    is_pg = engine.dialect.name == "postgresql"

    patches = [
        ("landing_path", "VARCHAR(2048)" if is_pg else "VARCHAR(2048)"),
        ("landing_path_template", "VARCHAR(512)" if is_pg else "VARCHAR(512)"),
        ("traffic_source", "VARCHAR(32)" if is_pg else "VARCHAR(32)"),
        ("referrer_host", "VARCHAR(255)" if is_pg else "VARCHAR(255)"),
        ("utm_source", "VARCHAR(128)" if is_pg else "VARCHAR(128)"),
        ("utm_medium", "VARCHAR(128)" if is_pg else "VARCHAR(128)"),
        ("utm_campaign", "VARCHAR(128)" if is_pg else "VARCHAR(128)"),
    ]
    for name, col_type in patches:
        if name not in columns:
            statements.append(f"ALTER TABLE site_analytics_sessions ADD COLUMN {name} {col_type}")

    if statements:
        with engine.begin() as conn:
            for stmt in statements:
                conn.execute(text(stmt))
        logger.info("Applied site_analytics_sessions attribution patches: %s", statements)

    indexes = [
        ("ix_site_analytics_sessions_landing_path_template", "landing_path_template"),
        ("ix_site_analytics_sessions_traffic_source", "traffic_source"),
    ]
    for index_name, column_name in indexes:
        if column_name in columns or any(column_name in s for s in statements):
            if not _index_exists(inspector, "site_analytics_sessions", index_name):
                with engine.begin() as conn:
                    conn.execute(
                        text(
                            f"CREATE INDEX IF NOT EXISTS {index_name} "
                            f"ON site_analytics_sessions ({column_name})"
                        )
                    )


def ensure_site_analytics_conversion_events_table() -> None:
    """Create site_analytics_conversion_events if missing."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    if "site_analytics_conversion_events" in table_names:
        return

    is_pg = engine.dialect.name == "postgresql"
    if is_pg:
        ddl = """
        CREATE TABLE site_analytics_conversion_events (
            id SERIAL PRIMARY KEY,
            session_id INTEGER NOT NULL REFERENCES site_analytics_sessions(id),
            event_type VARCHAR(32) NOT NULL,
            path VARCHAR(2048),
            path_template VARCHAR(512),
            product_id INTEGER,
            metadata_json TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE site_analytics_conversion_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL REFERENCES site_analytics_sessions(id),
            event_type VARCHAR(32) NOT NULL,
            path VARCHAR(2048),
            path_template VARCHAR(512),
            product_id INTEGER,
            metadata_json TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    with engine.begin() as conn:
        conn.execute(text(ddl))
        for index_name, columns in (
            ("ix_site_analytics_conv_session_id", "session_id"),
            ("ix_site_analytics_conv_event_type", "event_type"),
            ("ix_site_analytics_conv_path_template", "path_template"),
            ("ix_site_analytics_conv_product_id", "product_id"),
            ("ix_site_analytics_conv_created_at", "created_at"),
        ):
            conn.execute(
                text(
                    f"CREATE INDEX IF NOT EXISTS {index_name} "
                    f"ON site_analytics_conversion_events ({columns})"
                )
            )
    logger.info("Applied site_analytics_conversion_events table patch")


def ensure_analytics_query_review_tables() -> None:
    """Create analytics query review snapshot tables."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    is_pg = engine.dialect.name == "postgresql"

    if "analytics_query_review_snapshots" not in table_names:
        if is_pg:
            ddl = """
            CREATE TABLE analytics_query_review_snapshots (
                id SERIAL PRIMARY KEY,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                period_start DATE NOT NULL,
                period_end DATE NOT NULL,
                source VARCHAR(32) NOT NULL DEFAULT 'yandex_webmaster',
                status VARCHAR(32) NOT NULL DEFAULT 'ok',
                error_message TEXT
            )
            """
        else:
            ddl = """
            CREATE TABLE analytics_query_review_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                period_start DATE NOT NULL,
                period_end DATE NOT NULL,
                source VARCHAR(32) NOT NULL DEFAULT 'yandex_webmaster',
                status VARCHAR(32) NOT NULL DEFAULT 'ok',
                error_message TEXT
            )
            """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_aqr_snapshots_created_at "
                    "ON analytics_query_review_snapshots (created_at)"
                )
            )

    if "analytics_query_review_items" not in table_names:
        if is_pg:
            ddl = """
            CREATE TABLE analytics_query_review_items (
                id SERIAL PRIMARY KEY,
                snapshot_id INTEGER NOT NULL REFERENCES analytics_query_review_snapshots(id) ON DELETE CASCADE,
                query_text VARCHAR(512) NOT NULL,
                cluster VARCHAR(16) NOT NULL DEFAULT 'unknown',
                impressions INTEGER NOT NULL DEFAULT 0,
                clicks INTEGER NOT NULL DEFAULT 0,
                ctr VARCHAR(16) NOT NULL DEFAULT '0',
                position VARCHAR(16) NOT NULL DEFAULT '0',
                matched_path VARCHAR(512),
                recommendation VARCHAR(32) NOT NULL DEFAULT 'review',
                recommendation_label VARCHAR(128) NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0
            )
            """
        else:
            ddl = """
            CREATE TABLE analytics_query_review_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                snapshot_id INTEGER NOT NULL REFERENCES analytics_query_review_snapshots(id) ON DELETE CASCADE,
                query_text VARCHAR(512) NOT NULL,
                cluster VARCHAR(16) NOT NULL DEFAULT 'unknown',
                impressions INTEGER NOT NULL DEFAULT 0,
                clicks INTEGER NOT NULL DEFAULT 0,
                ctr VARCHAR(16) NOT NULL DEFAULT '0',
                position VARCHAR(16) NOT NULL DEFAULT '0',
                matched_path VARCHAR(512),
                recommendation VARCHAR(32) NOT NULL DEFAULT 'review',
                recommendation_label VARCHAR(128) NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0
            )
            """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_aqr_items_snapshot_id "
                    "ON analytics_query_review_items (snapshot_id)"
                )
            )


def ensure_public_catalog_indexes() -> None:
    """Indexes for public catalog filters (quantity > 0, org, part_type)."""
    inspector = inspect(engine)
    if "products" not in inspector.get_table_names():
        return

    indexes = {idx["name"] for idx in inspector.get_indexes("products")}
    statements = []
    if "ix_products_public_catalog" not in indexes:
        statements.append(
            "CREATE INDEX IF NOT EXISTS ix_products_public_catalog "
            "ON products (quantity, is_new, id DESC) "
            "WHERE quantity > 0"
        )
    if "ix_products_org_qty" not in indexes:
        statements.append(
            "CREATE INDEX IF NOT EXISTS ix_products_org_qty "
            "ON products (organization_id, quantity)"
        )
    if "ix_products_part_type_qty" not in indexes:
        statements.append(
            "CREATE INDEX IF NOT EXISTS ix_products_part_type_qty "
            "ON products (part_type_id, quantity)"
        )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied public catalog indexes on products")


def ensure_product_drafts_table() -> None:
    """Create product_drafts table for personal add-part drafts."""
    inspector = inspect(engine)
    if "product_drafts" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE product_drafts (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            created_by INTEGER NOT NULL REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            article VARCHAR(30),
            name VARCHAR(255),
            brand VARCHAR(100),
            description TEXT,
            is_new BOOLEAN DEFAULT TRUE,
            price NUMERIC(12, 2),
            quantity INTEGER,
            storage_location_id INTEGER REFERENCES storage_locations(id),
            part_type_id INTEGER REFERENCES part_types(id),
            photos TEXT,
            videos TEXT,
            vehicle_ids TEXT,
            storage_cells_json TEXT
        )
        """
        indexes = [
            "CREATE INDEX IF NOT EXISTS ix_product_drafts_org ON product_drafts (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_product_drafts_user ON product_drafts (created_by)",
        ]
    else:
        ddl = """
        CREATE TABLE product_drafts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            created_by INTEGER NOT NULL REFERENCES users(id),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            article VARCHAR(30),
            name VARCHAR(255),
            brand VARCHAR(100),
            description TEXT,
            is_new BOOLEAN DEFAULT 1,
            price NUMERIC(12, 2),
            quantity INTEGER,
            storage_location_id INTEGER REFERENCES storage_locations(id),
            part_type_id INTEGER REFERENCES part_types(id),
            photos TEXT,
            videos TEXT,
            vehicle_ids TEXT,
            storage_cells_json TEXT
        )
        """
        indexes = [
            "CREATE INDEX IF NOT EXISTS ix_product_drafts_org ON product_drafts (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_product_drafts_user ON product_drafts (created_by)",
        ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in indexes:
            conn.execute(text(stmt))

    logger.info("Applied product_drafts table patch")


def ensure_order_return_tables() -> None:
    """Create order return request tables."""
    inspector = inspect(engine)
    if "order_return_requests" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl_requests = """
        CREATE TABLE order_return_requests (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            order_id INTEGER NOT NULL REFERENCES garage_used_orders(id),
            buyer_user_id INTEGER REFERENCES users(id),
            reason VARCHAR(50) NOT NULL,
            comment TEXT,
            status_code VARCHAR(50) NOT NULL DEFAULT 'requested',
            seller_note TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            status_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
        ddl_attachments = """
        CREATE TABLE order_return_attachments (
            id SERIAL PRIMARY KEY,
            return_request_id INTEGER NOT NULL REFERENCES order_return_requests(id) ON DELETE CASCADE,
            file_url VARCHAR(512) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
        indexes = [
            "CREATE INDEX IF NOT EXISTS ix_order_return_requests_org ON order_return_requests (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_order_return_requests_order ON order_return_requests (order_id)",
            "CREATE INDEX IF NOT EXISTS ix_order_return_requests_status ON order_return_requests (status_code)",
            "CREATE INDEX IF NOT EXISTS ix_order_return_attachments_return ON order_return_attachments (return_request_id)",
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_order_return_active ON order_return_requests (order_id) WHERE status_code NOT IN ('rejected', 'closed')",
        ]
    else:
        ddl_requests = """
        CREATE TABLE order_return_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            order_id INTEGER NOT NULL REFERENCES garage_used_orders(id),
            buyer_user_id INTEGER REFERENCES users(id),
            reason VARCHAR(50) NOT NULL,
            comment TEXT,
            status_code VARCHAR(50) NOT NULL DEFAULT 'requested',
            seller_note TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            status_changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        ddl_attachments = """
        CREATE TABLE order_return_attachments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            return_request_id INTEGER NOT NULL REFERENCES order_return_requests(id) ON DELETE CASCADE,
            file_url VARCHAR(512) NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        indexes = [
            "CREATE INDEX IF NOT EXISTS ix_order_return_requests_org ON order_return_requests (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_order_return_requests_order ON order_return_requests (order_id)",
            "CREATE INDEX IF NOT EXISTS ix_order_return_requests_status ON order_return_requests (status_code)",
            "CREATE INDEX IF NOT EXISTS ix_order_return_attachments_return ON order_return_attachments (return_request_id)",
        ]

    with engine.begin() as conn:
        conn.execute(text(ddl_requests))
        conn.execute(text(ddl_attachments))
        for stmt in indexes:
            conn.execute(text(stmt))

    logger.info("Applied order_return tables patch")
def ensure_user_engagement_tables() -> None:
    """Create favorites, view history, and search subscription tables."""
    inspector = inspect(engine)
    if "user_favorites" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl_favorites = """
        CREATE TABLE user_favorites (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
        ddl_views = """
        CREATE TABLE user_product_views (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
        ddl_subscriptions = """
        CREATE TABLE search_subscriptions (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            query_text TEXT NOT NULL,
            query_normalized VARCHAR(512) NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            unsubscribe_token VARCHAR(64) NOT NULL UNIQUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            last_notified_at TIMESTAMPTZ
        )
        """
        ddl_notifications = """
        CREATE TABLE search_subscription_notifications (
            id SERIAL PRIMARY KEY,
            subscription_id INTEGER NOT NULL REFERENCES search_subscriptions(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            notified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl_favorites = """
        CREATE TABLE user_favorites (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        ddl_views = """
        CREATE TABLE user_product_views (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        ddl_subscriptions = """
        CREATE TABLE search_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            query_text TEXT NOT NULL,
            query_normalized VARCHAR(512) NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT 1,
            unsubscribe_token VARCHAR(64) NOT NULL UNIQUE,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_notified_at DATETIME
        )
        """
        ddl_notifications = """
        CREATE TABLE search_subscription_notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            subscription_id INTEGER NOT NULL REFERENCES search_subscriptions(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            notified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    indexes = [
        "CREATE INDEX IF NOT EXISTS ix_user_favorites_user ON user_favorites (user_id)",
        "CREATE INDEX IF NOT EXISTS ix_user_favorites_product ON user_favorites (product_id)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_favorites_user_product ON user_favorites (user_id, product_id)",
        "CREATE INDEX IF NOT EXISTS ix_user_product_views_user ON user_product_views (user_id)",
        "CREATE INDEX IF NOT EXISTS ix_user_product_views_viewed ON user_product_views (user_id, viewed_at DESC)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_product_views_user_product ON user_product_views (user_id, product_id)",
        "CREATE INDEX IF NOT EXISTS ix_search_subscriptions_user ON search_subscriptions (user_id)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_search_subscriptions_user_query ON search_subscriptions (user_id, query_normalized)",
        "CREATE INDEX IF NOT EXISTS ix_search_subscriptions_token ON search_subscriptions (unsubscribe_token)",
        "CREATE INDEX IF NOT EXISTS ix_search_subscription_notifications_sub ON search_subscription_notifications (subscription_id)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_search_subscription_notifications_sub_product ON search_subscription_notifications (subscription_id, product_id)",
    ]

    with engine.begin() as conn:
        conn.execute(text(ddl_favorites))
        conn.execute(text(ddl_views))
        conn.execute(text(ddl_subscriptions))
        conn.execute(text(ddl_notifications))
        for stmt in indexes:
            conn.execute(text(stmt))

    logger.info("Applied user_engagement tables patch")


def ensure_user_rossko_favorites_table() -> None:
    """Create Rossko favorites table for new-parts catalog items."""
    inspector = inspect(engine)
    if "user_rossko_favorites" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE user_rossko_favorites (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            rossko_guid VARCHAR(64),
            brand VARCHAR(100) NOT NULL,
            partnumber VARCHAR(64) NOT NULL,
            brand_normalized VARCHAR(100) NOT NULL,
            partnumber_normalized VARCHAR(64) NOT NULL,
            title TEXT,
            snapshot_json TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE user_rossko_favorites (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            rossko_guid VARCHAR(64),
            brand VARCHAR(100) NOT NULL,
            partnumber VARCHAR(64) NOT NULL,
            brand_normalized VARCHAR(100) NOT NULL,
            partnumber_normalized VARCHAR(64) NOT NULL,
            title TEXT,
            snapshot_json TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    indexes = [
        "CREATE INDEX IF NOT EXISTS ix_user_rossko_favorites_user ON user_rossko_favorites (user_id)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_rossko_favorites_user_part ON user_rossko_favorites (user_id, brand_normalized, partnumber_normalized)",
    ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in indexes:
            conn.execute(text(stmt))

    logger.info("Applied user_rossko_favorites table patch")


def ensure_garage_order_pickup_columns() -> None:
    """Pickup verification columns for used/new garage orders."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    ts_type = "TIMESTAMPTZ" if engine.dialect.name == "postgresql" else "DATETIME"
    int_default = "INTEGER NOT NULL DEFAULT 0"

    columns_to_add = [
        ("pickup_code_hash", "VARCHAR(64)"),
        ("pickup_code_cipher", "TEXT"),
        ("pickup_code_created_at", ts_type),
        ("pickup_code_expires_at", ts_type),
        ("pickup_verified_at", ts_type),
        ("pickup_verify_attempts", int_default),
    ]

    for table in ("garage_used_orders", "garage_new_orders"):
        if table not in table_names:
            continue
        existing = {col["name"] for col in inspector.get_columns(table)}
        statements: list[str] = []
        for name, col_type in columns_to_add:
            if name in existing:
                continue
            statements.append(f"ALTER TABLE {table} ADD COLUMN {name} {col_type}")
        if not statements:
            continue
        with engine.begin() as conn:
            for stmt in statements:
                conn.execute(text(stmt))
        logger.info("Applied %s pickup columns patch", table)


def ensure_product_source_pending_id_column() -> None:
    """Link approved product back to pending id for legacy label QR redirects."""
    inspector = inspect(engine)
    if "products" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("products")}
    if "source_pending_id" in columns:
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE products ADD COLUMN source_pending_id INTEGER"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_products_source_pending_id ON products (source_pending_id)"))
    logger.info("Applied products.source_pending_id column patch")


def ensure_label_qr_links_table() -> None:
    """Durable pending↔product↔internal_code map for warehouse label QR."""
    inspector = inspect(engine)
    if "label_qr_links" in inspector.get_table_names():
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE label_qr_links (
                    id SERIAL PRIMARY KEY,
                    organization_id VARCHAR(10) NOT NULL,
                    internal_code VARCHAR(64) NOT NULL,
                    pending_product_id INTEGER,
                    product_id INTEGER,
                    rejected_product_id INTEGER,
                    created_at TIMESTAMPTZ DEFAULT NOW(),
                    updated_at TIMESTAMPTZ DEFAULT NOW()
                )
                """
            )
        )
        conn.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_label_qr_links_pending_product_id "
                "ON label_qr_links (pending_product_id) WHERE pending_product_id IS NOT NULL"
            )
        )
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_label_qr_links_internal_code ON label_qr_links (internal_code)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_label_qr_links_product_id ON label_qr_links (product_id)"))
        conn.execute(
            text("CREATE INDEX IF NOT EXISTS ix_label_qr_links_organization_id ON label_qr_links (organization_id)")
        )
    logger.info("Applied label_qr_links table patch")


def ensure_label_qr_links_backfill() -> None:
    """One-shot / idempotent recovery of label QR links for already printed stickers."""
    from app.db.database import SessionLocal
    from app.services.label_qr_link_service import backfill_label_qr_links

    db = SessionLocal()
    try:
        stats = backfill_label_qr_links(db)
        logger.info("label_qr_links backfill finished: %s", stats)
    except Exception:
        logger.exception("label_qr_links backfill failed")
        db.rollback()
    finally:
        db.close()


DEFAULT_PAYMENT_METHODS = (
    ("cash", "Наличные", "Оплата наличными при получении"),
    ("qr", "QR-код", "Оплата по QR-коду"),
    ("card", "Картой", "Оплата банковской картой"),
)


def ensure_payment_methods_tables() -> None:
    """Payment methods catalog + org M2M + order/stock_out payment columns."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    dialect = engine.dialect.name
    is_pg = dialect == "postgresql"

    with engine.begin() as conn:
        if "payment_methods" not in tables:
            if is_pg:
                conn.execute(
                    text(
                        """
                        CREATE TABLE payment_methods (
                            id SERIAL PRIMARY KEY,
                            code VARCHAR(50) NOT NULL UNIQUE,
                            name VARCHAR(255) NOT NULL,
                            description TEXT
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE payment_methods (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            code VARCHAR(50) NOT NULL UNIQUE,
                            name VARCHAR(255) NOT NULL,
                            description TEXT
                        )
                        """
                    )
                )
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_payment_methods_code ON payment_methods (code)"))
            logger.info("Created payment_methods table")

        if "organization_payment_methods" not in tables:
            if is_pg:
                conn.execute(
                    text(
                        """
                        CREATE TABLE organization_payment_methods (
                            id SERIAL PRIMARY KEY,
                            payment_method_id INTEGER REFERENCES payment_methods(id),
                            organization_id VARCHAR(10) REFERENCES organizations(id)
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE organization_payment_methods (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            payment_method_id INTEGER REFERENCES payment_methods(id),
                            organization_id VARCHAR(10) REFERENCES organizations(id)
                        )
                        """
                    )
                )
            logger.info("Created organization_payment_methods table")

        for code, name, description in DEFAULT_PAYMENT_METHODS:
            existing = conn.execute(
                text("SELECT id FROM payment_methods WHERE code = :code"),
                {"code": code},
            ).fetchone()
            if existing:
                continue
            conn.execute(
                text(
                    "INSERT INTO payment_methods (code, name, description) "
                    "VALUES (:code, :name, :description)"
                ),
                {"code": code, "name": name, "description": description},
            )
        logger.info("Ensured default payment methods seed")

    inspector = inspect(engine)
    if "garage_used_orders" in inspector.get_table_names():
        cols = {col["name"] for col in inspector.get_columns("garage_used_orders")}
        statements: list[str] = []
        if "payment_method_id" not in cols:
            statements.append("ALTER TABLE garage_used_orders ADD COLUMN payment_method_id INTEGER")
        if "payment_method_name" not in cols:
            statements.append("ALTER TABLE garage_used_orders ADD COLUMN payment_method_name VARCHAR(255)")
        if "paid_at" not in cols:
            if is_pg:
                statements.append("ALTER TABLE garage_used_orders ADD COLUMN paid_at TIMESTAMPTZ")
            else:
                statements.append("ALTER TABLE garage_used_orders ADD COLUMN paid_at DATETIME")
        if statements:
            with engine.begin() as conn:
                for stmt in statements:
                    conn.execute(text(stmt))
            logger.info("Applied garage_used_orders payment columns patch")

    if "stock_out" in inspector.get_table_names():
        cols = {col["name"] for col in inspector.get_columns("stock_out")}
        if "payment_method" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE stock_out ADD COLUMN payment_method VARCHAR(255)"))
            logger.info("Applied stock_out.payment_method column patch")


def ensure_organization_drom_api_columns() -> None:
    """Add Drom price-list API credentials and sync status columns."""
    inspector = inspect(engine)
    if "organization_drom_integration" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("organization_drom_integration")}
    is_pg = engine.dialect.name == "postgresql"
    statements: list[str] = []

    def _add(col: str, ddl_type: str) -> None:
        if col in columns:
            return
        if is_pg:
            statements.append(
                f"ALTER TABLE organization_drom_integration ADD COLUMN IF NOT EXISTS {col} {ddl_type}"
            )
        else:
            statements.append(f"ALTER TABLE organization_drom_integration ADD COLUMN {col} {ddl_type}")

    _add("packet_id", "VARCHAR(64)")
    _add("api_key_encrypted", "TEXT")
    if is_pg:
        _add("auto_sync_enabled", "BOOLEAN NOT NULL DEFAULT TRUE")
        _add("last_sync_at", "TIMESTAMPTZ")
    else:
        _add("auto_sync_enabled", "BOOLEAN NOT NULL DEFAULT 1")
        _add("last_sync_at", "DATETIME")
    _add("last_sync_status", "INTEGER")
    _add("last_sync_error", "VARCHAR(1000)")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            try:
                conn.execute(text(stmt))
            except Exception as exc:
                # Parallel gunicorn workers may race on first boot.
                msg = str(exc).lower()
                if "already exists" in msg or "duplicate column" in msg:
                    logger.info("Drom column patch already applied concurrently: %s", stmt)
                    continue
                raise
    logger.info("Applied organization_drom_integration API column patches: %s", statements)


def ensure_seo_new_parts_sync_settings_table() -> None:
    """Create seo_new_parts_sync_settings singleton (id=1) for runtime SEO rate controls."""
    inspector = inspect(engine)
    if "seo_new_parts_sync_settings" in inspector.get_table_names():
        _seed_seo_sync_settings_row()
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE seo_new_parts_sync_settings (
            id INTEGER PRIMARY KEY,
            daily_limit INTEGER,
            batch_interval_minutes INTEGER,
            batch_size INTEGER,
            rossko_delay_sec DOUBLE PRECISION,
            seed_precheck_daily INTEGER,
            seed_precheck_interval_minutes INTEGER,
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            updated_by_user_id INTEGER REFERENCES users(id)
        )
        """
    else:
        ddl = """
        CREATE TABLE seo_new_parts_sync_settings (
            id INTEGER PRIMARY KEY,
            daily_limit INTEGER,
            batch_interval_minutes INTEGER,
            batch_size INTEGER,
            rossko_delay_sec REAL,
            seed_precheck_daily INTEGER,
            seed_precheck_interval_minutes INTEGER,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_by_user_id INTEGER REFERENCES users(id)
        )
        """
    with engine.begin() as conn:
        conn.execute(text(ddl))
    logger.info("Created seo_new_parts_sync_settings table")
    _seed_seo_sync_settings_row()


def _seed_seo_sync_settings_row() -> None:
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO seo_new_parts_sync_settings (id)
                SELECT 1
                WHERE NOT EXISTS (SELECT 1 FROM seo_new_parts_sync_settings WHERE id = 1)
                """
            )
        )


def ensure_site_payments_table() -> None:
    """Create site_payments table for admin site service billing."""
    inspector = inspect(engine)
    if "site_payments" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE site_payments (
            id SERIAL PRIMARY KEY,
            title VARCHAR(255) NOT NULL,
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            duration_days INTEGER NOT NULL,
            monthly_amount NUMERIC(12, 2) NOT NULL,
            total_amount NUMERIC(12, 2) NOT NULL,
            amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0,
            comment TEXT,
            status VARCHAR(32) NOT NULL DEFAULT 'active',
            created_by_id INTEGER REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE site_payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title VARCHAR(255) NOT NULL,
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            duration_days INTEGER NOT NULL,
            monthly_amount NUMERIC(12, 2) NOT NULL,
            total_amount NUMERIC(12, 2) NOT NULL,
            amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0,
            comment TEXT,
            status VARCHAR(32) NOT NULL DEFAULT 'active',
            created_by_id INTEGER REFERENCES users(id),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))

    logger.info("Applied site_payments table patch")


def ensure_site_payment_ledger_table() -> None:
    """Create site_payment_ledger for partial payment history."""
    inspector = inspect(engine)
    if "site_payment_ledger" in inspector.get_table_names():
        return
    if "site_payments" not in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE site_payment_ledger (
            id SERIAL PRIMARY KEY,
            payment_id INTEGER NOT NULL REFERENCES site_payments(id) ON DELETE CASCADE,
            amount NUMERIC(12, 2) NOT NULL,
            note TEXT,
            created_by_id INTEGER REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE site_payment_ledger (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            payment_id INTEGER NOT NULL REFERENCES site_payments(id) ON DELETE CASCADE,
            amount NUMERIC(12, 2) NOT NULL,
            note TEXT,
            created_by_id INTEGER REFERENCES users(id),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))

    logger.info("Applied site_payment_ledger table patch")


def ensure_inspection_bookings_table() -> None:
    """Create inspection_bookings for autoservice tech-inspection requests."""
    inspector = inspect(engine)
    if "inspection_bookings" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE inspection_bookings (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            client_request_id VARCHAR(64),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32),
            preferred_date DATE NOT NULL,
            preferred_time TIME,
            vehicle_make VARCHAR(80),
            vehicle_model VARCHAR(120),
            status VARCHAR(32) NOT NULL DEFAULT 'new',
            source VARCHAR(32) NOT NULL,
            created_by_user_id INTEGER REFERENCES users(id),
            notes TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE inspection_bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            client_request_id VARCHAR(64),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32),
            preferred_date DATE NOT NULL,
            preferred_time TIME,
            vehicle_make VARCHAR(80),
            vehicle_model VARCHAR(120),
            status VARCHAR(32) NOT NULL DEFAULT 'new',
            source VARCHAR(32) NOT NULL,
            created_by_user_id INTEGER REFERENCES users(id),
            notes TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))

    logger.info("Applied inspection_bookings table patch")


def ensure_inspection_booking_dedup_columns() -> None:
    """client_request_id для идемпотентности создания заявок (ретраи/двойной тап)
    + частичный уникальный индекс по (organization_id, client_request_id)."""
    inspector = inspect(engine)
    if "inspection_bookings" not in inspector.get_table_names():
        return
    existing = {c["name"] for c in inspector.get_columns("inspection_bookings")}
    with engine.begin() as conn:
        if "client_request_id" not in existing:
            conn.execute(
                text(
                    "ALTER TABLE inspection_bookings "
                    "ADD COLUMN client_request_id VARCHAR(64)"
                )
            )
        existing_indexes = {
            ix["name"] for ix in inspector.get_indexes("inspection_bookings")
        }
        if "ux_inspection_bookings_org_req" not in existing_indexes:
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX ux_inspection_bookings_org_req "
                    "ON inspection_bookings (organization_id, client_request_id) "
                    "WHERE client_request_id IS NOT NULL"
                )
            )
    logger.info("Applied inspection_bookings dedup columns patch")


def ensure_autoservice_clients_table() -> None:
    """Create autoservice_clients for service consent / guest clients."""
    inspector = inspect(engine)
    if "autoservice_clients" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_clients (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            user_id INTEGER REFERENCES users(id),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'active',
            source VARCHAR(32) NOT NULL,
            consented_at TIMESTAMPTZ NOT NULL,
            created_by_user_id INTEGER REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_autoservice_clients_org_phone UNIQUE (organization_id, phone)
        )
        """
        index_ddl = """
        CREATE UNIQUE INDEX uq_autoservice_clients_org_user
        ON autoservice_clients (organization_id, user_id)
        WHERE user_id IS NOT NULL
        """
    else:
        ddl = """
        CREATE TABLE autoservice_clients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            user_id INTEGER REFERENCES users(id),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'active',
            source VARCHAR(32) NOT NULL,
            consented_at DATETIME NOT NULL,
            created_by_user_id INTEGER REFERENCES users(id),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_autoservice_clients_org_phone UNIQUE (organization_id, phone)
        )
        """
        index_ddl = None

    with engine.begin() as conn:
        conn.execute(text(ddl))
        if index_ddl:
            conn.execute(text(index_ddl))

    logger.info("Applied autoservice_clients table patch")


def ensure_autoservice_tariff_applications_table() -> None:
    """Create autoservice_tariff_applications for org tariff requests."""
    inspector = inspect(engine)
    if "autoservice_tariff_applications" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_tariff_applications (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            applicant_user_id INTEGER NOT NULL REFERENCES users(id),
            contact_name VARCHAR(160) NOT NULL,
            contact_phone VARCHAR(32) NOT NULL,
            message TEXT,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            rejection_reason TEXT,
            reviewed_by_user_id INTEGER REFERENCES users(id),
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE autoservice_tariff_applications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            applicant_user_id INTEGER NOT NULL REFERENCES users(id),
            contact_name VARCHAR(160) NOT NULL,
            contact_phone VARCHAR(32) NOT NULL,
            message TEXT,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            rejection_reason TEXT,
            reviewed_by_user_id INTEGER REFERENCES users(id),
            reviewed_at DATETIME,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))

    logger.info("Applied autoservice_tariff_applications table patch")


def ensure_garage_vehicles_table() -> None:
    """Create garage_vehicles for autoservice client cars."""
    inspector = inspect(engine)
    if "garage_vehicles" in inspector.get_table_names():
        return
    if "autoservice_clients" not in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE garage_vehicles (
            id SERIAL PRIMARY KEY,
            client_id INTEGER NOT NULL REFERENCES autoservice_clients(id) ON DELETE CASCADE,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            vin VARCHAR(17),
            make VARCHAR(80) NOT NULL,
            model VARCHAR(80),
            year INTEGER,
            color VARCHAR(40),
            plate VARCHAR(20),
            notes TEXT,
            source VARCHAR(32) NOT NULL DEFAULT 'manual',
            laximo_catalog VARCHAR(64),
            laximo_vehicle_id VARCHAR(64),
            laximo_attributes JSONB,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_garage_vehicles_client_vin UNIQUE (client_id, vin)
        )
        """
        index_ddl = """
        CREATE UNIQUE INDEX uq_garage_vehicles_client_vin_not_null
        ON garage_vehicles (client_id, vin)
        WHERE vin IS NOT NULL
        """
    else:
        ddl = """
        CREATE TABLE garage_vehicles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id INTEGER NOT NULL REFERENCES autoservice_clients(id) ON DELETE CASCADE,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            vin VARCHAR(17),
            make VARCHAR(80) NOT NULL,
            model VARCHAR(80),
            year INTEGER,
            color VARCHAR(40),
            plate VARCHAR(20),
            notes TEXT,
            source VARCHAR(32) NOT NULL DEFAULT 'manual',
            laximo_catalog VARCHAR(64),
            laximo_vehicle_id VARCHAR(64),
            laximo_attributes JSON,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_garage_vehicles_client_vin UNIQUE (client_id, vin)
        )
        """
        index_ddl = None

    with engine.begin() as conn:
        conn.execute(text(ddl))
        if index_ddl:
            try:
                conn.execute(text(index_ddl))
            except Exception:
                pass

    logger.info("Applied garage_vehicles table patch")


def ensure_garage_vehicle_laximo_columns() -> None:
    """Add Laximo catalog/vehicle_id/attributes snapshot columns to garage_vehicles."""
    inspector = inspect(engine)
    if "garage_vehicles" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("garage_vehicles")}
    statements = []
    is_pg = engine.dialect.name == "postgresql"

    if "laximo_catalog" not in columns:
        statements.append(
            "ALTER TABLE garage_vehicles ADD COLUMN laximo_catalog VARCHAR(64)"
        )
    if "laximo_vehicle_id" not in columns:
        statements.append(
            "ALTER TABLE garage_vehicles ADD COLUMN laximo_vehicle_id VARCHAR(64)"
        )
    if "laximo_attributes" not in columns:
        col_type = "JSONB" if is_pg else "JSON"
        statements.append(
            f"ALTER TABLE garage_vehicles ADD COLUMN laximo_attributes {col_type}"
        )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info(
        "Applied garage_vehicles laximo column patches: %s",
        statements,
    )


def ensure_garage_vehicles_model_nullable() -> None:
    """Allow garage vehicles to be created without a model."""
    inspector = inspect(engine)
    if "garage_vehicles" not in inspector.get_table_names():
        return
    columns = {col["name"]: col for col in inspector.get_columns("garage_vehicles")}
    model_col = columns.get("model")
    if model_col is None or model_col.get("nullable"):
        return
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE garage_vehicles ALTER COLUMN model DROP NOT NULL"))
    logger.info("Applied garage_vehicles model nullable patch")


def ensure_autoservice_settings_table() -> None:
    """Create autoservice_settings (one row per org, lifts_count)."""
    inspector = inspect(engine)
    if "autoservice_settings" in inspector.get_table_names():
        return
    if "organizations" not in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_settings (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL UNIQUE REFERENCES organizations(id),
            lifts_count INTEGER NOT NULL DEFAULT 0,
            vat_rate NUMERIC(5,2) NOT NULL DEFAULT 22,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE autoservice_settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL UNIQUE REFERENCES organizations(id),
            lifts_count INTEGER NOT NULL DEFAULT 0,
            vat_rate NUMERIC(5,2) NOT NULL DEFAULT 22,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))

    logger.info("Applied autoservice_settings table patch")


def ensure_autoservice_settings_public_columns() -> None:
    """Add public_name/public_description to autoservice_settings for the welcome page."""
    inspector = inspect(engine)
    if "autoservice_settings" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("autoservice_settings")}
    statements = []
    if "public_name" not in columns:
        statements.append(
            "ALTER TABLE autoservice_settings ADD COLUMN public_name VARCHAR(160)"
        )
    if "public_description" not in columns:
        statements.append(
            "ALTER TABLE autoservice_settings ADD COLUMN public_description TEXT"
        )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied autoservice_settings public column patches: %s", statements)


def ensure_autoservice_settings_vat_rate_column() -> None:
    """Add vat_rate to autoservice_settings (default 22 for all orgs)."""
    inspector = inspect(engine)
    if "autoservice_settings" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_settings")}
    if "vat_rate" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text("ALTER TABLE autoservice_settings ADD COLUMN vat_rate NUMERIC(5,2) NOT NULL DEFAULT 22")
        )
    logger.info("Applied autoservice_settings.vat_rate column patch")


def ensure_repair_orders_vat_rate_column() -> None:
    """Add vat_rate snapshot to repair_orders (22 matches previous hardcoded rate)."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    if "vat_rate" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text("ALTER TABLE repair_orders ADD COLUMN vat_rate NUMERIC(5,2) NOT NULL DEFAULT 22")
        )
    logger.info("Applied repair_orders.vat_rate column patch")


def ensure_repair_bookings_table() -> None:
    """Create repair_bookings for client repair slot requests."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "repair_bookings" in tables:
        return
    if "autoservice_clients" not in tables:
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE repair_bookings (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            client_id INTEGER REFERENCES autoservice_clients(id),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32) NOT NULL,
            preferred_date DATE NOT NULL,
            comment TEXT,
            status VARCHAR(32) NOT NULL DEFAULT 'new',
            source VARCHAR(32) NOT NULL DEFAULT 'client',
            created_by_user_id INTEGER REFERENCES users(id),
            staff_notes TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE repair_bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            client_id INTEGER REFERENCES autoservice_clients(id),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32) NOT NULL,
            preferred_date DATE NOT NULL,
            comment TEXT,
            status VARCHAR(32) NOT NULL DEFAULT 'new',
            source VARCHAR(32) NOT NULL DEFAULT 'client',
            created_by_user_id INTEGER REFERENCES users(id),
            staff_notes TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))
        conn.execute(
            text(
                "CREATE INDEX ix_repair_bookings_preferred_date "
                "ON repair_bookings (preferred_date)"
            )
        )

    logger.info("Applied repair_bookings table patch")


def ensure_repair_bookings_garage_vehicle_column() -> None:
    """Add optional garage_vehicle_id to repair_bookings."""
    inspector = inspect(engine)
    if "repair_bookings" not in inspector.get_table_names():
        return
    if "garage_vehicles" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("repair_bookings")}
    if "garage_vehicle_id" in columns:
        return

    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE repair_bookings "
                "ADD COLUMN garage_vehicle_id INTEGER REFERENCES garage_vehicles(id)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX ix_repair_bookings_garage_vehicle_id "
                "ON repair_bookings (garage_vehicle_id)"
            )
        )

    logger.info("Applied repair_bookings garage_vehicle_id column patch")


def ensure_repair_orders_tables() -> None:
    """Create repair_orders and repair_order_assignees for autoservice repair journal."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "repair_orders" in tables and "repair_order_assignees" in tables:
        return
    if "autoservice_clients" not in tables or "garage_vehicles" not in tables:
        return

    if engine.dialect.name == "postgresql":
        orders_ddl = """
        CREATE TABLE IF NOT EXISTS repair_orders (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            order_number VARCHAR(32) NOT NULL,
            client_id INTEGER NOT NULL REFERENCES autoservice_clients(id),
            vehicle_id INTEGER REFERENCES garage_vehicles(id),
            client_comment TEXT,
            scheduled_at TIMESTAMPTZ NOT NULL,
            accepted_by_user_id INTEGER NOT NULL REFERENCES users(id),
            vat_rate NUMERIC(5,2) NOT NULL DEFAULT 22,
            status VARCHAR(32) NOT NULL DEFAULT 'open',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
        assignees_ddl = """
        CREATE TABLE IF NOT EXISTS repair_order_assignees (
            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            PRIMARY KEY (order_id, user_id)
        )
        """
    else:
        orders_ddl = """
        CREATE TABLE IF NOT EXISTS repair_orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            order_number VARCHAR(32) NOT NULL,
            client_id INTEGER NOT NULL REFERENCES autoservice_clients(id),
            vehicle_id INTEGER REFERENCES garage_vehicles(id),
            client_comment TEXT,
            scheduled_at DATETIME NOT NULL,
            accepted_by_user_id INTEGER NOT NULL REFERENCES users(id),
            vat_rate NUMERIC(5,2) NOT NULL DEFAULT 22,
            status VARCHAR(32) NOT NULL DEFAULT 'open',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        assignees_ddl = """
        CREATE TABLE IF NOT EXISTS repair_order_assignees (
            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            PRIMARY KEY (order_id, user_id)
        )
        """

    index_ddl = [
        "CREATE INDEX IF NOT EXISTS ix_repair_orders_organization_id ON repair_orders (organization_id)",
        "CREATE INDEX IF NOT EXISTS ix_repair_orders_client_id ON repair_orders (client_id)",
        "CREATE INDEX IF NOT EXISTS ix_repair_orders_vehicle_id ON repair_orders (vehicle_id)",
        "CREATE INDEX IF NOT EXISTS ix_repair_orders_status ON repair_orders (status)",
        "CREATE INDEX IF NOT EXISTS ix_repair_orders_scheduled_at ON repair_orders (scheduled_at)",
    ]

    with engine.begin() as conn:
        if "repair_orders" not in tables:
            conn.execute(text(orders_ddl))
            for ddl in index_ddl:
                try:
                    conn.execute(text(ddl))
                except Exception:
                    pass
        if "repair_order_assignees" not in tables:
            conn.execute(text(assignees_ddl))

    logger.info("Applied repair_orders tables patch")


def ensure_repair_order_lines_tables() -> None:
    """Add staff_comment + repair_order_works + repair_order_client_parts."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "repair_orders" not in tables:
        return

    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    with engine.begin() as conn:
        if "staff_comment" not in columns:
            conn.execute(text("ALTER TABLE repair_orders ADD COLUMN staff_comment TEXT"))

        if "repair_order_works" not in tables:
            if engine.dialect.name == "postgresql":
                conn.execute(
                    text(
                        """
                        CREATE TABLE repair_order_works (
                            id SERIAL PRIMARY KEY,
                            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
                            position INTEGER NOT NULL DEFAULT 1,
                            title VARCHAR(255) NOT NULL,
                            qty INTEGER NOT NULL DEFAULT 1,
                            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
                            executor_user_id INTEGER REFERENCES users(id)
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE repair_order_works (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
                            position INTEGER NOT NULL DEFAULT 1,
                            title VARCHAR(255) NOT NULL,
                            qty INTEGER NOT NULL DEFAULT 1,
                            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
                            executor_user_id INTEGER REFERENCES users(id)
                        )
                        """
                    )
                )
            try:
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_repair_order_works_order_id "
                        "ON repair_order_works (order_id)"
                    )
                )
            except Exception:
                pass

        if "repair_order_client_parts" not in tables:
            if engine.dialect.name == "postgresql":
                conn.execute(
                    text(
                        """
                        CREATE TABLE repair_order_client_parts (
                            id SERIAL PRIMARY KEY,
                            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
                            position INTEGER NOT NULL DEFAULT 1,
                            title VARCHAR(255) NOT NULL,
                            qty INTEGER NOT NULL DEFAULT 1,
                            unit VARCHAR(16) NOT NULL DEFAULT 'pcs'
                        )
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        CREATE TABLE repair_order_client_parts (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
                            position INTEGER NOT NULL DEFAULT 1,
                            title VARCHAR(255) NOT NULL,
                            qty INTEGER NOT NULL DEFAULT 1,
                            unit VARCHAR(16) NOT NULL DEFAULT 'pcs'
                        )
                        """
                    )
                )
            try:
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_repair_order_client_parts_order_id "
                        "ON repair_order_client_parts (order_id)"
                    )
                )
            except Exception:
                pass

    logger.info("Applied repair_order lines tables patch")


def ensure_repair_order_shop_parts_table() -> None:
    """Create repair_order_shop_parts for executor parts with markup."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "repair_order_shop_parts" in tables:
        return
    if "repair_orders" not in tables:
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE repair_order_shop_parts (
            id SERIAL PRIMARY KEY,
            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
            position INTEGER NOT NULL DEFAULT 1,
            title VARCHAR(255) NOT NULL,
            qty NUMERIC(12, 3) NOT NULL DEFAULT 1,
            unit VARCHAR(16) NOT NULL DEFAULT 'pcs',
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            markup_percent NUMERIC(6, 2) NOT NULL DEFAULT 5,
            client_unit_price_override NUMERIC(12, 2),
            source VARCHAR(32) NOT NULL DEFAULT 'manual',
            product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
            brand VARCHAR(120),
            partnumber VARCHAR(120),
            rossko_brand VARCHAR(120),
            rossko_partnumber VARCHAR(120),
            cart_item_type VARCHAR(16),
            cart_item_id INTEGER
        )
        """
    else:
        ddl = """
        CREATE TABLE repair_order_shop_parts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
            position INTEGER NOT NULL DEFAULT 1,
            title VARCHAR(255) NOT NULL,
            qty NUMERIC(12, 3) NOT NULL DEFAULT 1,
            unit VARCHAR(16) NOT NULL DEFAULT 'pcs',
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            markup_percent NUMERIC(6, 2) NOT NULL DEFAULT 5,
            client_unit_price_override NUMERIC(12, 2),
            source VARCHAR(32) NOT NULL DEFAULT 'manual',
            product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
            brand VARCHAR(120),
            partnumber VARCHAR(120),
            rossko_brand VARCHAR(120),
            rossko_partnumber VARCHAR(120),
            cart_item_type VARCHAR(16),
            cart_item_id INTEGER
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))
        try:
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_repair_order_shop_parts_order_id "
                    "ON repair_order_shop_parts (order_id)"
                )
            )
        except Exception:
            pass

    logger.info("Applied repair_order_shop_parts table patch")


def ensure_repair_order_shop_parts_extended() -> None:
    """Extend repair_order_shop_parts: unit, decimal qty, brand/article, cart provenance."""
    inspector = inspect(engine)
    if "repair_order_shop_parts" not in inspector.get_table_names():
        return

    columns = {col["name"]: col for col in inspector.get_columns("repair_order_shop_parts")}
    statements: list[str] = []

    if "unit" not in columns:
        statements.append(
            "ALTER TABLE repair_order_shop_parts ADD COLUMN unit VARCHAR(16) NOT NULL DEFAULT 'pcs'"
        )
    if "brand" not in columns:
        statements.append("ALTER TABLE repair_order_shop_parts ADD COLUMN brand VARCHAR(120)")
    if "partnumber" not in columns:
        statements.append("ALTER TABLE repair_order_shop_parts ADD COLUMN partnumber VARCHAR(120)")
    if "cart_item_type" not in columns:
        statements.append("ALTER TABLE repair_order_shop_parts ADD COLUMN cart_item_type VARCHAR(16)")
    if "cart_item_id" not in columns:
        statements.append("ALTER TABLE repair_order_shop_parts ADD COLUMN cart_item_id INTEGER")
    if "client_unit_price_override" not in columns:
        statements.append(
            "ALTER TABLE repair_order_shop_parts "
            "ADD COLUMN client_unit_price_override NUMERIC(12,2)"
        )

    if engine.dialect.name == "postgresql" and "qty" in columns:
        qty_type = str(columns["qty"]["type"]).upper()
        if "INT" in qty_type and "NUMERIC" not in qty_type:
            statements.append(
                "ALTER TABLE repair_order_shop_parts "
                "ALTER COLUMN qty TYPE NUMERIC(12,3) USING qty::numeric"
            )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        conn.execute(
            text(
                "UPDATE repair_order_shop_parts SET unit = 'pcs' "
                "WHERE unit IS NULL OR unit = ''"
            )
        )

    logger.info("Applied repair_order_shop_parts extended patch")


def ensure_repair_order_client_parts_unit() -> None:
    """Add unit column to repair_order_client_parts."""
    inspector = inspect(engine)
    if "repair_order_client_parts" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("repair_order_client_parts")}
    if "unit" in columns:
        return

    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE repair_order_client_parts "
                "ADD COLUMN unit VARCHAR(16) NOT NULL DEFAULT 'pcs'"
            )
        )
        conn.execute(
            text(
                "UPDATE repair_order_client_parts SET unit = 'pcs' "
                "WHERE unit IS NULL OR unit = ''"
            )
        )

    logger.info("Applied repair_order_client_parts unit patch")


def ensure_repair_order_stage10() -> None:
    """Add lift_number and migrate repair order statuses for stage 10."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    with engine.begin() as conn:
        if "lift_number" not in columns:
            conn.execute(text("ALTER TABLE repair_orders ADD COLUMN lift_number INTEGER"))
        conn.execute(
            text("UPDATE repair_orders SET status = 'accepted' WHERE status = 'open'")
        )
        conn.execute(
            text("UPDATE repair_orders SET status = 'issued' WHERE status = 'completed'")
        )

    logger.info("Applied repair_order stage10 patch")


def ensure_autoservice_lifts_tables() -> None:
    """Create autoservice_lifts, add lift_id/scheduled_end_at, migrate lifts_count data."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())

    if "autoservice_lifts" not in tables:
        if "organizations" not in tables:
            return
        if engine.dialect.name == "postgresql":
            ddl = """
            CREATE TABLE autoservice_lifts (
                id SERIAL PRIMARY KEY,
                organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                name VARCHAR(120) NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 1,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                archived_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                CONSTRAINT uq_autoservice_lift_org_name UNIQUE (organization_id, name)
            )
            """
        else:
            ddl = """
            CREATE TABLE autoservice_lifts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                name VARCHAR(120) NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 1,
                is_active BOOLEAN NOT NULL DEFAULT 1,
                archived_at DATETIME,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (organization_id, name)
            )
            """
        with engine.begin() as conn:
            conn.execute(text(ddl))
        logger.info("Applied autoservice_lifts table patch")
        tables.add("autoservice_lifts")

    if "repair_orders" in tables:
        columns = {col["name"] for col in inspector.get_columns("repair_orders")}
        alter_stmts = []
        if "lift_id" not in columns:
            alter_stmts.append(
                "ALTER TABLE repair_orders ADD COLUMN lift_id INTEGER REFERENCES autoservice_lifts(id)"
            )
        if "scheduled_end_at" not in columns:
            end_type = "TIMESTAMPTZ" if engine.dialect.name == "postgresql" else "DATETIME"
            alter_stmts.append(
                f"ALTER TABLE repair_orders ADD COLUMN scheduled_end_at {end_type}"
            )
        if alter_stmts:
            with engine.begin() as conn:
                for stmt in alter_stmts:
                    conn.execute(text(stmt))
            logger.info("Applied repair_orders lift columns patch: %s", alter_stmts)

    if "autoservice_lifts" not in tables or "autoservice_settings" not in tables:
        return

    with engine.begin() as conn:
        active_literal = "TRUE" if engine.dialect.name == "postgresql" else "1"
        settings_rows = conn.execute(
            text(
                "SELECT organization_id, lifts_count FROM autoservice_settings WHERE lifts_count > 0"
            )
        ).fetchall()
        for org_id, lifts_count in settings_rows:
            org_id = str(org_id)
            count = int(lifts_count or 0)
            if count <= 0:
                continue
            existing = conn.execute(
                text(
                    "SELECT COUNT(*) FROM autoservice_lifts WHERE organization_id = :org_id"
                ),
                {"org_id": org_id},
            ).scalar()
            if int(existing or 0) > 0:
                continue
            for n in range(1, count + 1):
                conn.execute(
                    text(
                        """
                        INSERT INTO autoservice_lifts (organization_id, name, sort_order, is_active)
                        VALUES (:org_id, :name, :sort_order, """
                        + active_literal
                        + """)
                        """
                    ),
                    {
                        "org_id": org_id,
                        "name": f"Подъёмник №{n}",
                        "sort_order": n,
                    },
                )

        order_rows = conn.execute(
            text(
                """
                SELECT ro.id, ro.organization_id, ro.lift_number
                FROM repair_orders ro
                WHERE ro.lift_number IS NOT NULL AND ro.lift_id IS NULL
                """
            )
        ).fetchall()
        for order_id, org_id, lift_number in order_rows:
            lift_row = conn.execute(
                text(
                    """
                    SELECT id FROM autoservice_lifts
                    WHERE organization_id = :org_id AND sort_order = :sort_order
                    LIMIT 1
                    """
                ),
                {"org_id": str(org_id), "sort_order": int(lift_number)},
            ).fetchone()
            if lift_row:
                conn.execute(
                    text("UPDATE repair_orders SET lift_id = :lift_id WHERE id = :order_id"),
                    {"lift_id": lift_row[0], "order_id": order_id},
                )

    logger.info("Applied autoservice_lifts data migration patch")


def ensure_autoservice_works_and_employees_tables() -> None:
    """Work catalog, service employees, work executors, payroll accruals, status migration."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    is_pg = engine.dialect.name == "postgresql"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    bool_true = "TRUE" if is_pg else "1"
    numeric = "NUMERIC(12, 2)" if is_pg else "REAL"

    if "organizations" not in tables:
        return

    if "autoservice_works" not in tables:
        ddl = f"""
        CREATE TABLE autoservice_works (
            id {"SERIAL" if is_pg else "INTEGER"} PRIMARY KEY{" AUTOINCREMENT" if not is_pg else ""},
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            name VARCHAR(255) NOT NULL,
            default_unit_price {numeric} NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 1,
            is_active BOOLEAN NOT NULL DEFAULT {bool_true},
            created_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"},
            updated_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"},
            {"CONSTRAINT uq_autoservice_work_org_name UNIQUE (organization_id, name)" if is_pg else "UNIQUE (organization_id, name)"}
        )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
        logger.info("Applied autoservice_works table patch")
        tables.add("autoservice_works")

    if "autoservice_service_employees" not in tables:
        ddl = f"""
        CREATE TABLE autoservice_service_employees (
            id {"SERIAL" if is_pg else "INTEGER"} PRIMARY KEY{" AUTOINCREMENT" if not is_pg else ""},
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32),
            position VARCHAR(80),
            salary_type VARCHAR(32) NOT NULL DEFAULT 'percent_work',
            salary_amount {numeric} NOT NULL DEFAULT 0,
            work_percent {numeric} NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT {bool_true},
            created_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"},
            updated_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"}
        )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
        logger.info("Applied autoservice_service_employees table patch")
        tables.add("autoservice_service_employees")

    if "repair_order_works" in tables:
        columns = {col["name"] for col in inspector.get_columns("repair_order_works")}
        if "catalog_work_id" not in columns and "autoservice_works" in tables:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE repair_order_works "
                        "ADD COLUMN catalog_work_id INTEGER REFERENCES autoservice_works(id)"
                    )
                )
            logger.info("Applied repair_order_works catalog_work_id patch")

    if "repair_order_work_executors" not in tables and "repair_order_works" in tables:
        ddl = f"""
        CREATE TABLE repair_order_work_executors (
            id {"SERIAL" if is_pg else "INTEGER"} PRIMARY KEY{" AUTOINCREMENT" if not is_pg else ""},
            work_id INTEGER NOT NULL REFERENCES repair_order_works(id) ON DELETE CASCADE,
            employee_id INTEGER NOT NULL REFERENCES autoservice_service_employees(id) ON DELETE CASCADE,
            percent {numeric} NOT NULL DEFAULT 0
        )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            if is_pg:
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_repair_order_work_executors_work_id "
                        "ON repair_order_work_executors (work_id)"
                    )
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_repair_order_work_executors_employee_id "
                        "ON repair_order_work_executors (employee_id)"
                    )
                )
        logger.info("Applied repair_order_work_executors table patch")
        tables.add("repair_order_work_executors")

    if "autoservice_payroll_accruals" not in tables:
        ddl = f"""
        CREATE TABLE autoservice_payroll_accruals (
            id {"SERIAL" if is_pg else "INTEGER"} PRIMARY KEY{" AUTOINCREMENT" if not is_pg else ""},
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            employee_id INTEGER NOT NULL REFERENCES autoservice_service_employees(id) ON DELETE CASCADE,
            order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
            work_id INTEGER REFERENCES repair_order_works(id) ON DELETE SET NULL,
            work_title VARCHAR(255),
            accrual_type VARCHAR(32) NOT NULL,
            amount {numeric} NOT NULL DEFAULT 0,
            accrued_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"}
        )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
        logger.info("Applied autoservice_payroll_accruals table patch")

    if "autoservice_payroll_accruals" in tables:
        accrual_columns = {col["name"] for col in inspector.get_columns("autoservice_payroll_accruals")}
        if "work_title" not in accrual_columns:
            with engine.begin() as conn:
                conn.execute(
                    text("ALTER TABLE autoservice_payroll_accruals ADD COLUMN work_title VARCHAR(255)")
                )
            logger.info("Applied autoservice_payroll_accruals work_title patch")

    if "repair_orders" in tables:
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE repair_orders SET status = 'pending' WHERE status IN ('accepted', 'open')")
            )
            conn.execute(
                text("UPDATE repair_orders SET status = 'completed' WHERE status IN ('ready', 'issued', 'completed')")
            )
        logger.info("Applied repair order status migration patch")


def _has_repair_order_org_number_unique(inspector) -> bool:
    target = ["organization_id", "order_number"]
    if _index_exists(inspector, "repair_orders", "uq_repair_orders_org_order_number"):
        return True
    for uc in inspector.get_unique_constraints("repair_orders"):
        if list(uc.get("column_names") or []) == target:
            return True
    for idx in inspector.get_indexes("repair_orders"):
        if idx.get("unique") and list(idx.get("column_names") or []) == target:
            return True
    return False


def ensure_repair_order_numbers_per_org() -> None:
    """Switch repair order numbers to plain per-organization sequences (1, 2, 3…)."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    if _has_repair_order_org_number_unique(inspector):
        return
    if _index_exists(inspector, "repair_orders", "uq_repair_orders_org_order_number_year"):
        return

    dialect = engine.dialect.name

    with engine.begin() as conn:
        if dialect == "postgresql":
            for uc in inspector.get_unique_constraints("repair_orders"):
                cols = list(uc.get("column_names") or [])
                if cols == ["order_number"]:
                    conn.execute(
                        text(f'ALTER TABLE repair_orders DROP CONSTRAINT "{uc["name"]}"')
                    )
            for idx in inspector.get_indexes("repair_orders"):
                if idx.get("unique") and list(idx.get("column_names") or []) == ["order_number"]:
                    conn.execute(text(f'DROP INDEX IF EXISTS "{idx["name"]}"'))
        else:
            for row in conn.execute(text("PRAGMA index_list('repair_orders')")).fetchall():
                # PRAGMA index_list: seq, name, unique, origin, partial
                name = row[1]
                is_unique = bool(row[2])
                if not is_unique:
                    continue
                cols = [
                    info[2]
                    for info in conn.execute(text(f"PRAGMA index_info('{name}')")).fetchall()
                ]
                if cols == ["order_number"]:
                    conn.execute(text(f'DROP INDEX IF EXISTS "{name}"'))

        orgs = conn.execute(
            text("SELECT DISTINCT organization_id FROM repair_orders ORDER BY organization_id")
        ).fetchall()
        for (org_id,) in orgs:
            order_ids = [
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT id FROM repair_orders "
                        "WHERE organization_id = :org "
                        "ORDER BY id ASC"
                    ),
                    {"org": org_id},
                ).fetchall()
            ]
            for seq, order_id in enumerate(order_ids, start=1):
                conn.execute(
                    text(
                        "UPDATE repair_orders SET order_number = :num WHERE id = :id"
                    ),
                    {"num": f"__mig_{org_id}_{seq}", "id": order_id},
                )
            for seq, order_id in enumerate(order_ids, start=1):
                conn.execute(
                    text(
                        "UPDATE repair_orders SET order_number = :num WHERE id = :id"
                    ),
                    {"num": str(seq), "id": order_id},
                )

        conn.execute(
            text(
                "CREATE UNIQUE INDEX uq_repair_orders_org_order_number "
                "ON repair_orders (organization_id, order_number)"
            )
        )

    logger.info("Applied repair order per-organization numbering patch")


def ensure_repair_order_yearly_numbering() -> None:
    """Order numbers restart each year: uniqueness scoped to (org, number, created year)."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return

    is_pg = engine.dialect.name == "postgresql"
    year_expr = "EXTRACT(YEAR FROM created_at)" if is_pg else "strftime('%Y', created_at)"
    new_index = "uq_repair_orders_org_order_number_year"
    target_cols = ["organization_id", "order_number"]

    constraint_names = [
        uc["name"]
        for uc in inspector.get_unique_constraints("repair_orders")
        if list(uc.get("column_names") or []) == target_cols
    ]
    index_names = [
        idx["name"]
        for idx in inspector.get_indexes("repair_orders")
        if idx.get("unique")
        and list(idx.get("column_names") or []) == target_cols
        and idx.get("name") != new_index
    ]

    with engine.begin() as conn:
        if is_pg:
            for name in constraint_names:
                conn.execute(text(f'ALTER TABLE repair_orders DROP CONSTRAINT "{name}"'))
            for name in index_names:
                conn.execute(text(f'DROP INDEX IF EXISTS "{name}"'))
        else:
            for name in index_names:
                try:
                    conn.execute(text(f'DROP INDEX IF EXISTS "{name}"'))
                except Exception:
                    pass
            for row in conn.execute(text("PRAGMA index_list('repair_orders')")).fetchall():
                if not row[2]:
                    continue
                cols = [
                    info[2]
                    for info in conn.execute(text(f"PRAGMA index_info('{row[1]}')")).fetchall()
                ]
                if cols == target_cols and row[1] != new_index:
                    try:
                        conn.execute(text(f'DROP INDEX IF EXISTS "{row[1]}"'))
                    except Exception:
                        pass
        conn.execute(
            text(
                f"CREATE UNIQUE INDEX IF NOT EXISTS {new_index} "
                f"ON repair_orders (organization_id, order_number, ({year_expr}))"
            )
        )

    logger.info("Applied repair order yearly numbering patch")


def ensure_inspection_bookings_unified() -> None:
    """Extend inspection_bookings and migrate legacy repair_bookings into one queue."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "inspection_bookings" not in tables:
        return

    columns = {col["name"] for col in inspector.get_columns("inspection_bookings")}
    alter_stmts: list[str] = []
    if "client_id" not in columns:
        alter_stmts.append(
            "ALTER TABLE inspection_bookings ADD COLUMN client_id INTEGER REFERENCES autoservice_clients(id)"
        )
    if "garage_vehicle_id" not in columns:
        alter_stmts.append(
            "ALTER TABLE inspection_bookings ADD COLUMN garage_vehicle_id INTEGER REFERENCES garage_vehicles(id)"
        )
    if "legacy_repair_booking_id" not in columns:
        alter_stmts.append(
            "ALTER TABLE inspection_bookings ADD COLUMN legacy_repair_booking_id INTEGER"
        )

    if alter_stmts:
        with engine.begin() as conn:
            for stmt in alter_stmts:
                conn.execute(text(stmt))
        logger.info("Applied inspection_bookings unified columns patch: %s", alter_stmts)

    if "repair_bookings" not in tables:
        return

    from app.models.inspection_booking import InspectionBooking
    from app.models.repair_booking import RepairBooking
    from sqlalchemy.orm import sessionmaker

    SessionLocal = sessionmaker(bind=engine)
    db = SessionLocal()
    try:
        migrated_ids = {
            row[0]
            for row in db.query(InspectionBooking.legacy_repair_booking_id)
            .filter(InspectionBooking.legacy_repair_booking_id.isnot(None))
            .all()
        }
        legacy_rows = (
            db.query(RepairBooking)
            .order_by(RepairBooking.id.asc())
            .all()
        )
        added = 0
        for rb in legacy_rows:
            if rb.id in migrated_ids:
                continue
            notes = (rb.comment or "").strip() or None
            staff_notes = (rb.staff_notes or "").strip() or None
            if staff_notes:
                notes = f"{notes}\n\n{staff_notes}".strip() if notes else staff_notes
            source = rb.source if rb.source in {"site", "staff", "client"} else "client"
            status = rb.status if rb.status in {"new", "processed", "cancelled"} else "new"
            db.add(
                InspectionBooking(
                    organization_id=rb.organization_id,
                    client_id=rb.client_id,
                    garage_vehicle_id=rb.garage_vehicle_id,
                    legacy_repair_booking_id=rb.id,
                    name=rb.name,
                    phone=rb.phone,
                    preferred_date=rb.preferred_date,
                    status=status,
                    source=source,
                    created_by_user_id=rb.created_by_user_id,
                    notes=notes,
                    created_at=rb.created_at,
                )
            )
            added += 1
        if added:
            db.commit()
            logger.info("Migrated %s repair_bookings rows into inspection_bookings", added)
    finally:
        db.close()

    inspector = inspect(engine)
    index_stmts: list[str] = []
    if not _index_exists(inspector, "inspection_bookings", "ix_inspection_bookings_client_id"):
        index_stmts.append(
            "CREATE INDEX IF NOT EXISTS ix_inspection_bookings_client_id ON inspection_bookings (client_id)"
        )
    if not _index_exists(inspector, "inspection_bookings", "ix_inspection_bookings_garage_vehicle_id"):
        index_stmts.append(
            "CREATE INDEX IF NOT EXISTS ix_inspection_bookings_garage_vehicle_id "
            "ON inspection_bookings (garage_vehicle_id)"
        )
    if not _index_exists(inspector, "inspection_bookings", "uq_inspection_bookings_legacy_repair_booking_id"):
        index_stmts.append(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_inspection_bookings_legacy_repair_booking_id "
            "ON inspection_bookings (legacy_repair_booking_id)"
        )
    if index_stmts:
        with engine.begin() as conn:
            for stmt in index_stmts:
                conn.execute(text(stmt))
        logger.info("Applied inspection_bookings unified indexes patch")


def ensure_inspection_bookings_work_zone_column() -> None:
    """Allow inspection bookings to appear on a planner work zone."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "inspection_bookings" not in tables:
        return
    columns = {col["name"] for col in inspector.get_columns("inspection_bookings")}
    if "work_zone_id" in columns:
        return
    zone_ref = (
        "INTEGER REFERENCES autoservice_work_zones(id)"
        if "autoservice_work_zones" in tables
        else "INTEGER"
    )
    with engine.begin() as conn:
        conn.execute(text(f"ALTER TABLE inspection_bookings ADD COLUMN work_zone_id {zone_ref}"))
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_inspection_bookings_work_zone_id "
                "ON inspection_bookings (work_zone_id)"
            )
        )
    logger.info("Applied inspection_bookings work_zone_id column patch")


def ensure_inspection_bookings_preferred_time_column() -> None:
    """Allow inspection bookings to store an optional appointment time."""
    inspector = inspect(engine)
    if "inspection_bookings" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("inspection_bookings")}
    if "preferred_time" in columns:
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE inspection_bookings ADD COLUMN preferred_time TIME"))
    logger.info("Applied inspection_bookings preferred_time column patch")


def ensure_inspection_bookings_vehicle_columns() -> None:
    """Allow inspection bookings to retain a manually entered vehicle make and model."""
    inspector = inspect(engine)
    if "inspection_bookings" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("inspection_bookings")}
    statements = []
    if "vehicle_make" not in columns:
        statements.append("ALTER TABLE inspection_bookings ADD COLUMN vehicle_make VARCHAR(80)")
    if "vehicle_model" not in columns:
        statements.append("ALTER TABLE inspection_bookings ADD COLUMN vehicle_model VARCHAR(120)")
    if not statements:
        return
    with engine.begin() as conn:
        for statement in statements:
            conn.execute(text(statement))
    logger.info("Applied inspection_bookings vehicle columns patch: %s", statements)


def ensure_inspection_bookings_phone_nullable() -> None:
    """Allow inspection bookings to be created without a phone number."""
    inspector = inspect(engine)
    if "inspection_bookings" not in inspector.get_table_names():
        return
    columns = {col["name"]: col for col in inspector.get_columns("inspection_bookings")}
    phone_col = columns.get("phone")
    if phone_col is None or phone_col.get("nullable"):
        return
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE inspection_bookings ALTER COLUMN phone DROP NOT NULL"))
    logger.info("Applied inspection_bookings phone nullable patch")


def ensure_repair_orders_vehicle_nullable() -> None:
    """Allow repair orders to exist without a linked garage vehicle."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"]: col for col in inspector.get_columns("repair_orders")}
    vehicle_col = columns.get("vehicle_id")
    if vehicle_col is None or vehicle_col.get("nullable"):
        return
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE repair_orders ALTER COLUMN vehicle_id DROP NOT NULL"))
    logger.info("Applied repair_orders vehicle_id nullable patch")


WORK_ZONES_MIGRATION_MARKER = "autoservice_work_zones_v1"


def ensure_autoservice_work_zones_migration() -> None:
    """One-time destructive migration: purge repair orders, replace lifts with work zones."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())

    if "schema_patch_markers" not in tables:
        ddl = """
        CREATE TABLE schema_patch_markers (
            name VARCHAR(120) PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """ if engine.dialect.name == "postgresql" else """
        CREATE TABLE schema_patch_markers (
            name VARCHAR(120) PRIMARY KEY,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
        tables.add("schema_patch_markers")

    with engine.begin() as conn:
        already = conn.execute(
            text("SELECT 1 FROM schema_patch_markers WHERE name = :name LIMIT 1"),
            {"name": WORK_ZONES_MIGRATION_MARKER},
        ).fetchone()
        if already:
            return

    is_pg = engine.dialect.name == "postgresql"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    bool_true = "TRUE" if is_pg else "1"

    with engine.begin() as conn:
        if "repair_orders" in tables:
            conn.execute(text("DELETE FROM repair_orders"))

        if "autoservice_work_zones" not in tables:
            if "organizations" not in tables:
                return
            if is_pg:
                ddl = f"""
                CREATE TABLE autoservice_work_zones (
                    id SERIAL PRIMARY KEY,
                    organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                    name VARCHAR(120) NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 1,
                    is_active BOOLEAN NOT NULL DEFAULT TRUE,
                    archived_at {ts_type},
                    created_at {ts_type} NOT NULL DEFAULT NOW(),
                    updated_at {ts_type} NOT NULL DEFAULT NOW(),
                    CONSTRAINT uq_autoservice_work_zone_org_name UNIQUE (organization_id, name)
                )
                """
            else:
                ddl = f"""
                CREATE TABLE autoservice_work_zones (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                    name VARCHAR(120) NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 1,
                    is_active BOOLEAN NOT NULL DEFAULT {bool_true},
                    archived_at {ts_type},
                    created_at {ts_type} NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at {ts_type} NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (organization_id, name)
                )
                """
            conn.execute(text(ddl))
            logger.info("Created autoservice_work_zones table")

        if "repair_orders" in tables:
            columns = {col["name"] for col in inspector.get_columns("repair_orders")}
            if "work_zone_id" not in columns:
                conn.execute(
                    text(
                        "ALTER TABLE repair_orders ADD COLUMN work_zone_id INTEGER "
                        "REFERENCES autoservice_work_zones(id)"
                    )
                )
            if "lift_id" in columns:
                if is_pg:
                    conn.execute(text("ALTER TABLE repair_orders DROP COLUMN lift_id"))
                else:
                    conn.execute(text("ALTER TABLE repair_orders DROP COLUMN lift_id"))
            if "lift_number" in columns:
                conn.execute(text("ALTER TABLE repair_orders DROP COLUMN lift_number"))

        if "autoservice_lifts" in tables:
            conn.execute(text("DROP TABLE autoservice_lifts"))
            logger.info("Dropped autoservice_lifts table")

        if "autoservice_settings" in tables:
            settings_columns = {col["name"] for col in inspector.get_columns("autoservice_settings")}
            if "lifts_count" in settings_columns:
                conn.execute(text("UPDATE autoservice_settings SET lifts_count = 0"))

        conn.execute(
            text("INSERT INTO schema_patch_markers (name) VALUES (:name)"),
            {"name": WORK_ZONES_MIGRATION_MARKER},
        )

    logger.info("Applied autoservice work zones migration patch")


def ensure_autoservice_digest_log_table() -> None:
    """Create autoservice_digest_log for idempotent daily planner digests."""
    inspector = inspect(engine)
    if "autoservice_digest_log" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_digest_log (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL,
            digest_date DATE NOT NULL,
            kind VARCHAR(32) NOT NULL DEFAULT 'planner_daily',
            sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_autoservice_digest_log_org_date_kind
                UNIQUE (organization_id, digest_date, kind)
        )
        """
    else:
        ddl = """
        CREATE TABLE autoservice_digest_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL,
            digest_date DATE NOT NULL,
            kind VARCHAR(32) NOT NULL DEFAULT 'planner_daily',
            sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (organization_id, digest_date, kind)
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_autoservice_digest_log_org_id "
                "ON autoservice_digest_log (organization_id)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_autoservice_digest_log_digest_date "
                "ON autoservice_digest_log (digest_date)"
            )
        )

    logger.info("Applied autoservice_digest_log table patch")


def ensure_autoservice_payments_table() -> None:
    """Create autoservice_payments for repair order receipts (separate from warehouse finance)."""
    inspector = inspect(engine)
    if "autoservice_payments" in inspector.get_table_names():
        return
    if "repair_orders" not in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_payments (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            repair_order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
            sequential_number INTEGER NOT NULL,
            method VARCHAR(16) NOT NULL,
            amount NUMERIC(12, 2) NOT NULL,
            created_by_user_id INTEGER NOT NULL REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_autoservice_payments_org_seq UNIQUE (organization_id, sequential_number)
        )
        """
    else:
        ddl = """
        CREATE TABLE autoservice_payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            repair_order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
            sequential_number INTEGER NOT NULL,
            method VARCHAR(16) NOT NULL,
            amount NUMERIC(12, 2) NOT NULL,
            created_by_user_id INTEGER NOT NULL REFERENCES users(id),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (organization_id, sequential_number)
        )
        """

    index_stmts = [
        "CREATE INDEX IF NOT EXISTS ix_autoservice_payments_organization_id "
        "ON autoservice_payments (organization_id)",
        "CREATE INDEX IF NOT EXISTS ix_autoservice_payments_repair_order_id "
        "ON autoservice_payments (repair_order_id)",
        "CREATE INDEX IF NOT EXISTS ix_autoservice_payments_created_at "
        "ON autoservice_payments (created_at)",
        "CREATE INDEX IF NOT EXISTS ix_autoservice_payments_created_by_user_id "
        "ON autoservice_payments (created_by_user_id)",
    ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in index_stmts:
            conn.execute(text(stmt))

    logger.info("Applied autoservice_payments table patch")


def ensure_product_reserved_qty_column() -> None:
    """Add reserved_qty to products for repair-order stock reservations."""
    inspector = inspect(engine)
    if "products" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("products")}
    if "reserved_qty" in columns:
        return
    default = "0"
    if engine.dialect.name == "postgresql":
        stmt = (
            "ALTER TABLE products ADD COLUMN reserved_qty INTEGER NOT NULL DEFAULT 0"
        )
    else:
        stmt = f"ALTER TABLE products ADD COLUMN reserved_qty INTEGER NOT NULL DEFAULT {default}"
    with engine.begin() as conn:
        conn.execute(text(stmt))
    logger.info("Applied products.reserved_qty column patch")


def ensure_repair_order_shop_parts_autoservice_stock() -> None:
    """Add autoservice_stock_item_id to repair_order_shop_parts."""
    inspector = inspect(engine)
    if "repair_order_shop_parts" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_order_shop_parts")}
    if "autoservice_stock_item_id" in columns:
        return
    if engine.dialect.name == "postgresql":
        stmt = (
            "ALTER TABLE repair_order_shop_parts "
            "ADD COLUMN autoservice_stock_item_id INTEGER "
            "REFERENCES autoservice_warehouse_items(id) ON DELETE SET NULL"
        )
    else:
        stmt = (
            "ALTER TABLE repair_order_shop_parts "
            "ADD COLUMN autoservice_stock_item_id INTEGER "
            "REFERENCES autoservice_warehouse_items(id) ON DELETE SET NULL"
        )
    with engine.begin() as conn:
        conn.execute(text(stmt))
        try:
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_repair_order_shop_parts_autoservice_stock_item_id "
                    "ON repair_order_shop_parts (autoservice_stock_item_id)"
                )
            )
        except Exception:
            pass
    logger.info("Applied repair_order_shop_parts.autoservice_stock_item_id patch")


def ensure_repair_order_shop_parts_warehouse_receipt_id() -> None:
    """Add warehouse_receipt_id to repair_order_shop_parts."""
    inspector = inspect(engine)
    if "repair_order_shop_parts" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_order_shop_parts")}
    if "warehouse_receipt_id" in columns:
        return
    statements = [
        "ALTER TABLE repair_order_shop_parts "
        "ADD COLUMN warehouse_receipt_id INTEGER "
        "REFERENCES autoservice_warehouse_receipts(id) ON DELETE SET NULL",
    ]
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        try:
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_repair_order_shop_parts_warehouse_receipt_id "
                    "ON repair_order_shop_parts (warehouse_receipt_id)"
                )
            )
        except Exception:
            pass
    logger.info("Applied repair_order_shop_parts.warehouse_receipt_id patch")


def ensure_repair_order_status_timestamps() -> None:
    """Add per-status timestamp columns on repair_orders."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    ts_type = "TIMESTAMPTZ" if engine.dialect.name == "postgresql" else "DATETIME"
    new_columns = (
        "status_pending_at",
        "status_in_progress_at",
        "status_done_at",
        "status_completed_at",
        "status_cancelled_at",
    )
    statements = [
        f"ALTER TABLE repair_orders ADD COLUMN {name} {ts_type}"
        for name in new_columns
        if name not in columns
    ]
    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        if "status_pending_at" not in columns:
            conn.execute(
                text(
                    "UPDATE repair_orders "
                    "SET status_pending_at = created_at "
                    "WHERE status_pending_at IS NULL"
                )
            )

    logger.info("Applied repair_orders status timestamp columns patch")


def drop_repair_orders_shipping_date() -> None:
    """Remove the obsolete shipping_date («дата поступления запчастей»)."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    if "shipping_date" not in columns:
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE repair_orders DROP COLUMN shipping_date"))
    logger.info("Dropped repair_orders.shipping_date")


def ensure_repair_orders_inspection_scheduled_at() -> None:
    """Add inspection_scheduled_at — дата и время записи на осмотр заказ-наряда."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    if "inspection_scheduled_at" in columns:
        return
    with engine.begin() as conn:
        column_type = (
            "TIMESTAMPTZ" if engine.dialect.name == "postgresql" else "DATETIME"
        )
        conn.execute(
            text(
                "ALTER TABLE repair_orders "
                f"ADD COLUMN inspection_scheduled_at {column_type}"
            )
        )
    logger.info("Applied repair_orders.inspection_scheduled_at patch")


def ensure_repair_orders_mileage_km() -> None:
    """Add optional mileage_km snapshot at booking time."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    if "mileage_km" in columns:
        return
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE repair_orders ADD COLUMN mileage_km INTEGER"))
    logger.info("Applied repair_orders.mileage_km patch")


def ensure_autoservice_warehouse_items_unit() -> None:
    """Add unit column to autoservice warehouse items."""
    inspector = inspect(engine)
    if "autoservice_warehouse_items" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_warehouse_items")}
    if "unit" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE autoservice_warehouse_items "
                "ADD COLUMN unit VARCHAR(16) NOT NULL DEFAULT 'pcs'"
            )
        )
    logger.info("Applied autoservice_warehouse_items.unit patch")


def ensure_autoservice_warehouse_tables() -> None:
    """Create autoservice warehouse items, receipts, expenses tables."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "autoservice_warehouse_items" in tables:
        return

    if engine.dialect.name == "postgresql":
        items_ddl = """
        CREATE TABLE autoservice_warehouse_items (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            brand VARCHAR(120) NOT NULL DEFAULT '',
            article VARCHAR(120) NOT NULL DEFAULT '',
            name VARCHAR(255) NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 0,
            reserved_qty INTEGER NOT NULL DEFAULT 0,
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_autoservice_wh_item_org_brand_article
                UNIQUE (organization_id, brand, article)
        )
        """
        receipts_ddl = """
        CREATE TABLE autoservice_warehouse_receipts (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            item_id INTEGER NOT NULL REFERENCES autoservice_warehouse_items(id) ON DELETE CASCADE,
            quantity INTEGER NOT NULL,
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            cart_item_type VARCHAR(16),
            cart_item_id INTEGER,
            repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE SET NULL,
            created_by INTEGER NOT NULL REFERENCES users(id),
            created_at DATE NOT NULL DEFAULT CURRENT_DATE
        )
        """
        expenses_ddl = """
        CREATE TABLE autoservice_warehouse_expenses (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            item_id INTEGER NOT NULL REFERENCES autoservice_warehouse_items(id) ON DELETE CASCADE,
            quantity INTEGER NOT NULL,
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            client_unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            reason VARCHAR(255),
            created_by INTEGER NOT NULL REFERENCES users(id),
            created_at DATE NOT NULL DEFAULT CURRENT_DATE
        )
        """
    else:
        items_ddl = """
        CREATE TABLE autoservice_warehouse_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            brand VARCHAR(120) NOT NULL DEFAULT '',
            article VARCHAR(120) NOT NULL DEFAULT '',
            name VARCHAR(255) NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 0,
            reserved_qty INTEGER NOT NULL DEFAULT 0,
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (organization_id, brand, article)
        )
        """
        receipts_ddl = """
        CREATE TABLE autoservice_warehouse_receipts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            item_id INTEGER NOT NULL REFERENCES autoservice_warehouse_items(id) ON DELETE CASCADE,
            quantity INTEGER NOT NULL,
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            cart_item_type VARCHAR(16),
            cart_item_id INTEGER,
            repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE SET NULL,
            created_by INTEGER NOT NULL REFERENCES users(id),
            created_at DATE NOT NULL DEFAULT CURRENT_DATE
        )
        """
        expenses_ddl = """
        CREATE TABLE autoservice_warehouse_expenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            item_id INTEGER NOT NULL REFERENCES autoservice_warehouse_items(id) ON DELETE CASCADE,
            quantity INTEGER NOT NULL,
            unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            client_unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
            reason VARCHAR(255),
            created_by INTEGER NOT NULL REFERENCES users(id),
            created_at DATE NOT NULL DEFAULT CURRENT_DATE
        )
        """

    with engine.begin() as conn:
        conn.execute(text(items_ddl))
        conn.execute(text(receipts_ddl))
        conn.execute(text(expenses_ddl))
        for idx_stmt in (
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_items_org "
            "ON autoservice_warehouse_items (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_receipts_item "
            "ON autoservice_warehouse_receipts (item_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_receipts_cart "
            "ON autoservice_warehouse_receipts (cart_item_type, cart_item_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_expenses_item "
            "ON autoservice_warehouse_expenses (item_id)",
        ):
            try:
                conn.execute(text(idx_stmt))
            except Exception:
                pass

    logger.info("Applied autoservice warehouse tables patch")


def ensure_autoservice_warehouse_receipt_docs_table() -> None:
    """Create autoservice warehouse receipt document headers table."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "autoservice_warehouse_receipt_docs" in tables:
        return
    if "autoservice_warehouse_items" not in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    ddl = f"""
        CREATE TABLE autoservice_warehouse_receipt_docs (
            id {pk},
            organization_id VARCHAR NOT NULL REFERENCES organizations(id),
            number VARCHAR(32) NOT NULL,
            doc_date DATE NOT NULL DEFAULT CURRENT_DATE,
            supplier_kind VARCHAR(24) NOT NULL,
            supplier_name VARCHAR(255) NOT NULL,
            source_order_type VARCHAR(8),
            source_order_id INTEGER,
            repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE SET NULL,
            created_by INTEGER NOT NULL REFERENCES users(id),
            created_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"},
            CONSTRAINT uq_autoservice_wh_receipt_doc_org_number
                UNIQUE (organization_id, number)
        )
    """
    with engine.begin() as conn:
        conn.execute(text(ddl))
        for idx_stmt in (
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_receipt_docs_org "
            "ON autoservice_warehouse_receipt_docs (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_receipt_docs_repair_order "
            "ON autoservice_warehouse_receipt_docs (repair_order_id)",
        ):
            try:
                conn.execute(text(idx_stmt))
            except Exception:
                pass
    logger.info("Applied autoservice warehouse receipt docs table patch")


def ensure_autoservice_warehouse_receipts_document_id() -> None:
    """Add document_id to autoservice_warehouse_receipts."""
    inspector = inspect(engine)
    if "autoservice_warehouse_receipts" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_warehouse_receipts")}
    if "document_id" in columns:
        return
    stmt = (
        "ALTER TABLE autoservice_warehouse_receipts "
        "ADD COLUMN document_id INTEGER "
        "REFERENCES autoservice_warehouse_receipt_docs(id) ON DELETE CASCADE"
    )
    with engine.begin() as conn:
        conn.execute(text(stmt))
        try:
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_receipts_document_id "
                    "ON autoservice_warehouse_receipts (document_id)"
                )
            )
        except Exception:
            pass
    logger.info("Applied autoservice_warehouse_receipts.document_id patch")


def ensure_autoservice_warehouse_receipt_docs_backfill() -> None:
    """One-shot migration of flat receipts into grouped receipt documents."""
    from app.db.database import SessionLocal
    from app.services.autoservice_warehouse_receipt_backfill import (
        backfill_autoservice_receipt_documents,
    )

    db = SessionLocal()
    try:
        stats = backfill_autoservice_receipt_documents(db)
        logger.info("autoservice warehouse receipt docs backfill finished: %s", stats)
    except Exception:
        logger.exception("autoservice warehouse receipt docs backfill failed")
        db.rollback()
    finally:
        db.close()


def ensure_autoservice_warehouse_return_tables() -> None:
    """Add receipt-level return tracking and internal return requests."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "autoservice_warehouse_items" not in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    now_sql = "NOW()" if is_pg else "CURRENT_TIMESTAMP"

    item_columns = {
        col["name"] for col in inspector.get_columns("autoservice_warehouse_items")
    }
    receipt_columns = {
        col["name"] for col in inspector.get_columns("autoservice_warehouse_receipts")
    }
    with engine.begin() as conn:
        if "return_reserved_qty" not in item_columns:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_warehouse_items "
                    "ADD COLUMN return_reserved_qty INTEGER NOT NULL DEFAULT 0"
                )
            )
        if "return_reserved_qty" not in receipt_columns:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_warehouse_receipts "
                    "ADD COLUMN return_reserved_qty INTEGER NOT NULL DEFAULT 0"
                )
            )
        if "returned_qty" not in receipt_columns:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_warehouse_receipts "
                    "ADD COLUMN returned_qty INTEGER NOT NULL DEFAULT 0"
                )
            )

    contractor_columns = {
        col["name"] for col in inspector.get_columns("autoservice_contractors")
    }
    with engine.begin() as conn:
        if "salary_type" not in contractor_columns:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_contractors "
                    "ADD COLUMN salary_type VARCHAR(32) NOT NULL DEFAULT 'fixed'"
                )
            )
        if "salary_amount" not in contractor_columns:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_contractors "
                    "ADD COLUMN salary_amount NUMERIC(12, 2) NOT NULL DEFAULT 0"
                )
            )
        if "work_percent" not in contractor_columns:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_contractors "
                    "ADD COLUMN work_percent NUMERIC(5, 2) NOT NULL DEFAULT 0"
                )
            )

    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "autoservice_warehouse_return_requests" not in tables:
        ddl = f"""
            CREATE TABLE autoservice_warehouse_return_requests (
                id {pk},
                organization_id VARCHAR NOT NULL REFERENCES organizations(id),
                supplier_organization_id VARCHAR REFERENCES organizations(id),
                receipt_id INTEGER NOT NULL
                    REFERENCES autoservice_warehouse_receipts(id) ON DELETE RESTRICT,
                item_id INTEGER NOT NULL
                    REFERENCES autoservice_warehouse_items(id) ON DELETE RESTRICT,
                source_order_type VARCHAR(8) NOT NULL,
                source_order_id INTEGER NOT NULL,
                cart_item_type VARCHAR(16) NOT NULL,
                cart_item_id INTEGER NOT NULL,
                provider_kind VARCHAR(24) NOT NULL,
                processing_mode VARCHAR(16) NOT NULL DEFAULT 'manual',
                supplier_name VARCHAR(255) NOT NULL,
                quantity INTEGER NOT NULL,
                unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
                reason VARCHAR(50) NOT NULL,
                comment TEXT,
                photo_urls_json TEXT,
                status_code VARCHAR(32) NOT NULL DEFAULT 'requested',
                seller_note TEXT,
                created_by INTEGER NOT NULL REFERENCES users(id),
                created_at {ts_type} NOT NULL DEFAULT {now_sql},
                updated_at {ts_type} NOT NULL DEFAULT {now_sql},
                status_changed_at {ts_type} NOT NULL DEFAULT {now_sql}
            )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))

    with engine.begin() as conn:
        for stmt in (
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_returns_org "
            "ON autoservice_warehouse_return_requests (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_returns_supplier_org "
            "ON autoservice_warehouse_return_requests (supplier_organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_returns_receipt "
            "ON autoservice_warehouse_return_requests (receipt_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_returns_status "
            "ON autoservice_warehouse_return_requests (status_code)",
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_autoservice_wh_returns_active_receipt "
            "ON autoservice_warehouse_return_requests (receipt_id) "
            "WHERE status_code IN ('requested','reviewing','approved','sent')",
        ):
            conn.execute(text(stmt))

    inspector = inspect(engine)
    if "autoservice_warehouse_expenses" in inspector.get_table_names():
        expense_columns = {
            col["name"] for col in inspector.get_columns("autoservice_warehouse_expenses")
        }
        if "return_request_id" not in expense_columns:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE autoservice_warehouse_expenses "
                        "ADD COLUMN return_request_id INTEGER "
                        "REFERENCES autoservice_warehouse_return_requests(id) ON DELETE SET NULL"
                    )
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_expenses_return "
                        "ON autoservice_warehouse_expenses (return_request_id)"
                    )
                )
    logger.info("Ensured autoservice warehouse return tables")


def ensure_autoservice_warehouse_expenses_client_unit_price() -> None:
    """Add client_unit_price column to autoservice warehouse expenses."""
    inspector = inspect(engine)
    if "autoservice_warehouse_expenses" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_warehouse_expenses")}
    if "client_unit_price" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE autoservice_warehouse_expenses "
                "ADD COLUMN client_unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0"
            )
        )
    logger.info("Applied autoservice_warehouse_expenses.client_unit_price patch")


def ensure_autoservice_warehouse_expenses_repair_order_id() -> None:
    """Add repair_order_id column to autoservice warehouse expenses."""
    inspector = inspect(engine)
    if "autoservice_warehouse_expenses" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_warehouse_expenses")}
    if "repair_order_id" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE autoservice_warehouse_expenses "
                "ADD COLUMN repair_order_id INTEGER "
                "REFERENCES repair_orders(id) ON DELETE SET NULL"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_autoservice_wh_expenses_order "
                "ON autoservice_warehouse_expenses (repair_order_id)"
            )
        )
    logger.info("Applied autoservice_warehouse_expenses.repair_order_id patch")


def ensure_autoservice_warehouse_item_internal_key() -> None:
    """Add internal_key and allow multiple items without brand and article."""
    inspector = inspect(engine)
    if "autoservice_warehouse_items" not in inspector.get_table_names():
        return

    is_pg = engine.dialect.name == "postgresql"
    columns = {
        col["name"] for col in inspector.get_columns("autoservice_warehouse_items")
    }

    with engine.begin() as conn:
        if "internal_key" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_warehouse_items "
                    "ADD COLUMN internal_key VARCHAR(36)"
                )
            )

    with engine.begin() as conn:
        rows = conn.execute(
            text("SELECT id FROM autoservice_warehouse_items WHERE internal_key IS NULL")
        ).fetchall()
        for (row_id,) in rows:
            conn.execute(
                text(
                    "UPDATE autoservice_warehouse_items "
                    "SET internal_key = :internal_key "
                    "WHERE id = :item_id"
                ),
                {"internal_key": str(uuid.uuid4()), "item_id": row_id},
            )

    with engine.begin() as conn:
        if is_pg:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_warehouse_items "
                    "ALTER COLUMN internal_key SET NOT NULL"
                )
            )
        else:
            conn.execute(
                text(
                    "UPDATE autoservice_warehouse_items "
                    "SET internal_key = :fallback "
                    "WHERE internal_key IS NULL"
                ),
                {"fallback": str(uuid.uuid4())},
            )

        conn.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_autoservice_wh_item_internal_key "
                "ON autoservice_warehouse_items (internal_key)"
            )
        )

        if is_pg:
            conn.execute(
                text(
                    "ALTER TABLE autoservice_warehouse_items "
                    "DROP CONSTRAINT IF EXISTS uq_autoservice_wh_item_org_brand_article"
                )
            )
        conn.execute(
            text(
                "DROP INDEX IF EXISTS uq_autoservice_wh_item_org_brand_article"
            )
        )
        if is_pg:
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS "
                    "uq_autoservice_wh_item_org_brand_article_nonempty "
                    "ON autoservice_warehouse_items (organization_id, brand, article) "
                    "WHERE NOT (brand = '' AND article = '')"
                )
            )
        else:
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS "
                    "uq_autoservice_wh_item_org_brand_article_nonempty "
                    "ON autoservice_warehouse_items (organization_id, brand, article) "
                    "WHERE NOT (brand = '' AND article = '')"
                )
            )

    logger.info("Ensured autoservice warehouse item internal_key patch")


def ensure_autoservice_document_buyers_table() -> None:
    """Buyers (counterparties) for UPD and other closing documents."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "organizations" not in tables or "autoservice_document_buyers" in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    ddl = f"""
        CREATE TABLE autoservice_document_buyers (
            id {pk},
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            name VARCHAR(255) NOT NULL,
            address TEXT,
            inn VARCHAR(12),
            kpp VARCHAR(9),
            created_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"},
            updated_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"}
        )
    """
    with engine.begin() as conn:
        conn.execute(text(ddl))
        try:
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_autoservice_document_buyers_org "
                    "ON autoservice_document_buyers (organization_id)"
                )
            )
        except Exception:
            pass
    logger.info("Applied autoservice_document_buyers table patch")


def ensure_autoservice_upd_documents_table() -> None:
    """Registry of UPD (universal transfer) documents per organization and year."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "organizations" not in tables or "autoservice_upd_documents" in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    num_type = "NUMERIC(12,2)"
    ddl = f"""
        CREATE TABLE autoservice_upd_documents (
            id {pk},
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            year INTEGER NOT NULL,
            number INTEGER NOT NULL,
            doc_date DATE NOT NULL,
            repair_order_id INTEGER REFERENCES repair_orders(id),
            order_number VARCHAR(32),
            buyer_name VARCHAR(255),
            buyer_inn VARCHAR(12),
            total_amount {num_type},
            created_by_user_id INTEGER REFERENCES users(id),
            created_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"},
            updated_at {ts_type} NOT NULL DEFAULT {"NOW()" if is_pg else "CURRENT_TIMESTAMP"},
            CONSTRAINT uq_autoservice_upd_org_year_number
                UNIQUE (organization_id, year, number)
        )
    """
    with engine.begin() as conn:
        conn.execute(text(ddl))
        for idx in (
            "CREATE INDEX IF NOT EXISTS ix_autoservice_upd_documents_org "
            "ON autoservice_upd_documents (organization_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_upd_documents_order "
            "ON autoservice_upd_documents (repair_order_id)",
            "CREATE INDEX IF NOT EXISTS ix_autoservice_upd_documents_creator "
            "ON autoservice_upd_documents (created_by_user_id)",
        ):
            try:
                conn.execute(text(idx))
            except Exception:
                pass
    logger.info("Applied autoservice_upd_documents table patch")


def ensure_autoservice_upd_documents_buyer_inn_column() -> None:
    """Add buyer_inn snapshot column to autoservice_upd_documents."""
    inspector = inspect(engine)
    if "autoservice_upd_documents" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_upd_documents")}
    if "buyer_inn" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text("ALTER TABLE autoservice_upd_documents ADD COLUMN buyer_inn VARCHAR(12)")
        )
    logger.info("Applied autoservice_upd_documents buyer_inn column patch")


def ensure_autoservice_upd_documents_buyer_party_column() -> None:
    """Add buyer_party_id link to autoservice_upd_documents."""
    inspector = inspect(engine)
    if "autoservice_upd_documents" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_upd_documents")}
    if "buyer_party_id" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text("ALTER TABLE autoservice_upd_documents ADD COLUMN buyer_party_id INTEGER")
        )
    logger.info("Applied autoservice_upd_documents buyer_party_id column patch")


def ensure_autoservice_client_parties_table() -> None:
    """Юрлица/ИП клиентов для печатных документов + бэкфилл из реквизитов клиента."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "organizations" not in tables or "autoservice_clients" not in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    now_fn = "NOW()" if is_pg else "CURRENT_TIMESTAMP"

    if "autoservice_client_parties" not in tables:
        ddl = f"""
            CREATE TABLE autoservice_client_parties (
                id {pk},
                organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                client_id INTEGER NOT NULL REFERENCES autoservice_clients(id) ON DELETE CASCADE,
                person_type VARCHAR(16) NOT NULL DEFAULT 'legal',
                legal_name VARCHAR(255),
                address TEXT,
                inn VARCHAR(12),
                kpp VARCHAR(9),
                ogrn VARCHAR(15),
                position INTEGER NOT NULL DEFAULT 0,
                created_at {ts_type} NOT NULL DEFAULT {now_fn},
                updated_at {ts_type} NOT NULL DEFAULT {now_fn}
            )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            for idx in (
                "CREATE INDEX IF NOT EXISTS ix_autoservice_client_parties_org "
                "ON autoservice_client_parties (organization_id)",
                "CREATE INDEX IF NOT EXISTS ix_autoservice_client_parties_client "
                "ON autoservice_client_parties (client_id)",
            ):
                try:
                    conn.execute(text(idx))
                except Exception:
                    pass
        logger.info("Applied autoservice_client_parties table patch")

    client_columns = {col["name"] for col in inspector.get_columns("autoservice_clients")}
    required = {"person_type", "legal_name", "address", "inn", "kpp", "ogrn"}
    if not required.issubset(client_columns):
        return

    with engine.begin() as conn:
        conn.execute(
            text(
                f"""
                INSERT INTO autoservice_client_parties
                    (organization_id, client_id, person_type, legal_name, address, inn, kpp, ogrn, position, created_at, updated_at)
                SELECT c.organization_id, c.id, c.person_type, c.legal_name, c.address, c.inn, c.kpp, c.ogrn, 0, {now_fn}, {now_fn}
                FROM autoservice_clients c
                WHERE c.person_type IN ('legal', 'ie')
                  AND (c.inn IS NOT NULL OR c.legal_name IS NOT NULL OR c.address IS NOT NULL)
                  AND NOT EXISTS (
                      SELECT 1 FROM autoservice_client_parties p WHERE p.client_id = c.id
                  )
                """
            )
        )


def ensure_autoservice_clients_requisites_columns() -> None:
    """Add optional legal requisites used on client cards and printed documents."""
    inspector = inspect(engine)
    if "autoservice_clients" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("autoservice_clients")}
    statements = []
    if "person_type" not in columns:
        statements.append(
            "ALTER TABLE autoservice_clients ADD COLUMN person_type VARCHAR(16) NOT NULL DEFAULT 'individual'"
        )
    if "legal_name" not in columns:
        statements.append("ALTER TABLE autoservice_clients ADD COLUMN legal_name VARCHAR(255)")
    if "address" not in columns:
        statements.append("ALTER TABLE autoservice_clients ADD COLUMN address TEXT")
    if "inn" not in columns:
        statements.append("ALTER TABLE autoservice_clients ADD COLUMN inn VARCHAR(12)")
    if "kpp" not in columns:
        statements.append("ALTER TABLE autoservice_clients ADD COLUMN kpp VARCHAR(9)")
    if "ogrn" not in columns:
        statements.append("ALTER TABLE autoservice_clients ADD COLUMN ogrn VARCHAR(15)")
    if "email" not in columns:
        statements.append("ALTER TABLE autoservice_clients ADD COLUMN email VARCHAR(255)")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied autoservice_clients requisites column patches: %s", statements)


def ensure_organization_employees_tables() -> None:
    """Unified org employee directory, permissions, payroll terms, timesheet, account invites."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "organizations" not in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    date_type = "DATE"
    numeric = "NUMERIC(12,2)" if is_pg else "DECIMAL(12,2)"
    numeric5 = "NUMERIC(5,2)" if is_pg else "DECIMAL(5,2)"
    bool_true = "TRUE" if is_pg else "1"
    pk_serial = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    now_sql = "NOW()" if is_pg else "CURRENT_TIMESTAMP"

    if "organization_employees" not in tables:
        ddl = f"""
        CREATE TABLE organization_employees (
            id {pk_serial},
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            user_id INTEGER REFERENCES users(id),
            legacy_service_employee_id INTEGER REFERENCES autoservice_service_employees(id) ON DELETE SET NULL,
            last_name VARCHAR(100) NOT NULL DEFAULT '',
            first_name VARCHAR(100) NOT NULL DEFAULT '',
            patronymic VARCHAR(100),
            phone VARCHAR(32),
            email VARCHAR(255),
            position VARCHAR(80),
            comment TEXT,
            is_service_executor BOOLEAN NOT NULL DEFAULT {("FALSE" if is_pg else "0")},
            is_active BOOLEAN NOT NULL DEFAULT {bool_true if is_pg else "1"},
            account_status VARCHAR(32) NOT NULL DEFAULT 'no_account',
            hired_at {ts_type},
            archived_at {ts_type},
            created_at {ts_type} NOT NULL DEFAULT {now_sql},
            updated_at {ts_type} NOT NULL DEFAULT {now_sql}
        )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_organization_employees_org "
                    "ON organization_employees (organization_id)"
                )
            )
        logger.info("Applied organization_employees table patch")
        tables.add("organization_employees")

    child_tables = [
        (
            "organization_employee_permissions",
            f"""
            CREATE TABLE organization_employee_permissions (
                id {pk_serial},
                organization_employee_id INTEGER NOT NULL REFERENCES organization_employees(id) ON DELETE CASCADE,
                permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
                UNIQUE (organization_employee_id, permission_id)
            )
            """,
        ),
        (
            "organization_employee_payroll_terms",
            f"""
            CREATE TABLE organization_employee_payroll_terms (
                id {pk_serial},
                organization_employee_id INTEGER NOT NULL REFERENCES organization_employees(id) ON DELETE CASCADE,
                salary_type VARCHAR(32) NOT NULL DEFAULT 'percent_work',
                salary_amount {numeric} NOT NULL DEFAULT 0,
                work_percent {numeric5} NOT NULL DEFAULT 0,
                effective_from {date_type} NOT NULL,
                effective_to {date_type},
                created_at {ts_type} NOT NULL DEFAULT {now_sql}
            )
            """,
        ),
        (
            "organization_employee_timesheet_entries",
            f"""
            CREATE TABLE organization_employee_timesheet_entries (
                id {pk_serial},
                organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                organization_employee_id INTEGER NOT NULL REFERENCES organization_employees(id) ON DELETE CASCADE,
                work_date {date_type} NOT NULL,
                status VARCHAR(16) NOT NULL DEFAULT 'draft',
                daily_rate_snapshot {numeric} NOT NULL DEFAULT 0,
                confirmed_at {ts_type},
                confirmed_by_user_id INTEGER REFERENCES users(id),
                created_at {ts_type} NOT NULL DEFAULT {now_sql},
                UNIQUE (organization_employee_id, work_date)
            )
            """,
        ),
        (
            "organization_employee_account_invites",
            f"""
            CREATE TABLE organization_employee_account_invites (
                id {pk_serial},
                organization_employee_id INTEGER NOT NULL REFERENCES organization_employees(id) ON DELETE CASCADE,
                invite_type VARCHAR(32) NOT NULL,
                target_email VARCHAR(255) NOT NULL,
                token_hash VARCHAR(128) NOT NULL UNIQUE,
                target_user_id INTEGER REFERENCES users(id),
                status VARCHAR(32) NOT NULL DEFAULT 'pending',
                expires_at {ts_type} NOT NULL,
                confirmed_at {ts_type},
                created_by_user_id INTEGER NOT NULL REFERENCES users(id),
                created_at {ts_type} NOT NULL DEFAULT {now_sql}
            )
            """,
        ),
        (
            "repair_order_employee_assignees",
            """
            CREATE TABLE repair_order_employee_assignees (
                order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
                organization_employee_id INTEGER NOT NULL REFERENCES organization_employees(id) ON DELETE CASCADE,
                PRIMARY KEY (order_id, organization_employee_id)
            )
            """,
        ),
    ]

    with engine.begin() as conn:
        for name, ddl in child_tables:
            if name not in tables and "organization_employees" in tables:
                if name == "repair_order_employee_assignees" and "repair_orders" not in tables:
                    continue
                conn.execute(text(ddl))
                logger.info("Applied %s table patch", name)

        if "users" in tables:
            user_cols = {c["name"] for c in inspector.get_columns("users")}
            if "must_change_password" not in user_cols:
                conn.execute(
                    text(
                        f"ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT {'FALSE' if is_pg else '0'}"
                    )
                )

        if "organization_employees" in tables:
            org_emp_cols = {c["name"] for c in inspector.get_columns("organization_employees")}
            if "comment" not in org_emp_cols:
                conn.execute(text("ALTER TABLE organization_employees ADD COLUMN comment TEXT"))

        for table_name, column_name, col_ddl in (
            ("repair_order_work_executors", "organization_employee_id", "INTEGER REFERENCES organization_employees(id) ON DELETE CASCADE"),
            ("autoservice_payroll_accruals", "organization_employee_id", "INTEGER REFERENCES organization_employees(id) ON DELETE CASCADE"),
        ):
            if table_name in tables:
                cols = {c["name"] for c in inspector.get_columns(table_name)}
                if column_name not in cols and "organization_employees" in tables:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {col_ddl}"))

    logger.info("Ensured organization employees schema patch")


def ensure_repair_orders_review_flow() -> None:
    """Nullable order_number and created_by_user_id for employee review drafts."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"]: col for col in inspector.get_columns("repair_orders")}
    statements = []
    if "created_by_user_id" not in columns:
        statements.append(
            "ALTER TABLE repair_orders ADD COLUMN created_by_user_id INTEGER"
            " REFERENCES users(id)"
        )
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        if statements:
            conn.execute(
                text(
                    "UPDATE repair_orders SET created_by_user_id = accepted_by_user_id "
                    "WHERE created_by_user_id IS NULL"
                )
            )
        order_col = columns.get("order_number")
        if order_col is not None and not order_col.get("nullable", True):
            if conn.dialect.name == "postgresql":
                conn.execute(text("ALTER TABLE repair_orders ALTER COLUMN order_number DROP NOT NULL"))
            elif conn.dialect.name == "sqlite":
                # SQLite keeps NOT NULL on recreate; production is PostgreSQL.
                pass
    logger.info("Applied repair_orders review-flow patch")


def ensure_repair_order_deliveries_table() -> None:
    """Add repair_order_deliveries table."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "repair_orders" not in tables or "repair_order_deliveries" in tables:
        return
    is_pg = engine.dialect.name == "postgresql"
    numeric = "NUMERIC(12, 2)" if is_pg else "NUMERIC"
    ddl = f"""
    CREATE TABLE repair_order_deliveries (
        id {"SERIAL" if is_pg else "INTEGER"} PRIMARY KEY{" AUTOINCREMENT" if not is_pg else ""},
        order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 1,
        title VARCHAR(255) NOT NULL,
        price {numeric} NOT NULL DEFAULT 0
    )
    """
    index = "CREATE INDEX IF NOT EXISTS ix_repair_order_deliveries_order_id ON repair_order_deliveries (order_id)"
    with engine.begin() as conn:
        conn.execute(text(ddl))
        conn.execute(text(index))
    logger.info("Applied repair_order_deliveries table patch")


def ensure_user_session_refresh_columns() -> None:
    """Add refresh token columns to user_sessions if missing."""
    inspector = inspect(engine)
    if "user_sessions" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("user_sessions")}
    statements = []

    if "refresh_token_hash" not in columns:
        statements.append("ALTER TABLE user_sessions ADD COLUMN refresh_token_hash VARCHAR(64)")
    if "refresh_expires_at" not in columns:
        if engine.dialect.name == "postgresql":
            statements.append("ALTER TABLE user_sessions ADD COLUMN refresh_expires_at TIMESTAMPTZ")
        else:
            statements.append("ALTER TABLE user_sessions ADD COLUMN refresh_expires_at DATETIME")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_user_sessions_refresh_token_hash "
                "ON user_sessions (refresh_token_hash)"
            )
        )

    logger.info("Applied user_sessions refresh token columns patch: %s", statements)


def ensure_user_session_client_kind_column() -> None:
    """Add mobile client platform column to user_sessions."""
    inspector = inspect(engine)
    if "user_sessions" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("user_sessions")}
    if "client_kind" in columns:
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE user_sessions ADD COLUMN client_kind VARCHAR(16)"))

    logger.info("Applied user_sessions client_kind column patch")


def ensure_garage_vehicle_mileage_history() -> None:
    """Current mileage on garage vehicles and append-only mileage history."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "garage_vehicles" not in tables:
        return

    columns = {col["name"] for col in inspector.get_columns("garage_vehicles")}
    if "mileage_km" not in columns:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE garage_vehicles ADD COLUMN mileage_km INTEGER"))
        logger.info("Applied garage_vehicles.mileage_km patch")

    if "garage_vehicle_mileage_history" in tables:
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE garage_vehicle_mileage_history (
            id SERIAL PRIMARY KEY,
            garage_vehicle_id INTEGER NOT NULL REFERENCES garage_vehicles(id) ON DELETE CASCADE,
            mileage_km INTEGER NOT NULL,
            repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE SET NULL,
            recorded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE garage_vehicle_mileage_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            garage_vehicle_id INTEGER NOT NULL REFERENCES garage_vehicles(id) ON DELETE CASCADE,
            mileage_km INTEGER NOT NULL,
            repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE SET NULL,
            recorded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    with engine.begin() as conn:
        conn.execute(text(ddl))
        conn.execute(
            text(
                "CREATE INDEX ix_garage_vehicle_mileage_history_vehicle_id "
                "ON garage_vehicle_mileage_history (garage_vehicle_id)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX ix_garage_vehicle_mileage_history_repair_order_id "
                "ON garage_vehicle_mileage_history (repair_order_id)"
            )
        )
        if "repair_orders" in tables and "mileage_km" in {
            col["name"] for col in inspector.get_columns("repair_orders")
        }:
            if engine.dialect.name == "postgresql":
                conn.execute(
                    text(
                        """
                        UPDATE garage_vehicles AS gv
                        SET mileage_km = latest.mileage_km
                        FROM (
                            SELECT DISTINCT ON (vehicle_id)
                                vehicle_id,
                                mileage_km
                            FROM repair_orders
                            WHERE mileage_km IS NOT NULL
                            ORDER BY vehicle_id, updated_at DESC, id DESC
                        ) AS latest
                        WHERE gv.id = latest.vehicle_id
                          AND gv.mileage_km IS NULL
                        """
                    )
                )
            else:
                conn.execute(
                    text(
                        """
                        UPDATE garage_vehicles
                        SET mileage_km = (
                            SELECT ro.mileage_km
                            FROM repair_orders ro
                            WHERE ro.vehicle_id = garage_vehicles.id
                              AND ro.mileage_km IS NOT NULL
                            ORDER BY ro.updated_at DESC, ro.id DESC
                            LIMIT 1
                        )
                        WHERE mileage_km IS NULL
                        """
                    )
                )
            conn.execute(
                text(
                    """
                    INSERT INTO garage_vehicle_mileage_history (
                        garage_vehicle_id,
                        mileage_km,
                        repair_order_id,
                        recorded_by_user_id,
                        recorded_at,
                        created_at
                    )
                    SELECT
                        ro.vehicle_id,
                        ro.mileage_km,
                        ro.id,
                        ro.accepted_by_user_id,
                        COALESCE(ro.updated_at, ro.created_at),
                        COALESCE(ro.updated_at, ro.created_at)
                    FROM repair_orders ro
                    WHERE ro.mileage_km IS NOT NULL
                    ORDER BY ro.id
                    """
                )
            )

    logger.info("Applied garage_vehicle_mileage_history table patch")


def ensure_storage_location_geocode_columns() -> None:
    """Add geocode columns to storage_locations for part detail maps."""
    inspector = inspect(engine)
    if "storage_locations" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("storage_locations")}
    is_pg = engine.dialect.name == "postgresql"
    float_type = "DOUBLE PRECISION" if is_pg else "REAL"
    timestamp_type = "TIMESTAMP" if is_pg else "DATETIME"

    statements = []
    if "latitude" not in columns:
        statements.append(f"ALTER TABLE storage_locations ADD COLUMN latitude {float_type}")
    if "longitude" not in columns:
        statements.append(f"ALTER TABLE storage_locations ADD COLUMN longitude {float_type}")
    if "geocoded_at" not in columns:
        statements.append(f"ALTER TABLE storage_locations ADD COLUMN geocoded_at {timestamp_type}")
    if "geocode_qc" not in columns:
        qc_type = "SMALLINT" if is_pg else "INTEGER"
        statements.append(f"ALTER TABLE storage_locations ADD COLUMN geocode_qc {qc_type}")

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied storage_locations geocode column patches: %s", statements)


def ensure_vpn_bot_tables() -> None:
    """Create VPN Telegram bot integration singleton table."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())

    if "site_vpn_bot_integration" in table_names:
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE site_vpn_bot_integration (
            id INTEGER PRIMARY KEY,
            bot_token_encrypted TEXT,
            is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            last_apply_status TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
        seed = (
            "INSERT INTO site_vpn_bot_integration (id, is_enabled) "
            "VALUES (1, FALSE) ON CONFLICT (id) DO NOTHING"
        )
    else:
        ddl = """
        CREATE TABLE site_vpn_bot_integration (
            id INTEGER PRIMARY KEY,
            bot_token_encrypted TEXT,
            is_enabled BOOLEAN NOT NULL DEFAULT 0,
            last_apply_status TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        seed = (
            "INSERT OR IGNORE INTO site_vpn_bot_integration (id, is_enabled) "
            "VALUES (1, 0)"
        )

    with engine.begin() as conn:
        conn.execute(text(ddl))
        conn.execute(text(seed))
    logger.info("Applied site_vpn_bot_integration table patch")


def ensure_marzvpn_admin_tables() -> None:
    """Admin fields + payments for MarzVPN users (shared with Telegram bot)."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    is_pg = engine.dialect.name == "postgresql"

    if "marzvpn_users" in table_names:
        cols = {c["name"] for c in inspector.get_columns("marzvpn_users")}
        if "account_status" not in cols:
            with engine.begin() as conn:
                if is_pg:
                    conn.execute(
                        text(
                            "ALTER TABLE marzvpn_users "
                            "ADD COLUMN account_status VARCHAR(32) NOT NULL DEFAULT 'active'"
                        )
                    )
                else:
                    conn.execute(
                        text(
                            "ALTER TABLE marzvpn_users "
                            "ADD COLUMN account_status VARCHAR(32) NOT NULL DEFAULT 'active'"
                        )
                    )
            logger.info("Added marzvpn_users.account_status")

    if "marzvpn_payments" not in table_names and "marzvpn_users" in table_names:
        if is_pg:
            ddl = """
            CREATE TABLE marzvpn_payments (
                id SERIAL PRIMARY KEY,
                telegram_id BIGINT NOT NULL REFERENCES marzvpn_users(telegram_id),
                amount_rub NUMERIC(12, 2) NOT NULL DEFAULT 0,
                days_granted INTEGER NOT NULL DEFAULT 0,
                status VARCHAR(32) NOT NULL DEFAULT 'pending',
                provider VARCHAR(64),
                external_id VARCHAR(128),
                note TEXT,
                created_by_admin_id INTEGER,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                paid_at TIMESTAMPTZ
            )
            """
            idx = (
                "CREATE INDEX IF NOT EXISTS ix_marzvpn_payments_telegram_id "
                "ON marzvpn_payments (telegram_id)"
            )
        else:
            ddl = """
            CREATE TABLE marzvpn_payments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                telegram_id BIGINT NOT NULL REFERENCES marzvpn_users(telegram_id),
                amount_rub NUMERIC(12, 2) NOT NULL DEFAULT 0,
                days_granted INTEGER NOT NULL DEFAULT 0,
                status VARCHAR(32) NOT NULL DEFAULT 'pending',
                provider VARCHAR(64),
                external_id VARCHAR(128),
                note TEXT,
                created_by_admin_id INTEGER,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                paid_at DATETIME
            )
            """
            idx = (
                "CREATE INDEX IF NOT EXISTS ix_marzvpn_payments_telegram_id "
                "ON marzvpn_payments (telegram_id)"
            )
        with engine.begin() as conn:
            conn.execute(text(ddl))
            conn.execute(text(idx))
        logger.info("Applied marzvpn_payments table patch")


def _boolean_not_null_default(default: str) -> str:
    if engine.dialect.name == "postgresql":
        return f"BOOLEAN NOT NULL DEFAULT {default}"
    default_int = "1" if default == "TRUE" else "0"
    return f"BOOLEAN NOT NULL DEFAULT {default_int}"


def ensure_organizations_is_seller_business_column() -> None:
    """Add is_seller_business flag to organizations."""
    inspector = inspect(engine)
    if "organizations" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("organizations")}
    if "is_seller_business" in columns:
        return

    stmt = (
        "ALTER TABLE organizations ADD COLUMN is_seller_business "
        + _boolean_not_null_default("FALSE")
    )

    with engine.begin() as conn:
        conn.execute(text(stmt))
        # Backfill: orgs that already have seller users.
        if engine.dialect.name == "postgresql":
            conn.execute(
                text(
                    """
                    UPDATE organizations o
                    SET is_seller_business = TRUE
                    WHERE EXISTS (
                        SELECT 1 FROM users u
                        WHERE u.organization_id = o.id AND u.is_seller = TRUE
                    )
                    """
                )
            )
        else:
            conn.execute(
                text(
                    """
                    UPDATE organizations
                    SET is_seller_business = 1
                    WHERE EXISTS (
                        SELECT 1 FROM users u
                        WHERE u.organization_id = organizations.id AND u.is_seller = 1
                    )
                    """
                )
            )

    logger.info("Applied organizations is_seller_business column patch")


def ensure_pending_sellers_direction_columns() -> None:
    """Add wants_seller/wants_autoservice flags to pending_sellers."""
    inspector = inspect(engine)
    if "pending_sellers" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("pending_sellers")}
    statements = []

    if "wants_seller" not in columns:
        statements.append(
            "ALTER TABLE pending_sellers ADD COLUMN wants_seller "
            + _boolean_not_null_default("TRUE")
        )
    if "wants_autoservice" not in columns:
        statements.append(
            "ALTER TABLE pending_sellers ADD COLUMN wants_autoservice "
            + _boolean_not_null_default("FALSE")
        )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied pending_sellers direction column patches: %s", statements)


def ensure_autoservice_application_direction_columns() -> None:
    """Add requested_seller/requested_autoservice to autoservice_tariff_applications."""
    inspector = inspect(engine)
    if "autoservice_tariff_applications" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("autoservice_tariff_applications")}
    statements = []

    if "requested_seller" not in columns:
        statements.append(
            "ALTER TABLE autoservice_tariff_applications ADD COLUMN requested_seller "
            + _boolean_not_null_default("FALSE")
        )
    if "requested_autoservice" not in columns:
        # Legacy applications were autoservice-only requests.
        statements.append(
            "ALTER TABLE autoservice_tariff_applications ADD COLUMN requested_autoservice "
            + _boolean_not_null_default("TRUE")
        )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied autoservice_tariff_applications direction column patches: %s", statements)


def ensure_autoservice_payments_audit_columns() -> None:
    """Add paid_at / soft-delete columns to autoservice_payments."""
    inspector = inspect(engine)
    if "autoservice_payments" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("autoservice_payments")}
    statements: list[str] = []
    ts = "TIMESTAMPTZ" if engine.dialect.name == "postgresql" else "DATETIME"

    if "paid_at" not in columns:
        statements.append(f"ALTER TABLE autoservice_payments ADD COLUMN paid_at {ts}")
    if "cancelled_at" not in columns:
        statements.append(f"ALTER TABLE autoservice_payments ADD COLUMN cancelled_at {ts}")
    if "cancelled_by_user_id" not in columns:
        statements.append(
            "ALTER TABLE autoservice_payments ADD COLUMN cancelled_by_user_id INTEGER"
        )

    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
        conn.execute(
            text(
                "UPDATE autoservice_payments SET paid_at = created_at "
                "WHERE paid_at IS NULL"
            )
        )

    logger.info("Applied autoservice_payments audit column patches: %s", statements)


def ensure_repair_order_shop_parts_consumed_flag() -> None:
    """Add autoservice_stock_consumed for idempotent order stock fulfillment."""
    inspector = inspect(engine)
    if "repair_order_shop_parts" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_order_shop_parts")}
    if "autoservice_stock_consumed" in columns:
        return

    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE repair_order_shop_parts ADD COLUMN autoservice_stock_consumed "
                + _boolean_not_null_default("FALSE")
            )
        )
        conn.execute(
            text(
                """
                UPDATE repair_order_shop_parts p
                SET autoservice_stock_consumed = TRUE
                WHERE p.source = 'autoservice_stock'
                  AND EXISTS (
                      SELECT 1 FROM repair_orders o
                      WHERE o.id = p.order_id AND o.status = 'completed'
                  )
                """
            )
        )
        # Repair legacy leak: expenses left behind by orders cancelled after
        # completion. Return quantities and drop those expenses.
        if "autoservice_warehouse_expenses" in inspector.get_table_names():
            conn.execute(
                text(
                    """
                    UPDATE autoservice_warehouse_items i
                    SET quantity = COALESCE(i.quantity, 0) + (
                        SELECT COALESCE(SUM(e.quantity), 0)
                        FROM autoservice_warehouse_expenses e
                        JOIN repair_orders o ON o.id = e.repair_order_id
                        WHERE e.item_id = i.id AND o.status = 'cancelled'
                    )
                    WHERE EXISTS (
                        SELECT 1
                        FROM autoservice_warehouse_expenses e
                        JOIN repair_orders o ON o.id = e.repair_order_id
                        WHERE e.item_id = i.id AND o.status = 'cancelled'
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    DELETE FROM autoservice_warehouse_expenses
                    WHERE repair_order_id IN (
                        SELECT id FROM repair_orders WHERE status = 'cancelled'
                    )
                    """
                )
            )

    logger.info("Applied repair_order_shop_parts consumed flag patch")


def ensure_repair_orders_discount_column() -> None:
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    if "discount_percent" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE repair_orders ADD COLUMN discount_percent "
                "NUMERIC(5,2) NOT NULL DEFAULT 0"
            )
        )
    logger.info("Applied repair_orders.discount_percent patch")


def ensure_repair_orders_markup_column() -> None:
    """Наценка конкретного заказ-наряда; NULL = общая (site_settings)."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("repair_orders")}
    if "markup_percent" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE repair_orders ADD COLUMN markup_percent "
                "NUMERIC(6,2) NULL"
            )
        )
    logger.info("Applied repair_orders.markup_percent patch")


def ensure_autoservice_clients_discount_column() -> None:
    inspector = inspect(engine)
    if "autoservice_clients" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_clients")}
    if "discount_percent" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE autoservice_clients ADD COLUMN discount_percent "
                "NUMERIC(5,2) NOT NULL DEFAULT 0"
            )
        )
    logger.info("Applied autoservice_clients.discount_percent patch")


def ensure_payroll_accruals_employee_not_null() -> None:
    """Drop orphaned accruals and make employee_id NOT NULL."""
    inspector = inspect(engine)
    if "autoservice_payroll_accruals" not in inspector.get_table_names():
        return
    columns = {col["name"]: col for col in inspector.get_columns("autoservice_payroll_accruals")}
    col = columns.get("employee_id")
    if col is None or col.get("nullable") is False:
        return

    try:
        with engine.begin() as conn:
            conn.execute(
                text("DELETE FROM autoservice_payroll_accruals WHERE employee_id IS NULL")
            )
            if engine.dialect.name == "postgresql":
                conn.execute(
                    text(
                        "ALTER TABLE autoservice_payroll_accruals "
                        "ALTER COLUMN employee_id SET NOT NULL"
                    )
                )
    except Exception:
        logger.exception("payroll accruals employee_id NOT NULL patch failed")
        return

    logger.info("Applied autoservice_payroll_accruals employee_id NOT NULL patch")


def ensure_autoservice_warehouse_items_nonnegative() -> None:
    """CHECK quantity >= 0 and reserved_qty >= 0 on autoservice_warehouse_items."""
    if engine.dialect.name != "postgresql":
        return
    inspector = inspect(engine)
    if "autoservice_warehouse_items" not in inspector.get_table_names():
        return

    existing = {
        c["name"]
        for c in inspector.get_check_constraints("autoservice_warehouse_items")
    }
    statements = []
    if "ck_autoservice_wh_items_quantity_nonneg" not in existing:
        statements.append(
            "ALTER TABLE autoservice_warehouse_items "
            "ADD CONSTRAINT ck_autoservice_wh_items_quantity_nonneg "
            "CHECK (quantity >= 0)"
        )
    if "ck_autoservice_wh_items_reserved_nonneg" not in existing:
        statements.append(
            "ALTER TABLE autoservice_warehouse_items "
            "ADD CONSTRAINT ck_autoservice_wh_items_reserved_nonneg "
            "CHECK (reserved_qty >= 0)"
        )
    if not statements:
        return

    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "UPDATE autoservice_warehouse_items SET quantity = 0 "
                    "WHERE quantity < 0"
                )
            )
            conn.execute(
                text(
                    "UPDATE autoservice_warehouse_items SET reserved_qty = 0 "
                    "WHERE reserved_qty < 0"
                )
            )
            for stmt in statements:
                conn.execute(text(stmt))
    except Exception:
        logger.exception("autoservice_warehouse_items non-negative checks failed")
        return

    logger.info("Applied autoservice_warehouse_items check constraints: %s", statements)


def ensure_sms_messages_table() -> None:
    """Create sms_messages - log of sent SMS (SMSC)."""
    inspector = inspect(engine)
    if "sms_messages" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE sms_messages (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NULL,
            inspection_booking_id INTEGER NULL,
            phone VARCHAR(40) NOT NULL,
            text TEXT NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'sent',
            cost NUMERIC(12, 4) NULL,
            error_message TEXT NULL,
            provider_message_id VARCHAR(64) NULL,
            created_by_user_id INTEGER NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE sms_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NULL,
            inspection_booking_id INTEGER NULL,
            phone VARCHAR(40) NOT NULL,
            text TEXT NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'sent',
            cost NUMERIC(12, 4) NULL,
            error_message TEXT NULL,
            provider_message_id VARCHAR(64) NULL,
            created_by_user_id INTEGER NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """

    index_stmts = [
        "CREATE INDEX IF NOT EXISTS ix_sms_messages_organization_id ON sms_messages (organization_id)",
        "CREATE INDEX IF NOT EXISTS ix_sms_messages_inspection_booking_id ON sms_messages (inspection_booking_id)",
        "CREATE INDEX IF NOT EXISTS ix_sms_messages_status ON sms_messages (status)",
        "CREATE INDEX IF NOT EXISTS ix_sms_messages_created_at ON sms_messages (created_at)",
    ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in index_stmts:
            conn.execute(text(stmt))

    logger.info("Applied sms_messages table patch")


def ensure_site_settings_smsc_columns() -> None:
    """SMSC credentials in site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    statements = []
    if "smsc_login" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN smsc_login VARCHAR(64)")
    if "smsc_password" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN smsc_password VARCHAR(200)")
    if "smsgold_user" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN smsgold_user VARCHAR(64)")
    if "smsgold_password" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN smsgold_password VARCHAR(200)")
    if "smsgold_sender" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN smsgold_sender VARCHAR(16)")
    if "sms_provider" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN sms_provider VARCHAR(16)")
        statements.append("UPDATE site_settings SET sms_provider = 'smsgold' WHERE sms_provider IS NULL")
    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied site_settings SMSC columns patch: %s", statements)


def ensure_sms_messages_provider_column() -> None:
    """sms_messages.provider — каким шлюзом отправлено (smsc/smsgold)."""
    inspector = inspect(engine)
    if "sms_messages" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("sms_messages")}
    if "provider" in columns:
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE sms_messages ADD COLUMN provider VARCHAR(16)"))
        conn.execute(text("UPDATE sms_messages SET provider = 'smsc' WHERE provider IS NULL"))

    logger.info("Applied sms_messages.provider patch")


def ensure_caldav_accounts_table() -> None:
    """caldav_accounts — CalDAV-аккаунты сотрудников (Radicale, iPhone)."""
    inspector = inspect(engine)
    if "caldav_accounts" in inspector.get_table_names():
        return

    with engine.begin() as conn:
        conn.execute(text("""
            CREATE TABLE caldav_accounts (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
                organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
                caldav_username VARCHAR(64) NOT NULL UNIQUE,
                last_synced_at TIMESTAMP,
                created_at TIMESTAMP NOT NULL DEFAULT now()
            )
        """))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_caldav_accounts_user_id ON caldav_accounts (user_id)"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_caldav_accounts_organization_id ON caldav_accounts (organization_id)"
        ))

    logger.info("Applied caldav_accounts table patch")


def ensure_caldav_password_cipher() -> None:
    """caldav_accounts.caldav_password_cipher — Fernet-шифр пароля CalDAV.
    Пароль нужен в открытом виде для выдачи iOS .mobileconfig и данных
    DAVx⁵ без сброса пароля на уже настроенных устройствах."""
    inspector = inspect(engine)
    if "caldav_accounts" not in inspector.get_table_names():
        return
    columns = {c["name"] for c in inspector.get_columns("caldav_accounts")}
    if "caldav_password_cipher" in columns:
        return

    with engine.begin() as conn:
        conn.execute(text(
            "ALTER TABLE caldav_accounts ADD COLUMN caldav_password_cipher TEXT"
        ))

    logger.info("Applied caldav_password_cipher patch")


def ensure_employee_work_zones_table() -> None:
    """employee_work_zones — связь сотрудников с рабочими зонами."""
    inspector = inspect(engine)
    if "employee_work_zones" in inspector.get_table_names():
        return

    with engine.begin() as conn:
        conn.execute(text("""
            CREATE TABLE employee_work_zones (
                id SERIAL PRIMARY KEY,
                organization_employee_id INTEGER NOT NULL REFERENCES organization_employees(id) ON DELETE CASCADE,
                work_zone_id INTEGER REFERENCES autoservice_work_zones(id) ON DELETE CASCADE,
                can_view BOOLEAN NOT NULL DEFAULT TRUE,
                can_edit BOOLEAN NOT NULL DEFAULT FALSE,
                can_caldav BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT uq_employee_work_zone_employee_zone UNIQUE (organization_employee_id, work_zone_id)
            )
        """))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_employee_work_zones_organization_employee_id ON employee_work_zones (organization_employee_id)"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_employee_work_zones_work_zone_id ON employee_work_zones (work_zone_id)"
        ))
        _create_employee_work_zones_unassigned_index(conn)

    logger.info("Applied employee_work_zones table patch")


def _create_employee_work_zones_unassigned_index(conn) -> None:
    conn.execute(text(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_work_zone_employee_unassigned "
        "ON employee_work_zones (organization_employee_id) WHERE work_zone_id IS NULL"
    ))


def ensure_employee_work_zones_unassigned_zone() -> None:
    """Разрешить work_zone_id IS NULL — права на псевдозону «Без рабочей зоны»."""
    inspector = inspect(engine)
    if "employee_work_zones" not in inspector.get_table_names():
        return

    column = next(
        (col for col in inspector.get_columns("employee_work_zones") if col["name"] == "work_zone_id"),
        None,
    )
    if column is not None and not column.get("nullable", True):
        with engine.begin() as conn:
            conn.execute(text(
                "ALTER TABLE employee_work_zones ALTER COLUMN work_zone_id DROP NOT NULL"
            ))
        logger.info("Applied employee_work_zones nullable work_zone_id patch")

    with engine.begin() as conn:
        _create_employee_work_zones_unassigned_index(conn)


def ensure_employee_work_zones_mode_columns() -> None:
    """Добавить колонки прав планировщика в существующую employee_work_zones."""
    inspector = inspect(engine)
    if "employee_work_zones" not in inspector.get_table_names():
        return

    columns = {col["name"] for col in inspector.get_columns("employee_work_zones")}
    statements = []
    if "can_view" not in columns:
        statements.append("ALTER TABLE employee_work_zones ADD COLUMN can_view BOOLEAN NOT NULL DEFAULT TRUE")
    if "can_edit" not in columns:
        statements.append("ALTER TABLE employee_work_zones ADD COLUMN can_edit BOOLEAN NOT NULL DEFAULT FALSE")
    if "can_caldav" not in columns:
        statements.append("ALTER TABLE employee_work_zones ADD COLUMN can_caldav BOOLEAN NOT NULL DEFAULT FALSE")

    if statements:
        with engine.begin() as conn:
            for stmt in statements:
                conn.execute(text(stmt))
        logger.info("Applied employee_work_zones mode columns patch")


def ensure_inspection_permissions() -> None:
    """Add new inspection-related permissions (own bookings, zone assignment, calendar creation)."""
    inspector = inspect(engine)
    if "permissions" not in inspector.get_table_names():
        return

    new_permissions = [
        ("autoservice.inspections.own", "Записи на осмотр: только свои"),
        ("autoservice.inspections.assign_zones", "Рабочие зоны: назначение сотрудникам"),
        ("autoservice.inspections.calendar_create", "Записи на осмотр: создание из календаря"),
    ]

    inserted: list[str] = []
    with engine.begin() as conn:
        for code, name in new_permissions:
            result = conn.execute(
                text(
                    "INSERT INTO permissions (code, name) "
                    "SELECT :code, :name "
                    "WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE code = :code)"
                ),
                {"code": code, "name": name},
            )
            if result.rowcount:  # type: ignore[attr-defined]
                inserted.append(code)

    if inserted:
        logger.info("Applied new inspection permissions: %s", inserted)
    else:
        logger.info("Inspection permissions already up to date")


def ensure_planner_mode_permissions() -> None:
    """Добавить права детальных режимов планировщика (view/edit/caldav)."""
    inspector = inspect(engine)
    if "permissions" not in inspector.get_table_names():
        return

    migration_path = Path(__file__).resolve().parent.parent.parent / "migrations" / "add_planner_mode_permissions.sql"
    if not migration_path.exists():
        logger.warning("Migration file not found: %s", migration_path)
        return

    sql = migration_path.read_text(encoding="utf-8")
    statements = [stmt.strip() for stmt in sql.split(";") if stmt.strip()]

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))


def _requisite_set_column_defs() -> list[str]:
    """Three independent requisite sets (individual / IE / legal entity) on one row."""
    return [
        "person_type_default VARCHAR(16) NOT NULL DEFAULT 'individual'",
        "ind_name VARCHAR(255)",
        "ie_name VARCHAR(255)",
        "legal_name VARCHAR(255)",
        "inn_individual VARCHAR(12)",
        "inn_ie VARCHAR(12)",
        "inn_legal VARCHAR(12)",
        "kpp VARCHAR(9)",
        "ogrnip VARCHAR(15)",
        "ogrn VARCHAR(15)",
        "address TEXT",
        "email VARCHAR(255)",
    ]


def _add_columns_if_missing(table: str, column_defs: list[str]) -> None:
    inspector = inspect(engine)
    if table not in inspector.get_table_names():
        return
    existing = {col["name"] for col in inspector.get_columns(table)}
    statements = [
        f"ALTER TABLE {table} ADD COLUMN {chunk}"
        for chunk in column_defs
        if chunk.split()[0] not in existing
    ]
    if not statements:
        return
    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))
    logger.info("Applied %s column patch: %s", table, statements)


def ensure_autoservice_contractors_table() -> None:
    """Contractors: outside organizations the service subcontracts works to."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "organizations" not in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    now_sql = "NOW()" if is_pg else "CURRENT_TIMESTAMP"
    bool_true = "TRUE" if is_pg else "1"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"

    if "autoservice_contractors" not in tables:
        req_cols = ",\n            ".join(_requisite_set_column_defs())
        ddl = f"""
        CREATE TABLE autoservice_contractors (
            id {pk},
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            name VARCHAR(120) NOT NULL,
            phone VARCHAR(32),
            note TEXT,
            is_active BOOLEAN NOT NULL DEFAULT {bool_true},
            {req_cols},
            created_at {ts_type} NOT NULL DEFAULT {now_sql},
            updated_at {ts_type} NOT NULL DEFAULT {now_sql},
            {"CONSTRAINT uq_autoservice_contractors_org_name UNIQUE (organization_id, name)" if is_pg else "UNIQUE (organization_id, name)"}
        )
        """
        with engine.begin() as conn:
            conn.execute(text(ddl))
            if is_pg:
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_autoservice_contractors_org "
                        "ON autoservice_contractors (organization_id)"
                    )
                )
        logger.info("Applied autoservice_contractors table patch")

    _add_columns_if_missing("autoservice_contractors", _requisite_set_column_defs())


def ensure_repair_order_work_contractors_table() -> None:
    """Per-work fixed-sum assignments to contractors."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "repair_order_work_contractors" in tables:
        return
    if "repair_order_works" not in tables or "autoservice_contractors" not in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    numeric = "NUMERIC(12, 2)" if is_pg else "REAL"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    now_sql = "NOW()" if is_pg else "CURRENT_TIMESTAMP"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    ddl = f"""
    CREATE TABLE repair_order_work_contractors (
        id {pk},
        work_id INTEGER NOT NULL REFERENCES repair_order_works(id) ON DELETE CASCADE,
        contractor_id INTEGER NOT NULL REFERENCES autoservice_contractors(id) ON DELETE RESTRICT,
        amount {numeric} NOT NULL DEFAULT 0 CHECK (amount >= 0),
        created_at {ts_type} NOT NULL DEFAULT {now_sql},
        {"CONSTRAINT uq_repair_order_work_contractors UNIQUE (work_id, contractor_id)" if is_pg else "UNIQUE (work_id, contractor_id)"}
    )
    """
    with engine.begin() as conn:
        conn.execute(text(ddl))
        if is_pg:
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_repair_order_work_contractors_work_id "
                    "ON repair_order_work_contractors (work_id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_repair_order_work_contractors_contractor_id "
                    "ON repair_order_work_contractors (contractor_id)"
                )
            )
    logger.info("Applied repair_order_work_contractors table patch")


def ensure_autoservice_contractor_payouts_table() -> None:
    """Materialized contractor payouts, kept out of payroll accruals on purpose."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "autoservice_contractor_payouts" in tables:
        return
    if "organizations" not in tables or "repair_orders" not in tables:
        return
    if "autoservice_contractors" not in tables or "repair_order_works" not in tables:
        return

    is_pg = engine.dialect.name == "postgresql"
    numeric = "NUMERIC(12, 2)" if is_pg else "REAL"
    ts_type = "TIMESTAMPTZ" if is_pg else "DATETIME"
    now_sql = "NOW()" if is_pg else "CURRENT_TIMESTAMP"
    pk = "SERIAL PRIMARY KEY" if is_pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    ddl = f"""
    CREATE TABLE autoservice_contractor_payouts (
        id {pk},
        organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
        contractor_id INTEGER NOT NULL REFERENCES autoservice_contractors(id) ON DELETE CASCADE,
        order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
        work_id INTEGER REFERENCES repair_order_works(id) ON DELETE SET NULL,
        work_title VARCHAR(255),
        accrual_type VARCHAR(32) NOT NULL DEFAULT 'contractor_fixed',
        amount {numeric} NOT NULL DEFAULT 0,
        accrued_at {ts_type} NOT NULL DEFAULT {now_sql}
    )
    """
    with engine.begin() as conn:
        conn.execute(text(ddl))
        if is_pg:
            for col in ("organization_id", "contractor_id", "order_id", "accrued_at"):
                conn.execute(
                    text(
                        f"CREATE INDEX IF NOT EXISTS ix_autoservice_contractor_payouts_{col} "
                        f"ON autoservice_contractor_payouts ({col})"
                    )
                )
    logger.info("Applied autoservice_contractor_payouts table patch")
    logger.info("Applied planner mode permissions migration")


def ensure_users_cabinet_access_columns() -> None:
    """Cabinet access flags for staff of the main (admin-directed) organization."""
    inspector = inspect(engine)
    if "users" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("users")}
    missing = [
        name
        for name in ("cabinet_seller_enabled", "cabinet_autoservice_enabled")
        if name not in columns
    ]
    if not missing:
        return

    is_pg = engine.dialect.name == "postgresql"
    bool_false = "FALSE" if is_pg else "0"
    bool_true = "TRUE" if is_pg else "1"

    with engine.begin() as conn:
        for name in missing:
            conn.execute(
                text(
                    f"ALTER TABLE users ADD COLUMN {name} BOOLEAN NOT NULL DEFAULT {bool_false}"
                )
            )
        # Backfill: employees of organizations whose director is an admin previously
        # could switch into both cabinets; preserve that access for them.
        conn.execute(
            text(
                f"""UPDATE users
                SET cabinet_seller_enabled = {bool_true},
                    cabinet_autoservice_enabled = {bool_true}
                WHERE is_employee = {bool_true}
                  AND is_admin = {bool_false}
                  AND organization_id IS NOT NULL
                  AND organization_id IN (
                      SELECT DISTINCT organization_id FROM users
                      WHERE is_director = {bool_true}
                        AND is_admin = {bool_true}
                        AND organization_id IS NOT NULL
                  )"""
            )
        )
    logger.info("Applied users cabinet access columns patch")


def ensure_evak_users_username_email_length() -> None:
    """Allow evak admin usernames to store full email addresses."""
    inspector = inspect(engine)
    if "evak_users" not in inspector.get_table_names():
        return
    columns = {col["name"]: col for col in inspector.get_columns("evak_users")}
    username_column = columns.get("username")
    if not username_column:
        return
    length = getattr(username_column.get("type"), "length", None)
    if length is None or length >= 255:
        return
    if engine.dialect.name != "postgresql":
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE evak_users ALTER COLUMN username TYPE VARCHAR(255)"))
    logger.info("Applied evak_users username length patch")


def ensure_autoservice_settings_forwarding_email_column() -> None:
    """Add forwarding_email to autoservice_settings (reply forwarding target)."""
    inspector = inspect(engine)
    if "autoservice_settings" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("autoservice_settings")}
    if "forwarding_email" in columns:
        return
    with engine.begin() as conn:
        conn.execute(
            text("ALTER TABLE autoservice_settings ADD COLUMN forwarding_email VARCHAR(255)")
        )
    logger.info("Applied autoservice_settings.forwarding_email column patch")


def ensure_autoservice_invoice_emails_table() -> None:
    """Create autoservice_invoice_emails journal for invoice email forwarding."""
    inspector = inspect(engine)
    if "autoservice_invoice_emails" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_invoice_emails (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            repair_order_id INTEGER NOT NULL REFERENCES repair_orders(id),
            recipient_email VARCHAR(255) NOT NULL,
            subject VARCHAR(500) NOT NULL,
            message_id VARCHAR(255) NOT NULL,
            reference_token VARCHAR(32) NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'sent',
            error TEXT,
            replied_at TIMESTAMPTZ,
            sent_by_user_id INTEGER REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
        indexes = [
            "CREATE UNIQUE INDEX uq_autoservice_invoice_emails_message_id ON autoservice_invoice_emails (message_id)",
            "CREATE UNIQUE INDEX uq_autoservice_invoice_emails_reference_token ON autoservice_invoice_emails (reference_token)",
            "CREATE INDEX ix_autoservice_invoice_emails_org ON autoservice_invoice_emails (organization_id)",
            "CREATE INDEX ix_autoservice_invoice_emails_order ON autoservice_invoice_emails (repair_order_id)",
        ]
    else:
        ddl = """
        CREATE TABLE autoservice_invoice_emails (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            repair_order_id INTEGER NOT NULL REFERENCES repair_orders(id),
            recipient_email VARCHAR(255) NOT NULL,
            subject VARCHAR(500) NOT NULL,
            message_id VARCHAR(255) NOT NULL,
            reference_token VARCHAR(32) NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'sent',
            error TEXT,
            replied_at DATETIME,
            sent_by_user_id INTEGER REFERENCES users(id),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
        indexes = [
            "CREATE UNIQUE INDEX uq_autoservice_invoice_emails_message_id ON autoservice_invoice_emails (message_id)",
            "CREATE UNIQUE INDEX uq_autoservice_invoice_emails_reference_token ON autoservice_invoice_emails (reference_token)",
            "CREATE INDEX ix_autoservice_invoice_emails_org ON autoservice_invoice_emails (organization_id)",
            "CREATE INDEX ix_autoservice_invoice_emails_order ON autoservice_invoice_emails (repair_order_id)",
        ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in indexes:
            conn.execute(text(stmt))
    logger.info("Applied autoservice_invoice_emails table patch")


def ensure_autoservice_invoice_shares_table() -> None:
    """Create autoservice_invoice_shares table (Telegram/MAX/SMS invoice delivery)."""
    inspector = inspect(engine)
    if "autoservice_invoice_shares" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_invoice_shares (
            id SERIAL PRIMARY KEY,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            repair_order_id INTEGER NOT NULL REFERENCES repair_orders(id),
            token VARCHAR(64) NOT NULL,
            channel VARCHAR(16) NOT NULL,
            file_path VARCHAR(500) NOT NULL,
            invoice_number VARCHAR(64),
            recipient_phone VARCHAR(40),
            status VARCHAR(16) NOT NULL DEFAULT 'pending',
            delivered_at TIMESTAMPTZ,
            expires_at TIMESTAMPTZ NOT NULL,
            created_by_user_id INTEGER REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE autoservice_invoice_shares (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            organization_id VARCHAR(10) NOT NULL REFERENCES organizations(id),
            repair_order_id INTEGER NOT NULL REFERENCES repair_orders(id),
            token VARCHAR(64) NOT NULL,
            channel VARCHAR(16) NOT NULL,
            file_path VARCHAR(500) NOT NULL,
            invoice_number VARCHAR(64),
            recipient_phone VARCHAR(40),
            status VARCHAR(16) NOT NULL DEFAULT 'pending',
            delivered_at DATETIME,
            expires_at DATETIME NOT NULL,
            created_by_user_id INTEGER REFERENCES users(id),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    indexes = [
        "CREATE UNIQUE INDEX uq_autoservice_invoice_shares_token ON autoservice_invoice_shares (token)",
        "CREATE INDEX ix_autoservice_invoice_shares_org ON autoservice_invoice_shares (organization_id)",
        "CREATE INDEX ix_autoservice_invoice_shares_order ON autoservice_invoice_shares (repair_order_id)",
    ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in indexes:
            conn.execute(text(stmt))
    logger.info("Applied autoservice_invoice_shares table patch")


def ensure_autoservice_invoice_bot_chats_table() -> None:
    """Create autoservice_invoice_bot_chats table (known client chats of invoice bots)."""
    inspector = inspect(engine)
    if "autoservice_invoice_bot_chats" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE autoservice_invoice_bot_chats (
            id SERIAL PRIMARY KEY,
            channel VARCHAR(16) NOT NULL,
            chat_id BIGINT NOT NULL,
            username VARCHAR(128),
            first_name VARCHAR(128),
            last_name VARCHAR(128),
            last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    else:
        ddl = """
        CREATE TABLE autoservice_invoice_bot_chats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            channel VARCHAR(16) NOT NULL,
            chat_id INTEGER NOT NULL,
            username VARCHAR(128),
            first_name VARCHAR(128),
            last_name VARCHAR(128),
            last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    indexes = [
        "CREATE UNIQUE INDEX uq_invoice_bot_chats_channel_chat ON autoservice_invoice_bot_chats (channel, chat_id)",
    ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in indexes:
            conn.execute(text(stmt))
    logger.info("Applied autoservice_invoice_bot_chats table patch")


def ensure_site_settings_messenger_bot_columns() -> None:
    """Telegram/MAX invoice bot credentials in site_settings."""
    inspector = inspect(engine)
    if "site_settings" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("site_settings")}
    statements = []
    if "telegram_invoice_bot_token" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN telegram_invoice_bot_token VARCHAR(200)")
    if "telegram_invoice_bot_username" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN telegram_invoice_bot_username VARCHAR(64)")
    if "max_invoice_bot_token" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN max_invoice_bot_token VARCHAR(200)")
    if "max_invoice_bot_username" not in columns:
        statements.append("ALTER TABLE site_settings ADD COLUMN max_invoice_bot_username VARCHAR(64)")
    if not statements:
        return

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    logger.info("Applied site_settings messenger bot columns patch: %s", statements)


def ensure_expo_push_tokens_table() -> None:
    """Create expo_push_tokens table (native mobile push via Expo Push API)."""
    inspector = inspect(engine)
    if "expo_push_tokens" in inspector.get_table_names():
        return

    if engine.dialect.name == "postgresql":
        ddl = """
        CREATE TABLE expo_push_tokens (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id),
            token VARCHAR(255) NOT NULL,
            platform VARCHAR(16) NOT NULL DEFAULT 'ios',
            app_kind VARCHAR(32) NOT NULL DEFAULT 'autoservice',
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            last_used TIMESTAMPTZ
        )
        """
    else:
        ddl = """
        CREATE TABLE expo_push_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id),
            token VARCHAR(255) NOT NULL,
            platform VARCHAR(16) NOT NULL DEFAULT 'ios',
            app_kind VARCHAR(32) NOT NULL DEFAULT 'autoservice',
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_used DATETIME
        )
        """
    indexes = [
        "CREATE UNIQUE INDEX uq_expo_push_tokens_token ON expo_push_tokens (token)",
        "CREATE INDEX ix_expo_push_tokens_user ON expo_push_tokens (user_id)",
    ]

    with engine.begin() as conn:
        conn.execute(text(ddl))
        for stmt in indexes:
            conn.execute(text(stmt))
    logger.info("Applied expo_push_tokens table patch")


def ensure_mcp_task_tables() -> None:
    """Create MCP users, development tasks, attachments and upload session tables."""
    inspector = inspect(engine)
    existing = set(inspector.get_table_names())
    pg = engine.dialect.name == "postgresql"
    bool_default = "BOOLEAN NOT NULL DEFAULT TRUE" if pg else "BOOLEAN NOT NULL DEFAULT 1"
    ts_now = "TIMESTAMPTZ NOT NULL DEFAULT NOW()" if pg else "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"
    ts_type = "TIMESTAMPTZ" if pg else "DATETIME"
    serial = "SERIAL PRIMARY KEY" if pg else "INTEGER PRIMARY KEY AUTOINCREMENT"
    bigint = "BIGINT" if pg else "INTEGER"
    jsonb = "JSONB" if pg else "TEXT"
    empty_json = "'[]'::jsonb" if pg else "'[]'"

    ddls = []
    if "mcp_users" not in existing:
        ddls.append(f"""
        CREATE TABLE mcp_users (
            id {serial},
            name VARCHAR(200) NOT NULL UNIQUE,
            token_hash VARCHAR(64) NOT NULL UNIQUE,
            token_prefix VARCHAR(24) NOT NULL,
            is_active {bool_default},
            created_by_admin_id INTEGER REFERENCES users(id),
            last_used_at {ts_type},
            created_at {ts_now},
            updated_at {ts_now},
            revoked_at {ts_type}
        )
        """)
    if "dev_tasks" not in existing:
        ddls.append(f"""
        CREATE TABLE dev_tasks (
            id {serial},
            title VARCHAR(300) NOT NULL,
            goals TEXT NOT NULL,
            description TEXT NOT NULL,
            expected_result TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','done','cancelled')),
            created_by_type VARCHAR(10) NOT NULL,
            created_by_admin_id INTEGER REFERENCES users(id),
            created_by_mcp_user_id INTEGER REFERENCES mcp_users(id),
            created_by_label VARCHAR(255) NOT NULL,
            due_date DATE,
            priority VARCHAR(10) NOT NULL DEFAULT 'medium',
            tags {jsonb} NOT NULL DEFAULT {empty_json},
            assignee_label VARCHAR(255),
            assignee_mcp_user_id INTEGER REFERENCES mcp_users(id),
            created_at {ts_now},
            updated_at {ts_now},
            status_changed_at {ts_now}
        )
        """)
    if "dev_task_attachments" not in existing:
        ddls.append(f"""
        CREATE TABLE dev_task_attachments (
            id {serial},
            task_id INTEGER NOT NULL REFERENCES dev_tasks(id) ON DELETE CASCADE,
            original_filename VARCHAR(255) NOT NULL,
            stored_filename VARCHAR(128) NOT NULL,
            content_type VARCHAR(120) NOT NULL,
            size_bytes {bigint} NOT NULL,
            sha256 VARCHAR(64) NOT NULL,
            storage_path VARCHAR(512) NOT NULL,
            uploaded_by_type VARCHAR(10) NOT NULL,
            uploaded_by_admin_id INTEGER REFERENCES users(id),
            uploaded_by_mcp_user_id INTEGER REFERENCES mcp_users(id),
            uploaded_by_label VARCHAR(255) NOT NULL,
            created_at {ts_now}
        )
        """)
    if "mcp_agent_events" not in existing:
        ddls.append(f"""
        CREATE TABLE mcp_agent_events (
            id {serial},
            mcp_user_id INTEGER NOT NULL REFERENCES mcp_users(id),
            kind VARCHAR(40) NOT NULL,
            message TEXT NOT NULL,
            task_id INTEGER REFERENCES dev_tasks(id) ON DELETE SET NULL,
            payload TEXT,
            created_at {ts_now}
        )
        """)
    if "mcp_task_upload_sessions" not in existing:
        ddls.append(f"""
        CREATE TABLE mcp_task_upload_sessions (
            id VARCHAR(36) PRIMARY KEY,
            task_id INTEGER NOT NULL REFERENCES dev_tasks(id) ON DELETE CASCADE,
            mcp_user_id INTEGER NOT NULL REFERENCES mcp_users(id),
            filename VARCHAR(255) NOT NULL,
            content_type VARCHAR(120) NOT NULL,
            size_bytes {bigint} NOT NULL,
            chunk_size INTEGER NOT NULL,
            total_chunks INTEGER NOT NULL,
            received_chunks INTEGER NOT NULL DEFAULT 0,
            sha256 VARCHAR(64),
            status VARCHAR(20) NOT NULL DEFAULT 'active',
            temp_dir VARCHAR(512) NOT NULL,
            created_at {ts_now},
            expires_at {ts_type} NOT NULL,
            completed_at {ts_type}
        )
        """)
    if not ddls:
        return
    indexes = [
        "CREATE INDEX IF NOT EXISTS ix_dev_tasks_status ON dev_tasks (status)",
        "CREATE INDEX IF NOT EXISTS ix_dev_tasks_created ON dev_tasks (created_at)",
        "CREATE INDEX IF NOT EXISTS ix_dev_tasks_due_date ON dev_tasks (due_date)",
        "CREATE INDEX IF NOT EXISTS ix_dev_task_attachments_task ON dev_task_attachments (task_id)",
        "CREATE INDEX IF NOT EXISTS ix_mcp_upload_sessions_task ON mcp_task_upload_sessions (task_id)",
        "CREATE INDEX IF NOT EXISTS ix_mcp_upload_sessions_expires ON mcp_task_upload_sessions (expires_at)",
        "CREATE INDEX IF NOT EXISTS ix_mcp_agent_events_created ON mcp_agent_events (created_at)",
        "CREATE INDEX IF NOT EXISTS ix_mcp_agent_events_kind ON mcp_agent_events (kind)",
    ]
    with engine.begin() as conn:
        for ddl in ddls:
            conn.execute(text(ddl))
        for stmt in indexes:
            conn.execute(text(stmt))
    logger.info("Applied MCP dev task tables patch")


def ensure_dev_task_board_columns() -> None:
    """Add due_date/priority/tags/assignee columns to dev_tasks on existing installs."""
    inspector = inspect(engine)
    if "dev_tasks" not in inspector.get_table_names():
        return
    pg = engine.dialect.name == "postgresql"
    columns = {col["name"] for col in inspector.get_columns("dev_tasks")}
    patches: list[str] = []
    if "due_date" not in columns:
        patches.append("ALTER TABLE dev_tasks ADD COLUMN due_date DATE")
    if "priority" not in columns:
        patches.append("ALTER TABLE dev_tasks ADD COLUMN priority VARCHAR(10) NOT NULL DEFAULT 'medium'")
    if "tags" not in columns:
        json_type = "JSONB" if pg else "TEXT"
        default = "'[]'::jsonb" if pg else "'[]'"
        patches.append(f"ALTER TABLE dev_tasks ADD COLUMN tags {json_type} NOT NULL DEFAULT {default}")
    if "assignee_label" not in columns:
        patches.append("ALTER TABLE dev_tasks ADD COLUMN assignee_label VARCHAR(255)")
    if "assignee_mcp_user_id" not in columns:
        patches.append("ALTER TABLE dev_tasks ADD COLUMN assignee_mcp_user_id INTEGER REFERENCES mcp_users(id)")
    patches.append("CREATE INDEX IF NOT EXISTS ix_dev_tasks_due_date ON dev_tasks (due_date)")

    with engine.begin() as conn:
        for stmt in patches:
            conn.execute(text(stmt))
    logger.info("Applied dev_tasks board columns patch")


def ensure_repair_orders_review_status_cleared() -> None:
    """Перенести заказ-наряды со статусом review в pending — статус «На проверке» упразднён."""
    inspector = inspect(engine)
    if "repair_orders" not in inspector.get_table_names():
        return
    with engine.begin() as conn:
        result = conn.execute(
            text(
                """
                UPDATE repair_orders
                SET status = 'pending',
                    status_pending_at = COALESCE(status_pending_at, NOW())
                WHERE status = 'review'
                """
            )
        )
    if result.rowcount:
        logger.info("Migrated %s repair_orders from review to pending", result.rowcount)
