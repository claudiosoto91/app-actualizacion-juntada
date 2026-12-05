import type { GoogleCalendarConfig, TaskCalendarLink } from './calendar';
import type { RecurringAlert } from './alerts';

export type TeamMember = 'Ramiro' | 'Marketing' | 'Miguel' | 'Nahuel';

export interface TeamProfile {
  id: TeamMember;
  label: string;
  role: string;
  area: 'Dirección' | 'Comercial' | 'Cobranzas' | 'Marketing';
  initials: string;
}

export type ViewId =
  | 'dashboard'
  | 'planificacion'
  | 'alertas'
  | 'empresas'
  | 'cobranzas'
  | 'marketing'
  | 'datos'
  | 'configuracion';

export interface CompanyConfig {
  brandName: string;
  brandSubtitle: string;
  primaryColor: string;
  teamPin: string;
  rubros: string[];
  marketingChannels: string[];
  weeklyChecklistItems: string[];
}

export const DEFAULT_COMPANY_CONFIG: CompanyConfig = {
  brandName: 'Bonus Ticket',
  brandSubtitle: 'Central de Gestión',
  primaryColor: '#E52421',
  teamPin: '2026',
  rubros: [
    'Salud y Clínicas',
    'Educación y Universidades',
    'Industria y Logística',
    'Comercio y Retail',
    'Servicios Profesionales',
    'Gastronomía y Turismo',
    'Construcción e Inmobiliaria',
    'Tecnología y Software',
  ],
  marketingChannels: [
    'Instagram',
    'LinkedIn',
    'WhatsApp Difusión',
    'Email Marketing',
    'Google Ads / Meta Ads',
    'Material Impreso / Eventos',
  ],
  weeklyChecklistItems: [
    'Publicaciones y agenda de redes al día',
    'Envío de newsletter / kit comercial semanal',
    'Seguimiento de pauta digital (Ads) y conversiones',
    'Revisión de entregables con área Comercial',
  ],
};

export type CompanyStatus =
  | 'Activa'
  | 'Prospecto'
  | 'Prospecto rechazada'
  | 'Dado de baja'
  | 'Otros';

export const COMPANY_STATUS_OPTIONS: Array<{ value: CompanyStatus; label: string }> = [
  { value: 'Activa', label: 'Clientes Activos' },
  { value: 'Prospecto', label: 'Prospectos (Pendientes de activación)' },
  { value: 'Prospecto rechazada', label: 'Prospectos rechazados' },
  { value: 'Dado de baja', label: 'Clientes dados de baja' },
  { value: 'Otros', label: 'Otros' },
];

export type FidelizacionTipo =
  | 'Visita'
  | 'Llamada'
  | 'Reunión presencial'
  | 'Reunión virtual'
  | 'Evento'
  | 'Otros';

export const FIDELIZACION_TIPOS: FidelizacionTipo[] = [
  'Visita',
  'Llamada',
  'Reunión presencial',
  'Reunión virtual',
  'Evento',
  'Otros',
];

export interface FidelizacionRecord {
  id: string;
  empresaId: string;
  empresaNombre: string;
  fecha: string; // YYYY-MM-DD
  tipo: FidelizacionTipo;
  notas?: string;
  planTaskId?: string;
}

export type CompanyActivityType =
  | 'Creación'
  | 'Paso a Activa'
  | 'Baja'
  | 'Cambio de estado'
  | 'Eliminación';

export const COMPANY_ACTIVITY_TYPES: CompanyActivityType[] = [
  'Creación',
  'Paso a Activa',
  'Baja',
  'Cambio de estado',
  'Eliminación',
];

export interface CompanyActivityRecord {
  id: string;
  empresaId: string;
  empresaNombre: string;
  tipo: CompanyActivityType;
  fecha: string; // YYYY-MM-DD
  detalle: string;
  estadoAnterior?: string;
  estadoNuevo?: string;
}

export type LoyaltyLevel = 'Fidelización Presencial' | 'Difusión masiva WhatsApp/Email';
export type FormulaAumento = 'porcentaje' | 'ipc' | 'monto_fijo' | 'nuevo_valor';
export type FrecuenciaActualizacion = 'Mensual' | 'Bimestral' | 'Trimestral' | 'Semestral' | 'Manual';

export const FRECUENCIA_ACTUALIZACION_OPTIONS: FrecuenciaActualizacion[] = [
  'Mensual',
  'Bimestral',
  'Trimestral',
  'Semestral',
  'Manual',
];

export interface Company {
  id: string;
  nombre: string;
  cuit?: string;
  rubro?: string;
  estado: CompanyStatus;
  localidad: string;
  direccion: string;
  lat: number;
  lng: number;
  empleados: number;
  contactoPrincipal: string;
  telefonoPrincipal: string;
  contactoDifusion: string;
  telefonoDifusion?: string;
  mailDifusion: string;
  linkBaseEmpleados: string;
  fechaBaseEmpleados?: string; // YYYY-MM-DD
  linkContrato: string;
  linkPropuesta: string;
  nivelFidelizacion: LoyaltyLevel;
  // Sección 2 — Información para Facturar
  contactoCobranza: string;
  telefonoCobro: string;
  mailCobro: string;
  diaVencimiento?: string;
  facturacionControlada?: boolean;
  precioIndividual: number;
  proximaFechaFacturar?: string; // YYYY-MM-DD
  fechaProximoAumento: string; // YYYY-MM-DD
  frecuenciaActualizacion?: FrecuenciaActualizacion;
  formulaAumento: FormulaAumento;
  valorAumento: number;
  // Baja de cliente
  fechaBaja?: string; // YYYY-MM-DD
  motivoBaja?: string;
}

export type TaskStatus = 'Pendiente' | 'En Proceso' | 'Vencida' | 'Listo';

export interface WeeklyTask {
  id: string;
  titulo: string;
  responsable: TeamMember;
  empresaId?: string;
  empresaNombre?: string;
  fecha: string; // YYYY-MM-DD
  estado: TaskStatus;
  notas?: string;
}

export type PlanSector = 'Marketing' | 'Cobranzas' | 'Comercios' | 'Empresas' | 'General';
export type PlanColumnStatus = 'Pendiente' | 'En Proceso' | 'Completado';
export type PlanPriority = 'Baja' | 'Media' | 'Alta';

export interface PlanTask {
  id: string;
  titulo: string;
  sector: PlanSector | '';
  sectores: PlanSector[];
  fechaObjetivo: string; // YYYY-MM-DD
  semana: string;
  prioridad: PlanPriority;
  estado: PlanColumnStatus;
  empresaId?: string;
  empresaNombre?: string;
  linkDrive?: string;
}

export type PaymentStatus = 'Al día' | 'Parcial' | 'Pendiente' | 'Vencida';

export interface PaymentRecord {
  id: string;
  empresaId: string;
  periodo: string; // YYYY-MM
  montoFacturado: number;
  montoCobrado: number;
  retenciones: number;
  estado: PaymentStatus;
  fechaPago: string;
  fechaVencimiento: string;
  numeroFactura: string;
  medioPago: string;
  observaciones: string;
  marcadoFacturar?: boolean;
  facturada?: boolean;
  fechaFacturacion?: string; // YYYY-MM-DD
  loteId?: string;
}

export type CobranzaEventType = 'Pago' | 'Cambio de tarifa' | 'Lote facturado' | 'Compromiso';

export interface CobranzaEvent {
  id: string;
  empresaId: string;
  empresaNombre: string;
  periodo: string; // YYYY-MM
  fecha: string; // YYYY-MM-DD
  tipo: CobranzaEventType;
  monto?: number;
  retenciones?: number;
  detalle: string;
  loteId?: string;
}

export interface CobranzaResetItem {
  paymentId: string;
  empresaId: string;
  empresaNombre: string;
  cuit: string;
  empleados: number;
  precioIndividual: number;
  montoFacturado: number;
  montoCobrado: number;
  retenciones: number;
  saldoPendiente: number;
  estado: PaymentStatus;
  fechaPago: string;
  fechaVencimiento: string;
  numeroFactura: string;
  medioPago: string;
  observaciones: string;
  marcadoFacturar: boolean;
  facturada: boolean;
  fechaFacturacion?: string;
  loteId: string;
}

export interface CobranzaResetRecord {
  id: string;
  periodo: string; // YYYY-MM
  fecha: string; // YYYY-MM-DD
  hora: string; // HH:mm
  motivo: string;
  totalClientes: number;
  totalFacturado: number;
  totalCobrado: number;
  totalRetenciones: number;
  totalSaldoPendiente: number;
  pagadas: number;
  parciales: number;
  vencidas: number;
  items: CobranzaResetItem[];
}

export type MetaReportOrigin = 'CSV Meta' | 'Gemini Vision' | 'Manual';

export interface MetaReport {
  id: string;
  periodo: string;
  fechaCarga: string; // YYYY-MM-DD
  origen: MetaReportOrigin;
  alcance: number;
  visualizaciones: number;
  visitasPerfil: number;
  interacciones: number;
  clicsEnlace: number;
  nuevosSeguidores: number;
  analisisEjecutivo: string;
}

export type MarketingLogType =
  | 'Checklist Semanal'
  | 'Kit Difusión WhatsApp/Email'
  | 'Reel de Fidelización';

export interface MarketingLog {
  id: string;
  semana: string;
  grillaDiaria?: boolean;
  colaboraciones?: boolean;
  magoyaVideos?: boolean;
  promoDuplica?: boolean;
  checks?: Record<string, boolean>;
  tipoEntrega: MarketingLogType;
  empresaId?: string;
  empresaNombre?: string;
  fecha: string; // YYYY-MM-DD
  notas?: string;
}

export const MARKETING_CAMPAIGN_TYPES = [
  'Promoción Comercial',
  'Lanzamiento',
  'Evento / Activación',
  'Pauta Digital Ads',
  'Fecha Comercial',
] as const;

export type MarketingCampaignType = (typeof MARKETING_CAMPAIGN_TYPES)[number];

export const MARKETING_CAMPAIGN_STATUSES = ['Planificada', 'Activa', 'Finalizada'] as const;
export type MarketingCampaignStatus = (typeof MARKETING_CAMPAIGN_STATUSES)[number];

export const MARKETING_ESPECIAL_RUBROS = [
  'Gastronomía',
  'Heladería',
  'Indumentaria',
  'Tecnología',
  'Automotores',
  'Juguetería',
  'Cuidado Personal',
  'Peluquería',
  'Óptica',
  'Gimnasios',
  'Supermercados',
  'Carnicerías',
  'Congelados',
  'Pastas y Dulces',
] as const;

export type MarketingEspecialRubro = string;

export interface MarketingEspecial {
  id: string;
  nombre: string;
  tipo?: MarketingCampaignType;
  estado?: MarketingCampaignStatus;
  fechaInicio: string; // YYYY-MM-DD
  fechaFin: string; // YYYY-MM-DD
  rubros: string[];
  video3DiasAntes: boolean;
  placa1DiaAntes: boolean;
  historiasDelDia: boolean;
  observaciones?: string;
}

export const MARKETING_DELIVERABLE_FORMATS = [
  'Video / Reel',
  'Carrusel / Post Destacado',
  'Kit Comercial WhatsApp / Emailing',
  'Diseño / Folletería',
  'Sorteo / Acción de Fidelización',
  'Post LinkedIn B2B',
] as const;

export type MarketingDeliverableFormat = (typeof MARKETING_DELIVERABLE_FORMATS)[number];

export const MARKETING_DELIVERABLE_OBJECTIVES = [
  'Marca',
  'Leads/Ventas',
  'Fidelización',
] as const;

export type MarketingDeliverableObjective = (typeof MARKETING_DELIVERABLE_OBJECTIVES)[number];

export const MARKETING_REEL_CATEGORIAS = MARKETING_DELIVERABLE_FORMATS;
export type MarketingReelCategoria = string;

export interface MarketingReelSorteo {
  id: string;
  fecha: string; // YYYY-MM-DD
  categoria: string; // Formato del entregable
  objetivo?: MarketingDeliverableObjective;
  canal?: string;
  titulo: string;
  empresaId?: string;
  empresaNombre?: string;
  enlace?: string;
}

export interface BonusTicketState {
  config: CompanyConfig;
  calendarConfig?: GoogleCalendarConfig;
  calendarLinks?: TaskCalendarLink[];
  recurringAlerts?: RecurringAlert[];
  companies: Company[];
  tasks: WeeklyTask[];
  planTasks: PlanTask[];
  payments: PaymentRecord[];
  metaReports: MetaReport[];
  marketingLogs: MarketingLog[];
  marketingEspeciales: MarketingEspecial[];
  marketingReelsSorteos: MarketingReelSorteo[];
  fidelizaciones: FidelizacionRecord[];
  companyActivities: CompanyActivityRecord[];
  cobranzaEvents: CobranzaEvent[];
  cobranzaResets: CobranzaResetRecord[];
}

export const TEAM_PROFILES: TeamProfile[] = [
  { id: 'Ramiro', label: 'Ramiro', role: 'Dirección General', area: 'Dirección', initials: 'RL' },
  { id: 'Marketing', label: 'Marketing', role: 'Redes, Difusión y Fidelización', area: 'Marketing', initials: 'MK' },
  { id: 'Miguel', label: 'Miguel - Empresas', role: 'Comercial y Territorio', area: 'Comercial', initials: 'ME' },
  { id: 'Nahuel', label: 'Nahuel - Cobranzas', role: 'Facturación y Finanzas', area: 'Cobranzas', initials: 'NC' },
];

export function getTeamMemberLabel(member: TeamMember): string {
  const found = TEAM_PROFILES.find((p) => p.id === member);
  return found ? found.label : member;
}

export function getTeamMemberArea(member: TeamMember): TeamProfile['area'] {
  const found = TEAM_PROFILES.find((p) => p.id === member);
  return found ? found.area : 'Dirección';
}

export const TUCUMAN_LOCALIDADES: Array<{ name: string; lat: number; lng: number }> = [
  { name: 'San Miguel de Tucumán', lat: -26.8241, lng: -65.2226 },
  { name: 'Yerba Buena', lat: -26.8167, lng: -65.3167 },
  { name: 'Tafí Viejo', lat: -26.7322, lng: -65.2597 },
  { name: 'Banda del Río Salí', lat: -26.8358, lng: -65.1656 },
  { name: 'Concepción', lat: -27.3458, lng: -65.5886 },
  { name: 'Alderetes', lat: -26.8167, lng: -65.1333 },
  { name: 'Lules', lat: -26.9228, lng: -65.3375 },
  { name: 'Monteros', lat: -27.1675, lng: -65.4983 },
];
