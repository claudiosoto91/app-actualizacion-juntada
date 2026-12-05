import * as XLSX from 'xlsx';
import {
  DEFAULT_COMPANY_CONFIG,
  type BonusTicketState,
  type TeamMember,
} from '../types';
import {
  normalizeCalendarConfig,
  normalizeTaskCalendarLink,
  type TaskCalendarLink,
} from '../types/calendar';
import { ALERT_AREA_META, normalizeRecurringAlert, type RecurringAlert } from '../types/alerts';
import { calcIncreaseProjection, calcMonthlyAmount } from './calculations';
import { getTaskSectors, normalizePlanTask } from './planHelpers';

export const LAST_BACKUP_STORAGE_KEY = 'bonusticket_last_backup_at_v1';
export const AUTO_RESET_MONTH_STORAGE_KEY = 'bonusticket_cobranza_last_month_v1';
export const THEME_MODE_STORAGE_KEY = 'bonus_ticket_theme_mode';
export const CUSTOM_FIREBASE_CONFIG_STORAGE_KEY = 'bonusticket_custom_firebase_config';

export interface BackupSystemSettings {
  activePeriod: string;
  cobranzaLastAutoResetMonth: string | null;
  themeMode: 'light' | 'dark' | null;
  customFirebaseConfig: string | null;
}

export interface BackupRecordCounts {
  companies: number;
  payments: number;
  cobranzaEvents: number;
  cobranzaResets: number;
  cobranzaResetItems: number;
  planTasks: number;
  tasks: number;
  recurringAlerts: number;
  metaReports: number;
  marketingEspeciales: number;
  marketingReelsSorteos: number;
  marketingLogs: number;
  fidelizaciones: number;
  companyActivities: number;
  calendarLinks: number;
  hasConfig: boolean;
  hasCalendarConfig: boolean;
  totalRecords: number;
}

export interface BackupEnvelope {
  schemaVersion: 3;
  app: string;
  brandName: string;
  exportedAt: string;
  exportedBy: string;
  syncOrigin: 'cloud_synced' | 'local_only';
  checksumSha256: string;
  counts: BackupRecordCounts;
  systemSettings: BackupSystemSettings;
  data: BonusTicketState;
}

export type BackupIntegrityStatus = 'verified' | 'mismatch' | 'legacy';

export interface ParsedBackupResult {
  ok: true;
  state: BonusTicketState;
  counts: BackupRecordCounts;
  systemSettings: BackupSystemSettings | null;
  exportedAt: string | null;
  exportedBy: string | null;
  syncOrigin: 'cloud_synced' | 'local_only' | null;
  schemaVersion: number;
  integrityStatus: BackupIntegrityStatus;
}

export interface ParsedBackupError {
  ok: false;
  error: string;
}

export function getBackupCounts(state: BonusTicketState): BackupRecordCounts {
  const companies = state.companies?.length || 0;
  const payments = state.payments?.length || 0;
  const cobranzaEvents = state.cobranzaEvents?.length || 0;
  const cobranzaResets = state.cobranzaResets?.length || 0;
  const cobranzaResetItems = (state.cobranzaResets || []).reduce(
    (sum, r) => sum + (Array.isArray(r.items) ? r.items.length : 0),
    0
  );
  const planTasks = state.planTasks?.length || 0;
  const tasks = state.tasks?.length || 0;
  const recurringAlerts = state.recurringAlerts?.length || 0;
  const metaReports = state.metaReports?.length || 0;
  const marketingEspeciales = state.marketingEspeciales?.length || 0;
  const marketingReelsSorteos = state.marketingReelsSorteos?.length || 0;
  const marketingLogs = state.marketingLogs?.length || 0;
  const fidelizaciones = state.fidelizaciones?.length || 0;
  const companyActivities = state.companyActivities?.length || 0;
  const calendarLinks = state.calendarLinks?.length || 0;

  return {
    companies,
    payments,
    cobranzaEvents,
    cobranzaResets,
    cobranzaResetItems,
    planTasks,
    tasks,
    recurringAlerts,
    metaReports,
    marketingEspeciales,
    marketingReelsSorteos,
    marketingLogs,
    fidelizaciones,
    companyActivities,
    calendarLinks,
    hasConfig: Boolean(state.config),
    hasCalendarConfig: Boolean(state.calendarConfig),
    totalRecords:
      companies +
      payments +
      cobranzaEvents +
      cobranzaResets +
      planTasks +
      tasks +
      recurringAlerts +
      metaReports +
      marketingEspeciales +
      marketingReelsSorteos +
      marketingLogs +
      fidelizaciones +
      companyActivities +
      calendarLinks,
  };
}

export function collectSystemSettings(activePeriod: string): BackupSystemSettings {
  let cobranzaLastAutoResetMonth: string | null = null;
  let themeMode: 'light' | 'dark' | null = null;
  let customFirebaseConfig: string | null = null;

  try {
    cobranzaLastAutoResetMonth = localStorage.getItem(AUTO_RESET_MONTH_STORAGE_KEY);
    const savedTheme = localStorage.getItem(THEME_MODE_STORAGE_KEY);
    themeMode = savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : null;
    customFirebaseConfig = localStorage.getItem(CUSTOM_FIREBASE_CONFIG_STORAGE_KEY);
  } catch {
    // Ignore storage read errors
  }

  return {
    activePeriod,
    cobranzaLastAutoResetMonth,
    themeMode,
    customFirebaseConfig,
  };
}

export function applyRestoredSystemSettings(settings: BackupSystemSettings | null): void {
  if (!settings) return;
  try {
    if (settings.cobranzaLastAutoResetMonth) {
      localStorage.setItem(AUTO_RESET_MONTH_STORAGE_KEY, settings.cobranzaLastAutoResetMonth);
    }
    if (settings.themeMode === 'dark' || settings.themeMode === 'light') {
      localStorage.setItem(THEME_MODE_STORAGE_KEY, settings.themeMode);
    }
    if (settings.customFirebaseConfig) {
      localStorage.setItem(CUSTOM_FIREBASE_CONFIG_STORAGE_KEY, settings.customFirebaseConfig);
    }
  } catch {
    // Ignore storage write errors
  }
}

export function getLastBackupTimestamp(): string | null {
  try {
    return localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function formatBackupDateTime(iso: string | null): string {
  if (!iso) return 'Sin registro local todavía';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  } catch {
    return parsed.toLocaleString('es-AR');
  }
}

async function computeSha256Hex(content: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(content);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  return '';
}

export async function downloadFullJsonBackup(
  state: BonusTicketState,
  exportedBy: TeamMember | string,
  brandName = 'Bonus Ticket',
  options?: { activePeriod?: string; cloudSyncActive?: boolean }
): Promise<{
  filename: string;
  exportedAt: string;
  counts: BackupRecordCounts;
  checksumSha256: string;
  sizeKb: number;
}> {
  const now = new Date();
  const exportedAt = now.toISOString();
  const counts = getBackupCounts(state);
  const systemSettings = collectSystemSettings(
    options?.activePeriod || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  );

  // Full deep snapshot preserving every single module and field without omitting anything
  const fullData: BonusTicketState = {
    config: { ...DEFAULT_COMPANY_CONFIG, ...(state.config || {}) },
    calendarConfig: normalizeCalendarConfig(state.calendarConfig),
    calendarLinks: Array.isArray(state.calendarLinks) ? state.calendarLinks : [],
    recurringAlerts: Array.isArray(state.recurringAlerts) ? state.recurringAlerts : [],
    companies: Array.isArray(state.companies) ? state.companies : [],
    tasks: Array.isArray(state.tasks) ? state.tasks : [],
    planTasks: Array.isArray(state.planTasks) ? state.planTasks : [],
    payments: Array.isArray(state.payments) ? state.payments : [],
    metaReports: Array.isArray(state.metaReports) ? state.metaReports : [],
    marketingLogs: Array.isArray(state.marketingLogs) ? state.marketingLogs : [],
    marketingEspeciales: Array.isArray(state.marketingEspeciales) ? state.marketingEspeciales : [],
    marketingReelsSorteos: Array.isArray(state.marketingReelsSorteos)
      ? state.marketingReelsSorteos
      : [],
    fidelizaciones: Array.isArray(state.fidelizaciones) ? state.fidelizaciones : [],
    companyActivities: Array.isArray(state.companyActivities) ? state.companyActivities : [],
    cobranzaEvents: Array.isArray(state.cobranzaEvents) ? state.cobranzaEvents : [],
    cobranzaResets: Array.isArray(state.cobranzaResets) ? state.cobranzaResets : [],
  };

  const integrityPayload = JSON.stringify({ data: fullData, systemSettings });
  const checksumSha256 = await computeSha256Hex(integrityPayload);

  const envelope: BackupEnvelope = {
    schemaVersion: 3,
    app: 'Bonus Ticket',
    brandName,
    exportedAt,
    exportedBy: String(exportedBy || 'Equipo'),
    syncOrigin: options?.cloudSyncActive ? 'cloud_synced' : 'local_only',
    checksumSha256,
    counts,
    systemSettings,
    data: fullData,
  };

  const serialized = JSON.stringify(envelope, null, 2);
  const sizeKb = Math.max(1, Math.round(new Blob([serialized]).size / 1024));

  const safeBrand = brandName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Bonus_Ticket';
  const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const timePart = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(
    2,
    '0'
  )}`;
  const filename = `${safeBrand}_Backup_Completo_${datePart}_${timePart}.json`;

  const blob = new Blob([serialized], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);

  try {
    localStorage.setItem(LAST_BACKUP_STORAGE_KEY, exportedAt);
  } catch {
    // Ignore storage quota errors
  }

  return { filename, exportedAt, counts, checksumSha256, sizeKb };
}

export async function parseAndValidateBackupJson(
  rawText: string,
  fallbackState: BonusTicketState
): Promise<ParsedBackupResult | ParsedBackupError> {
  try {
    const parsed = JSON.parse(rawText) as
      | (Partial<BackupEnvelope> & { data?: Partial<BonusTicketState> })
      | Partial<BonusTicketState>;

    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'El archivo JSON está vacío o no tiene un formato válido.' };
    }

    const isEnvelope =
      'data' in parsed &&
      parsed.data !== null &&
      typeof parsed.data === 'object' &&
      Array.isArray(parsed.data.companies);

    const payload: Partial<BonusTicketState> = isEnvelope
      ? (parsed.data as Partial<BonusTicketState>)
      : (parsed as Partial<BonusTicketState>);

    if (!Array.isArray(payload.companies)) {
      return {
        ok: false,
        error:
          'El archivo seleccionado no corresponde a un backup válido de Bonus Ticket (falta el listado de empresas).',
      };
    }

    let integrityStatus: BackupIntegrityStatus = 'legacy';
    if (
      isEnvelope &&
      parsed.schemaVersion === 3 &&
      typeof parsed.checksumSha256 === 'string' &&
      parsed.checksumSha256.length > 0
    ) {
      const recomputed = await computeSha256Hex(
        JSON.stringify({
          data: parsed.data,
          systemSettings: parsed.systemSettings,
        })
      );
      if (recomputed) {
        integrityStatus = recomputed === parsed.checksumSha256 ? 'verified' : 'mismatch';
      }
    }

    const restoredState: BonusTicketState = {
      config: payload.config
        ? { ...DEFAULT_COMPANY_CONFIG, ...payload.config }
        : fallbackState.config,
      calendarConfig: payload.calendarConfig
        ? normalizeCalendarConfig(payload.calendarConfig)
        : fallbackState.calendarConfig,
      calendarLinks: Array.isArray(payload.calendarLinks)
        ? payload.calendarLinks
            .map((l) => normalizeTaskCalendarLink(l))
            .filter((l): l is TaskCalendarLink => Boolean(l))
        : [],
      recurringAlerts: Array.isArray(payload.recurringAlerts)
        ? payload.recurringAlerts
            .map((a) => normalizeRecurringAlert(a))
            .filter((a): a is RecurringAlert => Boolean(a))
        : [],
      companies: payload.companies,
      tasks: Array.isArray(payload.tasks) ? payload.tasks : [],
      planTasks: Array.isArray(payload.planTasks)
        ? payload.planTasks.map((t) => normalizePlanTask(t))
        : [],
      payments: Array.isArray(payload.payments) ? payload.payments : [],
      metaReports: Array.isArray(payload.metaReports) ? payload.metaReports : [],
      marketingLogs: Array.isArray(payload.marketingLogs) ? payload.marketingLogs : [],
      marketingEspeciales: Array.isArray(payload.marketingEspeciales)
        ? payload.marketingEspeciales
        : [],
      marketingReelsSorteos: Array.isArray(payload.marketingReelsSorteos)
        ? payload.marketingReelsSorteos
        : [],
      fidelizaciones: Array.isArray(payload.fidelizaciones) ? payload.fidelizaciones : [],
      companyActivities: Array.isArray(payload.companyActivities) ? payload.companyActivities : [],
      cobranzaEvents: Array.isArray(payload.cobranzaEvents) ? payload.cobranzaEvents : [],
      cobranzaResets: Array.isArray(payload.cobranzaResets) ? payload.cobranzaResets : [],
    };

    const rawSettings =
      isEnvelope && parsed.systemSettings && typeof parsed.systemSettings === 'object'
        ? (parsed.systemSettings as Partial<BackupSystemSettings>)
        : null;

    const systemSettings: BackupSystemSettings | null = rawSettings
      ? {
          activePeriod: typeof rawSettings.activePeriod === 'string' ? rawSettings.activePeriod : '',
          cobranzaLastAutoResetMonth:
            typeof rawSettings.cobranzaLastAutoResetMonth === 'string'
              ? rawSettings.cobranzaLastAutoResetMonth
              : null,
          themeMode:
            rawSettings.themeMode === 'dark' || rawSettings.themeMode === 'light'
              ? rawSettings.themeMode
              : null,
          customFirebaseConfig:
            typeof rawSettings.customFirebaseConfig === 'string'
              ? rawSettings.customFirebaseConfig
              : null,
        }
      : null;

    return {
      ok: true,
      state: restoredState,
      counts: getBackupCounts(restoredState),
      systemSettings,
      exportedAt: isEnvelope && typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      exportedBy: isEnvelope && typeof parsed.exportedBy === 'string' ? parsed.exportedBy : null,
      syncOrigin:
        isEnvelope && (parsed.syncOrigin === 'cloud_synced' || parsed.syncOrigin === 'local_only')
          ? parsed.syncOrigin
          : null,
      schemaVersion: isEnvelope && typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1,
      integrityStatus,
    };
  } catch {
    return {
      ok: false,
      error: 'No se pudo leer el archivo. Asegurate de elegir un archivo .json de backup válido.',
    };
  }
}

export function exportFullSystemExcelBackup(
  state: BonusTicketState,
  activePeriod: string,
  brandName = 'Bonus Ticket'
): { filename: string; sheetCount: number } {
  const now = new Date();
  const safeBrand = brandName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Bonus_Ticket';
  const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const counts = getBackupCounts(state);
  const companyMap = new Map(state.companies.map((c) => [c.id, c.nombre]));

  const sheetOrHeader = (rows: Array<Record<string, unknown>>, headers: string[]) =>
    rows.length > 0 ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([headers]);

  const wb = XLSX.utils.book_new();

  // 1. Resumen del Sistema
  const resumenRows = [
    { Modulo: 'Marca / Sistema', Cantidad: brandName, Detalle: `Período activo: ${activePeriod}` },
    { Modulo: 'Fecha de Exportación', Cantidad: now.toLocaleString('es-AR'), Detalle: 'Backup completo detallado (todas las tablas)' },
    { Modulo: 'Empresas (Activas, Prospectos, Bajas, Otros)', Cantidad: counts.companies, Detalle: 'Ficha maestra completa con tarifas, contactos y geolocalización' },
    { Modulo: 'Cobranzas (Pagos mensuales)', Cantidad: counts.payments, Detalle: 'Todos los períodos de facturación, pagos, retenciones y lotes' },
    { Modulo: 'Eventos de Cobranza', Cantidad: counts.cobranzaEvents, Detalle: 'Pagos parciales, compromisos, cambios de tarifa y lotes' },
    { Modulo: 'Historial de Reseteos de Cobranza', Cantidad: counts.cobranzaResets, Detalle: `${counts.cobranzaResetItems} ítems históricos archivados` },
    { Modulo: 'Planificación Semanal (Kanban)', Cantidad: counts.planTasks, Detalle: 'Todas las semanas, áreas, prioridades y links' },
    { Modulo: 'Acuerdos / Tareas Semanales', Cantidad: counts.tasks, Detalle: 'Registro de acuerdos de reuniones' },
    { Modulo: 'Alertas Mensuales Recurrentes', Cantidad: counts.recurringAlerts, Detalle: 'Alertas colaborativas con recurrencia mes a mes' },
    { Modulo: 'Marketing · Reportes Meta', Cantidad: counts.metaReports, Detalle: 'Métricas de alcance, visualizaciones y análisis' },
    { Modulo: 'Marketing · Campañas y Especiales', Cantidad: counts.marketingEspeciales, Detalle: 'Rubros, fechas y checklist de protocolo' },
    { Modulo: 'Marketing · Entregables / Reels / Sorteos', Cantidad: counts.marketingReelsSorteos, Detalle: 'Formatos, objetivos, canales y enlaces' },
    { Modulo: 'Marketing · Bitácora Semanal', Cantidad: counts.marketingLogs, Detalle: 'Rutinas semanales y notas' },
    { Modulo: 'Fidelizaciones', Cantidad: counts.fidelizaciones, Detalle: 'Seguimiento comercial por empresa' },
    { Modulo: 'Historial de Actividad de Empresas', Cantidad: counts.companyActivities, Detalle: 'Auditoría de altas, cambios y bajas' },
    { Modulo: 'Vínculos Google Calendar', Cantidad: counts.calendarLinks, Detalle: 'Relación entre tareas y eventos sincronizados' },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumenRows), '01_Resumen_Sistema');

  // 2. Empresas (100% de campos)
  const companyRows = (state.companies || []).map((c) => {
    const mensual = calcMonthlyAmount(c.empleados, c.precioIndividual);
    const proj = calcIncreaseProjection(
      c.empleados,
      c.precioIndividual,
      c.formulaAumento,
      c.valorAumento
    );
    return {
      ID: c.id,
      Nombre: c.nombre,
      CUIT: c.cuit || '',
      Rubro: c.rubro || '',
      Estado: c.estado,
      Localidad: c.localidad,
      Direccion: c.direccion,
      Lat: c.lat,
      Lng: c.lng,
      Empleados_Unidades: c.empleados,
      Fecha_Base_Empleados: c.fechaBaseEmpleados || '',
      Contacto_Principal: c.contactoPrincipal,
      Telefono_Principal: c.telefonoPrincipal,
      Contacto_Difusion: c.contactoDifusion,
      Telefono_Difusion: c.telefonoDifusion || '',
      Mail_Difusion: c.mailDifusion,
      Link_Base_Empleados: c.linkBaseEmpleados,
      Link_Contrato: c.linkContrato,
      Link_Propuesta: c.linkPropuesta,
      Nivel_Fidelizacion: c.nivelFidelizacion,
      Contacto_Cobranza: c.contactoCobranza,
      Telefono_Cobro: c.telefonoCobro,
      Mail_Cobro: c.mailCobro,
      Dia_Vencimiento: c.diaVencimiento,
      Facturacion_Controlada: c.facturacionControlada ? 'Sí' : 'No',
      Precio_Individual: c.precioIndividual,
      Abono_Mensual_Actual: mensual,
      Proxima_Fecha_Facturar: c.proximaFechaFacturar || '',
      Fecha_Proximo_Aumento: c.fechaProximoAumento,
      Frecuencia_Actualizacion: c.frecuenciaActualizacion || '',
      Formula_Aumento: c.formulaAumento,
      Valor_Aumento: c.valorAumento,
      Total_Proyectado: proj.nuevoTotalMensual,
      Fecha_Baja: c.fechaBaja || '',
      Motivo_Baja: c.motivoBaja || '',
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(companyRows, ['ID', 'Nombre', 'CUIT', 'Estado', 'Localidad']),
    '02_Empresas'
  );

  // 3. Cobranzas
  const paymentRows = (state.payments || []).map((p) => ({
    ID: p.id,
    Empresa_ID: p.empresaId,
    Empresa: companyMap.get(p.empresaId) || p.empresaId,
    Periodo: p.periodo,
    Monto_Facturado: p.montoFacturado,
    Monto_Cobrado: p.montoCobrado,
    Retenciones: p.retenciones,
    Saldo_Pendiente: Math.max(0, p.montoFacturado - p.montoCobrado - p.retenciones),
    Estado: p.estado,
    Fecha_Pago: p.fechaPago,
    Fecha_Vencimiento: p.fechaVencimiento,
    Numero_Factura: p.numeroFactura,
    Medio_Pago: p.medioPago,
    Marcado_Facturar: p.marcadoFacturar ? 'Sí' : 'No',
    Facturada: p.facturada ? 'Sí' : 'No',
    Fecha_Facturacion: p.fechaFacturacion || '',
    Lote_ID: p.loteId || '',
    Observaciones: p.observaciones,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(paymentRows, ['ID', 'Empresa', 'Periodo', 'Monto_Facturado', 'Monto_Cobrado', 'Estado']),
    '03_Cobranzas'
  );

  // 4. Eventos de Cobranza
  const cobranzaEventRows = (state.cobranzaEvents || []).map((ev) => ({
    ID: ev.id,
    Empresa_ID: ev.empresaId,
    Empresa: ev.empresaNombre,
    Periodo: ev.periodo,
    Fecha: ev.fecha,
    Tipo: ev.tipo,
    Monto: ev.monto ?? '',
    Retenciones: ev.retenciones ?? '',
    Lote_ID: ev.loteId || '',
    Detalle: ev.detalle,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(cobranzaEventRows, ['ID', 'Empresa', 'Periodo', 'Fecha', 'Tipo', 'Monto', 'Detalle']),
    '04_Cobranza_Eventos'
  );

  // 5. Reseteos de Cobranza + Detalle ítem por ítem
  const resetSummaryRows = (state.cobranzaResets || []).map((r) => ({
    ID: r.id,
    Periodo: r.periodo,
    Fecha: r.fecha,
    Hora: r.hora || '',
    Motivo: r.motivo || '',
    Total_Clientes: r.totalClientes,
    Total_Facturado: r.totalFacturado,
    Total_Cobrado: r.totalCobrado,
    Total_Retenciones: r.totalRetenciones,
    Saldo_Pendiente: r.totalSaldoPendiente,
    Pagadas: r.pagadas,
    Parciales: r.parciales,
    Vencidas: r.vencidas,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(resetSummaryRows, ['ID', 'Periodo', 'Fecha', 'Total_Facturado', 'Total_Cobrado']),
    '05_Cobranza_Reseteos'
  );

  const resetDetailRows = (state.cobranzaResets || []).flatMap((r) =>
    (r.items || []).map((item) => ({
      Reset_ID: r.id,
      Periodo: r.periodo,
      Fecha_Reset: r.fecha,
      Empresa_ID: item.empresaId,
      Empresa: item.empresaNombre,
      CUIT: item.cuit || '',
      Empleados: item.empleados,
      Precio_Individual: item.precioIndividual,
      Monto_Facturado: item.montoFacturado,
      Monto_Cobrado: item.montoCobrado,
      Retenciones: item.retenciones,
      Saldo_Pendiente: item.saldoPendiente,
      Estado: item.estado,
      Fecha_Pago: item.fechaPago,
      Fecha_Vencimiento: item.fechaVencimiento,
      Numero_Factura: item.numeroFactura,
      Medio_Pago: item.medioPago,
      Facturada: item.facturada ? 'Sí' : 'No',
      Observaciones: item.observaciones,
    }))
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(resetDetailRows, ['Reset_ID', 'Periodo', 'Empresa', 'Monto_Facturado', 'Monto_Cobrado']),
    '06_Reseteos_Detalle'
  );

  // 7. Planificación Semanal
  const planRows = (state.planTasks || []).map((t) => ({
    ID: t.id,
    Semana: t.semana,
    Titulo: t.titulo,
    Areas: getTaskSectors(t).join(', '),
    Estado: t.estado,
    Prioridad: t.prioridad,
    Fecha_Objetivo: t.fechaObjetivo,
    Empresa_ID: t.empresaId || '',
    Empresa: t.empresaNombre || '',
    Link_Drive: t.linkDrive || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(planRows, ['ID', 'Semana', 'Titulo', 'Areas', 'Estado', 'Prioridad']),
    '07_Planificacion'
  );

  // 8. Tareas / Acuerdos Semanales
  const taskRows = (state.tasks || []).map((t) => ({
    ID: t.id,
    Fecha: t.fecha,
    Titulo: t.titulo,
    Responsable: t.responsable,
    Estado: t.estado,
    Empresa_ID: t.empresaId || '',
    Empresa: t.empresaNombre || '',
    Notas: t.notas || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(taskRows, ['ID', 'Fecha', 'Titulo', 'Responsable', 'Estado']),
    '08_Tareas_Reuniones'
  );

  // 9. Alertas Mensuales Recurrentes
  const alertRows = (state.recurringAlerts || []).map((a) => ({
    ID: a.id,
    Titulo: a.titulo,
    Descripcion: a.descripcion,
    Dia_Del_Mes: a.diaDelMes,
    Dias_Anticipacion: a.diasAnticipacion,
    Prioridad: a.prioridad,
    Creado_Por: ALERT_AREA_META[a.creadoPor]?.shortLabel || a.creadoPor,
    Areas_Destino: a.areasDestino.map((m) => ALERT_AREA_META[m]?.areaName || m).join(', '),
    Activa: a.activa ? 'Sí' : 'No',
    Ultimo_Mes_Completado: a.lastCompletedPeriod || '',
    Completado_Por: a.lastCompletedBy || '',
    Fecha_Completado: a.lastCompletedAt || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(alertRows, ['ID', 'Titulo', 'Dia_Del_Mes', 'Prioridad', 'Areas_Destino', 'Activa']),
    '09_Alertas_Mensuales'
  );

  // 10. Marketing Meta Reports
  const metaRows = (state.metaReports || []).map((r) => ({
    ID: r.id,
    Periodo: r.periodo,
    Fecha_Carga: r.fechaCarga,
    Origen: r.origen,
    Alcance: r.alcance,
    Visualizaciones: r.visualizaciones,
    Visitas_Perfil: r.visitasPerfil,
    Interacciones: r.interacciones,
    Clics_Enlace: r.clicsEnlace,
    Nuevos_Seguidores: r.nuevosSeguidores,
    Analisis_Ejecutivo: r.analisisEjecutivo,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(metaRows, ['ID', 'Periodo', 'Fecha_Carga', 'Alcance', 'Visualizaciones']),
    '10_Marketing_Meta'
  );

  // 11. Marketing Campañas / Especiales
  const espRows = (state.marketingEspeciales || []).map((e) => ({
    ID: e.id,
    Nombre: e.nombre,
    Tipo: e.tipo || '',
    Estado: e.estado || '',
    Fecha_Inicio: e.fechaInicio,
    Fecha_Fin: e.fechaFin,
    Rubros: Array.isArray(e.rubros) ? e.rubros.join(', ') : '',
    Video_3_Dias_Antes: e.video3DiasAntes ? 'Sí' : 'No',
    Placa_1_Dia_Antes: e.placa1DiaAntes ? 'Sí' : 'No',
    Historias_Del_Dia: e.historiasDelDia ? 'Sí' : 'No',
    Observaciones: e.observaciones || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(espRows, ['ID', 'Nombre', 'Fecha_Inicio', 'Fecha_Fin', 'Estado']),
    '11_Mkt_Campanas'
  );

  // 12. Marketing Entregables / Reels / Sorteos
  const reelRows = (state.marketingReelsSorteos || []).map((r) => ({
    ID: r.id,
    Fecha: r.fecha,
    Categoria: r.categoria,
    Objetivo: r.objetivo || '',
    Canal: r.canal || '',
    Titulo: r.titulo,
    Empresa_ID: r.empresaId || '',
    Empresa: r.empresaNombre || '',
    Enlace: r.enlace || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(reelRows, ['ID', 'Fecha', 'Categoria', 'Titulo', 'Enlace']),
    '12_Mkt_Entregables'
  );

  // 13. Marketing Bitácora
  const mktLogRows = (state.marketingLogs || []).map((l) => ({
    ID: l.id,
    Semana: l.semana,
    Fecha: l.fecha,
    Tipo_Entrega: l.tipoEntrega,
    Empresa_ID: l.empresaId || '',
    Empresa: l.empresaNombre || '',
    Grilla_Diaria: l.grillaDiaria ? 'Sí' : 'No',
    Colaboraciones: l.colaboraciones ? 'Sí' : 'No',
    Magoya_Videos: l.magoyaVideos ? 'Sí' : 'No',
    Promo_Duplica: l.promoDuplica ? 'Sí' : 'No',
    Checks: l.checks ? JSON.stringify(l.checks) : '',
    Notas: l.notas || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(mktLogRows, ['ID', 'Semana', 'Fecha', 'Tipo_Entrega', 'Notas']),
    '13_Mkt_Bitacora'
  );

  // 14. Fidelizaciones y Actividad Empresas
  const fidRows = (state.fidelizaciones || []).map((f) => ({
    ID: f.id,
    Empresa_ID: f.empresaId,
    Empresa: f.empresaNombre,
    Fecha: f.fecha,
    Tipo: f.tipo,
    Plan_Task_ID: f.planTaskId || '',
    Notas: f.notas || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(fidRows, ['ID', 'Empresa', 'Fecha', 'Tipo', 'Notas']),
    '14_Fidelizaciones'
  );

  const actRows = (state.companyActivities || []).map((a) => ({
    ID: a.id,
    Empresa_ID: a.empresaId,
    Empresa: a.empresaNombre,
    Tipo: a.tipo,
    Fecha: a.fecha,
    Estado_Anterior: a.estadoAnterior || '',
    Estado_Nuevo: a.estadoNuevo || '',
    Detalle: a.detalle,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(actRows, ['ID', 'Empresa', 'Tipo', 'Fecha', 'Detalle']),
    '15_Actividad_Empresas'
  );

  // 16. Configuración y Vínculos de Calendario
  const calConfig = normalizeCalendarConfig(state.calendarConfig);
  const configRows: Array<Record<string, unknown>> = [
    { Seccion: 'Marca', Clave: 'brandName', Valor: state.config?.brandName || brandName },
    { Seccion: 'Marca', Clave: 'brandSubtitle', Valor: state.config?.brandSubtitle || '' },
    { Seccion: 'Marca', Clave: 'primaryColor', Valor: state.config?.primaryColor || '' },
    { Seccion: 'Marca', Clave: 'rubros', Valor: (state.config?.rubros || []).join(' | ') },
    {
      Seccion: 'Marca',
      Clave: 'marketingChannels',
      Valor: (state.config?.marketingChannels || []).join(' | '),
    },
    {
      Seccion: 'Marca',
      Clave: 'weeklyChecklistItems',
      Valor: (state.config?.weeklyChecklistItems || []).join(' | '),
    },
    {
      Seccion: 'Google Calendar',
      Clave: 'connectedAccountEmail',
      Valor: calConfig.connectedAccountEmail || '',
    },
    { Seccion: 'Google Calendar', Clave: 'timeZone', Valor: calConfig.timeZone },
    {
      Seccion: 'Google Calendar',
      Clave: 'responsibles',
      Valor: JSON.stringify(calConfig.responsibles),
    },
    {
      Seccion: 'Google Calendar',
      Clave: 'calendars',
      Valor: JSON.stringify(calConfig.calendars),
    },
    ...(state.calendarLinks || []).map((l) => ({
      Seccion: 'CalendarLink',
      Clave: l.planTaskId,
      Valor: `${l.eventTitle} (${l.startIso} → ${l.endIso}) · ${l.calendarSummary} · ${l.htmlLink || ''}`,
    })),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(configRows), '16_Config_Calendario');

  const filename = `${safeBrand}_Backup_Excel_Completo_${datePart}.xlsx`;
  XLSX.writeFile(wb, filename);
  return { filename, sheetCount: wb.SheetNames.length };
}
