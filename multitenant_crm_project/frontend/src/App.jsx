import React, { useEffect, useState } from 'react';
import {
  Calendar, CreditCard, Database, BarChart3, TrendingUp,
  Flame, Snowflake, Plus, Layers, LogOut, ShieldCheck, Clock,
  MapPin, Star, Search, RotateCcw, ArrowLeft, CheckCircle2, XCircle,
  Wrench, Scissors, UserCheck, ChevronRight, Check, Sparkles,
  ShieldAlert, Gift, AlertTriangle, Bell, BookmarkCheck, Users,
  Trash2, Lock, Unlock, Eye, EyeOff, Ban, UserCog, Crown
} from 'lucide-react';
import { LoginScreen } from './LoginModal';

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';

const getAuthToken = () =>
  localStorage.getItem('crm_token') ||
  localStorage.getItem('token') ||
  localStorage.getItem('access_token');

const getAuthHeaders = (withJson = false) => {
  const token = getAuthToken();
  return {
    ...(withJson ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const STATUS_LABELS = {
  PENDING_PAYMENT: { text: 'Очікує депозиту', cls: 'bg-amber-100 text-amber-800' },
  CONFIRMED: { text: 'Слот гарантовано', cls: 'bg-indigo-100 text-indigo-800' },
  IN_PROGRESS: { text: 'У роботі', cls: 'bg-sky-100 text-sky-800' },
  COMPLETED: { text: 'Виконано (розраховано)', cls: 'bg-emerald-100 text-emerald-800' },
  CANCELLED: { text: 'Скасовано', cls: 'bg-rose-100 text-rose-800' },
};

const DEPOSIT_RATE = 0.2;
const FREE_CANCEL_HOURS = 24;
const REMINDER_WINDOW_MINUTES = 120;

const PLATFORM_ADMINS_COUNCIL = [
  'Адмін #1 (Олена Марчук — Security)',
  'Адмін #2 (Віктор Савчук — Compliance)',
  'Адмін #3 (Ірина Бойко — Support Lead)',
  'Адмін #4 (Сергій Ткач — Billing Audit)',
  'Адмін #5 (Наталія Лисенко — Legal)',
  'Адмін #6 (Андрій Руденко — CTO)',
];

const SUBSCRIPTION_PLANS = [
  { id: 'STARTER', name: 'Starter', price: 990, desc: 'До 3 майстрів, базовий календар та депозити' },
  { id: 'PRO', name: 'Business Pro', price: 1990, desc: 'До 15 майстрів, нагадування, ML-прогноз доходу' },
  { id: 'ENTERPRISE', name: 'Network Enterprise', price: 3990, desc: 'Безліміт персоналу та філій, пріоритет 24/7' },
];

const DEFAULT_SPECIALISTS_BY_TYPE = {
  AUTO_SERVICE: [
    { id: 'any', name: 'Будь-який вільний майстер', role: 'Найшвидший запис на обраний час', rating: '4.9' },
    { id: 'spec_1', name: 'Олександр Ковальчук', role: 'Старший діагност / Електрик', rating: '5.0' },
    { id: 'spec_2', name: 'Дмитро Мельник', role: 'Майстер ходової та ТО', rating: '4.8' },
  ],
  BARBERSHOP: [
    { id: 'any', name: 'Будь-який вільний барбер', role: 'Найшвидший запис на обраний час', rating: '4.9' },
    { id: 'spec_b1', name: 'Максим Ткаченко', role: 'Топ-барбер • Fade & Beard', rating: '5.0' },
    { id: 'spec_b2', name: 'Артем Савченко', role: 'Барбер • Класика та Crop', rating: '4.9' },
  ],
};

const CAR_MODELS_BY_BRAND = {
  Toyota: ['Camry', 'Corolla', 'RAV4', 'Land Cruiser Prado', 'Avensis'],
  Volkswagen: ['Passat B8', 'Golf 7', 'Tiguan', 'Touareg', 'Jetta'],
  BMW: ['3 Series (F30/G20)', '5 Series (F10/G30)', 'X5 (E70/G05)', 'X3'],
  Audi: ['A4', 'A6', 'Q5', 'Q7', 'A3'],
  Renault: ['Megane', 'Duster', 'Logan', 'Koleos', 'Scenic'],
};

const STO_VISIT_GOALS = [
  { id: 'Перевірити авто', placeholder: 'Що саме перевірити? (напр. ходова, двигун перед покупкою, помилка Check Engine)' },
  { id: 'Замінити деталь / розхідники', placeholder: 'Що потрібно замінити? (напр. мастило та фільтри, гальмівні колодки)' },
  { id: 'Відремонтувати', placeholder: 'Яка несправність? (напр. стукіт у підвісці, не працює кондиціонер)' },
  { id: 'Планове ТО', placeholder: 'Уточнення за пробігом або регламентом (необов’язково)' },
  { id: 'Інше', placeholder: 'Опишіть своїми словами, що потрібно зробити з авто...' },
];

const BARBER_STYLES_BY_TYPE = {
  Fade: ['Low Fade (низький перехід)', 'Mid Fade (середній перехід)', 'Skin Fade (під нуль)', 'Drop Fade'],
  Crop: ['Текстурний кроп', 'Французький кроп', 'Короткий кроп із фейдом'],
  Класика: ['Подовжена класика ножицями', 'Бічний проділ (Side Part)', 'Андеркат (Undercut)'],
  'Борода + Стрижка': ['Комплекс + моделювання бороди', 'Комплекс + королівське гоління', 'Стрижка + тонування сивини'],
};

const WORK_HOURS = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'];

const checkIsAuto = (tenantObj) => {
  if (!tenantObj) return false;
  const bt = String(tenantObj.business_type || '').toUpperCase();
  const slug = String(tenantObj.slug || '').toLowerCase();
  return bt.includes('AUTO') || slug.includes('auto');
};

const calcDepositBreakdown = (totalPrice) => {
  const total = Number(totalPrice) || 0;
  if (total <= 0) return { total: 0, deposit: 0, remaining: 0 };
  const deposit = Math.min(total, Math.max(100, Math.round(total * DEPOSIT_RATE)));
  return { total, deposit, remaining: Math.max(0, total - deposit) };
};

const formatRemainingTime = (minutesLeft) => {
  if (minutesLeft <= 0) return 'Час візиту настав';
  const h = Math.floor(minutesLeft / 60);
  const m = Math.round(minutesLeft % 60);
  return h === 0 ? `${m} хв` : `${h} год ${m} хв`;
};

const getUpcomingDays = (count = 7) => {
  const dayNames = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const monthNames = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.now() + i * 86400000);
    return {
      iso: d.toISOString().slice(0, 10),
      dayName: i === 0 ? 'Сьогодні' : i === 1 ? 'Завтра' : dayNames[d.getDay()],
      dayNum: d.getDate(),
      month: monthNames[d.getMonth()],
    };
  });
};

const readSavedUser = () => {
  try {
    return JSON.parse(localStorage.getItem('crm_user') || 'null');
  } catch {
    return null;
  }
};

function useLocalStorageState(key, initialValue) {
  const [state, setState] = useState(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : initialValue;
    } catch {
      return initialValue;
    }
  });
  const setValue = (val) => {
    setState((prev) => {
      const next = typeof val === 'function' ? val(prev) : val;
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  };
  return [state, setValue];
}

export default function App() {
  const [currentUser, setCurrentUser] = useState(readSavedUser);
  const [tenants, setTenants] = useState([]);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [overview, setOverview] = useState(null);
  const [allMyBookings, setAllMyBookings] = useState([]);

  const [uiState, setUiState] = useState({
    nowTs: Date.now(),
    simulatedReminderBooking: null,
    dismissedReminderIds: [],
    confirmCancelModal: null,
    isCancelling: false,
    unlockedPrivateTenantIds: {},
  });
  const updateUi = (patch) => setUiState((p) => ({ ...p, ...patch }));

  const [businessStaffMap, setBusinessStaffMap] = useLocalStorageState('crm_business_staff', {});
  const [subscriptionsMap, setSubscriptionsMap] = useLocalStorageState('crm_business_subscriptions', {});
  const [privacyPolicyMap, setPrivacyPolicyMap] = useLocalStorageState('crm_business_privacy', {});
  const [privacyAuditLogs, setPrivacyAuditLogs] = useLocalStorageState('crm_privacy_audit_logs', []);
  const [blockedAccountIds, setBlockedAccountIds] = useLocalStorageState('crm_blocked_accounts', []);
  const [deletedAccountIds, setDeletedAccountIds] = useLocalStorageState('crm_deleted_accounts', []);
  const [registeredAccounts, setRegisteredAccounts] = useLocalStorageState('crm_registered_accounts', []);

  const [staffForm, setStaffForm] = useState({
    fullName: '', roleType: 'MASTER', specialty: '', email: '', password: '',
  });
  const updateStaff = (patch) => setStaffForm((p) => ({ ...p, ...patch }));

  const [activeTab, setActiveTab] = useState(() => {
    const u = readSavedUser();
    if (u?.role === 'CLIENT') return 'catalog';
    if (u?.role === 'PLATFORM_ADMIN') return 'platform_admin';
    return 'booking';
  });

  const [catalogFilters, setCatalogFilters] = useState({
    city: 'ALL', type: 'ALL', sortBy: 'rating_desc', search: '',
  });
  const updateFilters = (patch) => setCatalogFilters((p) => ({ ...p, ...patch }));

  const [bookingForm, setBookingForm] = useState({
    step: 1,
    serviceId: '',
    specialist: 'any',
    clientId: '',
    date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    slot: '',
    customValues: {},
    customInputModes: {},
    stoGoal: 'Перевірити авто',
    stoGoalDetails: '',
    provider: 'LIQPAY',
  });
  const updateBooking = (patch) => setBookingForm((p) => ({ ...p, ...patch }));

  const [createdPayment, setCreatedPayment] = useState(null);
  const [resolutionOutcomes, setResolutionOutcomes] = useState({});
  const [lastOutcomeBanner, setLastOutcomeBanner] = useState(null);
  const [newField, setNewField] = useState({ key: '', label: '', type: 'STRING' });
  const [analytics, setAnalytics] = useState({
    reportGroupField: '', reportResult: null, noShowRate: 0.08, forecastData: null,
  });

  useEffect(() => {
    const timer = setInterval(() => updateUi({ nowTs: Date.now() }), 30000);
    return () => clearInterval(timer);
  }, []);

  const loadAllUserBookings = async (tenantsList) => {
    const headers = getAuthHeaders();
    if (!tenantsList?.length || !headers.Authorization) return;
    try {
      const results = await Promise.all(
        tenantsList.map(async (t) => {
          if (String(t.id).startsWith('local_tenant_')) return [];
          const res = await fetch(`${API}/tenants/${t.id}/overview`, { headers });
          if (!res.ok) return [];
          const ov = await res.json();
          const sMap = Object.fromEntries((ov.services || []).map((s) => [String(s.id), s]));
          return (ov.recent_bookings || []).map((b) => ({
            ...b,
            tenant_id: t.id,
            tenant_name: t.name,
            tenant_city: t.city,
            tenant_address: t.address,
            is_auto: checkIsAuto(t),
            service_name: sMap[String(b.service_id)]?.name || 'Послуга закладу',
            duration_minutes: sMap[String(b.service_id)]?.duration_minutes || 60,
          }));
        })
      );
      setAllMyBookings(
        results.flat().sort((a, b) => new Date(b.start_time) - new Date(a.start_time))
      );
    } catch (err) {
      console.error('Failed to load aggregated bookings:', err);
    }
  };

  const fetchTenantsList = async () => {
    let apiTenants = [];
    try {
      const r = await fetch(`${API}/tenants`);
      if (r.ok) apiTenants = await r.json();
    } catch {
      // fallback to local tenants
    }
    const localTenants = JSON.parse(localStorage.getItem('crm_custom_tenants') || '[]');
    const deleted = JSON.parse(localStorage.getItem('crm_deleted_accounts') || '[]');
    const combined = [...apiTenants];
    localTenants.forEach((lt) => {
      if (!combined.some((x) => String(x.id) === String(lt.id))) combined.push(lt);
    });
    const visible = combined.filter((t) => !deleted.includes(`tenant_${t.id}`));
    setTenants(visible);
    loadAllUserBookings(visible);

    if (currentUser?.tenant_id && visible.some((t) => String(t.id) === String(currentUser.tenant_id))) {
      setSelectedTenantId(currentUser.tenant_id);
    } else if (visible.length > 0 && !selectedTenantId) {
      setSelectedTenantId((visible.find(checkIsAuto) || visible[0]).id);
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    fetchTenantsList();
  }, [currentUser]);

  const loadOverview = async (tid) => {
    if (!tid) return;
    if (String(tid).startsWith('local_tenant_')) {
      const localTenant = tenants.find((t) => String(t.id) === String(tid));
      if (!localTenant) return;
      const isAuto = checkIsAuto(localTenant);
      setOverview({
        tenant: localTenant,
        services: isAuto
          ? [
              { id: 'loc_s1', name: 'Комплексна діагностика авто', duration_minutes: 60, base_price: 800 },
              { id: 'loc_s2', name: 'Планове ТО (мастило + фільтри)', duration_minutes: 90, base_price: 1600 },
            ]
          : [
              { id: 'loc_b1', name: 'Чоловіча стрижка Fade', duration_minutes: 60, base_price: 600 },
              { id: 'loc_b2', name: 'Стрижка + моделювання бороди', duration_minutes: 90, base_price: 950 },
            ],
        clients: [{ id: 'loc_c1', full_name: currentUser?.full_name || 'Клієнт' }],
        custom_fields: [],
        recent_bookings: [],
        migration_logs: [],
      });
      updateBooking({ serviceId: isAuto ? 'loc_s1' : 'loc_b1' });
      return;
    }

    const headers = getAuthHeaders();
    if (!headers.Authorization) return;
    try {
      const res = await fetch(`${API}/tenants/${tid}/overview`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      setOverview(data);
      updateBooking({
        ...(data.services?.length ? { serviceId: data.services[0].id } : {}),
        ...(data.clients?.length ? { clientId: data.clients[0].id } : {}),
      });
      if (data.custom_fields?.length) {
        setAnalytics((p) => ({ ...p, reportGroupField: data.custom_fields[0].field_key }));
      }
    } catch (err) {
      console.error('Failed to load tenant overview:', err);
    }
  };

  useEffect(() => {
    if (!currentUser || !selectedTenantId) return;
    setOverview(null);
    setCreatedPayment(null);
    setAnalytics((p) => ({ ...p, reportResult: null }));
    updateBooking({
      step: 1,
      specialist: 'any',
      customValues: {},
      customInputModes: {},
      stoGoal: 'Перевірити авто',
      stoGoalDetails: '',
      slot: '',
    });
    loadOverview(selectedTenantId);
  }, [selectedTenantId, currentUser]);

  // Синхронізація персоналу, підписки, аудиту приватності та модерації із серверним API
  useEffect(() => {
    if (!currentUser || !selectedTenantId || String(selectedTenantId).startsWith('local_tenant_')) return;
    const headers = getAuthHeaders();
    if (!headers.Authorization) return;

    fetch(`${API}/tenants/${selectedTenantId}/staff`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          setBusinessStaffMap((prev) => ({ ...prev, [selectedTenantId]: rows }));
        }
      })
      .catch(() => {});

    fetch(`${API}/tenants/${selectedTenantId}/subscription`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((sub) => {
        if (sub) setSubscriptionsMap((prev) => ({ ...prev, [selectedTenantId]: sub }));
      })
      .catch(() => {});

    fetch(`${API}/tenants/${selectedTenantId}/privacy-audit`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((logs) => {
        if (Array.isArray(logs)) setPrivacyAuditLogs(logs);
      })
      .catch(() => {});

    if (currentUser.role === 'PLATFORM_ADMIN') {
      fetch(`${API}/admin/moderation`, { headers })
        .then((r) => (r.ok ? r.json() : null))
        .then((mod) => {
          if (mod?.blocked) setBlockedAccountIds(mod.blocked);
          if (mod?.deleted) setDeletedAccountIds(mod.deleted);
        })
        .catch(() => {});
    }
  }, [selectedTenantId, currentUser]);

  const handleOpenTenantBooking = (tenantId) => {
    if (blockedAccountIds.includes(`tenant_${tenantId}`)) {
      return alert('Цей заклад тимчасово заблоковано адміністрацією платформи.');
    }
    if (String(tenantId) !== String(selectedTenantId)) {
      setOverview(null);
      setSelectedTenantId(tenantId);
    }
    updateBooking({ step: 1 });
    setActiveTab('booking');
  };

  const isSlotOccupied = (timeStr) => {
    if (!overview?.recent_bookings || !bookingForm.date) return false;
    const activeService = overview.services.find((s) => String(s.id) === String(bookingForm.serviceId));
    const slotStart = new Date(`${bookingForm.date}T${timeStr}:00`).getTime();
    const slotEnd = slotStart + (activeService?.duration_minutes || 60) * 60000;

    return overview.recent_bookings.some((b) => {
      if (b.status === 'CANCELLED') return false;
      const bStart = new Date(b.start_time).getTime();
      const bEnd = b.end_time ? new Date(b.end_time).getTime() : bStart + 60 * 60000;
      return slotStart < bEnd && slotEnd > bStart;
    });
  };

  useEffect(() => {
    if (!overview) return;
    if (bookingForm.slot && !isSlotOccupied(bookingForm.slot)) return;
    updateBooking({ slot: WORK_HOURS.find((h) => !isSlotOccupied(h)) || '' });
  }, [bookingForm.date, bookingForm.serviceId, overview]);

  const handleLoginSuccess = (user) => {
    setCurrentUser(user);
    setActiveTab(user.role === 'CLIENT' ? 'catalog' : user.role === 'PLATFORM_ADMIN' ? 'platform_admin' : 'booking');
    if (user.tenant_id) setSelectedTenantId(user.tenant_id);
  };

  const handleLogout = () => {
    localStorage.removeItem('crm_user');
    localStorage.removeItem('crm_token');
    setCurrentUser(null);
    setOverview(null);
    setAllMyBookings([]);
    updateUi({ unlockedPrivateTenantIds: {} });
  };

  if (!currentUser) {
    return <LoginScreen apiBase={API} onLoginSuccess={handleLoginSuccess} />;
  }

  const isClient = currentUser.role === 'CLIENT';
  const isPlatformAdmin = currentUser.role === 'PLATFORM_ADMIN';
  const isTenantOwner = currentUser.role === 'TENANT_OWNER';
  const canManageStatus = ['PLATFORM_ADMIN', 'TENANT_OWNER', 'TENANT_ADMIN', 'STAFF', 'MASTER'].includes(currentUser.role);
  const isAutoService = checkIsAuto(overview?.tenant);

  const currentTenantSub = subscriptionsMap[selectedTenantId] || {
    plan: 'PRO',
    status: 'ACTIVE',
    paid_until: new Date(Date.now() + 25 * 86400000).toISOString(),
    price: 1990,
  };
  const isSubscriptionActive =
    currentTenantSub.status === 'ACTIVE' && new Date(currentTenantSub.paid_until).getTime() > uiState.nowTs;

  const ownerPrivacyAlerts = privacyAuditLogs.filter(
    (log) => String(log.tenant_id) === String(selectedTenantId)
  );
  const {
    nowTs,
    simulatedReminderBooking,
    dismissedReminderIds,
    confirmCancelModal,
    isCancelling,
    unlockedPrivateTenantIds,
  } = uiState;

  const {
    city: cityFilter,
    type: typeFilter,
    sortBy,
    search: searchQuery,
  } = catalogFilters;

  const {
    step: bookingStep,
    serviceId,
    specialist: selectedSpecialist,
    clientId,
    date: selectedDate,
    slot: selectedSlot,
    customValues,
    customInputModes,
    stoGoal,
    stoGoalDetails,
    provider,
  } = bookingForm;

  const {
    reportGroupField,
    reportResult,
    noShowRate,
    forecastData,
  } = analytics;

  const urgentTwoHourReminders = allMyBookings.filter((b) => {
    if (!['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status)) return false;
    if (dismissedReminderIds.includes(b.id)) return false;
    const minsLeft = (new Date(b.start_time).getTime() - nowTs) / 60000;
    return minsLeft > 0 && minsLeft <= REMINDER_WINDOW_MINUTES;
  });

  const activeBookingsCount = allMyBookings.filter((b) =>
    ['PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'].includes(b.status)
  ).length;

  const baseSpecialists = isAutoService
    ? DEFAULT_SPECIALISTS_BY_TYPE.AUTO_SERVICE
    : DEFAULT_SPECIALISTS_BY_TYPE.BARBERSHOP;
  const customTeamMembers = businessStaffMap[selectedTenantId] || [];
  const specialistsList = [
    ...baseSpecialists,
    ...customTeamMembers
      .filter((m) => m.role_type === 'MASTER')
      .map((m) => ({
        id: m.id,
        name: m.full_name,
        role: m.specialty || (isAutoService ? 'Майстер СТО' : 'Барбер'),
        rating: '5.0',
      })),
  ];

  const activeServiceObj = overview?.services?.find((s) => String(s.id) === String(serviceId)) || overview?.services?.[0];
  const activeSpecialistObj = specialistsList.find((sp) => sp.id === selectedSpecialist) || specialistsList[0];
  const pricePlan = calcDepositBreakdown(activeServiceObj?.base_price || 0);

  const hasActiveFilters =
    cityFilter !== 'ALL' || typeFilter !== 'ALL' || sortBy !== 'rating_desc' || searchQuery.trim() !== '';

  const resetCatalogFilters = () =>
    setCatalogFilters({ city: 'ALL', type: 'ALL', sortBy: 'rating_desc', search: '' });

  const filteredTenants = tenants
    .filter((t) => !blockedAccountIds.includes(`tenant_${t.id}`))
    .filter((t) => (cityFilter === 'ALL' ? true : t.city === cityFilter))
    .filter((t) => (typeFilter === 'ALL' ? true : typeFilter === 'AUTO_SERVICE' ? checkIsAuto(t) : !checkIsAuto(t)))
    .filter((t) =>
      searchQuery.trim() === ''
        ? true
        : [t.name, t.city, t.description].some((v) => String(v || '').toLowerCase().includes(searchQuery.toLowerCase()))
    )
    .sort((a, b) => {
      if (sortBy === 'rating_desc') return (b.rating || 0) - (a.rating || 0);
      if (sortBy === 'reviews_desc') return (b.reviews_count || 0) - (a.reviews_count || 0);
      return sortBy === 'name_asc' ? a.name.localeCompare(b.name, 'uk') : 0;
    });

  // --- ПЕРСОНАЛ, ПІДПИСКА, ПРИВАТНІСТЬ ТА МОДЕРАЦІЯ (СЕРВЕРНИЙ API) ---
  const handleAddStaffMember = async (e) => {
    e.preventDefault();
    if (!isTenantOwner || !selectedTenantId) return;

    const payload = {
      full_name: staffForm.fullName.trim(),
      role_type: staffForm.roleType,
      specialty:
        staffForm.specialty.trim() ||
        (staffForm.roleType === 'MASTER' ? 'Спеціаліст закладу' : 'Адміністратор закладу'),
      email: staffForm.email.trim() || null,
    };

    let createdMember = null;
    if (!String(selectedTenantId).startsWith('local_tenant_')) {
      const res = await fetch(`${API}/tenants/${selectedTenantId}/staff`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return alert(err.detail || 'Не вдалося додати співробітника');
      }
      createdMember = await res.json();
    } else {
      createdMember = { id: `staff_${Date.now()}`, tenant_id: selectedTenantId, ...payload, created_at: new Date().toISOString() };
    }

    setBusinessStaffMap((prev) => ({
      ...prev,
      [selectedTenantId]: [...(prev[selectedTenantId] || []), createdMember],
    }));

    if (staffForm.email.trim() && staffForm.password.trim()) {
      setRegisteredAccounts((prev) => [
        ...prev,
        {
          id: createdMember.id,
          full_name: staffForm.fullName.trim(),
          email: staffForm.email.trim(),
          password: staffForm.password.trim(),
          role: staffForm.roleType === 'TENANT_ADMIN' ? 'TENANT_ADMIN' : 'MASTER',
          tenant_id: selectedTenantId,
          tenant_name: overview?.tenant?.name || 'Мій заклад',
          allowed_tabs: ['booking', 'my_bookings'],
        },
      ]);
    }
    setStaffForm({ fullName: '', roleType: 'MASTER', specialty: '', email: '', password: '' });
  };

  const handleRemoveStaffMember = (memberId) => {
    if (!isTenantOwner || !selectedTenantId) return;
    setBusinessStaffMap((prev) => ({
      ...prev,
      [selectedTenantId]: (prev[selectedTenantId] || []).filter((m) => m.id !== memberId),
    }));
    setRegisteredAccounts((prev) => prev.filter((a) => a.id !== memberId));
  };

  const handlePayBusinessSubscription = async (planObj) => {
    if (!selectedTenantId) return;
    let nextSub;
    if (!String(selectedTenantId).startsWith('local_tenant_')) {
      const res = await fetch(`${API}/tenants/${selectedTenantId}/subscription`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ plan: planObj.id, status: 'ACTIVE', price: planObj.price, days: 30 }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return alert(err.detail || 'Не вдалося оновити підписку');
      }
      nextSub = await res.json();
    } else {
      const currentExpiry = new Date(currentTenantSub.paid_until).getTime();
      const baseTime = currentExpiry > nowTs ? currentExpiry : nowTs;
      nextSub = { plan: planObj.id, status: 'ACTIVE', paid_until: new Date(baseTime + 30 * 86400000).toISOString(), price: planObj.price };
    }

    setSubscriptionsMap((prev) => ({ ...prev, [selectedTenantId]: nextSub }));
    setLastOutcomeBanner({
      code: 'FREE_CANCEL',
      badge: `Підписку «${planObj.name}» оплачено`,
      message: `Оплата ${planObj.price} грн успішна! Доступ бізнесу активний до ${new Date(nextSub.paid_until).toLocaleDateString('uk-UA')}.`,
    });
  };

  const handleToggleOwnerGrantToPlatformAdmin = () => {
    if (!isTenantOwner || !selectedTenantId) return;
    setPrivacyPolicyMap((prev) => {
      const current = prev[selectedTenantId] || { ownerGranted: false, adminApprovals: [] };
      return { ...prev, [selectedTenantId]: { ...current, ownerGranted: !current.ownerGranted } };
    });
  };

  const handleTogglePlatformAdminApproval = (tenantId, adminLabel) => {
    if (!isPlatformAdmin) return;
    setPrivacyPolicyMap((prev) => {
      const current = prev[tenantId] || { ownerGranted: false, adminApprovals: [] };
      const exists = current.adminApprovals.includes(adminLabel);
      return {
        ...prev,
        [tenantId]: {
          ...current,
          adminApprovals: exists
            ? current.adminApprovals.filter((a) => a !== adminLabel)
            : [...current.adminApprovals, adminLabel],
        },
      };
    });
  };

  const handleViewPrivateBusinessData = async (tenantObj) => {
    if (!isPlatformAdmin) return;
    const policy = privacyPolicyMap[tenantObj.id] || { ownerGranted: false, adminApprovals: [] };
    const hasOwnerPermit = Boolean(policy.ownerGranted);
    const approvalsCount = policy.adminApprovals?.length || 0;

    if (!hasOwnerPermit && approvalsCount < 6) {
      return alert('ДОСТУП ЗАБОРОНЕНО: потрібен дозвіл власника або консенсус 6 адміністраторів платформи.');
    }

    const reasonText = hasOwnerPermit
      ? 'Прямий дозвіл власника бізнесу'
      : 'Консенсус 6 адміністраторів платформи (6/6)';

    let auditEntry = {
      id: `audit_${Date.now()}`,
      tenant_id: tenantObj.id,
      tenant_name: tenantObj.name,
      viewer_name: currentUser.full_name,
      reason: reasonText,
      viewed_at: new Date().toISOString(),
    };

    if (!String(tenantObj.id).startsWith('local_tenant_')) {
      const res = await fetch(`${API}/tenants/${tenantObj.id}/privacy-audit`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ owner_granted: hasOwnerPermit, admin_approvals_count: approvalsCount, reason: reasonText }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return alert(err.detail || 'Доступ до приватних даних відхилено сервером');
      }
      auditEntry = { ...auditEntry, ...(await res.json()) };
    }

    setPrivacyAuditLogs((prev) => [auditEntry, ...prev]);
    updateUi({ unlockedPrivateTenantIds: { ...unlockedPrivateTenantIds, [tenantObj.id]: true } });
  };

  const handleToggleBlockEntity = async (entityKey) => {
    if (!isPlatformAdmin) return;
    const res = await fetch(`${API}/admin/moderation/${encodeURIComponent(entityKey)}/toggle-block`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.detail || 'Не вдалося змінити статус блокування');
    }
    const data = await res.json();
    setBlockedAccountIds((prev) =>
      data.is_blocked ? [...new Set([...prev, entityKey])] : prev.filter((k) => k !== entityKey)
    );
  };

  const handleDeleteEntity = (entityKey, labelName) => {
    if (!isPlatformAdmin || !window.confirm(`Ви дійсно хочете назавжди видалити акаунт «${labelName}»?`)) return;
    setDeletedAccountIds((prev) => [...prev, entityKey]);

    if (entityKey.startsWith('acc_')) {
      const rawId = entityKey.replace('acc_', '');
      setRegisteredAccounts((prev) => prev.filter((a) => a.id !== rawId));
    } else if (entityKey.startsWith('tenant_')) {
      const rawTid = entityKey.replace('tenant_', '');
      setTenants((prev) => prev.filter((t) => String(t.id) !== String(rawTid)));
      const localTenants = JSON.parse(localStorage.getItem('crm_custom_tenants') || '[]');
      localStorage.setItem('crm_custom_tenants', JSON.stringify(localTenants.filter((t) => String(t.id) !== String(rawTid))));
    }
  };

  // --- БРОНЮВАННЯ, ОПЛАТА ТА СКАСУВАННЯ ---
  const handleCreateBooking = async (e) => {
    e.preventDefault();
    if (!isSubscriptionActive) {
      return alert('Прийом онлайн-записів у цей заклад тимчасово призупинено (потрібне продовження підписки бізнесу).');
    }
    if (!selectedSlot) return alert('Будь ласка, оберіть вільний час для запису');

    const isCustomSpec = Object.values(customInputModes).some(Boolean);
    const payloadAttrs = {
      ...customValues,
      ...(isAutoService ? { visit_goal: stoGoalDetails.trim() ? `${stoGoal}: ${stoGoalDetails.trim()}` : stoGoal } : {}),
      ...(selectedSpecialist !== 'any' ? { specialist: activeSpecialistObj.name } : {}),
      reminder_rule: 'Нагадування за 2 год до візиту',
      deposit_plan: `Депозит ${pricePlan.deposit} грн онлайн + ${pricePlan.remaining} грн на місці`,
      ...(isCustomSpec ? { custom_request: 'Індивідуальне авто/стиль (перевірка майстром)' } : {}),
    };
    const startTimeIso = new Date(`${selectedDate}T${selectedSlot}:00`).toISOString();

    if (String(selectedTenantId).startsWith('local_tenant_')) {
      const mockBooking = {
        id: `loc_bk_${Date.now()}`,
        tenant_id: selectedTenantId,
        tenant_name: overview.tenant.name,
        tenant_city: overview.tenant.city,
        tenant_address: overview.tenant.address,
        is_auto: isAutoService,
        service_id: serviceId,
        service_name: activeServiceObj?.name || 'Послуга',
        start_time: startTimeIso,
        total_price: activeServiceObj?.base_price || 800,
        status: 'CONFIRMED',
        custom_attributes: payloadAttrs,
      };
      setAllMyBookings((prev) => [mockBooking, ...prev]);
      setCreatedPayment({ booking: mockBooking, payment: { provider, status: 'PAID' }, depositAmount: pricePlan.deposit, remainingAmount: pricePlan.remaining });
      return;
    }

    const res = await fetch(`${API}/tenants/${selectedTenantId}/bookings`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({
        client_id: clientId,
        service_id: serviceId,
        staff_id: selectedSpecialist !== 'any' ? activeSpecialistObj?.id || null : null,
        start_time: startTimeIso,
        custom_attributes: payloadAttrs,
        payment_provider: provider,
      }),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.detail || 'Помилка створення запису');

    setCreatedPayment({ ...data, depositAmount: pricePlan.deposit, remainingAmount: pricePlan.remaining });
    updateBooking({ customValues: {}, customInputModes: {}, stoGoalDetails: '' });
    await Promise.all([loadOverview(selectedTenantId), loadAllUserBookings(tenants)]);
  };

  const handleSimulatePay = async (bookingId) => {
    const res = await fetch(
      `${API}/tenants/${selectedTenantId}/bookings/${bookingId}/confirm-payment?success=true`,
      { method: 'POST', headers: getAuthHeaders() }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.detail || 'Не вдалося підтвердити оплату');
    }
    setCreatedPayment((prev) => (prev ? { ...prev, payment: { ...prev.payment, status: 'PAID' } } : null));
    await Promise.all([loadOverview(selectedTenantId), loadAllUserBookings(tenants)]);
  };

  const handleStatusChange = async (bookingId, targetStatus, tenantIdOverride = null) => {
    const tid = tenantIdOverride || selectedTenantId;
    const res = await fetch(`${API}/tenants/${tid}/bookings/${bookingId}/status/${targetStatus}`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.detail || 'Недозволений перехід статусу');
    }
    await Promise.all([loadOverview(selectedTenantId), loadAllUserBookings(tenants)]);
  };

  const buildResolutionOutcome = (booking, scenario) => {
    const { deposit } = calcDepositBreakdown(booking.total_price);
    const hoursLeft = (new Date(booking.start_time).getTime() - nowTs) / 3600000;

    if (scenario === 'CLIENT_CANCEL') {
      if (hoursLeft >= FREE_CANCEL_HOURS) {
        return {
          code: 'FREE_CANCEL',
          title: 'Підтвердити скасування бронювання?',
          badge: 'Безкоштовне скасування (≥24 год)',
          badgeCls: 'bg-emerald-100 text-emerald-800',
          refund: deposit,
          retained: 0,
          summaryLine: `Вам буде повернено 100% гарантійного депозиту (${deposit} грн) на картку.`,
          message: `Бронювання скасовано вчасно (залишалось ${Math.max(24, Math.round(hoursLeft))} год). Повернено 100% депозиту (${deposit} грн) на вашу картку, слот звільнено.`,
        };
      }
      const retained = Math.round(deposit * 0.5);
      const refund = deposit - retained;
      return {
        code: 'LATE_CANCEL',
        title: 'Підтвердити пізнє скасування?',
        badge: 'Пізнє скасування (<24 год)',
        badgeCls: 'bg-amber-100 text-amber-800',
        refund,
        retained,
        summaryLine: `До візиту залишилось менше 24 год. Утримується 50% депозиту (${retained} грн), на картку повернеться ${refund} грн.`,
        message: `Пізнє скасування (менше 24 год до візиту). Утримано 50% депозиту (${retained} грн) за резерв слоту, повернено ${refund} грн.`,
      };
    }

    if (scenario === 'NO_SHOW') {
      return {
        code: 'NO_SHOW',
        title: 'Зафіксувати неявку клієнта (No-show)?',
        badge: 'Неявка (No-show)',
        badgeCls: 'bg-rose-100 text-rose-800',
        refund: 0,
        retained: deposit,
        summaryLine: `Депозит ${deposit} грн не повертається (утримується 100%, оскільки слот був заблокований).`,
        message: `Клієнт не з'явився (No-show). Депозит ${deposit} грн не повертається (утримано 100%, оскільки слот був заблокований).`,
      };
    }

    const promoCode = `CARE15-${String(booking.id).slice(0, 4).toUpperCase()}`;
    return {
      code: 'BUSINESS_CANCEL',
      title: 'Скасувати запис з вини закладу?',
      badge: 'Скасування закладом + Бонус',
      badgeCls: 'bg-indigo-100 text-indigo-800',
      refund: deposit,
      retained: 0,
      summaryLine: `Клієнту повернеться 100% депозиту (${deposit} грн) та автоматично сформується промокод ${promoCode} (-15%).`,
      message: `Скасування з вини бізнесу. Повернено 100% депозиту (${deposit} грн) + нараховано промокод ${promoCode} (-15% та пріоритетне перенесення).`,
    };
  };

  const requestCancelConfirmation = (booking, scenario) =>
    updateUi({ confirmCancelModal: { booking, scenario } });

  const executeConfirmedCancellation = async () => {
    if (!confirmCancelModal) return;
    const { booking, scenario } = confirmCancelModal;
    const tid = booking.tenant_id || selectedTenantId;
    const outcome = buildResolutionOutcome(booking, scenario);
    const targetStatus = scenario === 'NO_SHOW' ? 'NO_SHOW' : 'CANCELLED';

    updateUi({ isCancelling: true });
    try {
      if (!String(booking.id).startsWith('loc_bk_')) {
        const res = await fetch(`${API}/tenants/${tid}/bookings/${booking.id}/status/${targetStatus}`, {
          method: 'POST',
          headers: getAuthHeaders(),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          return alert(err.detail || 'Не вдалося оновити статус запису');
        }
      } else {
        setAllMyBookings((prev) => prev.map((item) => (item.id === booking.id ? { ...item, status: targetStatus } : item)));
      }
      setResolutionOutcomes((prev) => ({ ...prev, [booking.id]: outcome }));
      setLastOutcomeBanner(outcome);
      updateUi({ confirmCancelModal: null });
      await Promise.all([loadOverview(selectedTenantId), loadAllUserBookings(tenants)]);
    } finally {
      updateUi({ isCancelling: false });
    }
  };

  // --- АДАПТИВНА СХЕМА БД, ЗВІТИ ТА ML-ПРОГНОЗ ---
  const handleAddCustomField = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API}/tenants/${selectedTenantId}/custom-fields`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ field_key: newField.key, label: newField.label, data_type: newField.type }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.detail || 'Не вдалося додати поле');
    }
    setNewField({ key: '', label: '', type: 'STRING' });
    loadOverview(selectedTenantId);
  };

  const handleRunReport = async () => {
    if (!selectedTenantId || String(selectedTenantId).startsWith('local_tenant_')) return;
    const res = await fetch(`${API}/tenants/${selectedTenantId}/reports/dynamic`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ group_by_field: reportGroupField, auto_promote: true }),
    });
    if (!res.ok) return console.error('Report error:', res.status, await res.text());
    const data = await res.json();
    setAnalytics((p) => ({ ...p, reportResult: data }));
    loadOverview(selectedTenantId);
  };

  const handleAdaptiveTierAction = async (fieldId, action) => {
    const res = await fetch(`${API}/adaptive-storage/fields/${fieldId}/${action}`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.detail || `Не вдалося виконати ${action}`);
    }
    loadOverview(selectedTenantId);
  };

  const handleRunForecast = async () => {
    if (!selectedTenantId || String(selectedTenantId).startsWith('local_tenant_')) return;
    const res = await fetch(`${API}/tenants/${selectedTenantId}/forecast`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ days_history: 180, forecast_horizon: 14, expected_no_show_rate: Number(noShowRate), avg_ticket: 850 }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.detail || 'Не вдалося побудувати прогноз');
    }
    const data = await res.json();
    setAnalytics((p) => ({ ...p, forecastData: data }));
  };
  const baseTabs = [
    { id: 'platform_admin', label: 'Адмін-панель платформи', icon: ShieldAlert },
    { id: 'catalog', label: 'Головна: Вибір закладу', icon: MapPin },
    { id: 'booking', label: isClient ? 'Онлайн-запис та депозит' : '1. Онлайн-запис та депозит', icon: Calendar },
    { id: 'my_bookings', label: 'Мої записи', icon: BookmarkCheck, badge: activeBookingsCount },
    { id: 'team_billing', label: 'Команда, підписка та приватність', icon: Users, badge: ownerPrivacyAlerts.length || null },
    { id: 'schema', label: '2. Адаптивна модель даних (JSONB ↔ Column)', icon: Database },
    { id: 'reports', label: '3. Конструктор звітів (генератор навантаження)', icon: BarChart3 },
    { id: 'forecast', label: '4. Гібридне прогнозування доходу (ML + Календар)', icon: TrendingUp },
  ];

  const visibleTabs = baseTabs.filter((tab) => {
    if (tab.id === 'my_bookings') return true;
    if (tab.id === 'platform_admin') return isPlatformAdmin;
    if (tab.id === 'team_billing') return isTenantOwner;
    if (['schema', 'reports', 'forecast'].includes(tab.id)) {
      return !isClient && (currentUser.allowed_tabs?.includes(tab.id) || isTenantOwner || isPlatformAdmin);
    }
    return currentUser.allowed_tabs?.includes(tab.id);
  });

  const servicesMap = Object.fromEntries((overview?.services || []).map((s) => [String(s.id), s.name]));
  const fieldLabelsMap = {
    ...Object.fromEntries((overview?.custom_fields || []).map((f) => [f.field_key, f.label])),
    car_model: 'Модель авто',
    vin_code: 'Модель авто',
    visit_goal: 'Мета візиту',
    specialist: 'Спеціаліст',
    deposit_plan: 'Розрахунок',
    reminder_rule: 'Нагадування',
    haircut_detail: 'Деталі стрижки',
    custom_request: 'Примітка',
  };

  const cities = ['ALL', ...Array.from(new Set(tenants.map((t) => t.city).filter(Boolean)))];

  const getFieldOptions = (cf) => {
    if (cf.field_key === 'car_model' || cf.field_key === 'vin_code') {
      return CAR_MODELS_BY_BRAND[customValues['car_brand']] || [];
    }
    if (cf.field_key === 'haircut_detail' || cf.field_key === 'drink_preference') {
      const selectedCut = customValues['haircut_type'];
      if (BARBER_STYLES_BY_TYPE[selectedCut]) return BARBER_STYLES_BY_TYPE[selectedCut];
    }
    return cf.enum_options || [];
  };

  const freeSlotsCount = WORK_HOURS.filter((h) => !isSlotOccupied(h)).length;
  const currentGoalObj = STO_VISIT_GOALS.find((g) => g.id === stoGoal) || STO_VISIT_GOALS[0];
  const upcomingDays = getUpcomingDays(7);
  const wizardSteps = [
    { num: 1, title: 'Послуга' },
    { num: 2, title: isAutoService ? 'Майстер' : 'Барбер' },
    { num: 3, title: 'Дата і час' },
    { num: 4, title: 'Деталі і депозит' },
  ];

  const modalPreviewOutcome = confirmCancelModal
    ? buildResolutionOutcome(confirmCancelModal.booking, confirmCancelModal.scenario)
    : null;

  const platformClientsList = [
    { id: 'demo_client', full_name: 'Іван Петренко', email: 'client@demo.ua', phone: '+380 (67) 111-22-33' },
    ...registeredAccounts.filter((a) => a.role === 'CLIENT'),
  ].filter((c) => !deletedAccountIds.includes(`acc_${c.id}`));

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* МОДАЛЬНЕ ВІКНО ПІДТВЕРДЖЕННЯ СКАСУВАННЯ */}
      {confirmCancelModal && modalPreviewOutcome && (
        <div
          onClick={() => !isCancelling && updateUi({ confirmCancelModal: null })}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-rose-50 border-b border-rose-100 px-6 py-4 flex items-center gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl"><AlertTriangle className="w-6 h-6" /></div>
              <div>
                <h3 className="text-base font-bold text-slate-900">{modalPreviewOutcome.title}</h3>
                <p className="text-xs text-slate-500">Цю дію неможливо буде скасувати після підтвердження</p>
              </div>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                {confirmCancelModal.booking.tenant_name && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Заклад:</span>
                    <span className="font-bold text-slate-900">{confirmCancelModal.booking.tenant_name}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Послуга:</span>
                  <span className="font-bold text-slate-900">
                    {confirmCancelModal.booking.service_name || servicesMap[String(confirmCancelModal.booking.service_id)] || 'Послуга закладу'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Дата та час:</span>
                  <span className="font-semibold text-indigo-700">
                    {new Date(confirmCancelModal.booking.start_time).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>

              <div className={`p-3.5 rounded-xl border ${
                ['FREE_CANCEL', 'BUSINESS_CANCEL'].includes(modalPreviewOutcome.code)
                  ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                  : modalPreviewOutcome.code === 'LATE_CANCEL'
                  ? 'bg-amber-50/80 border-amber-200 text-amber-950'
                  : 'bg-rose-50/80 border-rose-200 text-rose-950'
              }`}>
                <div className="font-bold mb-1">{modalPreviewOutcome.badge}</div>
                <p className="leading-relaxed">{modalPreviewOutcome.summaryLine}</p>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button type="button" disabled={isCancelling} onClick={() => updateUi({ confirmCancelModal: null })} className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-semibold transition">
                  Ні, залишити запис
                </button>
                <button type="button" disabled={isCancelling} onClick={executeConfirmedCancellation} className="flex-1 py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 text-white rounded-xl font-bold shadow-sm transition">
                  {isCancelling ? 'Скасування...' : 'Так, відмінити запис'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* HEADER */}
      <header className="bg-slate-900 text-white px-6 py-4 shadow">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div onClick={() => isClient && setActiveTab('catalog')} className={`flex items-center gap-3 ${isClient ? 'cursor-pointer hover:opacity-90' : ''}`}>
            <Layers className="w-7 h-7 text-indigo-400" />
            <div>
              <h1 className="text-lg font-bold tracking-tight">AdaptiveCRM SaaS</h1>
              <p className="text-xs text-slate-400">
                {isClient ? 'Платформа онлайн-запису до автосервісів та барбершопів' : 'Мультиорендна CRM з адаптивною схемою БД та контролем приватності'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => setActiveTab('my_bookings')}
              className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                urgentTwoHourReminders.length > 0
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 animate-pulse'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Bell className="w-3.5 h-3.5 text-amber-400" />
              <span>Мої записи ({activeBookingsCount})</span>
              {urgentTwoHourReminders.length > 0 && (
                <span className="ml-1 px-1.5 bg-amber-400 text-slate-900 rounded-full text-[10px] font-extrabold">За 2 год!</span>
              )}
            </button>

            {isTenantOwner && (
              <button onClick={() => setActiveTab('team_billing')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600/30 border border-indigo-400/50 text-indigo-100 hover:bg-indigo-600/50 transition">
                <Crown className="w-3.5 h-3.5 text-amber-300" />
                <span>Підписка: {currentTenantSub.plan} ({isSubscriptionActive ? 'Активна' : 'Неактивна'})</span>
              </button>
            )}

            {!isClient && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-300">Заклад:</span>
                <select
                  value={selectedTenantId}
                  disabled={!isPlatformAdmin}
                  onChange={(e) => setSelectedTenantId(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-80"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.city})</option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-lg">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <div className="text-xs">
                <div className="font-semibold text-white">{currentUser.full_name}</div>
                <div className="text-indigo-300 font-mono text-[10px]">{currentUser.role}</div>
              </div>
              <button onClick={handleLogout} title="Змінити акаунт / Вийти" className="ml-2 p-1.5 rounded bg-slate-700 hover:bg-rose-600 text-slate-200 hover:text-white transition">
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* СПОВІЩЕННЯ БЕЗПЕКИ ДЛЯ ВЛАСНИКА */}
      {isTenantOwner && ownerPrivacyAlerts.length > 0 && (
        <div className="bg-rose-50 border-b border-rose-200 px-6 py-2.5">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-rose-950">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                <b>Повідомлення безпеки:</b> Адміністратор <b>{ownerPrivacyAlerts[0].viewer_name}</b> переглянув особисті дані вашого бізнесу ({new Date(ownerPrivacyAlerts[0].viewed_at).toLocaleString('uk-UA')}) — <i>{ownerPrivacyAlerts[0].reason}</i>.
              </span>
            </div>
            <button onClick={() => setActiveTab('team_billing')} className="px-2.5 py-1 bg-rose-600 text-white rounded-lg font-semibold hover:bg-rose-700">
              Журнал доступів ({ownerPrivacyAlerts.length})
            </button>
          </div>
        </div>
      )}

      {/* НАГАДУВАННЯ ЗА 2 ГОДИНИ */}
      {(urgentTwoHourReminders.length > 0 || simulatedReminderBooking) && (
        <div className="bg-amber-50 border-b border-amber-300 px-6 py-3">
          <div className="max-w-7xl mx-auto space-y-2">
            {urgentTwoHourReminders.map((rem) => {
              const minsLeft = Math.max(1, Math.round((new Date(rem.start_time).getTime() - nowTs) / 60000));
              return (
                <div key={rem.id} className="flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                  <div className="flex items-center gap-2.5">
                    <span className="p-1.5 bg-amber-400 text-slate-900 rounded-lg"><Bell className="w-4 h-4" /></span>
                    <div>
                      <span className="font-extrabold uppercase tracking-wide text-amber-800 mr-2">Нагадування (за 2 год):</span>
                      Через <b>{formatRemainingTime(minsLeft)}</b> ({new Date(rem.start_time).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}) візит до <b>{rem.tenant_name}</b> — <b>{rem.service_name}</b>.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setActiveTab('my_bookings')} className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-semibold">Переглянути</button>
                    <button onClick={() => updateUi({ dismissedReminderIds: [...dismissedReminderIds, rem.id] })} className="text-amber-700 hover:text-amber-950 font-bold px-1.5">✕</button>
                  </div>
                </div>
              );
            })}

            {simulatedReminderBooking && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-indigo-950 bg-indigo-50 border border-indigo-200 p-2.5 rounded-xl">
                <div className="flex items-center gap-2.5">
                  <span className="p-1.5 bg-indigo-600 text-white rounded-lg"><Bell className="w-4 h-4" /></span>
                  <div>
                    <span className="font-extrabold uppercase tracking-wide text-indigo-700 mr-2">[Симуляція Push/SMS за 2 год]:</span>
                    Через <b>2 год 00 хв</b> ({new Date(simulatedReminderBooking.start_time).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}) чекаємо вас у <b>{simulatedReminderBooking.tenant_name}</b> на <b>«{simulatedReminderBooking.service_name}»</b>.
                  </div>
                </div>
                <button onClick={() => updateUi({ simulatedReminderBooking: null })} className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg font-semibold">Зрозуміло ✓</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* НАВІГАЦІЯ */}
      {visibleTabs.length > 1 && (
        <nav className="bg-white border-b border-slate-200 px-6">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 overflow-x-auto py-2">
            <div className="flex gap-2">
              {visibleTabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap ${
                      activeTab === tab.id ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{tab.label}</span>
                    {typeof tab.badge === 'number' && tab.badge > 0 && (
                      <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${activeTab === tab.id ? 'bg-white text-indigo-700' : 'bg-indigo-100 text-indigo-700'}`}>
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {isClient && hasActiveFilters && (
              <button onClick={() => { resetCatalogFilters(); setActiveTab('catalog'); }} className="flex items-center gap-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 px-3 py-1.5 rounded-lg transition">
                <RotateCcw className="w-3.5 h-3.5" /> Скинути фільтри
              </button>
            )}
          </div>
        </nav>
      )}

      <main className="max-w-7xl w-full mx-auto p-6 flex-1">
        {lastOutcomeBanner && (
          <div className={`mb-5 p-4 rounded-xl border flex items-start justify-between gap-3 shadow-sm ${
            lastOutcomeBanner.code === 'BUSINESS_CANCEL' ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
              : lastOutcomeBanner.code === 'FREE_CANCEL' ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : lastOutcomeBanner.code === 'LATE_CANCEL' ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}>
            <div className="space-y-1 text-xs">
              <div className="font-bold text-sm flex items-center gap-1.5"><ShieldAlert className="w-4 h-4" /> {lastOutcomeBanner.badge}</div>
              <p>{lastOutcomeBanner.message}</p>
            </div>
            <button onClick={() => setLastOutcomeBanner(null)} className="text-xs font-semibold opacity-70 hover:opacity-100">✕</button>
          </div>
        )}

        {/* АДМІН-ПАНЕЛЬ ПЛАТФОРМИ */}
        {activeTab === 'platform_admin' && isPlatformAdmin && (
          <div className="space-y-6">
            <div className="bg-slate-900 text-white p-6 rounded-2xl shadow-sm space-y-2">
              <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
                <ShieldAlert className="w-4 h-4" /> Контур Zero-Trust Privacy & Модерація платформи
              </div>
              <h2 className="text-lg font-bold">Управління бізнесами, клієнтами та контроль доступу до приватних даних</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Ви можете блокувати та видаляти акаунти бізнесів і клієнтів. <b>Особисті та фінансові дані бізнесу зашифровані:</b> для перегляду потрібен дозвіл власника або консенсус <b>6 адміністраторів платформи (6/6)</b>.
              </p>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" /> Зареєстровані бізнеси ({tenants.length})
              </h3>
              <div className="space-y-4">
                {tenants.map((t) => {
                  const isBlocked = blockedAccountIds.includes(`tenant_${t.id}`);
                  const policy = privacyPolicyMap[t.id] || { ownerGranted: false, adminApprovals: [] };
                  const approvalsCount = policy.adminApprovals?.length || 0;
                  const canUnlockPrivate = Boolean(policy.ownerGranted) || approvalsCount >= 6;
                  const isUnlockedNow = Boolean(unlockedPrivateTenantIds[t.id]);
                  const sub = subscriptionsMap[t.id] || { plan: 'PRO', status: 'ACTIVE', price: 1990 };

                  return (
                    <div key={t.id} className={`p-5 rounded-2xl border-2 space-y-4 ${isBlocked ? 'border-rose-300 bg-rose-50/30' : 'border-slate-200 bg-white'}`}>
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-base font-bold text-slate-900">{t.name}</span>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700">
                              Підписка: {sub.plan} ({sub.price} грн/міс)
                            </span>
                            {isBlocked && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-600 text-white">ЗАБЛОКОВАНО</span>}
                          </div>
                          <div className="text-xs text-slate-500">{t.city}, {t.address} • Рейтинг: {t.rating}</div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button type="button" onClick={() => handleToggleBlockEntity(`tenant_${t.id}`)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${isBlocked ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-amber-100 text-amber-900 hover:bg-amber-200'}`}>
                            <Ban className="w-3.5 h-3.5" /> {isBlocked ? 'Розблокувати бізнес' : 'Заблокувати бізнес'}
                          </button>
                          <button type="button" onClick={() => handleDeleteEntity(`tenant_${t.id}`, t.name)} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition">
                            <Trash2 className="w-3.5 h-3.5" /> Видалити бізнес
                          </button>
                        </div>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                            {canUnlockPrivate ? <Unlock className="w-4 h-4 text-emerald-600" /> : <Lock className="w-4 h-4 text-rose-600" />}
                            <span>Особисті та фінансові дані бізнесу:</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className={`px-2 py-0.5 rounded font-semibold ${policy.ownerGranted ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                              Дозвіл власника: {policy.ownerGranted ? 'Надано ✓' : 'Немає'}
                            </span>
                            <span className={`px-2 py-0.5 rounded font-semibold ${approvalsCount >= 6 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                              Підписи адмінів: {approvalsCount} / 6
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {PLATFORM_ADMINS_COUNCIL.map((adm) => {
                            const signed = policy.adminApprovals?.includes(adm);
                            return (
                              <button key={adm} type="button" onClick={() => handleTogglePlatformAdminApproval(t.id, adm)} className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition ${signed ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300 hover:border-indigo-400'}`}>
                                {signed ? '✓ ' : '+ '} {adm.split(' (')[0]}
                              </button>
                            );
                          })}
                        </div>

                        {isUnlockedNow ? (
                          <div className="p-3 bg-white border border-emerald-300 rounded-xl text-xs space-y-1">
                            <div className="font-bold text-emerald-800 flex items-center justify-between">
                              <span>🔓 Приватні дані розблоковано</span>
                              <button onClick={() => updateUi({ unlockedPrivateTenantIds: { ...unlockedPrivateTenantIds, [t.id]: false } })} className="text-slate-500 hover:text-slate-800 underline">Приховати</button>
                            </div>
                            <div><b>Власник:</b> {t.owner_name || 'Олександр Ковальчук'} ({t.owner_email || 'owner@automaster.ua'})</div>
                            <div><b>Персонал у системі:</b> {(businessStaffMap[t.id]?.length || 0) + 2} співробітників</div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                              <EyeOff className="w-3.5 h-3.5" /> [Приватні дані приховані]
                            </span>
                            <button type="button" onClick={() => handleViewPrivateBusinessData(t)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${canUnlockPrivate ? 'bg-indigo-600 hover:bg-indigo-700 text-white' : 'bg-slate-200 text-slate-500 cursor-not-allowed'}`}>
                              <Eye className="w-3.5 h-3.5" />
                              {canUnlockPrivate ? 'Переглянути приватні дані' : 'Потрібен дозвіл власника або 6/6 адмінів'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <h3 className="text-base font-bold text-slate-900">Акаунти клієнтів платформи ({platformClientsList.length})</h3>
              <div className="divide-y divide-slate-100">
                {platformClientsList.map((cl) => {
                  const isBlocked = blockedAccountIds.includes(cl.id);
                  return (
                    <div key={cl.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span>{cl.full_name}</span>
                          {isBlocked && <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px]">ЗАБЛОКОВАНО</span>}
                        </div>
                        <div className="text-slate-500">{cl.email} {cl.phone ? `• ${cl.phone}` : ''}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => handleToggleBlockEntity(cl.id)} className={`px-3 py-1.5 rounded-lg font-semibold ${isBlocked ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-900 hover:bg-amber-200'}`}>
                          {isBlocked ? 'Розблокувати' : 'Заблокувати клієнта'}
                        </button>
                        <button type="button" onClick={() => handleDeleteEntity(`acc_${cl.id}`, cl.full_name)} className="px-3 py-1.5 bg-rose-600 text-white rounded-lg font-semibold hover:bg-rose-700">
                          Видалити
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ВКЛАДКА ВЛАСНИКА БІЗНЕСУ */}
        {activeTab === 'team_billing' && isTenantOwner && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <UserCog className="w-5 h-5 text-indigo-600" /> Персонал вашого бізнесу: {overview?.tenant?.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">Додавання та видалення майстрів і адміністраторів вашого закладу.</p>
              </div>

              <form onSubmit={handleAddStaffMember} className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">+ Додати нового співробітника</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input type="text" required placeholder="Ім'я та прізвище *" value={staffForm.fullName} onChange={(e) => updateStaff({ fullName: e.target.value })} className="border border-slate-300 rounded-lg p-2 text-xs bg-white" />
                  <select value={staffForm.roleType} onChange={(e) => updateStaff({ roleType: e.target.value })} className="border border-slate-300 rounded-lg p-2 text-xs bg-white font-semibold">
                    <option value="MASTER">🔧 / ✂️ Майстер</option>
                    <option value="TENANT_ADMIN">🛡️ Адміністратор закладу</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input type="text" placeholder={staffForm.roleType === 'MASTER' ? 'Спеціалізація' : 'Посада'} value={staffForm.specialty} onChange={(e) => updateStaff({ specialty: e.target.value })} className="border border-slate-300 rounded-lg p-2 text-xs bg-white" />
                  <input type="email" required placeholder="Email для входу *" value={staffForm.email} onChange={(e) => updateStaff({ email: e.target.value })} className="border border-slate-300 rounded-lg p-2 text-xs bg-white" />
                  <input type="password" required placeholder="Пароль *" value={staffForm.password} onChange={(e) => updateStaff({ password: e.target.value })} className="border border-slate-300 rounded-lg p-2 text-xs bg-white" />
                </div>
                <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition">Додати у команду</button>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">Співробітники ({customTeamMembers.length}):</div>
                {customTeamMembers.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3">Додані майстри автоматично з'являться у формі онлайн-запису.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {customTeamMembers.map((m) => (
                      <div key={m.id} className="p-3 flex items-center justify-between gap-3 text-xs bg-white">
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-2">
                            <span>{m.full_name}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${m.role_type === 'TENANT_ADMIN' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}`}>
                              {m.role_type === 'TENANT_ADMIN' ? 'Адміністратор' : 'Майстер'}
                            </span>
                          </div>
                          <div className="text-slate-500 mt-0.5">{m.specialty} • <span className="font-mono">{m.email}</span></div>
                        </div>
                        <button type="button" onClick={() => handleRemoveStaffMember(m.id)} className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-lg font-semibold transition">
                          <Trash2 className="w-3.5 h-3.5" /> Видалити
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><Crown className="w-5 h-5 text-amber-500" /> Підписка бізнесу</h3>
                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${isSubscriptionActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                    {isSubscriptionActive ? 'Активна ✓' : 'Потрібна оплата'}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                  <div>Тариф: <b>{currentTenantSub.plan}</b> ({currentTenantSub.price} грн/міс)</div>
                  <div>Діє до: <b>{new Date(currentTenantSub.paid_until).toLocaleDateString('uk-UA')}</b></div>
                </div>
                <div className="space-y-2">
                  {SUBSCRIPTION_PLANS.map((pl) => (
                    <div key={pl.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{pl.name} — {pl.price} грн/міс</div>
                        <div className="text-[11px] text-slate-500">{pl.desc}</div>
                      </div>
                      <button type="button" onClick={() => handlePayBusinessSubscription(pl)} className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold whitespace-nowrap">
                        Оплатити (+30 дн)
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><Lock className="w-5 h-5 text-indigo-600" /> Приватність даних</h3>
                <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                  <span className="font-semibold text-slate-800">Дозвіл адміну платформи:</span>
                  <button type="button" onClick={handleToggleOwnerGrantToPlatformAdmin} className={`px-3 py-1.5 rounded-lg font-bold transition ${privacyPolicyMap[selectedTenantId]?.ownerGranted ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}`}>
                    {privacyPolicyMap[selectedTenantId]?.ownerGranted ? 'Дозволено ✓' : 'Заборонено'}
                  </button>
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700">Журнал доступів ({ownerPrivacyAlerts.length}):</div>
                  {ownerPrivacyAlerts.length === 0 ? (
                    <p className="text-xs text-slate-400">Переглядів ще не було.</p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {ownerPrivacyAlerts.map((log) => (
                        <div key={log.id} className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-950">
                          <div className="font-bold">👁️ {log.viewer_name}</div>
                          <div>{log.reason}</div>
                          <div className="text-rose-700">{new Date(log.viewed_at).toLocaleString('uk-UA')}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* КАТАЛОГ */}
        {activeTab === 'catalog' && (
          <div className="space-y-6">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Оберіть заклад для запису</h2>
                  <p className="text-xs text-slate-500">Гарантований резерв слоту за депозитом (20%), решта — після послуги</p>
                </div>
                {hasActiveFilters && (
                  <button onClick={resetCatalogFilters} className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-semibold transition">
                    <RotateCcw className="w-3.5 h-3.5" /> Скинути фільтри
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input type="text" placeholder="Пошук за назвою..." value={searchQuery} onChange={(e) => updateFilters({ search: e.target.value })} className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </div>
                <select value={cityFilter} onChange={(e) => updateFilters({ city: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="ALL">📍 Місто: Усі міста України</option>
                  {cities.filter((c) => c !== 'ALL').map((c) => <option key={c} value={c}>📍 {c}</option>)}
                </select>
                <select value={typeFilter} onChange={(e) => updateFilters({ type: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="ALL">🏢 Категорія: Усі заклади</option>
                  <option value="AUTO_SERVICE">🔧 Автосервіс (СТО)</option>
                  <option value="BARBERSHOP">✂️ Барбершоп</option>
                </select>
                <select value={sortBy} onChange={(e) => updateFilters({ sortBy: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="rating_desc">⭐ Найвищий рейтинг</option>
                  <option value="reviews_desc">💬 За популярністю</option>
                  <option value="name_asc">🔤 За назвою (А–Я)</option>
                </select>
              </div>
            </div>

            {filteredTenants.length === 0 ? (
              <div className="bg-white p-12 rounded-xl border border-slate-200 text-center space-y-3">
                <p className="text-slate-600 font-medium">За обраними фільтрами закладів не знайдено</p>
                <button onClick={resetCatalogFilters} className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700">
                  <RotateCcw className="w-4 h-4" /> Показати всі заклади
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {filteredTenants.map((t) => {
                  const isAuto = checkIsAuto(t);
                  return (
                    <div key={t.id} onClick={() => handleOpenTenantBooking(t.id)} className="cursor-pointer bg-white rounded-xl border border-slate-200 p-6 shadow-sm hover:border-indigo-400 hover:shadow-md transition flex flex-col justify-between space-y-4">
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3">
                            <div className={`p-3 rounded-xl ${isAuto ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>
                              {isAuto ? <Wrench className="w-6 h-6" /> : <Scissors className="w-6 h-6" />}
                            </div>
                            <div>
                              <h3 className="text-base font-bold text-slate-900">{t.name}</h3>
                              <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                                <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                                <span className="font-semibold text-slate-700">{t.city}</span>, {t.address}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 bg-amber-50 text-amber-700 px-2.5 py-1 rounded-lg text-xs font-bold">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> {t.rating} ({t.reviews_count})
                          </div>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">{t.description}</p>
                      </div>
                      <button type="button" onClick={(e) => { e.stopPropagation(); handleOpenTenantBooking(t.id); }} className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition">
                        Записатися з гарантією слоту ({t.name}) →
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {/* МОЇ ЗАПИСИ */}
        {activeTab === 'my_bookings' && (
          <div className="space-y-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <BookmarkCheck className="w-5 h-5 text-indigo-600" /> Мої записи та нагадування
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Автоматичне нагадування за <b>2 години</b> до візиту. Безкоштовне скасування — не пізніше ніж за <b>24 години</b>.
                </p>
              </div>
              <button onClick={() => setActiveTab(isClient ? 'catalog' : 'booking')} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold transition">
                + Створити новий запис
              </button>
            </div>

            {allMyBookings.length === 0 ? (
              <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-3">
                <p className="text-slate-600 font-medium">У вас ще немає жодного бронювання</p>
                <button onClick={() => setActiveTab(isClient ? 'catalog' : 'booking')} className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700">
                  Обрати заклад і записатися
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {allMyBookings.map((b) => {
                  const st = STATUS_LABELS[b.status] || { text: b.status, cls: 'bg-slate-100 text-slate-700' };
                  const { total, deposit, remaining } = calcDepositBreakdown(b.total_price);
                  const minsLeft = (new Date(b.start_time).getTime() - nowTs) / 60000;
                  const isActiveBooking = ['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status);
                  const isTwoHourAlert = isActiveBooking && minsLeft > 0 && minsLeft <= REMINDER_WINDOW_MINUTES;
                  const isFreeCancelWindow = minsLeft / 60 >= FREE_CANCEL_HOURS;
                  const outcome = resolutionOutcomes[b.id];
                  const attrs = Object.entries(b.custom_attributes || {}).filter(
                    ([k, v]) => v !== '' && v !== null && !['deposit_plan', 'reminder_rule'].includes(k)
                  );

                  return (
                    <div key={b.id} className={`bg-white rounded-2xl border-2 p-5 shadow-sm flex flex-col justify-between space-y-4 transition ${isTwoHourAlert ? 'border-amber-400 ring-2 ring-amber-100' : isActiveBooking ? 'border-slate-200 hover:border-indigo-300' : 'border-slate-200 opacity-85'}`}>
                      <div className="space-y-3">
                        {isTwoHourAlert && (
                          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex items-center gap-2.5 text-xs text-amber-950">
                            <Bell className="w-4 h-4 text-amber-600 shrink-0 animate-bounce" />
                            <div>
                              <div className="font-bold text-amber-900">Нагадування: візит менш ніж за 2 години!</div>
                              <div>До початку залишилось: <b>{formatRemainingTime(minsLeft)}</b></div>
                            </div>
                          </div>
                        )}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className={`p-2.5 rounded-xl ${b.is_auto ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>
                              {b.is_auto ? <Wrench className="w-5 h-5" /> : <Scissors className="w-5 h-5" />}
                            </div>
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">{b.tenant_name}</h3>
                              <div className="text-xs text-slate-500 flex items-center gap-1"><MapPin className="w-3 h-3 text-indigo-500" /> {b.tenant_city}, {b.tenant_address}</div>
                            </div>
                          </div>
                          <span className={`px-2.5 py-1 rounded-full font-semibold text-[11px] ${st.cls}`}>{st.text}</span>
                        </div>
                        <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-2 text-xs">
                          <div className="flex items-center justify-between"><span className="text-slate-500">Послуга:</span><span className="font-bold text-slate-900">{b.service_name}</span></div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Час:</span>
                            <span className="font-bold text-indigo-700">{new Date(b.start_time).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                          <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
                            <span className="text-slate-600">Депозит: <b>{deposit} грн</b></span>
                            <span className="text-slate-600">На місці: <b>{remaining} грн</b> (разом {total} грн)</span>
                          </div>
                        </div>
                        {attrs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {attrs.map(([k, v]) => (
                              <span key={k} className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] bg-slate-100 text-slate-700">
                                <span className="text-slate-500 mr-1">{fieldLabelsMap[k] || k}:</span><b className="font-medium">{String(v)}</b>
                              </span>
                            ))}
                          </div>
                        )}
                        {outcome && <div className={`p-2.5 rounded-xl text-xs font-medium ${outcome.badgeCls}`}>{outcome.message}</div>}
                      </div>

                      {isActiveBooking && (
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <button type="button" onClick={() => updateUi({ simulatedReminderBooking: b })} className="inline-flex items-center gap-1.5 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-semibold transition">
                            <Bell className="w-3.5 h-3.5" /> Тест нагадування
                          </button>
                          <button type="button" onClick={() => requestCancelConfirmation(b, 'CLIENT_CANCEL')} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 rounded-xl text-xs font-semibold transition">
                            <XCircle className="w-3.5 h-3.5" />
                            {isFreeCancelWindow ? `Відмінити (${deposit} грн)` : `Відмінити (${deposit - Math.round(deposit * 0.5)} грн)`}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ОНЛАЙН-ЗАПИС (4 КРОКИ + РОЗКЛАД) */}
        {activeTab === 'booking' && (!overview ? (
          <div className="text-center py-16 text-slate-500">Завантаження даних закладу...</div>
        ) : (
          <div className="space-y-5">
            {isClient && (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 rounded-xl border border-slate-200 shadow-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <button onClick={() => setActiveTab('catalog')} className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"><ArrowLeft className="w-3.5 h-3.5" /> Усі заклади</button>
                  <span>/</span>
                  <span className="font-bold text-slate-900">{overview.tenant.name}</span>
                  <span className="text-slate-400">({overview.tenant.city}, {overview.tenant.address})</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {tenants.map((t) => (
                    <button key={t.id} type="button" onClick={() => handleOpenTenantBooking(t.id)} className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${String(t.id) === String(selectedTenantId) ? 'bg-indigo-50 border-indigo-400 text-indigo-700 font-semibold' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                      {checkIsAuto(t) ? '🔧' : '✂️'} {t.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* ЛІВА КОЛОНКА: 4-КРОКОВИЙ МАЙСТЕР */}
              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white p-5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300"><Sparkles className="w-3.5 h-3.5" /> Бронювання з гарантією слоту</span>
                    <span className="text-xs bg-white/10 px-2.5 py-0.5 rounded-full text-emerald-300 font-medium">Депозит 20%</span>
                  </div>
                  <h2 className="text-lg font-bold mt-1">{overview.tenant.name}</h2>
                  <p className="text-xs text-slate-300 flex items-center gap-1 mt-0.5"><MapPin className="w-3.5 h-3.5 text-indigo-400" /> {overview.tenant.city}, {overview.tenant.address}</p>
                  <div className="grid grid-cols-4 gap-1.5 mt-4 pt-4 border-t border-white/10">
                    {wizardSteps.map((st) => {
                      const isDone = bookingStep > st.num;
                      const isCurrent = bookingStep === st.num;
                      return (
                        <button key={st.num} type="button" onClick={() => updateBooking({ step: st.num })} className={`text-left p-2 rounded-lg transition ${isCurrent ? 'bg-indigo-600 text-white shadow' : isDone ? 'bg-white/15 text-emerald-200 hover:bg-white/20' : 'bg-white/5 text-slate-400 hover:bg-white/10'}`}>
                          <div className="text-[10px] font-bold flex items-center gap-1">{isDone ? <Check className="w-3 h-3 text-emerald-400" /> : `0${st.num}.`}<span>Крок</span></div>
                          <div className="text-[11px] font-semibold truncate mt-0.5">{st.title}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <form onSubmit={handleCreateBooking} className="p-5 space-y-4">
                  {bookingStep === 1 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">Оберіть послугу</h3><span className="text-xs text-slate-400">{overview.services.length} доступно</span></div>
                      <div className="space-y-2.5">
                        {overview.services.map((s) => {
                          const selected = String(s.id) === String(serviceId);
                          const dep = calcDepositBreakdown(s.base_price);
                          return (
                            <div key={s.id} onClick={() => updateBooking({ serviceId: s.id })} className={`cursor-pointer p-3.5 rounded-xl border-2 transition flex items-center justify-between gap-3 ${selected ? 'border-indigo-600 bg-indigo-50/50 shadow-sm' : 'border-slate-200 hover:border-indigo-300 bg-white'}`}>
                              <div className="space-y-1">
                                <div className="text-sm font-bold text-slate-900">{s.name}</div>
                                <div className="flex items-center gap-2 text-xs text-slate-500">
                                  <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-slate-400" /> {s.duration_minutes} хв</span>
                                  <span>•</span><span className="text-emerald-700 font-semibold">Депозит: {dep.deposit} грн</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-3">
                                <div className="text-right"><div className="text-sm font-extrabold text-slate-900">{s.base_price} грн</div><div className="text-[10px] text-slate-400">загалом</div></div>
                                <div className={`w-6 h-6 rounded-full flex items-center justify-center border ${selected ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 text-transparent'}`}><Check className="w-3.5 h-3.5" /></div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <button type="button" onClick={() => updateBooking({ step: 2 })} className="w-full mt-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-1.5 transition">
                        Далі: обрати {isAutoService ? 'майстра' : 'барбера'} <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {bookingStep === 2 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">Оберіть {isAutoService ? 'майстра СТО' : 'барбера'}</h3>
                        <button type="button" onClick={() => updateBooking({ step: 1 })} className="text-xs text-indigo-600 hover:underline">← Змінити послугу</button>
                      </div>
                      <div className="space-y-2.5">
                        {specialistsList.map((sp) => {
                          const selected = selectedSpecialist === sp.id;
                          return (
                            <div key={sp.id} onClick={() => updateBooking({ specialist: sp.id })} className={`cursor-pointer p-3.5 rounded-xl border-2 transition flex items-center justify-between gap-3 ${selected ? 'border-indigo-600 bg-indigo-50/50 shadow-sm' : 'border-slate-200 hover:border-indigo-300 bg-white'}`}>
                              <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm ${sp.id === 'any' ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'}`}>{sp.id === 'any' ? <UserCheck className="w-5 h-5" /> : sp.name.slice(0, 1)}</div>
                                <div><div className="text-sm font-bold text-slate-900">{sp.name}</div><div className="text-xs text-slate-500">{sp.role}</div></div>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-md"><Star className="w-3 h-3 fill-amber-400 text-amber-400" /> {sp.rating}</span>
                                <div className={`w-5 h-5 rounded-full flex items-center justify-center border ${selected ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300'}`}>{selected && <Check className="w-3 h-3" />}</div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex gap-2 pt-2">
                        <button type="button" onClick={() => updateBooking({ step: 1 })} className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl text-sm font-medium hover:bg-slate-50">Назад</button>
                        <button type="button" onClick={() => updateBooking({ step: 3 })} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-1.5 transition">Далі: дата і час <ChevronRight className="w-4 h-4" /></button>
                      </div>
                    </div>
                  )}

                  {bookingStep === 3 && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">Оберіть дату та час візиту</h3>
                        <input type="date" value={selectedDate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => updateBooking({ date: e.target.value })} className="border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-700" />
                      </div>
                      <div className="grid grid-cols-7 gap-1.5">
                        {upcomingDays.map((d) => {
                          const isDaySelected = selectedDate === d.iso;
                          return (
                            <button key={d.iso} type="button" onClick={() => updateBooking({ date: d.iso })} className={`py-2 px-1 rounded-xl border text-center transition ${isDaySelected ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' : 'bg-white border-slate-200 hover:border-indigo-400 text-slate-700'}`}>
                              <div className={`text-[10px] ${isDaySelected ? 'text-indigo-200' : 'text-slate-400'}`}>{d.dayName}</div>
                              <div className="text-sm font-extrabold mt-0.5">{d.dayNum}</div>
                              <div className={`text-[10px] ${isDaySelected ? 'text-indigo-100' : 'text-slate-500'}`}>{d.month}</div>
                            </button>
                          );
                        })}
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-600">Доступні години ({freeSlotsCount} вільно):</span>
                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Вільно</span>
                            <span className="inline-flex items-center gap-1 text-rose-700 font-medium"><span className="w-2 h-2 rounded-full bg-rose-400" /> Заброньовано</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {WORK_HOURS.map((hour) => {
                            const occupied = isSlotOccupied(hour);
                            const isSelected = selectedSlot === hour && !occupied;
                            return (
                              <button key={hour} type="button" disabled={occupied} onClick={() => updateBooking({ slot: hour })} className={`py-2 px-2 rounded-xl border text-center transition flex flex-col items-center justify-center ${occupied ? 'bg-rose-50/80 border-rose-200 text-rose-400 cursor-not-allowed' : isSelected ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-200' : 'bg-white border-emerald-200 hover:border-indigo-400 hover:bg-indigo-50/40 text-slate-800'}`}>
                                <span className={`text-xs font-bold ${occupied ? 'line-through' : ''}`}>{hour}</span>
                                <span className={`text-[10px] font-medium mt-0.5 ${occupied ? 'text-rose-500' : isSelected ? 'text-indigo-100' : 'text-emerald-600'}`}>{occupied ? 'Зайнято' : isSelected ? 'Обрано ✓' : 'Вільно'}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <button type="button" onClick={() => updateBooking({ step: 2 })} className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl text-sm font-medium hover:bg-slate-50">Назад</button>
                        <button type="button" disabled={!selectedSlot} onClick={() => updateBooking({ step: 4 })} className="flex-1 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-1.5 transition">Далі: деталі і депозит <ChevronRight className="w-4 h-4" /></button>
                      </div>
                    </div>
                  )}

                  {bookingStep === 4 && (
                    <div className="space-y-4">
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between"><span className="text-slate-500">Послуга та час:</span><span className="font-bold text-slate-900">{activeServiceObj?.name} • {selectedDate.split('-').reverse().join('.')} о {selectedSlot}</span></div>
                        <div className="pt-2 border-t border-slate-200 space-y-1.5">
                          <div className="flex items-center justify-between bg-indigo-50 border border-indigo-200 px-2.5 py-2 rounded-lg">
                            <div><div className="font-bold text-indigo-950">💳 Депозит зараз (20%)</div><div className="text-[10px] text-indigo-700">Фіксує обраний слот за вами</div></div>
                            <span className="text-base font-extrabold text-indigo-700">{pricePlan.deposit} грн</span>
                          </div>
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white border border-slate-200">
                            <span className="text-slate-600 font-medium">🏢 Доплата на місці:</span><span className="font-bold text-slate-900">{pricePlan.remaining} грн</span>
                          </div>
                        </div>
                      </div>

                      {isAutoService && (
                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                          <label className="block text-xs font-bold text-slate-700">Що саме потрібно зробити з авто?</label>
                          <div className="flex flex-wrap gap-1.5">
                            {STO_VISIT_GOALS.map((goal) => (
                              <button key={goal.id} type="button" onClick={() => updateBooking({ stoGoal: goal.id })} className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition ${stoGoal === goal.id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-300 hover:border-indigo-400'}`}>
                                {goal.id}
                              </button>
                            ))}
                          </div>
                          <textarea rows={2} value={stoGoalDetails} onChange={(e) => updateBooking({ stoGoalDetails: e.target.value })} required={stoGoal === 'Інше'} placeholder={currentGoalObj.placeholder} className="w-full border border-slate-300 rounded-lg p-2 text-xs bg-white" />
                        </div>
                      )}

                      {overview.custom_fields.length > 0 && (
                        <div className="space-y-2.5">
                          {overview.custom_fields.map((cf) => {
                            const isModelField = cf.field_key === 'car_model' || cf.field_key === 'vin_code';
                            const label = cf.field_key === 'drink_preference' ? 'Уточнення стилю / побажання' : cf.label;
                            const options = getFieldOptions(cf);
                            const isManualInput = Boolean(customInputModes[cf.field_key]);
                            const needsParentFirst = isModelField && !customValues['car_brand'] && !customInputModes['car_brand'];

                            return (
                              <div key={cf.id}>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="block text-xs font-medium text-slate-700">{label} {cf.is_required && <span className="text-rose-500">*</span>}</label>
                                  {options.length > 0 && (
                                    <button type="button" onClick={() => updateBooking({ customInputModes: { ...customInputModes, [cf.field_key]: !isManualInput }, customValues: { ...customValues, [cf.field_key]: '' } })} className="text-[11px] font-medium text-indigo-600 hover:underline">
                                      {isManualInput ? 'Обрати зі списку' : '+ Вписати свій варіант'}
                                    </button>
                                  )}
                                </div>
                                {isManualInput || options.length === 0 ? (
                                  <input type={cf.data_type === 'NUMBER' && !isModelField ? 'number' : 'text'} required={cf.is_required} placeholder={isModelField ? 'Впишіть модель авто...' : 'Впишіть свій варіант...'} value={customValues[cf.field_key] || ''} onChange={(e) => updateBooking({ customValues: { ...customValues, [cf.field_key]: e.target.value } })} className="w-full border border-slate-300 rounded-lg p-2 text-sm" />
                                ) : (
                                  <select required={cf.is_required} disabled={needsParentFirst} value={customValues[cf.field_key] || ''} onChange={(e) => {
                                    if (e.target.value === '__CUSTOM__') {
                                      return updateBooking({ customInputModes: { ...customInputModes, [cf.field_key]: true }, customValues: { ...customValues, [cf.field_key]: '' } });
                                    }
                                    const nextVals = { ...customValues, [cf.field_key]: e.target.value };
                                    if (cf.field_key === 'car_brand') nextVals['car_model'] = '';
                                    if (cf.field_key === 'haircut_type') nextVals['drink_preference'] = '';
                                    updateBooking({ customValues: nextVals });
                                  }} className="w-full border border-slate-300 rounded-lg p-2 text-sm disabled:bg-slate-100">
                                    <option value="">{needsParentFirst ? '-- Спочатку оберіть марку авто --' : '-- Оберіть зі списку --'}</option>
                                    {options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                    <option value="__CUSTOM__">✏️ Вписати свій варіант</option>
                                  </select>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Спосіб оплати депозиту</label>
                        <select value={provider} onChange={(e) => updateBooking({ provider: e.target.value })} className="w-full border border-slate-300 rounded-lg p-2 text-xs bg-white">
                          <option value="LIQPAY">LiqPay (ПриватБанк / Apple Pay / Google Pay)</option>
                          <option value="WAYFORPAY">WayForPay (Картка будь-якого банку)</option>
                        </select>
                      </div>

                      <div className="flex gap-2 pt-1">
                        <button type="button" onClick={() => updateBooking({ step: 3 })} className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl text-sm font-medium hover:bg-slate-50">Назад</button>
                        <button type="submit" className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-sm shadow-sm transition">Сплатити депозит {pricePlan.deposit} грн</button>
                      </div>
                    </div>
                  )}

                  {createdPayment && (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs space-y-2">
                      <div className="font-bold text-emerald-800 flex items-center gap-1.5"><CreditCard className="w-4 h-4" /> Слот зарезервовано! ({createdPayment.payment.provider})</div>
                      <div>Депозит: <b>{createdPayment.depositAmount} грн</b> ({createdPayment.payment.status === 'PAID' ? 'Сплачено ✅' : 'Очікує'}) • На місці: <b>{createdPayment.remainingAmount} грн</b></div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {createdPayment.payment.status !== 'PAID' && (
                          <button type="button" onClick={() => handleSimulatePay(createdPayment.booking.id)} className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2 px-3 rounded-lg font-semibold transition">Підтвердити оплату</button>
                        )}
                        <button type="button" onClick={() => setActiveTab('my_bookings')} className="px-3 py-2 bg-white border border-emerald-300 text-emerald-800 rounded-lg font-semibold hover:bg-emerald-100">Мої записи →</button>
                      </div>
                    </div>
                  )}
                </form>
              </div>

              {/* ПРАВА КОЛОНКА: РОЗКЛАД */}
              <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-base font-bold flex items-center gap-2 text-slate-800"><Clock className="w-5 h-5 text-indigo-600" /> {isClient ? 'Розклад закладу' : `Журнал записів (${overview.recent_bookings.length})`}</h2>
                  </div>
                  <button onClick={() => setActiveTab('my_bookings')} className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-semibold transition">Мої записи ({activeBookingsCount}) →</button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="p-3 font-semibold">Дата та час</th>
                        <th className="p-3 font-semibold">Послуга</th>
                        <th className="p-3 font-semibold">Деталі</th>
                        <th className="p-3 font-semibold">Фінанси</th>
                        <th className="p-3 font-semibold">Статус</th>
                        <th className="p-3 font-semibold">Дії</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.recent_bookings.slice(0, 12).map((b) => {
                        const st = STATUS_LABELS[b.status] || { text: b.status, cls: 'bg-slate-100 text-slate-700' };
                        const attrs = Object.entries(b.custom_attributes || {}).filter(([k, v]) => v !== '' && v !== null && !['deposit_plan', 'reminder_rule'].includes(k));
                        const { total, deposit, remaining } = calcDepositBreakdown(b.total_price);
                        const isFreeCancelWindow = (new Date(b.start_time).getTime() - nowTs) / 3600000 >= FREE_CANCEL_HOURS;
                        const outcome = resolutionOutcomes[b.id];
                        const isActiveBooking = ['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status);

                        return (
                          <tr key={b.id} className="hover:bg-slate-50/70 transition">
                            <td className="p-3 whitespace-nowrap font-medium text-slate-800">
                              <div>{new Date(b.start_time).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                              {isActiveBooking && <div className={`text-[10px] mt-0.5 font-medium ${isFreeCancelWindow ? 'text-emerald-600' : 'text-amber-600'}`}>{isFreeCancelWindow ? '✓ Безкошт. скасув.' : '⚠ <24 год'}</div>}
                            </td>
                            <td className="p-3 font-semibold text-slate-800">{servicesMap[String(b.service_id)] || 'Послуга'}</td>
                            <td className="p-3">
                              {attrs.length === 0 ? <span className="text-slate-400">—</span> : (
                                <div className="flex flex-wrap gap-1">
                                  {attrs.map(([k, v]) => <span key={k} className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 text-slate-700">{fieldLabelsMap[k] || k}: <b>{String(v)}</b></span>)}
                                </div>
                              )}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              <div className="font-bold text-slate-900">{total} грн</div>
                              <div className="text-[10px] text-indigo-700 font-semibold">Деп: {deposit}</div>
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              <span className={`px-2.5 py-1 rounded-full font-semibold text-[11px] ${st.cls}`}>{st.text}</span>
                              {outcome && <div className={`mt-1 px-2 py-0.5 rounded text-[10px] font-semibold ${outcome.badgeCls}`}>{outcome.badge}</div>}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              <div className="flex flex-col gap-1.5">
                                {canManageStatus && b.status === 'PENDING_PAYMENT' && <button onClick={() => handleStatusChange(b.id, 'CONFIRMED')} className="inline-flex items-center justify-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-700 font-medium"><CheckCircle2 className="w-3 h-3" /> Підтвердити</button>}
                                {canManageStatus && b.status === 'CONFIRMED' && <button onClick={() => handleStatusChange(b.id, 'IN_PROGRESS')} className="px-2.5 py-1 bg-sky-600 text-white rounded-md hover:bg-sky-700 font-medium">В роботу</button>}
                                {canManageStatus && b.status === 'IN_PROGRESS' && <button onClick={() => handleStatusChange(b.id, 'COMPLETED')} className="px-2.5 py-1 bg-emerald-600 text-white rounded-md hover:bg-emerald-700 font-medium">Завершити (+{remaining})</button>}
                                {isActiveBooking && <button onClick={() => requestCancelConfirmation(b, 'CLIENT_CANCEL')} className="inline-flex items-center justify-center gap-1 px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-300 rounded hover:bg-rose-50 hover:text-rose-700 font-medium"><XCircle className="w-3 h-3" /> Скасувати</button>}
                                {canManageStatus && isActiveBooking && (
                                  <div className="flex gap-1">
                                    <button onClick={() => requestCancelConfirmation(b, 'NO_SHOW')} className="px-2 py-1 bg-rose-100 text-rose-800 rounded text-[11px] font-semibold">Неявка</button>
                                    <button onClick={() => requestCancelConfirmation(b, 'BUSINESS_CANCEL')} className="px-2 py-1 bg-indigo-100 text-indigo-800 rounded text-[11px] font-semibold">Вина</button>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ))}

        {/* АДАПТИВНА МОДЕЛЬ ДАНИХ */}
        {activeTab === 'schema' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form onSubmit={handleAddCustomField} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-2"><Plus className="w-4 h-4 text-indigo-600" /> Додати поле в модель тенанта</h3>
                <input placeholder="Ключ поля (напр. car_color)" value={newField.key} onChange={(e) => setNewField((p) => ({ ...p, key: e.target.value }))} className="w-full border rounded-lg p-2 text-sm" required />
                <input placeholder="Назва в інтерфейсі" value={newField.label} onChange={(e) => setNewField((p) => ({ ...p, label: e.target.value }))} className="w-full border rounded-lg p-2 text-sm" required />
                <select value={newField.type} onChange={(e) => setNewField((p) => ({ ...p, type: e.target.value }))} className="w-full border rounded-lg p-2 text-sm">
                  <option value="STRING">STRING (Текст)</option>
                  <option value="NUMBER">NUMBER (Число)</option>
                  <option value="ENUM">ENUM (Список)</option>
                  <option value="BOOLEAN">BOOLEAN (Так/Ні)</option>
                </select>
                <button className="w-full bg-slate-900 text-white py-2 rounded-lg text-sm font-medium">Створити поле (старт у JSONB)</button>
              </form>

              <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-slate-200">
                <h3 className="font-bold text-sm mb-3">Телеметрія полів (Поріг промоції = 50 запитів)</h3>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-600">
                    <tr><th className="p-2.5">Поле</th><th className="p-2.5">Рівень</th><th className="p-2.5">Колонка</th><th className="p-2.5">Запитів (24h)</th><th className="p-2.5">Сер. час</th><th className="p-2.5">Дії</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {overview.custom_fields.map((cf) => (
                      <tr key={cf.id}>
                        <td className="p-2.5"><div className="font-bold">{cf.label}</div><div className="text-slate-400 font-mono">{cf.field_key} ({cf.data_type})</div></td>
                        <td className="p-2.5">
                          {cf.storage_tier === 'INDEXED_COLUMN'
                            ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold"><Flame className="w-3 h-3" /> INDEXED_COLUMN</span>
                            : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-semibold"><Snowflake className="w-3 h-3" /> JSONB</span>}
                        </td>
                        <td className="p-2.5 font-mono text-[11px]">{cf.physical_column_name || '—'}</td>
                        <td className="p-2.5 font-bold">{cf.total_reads_24h} / 50</td>
                        <td className="p-2.5">{cf.avg_query_ms} мс</td>
                        <td className="p-2.5">
                          {cf.storage_tier === 'JSONB'
                            ? <button onClick={() => handleAdaptiveTierAction(cf.id, 'promote')} className="px-2.5 py-1 bg-indigo-600 text-white rounded hover:bg-indigo-700">Promote → Col</button>
                            : <button onClick={() => handleAdaptiveTierAction(cf.id, 'demote')} className="px-2.5 py-1 bg-slate-200 text-slate-800 rounded hover:bg-slate-300">Cool → JSONB</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <h3 className="font-bold text-sm mb-3">Журнал фонових Zero-Downtime DDL міграцій</h3>
              {overview.migration_logs.length === 0 ? (
                <p className="text-xs text-slate-500">Міграцій ще не відбувалося.</p>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100"><tr><th className="p-2">Напрямок</th><th className="p-2">Колонка БД</th><th className="p-2">Рядків</th><th className="p-2">Тривалість</th><th className="p-2">Час</th></tr></thead>
                  <tbody className="divide-y">
                    {overview.migration_logs.map((log) => (
                      <tr key={log.id}>
                        <td className="p-2 font-bold text-indigo-700">{log.direction}</td>
                        <td className="p-2 font-mono">{log.physical_column_name}</td>
                        <td className="p-2">{log.rows_backfilled}</td>
                        <td className="p-2 font-semibold">{log.duration_ms} мс</td>
                        <td className="p-2">{new Date(log.created_at).toLocaleString('uk-UA')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* КОНСТРУКТОР ЗВІТІВ */}
        {activeTab === 'reports' && overview && (
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-5">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Групувати дохід за кастомним полем:</label>
                <select value={reportGroupField} onChange={(e) => setAnalytics((p) => ({ ...p, reportGroupField: e.target.value }))} className="border rounded-lg p-2 text-sm min-w-[240px]">
                  {overview.custom_fields.map((cf) => <option key={cf.id} value={cf.field_key}>{cf.label} ({cf.field_key}) — [{cf.storage_tier}]</option>)}
                </select>
              </div>
              <button onClick={handleRunReport} className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-lg text-sm font-semibold flex items-center gap-2"><BarChart3 className="w-4 h-4" /> Побудувати звіт</button>
            </div>

            {reportResult && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-4 p-3 bg-slate-100 rounded-lg text-xs">
                  <div>Джерело SQL: <b className="text-indigo-700">{reportResult.storage_engine_used}</b></div>
                  <div>Час: <b>{reportResult.execution_time_ms} мс</b></div>
                  {reportResult.adaptive_telemetry?.group_by && (
                    <div>
                      Запитів (24h): <b>{reportResult.adaptive_telemetry.group_by.total_reads_24h} / 50</b>
                      {reportResult.adaptive_telemetry.group_by.promoted && <span className="ml-2 px-2 py-0.5 bg-rose-600 text-white rounded font-bold">ПІДВИЩЕНО ДО INDEXED_COLUMN!</span>}
                    </div>
                  )}
                </div>
                <table className="w-full text-sm text-left border">
                  <thead className="bg-slate-50"><tr><th className="p-3">Значення ({reportResult.group_by_field})</th><th className="p-3">Записів</th><th className="p-3">Дохід</th><th className="p-3">Сер. чек</th></tr></thead>
                  <tbody className="divide-y">
                    {(reportResult.rows || []).map((r, i) => (
                      <tr key={i}><td className="p-3 font-bold">{r.dimension}</td><td className="p-3">{r.booking_count}</td><td className="p-3 text-emerald-700 font-bold">{Number(r.total_revenue || 0).toFixed(2)} грн</td><td className="p-3">{Number(r.avg_ticket || 0).toFixed(2)} грн</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ML-ПРОГНОЗУВАННЯ ДОХОДУ */}
        {activeTab === 'forecast' && (
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-xl border border-slate-200 flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold">Гібридна модель прогнозування доходу на 14 днів</h2>
                <p className="text-xs text-slate-500 font-mono">Прогноз = Підтверджені_записи × (1 − p_неявки) + GradientBoosting(день_тижня, сезонність, свята)</p>
              </div>
              <div className="flex items-end gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Очікувана частка неявок</label>
                  <input type="number" step="0.01" min="0" max="0.5" value={noShowRate} onChange={(e) => setAnalytics((p) => ({ ...p, noShowRate: e.target.value }))} className="border rounded-lg p-2 text-sm w-36" />
                </div>
                <button onClick={handleRunForecast} className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-lg text-sm font-semibold">Розрахувати прогноз</button>
              </div>
            </div>

            {forecastData && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-white p-4 rounded-xl border border-slate-200"><div className="text-xs text-slate-500">Baseline 1: «Як минулого тижня»</div><div className="text-2xl font-bold text-slate-700 mt-1">MAPE: {forecastData.metrics_mape_percent.naive_last_week_mape}%</div></div>
                  <div className="bg-white p-4 rounded-xl border border-slate-200"><div className="text-xs text-slate-500">Baseline 2: Чистий ML-ряд</div><div className="text-2xl font-bold text-amber-600 mt-1">MAPE: {forecastData.metrics_mape_percent.pure_time_series_gbr_mape}%</div></div>
                  <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-200">
                    <div className="text-xs text-indigo-700 font-semibold">Гібридна модель (Календар + ML)</div>
                    <div className="text-2xl font-bold text-indigo-700 mt-1">MAPE: {forecastData.metrics_mape_percent.hybrid_calendar_ml_mape}%</div>
                    <div className="text-xs text-emerald-700 font-semibold mt-1">Точніше на {forecastData.metrics_mape_percent.improvement_over_pure_ts_pct_pts} в.п.</div>
                  </div>
                </div>
                <div className="bg-white p-6 rounded-xl border border-slate-200 overflow-x-auto">
                  <h3 className="font-bold text-sm mb-3">Деталізація на 14 днів (Разом: {forecastData.total_forecasted_revenue} грн)</h3>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100"><tr><th className="p-2">Дата</th><th className="p-2">Підтверджені</th><th className="p-2">ML-дозапис</th><th className="p-2 text-indigo-700">Гібридний</th><th className="p-2">Чистий ML</th><th className="p-2">Факт</th></tr></thead>
                    <tbody className="divide-y">
                      {forecastData.daily_forecast.map((d) => (
                        <tr key={d.date}>
                          <td className="p-2 font-medium">{d.date} ({d.day_name})</td>
                          <td className="p-2">{d.confirmed_net_of_noshow} грн</td>
                          <td className="p-2">{d.predicted_unbooked_ml} грн</td>
                          <td className="p-2 font-bold text-indigo-700">{d.hybrid_forecast} грн</td>
                          <td className="p-2 text-slate-500">{d.pure_ts_forecast} грн</td>
                          <td className="p-2 font-semibold">{d.actual_realized} грн</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}