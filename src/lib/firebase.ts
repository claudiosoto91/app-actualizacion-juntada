import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  type BonusTicketState,
  type CobranzaEvent,
  type CobranzaResetRecord,
  type Company,
  type CompanyActivityRecord,
  type CompanyConfig,
  type CompanyStatus,
  type FidelizacionRecord,
  type FrecuenciaActualizacion,
  type MarketingEspecial,
  type MarketingLog,
  type MarketingReelSorteo,
  type MetaReport,
  type PaymentRecord,
  type PlanTask,
  type WeeklyTask,
} from '../types';
import {
  normalizeCalendarConfig,
  normalizeTaskCalendarLink,
  type GoogleCalendarConfig,
  type TaskCalendarLink,
} from '../types/calendar';
import { normalizeRecurringAlert, type RecurringAlert } from '../types/alerts';
import type { UniversalImportCommitPayload } from '../types/importer';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app: FirebaseApp = initializeApp(firebaseConfig);
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth: Auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const provisionedFirebaseConfig = firebaseConfig;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied means Firestore responded online
    return true;
  }
}

void testConnection();

export async function signInWithGoogleTeam(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutTeam(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserWorkspace(user: User): Promise<string> {
  const workspaceId = user.uid;
  const wsPath = `workspaces/${workspaceId}`;
  const wsRef = doc(db, 'workspaces', workspaceId);
  try {
    const snap = await getDoc(wsRef);
    if (!snap.exists()) {
      await setDoc(wsRef, {
        ownerId: user.uid,
        name: 'Bonus Ticket',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return workspaceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }
}

export async function saveWorkspaceConfig(user: User, config: CompanyConfig): Promise<void> {
  const workspaceId = await ensureUserWorkspace(user);
  const wsRef = doc(db, 'workspaces', workspaceId);
  const wsPath = `workspaces/${workspaceId}`;
  try {
    const snap = await getDoc(wsRef);
    const existingData = snap.exists() ? snap.data() : {};
    await setDoc(wsRef, {
      ownerId: user.uid,
      name: clampString(config.brandName || 'Bonus Ticket', 120),
      config: {
        brandName: clampString(config.brandName || 'Bonus Ticket', 80),
        brandSubtitle: clampString(config.brandSubtitle, 120),
        primaryColor: clampString(config.primaryColor || '#E52421', 20),
        teamPin: clampString(config.teamPin || '2026', 20),
        rubros: (config.rubros || []).slice(0, 40).map((r) => clampString(r, 80)),
        marketingChannels: (config.marketingChannels || []).slice(0, 30).map((c) => clampString(c, 80)),
        weeklyChecklistItems: (config.weeklyChecklistItems || []).slice(0, 30).map((i) => clampString(i, 140)),
      },
      ...(existingData.calendarConfig ? { calendarConfig: existingData.calendarConfig } : {}),
      createdAt: existingData.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }
}

export async function saveWorkspaceCalendarConfig(
  user: User,
  calendarConfig: GoogleCalendarConfig
): Promise<void> {
  const workspaceId = await ensureUserWorkspace(user);
  const wsRef = doc(db, 'workspaces', workspaceId);
  const wsPath = `workspaces/${workspaceId}`;
  const normalized = normalizeCalendarConfig(calendarConfig);
  const safeCalendarConfig = {
    timeZone: clampString(normalized.timeZone || 'America/Argentina/Tucuman', 80),
    connectedAccountEmail: clampString(normalized.connectedAccountEmail, 160),
    updatedAt: clampString(normalized.updatedAt || new Date().toISOString(), 40),
    responsibles: {
      Ramiro: clampString(normalized.responsibles.Ramiro, 160),
      Miguel: clampString(normalized.responsibles.Miguel, 160),
      Nahuel: clampString(normalized.responsibles.Nahuel, 160),
      Marketing: clampString(normalized.responsibles.Marketing, 160),
    },
    calendars: {
      empresas: {
        calendarId: clampString(normalized.calendars.empresas.calendarId, 260),
        summary: clampString(normalized.calendars.empresas.summary || 'Bonus Ticket | Empresas', 160),
        timeZone: clampString(normalized.calendars.empresas.timeZone || 'America/Argentina/Tucuman', 80),
        verifiedAt: clampString(normalized.calendars.empresas.verifiedAt, 40),
      },
      cobranzas: {
        calendarId: clampString(normalized.calendars.cobranzas.calendarId, 260),
        summary: clampString(normalized.calendars.cobranzas.summary || 'Bonus Ticket | Cobranzas', 160),
        timeZone: clampString(normalized.calendars.cobranzas.timeZone || 'America/Argentina/Tucuman', 80),
        verifiedAt: clampString(normalized.calendars.cobranzas.verifiedAt, 40),
      },
      marketing: {
        calendarId: clampString(normalized.calendars.marketing.calendarId, 260),
        summary: clampString(normalized.calendars.marketing.summary || 'Bonus Ticket | Marketing', 160),
        timeZone: clampString(normalized.calendars.marketing.timeZone || 'America/Argentina/Tucuman', 80),
        verifiedAt: clampString(normalized.calendars.marketing.verifiedAt, 40),
      },
      compartidas: {
        calendarId: clampString(normalized.calendars.compartidas.calendarId, 260),
        summary: clampString(normalized.calendars.compartidas.summary || 'Bonus Ticket | Compartidas', 160),
        timeZone: clampString(normalized.calendars.compartidas.timeZone || 'America/Argentina/Tucuman', 80),
        verifiedAt: clampString(normalized.calendars.compartidas.verifiedAt, 40),
      },
    },
  };

  try {
    const snap = await getDoc(wsRef);
    const existingData = snap.exists() ? snap.data() : {};
    await setDoc(wsRef, {
      ownerId: user.uid,
      name: clampString(
        typeof existingData.name === 'string' && existingData.name ? existingData.name : 'Bonus Ticket',
        120
      ),
      ...(existingData.config ? { config: existingData.config } : {}),
      calendarConfig: safeCalendarConfig,
      createdAt: existingData.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }
}

function clampString(val: string | undefined, max: number): string {
  return String(val ?? '').slice(0, max);
}

function toCompanyDoc(company: Company, ownerId: string, workspaceId: string) {
  const allowedStatuses: readonly CompanyStatus[] = [
    'Activa',
    'Prospecto',
    'Prospecto rechazada',
    'Dado de baja',
    'Otros',
  ];
  const safeEstado: CompanyStatus = allowedStatuses.includes(company.estado)
    ? company.estado
    : 'Prospecto';
  const allowedFreqs: readonly FrecuenciaActualizacion[] = [
    'Mensual',
    'Bimestral',
    'Trimestral',
    'Semestral',
    'Manual',
  ];
  const safeFreq: FrecuenciaActualizacion =
    company.frecuenciaActualizacion && allowedFreqs.includes(company.frecuenciaActualizacion)
      ? company.frecuenciaActualizacion
      : 'Trimestral';
  return {
    ownerId,
    workspaceId,
    nombre: clampString(company.nombre || 'Sin nombre', 160),
    cuit: clampString(company.cuit, 30),
    rubro: clampString(company.rubro, 100),
    estado: safeEstado,
    localidad: clampString(company.localidad || 'San Miguel de Tucumán', 100),
    direccion: clampString(company.direccion, 200),
    lat: Number.isFinite(company.lat) ? company.lat : -26.8241,
    lng: Number.isFinite(company.lng) ? company.lng : -65.2226,
    empleados: Math.max(0, Math.min(100000, Math.round(Number(company.empleados) || 0))),
    contactoPrincipal: clampString(company.contactoPrincipal, 120),
    telefonoPrincipal: clampString(company.telefonoPrincipal, 50),
    contactoDifusion: clampString(company.contactoDifusion, 120),
    telefonoDifusion: clampString(company.telefonoDifusion, 50),
    mailDifusion: clampString(company.mailDifusion, 160),
    linkBaseEmpleados: clampString(company.linkBaseEmpleados, 500),
    fechaBaseEmpleados: clampString(company.fechaBaseEmpleados, 20),
    linkContrato: clampString(company.linkContrato, 500),
    linkPropuesta: clampString(company.linkPropuesta, 500),
    nivelFidelizacion:
      company.nivelFidelizacion === 'Fidelización Presencial'
        ? 'Fidelización Presencial'
        : 'Difusión masiva WhatsApp/Email',
    contactoCobranza: clampString(company.contactoCobranza, 120),
    telefonoCobro: clampString(company.telefonoCobro, 50),
    mailCobro: clampString(company.mailCobro, 160),
    diaVencimiento: clampString(company.diaVencimiento, 20),
    facturacionControlada: Boolean(company.facturacionControlada),
    precioIndividual: Math.max(0, Number(company.precioIndividual) || 0),
    proximaFechaFacturar: clampString(company.proximaFechaFacturar, 20),
    fechaProximoAumento: clampString(company.fechaProximoAumento, 20),
    frecuenciaActualizacion: safeFreq,
    formulaAumento:
      company.formulaAumento === 'ipc' ||
      company.formulaAumento === 'monto_fijo' ||
      company.formulaAumento === 'nuevo_valor'
        ? company.formulaAumento
        : 'porcentaje',
    valorAumento: Math.max(0, Number(company.valorAumento) || 0),
    fechaBaja: clampString(company.fechaBaja, 20),
    motivoBaja: clampString(company.motivoBaja, 600),
  };
}

function toTaskDoc(task: WeeklyTask, ownerId: string, workspaceId: string) {
  return {
    ownerId,
    workspaceId,
    titulo: clampString(task.titulo || 'Tarea', 200),
    responsable: task.responsable,
    empresaId: clampString(task.empresaId, 128),
    empresaNombre: clampString(task.empresaNombre, 160),
    fecha: clampString(task.fecha || new Date().toISOString().slice(0, 10), 20),
    estado: task.estado,
    notas: clampString(task.notas, 600),
  };
}

function toPlanTaskDoc(task: PlanTask, ownerId: string, workspaceId: string) {
  const allowed = ['Marketing', 'Cobranzas', 'Comercios', 'Empresas', 'General'] as const;
  const rawSectors = Array.isArray(task.sectores)
    ? task.sectores
    : task.sector
      ? [task.sector]
      : [];
  const safeSectors = Array.from(
    new Set(rawSectors.filter((s) => (allowed as readonly string[]).includes(s)))
  ).slice(0, 5);

  return {
    ownerId,
    workspaceId,
    titulo: clampString(task.titulo || 'Tarea semanal', 200),
    sector: safeSectors[0] ?? '',
    sectores: safeSectors,
    fechaObjetivo: clampString(task.fechaObjetivo || new Date().toISOString().slice(0, 10), 20),
    semana: clampString(task.semana || 'Semana actual', 60),
    prioridad:
      task.prioridad === 'Alta'
        ? 'Alta'
        : task.prioridad === 'Baja'
          ? 'Baja'
          : 'Media',
    estado: task.estado,
    empresaId: clampString(task.empresaId, 128),
    empresaNombre: clampString(task.empresaNombre, 160),
    linkDrive: clampString(task.linkDrive, 500),
  };
}

function toPaymentDoc(payment: PaymentRecord, ownerId: string, workspaceId: string) {
  const allowedStatus = ['Al día', 'Parcial', 'Pendiente', 'Vencida'] as const;
  const safeEstado = (allowedStatus as readonly string[]).includes(payment.estado)
    ? payment.estado
    : 'Pendiente';
  return {
    ownerId,
    workspaceId,
    empresaId: clampString(payment.empresaId, 128),
    periodo: /^\d{4}-\d{2}$/.test(payment.periodo) ? payment.periodo : '2026-11',
    montoFacturado: Math.max(0, Number(payment.montoFacturado) || 0),
    montoCobrado: Math.max(0, Number(payment.montoCobrado) || 0),
    retenciones: Math.max(0, Number(payment.retenciones) || 0),
    estado: safeEstado,
    fechaPago: clampString(payment.fechaPago, 20),
    fechaVencimiento: clampString(payment.fechaVencimiento, 20),
    numeroFactura: clampString(payment.numeroFactura, 60),
    medioPago: clampString(payment.medioPago, 60),
    observaciones: clampString(payment.observaciones, 500),
    marcadoFacturar: Boolean(payment.marcadoFacturar),
    facturada: Boolean(payment.facturada),
    fechaFacturacion: clampString(payment.fechaFacturacion, 20),
    loteId: clampString(payment.loteId, 40),
  };
}

function toMetaReportDoc(report: MetaReport, ownerId: string, workspaceId: string) {
  return {
    ownerId,
    workspaceId,
    periodo: clampString(report.periodo || 'Período', 100),
    fechaCarga: clampString(report.fechaCarga || new Date().toISOString().slice(0, 10), 20),
    origen: report.origen,
    alcance: Math.max(0, Number(report.alcance) || 0),
    visualizaciones: Math.max(0, Number(report.visualizaciones) || 0),
    visitasPerfil: Math.max(0, Number(report.visitasPerfil) || 0),
    interacciones: Math.max(0, Number(report.interacciones) || 0),
    clicsEnlace: Math.max(0, Number(report.clicsEnlace) || 0),
    nuevosSeguidores: Math.max(0, Number(report.nuevosSeguidores) || 0),
    analisisEjecutivo: clampString(report.analisisEjecutivo, 3000),
  };
}

function toMarketingLogDoc(log: MarketingLog, ownerId: string, workspaceId: string) {
  const safeChecks: Record<string, boolean> = {};
  if (log.checks && typeof log.checks === 'object') {
    Object.entries(log.checks)
      .slice(0, 30)
      .forEach(([k, v]) => {
        safeChecks[clampString(k, 140)] = Boolean(v);
      });
  }
  return {
    ownerId,
    workspaceId,
    semana: clampString(log.semana || 'Semana actual', 60),
    grillaDiaria: Boolean(log.grillaDiaria),
    colaboraciones: Boolean(log.colaboraciones),
    magoyaVideos: Boolean(log.magoyaVideos),
    promoDuplica: Boolean(log.promoDuplica),
    checks: safeChecks,
    tipoEntrega: log.tipoEntrega,
    empresaId: clampString(log.empresaId, 128),
    empresaNombre: clampString(log.empresaNombre, 160),
    fecha: clampString(log.fecha || new Date().toISOString().slice(0, 10), 20),
    notas: clampString(log.notas, 600),
  };
}

function toMarketingEspecialDoc(
  item: MarketingEspecial,
  ownerId: string,
  workspaceId: string
) {
  const today = new Date().toISOString().slice(0, 10);
  const safeInicio = /^\d{4}-\d{2}-\d{2}$/.test(item.fechaInicio) ? item.fechaInicio : today;
  const safeFinRaw = /^\d{4}-\d{2}-\d{2}$/.test(item.fechaFin) ? item.fechaFin : safeInicio;
  const safeFin = safeFinRaw < safeInicio ? safeInicio : safeFinRaw;
  const safeRubros = Array.from(
    new Set((Array.isArray(item.rubros) ? item.rubros : []).map((r) => clampString(r, 80)).filter(Boolean))
  ).slice(0, 20);

  return {
    ownerId,
    workspaceId,
    nombre: clampString(item.nombre || 'Campaña Marketing', 160),
    tipo: clampString(item.tipo || 'Promoción Comercial', 60),
    estado: clampString(item.estado || 'Planificada', 30),
    fechaInicio: safeInicio,
    fechaFin: safeFin,
    rubros: safeRubros,
    video3DiasAntes: Boolean(item.video3DiasAntes),
    placa1DiaAntes: Boolean(item.placa1DiaAntes),
    historiasDelDia: Boolean(item.historiasDelDia),
    observaciones: clampString(item.observaciones, 600),
  };
}

function toMarketingReelSorteoDoc(
  item: MarketingReelSorteo,
  ownerId: string,
  workspaceId: string
) {
  const today = new Date().toISOString().slice(0, 10);
  const safeFecha = /^\d{4}-\d{2}-\d{2}$/.test(item.fecha) ? item.fecha : today;
  const rawEnlace = clampString(item.enlace?.trim(), 500);
  const safeEnlace = /^https?:\/\/.+/.test(rawEnlace) ? rawEnlace : '';

  return {
    ownerId,
    workspaceId,
    fecha: safeFecha,
    categoria: clampString(item.categoria || 'Video / Reel', 100),
    objetivo: clampString(item.objetivo || 'Marca', 40),
    canal: clampString(item.canal || 'Instagram', 80),
    titulo: clampString(item.titulo || 'Entregable Marketing', 200),
    empresaId: clampString(item.empresaId, 128),
    empresaNombre: clampString(item.empresaNombre, 160),
    enlace: safeEnlace,
  };
}

function toFidelizacionDoc(item: FidelizacionRecord, ownerId: string, workspaceId: string) {
  const allowedTipos = [
    'Visita',
    'Llamada',
    'Reunión presencial',
    'Reunión virtual',
    'Evento',
    'Otros',
  ] as const;
  const safeTipo = (allowedTipos as readonly string[]).includes(item.tipo) ? item.tipo : 'Otros';
  return {
    ownerId,
    workspaceId,
    empresaId: clampString(item.empresaId, 128),
    empresaNombre: clampString(item.empresaNombre || 'Empresa', 160),
    fecha: clampString(item.fecha || new Date().toISOString().slice(0, 10), 20),
    tipo: safeTipo,
    notas: clampString(item.notas, 600),
    planTaskId: clampString(item.planTaskId, 128),
  };
}

function toCompanyActivityDoc(
  item: CompanyActivityRecord,
  ownerId: string,
  workspaceId: string
) {
  const allowedTipos = [
    'Creación',
    'Paso a Activa',
    'Baja',
    'Cambio de estado',
    'Eliminación',
  ] as const;
  const safeTipo = (allowedTipos as readonly string[]).includes(item.tipo)
    ? item.tipo
    : 'Cambio de estado';
  return {
    ownerId,
    workspaceId,
    empresaId: clampString(item.empresaId, 128),
    empresaNombre: clampString(item.empresaNombre || 'Empresa', 160),
    tipo: safeTipo,
    fecha: clampString(item.fecha || new Date().toISOString().slice(0, 10), 20),
    detalle: clampString(item.detalle, 600),
    estadoAnterior: clampString(item.estadoAnterior, 60),
    estadoNuevo: clampString(item.estadoNuevo, 60),
  };
}

function toCobranzaEventDoc(item: CobranzaEvent, ownerId: string, workspaceId: string) {
  const allowedTipos = ['Pago', 'Cambio de tarifa', 'Lote facturado', 'Compromiso'] as const;
  const safeTipo = (allowedTipos as readonly string[]).includes(item.tipo) ? item.tipo : 'Pago';
  return {
    ownerId,
    workspaceId,
    empresaId: clampString(item.empresaId, 128),
    empresaNombre: clampString(item.empresaNombre || 'Empresa', 160),
    periodo: clampString(item.periodo, 20),
    fecha: clampString(item.fecha || new Date().toISOString().slice(0, 10), 20),
    tipo: safeTipo,
    monto: Math.max(0, Number(item.monto) || 0),
    retenciones: Math.max(0, Number(item.retenciones) || 0),
    detalle: clampString(item.detalle, 600),
    loteId: clampString(item.loteId, 40),
  };
}

function toCobranzaResetDoc(item: CobranzaResetRecord, ownerId: string, workspaceId: string) {
  const safeItems = (Array.isArray(item.items) ? item.items : []).slice(0, 500).map((row) => ({
    paymentId: clampString(row.paymentId, 128),
    empresaId: clampString(row.empresaId, 128),
    empresaNombre: clampString(row.empresaNombre || 'Empresa', 160),
    cuit: clampString(row.cuit, 30),
    empleados: Math.max(0, Math.round(Number(row.empleados) || 0)),
    precioIndividual: Math.max(0, Number(row.precioIndividual) || 0),
    montoFacturado: Math.max(0, Number(row.montoFacturado) || 0),
    montoCobrado: Math.max(0, Number(row.montoCobrado) || 0),
    retenciones: Math.max(0, Number(row.retenciones) || 0),
    saldoPendiente: Math.max(0, Number(row.saldoPendiente) || 0),
    estado: row.estado || 'Pendiente',
    fechaPago: clampString(row.fechaPago, 20),
    fechaVencimiento: clampString(row.fechaVencimiento, 20),
    numeroFactura: clampString(row.numeroFactura, 60),
    medioPago: clampString(row.medioPago, 60),
    observaciones: clampString(row.observaciones, 500),
    marcadoFacturar: Boolean(row.marcadoFacturar),
    facturada: Boolean(row.facturada),
    fechaFacturacion: clampString(row.fechaFacturacion, 20),
    loteId: clampString(row.loteId, 40),
  }));

  return {
    ownerId,
    workspaceId,
    periodo: /^\d{4}-\d{2}$/.test(item.periodo) ? item.periodo : '2026-11',
    fecha: clampString(item.fecha || new Date().toISOString().slice(0, 10), 20),
    hora: clampString(item.hora, 10),
    motivo: clampString(item.motivo, 400),
    totalClientes: Math.max(0, Math.min(10000, Math.round(Number(item.totalClientes) || 0))),
    totalFacturado: Math.max(0, Number(item.totalFacturado) || 0),
    totalCobrado: Math.max(0, Number(item.totalCobrado) || 0),
    totalRetenciones: Math.max(0, Number(item.totalRetenciones) || 0),
    totalSaldoPendiente: Math.max(0, Number(item.totalSaldoPendiente) || 0),
    pagadas: Math.max(0, Math.min(10000, Math.round(Number(item.pagadas) || 0))),
    parciales: Math.max(0, Math.min(10000, Math.round(Number(item.parciales) || 0))),
    vencidas: Math.max(0, Math.min(10000, Math.round(Number(item.vencidas) || 0))),
    items: safeItems,
  };
}

function toCalendarLinkDoc(item: TaskCalendarLink, ownerId: string, workspaceId: string) {
  const safe = normalizeTaskCalendarLink(item);
  const rawLink = clampString(safe?.htmlLink, 500);
  const safeLink = /^https?:\/\/.+/.test(rawLink) ? rawLink : '';
  return {
    ownerId,
    workspaceId,
    planTaskId: clampString(safe?.planTaskId || item.planTaskId || item.id, 128),
    googleEventId: clampString(safe?.googleEventId, 260),
    calendarId: clampString(safe?.calendarId || 'primary', 260),
    calendarKey: safe?.calendarKey || 'compartidas',
    calendarSummary: clampString(safe?.calendarSummary, 160),
    eventTitle: clampString(safe?.eventTitle || 'Actividad Bonus Ticket', 200),
    eventDescription: clampString(safe?.eventDescription, 2000),
    startIso: clampString(safe?.startIso || new Date().toISOString().slice(0, 10), 40),
    endIso: clampString(safe?.endIso || new Date().toISOString().slice(0, 10), 40),
    allDay: Boolean(safe?.allDay),
    timeZone: clampString(safe?.timeZone || 'America/Argentina/Tucuman', 80),
    htmlLink: safeLink,
    attendees: (safe?.attendees || []).slice(0, 10).map((e) => clampString(e, 160)),
    reminderMinutes: safe?.reminderMinutes ?? 30,
    syncStatus: safe?.syncStatus === 'error' ? 'error' : 'synced',
    lastError: clampString(safe?.lastError, 500),
    lastSyncedAt: clampString(safe?.lastSyncedAt || new Date().toISOString(), 40),
  };
}

function toRecurringAlertDoc(item: RecurringAlert, ownerId: string, workspaceId: string) {
  const safe = normalizeRecurringAlert(item);
  return {
    ownerId,
    workspaceId,
    titulo: clampString(safe?.titulo || item.titulo || 'Alerta mensual', 160),
    descripcion: clampString(safe?.descripcion, 600),
    diaDelMes: safe?.diaDelMes ?? 1,
    diasAnticipacion: safe?.diasAnticipacion ?? 0,
    prioridad: safe?.prioridad || 'Media',
    creadoPor: safe?.creadoPor || 'Ramiro',
    areasDestino: safe?.areasDestino || ['Ramiro'],
    activa: safe ? safe.activa : true,
    lastCompletedPeriod: safe?.lastCompletedPeriod || '',
    lastCompletedBy: safe?.lastCompletedBy || '',
    lastCompletedAt: clampString(safe?.lastCompletedAt, 40),
  };
}

export async function pushStateToFirestore(
  user: User,
  state: BonusTicketState,
  options?: { exactMirror?: boolean }
): Promise<void> {
  const workspaceId = await ensureUserWorkspace(user);
  const ownerId = user.uid;
  const exactMirror = Boolean(options?.exactMirror);

  const collectionEntries: Array<{
    colName: WorkspaceCollectionName;
    docs: Array<{ id: string; payload: Record<string, unknown> }>;
  }> = [
    {
      colName: 'companies',
      docs: (state.companies || []).map((company) => ({
        id: company.id.replace(/[^a-zA-Z0-9_-]/g, '') || `emp_${Date.now()}`,
        payload: toCompanyDoc(company, ownerId, workspaceId),
      })),
    },
    {
      colName: 'tasks',
      docs: (state.tasks || []).map((task) => ({
        id: task.id.replace(/[^a-zA-Z0-9_-]/g, '') || `task_${Date.now()}`,
        payload: toTaskDoc(task, ownerId, workspaceId),
      })),
    },
    {
      colName: 'planTasks',
      docs: (state.planTasks || []).map((planTask) => ({
        id: planTask.id.replace(/[^a-zA-Z0-9_-]/g, '') || `plan_${Date.now()}`,
        payload: toPlanTaskDoc(planTask, ownerId, workspaceId),
      })),
    },
    {
      colName: 'payments',
      docs: (state.payments || []).map((payment) => ({
        id: payment.id.replace(/[^a-zA-Z0-9_-]/g, '') || `pay_${Date.now()}`,
        payload: toPaymentDoc(payment, ownerId, workspaceId),
      })),
    },
    {
      colName: 'metaReports',
      docs: (state.metaReports || []).map((report) => ({
        id: report.id.replace(/[^a-zA-Z0-9_-]/g, '') || `meta_${Date.now()}`,
        payload: toMetaReportDoc(report, ownerId, workspaceId),
      })),
    },
    {
      colName: 'marketingLogs',
      docs: (state.marketingLogs || []).map((log) => ({
        id: log.id.replace(/[^a-zA-Z0-9_-]/g, '') || `mlog_${Date.now()}`,
        payload: toMarketingLogDoc(log, ownerId, workspaceId),
      })),
    },
    {
      colName: 'marketingEspeciales',
      docs: (state.marketingEspeciales || []).map((esp) => ({
        id: esp.id.replace(/[^a-zA-Z0-9_-]/g, '') || `mesp_${Date.now()}`,
        payload: toMarketingEspecialDoc(esp, ownerId, workspaceId),
      })),
    },
    {
      colName: 'marketingReelsSorteos',
      docs: (state.marketingReelsSorteos || []).map((reel) => ({
        id: reel.id.replace(/[^a-zA-Z0-9_-]/g, '') || `mreel_${Date.now()}`,
        payload: toMarketingReelSorteoDoc(reel, ownerId, workspaceId),
      })),
    },
    {
      colName: 'fidelizaciones',
      docs: (state.fidelizaciones || []).map((fid) => ({
        id: fid.id.replace(/[^a-zA-Z0-9_-]/g, '') || `fid_${Date.now()}`,
        payload: toFidelizacionDoc(fid, ownerId, workspaceId),
      })),
    },
    {
      colName: 'companyActivities',
      docs: (state.companyActivities || []).map((act) => ({
        id: act.id.replace(/[^a-zA-Z0-9_-]/g, '') || `act_${Date.now()}`,
        payload: toCompanyActivityDoc(act, ownerId, workspaceId),
      })),
    },
    {
      colName: 'cobranzaEvents',
      docs: (state.cobranzaEvents || []).map((ev) => ({
        id: ev.id.replace(/[^a-zA-Z0-9_-]/g, '') || `cev_${Date.now()}`,
        payload: toCobranzaEventDoc(ev, ownerId, workspaceId),
      })),
    },
    {
      colName: 'cobranzaResets',
      docs: (state.cobranzaResets || []).map((rst) => ({
        id: rst.id.replace(/[^a-zA-Z0-9_-]/g, '') || `rst_${Date.now()}`,
        payload: toCobranzaResetDoc(rst, ownerId, workspaceId),
      })),
    },
    {
      colName: 'calendarLinks',
      docs: (state.calendarLinks || []).map((link) => ({
        id: (link.planTaskId || link.id).replace(/[^a-zA-Z0-9_-]/g, '') || `cal_${Date.now()}`,
        payload: toCalendarLinkDoc(link, ownerId, workspaceId),
      })),
    },
    {
      colName: 'recurringAlerts',
      docs: (state.recurringAlerts || []).map((alert) => ({
        id: alert.id.replace(/[^a-zA-Z0-9_-]/g, '') || `alr_${Date.now()}`,
        payload: toRecurringAlertDoc(alert, ownerId, workspaceId),
      })),
    },
  ];

  const BATCH_LIMIT = 400;
  let currentBatch = writeBatch(db);
  let opCount = 0;

  const commitIfNeeded = async (force = false) => {
    if (opCount === 0) return;
    if (force || opCount >= BATCH_LIMIT) {
      await currentBatch.commit();
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  };

  try {
    // Save root workspace configurations first
    if (state.config) {
      await saveWorkspaceConfig(user, state.config);
    }
    if (state.calendarConfig) {
      await saveWorkspaceCalendarConfig(user, state.calendarConfig);
    }

    // Fetch existing docs per collection to preserve createdAt & safely handle terminal states / pruning
    const existingByCol = new Map<
      WorkspaceCollectionName,
      Map<string, { createdAt: unknown; estado?: string }>
    >();

    for (const entry of collectionEntries) {
      const snap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, entry.colName), where('ownerId', '==', ownerId))
      );
      const map = new Map<string, { createdAt: unknown; estado?: string }>();
      snap.forEach((d) => {
        const data = d.data();
        map.set(d.id, {
          createdAt: data.createdAt,
          estado: typeof data.estado === 'string' ? data.estado : undefined,
        });
      });
      existingByCol.set(entry.colName, map);
    }

    // Pre-delete existing docs in tasks/planTasks that are in terminal state so recreate passes rules cleanly
    for (const entry of collectionEntries) {
      if (entry.colName !== 'tasks' && entry.colName !== 'planTasks') continue;
      const existingMap = existingByCol.get(entry.colName);
      if (!existingMap) continue;
      for (const item of entry.docs) {
        const prev = existingMap.get(item.id);
        if (prev && (prev.estado === 'Listo' || prev.estado === 'Completado')) {
          currentBatch.delete(doc(db, 'workspaces', workspaceId, entry.colName, item.id));
          opCount += 1;
          existingMap.delete(item.id);
          await commitIfNeeded();
        }
      }
    }
    await commitIfNeeded(true);

    // Upsert all documents from state in safe <=400 batches
    for (const entry of collectionEntries) {
      const existingMap = existingByCol.get(entry.colName);
      for (const item of entry.docs) {
        const ref = doc(db, 'workspaces', workspaceId, entry.colName, item.id);
        const prev = existingMap?.get(item.id);
        currentBatch.set(ref, {
          ...item.payload,
          createdAt: prev?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
        await commitIfNeeded();
      }
    }
    await commitIfNeeded(true);

    // When performing full disaster-recovery restore, remove stale docs not present in backup
    if (exactMirror) {
      for (const entry of collectionEntries) {
        const existingMap = existingByCol.get(entry.colName);
        if (!existingMap) continue;
        const targetIds = new Set(entry.docs.map((d) => d.id));
        for (const existingId of existingMap.keys()) {
          if (!targetIds.has(existingId)) {
            currentBatch.delete(doc(db, 'workspaces', workspaceId, entry.colName, existingId));
            opCount += 1;
            await commitIfNeeded();
          }
        }
      }
      await commitIfNeeded(true);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}`);
  }
}

export async function clearWorkspaceCollectionsInFirestore(user: User): Promise<void> {
  const workspaceId = await ensureUserWorkspace(user);
  const ownerId = user.uid;
  const collectionsToClear: WorkspaceCollectionName[] = [
    'companies',
    'tasks',
    'planTasks',
    'payments',
    'metaReports',
    'marketingLogs',
    'marketingEspeciales',
    'marketingReelsSorteos',
    'fidelizaciones',
    'companyActivities',
    'cobranzaEvents',
    'cobranzaResets',
    'calendarLinks',
    'recurringAlerts',
  ];

  const BATCH_LIMIT = 400;
  let currentBatch = writeBatch(db);
  let opCount = 0;

  const commitIfNeeded = async (force = false) => {
    if (opCount === 0) return;
    if (force || opCount >= BATCH_LIMIT) {
      await currentBatch.commit();
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  };

  try {
    for (const colName of collectionsToClear) {
      const snap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, colName), where('ownerId', '==', ownerId))
      );
      for (const docSnap of snap.docs) {
        currentBatch.delete(doc(db, 'workspaces', workspaceId, colName, docSnap.id));
        opCount += 1;
        await commitIfNeeded();
      }
    }
    await commitIfNeeded(true);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}`);
  }
}

export async function syncUniversalImportToFirestore(
  user: User,
  payload: UniversalImportCommitPayload
): Promise<void> {
  const workspaceId = await ensureUserWorkspace(user);
  const ownerId = user.uid;

  const entries: Array<{
    colName: WorkspaceCollectionName;
    created: Array<{ id: string; data: Record<string, unknown> }>;
    updated: Array<{ id: string; data: Record<string, unknown> }>;
  }> = [
    {
      colName: 'companies',
      created: payload.companies.created.map((c) => ({
        id: c.id.replace(/[^a-zA-Z0-9_-]/g, '') || `emp_${Date.now()}`,
        data: toCompanyDoc(c, ownerId, workspaceId),
      })),
      updated: payload.companies.updated.map((c) => ({
        id: c.id.replace(/[^a-zA-Z0-9_-]/g, ''),
        data: toCompanyDoc(c, ownerId, workspaceId),
      })),
    },
    {
      colName: 'payments',
      created: payload.payments.created.map((p) => ({
        id: p.id.replace(/[^a-zA-Z0-9_-]/g, '') || `pay_${Date.now()}`,
        data: toPaymentDoc(p, ownerId, workspaceId),
      })),
      updated: payload.payments.updated.map((p) => ({
        id: p.id.replace(/[^a-zA-Z0-9_-]/g, ''),
        data: toPaymentDoc(p, ownerId, workspaceId),
      })),
    },
    {
      colName: 'companyActivities',
      created: payload.companyActivities.created.map((a) => ({
        id: a.id.replace(/[^a-zA-Z0-9_-]/g, '') || `act_${Date.now()}`,
        data: toCompanyActivityDoc(a, ownerId, workspaceId),
      })),
      updated: payload.companyActivities.updated.map((a) => ({
        id: a.id.replace(/[^a-zA-Z0-9_-]/g, ''),
        data: toCompanyActivityDoc(a, ownerId, workspaceId),
      })),
    },
    {
      colName: 'fidelizaciones',
      created: payload.fidelizaciones.created.map((f) => ({
        id: f.id.replace(/[^a-zA-Z0-9_-]/g, '') || `fid_${Date.now()}`,
        data: toFidelizacionDoc(f, ownerId, workspaceId),
      })),
      updated: payload.fidelizaciones.updated.map((f) => ({
        id: f.id.replace(/[^a-zA-Z0-9_-]/g, ''),
        data: toFidelizacionDoc(f, ownerId, workspaceId),
      })),
    },
    {
      colName: 'planTasks',
      created: payload.planTasks.created.map((t) => ({
        id: t.id.replace(/[^a-zA-Z0-9_-]/g, '') || `plan_${Date.now()}`,
        data: toPlanTaskDoc(t, ownerId, workspaceId),
      })),
      updated: payload.planTasks.updated.map((t) => ({
        id: t.id.replace(/[^a-zA-Z0-9_-]/g, ''),
        data: toPlanTaskDoc(t, ownerId, workspaceId),
      })),
    },
    {
      colName: 'cobranzaEvents',
      created: payload.cobranzaEvents.created.map((ev) => ({
        id: ev.id.replace(/[^a-zA-Z0-9_-]/g, '') || `cev_${Date.now()}`,
        data: toCobranzaEventDoc(ev, ownerId, workspaceId),
      })),
      updated: payload.cobranzaEvents.updated.map((ev) => ({
        id: ev.id.replace(/[^a-zA-Z0-9_-]/g, ''),
        data: toCobranzaEventDoc(ev, ownerId, workspaceId),
      })),
    },
  ];

  const BATCH_LIMIT = 400;
  let currentBatch = writeBatch(db);
  let opCount = 0;

  const commitIfNeeded = async (force = false) => {
    if (opCount === 0) return;
    if (force || opCount >= BATCH_LIMIT) {
      await currentBatch.commit();
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  };

  try {
    // Only fetch existing metadata for collections that actually have updates
    const existingByCol = new Map<
      WorkspaceCollectionName,
      Map<string, { createdAt: unknown; estado?: string }>
    >();

    for (const entry of entries) {
      if (entry.updated.length === 0) continue;
      const snap = await getDocs(
        query(collection(db, 'workspaces', workspaceId, entry.colName), where('ownerId', '==', ownerId))
      );
      const map = new Map<string, { createdAt: unknown; estado?: string }>();
      snap.forEach((d) => {
        const data = d.data();
        map.set(d.id, {
          createdAt: data.createdAt,
          estado: typeof data.estado === 'string' ? data.estado : undefined,
        });
      });
      existingByCol.set(entry.colName, map);
    }

    // Handle terminal-state planTasks updates safely before writing
    const planEntry = entries.find((e) => e.colName === 'planTasks');
    const existingPlans = existingByCol.get('planTasks');
    if (planEntry && existingPlans) {
      for (const item of planEntry.updated) {
        const prev = existingPlans.get(item.id);
        if (prev && prev.estado === 'Completado') {
          currentBatch.delete(doc(db, 'workspaces', workspaceId, 'planTasks', item.id));
          opCount += 1;
          existingPlans.delete(item.id);
          await commitIfNeeded();
        }
      }
      await commitIfNeeded(true);
    }

    // Write all created and updated entities in safe <=400 batches
    for (const entry of entries) {
      for (const item of entry.created) {
        const ref = doc(db, 'workspaces', workspaceId, entry.colName, item.id);
        currentBatch.set(ref, {
          ...item.data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
        await commitIfNeeded();
      }

      const existingMap = existingByCol.get(entry.colName);
      for (const item of entry.updated) {
        if (!item.id) continue;
        const ref = doc(db, 'workspaces', workspaceId, entry.colName, item.id);
        const prev = existingMap?.get(item.id);
        currentBatch.set(ref, {
          ...item.data,
          createdAt: prev?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
        await commitIfNeeded();
      }
    }

    await commitIfNeeded(true);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}`);
  }
}

export type WorkspaceCollectionName =
  | 'companies'
  | 'tasks'
  | 'planTasks'
  | 'payments'
  | 'metaReports'
  | 'marketingLogs'
  | 'marketingEspeciales'
  | 'marketingReelsSorteos'
  | 'fidelizaciones'
  | 'companyActivities'
  | 'cobranzaEvents'
  | 'cobranzaResets'
  | 'calendarLinks'
  | 'recurringAlerts';

export type WorkspaceEntity =
  | Company
  | WeeklyTask
  | PlanTask
  | PaymentRecord
  | MetaReport
  | MarketingLog
  | MarketingEspecial
  | MarketingReelSorteo
  | FidelizacionRecord
  | CompanyActivityRecord
  | CobranzaEvent
  | CobranzaResetRecord
  | TaskCalendarLink
  | RecurringAlert;

export async function upsertEntityInFirestore(
  user: User,
  colName: WorkspaceCollectionName,
  id: string,
  entity: WorkspaceEntity
): Promise<void> {
  const workspaceId = user.uid;
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  const docPath = `workspaces/${workspaceId}/${colName}/${safeId}`;
  const ref = doc(db, 'workspaces', workspaceId, colName, safeId);

  let payload: Record<string, unknown>;
  if (colName === 'companies') payload = toCompanyDoc(entity as Company, user.uid, workspaceId);
  else if (colName === 'tasks') payload = toTaskDoc(entity as WeeklyTask, user.uid, workspaceId);
  else if (colName === 'planTasks') payload = toPlanTaskDoc(entity as PlanTask, user.uid, workspaceId);
  else if (colName === 'payments') payload = toPaymentDoc(entity as PaymentRecord, user.uid, workspaceId);
  else if (colName === 'metaReports') payload = toMetaReportDoc(entity as MetaReport, user.uid, workspaceId);
  else if (colName === 'marketingEspeciales') payload = toMarketingEspecialDoc(entity as MarketingEspecial, user.uid, workspaceId);
  else if (colName === 'marketingReelsSorteos') payload = toMarketingReelSorteoDoc(entity as MarketingReelSorteo, user.uid, workspaceId);
  else if (colName === 'fidelizaciones') payload = toFidelizacionDoc(entity as FidelizacionRecord, user.uid, workspaceId);
  else if (colName === 'companyActivities') payload = toCompanyActivityDoc(entity as CompanyActivityRecord, user.uid, workspaceId);
  else if (colName === 'cobranzaEvents') payload = toCobranzaEventDoc(entity as CobranzaEvent, user.uid, workspaceId);
  else if (colName === 'cobranzaResets') payload = toCobranzaResetDoc(entity as CobranzaResetRecord, user.uid, workspaceId);
  else if (colName === 'calendarLinks') payload = toCalendarLinkDoc(entity as TaskCalendarLink, user.uid, workspaceId);
  else if (colName === 'recurringAlerts') payload = toRecurringAlertDoc(entity as RecurringAlert, user.uid, workspaceId);
  else payload = toMarketingLogDoc(entity as MarketingLog, user.uid, workspaceId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      await setDoc(ref, {
        ...payload,
        createdAt: existingData.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteEntityInFirestore(
  user: User,
  colName: WorkspaceCollectionName,
  id: string
): Promise<void> {
  const workspaceId = user.uid;
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  const docPath = `workspaces/${workspaceId}/${colName}/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, colName, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function subscribeWorkspace(
  user: User,
  callbacks: {
    onConfig?: (config: CompanyConfig | null) => void;
    onCalendarConfig?: (calendarConfig: GoogleCalendarConfig | null) => void;
    onCompanies: (items: Company[]) => void;
    onTasks: (items: WeeklyTask[]) => void;
    onPlanTasks: (items: PlanTask[]) => void;
    onPayments: (items: PaymentRecord[]) => void;
    onMetaReports: (items: MetaReport[]) => void;
    onMarketingLogs: (items: MarketingLog[]) => void;
    onMarketingEspeciales: (items: MarketingEspecial[]) => void;
    onMarketingReelsSorteos: (items: MarketingReelSorteo[]) => void;
    onFidelizaciones: (items: FidelizacionRecord[]) => void;
    onCompanyActivities: (items: CompanyActivityRecord[]) => void;
    onCobranzaEvents: (items: CobranzaEvent[]) => void;
    onCobranzaResets: (items: CobranzaResetRecord[]) => void;
    onCalendarLinks?: (items: TaskCalendarLink[]) => void;
    onRecurringAlerts?: (items: RecurringAlert[]) => void;
  }
): () => void {
  const workspaceId = user.uid;
  const unsubs: Array<() => void> = [];

  if (callbacks.onConfig || callbacks.onCalendarConfig) {
    const wsRef = doc(db, 'workspaces', workspaceId);
    const unsubWs = onSnapshot(
      wsRef,
      (snap) => {
        const data = snap.data();
        if (data?.config && typeof data.config === 'object') {
          callbacks.onConfig?.(data.config as CompanyConfig);
        }
        if (data?.calendarConfig && typeof data.calendarConfig === 'object') {
          callbacks.onCalendarConfig?.(
            normalizeCalendarConfig(data.calendarConfig as Partial<GoogleCalendarConfig>)
          );
        }
      },
      (error) => {
        console.error('Error escuchando configuración del workspace:', error);
      }
    );
    unsubs.push(unsubWs);
  }

  const sub = <T extends { id: string }>(
    colName: WorkspaceCollectionName,
    handler: (items: T[]) => void
  ) => {
    const path = `workspaces/${workspaceId}/${colName}`;
    const q = query(collection(db, 'workspaces', workspaceId, colName), where('ownerId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T);
        handler(rows);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    unsubs.push(unsub);
  };

  sub<Company>('companies', callbacks.onCompanies);
  sub<WeeklyTask>('tasks', callbacks.onTasks);
  sub<PlanTask>('planTasks', callbacks.onPlanTasks);
  sub<PaymentRecord>('payments', callbacks.onPayments);
  sub<MetaReport>('metaReports', callbacks.onMetaReports);
  sub<MarketingLog>('marketingLogs', callbacks.onMarketingLogs);
  sub<MarketingEspecial>('marketingEspeciales', callbacks.onMarketingEspeciales);
  sub<MarketingReelSorteo>('marketingReelsSorteos', callbacks.onMarketingReelsSorteos);
  sub<FidelizacionRecord>('fidelizaciones', callbacks.onFidelizaciones);
  sub<CompanyActivityRecord>('companyActivities', callbacks.onCompanyActivities);
  sub<CobranzaEvent>('cobranzaEvents', callbacks.onCobranzaEvents);
  sub<CobranzaResetRecord>('cobranzaResets', callbacks.onCobranzaResets);
  if (callbacks.onCalendarLinks) {
    sub<TaskCalendarLink>('calendarLinks', (rows) => {
      const normalized = rows
        .map((r) => normalizeTaskCalendarLink(r))
        .filter((r): r is TaskCalendarLink => Boolean(r));
      callbacks.onCalendarLinks?.(normalized);
    });
  }
  if (callbacks.onRecurringAlerts) {
    sub<RecurringAlert>('recurringAlerts', (rows) => {
      const normalized = rows
        .map((r) => normalizeRecurringAlert(r))
        .filter((r): r is RecurringAlert => Boolean(r));
      callbacks.onRecurringAlerts?.(normalized);
    });
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}
