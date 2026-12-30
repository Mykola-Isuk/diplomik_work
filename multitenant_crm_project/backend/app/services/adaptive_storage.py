import asyncio
import re
import time
import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID
from sqlalchemy import text, select, func
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.crm_models import CustomFieldDefinition, FieldUsageMetric, SchemaMigrationLog, Tenant
from app.core.config import settings
from app.db.session import engine, AsyncSessionLocal

logger = logging.getLogger("adaptive_storage")

PG_TYPE_MAP = {
    "STRING": "VARCHAR(255)",
    "NUMBER": "NUMERIC(14, 4)",
    "BOOLEAN": "BOOLEAN",
    "DATE": "TIMESTAMPTZ",
    "ENUM": "VARCHAR(100)",
}

PG_CAST_MAP = {
    "STRING": "TEXT",
    "NUMBER": "NUMERIC(14, 4)",
    "BOOLEAN": "BOOLEAN",
    "DATE": "TIMESTAMPTZ",
    "ENUM": "TEXT",
}

# Єдиний канонічний ключ для JSON-рівня зберігання (узгоджено з ENUM у моделі)
JSON_TIER = "JSON"


class AdaptiveStorageEngine:
    """
    Zero-Downtime Adaptive Attribute Storage Engine:
    - Відстежує телеметрію (filter, sort, group-by) на кастомних полях тенантів.
    - Автоматично переносить HOT-поля (total_reads_24h >= threshold) з JSONB у фізичну
      індексовану колонку PostgreSQL (batched backfill + CONCURRENTLY індекс).
    - Автоматично повертає (охолоджує) COLD-поля назад у JSONB зі збереженням типів.
    """

    @staticmethod
    def build_physical_column_name(tenant_id: UUID, field_key: str) -> str:
        safe_tenant = str(tenant_id).replace("-", "")[:8]
        safe_key = re.sub(r"[^a-z0-9_]", "_", field_key.lower())[:32]
        return f"cf_{safe_tenant}_{safe_key}"

    @staticmethod
    def _is_postgres(db: AsyncSession) -> bool:
        bind = db.get_bind()
        return bind is not None and bind.dialect.name == "postgresql"

    @staticmethod
    async def _execute_autocommit_ddl(sql_str: str) -> None:
        """Виконує DDL поза транзакцією (необхідно для CREATE/DROP INDEX CONCURRENTLY у PG)."""
        async with engine.connect() as conn:
            conn = await conn.execution_options(isolation_level="AUTOCOMMIT")
            await conn.execute(text(sql_str))

    @classmethod
    async def _promote_in_background(cls, field_definition_id: UUID) -> None:
        """Запускає міграцію в окремій сесії, щоб не блокувати основний HTTP-запит."""
        async with AsyncSessionLocal() as bg_db:
            await cls.promote_field_to_column(bg_db, field_definition_id)

    @classmethod
    async def record_field_access(
        cls,
        db: AsyncSession,
        tenant_id: UUID,
        field_key: str,
        access_type: str,
        query_ms: float,
        auto_promote: bool = True,
        run_in_background: bool = True,
    ) -> dict:
        stmt = select(CustomFieldDefinition).where(
            CustomFieldDefinition.tenant_id == tenant_id,
            CustomFieldDefinition.field_key == field_key,
        )
        field_def = (await db.execute(stmt)).scalar_one_or_none()
        if not field_def:
            return {"status": "ignored", "reason": "field_not_found"}

        m_stmt = select(FieldUsageMetric).where(
            FieldUsageMetric.field_definition_id == field_def.id
        )
        if cls._is_postgres(db):
            m_stmt = m_stmt.with_for_update()
        metric = (await db.execute(m_stmt)).scalar_one_or_none()

        if not metric:
            metric = FieldUsageMetric(
                field_definition_id=field_def.id,
                tenant_id=tenant_id,
                filter_count_24h=0,
                sort_count_24h=0,
                group_count_24h=0,
                total_reads_24h=0,
                avg_query_ms=query_ms,
            )
            db.add(metric)
            await db.flush()

        if access_type == "FILTER":
            metric.filter_count_24h += 1
        elif access_type == "SORT":
            metric.sort_count_24h += 1
        elif access_type == "GROUP":
            metric.group_count_24h += 1

        prev_total = metric.total_reads_24h
        metric.total_reads_24h += 1
        metric.avg_query_ms = round(
            ((float(metric.avg_query_ms) * prev_total) + query_ms) / metric.total_reads_24h, 2
        )
        metric.last_accessed_at = datetime.now(timezone.utc)
        await db.commit()

        promoted = False
        migration_scheduled = False
        if (
            auto_promote
            and field_def.storage_tier in (JSON_TIER, "JSONB")
            and metric.total_reads_24h >= settings.HOT_FIELD_READ_THRESHOLD
            and cls._is_postgres(db)
        ):
            if run_in_background:
                asyncio.create_task(cls._promote_in_background(field_def.id))
                migration_scheduled = True
            else:
                mig_res = await cls.promote_field_to_column(db, field_def.id)
                promoted = mig_res.get("migrated", False)

        return {
            "field_key": field_key,
            "storage_tier": field_def.storage_tier,
            "total_reads_24h": metric.total_reads_24h,
            "avg_query_ms": float(metric.avg_query_ms),
            "promoted": promoted,
            "migration_scheduled": migration_scheduled,
        }

    @classmethod
    async def promote_field_to_column(cls, db: AsyncSession, field_definition_id: UUID) -> dict:
        if not cls._is_postgres(db):
            return {"migrated": False, "reason": "Adaptive column promotion requires PostgreSQL"}

        t0 = time.perf_counter()
        res = await db.execute(
            select(CustomFieldDefinition).where(CustomFieldDefinition.id == field_definition_id)
        )
        field_def = res.scalar_one_or_none()
        # Підтримуємо і "JSON", і старе "JSONB", щоб не зламати існуючі записи
        if not field_def or field_def.storage_tier not in (JSON_TIER, "JSONB"):
            return {"migrated": False, "reason": "Not eligible or already migrated"}

        tenant = (
            await db.execute(select(Tenant).where(Tenant.id == field_def.tenant_id))
        ).scalar_one()
        count_stmt = select(func.count(CustomFieldDefinition.id)).where(
            CustomFieldDefinition.tenant_id == field_def.tenant_id,
            CustomFieldDefinition.storage_tier == "INDEXED_COLUMN",
        )
        active_cols = (await db.execute(count_stmt)).scalar() or 0
        if active_cols >= tenant.max_physical_columns:
            return {
                "migrated": False,
                "reason": f"Tenant physical column quota ({tenant.max_physical_columns}) reached",
            }

        metric = (
            await db.execute(
                select(FieldUsageMetric).where(FieldUsageMetric.field_definition_id == field_def.id)
            )
        ).scalar_one_or_none()
        before_ms = float(metric.avg_query_ms) if metric else 0.0

        col_name = cls.build_physical_column_name(field_def.tenant_id, field_def.field_key)
        pg_type = PG_TYPE_MAP.get(field_def.data_type, "VARCHAR(255)")
        pg_cast = PG_CAST_MAP.get(field_def.data_type, "TEXT")

        field_def.storage_tier = "MIGRATING_TO_COL"
        field_def.physical_column_name = col_name
        await db.commit()

        try:
            await db.execute(text(f"ALTER TABLE bookings ADD COLUMN IF NOT EXISTS {col_name} {pg_type};"))
            await db.commit()

            total_backfilled = 0
            while True:
                # NULLIF(..., '') IS NOT NULL захищає від нескінченного циклу на порожніх рядках
                backfill_sql = text(f"""
                    WITH batch AS (
                        SELECT id FROM bookings
                        WHERE tenant_id = :tid
                          AND {col_name} IS NULL
                          AND custom_attributes ? :fkey
                          AND NULLIF(custom_attributes ->> :fkey, '') IS NOT NULL
                        LIMIT 1000
                        FOR UPDATE SKIP LOCKED
                    )
                    UPDATE bookings b
                    SET {col_name} = NULLIF(b.custom_attributes ->> :fkey, '')::{pg_cast}
                    FROM batch
                    WHERE b.id = batch.id;
                """)
                upd_res = await db.execute(
                    backfill_sql, {"tid": str(field_def.tenant_id), "fkey": field_def.field_key}
                )
                await db.commit()
                if not upd_res.rowcount:
                    break
                total_backfilled += upd_res.rowcount

            # Zero-downtime побудова B-tree індексу поза транзакцією
            idx_name = f"idx_{col_name}"
            await cls._execute_autocommit_ddl(
                f"CREATE INDEX CONCURRENTLY IF NOT EXISTS {idx_name} ON bookings (tenant_id, {col_name});"
            )

            field_def.storage_tier = "INDEXED_COLUMN"
            field_def.updated_at = datetime.now(timezone.utc)
            if metric:
                metric.last_migrated_at = datetime.now(timezone.utc)

            duration_ms = round((time.perf_counter() - t0) * 1000, 2)
            db.add(
                SchemaMigrationLog(
                    tenant_id=field_def.tenant_id,
                    field_definition_id=field_def.id,
                    direction="PROMOTE_TO_COLUMN",
                    physical_column_name=col_name,
                    rows_backfilled=total_backfilled,
                    duration_ms=duration_ms,
                    before_avg_query_ms=before_ms,
                )
            )
            await db.commit()

            logger.info(
                f"Promoted field '{field_def.field_key}' -> '{col_name}' "
                f"({total_backfilled} rows in {duration_ms} ms)"
            )
            return {
                "migrated": True,
                "direction": "PROMOTE_TO_COLUMN",
                "field_key": field_def.field_key,
                "physical_column_name": col_name,
                "rows_backfilled": total_backfilled,
                "duration_ms": duration_ms,
            }
        except Exception as exc:
            await db.rollback()
            field_def.storage_tier = JSON_TIER
            field_def.physical_column_name = None
            await db.commit()
            logger.exception(f"Failed to promote field '{field_def.field_key}': {exc}")
            return {"migrated": False, "reason": str(exc)}

    @classmethod
    async def demote_cold_field_to_jsonb(cls, db: AsyncSession, field_definition_id: UUID) -> dict:
        if not cls._is_postgres(db):
            return {"migrated": False, "reason": "Adaptive column demotion requires PostgreSQL"}

        t0 = time.perf_counter()
        res = await db.execute(
            select(CustomFieldDefinition).where(CustomFieldDefinition.id == field_definition_id)
        )
        field_def = res.scalar_one_or_none()
        if not field_def or field_def.storage_tier != "INDEXED_COLUMN" or not field_def.physical_column_name:
            return {"migrated": False, "reason": "Field is not in INDEXED_COLUMN tier"}

        col_name = field_def.physical_column_name
        field_def.storage_tier = "COOLING_TO_JSON"
        await db.commit()

        try:
            sync_sql = text(f"""
                UPDATE bookings
                SET custom_attributes = jsonb_set(
                    custom_attributes,
                    ARRAY[:fkey],
                    to_jsonb({col_name}),
                    true
                )
                WHERE tenant_id = :tid AND {col_name} IS NOT NULL;
            """)
            sync_res = await db.execute(
                sync_sql, {"tid": str(field_def.tenant_id), "fkey": field_def.field_key}
            )
            await db.commit()

            idx_name = f"idx_{col_name}"
            await cls._execute_autocommit_ddl(f"DROP INDEX CONCURRENTLY IF EXISTS {idx_name};")
            await db.execute(text(f"ALTER TABLE bookings DROP COLUMN IF EXISTS {col_name};"))

            field_def.storage_tier = JSON_TIER
            field_def.physical_column_name = None
            field_def.updated_at = datetime.now(timezone.utc)

            duration_ms = round((time.perf_counter() - t0) * 1000, 2)
            db.add(
                SchemaMigrationLog(
                    tenant_id=field_def.tenant_id,
                    field_definition_id=field_def.id,
                    direction="DEMOTE_TO_JSON",
                    physical_column_name=col_name,
                    rows_backfilled=sync_res.rowcount,
                    duration_ms=duration_ms,
                )
            )
            await db.commit()
            return {
                "migrated": True,
                "direction": "DEMOTE_TO_JSON",
                "field_key": field_def.field_key,
                "dropped_column": col_name,
                "duration_ms": duration_ms,
            }
        except Exception as exc:
            await db.rollback()
            field_def.storage_tier = "INDEXED_COLUMN"
            await db.commit()
            logger.exception(f"Failed to demote field '{field_def.field_key}': {exc}")
            return {"migrated": False, "reason": str(exc)}

    @classmethod
    async def run_background_cooling_cycle(cls, db: AsyncSession) -> list[dict]:
        if not cls._is_postgres(db):
            return []

        cutoff = datetime.now(timezone.utc) - timedelta(days=settings.COLD_FIELD_DAYS_THRESHOLD)
        stmt = (
            select(CustomFieldDefinition)
            .join(FieldUsageMetric, FieldUsageMetric.field_definition_id == CustomFieldDefinition.id)
            .where(
                CustomFieldDefinition.storage_tier == "INDEXED_COLUMN",
                FieldUsageMetric.last_accessed_at < cutoff,
            )
        )
        cold_fields = (await db.execute(stmt)).scalars().all()
        results = []
        for f in cold_fields:
            results.append(await cls.demote_cold_field_to_jsonb(db, f.id))
        return results