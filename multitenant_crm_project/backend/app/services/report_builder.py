import re
import time
from uuid import UUID
from sqlalchemy import text, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.crm_models import CustomFieldDefinition
from app.services.adaptive_storage import AdaptiveStorageEngine


class DynamicReportBuilder:
    """
    Dynamic Report Builder on Custom Tenant Fields.
    Supports both PostgreSQL and SQLite dialects.
    Automatically switches SQL expression between JSON and physical indexed column
    depending on storage_tier, and feeds real query latency + access telemetry
    back to AdaptiveStorageEngine.
    """

    @staticmethod
    def _validate_identifier(key: str) -> str:
        if not re.match(r"^[a-zA-Z0-9_]{1,64}$", key):
            raise ValueError(f"Unsafe field identifier rejected (SQLi protection): {key}")
        return key

    @staticmethod
    def _is_postgres(db: AsyncSession) -> bool:
        try:
            return db.get_bind().dialect.name == "postgresql"
        except Exception:
            return True

    @classmethod
    def _json_extract_expr(cls, is_pg: bool, field_key: str) -> str:
        if is_pg:
            return f"b.custom_attributes ->> '{field_key}'"
        return f"json_extract(b.custom_attributes, '$.{field_key}')"

    @classmethod
    def _cast_text(cls, is_pg: bool, expr: str) -> str:
        return f"{expr}::text" if is_pg else f"CAST({expr} AS TEXT)"

    @classmethod
    async def run_custom_field_report(
        cls,
        db: AsyncSession,
        tenant_id: UUID,
        group_by_field: str,
        filter_field: str | None = None,
        filter_value: str | None = None,
        sort_by: str = "total_revenue",
        sort_dir: str = "DESC",
        auto_promote: bool = True,
    ) -> dict:
        group_by_field = cls._validate_identifier(group_by_field)
        if sort_by not in ("total_revenue", "booking_count", "dimension"):
            sort_by = "total_revenue"
        sort_dir = "ASC" if sort_dir.upper() == "ASC" else "DESC"

        is_pg = cls._is_postgres(db)

        stmt = select(CustomFieldDefinition).where(CustomFieldDefinition.tenant_id == tenant_id)
        fields = {f.field_key: f for f in (await db.execute(stmt)).scalars().all()}

        group_def = fields.get(group_by_field)
        if group_def and group_def.storage_tier == "INDEXED_COLUMN" and group_def.physical_column_name:
            dim_expr = f"b.{group_def.physical_column_name}"
            dim_source = f"INDEXED_COLUMN ({group_def.physical_column_name})"
        else:
            dim_expr = cls._json_extract_expr(is_pg, group_by_field)
            dim_source = "JSON (custom_attributes)"

        where_clauses = ["b.tenant_id = :tenant_id", "b.status IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED')"]
        params = {"tenant_id": str(tenant_id)}

        filter_def = None
        if filter_field and filter_value is not None:
            filter_field = cls._validate_identifier(filter_field)
            filter_def = fields.get(filter_field)
            if filter_def and filter_def.storage_tier == "INDEXED_COLUMN" and filter_def.physical_column_name:
                f_expr = cls._cast_text(is_pg, f"b.{filter_def.physical_column_name}")
            else:
                f_expr = cls._json_extract_expr(is_pg, filter_field)
            where_clauses.append(f"{f_expr} = :filter_val")
            params["filter_val"] = str(filter_value)

        dim_text = cls._cast_text(is_pg, dim_expr)
        if is_pg:
            rev_expr = "COALESCE(SUM(b.total_price), 0)::numeric(12,2)"
            avg_expr = "COALESCE(AVG(b.total_price), 0)::numeric(10,2)"
        else:
            rev_expr = "ROUND(COALESCE(SUM(b.total_price), 0), 2)"
            avg_expr = "ROUND(COALESCE(AVG(b.total_price), 0), 2)"

        sql = text(f"""
            SELECT
                COALESCE({dim_text}, 'Не вказано') AS dimension,
                COUNT(b.id) AS booking_count,
                {rev_expr} AS total_revenue,
                {avg_expr} AS avg_ticket
            FROM bookings b
            WHERE {' AND '.join(where_clauses)}
            GROUP BY dimension
            ORDER BY {sort_by} {sort_dir}
            LIMIT 100
        """)

        t0 = time.perf_counter()
        result = await db.execute(sql, params)
        rows = [
            {
                "dimension": r.dimension,
                "booking_count": int(r.booking_count),
                "total_revenue": float(r.total_revenue),
                "avg_ticket": float(r.avg_ticket),
            }
            for r in result.fetchall()
        ]
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 3)

        telemetry = {}
        if group_def:
            telemetry["group_by"] = await AdaptiveStorageEngine.record_field_access(
                db, tenant_id, group_by_field, "GROUP", elapsed_ms, auto_promote=auto_promote
            )
        if filter_def:
            telemetry["filter"] = await AdaptiveStorageEngine.record_field_access(
                db, tenant_id, filter_field, "FILTER", elapsed_ms, auto_promote=auto_promote
            )

        return {
            "tenant_id": str(tenant_id),
            "group_by_field": group_by_field,
            "storage_engine_used": dim_source,
            "dialect": "postgresql" if is_pg else "sqlite",
            "execution_time_ms": elapsed_ms,
            "rows": rows,
            "adaptive_telemetry": telemetry,
        }