import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  Building2,
  Database,
  HardDriveDownload,
  Kanban,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Plus,
  Receipt,
  Sun,
  X,
} from 'lucide-react';
import {
  COMPANY_STATUS_OPTIONS,
  DEFAULT_COMPANY_CONFIG,
  type BonusTicketState,
  type CobranzaEvent,
  type CobranzaResetItem,
  type CobranzaResetRecord,
  type Company,
  type CompanyActivityRecord,
  type CompanyConfig,
  type CompanyStatus,
  type FidelizacionRecord,
  type MarketingEspecial,
  type MarketingLog,
  type MarketingReelSorteo,
  type MetaReport,
  type PaymentRecord,
  type PaymentStatus,
  type PlanTask,
  type TeamMember,
  type ViewId,
  type WeeklyTask,
} from './types';
import { CURRENT_PERIOD, SEED_DATA } from './data/seedData';
import { daysOverdue, formatPeriodLabel, sanitizeFirestoreId } from './utils/calculations';
import {
  auth,
  clearWorkspaceCollectionsInFirestore,
  deleteEntityInFirestore,
  ensureUserWorkspace,
  pushStateToFirestore,
  saveWorkspaceCalendarConfig,
  saveWorkspaceConfig,
  signInWithGoogleTeam,
  signOutTeam,
  subscribeWorkspace,
  syncUniversalImportToFirestore,
  upsertEntityInFirestore,
  type WorkspaceCollectionName,
  type WorkspaceEntity,
} from './lib/firebase';
import type { UniversalImportCommitPayload } from './types/importer';
import {
  normalizeCalendarConfig,
  normalizeTaskCalendarLink,
  type GoogleCalendarConfig,
  type TaskCalendarLink,
} from './types/calendar';
import {
  getCurrentArgentinaDateParts,
  getPopupAlertsForMember,
  normalizeRecurringAlert,
  type RecurringAlert,
} from './types/alerts';
import { PinGate } from './components/PinGate';
import { CompanyModal } from './components/CompanyModal';
import { ExecutiveReportModal } from './components/ExecutiveReportModal';
import { MonthlyAlertsPopupModal } from './components/MonthlyAlertsPopupModal';
import { BackupMigrationModal } from './components/BackupMigrationModal';
import {
  applyRestoredSystemSettings,
  type BackupSystemSettings,
} from './utils/backupHelpers';
import { DashboardView } from './views/DashboardView';
import { PlanificacionView } from './views/PlanificacionView';
import { AlertasView } from './views/AlertasView';
import { EmpresasView } from './views/EmpresasView';
import { CobranzasView } from './views/CobranzasView';
import { MarketingView } from './views/MarketingView';
import { DatosCloudView } from './views/DatosCloudView';
import { ConfiguracionView } from './views/ConfiguracionView';
import { normalizePlanTask } from './utils/planHelpers';
import { useTheme } from './context/ThemeContext';

const STORAGE_KEY = 'bonusticket_hub_state_v1';
const LEGACY_SYNCRO_KEY = 'syncro_b2b_state_v1';
const AUTO_RESET_MONTH_KEY = 'bonusticket_cobranza_last_month_v1';
const PROD_CLEAN_LOCAL_KEY = 'bonusticket_prod_clean_v1';
const PROD_CLEAN_CLOUD_KEY = 'bonusticket_prod_clean_cloud_v1';

const NAV_ITEMS: Array<{
  id: ViewId;
  label: string;
  sector: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Panel General', sector: 'Resumen General', icon: LayoutDashboard },
  { id: 'planificacion', label: 'Planificación semanal', sector: 'Tareas del equipo', icon: Kanban },
  { id: 'alertas', label: 'Alertas', sector: 'Tareas mensuales', icon: Bell },
  { id: 'empresas', label: 'Empresas', sector: 'Cartera y Propuestas', icon: Building2 },
  { id: 'cobranzas', label: 'Cobranzas', sector: 'Facturación y Pagos', icon: Receipt },
  { id: 'marketing', label: 'Marketing', sector: 'Meta CSV y Bitácora', icon: Megaphone },
  { id: 'datos', label: 'Datos y Cloud', sector: 'Excel y Firebase', icon: Database },
];

const ALLOWED_VIEWS_BY_MEMBER: Record<TeamMember, ViewId[]> = {
  Ramiro: ['dashboard', 'planificacion', 'alertas', 'empresas', 'cobranzas', 'marketing', 'datos'],
  Miguel: ['empresas', 'planificacion', 'alertas', 'datos'],
  Nahuel: ['cobranzas', 'planificacion', 'alertas', 'datos'],
  Marketing: ['marketing', 'planificacion', 'alertas', 'datos'],
};

const AREA_LABEL_BY_MEMBER: Record<TeamMember, string> = {
  Ramiro: 'Panel General',
  Miguel: 'Empresas',
  Nahuel: 'Cobranzas',
  Marketing: 'Marketing',
};

function darkenHex(hex: string, factor = 0.85): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#C91D1A';
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function hexToSoftRgba(hex: string, alpha = 0.12): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(229, 36, 33, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function loadInitialState(): BonusTicketState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_SYNCRO_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<BonusTicketState>) : null;
    const mergedConfig = parsed?.config
      ? { ...DEFAULT_COMPANY_CONFIG, ...parsed.config }
      : SEED_DATA.config;
    if (mergedConfig.brandName === 'Syncro') {
      mergedConfig.brandName = 'Bonus Ticket';
    }
    const preservedCalendarConfig = normalizeCalendarConfig(parsed?.calendarConfig);

    // One-time production cleanup: wipe all demo/test records while preserving brand & Google Calendar config
    if (!localStorage.getItem(PROD_CLEAN_LOCAL_KEY)) {
      const cleanState: BonusTicketState = {
        ...SEED_DATA,
        config: mergedConfig,
        calendarConfig: preservedCalendarConfig,
      };
      try {
        localStorage.removeItem(LEGACY_SYNCRO_KEY);
        localStorage.removeItem(AUTO_RESET_MONTH_KEY);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cleanState));
        localStorage.setItem(PROD_CLEAN_LOCAL_KEY, 'done');
      } catch {
        // Ignore storage errors
      }
      return cleanState;
    }

    if (!parsed || !Array.isArray(parsed.companies)) {
      return {
        ...SEED_DATA,
        config: mergedConfig,
        calendarConfig: preservedCalendarConfig,
      };
    }

    return {
      config: mergedConfig,
      calendarConfig: preservedCalendarConfig,
      calendarLinks: Array.isArray(parsed.calendarLinks)
        ? parsed.calendarLinks
            .map((l) => normalizeTaskCalendarLink(l))
            .filter((l): l is TaskCalendarLink => Boolean(l))
        : [],
      companies: parsed.companies,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      planTasks: Array.isArray(parsed.planTasks)
        ? parsed.planTasks.map((t) => normalizePlanTask(t))
        : [],
      payments: Array.isArray(parsed.payments) ? parsed.payments : [],
      metaReports: Array.isArray(parsed.metaReports) ? parsed.metaReports : [],
      marketingLogs: Array.isArray(parsed.marketingLogs) ? parsed.marketingLogs : [],
      marketingEspeciales: Array.isArray(parsed.marketingEspeciales)
        ? parsed.marketingEspeciales
        : [],
      marketingReelsSorteos: Array.isArray(parsed.marketingReelsSorteos)
        ? parsed.marketingReelsSorteos
        : [],
      fidelizaciones: Array.isArray(parsed.fidelizaciones) ? parsed.fidelizaciones : [],
      companyActivities: Array.isArray(parsed.companyActivities) ? parsed.companyActivities : [],
      cobranzaEvents: Array.isArray(parsed.cobranzaEvents) ? parsed.cobranzaEvents : [],
      cobranzaResets: Array.isArray(parsed.cobranzaResets) ? parsed.cobranzaResets : [],
      recurringAlerts: Array.isArray(parsed.recurringAlerts)
        ? parsed.recurringAlerts
            .map((a) => normalizeRecurringAlert(a))
            .filter((a): a is RecurringAlert => Boolean(a))
        : [],
    };
  } catch {
    return SEED_DATA;
  }
}

export default function App() {
  const { isDark, setTheme, toggleTheme } = useTheme();
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [unlockedMember, setUnlockedMember] = useState<TeamMember | null>(null);

  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [activePeriod, setActivePeriod] = useState<string>(CURRENT_PERIOD);
  const [state, setState] = useState<BonusTicketState>(loadInitialState);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals
  const [newCompanyModal, setNewCompanyModal] = useState<{
    open: boolean;
    defaultStatus: CompanyStatus;
  }>({ open: false, defaultStatus: 'Prospecto' });
  const [reportModalState, setReportModalState] = useState<{
    open: boolean;
    dateFrom: string;
    dateTo: string;
  }>({ open: false, dateFrom: '2026-11-01', dateTo: '2026-11-30' });
  const [backupModalOpen, setBackupModalOpen] = useState(false);

  // Google Maps Quota Banner
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  // Firebase Auth & Live Sync
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudSyncActive, setCloudSyncActive] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState('');

  // Automatic start-of-month reset notice
  const [autoResetNotice, setAutoResetNotice] = useState('');

  // Startup recurring monthly alerts pop-up state
  const [startupPopupDismissed, setStartupPopupDismissed] = useState(false);
  const [startupPopupManual, setStartupPopupManual] = useState(false);
  const [alertDateKey, setAlertDateKey] = useState(() => getCurrentArgentinaDateParts().ymd);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextYmd = getCurrentArgentinaDateParts().ymd;
      setAlertDateKey((prev) => (prev === nextYmd ? prev : nextYmd));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const popupAlertItems = useMemo(() => {
    if (!unlockedMember) return [];
    return getPopupAlertsForMember(
      state.recurringAlerts || [],
      unlockedMember,
      getCurrentArgentinaDateParts()
    );
  }, [state.recurringAlerts, unlockedMember, alertDateKey]);

  const showStartupAlertsPopup = Boolean(
    unlockedMember &&
      (startupPopupManual || (!startupPopupDismissed && popupAlertItems.length > 0))
  );

  const activeConfig = state.config || DEFAULT_COMPANY_CONFIG;
  const brandName =
    activeConfig.brandName && activeConfig.brandName !== 'Syncro'
      ? activeConfig.brandName
      : 'Bonus Ticket';

  // Sync dynamic primary brand CSS variables & browser title
  useEffect(() => {
    const primary = activeConfig.primaryColor || '#E52421';
    document.documentElement.style.setProperty('--brand-primary', primary);
    document.documentElement.style.setProperty('--brand-primary-hover', darkenHex(primary, 0.85));
    document.documentElement.style.setProperty('--brand-primary-soft', hexToSoftRgba(primary, 0.12));
    document.title = `${brandName} — ${activeConfig.brandSubtitle || 'Gestión Operativa B2B'}`;
  }, [activeConfig.primaryColor, brandName, activeConfig.brandSubtitle]);

  // Persist local state automatically
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  // Automatic Start-of-Month Reset for Cobranzas
  useEffect(() => {
    const checkMonthlyAutoReset = () => {
      const now = new Date();
      const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      let lastMonth: string | null = null;
      try {
        lastMonth = localStorage.getItem(AUTO_RESET_MONTH_KEY);
      } catch {
        return;
      }

      if (!lastMonth) {
        try {
          localStorage.setItem(AUTO_RESET_MONTH_KEY, currentMonth);
        } catch {
          // Ignore storage error
        }
        return;
      }

      if (currentMonth <= lastMonth) return;

      try {
        localStorage.setItem(AUTO_RESET_MONTH_KEY, currentMonth);
      } catch {
        // Ignore storage error
      }

      const closingPeriod = lastMonth;
      const fechaIso = now.toISOString().slice(0, 10);
      const horaStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      setState((prev) => {
        const activeCos = prev.companies.filter((c) => c.estado === 'Activa');
        const items: CobranzaResetItem[] = activeCos.map((company) => {
          const payment = prev.payments.find(
            (p) => p.empresaId === company.id && p.periodo === closingPeriod
          );
          const isFacturada = Boolean(payment && (payment.facturada || payment.montoFacturado > 0));
          const facturado = isFacturada ? payment?.montoFacturado ?? 0 : 0;
          const cobrado = payment?.montoCobrado ?? 0;
          const retenciones = payment?.retenciones ?? 0;
          const saldo = Math.max(0, facturado - cobrado - retenciones);
          const fechaPrevista = payment?.fechaVencimiento || `${closingPeriod}-20`;
          let estado: PaymentStatus = 'Pendiente';
          if (facturado > 0 && saldo <= 0) estado = 'Al día';
          else if (cobrado + retenciones > 0 && saldo > 0) estado = 'Parcial';
          else if (saldo > 0 && daysOverdue(fechaPrevista) > 0) estado = 'Vencida';

          return {
            paymentId: payment?.id || '',
            empresaId: company.id,
            empresaNombre: company.nombre,
            cuit: company.cuit || '',
            empleados: company.empleados,
            precioIndividual: company.precioIndividual,
            montoFacturado: facturado,
            montoCobrado: cobrado,
            retenciones,
            saldoPendiente: saldo,
            estado,
            fechaPago: payment?.fechaPago || '',
            fechaVencimiento: fechaPrevista,
            numeroFactura: payment?.numeroFactura || '',
            medioPago: payment?.medioPago || 'Transferencia Bancaria',
            observaciones: payment?.observaciones || '',
            marcadoFacturar: Boolean(payment?.marcadoFacturar),
            facturada: isFacturada,
            fechaFacturacion: payment?.fechaFacturacion || '',
            loteId: payment?.loteId || '',
          };
        });

        const snapshot: CobranzaResetRecord = {
          id: sanitizeFirestoreId('rst'),
          periodo: closingPeriod,
          fecha: fechaIso,
          hora: horaStr,
          motivo: `Reseteo automático de inicio de mes (${formatPeriodLabel(closingPeriod)} → ${formatPeriodLabel(currentMonth)})`,
          totalClientes: items.length,
          totalFacturado: items.reduce((s, i) => s + i.montoFacturado, 0),
          totalCobrado: items.reduce((s, i) => s + i.montoCobrado, 0),
          totalRetenciones: items.reduce((s, i) => s + i.retenciones, 0),
          totalSaldoPendiente: items.reduce((s, i) => s + i.saldoPendiente, 0),
          pagadas: items.filter((i) => i.estado === 'Al día').length,
          parciales: items.filter((i) => i.estado === 'Parcial').length,
          vencidas: items.filter((i) => i.estado === 'Vencida').length,
          items,
        };

        const existingNewMonthIds = new Set(
          prev.payments.filter((p) => p.periodo === currentMonth).map((p) => p.empresaId)
        );
        const newMonthPayments: PaymentRecord[] = activeCos
          .filter((c) => !existingNewMonthIds.has(c.id))
          .map((c) => ({
            id: sanitizeFirestoreId('pay'),
            empresaId: c.id,
            periodo: currentMonth,
            montoFacturado: 0,
            montoCobrado: 0,
            retenciones: 0,
            estado: 'Pendiente' as PaymentStatus,
            fechaPago: '',
            fechaVencimiento: `${currentMonth}-20`,
            numeroFactura: '',
            medioPago: 'Transferencia Bancaria',
            observaciones: '',
            marcadoFacturar: false,
            facturada: false,
            fechaFacturacion: '',
            loteId: '',
          }));

        if (firebaseUser && cloudSyncActive) {
          void upsertEntityInFirestore(firebaseUser, 'cobranzaResets', snapshot.id, snapshot).catch(
            (err) => console.error('Error sincronizando reseteo automático:', err)
          );
          newMonthPayments.forEach((p) => {
            void upsertEntityInFirestore(firebaseUser, 'payments', p.id, p).catch((err) =>
              console.error('Error sincronizando período inicializado:', err)
            );
          });
        }

        return {
          ...prev,
          payments: [...newMonthPayments, ...prev.payments],
          cobranzaResets: [snapshot, ...(prev.cobranzaResets || [])],
        };
      });

      setActivePeriod(currentMonth);
      setAutoResetNotice(
        `Inicio de mes automático: ${formatPeriodLabel(closingPeriod)} se archivó en Historial reseteos y ${formatPeriodLabel(currentMonth)} comenzó en $0.`
      );
    };

    checkMonthlyAutoReset();
    const timer = window.setInterval(checkMonthlyAutoReset, 60_000);
    return () => window.clearInterval(timer);
  }, [firebaseUser, cloudSyncActive]);

  // Listen for Google Maps Platform quota events
  useEffect(() => {
    const handler = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Listen for Firebase Auth state & attach Firestore real-time sync when signed in
  useEffect(() => {
    let unsubWorkspace: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (unsubWorkspace) {
        unsubWorkspace();
        unsubWorkspace = null;
      }
      if (!user) {
        setCloudSyncActive(false);
        return;
      }
      try {
        await ensureUserWorkspace(user);
        if (!localStorage.getItem(PROD_CLEAN_CLOUD_KEY)) {
          await clearWorkspaceCollectionsInFirestore(user);
          try {
            localStorage.setItem(PROD_CLEAN_CLOUD_KEY, 'done');
          } catch {
            // Ignore storage errors
          }
        }
        setCloudSyncActive(true);
        setCloudError('');
        unsubWorkspace = subscribeWorkspace(user, {
          onConfig: (config) => {
            if (config) {
              setState((prev) => ({
                ...prev,
                config: { ...DEFAULT_COMPANY_CONFIG, ...config },
              }));
            }
          },
          onCalendarConfig: (calendarConfig) => {
            if (calendarConfig) {
              setState((prev) => ({
                ...prev,
                calendarConfig: normalizeCalendarConfig(calendarConfig),
              }));
            }
          },
          onCompanies: (companies) => {
            if (companies.length > 0) setState((prev) => ({ ...prev, companies }));
          },
          onTasks: (tasks) => {
            if (tasks.length > 0) setState((prev) => ({ ...prev, tasks }));
          },
          onPlanTasks: (planTasks) => {
            if (planTasks.length > 0) {
              setState((prev) => ({
                ...prev,
                planTasks: planTasks.map((t) => normalizePlanTask(t)),
              }));
            }
          },
          onPayments: (payments) => {
            if (payments.length > 0) setState((prev) => ({ ...prev, payments }));
          },
          onMetaReports: (metaReports) => {
            if (metaReports.length > 0) setState((prev) => ({ ...prev, metaReports }));
          },
          onMarketingLogs: (marketingLogs) => {
            if (marketingLogs.length > 0) setState((prev) => ({ ...prev, marketingLogs }));
          },
          onMarketingEspeciales: (marketingEspeciales) => {
            if (marketingEspeciales.length > 0) {
              setState((prev) => ({ ...prev, marketingEspeciales }));
            }
          },
          onMarketingReelsSorteos: (marketingReelsSorteos) => {
            if (marketingReelsSorteos.length > 0) {
              setState((prev) => ({ ...prev, marketingReelsSorteos }));
            }
          },
          onFidelizaciones: (fidelizaciones) => {
            if (fidelizaciones.length > 0) setState((prev) => ({ ...prev, fidelizaciones }));
          },
          onCompanyActivities: (companyActivities) => {
            if (companyActivities.length > 0) {
              setState((prev) => ({ ...prev, companyActivities }));
            }
          },
          onCobranzaEvents: (cobranzaEvents) => {
            if (cobranzaEvents.length > 0) {
              setState((prev) => ({ ...prev, cobranzaEvents }));
            }
          },
          onCobranzaResets: (cobranzaResets) => {
            if (cobranzaResets.length > 0) {
              setState((prev) => ({ ...prev, cobranzaResets }));
            }
          },
          onCalendarLinks: (calendarLinks) => {
            setState((prev) => ({ ...prev, calendarLinks }));
          },
          onRecurringAlerts: (recurringAlerts) => {
            setState((prev) => ({ ...prev, recurringAlerts }));
          },
        });
      } catch (err: unknown) {
        setCloudSyncActive(false);
        setCloudError(err instanceof Error ? err.message : 'No se pudo conectar a Firestore.');
      }
    });

    return () => {
      unsubAuth();
      if (unsubWorkspace) unsubWorkspace();
    };
  }, []);

  const syncUpsert = (col: WorkspaceCollectionName, item: WorkspaceEntity) => {
    if (firebaseUser && cloudSyncActive) {
      void upsertEntityInFirestore(firebaseUser, col, item.id, item).catch((err) => {
        console.error('Error sincronizando en Firestore:', err);
      });
    }
  };

  const syncDelete = (col: WorkspaceCollectionName, id: string) => {
    if (firebaseUser && cloudSyncActive) {
      void deleteEntityInFirestore(firebaseUser, col, id).catch((err) => {
        console.error('Error eliminando en Firestore:', err);
      });
    }
  };

  // Handlers
  const handleUnlock = (member: TeamMember) => {
    setUnlockedMember(member);
    setStartupPopupDismissed(false);
    setStartupPopupManual(false);
    if (member === 'Miguel') setActiveView('empresas');
    else if (member === 'Nahuel') setActiveView('cobranzas');
    else if (member === 'Marketing') setActiveView('marketing');
    else setActiveView('dashboard');
  };

  const handleLock = () => {
    const tokenToRevoke = authToken;
    setUnlockedMember(null);
    setAuthToken(null);
    setMobileMenuOpen(false);
    setStartupPopupDismissed(false);
    setStartupPopupManual(false);
    if (tokenToRevoke) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {
        // Ignore network errors on logout
      });
    }
  };

  const handleUpdateConfig = (nextConfig: CompanyConfig) => {
    setState((prev) => ({ ...prev, config: nextConfig }));
    if (firebaseUser && cloudSyncActive) {
      void saveWorkspaceConfig(firebaseUser, nextConfig).catch((err) => {
        console.error('Error guardando configuración en Firestore:', err);
      });
    }
  };

  const handleUpdateCalendarConfig = (nextCalendarConfig: GoogleCalendarConfig) => {
    const normalized = normalizeCalendarConfig({
      ...nextCalendarConfig,
      updatedAt: new Date().toISOString(),
    });
    setState((prev) => ({ ...prev, calendarConfig: normalized }));
    if (firebaseUser && cloudSyncActive) {
      void saveWorkspaceCalendarConfig(firebaseUser, normalized).catch((err) => {
        console.error('Error guardando configuración de Google Calendar en Firestore:', err);
      });
    }
  };

  const getCompanyStatusLabel = (status: CompanyStatus) =>
    COMPANY_STATUS_OPTIONS.find((opt) => opt.value === status)?.label ?? status;

  const handleAddCompanyActivity = (activity: CompanyActivityRecord) => {
    setState((prev) => ({
      ...prev,
      companyActivities: [activity, ...(prev.companyActivities || [])],
    }));
    syncUpsert('companyActivities', activity);
  };

  const handleAddCompany = (company: Company) => {
    const activity: CompanyActivityRecord = {
      id: sanitizeFirestoreId('act'),
      empresaId: company.id,
      empresaNombre: company.nombre,
      tipo: 'Creación',
      fecha: new Date().toISOString().slice(0, 10),
      detalle: `Cliente creado en ${getCompanyStatusLabel(company.estado)} (${company.localidad}, ${company.empleados} unidades).`,
      estadoNuevo: company.estado,
    };
    setState((prev) => ({
      ...prev,
      companies: [company, ...prev.companies],
      companyActivities: [activity, ...(prev.companyActivities || [])],
    }));
    syncUpsert('companies', company);
    syncUpsert('companyActivities', activity);
  };

  const handleUpdateCompany = (company: Company) => {
    setState((prev) => ({
      ...prev,
      companies: prev.companies.map((c) => (c.id === company.id ? company : c)),
    }));
    syncUpsert('companies', company);
  };

  const handleDeleteCompany = (companyId: string) => {
    const target = state.companies.find((c) => c.id === companyId);
    const activity: CompanyActivityRecord | null = target
      ? {
          id: sanitizeFirestoreId('act'),
          empresaId: target.id,
          empresaNombre: target.nombre,
          tipo: 'Eliminación',
          fecha: new Date().toISOString().slice(0, 10),
          detalle: `Cliente eliminado del sistema (estaba en ${getCompanyStatusLabel(target.estado)}).`,
          estadoAnterior: target.estado,
        }
      : null;

    setState((prev) => ({
      ...prev,
      companies: prev.companies.filter((c) => c.id !== companyId),
      companyActivities: activity
        ? [activity, ...(prev.companyActivities || [])]
        : prev.companyActivities || [],
    }));
    syncDelete('companies', companyId);
    if (activity) syncUpsert('companyActivities', activity);
  };

  const handleAddTask = (task: WeeklyTask) => {
    setState((prev) => ({ ...prev, tasks: [task, ...prev.tasks] }));
    syncUpsert('tasks', task);
  };

  const handleUpdateTask = (task: WeeklyTask) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === task.id ? task : t)),
    }));
    syncUpsert('tasks', task);
  };

  const handleDeleteTask = (taskId: string) => {
    setState((prev) => ({ ...prev, tasks: prev.tasks.filter((t) => t.id !== taskId) }));
    syncDelete('tasks', taskId);
  };

  const handleAddPlanTask = (task: PlanTask) => {
    setState((prev) => ({ ...prev, planTasks: [task, ...prev.planTasks] }));
    syncUpsert('planTasks', task);
  };

  const handleUpdatePlanTask = (task: PlanTask) => {
    setState((prev) => ({
      ...prev,
      planTasks: prev.planTasks.map((t) => (t.id === task.id ? task : t)),
    }));
    syncUpsert('planTasks', task);
  };

  const handleDeletePlanTask = (taskId: string) => {
    const hadCalendarLink = (state.calendarLinks || []).some((l) => l.planTaskId === taskId);
    setState((prev) => ({
      ...prev,
      planTasks: prev.planTasks.filter((t) => t.id !== taskId),
      calendarLinks: (prev.calendarLinks || []).filter((l) => l.planTaskId !== taskId),
    }));
    syncDelete('planTasks', taskId);
    if (hadCalendarLink) {
      syncDelete('calendarLinks', taskId);
    }
  };

  const handleUpsertCalendarLink = (link: TaskCalendarLink) => {
    const normalized = normalizeTaskCalendarLink(link);
    if (!normalized) return;
    setState((prev) => {
      const current = prev.calendarLinks || [];
      const exists = current.some((l) => l.planTaskId === normalized.planTaskId);
      return {
        ...prev,
        calendarLinks: exists
          ? current.map((l) => (l.planTaskId === normalized.planTaskId ? normalized : l))
          : [normalized, ...current],
      };
    });
    syncUpsert('calendarLinks', normalized);
  };

  const handleDeleteCalendarLink = (planTaskId: string) => {
    setState((prev) => ({
      ...prev,
      calendarLinks: (prev.calendarLinks || []).filter((l) => l.planTaskId !== planTaskId),
    }));
    syncDelete('calendarLinks', planTaskId);
  };

  const handleSavePayment = (payment: PaymentRecord) => {
    setState((prev) => {
      const exists = prev.payments.some((p) => p.id === payment.id);
      return {
        ...prev,
        payments: exists
          ? prev.payments.map((p) => (p.id === payment.id ? payment : p))
          : [payment, ...prev.payments],
      };
    });
    syncUpsert('payments', payment);
  };

  const handleDeletePayment = (paymentId: string) => {
    setState((prev) => ({
      ...prev,
      payments: prev.payments.filter((p) => p.id !== paymentId),
    }));
    syncDelete('payments', paymentId);
  };

  const handleAddCobranzaEvent = (event: CobranzaEvent) => {
    setState((prev) => ({
      ...prev,
      cobranzaEvents: [event, ...(prev.cobranzaEvents || [])],
    }));
    syncUpsert('cobranzaEvents', event);
  };

  const handleUpdateCobranzaEvent = (event: CobranzaEvent) => {
    setState((prev) => ({
      ...prev,
      cobranzaEvents: (prev.cobranzaEvents || []).map((ev) =>
        ev.id === event.id ? event : ev
      ),
    }));
    syncUpsert('cobranzaEvents', event);
  };

  const handleDeleteCobranzaEvent = (eventId: string) => {
    setState((prev) => ({
      ...prev,
      cobranzaEvents: (prev.cobranzaEvents || []).filter((ev) => ev.id !== eventId),
    }));
    syncDelete('cobranzaEvents', eventId);
  };

  const handleAddCobranzaReset = (record: CobranzaResetRecord) => {
    setState((prev) => ({
      ...prev,
      cobranzaResets: [record, ...(prev.cobranzaResets || [])],
    }));
    syncUpsert('cobranzaResets', record);
  };

  const handleDeleteCobranzaReset = (resetId: string) => {
    setState((prev) => ({
      ...prev,
      cobranzaResets: (prev.cobranzaResets || []).filter((r) => r.id !== resetId),
    }));
    syncDelete('cobranzaResets', resetId);
  };

  const handleAddMetaReport = (report: MetaReport) => {
    setState((prev) => ({ ...prev, metaReports: [report, ...prev.metaReports] }));
    syncUpsert('metaReports', report);
  };

  const handleDeleteMetaReport = (id: string) => {
    setState((prev) => ({
      ...prev,
      metaReports: prev.metaReports.filter((r) => r.id !== id),
    }));
    syncDelete('metaReports', id);
  };

  const handleSaveMarketingLog = (log: MarketingLog) => {
    setState((prev) => {
      const exists = prev.marketingLogs.some((l) => l.id === log.id);
      return {
        ...prev,
        marketingLogs: exists
          ? prev.marketingLogs.map((l) => (l.id === log.id ? log : l))
          : [log, ...prev.marketingLogs],
      };
    });
    syncUpsert('marketingLogs', log);
  };

  const handleDeleteMarketingLog = (id: string) => {
    setState((prev) => ({
      ...prev,
      marketingLogs: prev.marketingLogs.filter((l) => l.id !== id),
    }));
    syncDelete('marketingLogs', id);
  };

  const handleSaveMarketingEspecial = (item: MarketingEspecial) => {
    setState((prev) => {
      const current = prev.marketingEspeciales || [];
      const exists = current.some((e) => e.id === item.id);
      return {
        ...prev,
        marketingEspeciales: exists
          ? current.map((e) => (e.id === item.id ? item : e))
          : [item, ...current],
      };
    });
    syncUpsert('marketingEspeciales', item);
  };

  const handleDeleteMarketingEspecial = (id: string) => {
    setState((prev) => ({
      ...prev,
      marketingEspeciales: (prev.marketingEspeciales || []).filter((e) => e.id !== id),
    }));
    syncDelete('marketingEspeciales', id);
  };

  const handleAddMarketingReelSorteo = (item: MarketingReelSorteo) => {
    setState((prev) => ({
      ...prev,
      marketingReelsSorteos: [item, ...(prev.marketingReelsSorteos || [])],
    }));
    syncUpsert('marketingReelsSorteos', item);
  };

  const handleDeleteMarketingReelSorteo = (id: string) => {
    setState((prev) => ({
      ...prev,
      marketingReelsSorteos: (prev.marketingReelsSorteos || []).filter((r) => r.id !== id),
    }));
    syncDelete('marketingReelsSorteos', id);
  };

  const handleAddFidelizacion = (item: FidelizacionRecord) => {
    setState((prev) => ({
      ...prev,
      fidelizaciones: [item, ...(prev.fidelizaciones || [])],
    }));
    syncUpsert('fidelizaciones', item);
  };

  const handleDeleteFidelizacion = (id: string) => {
    setState((prev) => ({
      ...prev,
      fidelizaciones: (prev.fidelizaciones || []).filter((f) => f.id !== id),
    }));
    syncDelete('fidelizaciones', id);
  };

  const handleSaveRecurringAlert = (alert: RecurringAlert) => {
    const normalized = normalizeRecurringAlert(alert);
    if (!normalized) return;
    setState((prev) => {
      const current = prev.recurringAlerts || [];
      const exists = current.some((a) => a.id === normalized.id);
      return {
        ...prev,
        recurringAlerts: exists
          ? current.map((a) => (a.id === normalized.id ? normalized : a))
          : [normalized, ...current],
      };
    });
    syncUpsert('recurringAlerts', normalized);
  };

  const handleDeleteRecurringAlert = (alertId: string) => {
    setState((prev) => ({
      ...prev,
      recurringAlerts: (prev.recurringAlerts || []).filter((a) => a.id !== alertId),
    }));
    syncDelete('recurringAlerts', alertId);
  };

  const handleCompleteAlertThisMonth = (alert: RecurringAlert) => {
    if (!unlockedMember) return;
    const period = getCurrentArgentinaDateParts().period;
    handleSaveRecurringAlert({
      ...alert,
      lastCompletedPeriod: period,
      lastCompletedBy: unlockedMember,
      lastCompletedAt: new Date().toISOString(),
    });
  };

  const handleSignInGoogle = async () => {
    setCloudBusy(true);
    setCloudError('');
    try {
      const user = await signInWithGoogleTeam();
      await pushStateToFirestore(user, state);
    } catch (err: unknown) {
      setCloudError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSignOutGoogle = async () => {
    setCloudBusy(true);
    try {
      await signOutTeam();
    } finally {
      setCloudBusy(false);
    }
  };

  const handlePushLocalToCloud = async () => {
    if (!firebaseUser) return;
    setCloudBusy(true);
    setCloudError('');
    try {
      await pushStateToFirestore(firebaseUser, state);
    } catch (err: unknown) {
      setCloudError(err instanceof Error ? err.message : 'Error subiendo datos a Firestore.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleRestoreBackup = async (
    nextState: BonusTicketState,
    options: {
      syncToCloud: boolean;
      exactMirror: boolean;
      systemSettings: BackupSystemSettings | null;
    }
  ) => {
    setState(nextState);
    if (options.systemSettings) {
      applyRestoredSystemSettings(options.systemSettings);
      if (
        options.systemSettings.activePeriod &&
        /^\d{4}-\d{2}$/.test(options.systemSettings.activePeriod)
      ) {
        setActivePeriod(options.systemSettings.activePeriod);
      }
      if (
        options.systemSettings.themeMode === 'dark' ||
        options.systemSettings.themeMode === 'light'
      ) {
        setTheme(options.systemSettings.themeMode);
      }
    }
    if (options.syncToCloud && firebaseUser && cloudSyncActive) {
      await pushStateToFirestore(firebaseUser, nextState, {
        exactMirror: options.exactMirror,
      });
    }
  };

  const handleCommitUniversalImport = async (
    payload: UniversalImportCommitPayload
  ): Promise<{ syncedToCloud: boolean; cloudError?: string }> => {
    const mergeCollection = <T extends { id: string }>(
      prevItems: T[],
      created: T[],
      updated: T[]
    ): T[] => {
      if (created.length === 0 && updated.length === 0) return prevItems;
      const updatedMap = new Map(updated.map((u) => [u.id, u]));
      const nextExisting = prevItems.map((item) => updatedMap.get(item.id) ?? item);
      const existingIds = new Set(nextExisting.map((item) => item.id));
      const uniqueCreated = created.filter((c) => !existingIds.has(c.id));
      return [...uniqueCreated, ...nextExisting];
    };

    setState((prev) => ({
      ...prev,
      companies: mergeCollection(prev.companies, payload.companies.created, payload.companies.updated),
      payments: mergeCollection(prev.payments, payload.payments.created, payload.payments.updated),
      companyActivities: mergeCollection(
        prev.companyActivities || [],
        payload.companyActivities.created,
        payload.companyActivities.updated
      ),
      fidelizaciones: mergeCollection(
        prev.fidelizaciones || [],
        payload.fidelizaciones.created,
        payload.fidelizaciones.updated
      ),
      planTasks: mergeCollection(
        prev.planTasks || [],
        payload.planTasks.created.map((t) => normalizePlanTask(t)),
        payload.planTasks.updated.map((t) => normalizePlanTask(t))
      ),
      cobranzaEvents: mergeCollection(
        prev.cobranzaEvents || [],
        payload.cobranzaEvents.created,
        payload.cobranzaEvents.updated
      ),
    }));

    if (firebaseUser && cloudSyncActive) {
      try {
        await syncUniversalImportToFirestore(firebaseUser, payload);
        return { syncedToCloud: true };
      } catch (err: unknown) {
        return {
          syncedToCloud: false,
          cloudError:
            err instanceof Error ? err.message : 'No se pudieron sincronizar algunos registros.',
        };
      }
    }

    return { syncedToCloud: false };
  };

  if (!authToken || !unlockedMember) {
    return (
      <>
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm flex items-center justify-center gap-3 sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
            <button
              type="button"
              onClick={() => setMapsQuotaExceeded(false)}
              aria-label="Cerrar aviso"
              className="p-1 text-amber-800 hover:text-amber-950 rounded shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <PinGate
          config={activeConfig}
          onAuthenticated={(token, member) => {
            setAuthToken(token);
            handleUnlock(member);
          }}
        />
      </>
    );
  }

  const allowedViews = ALLOWED_VIEWS_BY_MEMBER[unlockedMember];
  const canAccessView = (view: ViewId) => allowedViews.includes(view);
  const visibleNavItems = NAV_ITEMS.filter((item) => allowedViews.includes(item.id));
  const effectiveView: ViewId = canAccessView(activeView) ? activeView : allowedViews[0];
  const currentNav = visibleNavItems.find((n) => n.id === effectiveView) || visibleNavItems[0];
  const currentAreaLabel = AREA_LABEL_BY_MEMBER[unlockedMember];
  const handleNavigate = (view: ViewId) => {
    if (canAccessView(view)) {
      setActiveView(view);
    }
  };

  const BrandLogo = () => (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-full overflow-hidden flex items-center justify-center shrink-0">
        <img
          src="/assets/aistudio/Logo_bt_3bfe4e47.png"
          alt="Bonus Ticket"
          className="w-full h-full object-contain"
        />
      </div>
      <span className="font-bold text-lg tracking-tight text-white whitespace-nowrap truncate">
        {brandName}
      </span>
    </div>
  );

  return (
    <div className="min-h-screen bg-white dark:bg-[#0B0B0F] text-[#101014] dark:text-[#F3F4F6] flex flex-col">
      {/* Required Google Maps Platform Demo Quota Banner */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 px-4 py-2.5 text-xs md:text-sm flex items-center justify-center gap-3 sticky top-0 z-50 shadow-sm no-print">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 dark:text-amber-100 hover:text-amber-800 dark:hover:text-white"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            aria-label="Cerrar aviso"
            className="p-1 text-amber-800 dark:text-amber-300 hover:text-amber-950 dark:hover:text-white rounded shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Deep Black #101014 Sidebar */}
        <aside className="hidden lg:flex lg:w-[268px] bg-[#101014] border-r border-white/10 text-white flex-col justify-between shrink-0 no-print">
          <div>
            <div className="px-5 py-6 border-b border-white/10">
              <BrandLogo />
            </div>

            <nav className="p-3.5 space-y-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = effectiveView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full text-left px-3.5 py-3 rounded-xl transition-colors flex items-center gap-3 cursor-pointer ${
                      isActive
                        ? 'text-white shadow-sm'
                        : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                    }`}
                    style={isActive ? { backgroundColor: 'var(--brand-primary)' } : undefined}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold leading-tight truncate">
                        {item.label}
                      </div>
                      <div
                        className={`text-[11px] truncate mt-0.5 ${
                          isActive ? 'text-white/85' : 'text-neutral-500'
                        }`}
                      >
                        {item.sector}
                      </div>
                    </div>
                    {item.id === 'alertas' && popupAlertItems.length > 0 && (
                      <span
                        className={`px-1.5 py-0.5 text-[11px] font-bold rounded-md tabular-nums shrink-0 ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-[#E52421] text-white'
                        }`}
                      >
                        {popupAlertItems.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="p-4 border-t border-white/10 space-y-3">
            <div className="px-3 py-2 bg-white/10 border border-white/15 rounded-lg">
              <div className="text-[10px] uppercase tracking-wider text-neutral-400">
                Área activa
              </div>
              <div className="text-xs font-semibold text-white mt-0.5 truncate">
                {currentAreaLabel}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLock}
              className="w-full py-2 px-3 text-xs text-neutral-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Volver al inicio</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-72 bg-[#101014] text-white flex flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between gap-2 pb-4 mb-4 border-b border-white/10">
                  <BrandLogo />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-1.5 text-neutral-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <nav className="space-y-1">
                  {visibleNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = effectiveView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          handleNavigate(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-3 ${
                          isActive ? 'text-white' : 'text-neutral-300'
                        }`}
                        style={isActive ? { backgroundColor: 'var(--brand-primary)' } : undefined}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="text-sm font-semibold flex-1">{item.label}</span>
                        {item.id === 'alertas' && popupAlertItems.length > 0 && (
                          <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-md bg-[#E52421] text-white tabular-nums">
                            {popupAlertItems.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="pt-4 border-t border-white/10 space-y-2.5">
                <div className="px-3 py-2 bg-white/10 border border-white/15 rounded-lg">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">
                    Área activa
                  </div>
                  <div className="text-xs font-semibold text-white mt-0.5 truncate">
                    {currentAreaLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLock}
                  className="w-full py-2 text-xs text-neutral-300 hover:text-white flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Volver al inicio</span>
                </button>
              </div>
            </div>
            <div className="flex-1 bg-black/55" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        {/* Main Workspace Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Clean Top Bar */}
          <header className="bg-white dark:bg-[#101218] border-b border-neutral-200 dark:border-[#232734] px-5 lg:px-8 h-16 flex items-center justify-between gap-4 shrink-0 no-print">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú"
                className="lg:hidden p-2 -ml-2 text-[#101014] dark:text-[#F3F4F6] rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm truncate">
                <span className="font-semibold text-neutral-400 dark:text-neutral-500 hidden sm:inline whitespace-nowrap">
                  {brandName}
                </span>
                <span className="text-neutral-300 dark:text-neutral-600 hidden sm:inline">/</span>
                <span className="font-bold text-[#101014] dark:text-[#F3F4F6] truncate">
                  {currentNav.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 lg:gap-4 text-xs text-neutral-600 dark:text-neutral-400 shrink-0">
              <div className="hidden md:flex items-center gap-2">
                <span>Área activa:</span>
                <span className="px-2.5 py-1.5 bg-[#F5F6F8] dark:bg-[#191C26] border border-[#E2E6EC] dark:border-[#2B3040] rounded-md font-semibold text-[#101014] dark:text-[#F3F4F6] text-xs">
                  {currentAreaLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                title="Backup de seguridad y migración de datos"
                aria-label="Backup y migración de datos"
                className="px-2.5 py-1.5 rounded-lg border border-[#E2E6EC] dark:border-[#2B3040] bg-[#F5F6F8] dark:bg-[#191C26] text-[#101014] dark:text-[#F3F4F6] hover:border-[#101014] dark:hover:border-neutral-400 transition-colors flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <HardDriveDownload className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Backup</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-pressed={isDark}
                aria-label={isDark ? 'Cambiar a modo día' : 'Cambiar a modo noche'}
                className="px-2.5 py-1.5 rounded-lg border border-[#E2E6EC] dark:border-[#2B3040] bg-[#F5F6F8] dark:bg-[#191C26] text-[#101014] dark:text-[#F3F4F6] hover:border-[#101014] dark:hover:border-neutral-400 transition-colors flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {isDark ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-[#101014] shrink-0" />
                )}
                <span className="hidden sm:inline">{isDark ? 'Modo día' : 'Modo noche'}</span>
              </button>

              {canAccessView('empresas') && (
                <button
                  type="button"
                  onClick={() => setNewCompanyModal({ open: true, defaultStatus: 'Prospecto' })}
                  className="px-4 py-2 bg-[#E52421] hover:bg-[#C91D1A] text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Nueva Empresa</span>
                </button>
              )}
            </div>
          </header>

          {/* Main Content Container */}
          <main className="flex-1 p-5 lg:p-8 max-w-[1440px] w-full mx-auto">
            {effectiveView === 'dashboard' && canAccessView('dashboard') && (
              <DashboardView
                state={state}
                activePeriod={activePeriod}
                onChangePeriod={setActivePeriod}
                onOpenExecutiveReport={(from, to) =>
                  setReportModalState({
                    open: true,
                    dateFrom: from || '2026-11-01',
                    dateTo: to || '2026-11-30',
                  })
                }
                onNavigate={handleNavigate}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
              />
            )}

            {effectiveView === 'planificacion' && canAccessView('planificacion') && (
              <PlanificacionView
                planTasks={state.planTasks}
                companies={state.companies}
                activeMember={unlockedMember}
                authToken={authToken}
                calendarConfig={normalizeCalendarConfig(state.calendarConfig)}
                calendarLinks={state.calendarLinks || []}
                onUpsertCalendarLink={handleUpsertCalendarLink}
                onDeleteCalendarLink={handleDeleteCalendarLink}
                onOpenCalendarSettings={() => handleNavigate('datos')}
                onAddPlanTask={handleAddPlanTask}
                onUpdatePlanTask={handleUpdatePlanTask}
                onDeletePlanTask={handleDeletePlanTask}
              />
            )}

            {effectiveView === 'alertas' && canAccessView('alertas') && (
              <AlertasView
                alerts={state.recurringAlerts || []}
                activeMember={unlockedMember}
                onSaveAlert={handleSaveRecurringAlert}
                onDeleteAlert={handleDeleteRecurringAlert}
                onOpenStartupPopup={() => setStartupPopupManual(true)}
              />
            )}

            {effectiveView === 'empresas' && canAccessView('empresas') && (
              <EmpresasView
                companies={state.companies}
                config={activeConfig}
                fidelizaciones={state.fidelizaciones || []}
                companyActivities={state.companyActivities || []}
                onUpdateCompany={handleUpdateCompany}
                onDeleteCompany={handleDeleteCompany}
                onOpenNewCompany={(defaultStatus) =>
                  setNewCompanyModal({ open: true, defaultStatus })
                }
                onAddPlanTask={handleAddPlanTask}
                onAddFidelizacion={handleAddFidelizacion}
                onDeleteFidelizacion={handleDeleteFidelizacion}
                onAddCompanyActivity={handleAddCompanyActivity}
              />
            )}

            {effectiveView === 'cobranzas' && canAccessView('cobranzas') && (
              <CobranzasView
                companies={state.companies}
                payments={state.payments}
                cobranzaEvents={state.cobranzaEvents || []}
                cobranzaResets={state.cobranzaResets || []}
                fullState={state}
                activePeriod={activePeriod}
                autoResetNotice={autoResetNotice}
                onDismissAutoResetNotice={() => setAutoResetNotice('')}
                onChangePeriod={setActivePeriod}
                onSavePayment={handleSavePayment}
                onDeletePayment={handleDeletePayment}
                onUpdateCompany={handleUpdateCompany}
                onAddPlanTask={handleAddPlanTask}
                onAddCobranzaEvent={handleAddCobranzaEvent}
                onUpdateCobranzaEvent={handleUpdateCobranzaEvent}
                onDeleteCobranzaEvent={handleDeleteCobranzaEvent}
                onAddCobranzaReset={handleAddCobranzaReset}
                onDeleteCobranzaReset={handleDeleteCobranzaReset}
                onRestoreState={(nextState) => setState(nextState)}
                onResetSeedData={() => setState(SEED_DATA)}
              />
            )}

            {effectiveView === 'marketing' && canAccessView('marketing') && (
              <MarketingView
                companies={state.companies}
                config={activeConfig}
                authToken={authToken}
                metaReports={state.metaReports}
                marketingLogs={state.marketingLogs}
                marketingEspeciales={state.marketingEspeciales || []}
                marketingReelsSorteos={state.marketingReelsSorteos || []}
                onAddMetaReport={handleAddMetaReport}
                onDeleteMetaReport={handleDeleteMetaReport}
                onSaveMarketingLog={handleSaveMarketingLog}
                onDeleteMarketingLog={handleDeleteMarketingLog}
                onSaveMarketingEspecial={handleSaveMarketingEspecial}
                onDeleteMarketingEspecial={handleDeleteMarketingEspecial}
                onAddMarketingReelSorteo={handleAddMarketingReelSorteo}
                onDeleteMarketingReelSorteo={handleDeleteMarketingReelSorteo}
                onAddPlanTask={handleAddPlanTask}
              />
            )}

            {effectiveView === 'datos' && canAccessView('datos') && (
              <DatosCloudView
                state={state}
                activeMember={unlockedMember}
                authToken={authToken}
                calendarConfig={normalizeCalendarConfig(state.calendarConfig)}
                onUpdateCalendarConfig={handleUpdateCalendarConfig}
                firebaseUser={firebaseUser}
                cloudSyncActive={cloudSyncActive}
                cloudBusy={cloudBusy}
                cloudError={cloudError}
                onSignInGoogle={handleSignInGoogle}
                onSignOutGoogle={handleSignOutGoogle}
                onPushLocalToCloud={handlePushLocalToCloud}
                onCommitUniversalImport={handleCommitUniversalImport}
                onRestoreState={(nextState) => setState(nextState)}
                onResetSeedData={() => setState(SEED_DATA)}
                onClearAllData={() => {
                  const clearedState: BonusTicketState = {
                    config: state.config,
                    calendarConfig: state.calendarConfig,
                    calendarLinks: [],
                    companies: [],
                    tasks: [],
                    planTasks: [],
                    payments: [],
                    metaReports: [],
                    marketingLogs: [],
                    marketingEspeciales: [],
                    marketingReelsSorteos: [],
                    fidelizaciones: [],
                    companyActivities: [],
                    cobranzaEvents: [],
                    cobranzaResets: [],
                    recurringAlerts: [],
                  };
                  setState(clearedState);
                  if (firebaseUser && cloudSyncActive) {
                    void clearWorkspaceCollectionsInFirestore(firebaseUser).catch((err) => {
                      console.error('Error limpiando colecciones en Firestore:', err);
                    });
                  }
                }}
              />
            )}

            {effectiveView === 'configuracion' && canAccessView('configuracion') && (
              <ConfiguracionView
                config={activeConfig}
                onUpdateConfig={handleUpdateConfig}
              />
            )}
          </main>
        </div>
      </div>

      {/* Global Modals */}
      <CompanyModal
        open={newCompanyModal.open}
        defaultStatus={newCompanyModal.defaultStatus}
        rubros={activeConfig.rubros}
        onClose={() => setNewCompanyModal((prev) => ({ ...prev, open: false }))}
        onSave={handleAddCompany}
      />

      <ExecutiveReportModal
        open={reportModalState.open}
        onClose={() => setReportModalState((prev) => ({ ...prev, open: false }))}
        state={state}
        initialDateFrom={reportModalState.dateFrom}
        initialDateTo={reportModalState.dateTo}
      />

      <MonthlyAlertsPopupModal
        open={showStartupAlertsPopup}
        activeMember={unlockedMember}
        items={popupAlertItems}
        isManualPreview={startupPopupManual}
        onMarkCompleted={handleCompleteAlertThisMonth}
        onGoToAlerts={() => {
          setStartupPopupDismissed(true);
          setStartupPopupManual(false);
          handleNavigate('alertas');
        }}
        onClose={() => {
          setStartupPopupDismissed(true);
          setStartupPopupManual(false);
        }}
      />

      <BackupMigrationModal
        open={backupModalOpen}
        state={state}
        activeMember={unlockedMember}
        activePeriod={activePeriod}
        brandName={brandName}
        cloudSyncActive={cloudSyncActive}
        onRestoreBackup={handleRestoreBackup}
        onClose={() => setBackupModalOpen(false)}
      />
    </div>
  );
}
