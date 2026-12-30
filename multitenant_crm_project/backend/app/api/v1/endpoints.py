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
    Booking,
    CustomFieldDefinition,
    FieldUsageMetric,
    SchemaMigrationLog,
    Service,
    Tenant,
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
        storage_tier="JSON",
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