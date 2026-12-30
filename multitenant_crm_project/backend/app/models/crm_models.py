import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column, String, Integer, Numeric, Boolean, DateTime, ForeignKey, Text, JSON,
    Enum as SAEnum,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID, JSONB as PG_JSONB
from sqlalchemy.orm import relationship
from app.db.session import Base


def utc_now():
    return datetime.now(timezone.utc)


# Кросплатформні типи: нативнi UUID/JSONB у PostgreSQL, String/JSON у SQLite
ID_TYPE = PG_UUID(as_uuid=True).with_variant(String(36), "sqlite")
JSON_TYPE = PG_JSONB().with_variant(JSON(), "sqlite")


class Tenant(Base):
    __tablename__ = "tenants"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    slug = Column(String(100), unique=True, nullable=False)
    name = Column(String(255), nullable=False)
    business_type = Column(String(100), nullable=False)
    max_physical_columns = Column(Integer, nullable=False, default=15)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    users = relationship("User", back_populates="tenant")
    services = relationship("Service", back_populates="tenant")
    custom_fields = relationship("CustomFieldDefinition", back_populates="tenant")


class User(Base):
    __tablename__ = "users"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=True)
    role = Column(
        SAEnum("CLIENT", "STAFF", "TENANT_OWNER", "PLATFORM_ADMIN", name="user_role", create_type=False),
        nullable=False,
    )
    full_name = Column(String(255), nullable=False)
    email = Column(String(255), nullable=False)
    phone = Column(String(50))
    password_hash = Column(String(255), nullable=False)
    no_show_count = Column(Integer, nullable=False, default=0)
    total_visits = Column(Integer, nullable=False, default=0)
    specialization = Column(String(255))
    is_available = Column(Boolean, nullable=False, default=True)
    work_start_hour = Column(Integer, default=9)
    work_end_hour = Column(Integer, default=18)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    tenant = relationship("Tenant", back_populates="users")

    @property
    def no_show_rate(self) -> float:
        if self.total_visits == 0:
            return 0.08
        return round(self.no_show_count / self.total_visits, 4)


class Service(Base):
    __tablename__ = "services"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    description = Column(Text)
    duration_minutes = Column(Integer, nullable=False)
    base_price = Column(Numeric(10, 2), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    tenant = relationship("Tenant", back_populates="services")


class CustomFieldDefinition(Base):
    __tablename__ = "custom_field_definitions"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    field_key = Column(String(64), nullable=False)
    label = Column(String(255), nullable=False)
    data_type = Column(
        SAEnum("STRING", "NUMBER", "BOOLEAN", "DATE", "ENUM", name="field_data_type", create_type=False),
        nullable=False,
        default="STRING",
    )
    is_required = Column(Boolean, nullable=False, default=False)
    validation_regex = Column(String(255))
    enum_options = Column(JSON_TYPE)
    storage_tier = Column(
        SAEnum(
            "JSONB", "MIGRATING_TO_COL", "INDEXED_COLUMN", "COOLING_TO_JSONB",
            name="storage_tier", create_type=False,
        ),
        nullable=False,
        default="JSONB",
    )
    physical_column_name = Column(String(100))
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now)

    tenant = relationship("Tenant", back_populates="custom_fields")
    metrics = relationship("FieldUsageMetric", back_populates="field_definition", uselist=False)


class FieldUsageMetric(Base):
    __tablename__ = "field_usage_metrics"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    field_definition_id = Column(
        ID_TYPE,
        ForeignKey("custom_field_definitions.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    filter_count_24h = Column(Integer, nullable=False, default=0)
    sort_count_24h = Column(Integer, nullable=False, default=0)
    group_count_24h = Column(Integer, nullable=False, default=0)
    total_reads_24h = Column(Integer, nullable=False, default=0)
    avg_query_ms = Column(Numeric(8, 2), nullable=False, default=0.0)
    last_accessed_at = Column(DateTime(timezone=True), default=utc_now)
    last_migrated_at = Column(DateTime(timezone=True))

    field_definition = relationship("CustomFieldDefinition", back_populates="metrics")


class Booking(Base):
    __tablename__ = "bookings"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    client_id = Column(ID_TYPE, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    staff_id = Column(ID_TYPE, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    service_id = Column(ID_TYPE, ForeignKey("services.id", ondelete="RESTRICT"), nullable=False)
    start_time = Column(DateTime(timezone=True), nullable=False)
    end_time = Column(DateTime(timezone=True), nullable=False)
    status = Column(
        SAEnum(
            "PENDING_PAYMENT", "PENDING", "CONFIRMED", "IN_PROGRESS",
            "COMPLETED", "CANCELLED", "NO_SHOW", "RESCHEDULING",
            name="booking_status", create_type=False,
        ),
        nullable=False,
        default="PENDING_PAYMENT",
    )
    total_price = Column(Numeric(10, 2), nullable=False)
    deposit_amount = Column(Numeric(10, 2), nullable=False, default=0.00)
    custom_attributes = Column(JSON_TYPE, nullable=False, default=dict)
    notes = Column(Text)
    expires_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now)


class Payment(Base):
    __tablename__ = "payments"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    booking_id = Column(
        ID_TYPE,
        ForeignKey("bookings.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    provider = Column(
        SAEnum("LIQPAY", "WAYFORPAY", "STRIPE", name="payment_provider", create_type=False),
        nullable=False,
        default="LIQPAY",
    )
    external_transaction_id = Column(String(255))
    amount = Column(Numeric(10, 2), nullable=False)
    currency = Column(String(10), nullable=False, default="UAH")
    status = Column(
        SAEnum("CREATED", "PAID", "FAILED", "REFUNDED", name="payment_status", create_type=False),
        nullable=False,
        default="CREATED",
    )
    checkout_url = Column(Text)
    paid_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), default=utc_now)


class SchemaMigrationLog(Base):
    __tablename__ = "schema_migration_logs"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False)
    field_definition_id = Column(
        ID_TYPE,
        ForeignKey("custom_field_definitions.id", ondelete="CASCADE"),
        nullable=False,
    )
    direction = Column(String(30), nullable=False)
    physical_column_name = Column(String(100), nullable=False)
    rows_backfilled = Column(Integer, nullable=False, default=0)
    duration_ms = Column(Numeric(10, 2), nullable=False)
    before_avg_query_ms = Column(Numeric(8, 2))
    after_avg_query_ms = Column(Numeric(8, 2))
    created_at = Column(DateTime(timezone=True), default=utc_now)


# --- Нові таблиці для заміни localStorage ---

class StaffMember(Base):
    __tablename__ = "staff_members"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    full_name = Column(String(200), nullable=False)
    role_type = Column(String(32), nullable=False, default="MASTER")  # MASTER | TENANT_ADMIN
    specialty = Column(String(200), nullable=True)
    email = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class TenantSubscription(Base):
    __tablename__ = "tenant_subscriptions"

    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True)
    plan = Column(String(32), nullable=False, default="PRO")  # STARTER | PRO | ENTERPRISE
    status = Column(String(32), nullable=False, default="ACTIVE")  # ACTIVE | EXPIRED
    price = Column(Numeric(10, 2), nullable=False, default=1990.00)
    paid_until = Column(DateTime(timezone=True), nullable=False, default=utc_now)


class AccountModeration(Base):
    __tablename__ = "account_moderation"

    entity_key = Column(String(128), primary_key=True)  # 'tenant_<id>' | 'acc_<id>'
    is_blocked = Column(Boolean, nullable=False, default=False)
    is_deleted = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now)


class PrivacyAuditLog(Base):
    __tablename__ = "privacy_audit_logs"

    id = Column(ID_TYPE, primary_key=True, default=uuid.uuid4)
    tenant_id = Column(ID_TYPE, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    viewer_name = Column(String(200), nullable=False)
    reason = Column(String(500), nullable=False)
    owner_granted = Column(Boolean, nullable=False, default=False)
    admin_approvals_count = Column(Integer, nullable=False, default=0)
    viewed_at = Column(DateTime(timezone=True), default=utc_now)