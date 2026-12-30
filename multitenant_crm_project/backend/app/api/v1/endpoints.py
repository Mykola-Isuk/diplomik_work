import hmac
import hashlib
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy import String, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.ml.revenue_forecaster import HybridRevenueForecaster, SyntheticCRMDataGenerator
from app.models.crm_models import (
    AccountModeration,
    Booking,
    CustomFieldDefinition,
    FieldUsageMetric,
    PrivacyAuditLog,
    SchemaMigrationLog,
    Service,
    StaffMember,
    Tenant,
    TenantSubscription,
    User,
)
from app.services.adaptive_storage import AdaptiveStorageEngine
from app.services.booking_payment_service import BookingDispatchService, PaymentGatewayService
from app.services.report_builder import DynamicReportBuilder

router = APIRouter()

JWT_SECRET = os.getenv("JWT_SECRET", "change-me-in-production-secret-key")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 12
WEBHOOK_SECRET = os.getenv("WEBHOOK_SECRET", "change-me-webhook-secret")
DEBUG = os.getenv("DEBUG", "false").lower() == "true"

bearer_scheme = HTTPBearer(auto_error=False)

TENANT_META = {
    "automaster": {
        "city": "Київ",
        "address": "вул. Велика Кільцева, 4Б",
        "rating": 4.9,
        "reviews_count": 148,
        "description": "Повний спектр діагностики, ремонту ходової та планового ТО.",
    },
    "blade-fade": {
        "city": "Львів",
        "address": "просп. Свободи, 22",
        "rating": 4.8,
        "reviews_count": 96,
        "description": "Чоловічі стрижки, оформлення бороди та королівське гоління.",
    },
}


class CustomFieldCreate(BaseModel):
    field_key: str
    label: str
    data_type: str = "STRING"
    is_required: bool = False
    enum_options: list[str] | None = None


class BookingCreateRequest(BaseModel):
    client_id: str
    service_id: str
    staff_id: str | None = None
    start_time: datetime
    custom_attributes: dict = {}
    payment_provider: str = "LIQPAY"


class ReportRequest(BaseModel):
    group_by_field: str
    filter_field: str | None = None
    filter_value: str | None = None
    sort_by: str = "total_revenue"
    sort_dir: str = "DESC"
    auto_promote: bool = True


class ForecastRequest(BaseModel):
    days_history: int = 180
    forecast_horizon: int = 14
    expected_no_show_rate: float = 0.09
    avg_ticket: float = 850.0


class LoginRequest(BaseModel):
    email: str
    password: str


class StaffCreateRequest(BaseModel):
    full_name: str
    role_type: str = "MASTER"
    specialty: str | None = None
    email: str | None = None


class SubscriptionUpdateRequest(BaseModel):
    plan: str = "PRO"
    status: str = "ACTIVE"
    price: float = 1990.0
    days: int = 30


class PrivacyAuditRequest(BaseModel):
    owner_granted: bool = False
    admin_approvals_count: int = 0
    reason: str | None = None


def _create_jwt(payload: dict) -> str:
    data = payload.copy()
    data["exp"] = datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRE_HOURS)
    return jwt.encode(data, JWT_SECRET, algorithm=JWT_ALGORITHM)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Потрібна авторизація (Bearer token)")
    try:
        return jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Термін дії токена минув")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Недійсний токен")


def _assert_tenant_access(user: dict, tenant_id: str):
    if user.get("role") == "PLATFORM_ADMIN":
        return
    if user.get("role") == "CLIENT":
        return
    if user.get("tenant_id") and str(user["tenant_id"]) != str(tenant_id):
        raise HTTPException(status_code=403, detail="Немає доступу до цього бізнесу")


def _match_id(col, val):
    s = str(val)
    if isinstance(col.type, String):
        return col.in_([s, s.replace("-", "")])
    try:
        return col == uuid.UUID(s)
    except Exception:
        return col == s


def _coerce_fk(col, val):
    if val is None:
        return None
    s = str(val)
    if isinstance(col.type, String):
        return s
    try:
        return uuid.UUID(s)
    except Exception:
        return s


def _serialize_tenant(t: Tenant) -> dict:
    meta = TENANT_META.get(
        t.slug,
        {
            "city": "Харків",
            "address": "вул. Сумська, 45",
            "rating": 4.7,
            "reviews_count": 64,
            "description": "Сервісний центр та попередній онлайн-запис клієнтів.",
        },
    )
    return {
        "id": str(t.id),
        "name": t.name,
        "slug": t.slug,
        "business_type": t.business_type,
        "timezone": getattr(t, "timezone", "Europe/Kyiv"),
        "city": meta["city"],
        "address": meta["address"],
        "rating": meta["rating"],
        "reviews_count": meta["reviews_count"],
        "description": meta["description"],
    }


def _serialize_user(u: User) -> dict:
    """Ніколи не повертаємо password_hash у відповідях API."""
    return {
        "id": str(u.id),
        "tenant_id": str(u.tenant_id) if u.tenant_id else None,
        "role": u.role,
        "full_name": u.full_name,
        "email": u.email,
        "phone": u.phone,
        "no_show_count": u.no_show_count,
        "total_visits": u.total_visits,
        "no_show_rate": u.no_show_rate,
        "specialization": u.specialization,
        "is_available": u.is_available,
        "work_start_hour": u.work_start_hour,
        "work_end_hour": u.work_end_hour,
    }


def _serialize_service(s: Service) -> dict:
    return {
        "id": str(s.id),
        "tenant_id": str(s.tenant_id),
        "name": s.name,
        "description": s.description,
        "duration_minutes": s.duration_minutes,
        "base_price": float(s.base_price),
        "is_active": s.is_active,
    }


def _serialize_booking(b: Booking) -> dict:
    return {
        "id": str(b.id),
        "tenant_id": str(b.tenant_id),
        "client_id": str(b.client_id),
        "staff_id": str(b.staff_id) if b.staff_id else None,
        "service_id": str(b.service_id),
        "start_time": b.start_time.isoformat() if b.start_time else None,
        "end_time": b.end_time.isoformat() if b.end_time else None,
        "status": b.status,
        "total_price": float(b.total_price),
        "deposit_amount": float(getattr(b, "deposit_amount", 0.0) or 0.0),
        "custom_attributes": b.custom_attributes or {},
        "notes": b.notes,
        "expires_at": b.expires_at.isoformat() if b.expires_at else None,
    }


@router.get("/tenants")
async def list_tenants(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Tenant))
    return [_serialize_tenant(t) for t in res.scalars().all()]


@router.get("/tenants/{tenant_id}/overview")
async def get_tenant_overview(
    tenant_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)

    tenant = (await db.execute(select(Tenant).where(_match_id(Tenant.id, tenant_id)))).scalar_one_or_none()
    if not tenant:
        raise HTTPException(404, "Tenant not found")

    services = (await db.execute(select(Service).where(_match_id(Service.tenant_id, tenant_id)))).scalars().all()
    users = (await db.execute(select(User).where(_match_id(User.tenant_id, tenant_id)))).scalars().all()
    fields = (await db.execute(select(CustomFieldDefinition).where(_match_id(CustomFieldDefinition.tenant_id, tenant_id)))).scalars().all()
    metrics = (await db.execute(select(FieldUsageMetric).where(_match_id(FieldUsageMetric.tenant_id, tenant_id)))).scalars().all()
    bookings = (
        await db.execute(
            select(Booking)
            .where(_match_id(Booking.tenant_id, tenant_id))
            .order_by(Booking.start_time.desc())
            .limit(50)
        )
    ).scalars().all()
    mig_logs = (
        await db.execute(
            select(SchemaMigrationLog)
            .where(_match_id(SchemaMigrationLog.tenant_id, tenant_id))
            .order_by(SchemaMigrationLog.created_at.desc())
        )
    ).scalars().all()

    metrics_map = {str(m.field_definition_id): m for m in metrics}
    enriched_fields = []
    for f in fields:
        f_key = "car_model" if f.field_key == "vin_code" else f.field_key
        f_label = "Модель автомобіля" if f.field_key == "vin_code" else f.label
        m = metrics_map.get(str(f.id))
        enriched_fields.append({
            "id": str(f.id),
            "field_key": f_key,
            "label": f_label,
            "data_type": f.data_type,
            "is_required": f.is_required,
            "enum_options": f.enum_options,
            "storage_tier": f.storage_tier,
            "physical_column_name": f.physical_column_name,
            "total_reads_24h": m.total_reads_24h if m else 0,
            "filter_count_24h": m.filter_count_24h if m else 0,
            "group_count_24h": m.group_count_24h if m else 0,
            "avg_query_ms": float(m.avg_query_ms) if m else 0.0,
        })

    return {
        "tenant": _serialize_tenant(tenant),
        "services": [_serialize_service(s) for s in services],
        "staff": [_serialize_user(u) for u in users if u.role == "STAFF"],
        "clients": [_serialize_user(u) for u in users if u.role == "CLIENT"],
        "custom_fields": enriched_fields,
        "recent_bookings": [_serialize_booking(b) for b in bookings],
        "migration_logs": [
            {
                "id": str(ml.id),
                "direction": ml.direction,
                "physical_column_name": ml.physical_column_name,
                "rows_backfilled": ml.rows_backfilled,
                "duration_ms": float(ml.duration_ms),
                "before_avg_query_ms": float(ml.before_avg_query_ms) if ml.before_avg_query_ms is not None else None,
                "after_avg_query_ms": float(ml.after_avg_query_ms) if ml.after_avg_query_ms is not None else None,
                "created_at": ml.created_at.isoformat() if ml.created_at else None,
            }
            for ml in mig_logs
        ],
    }


@router.post("/tenants/{tenant_id}/custom-fields")
async def create_custom_field(
    tenant_id: str,
    payload: CustomFieldCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    if current_user.get("role") not in ("PLATFORM_ADMIN", "TENANT_OWNER"):
        raise HTTPException(403, "Тільки власник бізнесу або адміністратор може змінювати схему")

    cf = CustomFieldDefinition(
        tenant_id=_coerce_fk(CustomFieldDefinition.tenant_id, tenant_id),
        field_key=payload.field_key,
        label=payload.label,
        data_type=payload.data_type,
        is_required=payload.is_required,
        enum_options=payload.enum_options,
        storage_tier="JSONB",
    )
    db.add(cf)
    await db.flush()
    db.add(
        FieldUsageMetric(
            field_definition_id=cf.id,
            tenant_id=_coerce_fk(FieldUsageMetric.tenant_id, tenant_id),
        )
    )
    await db.commit()
    await db.refresh(cf)
    return {
        "id": str(cf.id),
        "field_key": cf.field_key,
        "label": cf.label,
        "data_type": cf.data_type,
        "storage_tier": cf.storage_tier,
    }


@router.post("/tenants/{tenant_id}/bookings")
async def create_booking(
    tenant_id: str,
    payload: BookingCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    try:
        booking, payment = await BookingDispatchService.create_booking(
            db=db,
            tenant_id=tenant_id,
            client_id=payload.client_id,
            service_id=payload.service_id,
            staff_id=payload.staff_id,
            start_time=payload.start_time,
            custom_attributes=payload.custom_attributes,
            provider=payload.payment_provider,
        )
        return {"booking": _serialize_booking(booking), "payment": payment}
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/bookings/{booking_id}/pay-webhook")
async def payment_webhook(
    booking_id: str,
    request: Request,
    success: bool = True,
    x_webhook_signature: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    body = await request.body()
    expected_sig = hmac.new(WEBHOOK_SECRET.encode(), body, hashlib.sha256).hexdigest()

    if not DEBUG and (not x_webhook_signature or not hmac.compare_digest(x_webhook_signature, expected_sig)):
        raise HTTPException(status_code=403, detail="Недійсний HMAC-підпис вебхука")

    try:
        return await PaymentGatewayService.process_webhook(db, booking_id, success=success)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/tenants/{tenant_id}/bookings/{booking_id}/confirm-payment")
async def confirm_demo_payment(
    tenant_id: str,
    booking_id: str,
    success: bool = True,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Оплата з інтерфейсу: захищена JWT та tenant-ізоляцією замість вимкнення HMAC."""
    _assert_tenant_access(current_user, tenant_id)
    try:
        return await PaymentGatewayService.process_webhook(db, booking_id, success=success)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/tenants/{tenant_id}/bookings/{booking_id}/status/{target_status}")
async def change_booking_status(
    tenant_id: str,
    booking_id: str,
    target_status: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    try:
        return await BookingDispatchService.transition_booking(db, tenant_id, booking_id, target_status)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/tenants/{tenant_id}/reports/dynamic")
async def build_dynamic_report(
    tenant_id: str,
    payload: ReportRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    try:
        return await DynamicReportBuilder.run_custom_field_report(
            db=db,
            tenant_id=tenant_id,
            group_by_field=payload.group_by_field,
            filter_field=payload.filter_field,
            filter_value=payload.filter_value,
            sort_by=payload.sort_by,
            sort_dir=payload.sort_dir,
            auto_promote=payload.auto_promote,
        )
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/adaptive-storage/fields/{field_id}/promote")
async def force_promote_field(
    field_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("role") not in ("PLATFORM_ADMIN", "TENANT_OWNER"):
        raise HTTPException(403, "Недостатньо прав")
    return await AdaptiveStorageEngine.promote_field_to_column(db, field_id)


@router.post("/adaptive-storage/fields/{field_id}/demote")
async def force_demote_field(
    field_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("role") not in ("PLATFORM_ADMIN", "TENANT_OWNER"):
        raise HTTPException(403, "Недостатньо прав")
    return await AdaptiveStorageEngine.demote_cold_field_to_jsonb(db, field_id)


@router.post("/adaptive-storage/cool-cold-fields")
async def trigger_cooling_cycle(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("role") not in ("PLATFORM_ADMIN", "TENANT_OWNER"):
        raise HTTPException(403, "Недостатньо прав")
    results = await AdaptiveStorageEngine.run_background_cooling_cycle(db)
    return {"cooled_fields": results, "count": len(results)}


@router.post("/tenants/{tenant_id}/forecast")
async def run_revenue_forecast(
    tenant_id: str,
    payload: ForecastRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)

    # Беремо реальні показники тенанта з БД як базові параметри прогнозу
    bookings = (
        await db.execute(
            select(Booking).where(_match_id(Booking.tenant_id, tenant_id))
        )
    ).scalars().all()

    effective_ticket = payload.avg_ticket
    effective_no_show = payload.expected_no_show_rate
    data_source = "synthetic_default"

    if bookings:
        prices = [float(b.total_price) for b in bookings if b.total_price]
        if prices:
            effective_ticket = round(sum(prices) / len(prices), 2)
        closed = [b for b in bookings if b.status in ("COMPLETED", "NO_SHOW")]
        if len(closed) >= 5:
            no_shows = sum(1 for b in closed if b.status == "NO_SHOW")
            effective_no_show = round(no_shows / len(closed), 4)
        data_source = "crm_calibrated_synthetic"

    history_df, future_df = SyntheticCRMDataGenerator.generate_history_and_calendar(
        days_history=payload.days_history,
        forecast_horizon=payload.forecast_horizon,
        avg_ticket=effective_ticket,
        no_show_rate=effective_no_show,
    )
    result = HybridRevenueForecaster.forecast_and_evaluate(
        history_df=history_df,
        future_df=future_df,
        expected_no_show_rate=effective_no_show,
    )
    result["data_source"] = data_source
    result["calibrated_avg_ticket"] = effective_ticket
    result["calibrated_no_show_rate"] = effective_no_show
    return result


# --- Серверний CRUD замість localStorage ---

@router.get("/tenants/{tenant_id}/staff")
async def list_staff(
    tenant_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    rows = (
        await db.execute(
            select(StaffMember).where(_match_id(StaffMember.tenant_id, tenant_id))
        )
    ).scalars().all()
    return [
        {
            "id": str(r.id),
            "tenant_id": str(r.tenant_id),
            "full_name": r.full_name,
            "role_type": r.role_type,
            "specialty": r.specialty,
            "email": r.email,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.post("/tenants/{tenant_id}/staff")
async def create_staff(
    tenant_id: str,
    payload: StaffCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    if current_user.get("role") not in ("TENANT_OWNER", "PLATFORM_ADMIN"):
        raise HTTPException(status_code=403, detail="Тільки власник може додавати персонал")
    member = StaffMember(
        tenant_id=_coerce_fk(StaffMember.tenant_id, tenant_id),
        full_name=payload.full_name.strip(),
        role_type=payload.role_type,
        specialty=payload.specialty,
        email=payload.email,
    )
    db.add(member)
    await db.commit()
    await db.refresh(member)
    return {
        "id": str(member.id),
        "tenant_id": str(member.tenant_id),
        "full_name": member.full_name,
        "role_type": member.role_type,
        "specialty": member.specialty,
        "email": member.email,
        "created_at": member.created_at.isoformat() if member.created_at else None,
    }


@router.get("/tenants/{tenant_id}/subscription")
async def get_subscription(
    tenant_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    sub = (
        await db.execute(
            select(TenantSubscription).where(_match_id(TenantSubscription.tenant_id, tenant_id))
        )
    ).scalar_one_or_none()
    if not sub:
        return {
            "tenant_id": str(tenant_id),
            "plan": "PRO",
            "status": "ACTIVE",
            "price": 1990.0,
            "paid_until": (datetime.now(timezone.utc) + timedelta(days=25)).isoformat(),
        }
    return {
        "tenant_id": str(sub.tenant_id),
        "plan": sub.plan,
        "status": sub.status,
        "price": float(sub.price),
        "paid_until": sub.paid_until.isoformat() if sub.paid_until else None,
    }


@router.put("/tenants/{tenant_id}/subscription")
async def update_subscription(
    tenant_id: str,
    payload: SubscriptionUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    if current_user.get("role") not in ("TENANT_OWNER", "PLATFORM_ADMIN"):
        raise HTTPException(status_code=403, detail="Недостатньо прав для зміни підписки")
    sub = (
        await db.execute(
            select(TenantSubscription).where(_match_id(TenantSubscription.tenant_id, tenant_id))
        )
    ).scalar_one_or_none()
    paid_until = datetime.now(timezone.utc) + timedelta(days=payload.days)
    if not sub:
        sub = TenantSubscription(
            tenant_id=_coerce_fk(TenantSubscription.tenant_id, tenant_id),
            plan=payload.plan,
            status=payload.status,
            price=payload.price,
            paid_until=paid_until,
        )
        db.add(sub)
    else:
        sub.plan = payload.plan
        sub.status = payload.status
        sub.price = payload.price
        sub.paid_until = paid_until
    await db.commit()
    return {
        "tenant_id": str(sub.tenant_id),
        "plan": sub.plan,
        "status": sub.status,
        "price": float(sub.price),
        "paid_until": sub.paid_until.isoformat() if sub.paid_until else None,
    }


@router.get("/admin/moderation")
async def list_moderation(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("role") != "PLATFORM_ADMIN":
        raise HTTPException(status_code=403, detail="Потрібні права PLATFORM_ADMIN")
    rows = (await db.execute(select(AccountModeration))).scalars().all()
    return {
        "blocked": [r.entity_key for r in rows if r.is_blocked],
        "deleted": [r.entity_key for r in rows if r.is_deleted],
    }


@router.post("/admin/moderation/{entity_key}/toggle-block")
async def toggle_block(
    entity_key: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("role") != "PLATFORM_ADMIN":
        raise HTTPException(status_code=403, detail="Потрібні права PLATFORM_ADMIN")
    rec = (
        await db.execute(
            select(AccountModeration).where(AccountModeration.entity_key == entity_key)
        )
    ).scalar_one_or_none()
    if not rec:
        rec = AccountModeration(entity_key=entity_key, is_blocked=True)
        db.add(rec)
    else:
        rec.is_blocked = not rec.is_blocked
        rec.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {"entity_key": entity_key, "is_blocked": rec.is_blocked}


@router.get("/tenants/{tenant_id}/privacy-audit")
async def list_privacy_audit(
    tenant_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _assert_tenant_access(current_user, tenant_id)
    rows = (
        await db.execute(
            select(PrivacyAuditLog)
            .where(_match_id(PrivacyAuditLog.tenant_id, tenant_id))
            .order_by(PrivacyAuditLog.viewed_at.desc())
        )
    ).scalars().all()
    return [
        {
            "id": str(r.id),
            "tenant_id": str(r.tenant_id),
            "viewer_name": r.viewer_name,
            "reason": r.reason,
            "owner_granted": r.owner_granted,
            "admin_approvals_count": r.admin_approvals_count,
            "viewed_at": r.viewed_at.isoformat() if r.viewed_at else None,
        }
        for r in rows
    ]


@router.post("/tenants/{tenant_id}/privacy-audit")
async def log_privacy_access(
    tenant_id: str,
    payload: PrivacyAuditRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("role") != "PLATFORM_ADMIN":
        raise HTTPException(status_code=403, detail="Потрібні права PLATFORM_ADMIN")
    if not payload.owner_granted and payload.admin_approvals_count < 6:
        raise HTTPException(status_code=403, detail="Потрібен дозвіл власника або консенсус 6/6 адмінів")
    entry = PrivacyAuditLog(
        tenant_id=_coerce_fk(PrivacyAuditLog.tenant_id, tenant_id),
        viewer_name=current_user.get("sub", "Platform Admin"),
        reason=payload.reason or ("Прямий дозвіл власника" if payload.owner_granted else "Консенсус 6/6 адмінів"),
        owner_granted=payload.owner_granted,
        admin_approvals_count=payload.admin_approvals_count,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return {
        "id": str(entry.id),
        "tenant_id": str(entry.tenant_id),
        "viewer_name": entry.viewer_name,
        "reason": entry.reason,
        "owner_granted": entry.owner_granted,
        "admin_approvals_count": entry.admin_approvals_count,
        "viewed_at": entry.viewed_at.isoformat() if entry.viewed_at else None,
    }


DEMO_ACCOUNTS = {
    "admin@crm.ua": {
        "password": "admin123",
        "full_name": "Системний Адміністратор",
        "role": "PLATFORM_ADMIN",
        "tenant_slug": None,
        "allowed_tabs": ["booking", "schema", "reports", "forecast"],
    },
    "owner@automaster.ua": {
        "password": "owner123",
        "full_name": "Олександр Ковальчук (Власник СТО)",
        "role": "TENANT_OWNER",
        "tenant_slug": "automaster",
        "allowed_tabs": ["booking", "schema", "reports", "forecast"],
    },
    "owner@bladefade.ua": {
        "password": "owner123",
        "full_name": "Максим Бондаренко (Власник Барбершопу)",
        "role": "TENANT_OWNER",
        "tenant_slug": "blade-fade",
        "allowed_tabs": ["booking", "schema", "reports", "forecast"],
    },
    "master@automaster.ua": {
        "password": "staff123",
        "full_name": "Ігор Мельник (Автомеханік)",
        "role": "STAFF",
        "tenant_slug": "automaster",
        "allowed_tabs": ["booking"],
    },
    "client@automaster.ua": {
        "password": "client123",
        "full_name": "Андрій Шевченко (Клієнт)",
        "role": "CLIENT",
        "tenant_slug": None,
        "allowed_tabs": ["catalog", "booking"],
    },
}


@router.post("/auth/login")
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)):
    acc = DEMO_ACCOUNTS.get(payload.email.strip().lower())
    if not acc or acc["password"] != payload.password:
        raise HTTPException(status_code=401, detail="Невірний email або пароль")

    tenant_id = None
    if acc["tenant_slug"]:
        t = (await db.execute(select(Tenant).where(Tenant.slug == acc["tenant_slug"]))).scalar_one_or_none()
        if t:
            tenant_id = str(t.id)

    token = _create_jwt({
        "sub": payload.email.strip().lower(),
        "role": acc["role"],
        "tenant_id": tenant_id,
    })

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "email": payload.email.strip().lower(),
            "full_name": acc["full_name"],
            "role": acc["role"],
            "tenant_id": tenant_id,
            "allowed_tabs": acc["allowed_tabs"],
        },
    }