import * as XLSX from 'xlsx';
import {
  COMPANY_STATUS_OPTIONS,
  TUCUMAN_LOCALIDADES,
  type BonusTicketState,
  type CobranzaEvent,
  type CobranzaEventType,
  type Company,
  type CompanyActivityRecord,
  type CompanyActivityType,
  type CompanyStatus,
  type FidelizacionRecord,
  type FidelizacionTipo,
  type FormulaAumento,
  type FrecuenciaActualizacion,
  type LoyaltyLevel,
  type PaymentRecord,
  type PaymentStatus,
  type PlanColumnStatus,
  type PlanPriority,
  type PlanSector,
  type PlanTask,
  type TeamMember,
} from '../types';
import type {
  ActiveImportTargetId,
  AmbiguousCandidate,
  AnalyzedRow,
  FieldDiff,
  ImportExecutionReport,
  ImportMode,
  ImportTargetId,
  ModuleExecutionSummary,
  ParsedSheetRaw,
  ParsedWorkbook,
  RowResolution,
  SheetAnalysis,
  SheetCounts,
  SheetImportConfig,
  TargetSchemaDefinition,
  UniversalImportCommitPayload,
  WorkbookAnalysis,
} from '../types/importer';
import { CURRENT_PERIOD, CURRENT_PLAN_WEEK } from '../data/seedData';
import { sanitizeFirestoreId } from './calculations';

// ============================================================================
// 1. TARGET SCHEMAS & PERMISSIONS
// ============================================================================

export const ALLOWED_TARGETS_BY_MEMBER: Record<TeamMember, ActiveImportTargetId[]> = {
  Ramiro: [
    'companies',
    'payments',
    'companyActivities',
    'fidelizaciones',
    'planTasks',
    'cobranzaEvents',
  ],
  Miguel: ['companies', 'companyActivities', 'fidelizaciones', 'planTasks'],
  Nahuel: ['payments', 'cobranzaEvents', 'planTasks'],
  Marketing: ['fidelizaciones', 'planTasks'],
};

export function isTargetAllowedForMember(
  member: TeamMember,
  target: ImportTargetId
): boolean {
  if (target === 'ignore') return true;
  return ALLOWED_TARGETS_BY_MEMBER[member].includes(target);
}

export const IMPORT_TARGET_SCHEMAS: Record<ActiveImportTargetId, TargetSchemaDefinition> = {
  companies: {
    id: 'companies',
    label: 'Empresas (Ficha Maestra)',
    shortLabel: 'Empresas',
    description:
      'Datos comerciales, fiscales, ubicación, contactos, enlaces, tarifas, aumentos y bajas.',
    sheetKeywords: [
      'empresa',
      'empresas',
      'cliente',
      'clientes',
      'prospecto',
      'prospectos',
      'cartera',
      'ficha',
      'bajas',
      'rechazad',
      'padron',
      'base',
    ],
    requiredView: 'empresas',
    fields: [
      // Identificación y Comercial
      {
        key: 'nombre',
        label: 'Nombre / Razón Social',
        group: 'Identificación y Comercial',
        required: true,
        type: 'string',
        aliases: [
          'nombre',
          'empresa',
          'razon social',
          'nombre empresa',
          'cliente',
          'nombre cliente',
          'denominacion',
          'compania',
        ],
      },
      {
        key: 'cuit',
        label: 'CUIT',
        group: 'Identificación y Comercial',
        type: 'cuit',
        aliases: ['cuit', 'cuil', 'cuit cuil', 'nro cuit', 'numero cuit', 'identificacion fiscal', 'tax id'],
      },
      {
        key: 'estado',
        label: 'Estado de Empresa',
        group: 'Identificación y Comercial',
        type: 'enum',
        aliases: ['estado', 'estado empresa', 'estado cliente', 'situacion', 'status', 'etapa'],
      },
      {
        key: 'rubro',
        label: 'Rubro / Segmento',
        group: 'Identificación y Comercial',
        type: 'string',
        aliases: ['rubro', 'segmento', 'industria', 'categoria', 'actividad', 'sector comercial'],
      },
      {
        key: 'empleados',
        label: 'Cantidad de Empleados / Unidades',
        group: 'Identificación y Comercial',
        type: 'number',
        aliases: [
          'empleados',
          'cantidad empleados',
          'cant empleados',
          'personal',
          'unidades',
          'cantidad',
          'usuarios',
          'beneficiarios',
          'capita',
          'capitas',
          'dotacion',
        ],
      },
      // Ubicación
      {
        key: 'localidad',
        label: 'Localidad / Zona',
        group: 'Ubicación',
        type: 'string',
        aliases: ['localidad', 'ciudad', 'zona', 'municipio', 'partido'],
      },
      {
        key: 'direccion',
        label: 'Dirección',
        group: 'Ubicación',
        type: 'string',
        aliases: ['direccion', 'domicilio', 'calle', 'ubicacion'],
      },
      {
        key: 'lat',
        label: 'Latitud',
        group: 'Ubicación',
        type: 'number',
        aliases: ['lat', 'latitud', 'latitude'],
      },
      {
        key: 'lng',
        label: 'Longitud',
        group: 'Ubicación',
        type: 'number',
        aliases: ['lng', 'lon', 'longitud', 'longitude'],
      },
      // Contactos y Difusión
      {
        key: 'contactoPrincipal',
        label: 'Contacto Principal',
        group: 'Contactos y Difusión',
        type: 'string',
        aliases: [
          'contacto principal',
          'contacto',
          'referente',
          'responsable',
          'interlocutor',
          'contacto comercial',
          'contacto rrhh',
        ],
      },
      {
        key: 'telefonoPrincipal',
        label: 'Teléfono Principal',
        group: 'Contactos y Difusión',
        type: 'string',
        aliases: [
          'telefono principal',
          'telefono',
          'tel',
          'celular',
          'cel',
          'whatsapp',
          'telefono contacto',
          'telefono comercial',
        ],
      },
      {
        key: 'contactoDifusion',
        label: 'Contacto Difusión / Comunicación',
        group: 'Contactos y Difusión',
        type: 'string',
        aliases: ['contacto difusion', 'referente difusion', 'responsable difusion', 'contacto comunicacion'],
      },
      {
        key: 'telefonoDifusion',
        label: 'Teléfono Difusión',
        group: 'Contactos y Difusión',
        type: 'string',
        aliases: ['telefono difusion', 'tel difusion', 'whatsapp difusion', 'cel difusion'],
      },
      {
        key: 'mailDifusion',
        label: 'Email Difusión / Principal',
        group: 'Contactos y Difusión',
        type: 'string',
        aliases: [
          'mail difusion',
          'email difusion',
          'correo difusion',
          'mail',
          'email',
          'correo',
          'correo electronico',
        ],
      },
      // Enlaces y Fidelización
      {
        key: 'linkBaseEmpleados',
        label: 'Link Base de Empleados',
        group: 'Enlaces y Fidelización',
        type: 'url',
        aliases: ['link base empleados', 'base empleados', 'url base empleados', 'link nomina', 'nomina'],
      },
      {
        key: 'fechaBaseEmpleados',
        label: 'Fecha Base de Empleados',
        group: 'Enlaces y Fidelización',
        type: 'date',
        aliases: ['fecha base empleados', 'ultima base', 'fecha nomina', 'actualizacion nomina'],
      },
      {
        key: 'linkContrato',
        label: 'Link Contrato',
        group: 'Enlaces y Fidelización',
        type: 'url',
        aliases: ['link contrato', 'contrato', 'url contrato', 'convenio', 'link convenio'],
      },
      {
        key: 'linkPropuesta',
        label: 'Link Propuesta',
        group: 'Enlaces y Fidelización',
        type: 'url',
        aliases: ['link propuesta', 'propuesta', 'url propuesta', 'link presupuesto', 'propuesta comercial'],
      },
      {
        key: 'nivelFidelizacion',
        label: 'Nivel de Fidelización',
        group: 'Enlaces y Fidelización',
        type: 'enum',
        aliases: ['nivel fidelizacion', 'fidelizacion', 'modalidad fidelizacion', 'tipo fidelizacion'],
      },
      // Cobranzas y Facturación
      {
        key: 'contactoCobranza',
        label: 'Contacto Cobranza / Administración',
        group: 'Cobranzas y Facturación',
        type: 'string',
        aliases: [
          'contacto cobranza',
          'contacto cobranzas',
          'contacto cobro',
          'contacto facturacion',
          'contacto administracion',
          'administracion',
        ],
      },
      {
        key: 'telefonoCobro',
        label: 'Teléfono Cobranza',
        group: 'Cobranzas y Facturación',
        type: 'string',
        aliases: [
          'telefono cobro',
          'telefono cobranza',
          'tel cobro',
          'tel cobranza',
          'whatsapp cobro',
          'telefono facturacion',
        ],
      },
      {
        key: 'mailCobro',
        label: 'Email Cobranza / Facturación',
        group: 'Cobranzas y Facturación',
        type: 'string',
        aliases: [
          'mail cobro',
          'email cobro',
          'mail cobranza',
          'email cobranza',
          'mail facturacion',
          'email facturacion',
          'correo facturacion',
        ],
      },
      {
        key: 'diaVencimiento',
        label: 'Día de Vencimiento',
        group: 'Cobranzas y Facturación',
        type: 'string',
        aliases: ['dia vencimiento', 'vencimiento', 'vto', 'dia vto', 'dia pago'],
      },
      {
        key: 'facturacionControlada',
        label: 'Facturación Controlada',
        group: 'Cobranzas y Facturación',
        type: 'boolean',
        aliases: ['facturacion controlada', 'controlada', 'control facturacion', 'requiere control'],
      },
      {
        key: 'precioIndividual',
        label: 'Precio Individual ($)',
        group: 'Cobranzas y Facturación',
        type: 'number',
        aliases: [
          'precio individual',
          'precio unitario',
          'precio',
          'tarifa',
          'valor unitario',
          'valor individual',
          'abono unitario',
          'valor por empleado',
        ],
      },
      {
        key: 'proximaFechaFacturar',
        label: 'Próxima Fecha a Facturar',
        group: 'Cobranzas y Facturación',
        type: 'date',
        aliases: ['proxima fecha facturar', 'fecha facturar', 'proxima facturacion', 'fecha proxima factura'],
      },
      // Actualización de Tarifas
      {
        key: 'fechaProximoAumento',
        label: 'Fecha Próximo Aumento',
        group: 'Actualización de Tarifas',
        type: 'date',
        aliases: [
          'fecha proximo aumento',
          'proximo aumento',
          'fecha aumento',
          'proxima actualizacion',
          'fecha ajuste',
        ],
      },
      {
        key: 'frecuenciaActualizacion',
        label: 'Frecuencia de Actualización',
        group: 'Actualización de Tarifas',
        type: 'enum',
        aliases: ['frecuencia actualizacion', 'frecuencia aumento', 'frecuencia ajuste', 'frecuencia'],
      },
      {
        key: 'formulaAumento',
        label: 'Fórmula de Aumento',
        group: 'Actualización de Tarifas',
        type: 'enum',
        aliases: ['formula aumento', 'tipo aumento', 'metodo aumento', 'indice aumento', 'criterio aumento'],
      },
      {
        key: 'valorAumento',
        label: 'Valor de Aumento',
        group: 'Actualización de Tarifas',
        type: 'number',
        aliases: ['valor aumento', 'porcentaje aumento', 'aumento', 'monto aumento', 'ajuste'],
      },
      // Baja
      {
        key: 'fechaBaja',
        label: 'Fecha de Baja',
        group: 'Baja de Cliente',
        type: 'date',
        aliases: ['fecha baja', 'baja fecha', 'fecha de baja', 'fecha desvinculacion'],
      },
      {
        key: 'motivoBaja',
        label: 'Motivo de Baja',
        group: 'Baja de Cliente',
        type: 'string',
        aliases: ['motivo baja', 'motivo de baja', 'razon baja', 'causa baja', 'observaciones baja'],
      },
    ],
  },

  payments: {
    id: 'payments',
    label: 'Cobranzas y Facturación',
    shortLabel: 'Cobranzas',
    description: 'Registros mensuales de facturación, pagos cobrados, retenciones y vencimientos.',
    sheetKeywords: ['cobranza', 'cobranzas', 'pago', 'pagos', 'facturacion', 'facturas', 'cuentas'],
    requiredView: 'cobranzas',
    fields: [
      {
        key: 'empresaNombre',
        label: 'Nombre Empresa / Cliente',
        group: 'Vinculación',
        required: true,
        type: 'string',
        aliases: ['empresa', 'nombre empresa', 'cliente', 'razon social', 'nombre cliente', 'nombre'],
      },
      {
        key: 'empresaCuit',
        label: 'CUIT Empresa (opcional)',
        group: 'Vinculación',
        type: 'cuit',
        aliases: ['cuit', 'cuit empresa', 'cuit cliente'],
      },
      {
        key: 'periodo',
        label: 'Período (YYYY-MM)',
        group: 'Facturación',
        required: true,
        type: 'period',
        aliases: ['periodo', 'mes', 'mes facturado', 'periodo facturacion'],
      },
      {
        key: 'montoFacturado',
        label: 'Monto Facturado ($)',
        group: 'Facturación',
        type: 'number',
        aliases: ['monto facturado', 'facturado', 'importe facturado', 'total facturado', 'total', 'importe', 'monto'],
      },
      {
        key: 'montoCobrado',
        label: 'Monto Cobrado ($)',
        group: 'Cobro',
        type: 'number',
        aliases: ['monto cobrado', 'cobrado', 'pagado', 'importe cobrado', 'recibido', 'pago'],
      },
      {
        key: 'retenciones',
        label: 'Retenciones ($)',
        group: 'Cobro',
        type: 'number',
        aliases: ['retenciones', 'retencion', 'iibb', 'percepciones'],
      },
      {
        key: 'estado',
        label: 'Estado de Pago',
        group: 'Cobro',
        type: 'enum',
        aliases: ['estado', 'estado pago', 'estado cobranza', 'status', 'situacion'],
      },
      {
        key: 'fechaPago',
        label: 'Fecha de Pago',
        group: 'Fechas y Comprobante',
        type: 'date',
        aliases: ['fecha pago', 'fecha cobro', 'fecha de pago', 'pagado el'],
      },
      {
        key: 'fechaVencimiento',
        label: 'Fecha de Vencimiento',
        group: 'Fechas y Comprobante',
        type: 'date',
        aliases: ['fecha vencimiento', 'vencimiento', 'vto', 'fecha vto'],
      },
      {
        key: 'numeroFactura',
        label: 'Número de Factura',
        group: 'Fechas y Comprobante',
        type: 'string',
        aliases: ['numero factura', 'nro factura', 'factura', 'comprobante', 'nro comprobante', 'fc'],
      },
      {
        key: 'medioPago',
        label: 'Medio de Pago',
        group: 'Fechas y Comprobante',
        type: 'string',
        aliases: ['medio pago', 'medio de pago', 'forma pago', 'metodo pago', 'banco'],
      },
      {
        key: 'observaciones',
        label: 'Observaciones',
        group: 'Detalles',
        type: 'string',
        aliases: ['observaciones', 'notas', 'comentarios', 'detalle'],
      },
      {
        key: 'facturada',
        label: 'Facturada (Sí/No)',
        group: 'Detalles',
        type: 'boolean',
        aliases: ['facturada', 'esta facturada', 'emitida'],
      },
      {
        key: 'marcadoFacturar',
        label: 'Marcado para Facturar',
        group: 'Detalles',
        type: 'boolean',
        aliases: ['marcado facturar', 'para facturar', 'a facturar'],
      },
      {
        key: 'fechaFacturacion',
        label: 'Fecha de Facturación',
        group: 'Fechas y Comprobante',
        type: 'date',
        aliases: ['fecha facturacion', 'fecha factura', 'fecha emision'],
      },
      {
        key: 'loteId',
        label: 'Lote de Facturación',
        group: 'Detalles',
        type: 'string',
        aliases: ['lote', 'lote id', 'nro lote'],
      },
    ],
  },

  companyActivities: {
    id: 'companyActivities',
    label: 'Historial Comercial de Empresas',
    shortLabel: 'Historial Comercial',
    description: 'Movimientos históricos de empresas: altas, pasos a activa, cambios de estado y bajas.',
    sheetKeywords: ['historial', 'actividad', 'actividades', 'movimiento', 'movimientos', 'bitacora empresa', 'cambios'],
    requiredView: 'empresas',
    fields: [
      {
        key: 'empresaNombre',
        label: 'Nombre Empresa',
        group: 'Vinculación',
        required: true,
        type: 'string',
        aliases: ['empresa', 'nombre empresa', 'cliente', 'razon social', 'nombre'],
      },
      {
        key: 'empresaCuit',
        label: 'CUIT Empresa (opcional)',
        group: 'Vinculación',
        type: 'cuit',
        aliases: ['cuit', 'cuit empresa'],
      },
      {
        key: 'tipo',
        label: 'Tipo de Movimiento',
        group: 'Evento',
        type: 'enum',
        aliases: ['tipo', 'tipo movimiento', 'tipo actividad', 'accion', 'evento', 'motivo'],
      },
      {
        key: 'fecha',
        label: 'Fecha',
        group: 'Evento',
        required: true,
        type: 'date',
        aliases: ['fecha', 'fecha movimiento', 'fecha actividad', 'dia'],
      },
      {
        key: 'detalle',
        label: 'Detalle / Descripción',
        group: 'Evento',
        required: true,
        type: 'string',
        aliases: ['detalle', 'descripcion', 'notas', 'observaciones', 'comentario', 'resumen'],
      },
      {
        key: 'estadoAnterior',
        label: 'Estado Anterior',
        group: 'Estados',
        type: 'string',
        aliases: ['estado anterior', 'desde estado', 'de estado', 'anterior'],
      },
      {
        key: 'estadoNuevo',
        label: 'Estado Nuevo',
        group: 'Estados',
        type: 'string',
        aliases: ['estado nuevo', 'hacia estado', 'a estado', 'nuevo estado'],
      },
    ],
  },

  fidelizaciones: {
    id: 'fidelizaciones',
    label: 'Acciones de Fidelización',
    shortLabel: 'Fidelización',
    description: 'Visitas, llamadas, reuniones presenciales/virtuales y eventos vinculados a empresas.',
    sheetKeywords: ['fidelizacion', 'fidelizaciones', 'visita', 'visitas', 'reunion', 'reuniones', 'acciones'],
    requiredView: 'empresas',
    fields: [
      {
        key: 'empresaNombre',
        label: 'Nombre Empresa',
        group: 'Vinculación',
        required: true,
        type: 'string',
        aliases: ['empresa', 'nombre empresa', 'cliente', 'razon social', 'nombre'],
      },
      {
        key: 'empresaCuit',
        label: 'CUIT Empresa (opcional)',
        group: 'Vinculación',
        type: 'cuit',
        aliases: ['cuit', 'cuit empresa'],
      },
      {
        key: 'fecha',
        label: 'Fecha de Acción',
        group: 'Acción',
        required: true,
        type: 'date',
        aliases: ['fecha', 'fecha accion', 'fecha visita', 'fecha reunion', 'dia'],
      },
      {
        key: 'tipo',
        label: 'Tipo de Acción',
        group: 'Acción',
        type: 'enum',
        aliases: ['tipo', 'tipo accion', 'accion', 'modalidad', 'canal', 'categoria'],
      },
      {
        key: 'notas',
        label: 'Notas / Resultado',
        group: 'Acción',
        type: 'string',
        aliases: ['notas', 'detalle', 'observaciones', 'descripcion', 'resultado', 'comentarios'],
      },
    ],
  },

  planTasks: {
    id: 'planTasks',
    label: 'Tareas Comerciales / Planificación',
    shortLabel: 'Tareas',
    description: 'Tareas semanales, seguimientos comerciales y pendientes por área vinculados a empresas.',
    sheetKeywords: ['tarea', 'tareas', 'planificacion', 'pendiente', 'pendientes', 'seguimiento', 'agenda'],
    requiredView: 'planificacion',
    fields: [
      {
        key: 'titulo',
        label: 'Título de la Tarea',
        group: 'Tarea',
        required: true,
        type: 'string',
        aliases: ['titulo', 'tarea', 'nombre tarea', 'descripcion', 'asunto', 'actividad', 'pendiente'],
      },
      {
        key: 'sectores',
        label: 'Área / Sectores',
        group: 'Tarea',
        type: 'list',
        aliases: ['sector', 'sectores', 'area', 'areas', 'responsable', 'equipo'],
      },
      {
        key: 'fechaObjetivo',
        label: 'Fecha Objetivo',
        group: 'Planificación',
        type: 'date',
        aliases: ['fecha objetivo', 'fecha', 'fecha limite', 'vencimiento', 'dia'],
      },
      {
        key: 'semana',
        label: 'Semana',
        group: 'Planificación',
        type: 'string',
        aliases: ['semana', 'periodo semanal'],
      },
      {
        key: 'prioridad',
        label: 'Prioridad',
        group: 'Planificación',
        type: 'enum',
        aliases: ['prioridad', 'urgencia', 'importancia'],
      },
      {
        key: 'estado',
        label: 'Estado',
        group: 'Planificación',
        type: 'enum',
        aliases: ['estado', 'status', 'situacion', 'avance'],
      },
      {
        key: 'empresaNombre',
        label: 'Empresa Vinculada (opcional)',
        group: 'Vinculación',
        type: 'string',
        aliases: ['empresa', 'nombre empresa', 'cliente', 'razon social'],
      },
      {
        key: 'empresaCuit',
        label: 'CUIT Empresa (opcional)',
        group: 'Vinculación',
        type: 'cuit',
        aliases: ['cuit', 'cuit empresa'],
      },
      {
        key: 'linkDrive',
        label: 'Enlace / Drive',
        group: 'Adjuntos',
        type: 'url',
        aliases: ['link drive', 'drive', 'enlace', 'link', 'url', 'documento'],
      },
    ],
  },

  cobranzaEvents: {
    id: 'cobranzaEvents',
    label: 'Eventos / Historial de Cobranzas',
    shortLabel: 'Eventos Cobranza',
    description: 'Pagos parciales, compromisos de pago, cambios de tarifa y lotes facturados.',
    sheetKeywords: ['evento cobranza', 'eventos cobranza', 'historial cobranza', 'compromiso', 'compromisos', 'movimientos cobranza'],
    requiredView: 'cobranzas',
    fields: [
      {
        key: 'empresaNombre',
        label: 'Nombre Empresa',
        group: 'Vinculación',
        required: true,
        type: 'string',
        aliases: ['empresa', 'nombre empresa', 'cliente', 'razon social', 'nombre'],
      },
      {
        key: 'empresaCuit',
        label: 'CUIT Empresa (opcional)',
        group: 'Vinculación',
        type: 'cuit',
        aliases: ['cuit', 'cuit empresa'],
      },
      {
        key: 'periodo',
        label: 'Período (YYYY-MM)',
        group: 'Evento',
        type: 'period',
        aliases: ['periodo', 'mes'],
      },
      {
        key: 'fecha',
        label: 'Fecha',
        group: 'Evento',
        required: true,
        type: 'date',
        aliases: ['fecha', 'fecha evento', 'dia'],
      },
      {
        key: 'tipo',
        label: 'Tipo de Evento',
        group: 'Evento',
        type: 'enum',
        aliases: ['tipo', 'tipo evento', 'evento', 'accion'],
      },
      {
        key: 'monto',
        label: 'Monto ($)',
        group: 'Importes',
        type: 'number',
        aliases: ['monto', 'importe', 'valor', 'pago'],
      },
      {
        key: 'retenciones',
        label: 'Retenciones ($)',
        group: 'Importes',
        type: 'number',
        aliases: ['retenciones', 'retencion'],
      },
      {
        key: 'detalle',
        label: 'Detalle',
        group: 'Evento',
        type: 'string',
        aliases: ['detalle', 'observaciones', 'descripcion', 'notas'],
      },
      {
        key: 'loteId',
        label: 'Lote ID',
        group: 'Evento',
        type: 'string',
        aliases: ['lote', 'lote id'],
      },
    ],
  },
};

export const ALL_TARGET_OPTIONS: Array<{ id: ImportTargetId; label: string }> = [
  { id: 'companies', label: IMPORT_TARGET_SCHEMAS.companies.label },
  { id: 'payments', label: IMPORT_TARGET_SCHEMAS.payments.label },
  { id: 'companyActivities', label: IMPORT_TARGET_SCHEMAS.companyActivities.label },
  { id: 'fidelizaciones', label: IMPORT_TARGET_SCHEMAS.fidelizaciones.label },
  { id: 'planTasks', label: IMPORT_TARGET_SCHEMAS.planTasks.label },
  { id: 'cobranzaEvents', label: IMPORT_TARGET_SCHEMAS.cobranzaEvents.label },
  { id: 'ignore', label: 'Omitir esta hoja' },
];

// ============================================================================
// 2. NORMALIZATION & PARSING HELPERS
// ============================================================================

export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function cleanCellString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatDateYMD(value);
  }
  return String(value).replace(/\u00A0/g, ' ').trim();
}

export function isNonEmptyCell(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  return String(value).replace(/\u00A0/g, ' ').trim().length > 0;
}

export function normalizeCuitDigits(value: unknown): string {
  const digits = cleanCellString(value).replace(/\D/g, '');
  return digits.length === 11 ? digits : '';
}

export function formatCuit(value: unknown): { formatted: string; digits: string; warning?: string } {
  const raw = cleanCellString(value);
  if (!raw) return { formatted: '', digits: '' };
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 11) {
    return {
      formatted: `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`,
      digits,
    };
  }
  return {
    formatted: raw,
    digits: '',
    warning: `CUIT "${raw}" no tiene 11 dígitos exactos (se guardará el texto sin vincular por CUIT).`,
  };
}

export function parseSmartNumber(value: unknown): { value: number | null; warning?: string } {
  if (value === null || value === undefined) return { value: null };
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { value } : { value: null, warning: 'Número inválido' };
  }
  const raw = cleanCellString(value);
  if (!raw) return { value: null };

  const stripped = raw
    .replace(/ars|usd|\$|%/gi, '')
    .replace(/\s+/g, '')
    .trim();

  if (!stripped) return { value: null };

  // Argentine format: 1.250.500,75 or 1.250,50
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(stripped)) {
    const num = Number(stripped.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(num) ? { value: num } : { value: null, warning: `Número no reconocido: "${raw}"` };
  }
  // US format: 1,250,500.75
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(stripped)) {
    const num = Number(stripped.replace(/,/g, ''));
    return Number.isFinite(num) ? { value: num } : { value: null, warning: `Número no reconocido: "${raw}"` };
  }
  // Single comma decimal: 12,5
  if (/^-?\d+,\d+$/.test(stripped)) {
    const num = Number(stripped.replace(',', '.'));
    return Number.isFinite(num) ? { value: num } : { value: null, warning: `Número no reconocido: "${raw}"` };
  }
  const num = Number(stripped);
  if (Number.isFinite(num)) return { value: num };
  return { value: null, warning: `Número no reconocido: "${raw}"` };
}

function formatDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseSmartDate(value: unknown): { value: string; warning?: string } {
  if (value === null || value === undefined) return { value: '' };
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { value: formatDateYMD(value) };
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 90000) {
    // Excel serial date
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return {
        value: `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(
          parsed.d
        ).padStart(2, '0')}`,
      };
    }
  }
  const raw = cleanCellString(value);
  if (!raw) return { value: '' };

  // YYYY-MM-DD or ISO timestamp
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        value: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (Argentina standard)
  const arMatch = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (arMatch) {
    const d = Number(arMatch[1]);
    const m = Number(arMatch[2]);
    let y = Number(arMatch[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        value: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
  }

  return { value: '', warning: `Fecha no reconocida: "${raw}"` };
}

const MONTH_NAME_MAP: Record<string, string> = {
  ene: '01',
  enero: '01',
  feb: '02',
  febrero: '02',
  mar: '03',
  marzo: '03',
  abr: '04',
  abril: '04',
  may: '05',
  mayo: '05',
  jun: '06',
  junio: '06',
  jul: '07',
  julio: '07',
  ago: '08',
  agosto: '08',
  sep: '09',
  sept: '09',
  septiembre: '09',
  set: '09',
  oct: '10',
  octubre: '10',
  nov: '11',
  noviembre: '11',
  dic: '12',
  diciembre: '12',
};

export function parseSmartPeriod(value: unknown): { value: string; warning?: string } {
  if (value === null || value === undefined) return { value: '' };
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return {
      value: `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`,
    };
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 90000) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m) {
      return { value: `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}` };
    }
  }
  const raw = cleanCellString(value);
  if (!raw) return { value: '' };

  // YYYY-MM or YYYY/MM
  const ym = raw.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/);
  if (ym) {
    const m = Number(ym[2]);
    if (m >= 1 && m <= 12) return { value: `${ym[1]}-${String(m).padStart(2, '0')}` };
  }

  // MM/YYYY or MM-YYYY
  const my = raw.match(/^(\d{1,2})[-/](\d{4})$/);
  if (my) {
    const m = Number(my[1]);
    if (m >= 1 && m <= 12) return { value: `${my[2]}-${String(m).padStart(2, '0')}` };
  }

  // "Noviembre 2026" or "nov-26"
  const norm = normalizeText(raw);
  const parts = norm.split(' ');
  if (parts.length >= 2) {
    const monthCode = MONTH_NAME_MAP[parts[0]] || MONTH_NAME_MAP[parts[1]];
    const yearToken = parts.find((p) => /^\d{2,4}$/.test(p));
    if (monthCode && yearToken) {
      let y = Number(yearToken);
      if (y < 100) y += 2000;
      return { value: `${y}-${monthCode}` };
    }
  }

  return { value: '', warning: `Período no reconocido: "${raw}" (formato esperado YYYY-MM)` };
}

export function parseSmartBoolean(value: unknown): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const norm = normalizeText(value);
  if (!norm) return null;
  if (['si', 'yes', 'true', '1', 'x', 'ok', 'controlada', 'facturada', 'activo', 'activa'].includes(norm)) {
    return true;
  }
  if (['no', 'false', '0', 'pendiente', 'inactivo', 'inactiva'].includes(norm)) {
    return false;
  }
  return null;
}

export function normalizeCompanyStatus(
  raw: unknown,
  equivalences: Record<string, string> = {}
): { status: CompanyStatus | null; rawLabel: string } {
  const rawStr = cleanCellString(raw);
  if (!rawStr) return { status: null, rawLabel: '' };
  const norm = normalizeText(rawStr);

  // Check profile/custom equivalences first
  const custom = equivalences[norm] || equivalences[rawStr];
  if (
    custom === 'Activa' ||
    custom === 'Prospecto' ||
    custom === 'Prospecto rechazada' ||
    custom === 'Dado de baja' ||
    custom === 'Otros'
  ) {
    return { status: custom, rawLabel: rawStr };
  }

  if (
    norm === 'activa' ||
    norm === 'activo' ||
    norm === 'cliente activo' ||
    norm === 'clientes activos' ||
    norm === 'vigente' ||
    norm === 'habilitada' ||
    norm === 'habilitado'
  ) {
    return { status: 'Activa', rawLabel: rawStr };
  }
  if (
    norm === 'prospecto rechazada' ||
    norm === 'prospecto rechazado' ||
    norm === 'prospectos rechazados' ||
    norm === 'rechazada' ||
    norm === 'rechazado' ||
    norm === 'descartada' ||
    norm === 'descartado' ||
    norm === 'no avanzo'
  ) {
    return { status: 'Prospecto rechazada', rawLabel: rawStr };
  }
  if (
    norm === 'prospecto' ||
    norm === 'prospectos' ||
    norm === 'potencial' ||
    norm === 'lead' ||
    norm === 'en negociacion' ||
    norm === 'pendiente activacion' ||
    norm === 'pendiente de activacion' ||
    norm === 'cotizacion' ||
    norm === 'propuesta enviada'
  ) {
    return { status: 'Prospecto', rawLabel: rawStr };
  }
  if (
    norm === 'dado de baja' ||
    norm === 'dada de baja' ||
    norm === 'baja' ||
    norm === 'bajas' ||
    norm === 'cliente dado de baja' ||
    norm === 'clientes dados de baja' ||
    norm === 'inactiva' ||
    norm === 'inactivo' ||
    norm === 'cancelada' ||
    norm === 'cancelado'
  ) {
    return { status: 'Dado de baja', rawLabel: rawStr };
  }
  if (norm === 'otros' || norm === 'otro') {
    return { status: 'Otros', rawLabel: rawStr };
  }

  return { status: null, rawLabel: rawStr };
}

export function normalizePaymentStatus(
  raw: unknown,
  equivalences: Record<string, string> = {}
): PaymentStatus | null {
  const rawStr = cleanCellString(raw);
  if (!rawStr) return null;
  const norm = normalizeText(rawStr);
  const custom = equivalences[norm] || equivalences[rawStr];
  if (custom === 'Al día' || custom === 'Parcial' || custom === 'Pendiente' || custom === 'Vencida') {
    return custom;
  }
  if (norm.includes('al dia') || norm.includes('pagad') || norm.includes('cobrad') || norm === 'ok') {
    return 'Al día';
  }
  if (norm.includes('parcial') || norm.includes('a cuenta')) return 'Parcial';
  if (norm.includes('vencid') || norm.includes('mora') || norm.includes('atrasad')) return 'Vencida';
  if (norm.includes('pendiente') || norm.includes('a cobrar') || norm.includes('impag')) {
    return 'Pendiente';
  }
  return null;
}

export function normalizeLoyaltyLevel(raw: unknown): LoyaltyLevel | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('presencial') || norm.includes('visita')) {
    return 'Fidelización Presencial';
  }
  if (norm.includes('difusion') || norm.includes('whatsapp') || norm.includes('email') || norm.includes('masiva')) {
    return 'Difusión masiva WhatsApp/Email';
  }
  return null;
}

export function normalizeFrecuencia(raw: unknown): FrecuenciaActualizacion | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('mensual')) return 'Mensual';
  if (norm.includes('bimestral')) return 'Bimestral';
  if (norm.includes('trimestral')) return 'Trimestral';
  if (norm.includes('semestral')) return 'Semestral';
  if (norm.includes('manual') || norm.includes('eventual')) return 'Manual';
  return null;
}

export function normalizeFormulaAumento(raw: unknown): FormulaAumento | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('ipc') || norm.includes('inflacion')) return 'ipc';
  if (norm.includes('fijo') || norm.includes('monto')) return 'monto_fijo';
  if (norm.includes('nuevo') || norm.includes('directo')) return 'nuevo_valor';
  if (norm.includes('porcentaje') || norm.includes('%') || norm.includes('porcentual')) {
    return 'porcentaje';
  }
  return null;
}

export function normalizeActivityType(raw: unknown): CompanyActivityType | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('creacion') || norm.includes('alta')) return 'Creación';
  if (norm.includes('activa') || norm.includes('activacion') || norm.includes('cierre')) {
    return 'Paso a Activa';
  }
  if (norm.includes('baja') || norm.includes('cancel')) return 'Baja';
  if (norm.includes('elimin')) return 'Eliminación';
  if (norm.includes('cambio') || norm.includes('estado') || norm.includes('seguimiento')) {
    return 'Cambio de estado';
  }
  return null;
}

export function normalizeFidelizacionTipo(raw: unknown): FidelizacionTipo | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('visita')) return 'Visita';
  if (norm.includes('llamada') || norm.includes('tel')) return 'Llamada';
  if (norm.includes('presencial')) return 'Reunión presencial';
  if (norm.includes('virtual') || norm.includes('meet') || norm.includes('zoom')) {
    return 'Reunión virtual';
  }
  if (norm.includes('evento') || norm.includes('activacion')) return 'Evento';
  if (norm.includes('otro')) return 'Otros';
  return null;
}

export function normalizeCobranzaEventType(raw: unknown): CobranzaEventType | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('pago') || norm.includes('cobro') || norm.includes('transfer')) return 'Pago';
  if (norm.includes('tarifa') || norm.includes('precio') || norm.includes('aumento')) {
    return 'Cambio de tarifa';
  }
  if (norm.includes('lote') || norm.includes('factur')) return 'Lote facturado';
  if (norm.includes('compromiso') || norm.includes('promesa') || norm.includes('acuerdo')) {
    return 'Compromiso';
  }
  return null;
}

export function normalizePlanSectors(raw: unknown): PlanSector[] {
  const str = cleanCellString(raw);
  if (!str) return [];
  const parts = str.split(/[,;/|+]+/).map((p) => normalizeText(p)).filter(Boolean);
  const out = new Set<PlanSector>();
  for (const p of parts) {
    if (p.includes('market') || p.includes('redes') || p.includes('claudio')) out.add('Marketing');
    else if (p.includes('cobran') || p.includes('factur') || p.includes('nahuel')) out.add('Cobranzas');
    else if (p.includes('comerc')) out.add('Comercios');
    else if (p.includes('empres') || p.includes('miguel') || p.includes('rrhh')) out.add('Empresas');
    else if (p.includes('general') || p.includes('ramiro') || p.includes('direc')) out.add('General');
  }
  return Array.from(out);
}

export function normalizePlanPriority(raw: unknown): PlanPriority | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('alta') || norm.includes('urgent')) return 'Alta';
  if (norm.includes('baja')) return 'Baja';
  if (norm.includes('media') || norm.includes('normal')) return 'Media';
  return null;
}

export function normalizePlanStatus(raw: unknown): PlanColumnStatus | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  if (norm.includes('complet') || norm.includes('listo') || norm.includes('hecho') || norm.includes('cerrad')) {
    return 'Completado';
  }
  if (norm.includes('proceso') || norm.includes('curso') || norm.includes('progreso')) {
    return 'En Proceso';
  }
  if (norm.includes('pendiente') || norm.includes('por hacer') || norm.includes('abiert')) {
    return 'Pendiente';
  }
  return null;
}

function matchTucumanLocalidad(rawLoc: string): { name: string; lat: number; lng: number } | null {
  const norm = normalizeText(rawLoc);
  if (!norm) return null;
  const exact = TUCUMAN_LOCALIDADES.find((l) => normalizeText(l.name) === norm);
  if (exact) return exact;
  const partial = TUCUMAN_LOCALIDADES.find(
    (l) => normalizeText(l.name).includes(norm) || norm.includes(normalizeText(l.name))
  );
  return partial ?? null;
}

// ============================================================================
// 3. SMART MULTI-SHEET WORKBOOK PARSER
// ============================================================================

export async function parseSpreadsheetFile(file: File): Promise<ParsedWorkbook> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const isCsv = file.name.toLowerCase().endsWith('.csv');

  const sheets: ParsedSheetRaw[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });

    if (matrix.length === 0) continue;

    // Smart header row detection within first 10 rows
    let bestHeaderRow = 0;
    let bestScore = -1;
    const scanLimit = Math.min(matrix.length, 10);

    for (let r = 0; r < scanLimit; r++) {
      const rowArr = Array.isArray(matrix[r]) ? matrix[r] : [];
      const nonEmpty = rowArr.filter((c) => isNonEmptyCell(c));
      if (nonEmpty.length === 0) continue;
      const textCount = nonEmpty.filter(
        (c) => typeof c === 'string' && !/^\d+([.,]\d+)?$/.test(c.trim())
      ).length;
      const uniqueNorm = new Set(nonEmpty.map((c) => normalizeText(c)).filter(Boolean)).size;
      // Prefer rows with multiple unique text labels (typical table header)
      const score = textCount * 3 + uniqueNorm * 2 - r * 0.4;
      if (score > bestScore && nonEmpty.length >= 2) {
        bestScore = score;
        bestHeaderRow = r;
      }
    }

    const rawHeaderRow = Array.isArray(matrix[bestHeaderRow]) ? matrix[bestHeaderRow] : [];
    const seenHeaders = new Map<string, number>();
    const colIndices: number[] = [];
    const headers: string[] = [];

    for (let c = 0; c < rawHeaderRow.length; c++) {
      const rawLabel = cleanCellString(rawHeaderRow[c]);
      if (!rawLabel) continue;
      const count = seenHeaders.get(rawLabel) || 0;
      seenHeaders.set(rawLabel, count + 1);
      const uniqueLabel = count === 0 ? rawLabel : `${rawLabel} (${count + 1})`;
      headers.push(uniqueLabel);
      colIndices.push(c);
    }

    if (headers.length === 0) continue;

    const rows: ParsedSheetRaw['rows'] = [];
    for (let r = bestHeaderRow + 1; r < matrix.length; r++) {
      const rowArr = Array.isArray(matrix[r]) ? matrix[r] : [];
      const data: Record<string, unknown> = {};
      let hasAnyValue = false;

      for (let i = 0; i < headers.length; i++) {
        const val = rowArr[colIndices[i]];
        data[headers[i]] = val ?? '';
        if (isNonEmptyCell(val)) hasAnyValue = true;
      }

      if (hasAnyValue) {
        rows.push({
          excelRowNumber: r + 1, // 1-based Excel row
          data,
        });
      }
    }

    sheets.push({
      sheetName,
      headerRowIndex: bestHeaderRow,
      headers,
      rows,
      totalRawRows: rows.length,
    });
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    isCsv,
    sheets,
  };
}

// ============================================================================
// 4. AUTO-DETECTION OF SHEET TARGETS & COLUMN MAPPINGS
// ============================================================================

function scoreHeaderMatch(header: string, aliases: string[]): number {
  const normH = normalizeText(header);
  if (!normH) return 0;

  let best = 0;
  for (const alias of aliases) {
    const normA = normalizeText(alias);
    if (!normA) continue;
    if (normH === normA) return 100;
    if (normH.startsWith(`${normA} `) || normH.endsWith(` ${normA}`)) {
      best = Math.max(best, 88);
    } else if (normH.includes(normA) && normA.length >= 4) {
      best = Math.max(best, 76);
    } else if (normA.includes(normH) && normH.length >= 4) {
      best = Math.max(best, 64);
    } else {
      // Token overlap
      const hTokens = new Set(normH.split(' '));
      const aTokens = normA.split(' ');
      const overlap = aTokens.filter((t) => t.length >= 3 && hTokens.has(t)).length;
      if (overlap > 0 && overlap === aTokens.length) {
        best = Math.max(best, 82);
      } else if (overlap >= 2) {
        best = Math.max(best, 68);
      }
    }
  }
  return best;
}

export function autoMapHeadersForTarget(
  headers: string[],
  target: ImportTargetId
): { columnMap: Record<string, string>; matchedCount: number; scoreSum: number } {
  if (target === 'ignore') {
    return { columnMap: {}, matchedCount: 0, scoreSum: 0 };
  }

  const schema = IMPORT_TARGET_SCHEMAS[target];
  const candidates: Array<{ fieldKey: string; header: string; score: number }> = [];

  for (const field of schema.fields) {
    for (const header of headers) {
      const score = scoreHeaderMatch(header, field.aliases);
      if (score >= 60) {
        candidates.push({ fieldKey: field.key, header, score });
      }
    }
  }

  // Greedy 1-to-1 best score assignment
  candidates.sort((a, b) => b.score - a.score);
  const usedFields = new Set<string>();
  const usedHeaders = new Set<string>();
  const columnMap: Record<string, string> = {};
  let scoreSum = 0;

  for (const cand of candidates) {
    if (usedFields.has(cand.fieldKey) || usedHeaders.has(cand.header)) continue;
    columnMap[cand.fieldKey] = cand.header;
    usedFields.add(cand.fieldKey);
    usedHeaders.add(cand.header);
    scoreSum += cand.score;
  }

  return { columnMap, matchedCount: usedFields.size, scoreSum };
}

function detectDefaultCompanyStatusFromSheetName(sheetName: string): CompanyStatus | undefined {
  const norm = normalizeText(sheetName);
  if (norm.includes('rechaz')) return 'Prospecto rechazada';
  if (norm.includes('prospect') || norm.includes('lead') || norm.includes('potencial')) {
    return 'Prospecto';
  }
  if (norm.includes('baja') || norm.includes('inactiv')) return 'Dado de baja';
  if (norm.includes('activ') || norm.includes('vigente')) return 'Activa';
  return undefined;
}

export function detectInitialSheetConfigs(
  workbook: ParsedWorkbook,
  activeMember: TeamMember
): Record<string, SheetImportConfig> {
  const configs: Record<string, SheetImportConfig> = {};
  const targets = Object.keys(IMPORT_TARGET_SCHEMAS) as ActiveImportTargetId[];

  for (const sheet of workbook.sheets) {
    const normSheetName = normalizeText(sheet.sheetName);

    // Skip obvious summary/meta sheets by default
    const looksLikeSummary =
      normSheetName.includes('resumen') ||
      normSheetName.includes('dashboard') ||
      normSheetName.includes('indice') ||
      normSheetName.includes('config') ||
      normSheetName.includes('calendario');

    let bestTarget: ImportTargetId = 'ignore';
    let bestConfidence = 0;
    let bestMap: Record<string, string> = {};

    for (const target of targets) {
      const schema = IMPORT_TARGET_SCHEMAS[target];
      const { columnMap, matchedCount, scoreSum } = autoMapHeadersForTarget(sheet.headers, target);

      // Required fields check
      const requiredFields = schema.fields.filter((f) => f.required);
      const requiredMatched = requiredFields.filter((f) => Boolean(columnMap[f.key])).length;

      // Sheet name bonus
      const nameBonus = schema.sheetKeywords.some((kw) => normSheetName.includes(normalizeText(kw)))
        ? 35
        : 0;

      // Distinctive field bonuses to prevent confusion between Companies / Payments / Activities / Tasks
      let distinctiveBonus = 0;
      if (target === 'payments' && (columnMap.montoFacturado || columnMap.montoCobrado || columnMap.numeroFactura)) {
        distinctiveBonus += 35;
      }
      if (target === 'companies' && (columnMap.precioIndividual || columnMap.empleados || columnMap.contactoPrincipal || columnMap.rubro)) {
        distinctiveBonus += 30;
      }
      if (target === 'planTasks' && columnMap.titulo && (columnMap.prioridad || columnMap.sectores || columnMap.fechaObjetivo)) {
        distinctiveBonus += 35;
      }
      if (target === 'fidelizaciones' && columnMap.tipo && columnMap.fecha && !columnMap.montoFacturado && !columnMap.estadoAnterior) {
        distinctiveBonus += 25;
      }
      if (target === 'companyActivities' && (columnMap.estadoAnterior || columnMap.estadoNuevo || (columnMap.detalle && columnMap.tipo && normSheetName.includes('histor')))) {
        distinctiveBonus += 30;
      }
      if (target === 'cobranzaEvents' && columnMap.tipo && (columnMap.monto || normSheetName.includes('evento'))) {
        distinctiveBonus += 25;
      }

      const avgFieldScore = matchedCount > 0 ? scoreSum / matchedCount : 0;
      const rawScore =
        (requiredFields.length > 0 && requiredMatched === 0 ? 0 : 1) *
        (matchedCount * 14 + avgFieldScore * 0.3 + nameBonus + distinctiveBonus);

      if (rawScore > bestConfidence) {
        bestConfidence = rawScore;
        bestTarget = target;
        bestMap = columnMap;
      }
    }

    const confidencePct = Math.min(100, Math.round(bestConfidence));
    const effectiveTarget: ImportTargetId =
      looksLikeSummary || confidencePct < 35 || sheet.rows.length === 0 ? 'ignore' : bestTarget;

    const enabledFields: Record<string, boolean> = {};
    if (effectiveTarget !== 'ignore') {
      for (const f of IMPORT_TARGET_SCHEMAS[effectiveTarget].fields) {
        enabledFields[f.key] = true;
      }
    }

    const allowed = isTargetAllowedForMember(activeMember, effectiveTarget);

    configs[sheet.sheetName] = {
      sheetName: sheet.sheetName,
      enabled: effectiveTarget !== 'ignore' && allowed,
      target: effectiveTarget,
      detectedTarget: effectiveTarget,
      detectionConfidence: confidencePct,
      defaultCompanyStatus:
        effectiveTarget === 'companies'
          ? detectDefaultCompanyStatusFromSheetName(sheet.sheetName)
          : undefined,
      columnMap: effectiveTarget !== 'ignore' ? bestMap : {},
      enabledFields,
      matchRule: effectiveTarget === 'companies' ? 'cuit_or_name' : 'composite',
      updatePreference: 'add_and_update',
      statusEquivalences: {},
      ignoredRowNumbers: [],
    };
  }

  return configs;
}

// ============================================================================
// 5. VIRTUAL COMPANY DIRECTORY & LINKING
// ============================================================================

interface VirtualCompanyRef {
  id: string;
  nombre: string;
  normName: string;
  cuitDigits: string;
  cuitFormatted: string;
  isNewFromWorkbook: boolean;
}

function buildVirtualCompanyDirectory(existingCompanies: Company[]): VirtualCompanyRef[] {
  return existingCompanies.map((c) => ({
    id: c.id,
    nombre: c.nombre,
    normName: normalizeText(c.nombre),
    cuitDigits: normalizeCuitDigits(c.cuit),
    cuitFormatted: c.cuit || '',
    isNewFromWorkbook: false,
  }));
}

function findCompanyReference(
  directory: VirtualCompanyRef[],
  rawName: string,
  rawCuit: string
): {
  match?: VirtualCompanyRef;
  ambiguous?: AmbiguousCandidate[];
  reason?: string;
} {
  const cuitDigits = normalizeCuitDigits(rawCuit);
  const normName = normalizeText(rawName);

  // 1. Exact CUIT match
  if (cuitDigits) {
    const byCuit = directory.filter((c) => c.cuitDigits && c.cuitDigits === cuitDigits);
    if (byCuit.length === 1) return { match: byCuit[0] };
    if (byCuit.length > 1) {
      return {
        ambiguous: byCuit.map((c) => ({
          id: c.id,
          label: c.nombre,
          detail: c.cuitFormatted || (c.isNewFromWorkbook ? 'Nueva en este archivo' : 'Existente'),
        })),
        reason: `Múltiples empresas coinciden con el CUIT ${rawCuit}.`,
      };
    }
  }

  // 2. Exact normalized name match
  if (normName) {
    const exactName = directory.filter((c) => c.normName === normName);
    if (exactName.length === 1) return { match: exactName[0] };
    if (exactName.length > 1) {
      return {
        ambiguous: exactName.map((c) => ({
          id: c.id,
          label: c.nombre,
          detail: c.cuitFormatted || 'Coincidencia de nombre',
        })),
        reason: `Hay ${exactName.length} empresas con el nombre "${rawName}".`,
      };
    }

    // 3. Partial / fuzzy candidate suggestions (never auto-link silently to prevent mislinking!)
    if (normName.length >= 4) {
      const partial = directory.filter(
        (c) =>
          c.normName.length >= 4 &&
          (c.normName.includes(normName) || normName.includes(c.normName))
      );
      if (partial.length > 0) {
        return {
          ambiguous: partial.slice(0, 6).map((c) => ({
            id: c.id,
            label: c.nombre,
            detail: c.cuitFormatted || (c.isNewFromWorkbook ? 'Nueva en este archivo' : 'Coincidencia parcial'),
          })),
          reason: `No se encontró coincidencia exacta para "${rawName}". Seleccioná la empresa correcta.`,
        };
      }
    }
  }

  return {
    reason: rawName
      ? `No existe la empresa "${rawName}" en el sistema ni en este archivo.`
      : 'Falta el nombre o CUIT de la empresa para vincular este registro.',
  };
}

// ============================================================================
// 6. SAFE FIELD DIFFING & ANALYSIS ENGINE (TWO-PASS)
// ============================================================================

function formatValueForDiff(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Sí' : 'No';
  if (Array.isArray(val)) return val.length > 0 ? val.join(', ') : '—';
  return String(val);
}

function getFieldLabel(target: ActiveImportTargetId, fieldKey: string): string {
  return (
    IMPORT_TARGET_SCHEMAS[target].fields.find((f) => f.key === fieldKey)?.label || fieldKey
  );
}

function getMappedCell(
  row: Record<string, unknown>,
  config: SheetImportConfig,
  fieldKey: string
): unknown {
  if (config.enabledFields[fieldKey] === false) return undefined;
  const header = config.columnMap[fieldKey];
  if (!header) return undefined;
  return row[header];
}

function emptyCounts(): SheetCounts {
  return {
    total: 0,
    newCount: 0,
    updateCount: 0,
    unchangedCount: 0,
    reviewCount: 0,
    errorCount: 0,
    ignoredCount: 0,
    duplicatesInFileCount: 0,
  };
}

function bumpCounts(counts: SheetCounts, row: AnalyzedRow) {
  counts.total += 1;
  if (row.isDuplicateInFile) counts.duplicatesInFileCount += 1;
  if (row.status === 'new') counts.newCount += 1;
  else if (row.status === 'update') counts.updateCount += 1;
  else if (row.status === 'unchanged') counts.unchangedCount += 1;
  else if (row.status === 'review') counts.reviewCount += 1;
  else if (row.status === 'error') counts.errorCount += 1;
  else if (row.status === 'ignored') counts.ignoredCount += 1;
}

export function analyzeWorkbook(
  workbook: ParsedWorkbook,
  configs: Record<string, SheetImportConfig>,
  state: BonusTicketState,
  activeMember: TeamMember,
  resolutions: Record<string, RowResolution>
): WorkbookAnalysis {
  const virtualDirectory = buildVirtualCompanyDirectory(state.companies);
  const sheetAnalysesMap = new Map<string, SheetAnalysis>();

  // Order sheets: Pass 1 = companies, Pass 2 = all other sheets
  const orderedSheets = [...workbook.sheets].sort((a, b) => {
    const ta = configs[a.sheetName]?.target === 'companies' ? 0 : 1;
    const tb = configs[b.sheetName]?.target === 'companies' ? 0 : 1;
    return ta - tb;
  });

  // Track in-file duplicates across sheets of the same target
  const seenCompaniesInFile = new Map<string, { sheetName: string; excelRowNumber: number }>();
  const seenPaymentsInFile = new Map<string, { sheetName: string; excelRowNumber: number }>();
  const seenActivitiesInFile = new Set<string>();
  const seenFidelizacionesInFile = new Set<string>();
  const seenPlanTasksInFile = new Set<string>();
  const seenCobranzaEventsInFile = new Set<string>();

  for (const sheet of orderedSheets) {
    const cfg = configs[sheet.sheetName];
    if (!cfg) continue;

    const mappedCols = Array.from(
      new Set(
        Object.entries(cfg.columnMap)
          .filter(([k, h]) => Boolean(h) && cfg.enabledFields[k] !== false)
          .map(([, h]) => h)
      )
    );
    const mappedSet = new Set(mappedCols);
    const unmappedCols = sheet.headers.filter((h) => !mappedSet.has(h));
    const counts = emptyCounts();

    if (!cfg.enabled || cfg.target === 'ignore') {
      sheetAnalysesMap.set(sheet.sheetName, {
        sheetName: sheet.sheetName,
        config: cfg,
        headers: sheet.headers,
        mappedColumns: mappedCols,
        unmappedColumns: unmappedCols,
        permissionAllowed: true,
        rows: [],
        counts,
      });
      continue;
    }

    const target = cfg.target;
    const permissionAllowed = isTargetAllowedForMember(activeMember, target);
    if (!permissionAllowed) {
      sheetAnalysesMap.set(sheet.sheetName, {
        sheetName: sheet.sheetName,
        config: cfg,
        headers: sheet.headers,
        mappedColumns: mappedCols,
        unmappedColumns: unmappedCols,
        permissionAllowed: false,
        permissionMessage: `Tu área (${activeMember}) no tiene permisos para modificar ${IMPORT_TARGET_SCHEMAS[target].label}.`,
        rows: [],
        counts,
      });
      continue;
    }

    const analyzedRows: AnalyzedRow[] = [];
    const ignoredSet = new Set(cfg.ignoredRowNumbers);

    for (const rawRow of sheet.rows) {
      const rowKey = `${sheet.sheetName}::${rawRow.excelRowNumber}`;
      const resolution = resolutions[rowKey];

      if (ignoredSet.has(rawRow.excelRowNumber) || resolution?.action === 'skip') {
        const titleCell =
          cleanCellString(getMappedCell(rawRow.data, cfg, 'nombre')) ||
          cleanCellString(getMappedCell(rawRow.data, cfg, 'empresaNombre')) ||
          cleanCellString(getMappedCell(rawRow.data, cfg, 'titulo')) ||
          `Fila ${rawRow.excelRowNumber}`;
        const ignoredRow: AnalyzedRow = {
          rowKey,
          sheetName: sheet.sheetName,
          excelRowNumber: rawRow.excelRowNumber,
          target,
          status: 'ignored',
          displayTitle: titleCell,
          reason: 'Omitido manualmente por el usuario.',
          warnings: [],
          diffs: [],
        };
        analyzedRows.push(ignoredRow);
        bumpCounts(counts, ignoredRow);
        continue;
      }

      if (target === 'companies') {
        const res = analyzeCompanyRow({
          sheetName: sheet.sheetName,
          excelRowNumber: rawRow.excelRowNumber,
          rowKey,
          raw: rawRow.data,
          cfg,
          existingCompanies: state.companies,
          seenCompaniesInFile,
          resolution,
        });
        analyzedRows.push(res);
        bumpCounts(counts, res);

        // Register newly created companies in virtual directory so child sheets in same workbook can link to them!
        if (res.status === 'new' && res.proposedEntity) {
          const newCo = res.proposedEntity as Company;
          virtualDirectory.push({
            id: newCo.id,
            nombre: newCo.nombre,
            normName: normalizeText(newCo.nombre),
            cuitDigits: normalizeCuitDigits(newCo.cuit),
            cuitFormatted: newCo.cuit || '',
            isNewFromWorkbook: true,
          });
        }
      } else if (target === 'payments') {
        const res = analyzePaymentRow({
          sheetName: sheet.sheetName,
          excelRowNumber: rawRow.excelRowNumber,
          rowKey,
          raw: rawRow.data,
          cfg,
          directory: virtualDirectory,
          existingPayments: state.payments,
          seenPaymentsInFile,
          resolution,
        });
        analyzedRows.push(res);
        bumpCounts(counts, res);
      } else if (target === 'companyActivities') {
        const res = analyzeActivityRow({
          sheetName: sheet.sheetName,
          excelRowNumber: rawRow.excelRowNumber,
          rowKey,
          raw: rawRow.data,
          cfg,
          directory: virtualDirectory,
          existingActivities: state.companyActivities || [],
          seenInFile: seenActivitiesInFile,
          resolution,
        });
        analyzedRows.push(res);
        bumpCounts(counts, res);
      } else if (target === 'fidelizaciones') {
        const res = analyzeFidelizacionRow({
          sheetName: sheet.sheetName,
          excelRowNumber: rawRow.excelRowNumber,
          rowKey,
          raw: rawRow.data,
          cfg,
          directory: virtualDirectory,
          existingFidelizaciones: state.fidelizaciones || [],
          seenInFile: seenFidelizacionesInFile,
          resolution,
        });
        analyzedRows.push(res);
        bumpCounts(counts, res);
      } else if (target === 'planTasks') {
        const res = analyzePlanTaskRow({
          sheetName: sheet.sheetName,
          excelRowNumber: rawRow.excelRowNumber,
          rowKey,
          raw: rawRow.data,
          cfg,
          directory: virtualDirectory,
          existingPlanTasks: state.planTasks || [],
          seenInFile: seenPlanTasksInFile,
          resolution,
        });
        analyzedRows.push(res);
        bumpCounts(counts, res);
      } else if (target === 'cobranzaEvents') {
        const res = analyzeCobranzaEventRow({
          sheetName: sheet.sheetName,
          excelRowNumber: rawRow.excelRowNumber,
          rowKey,
          raw: rawRow.data,
          cfg,
          directory: virtualDirectory,
          existingEvents: state.cobranzaEvents || [],
          seenInFile: seenCobranzaEventsInFile,
          resolution,
        });
        analyzedRows.push(res);
        bumpCounts(counts, res);
      }
    }

    sheetAnalysesMap.set(sheet.sheetName, {
      sheetName: sheet.sheetName,
      config: cfg,
      headers: sheet.headers,
      mappedColumns: mappedCols,
      unmappedColumns: unmappedCols,
      permissionAllowed: true,
      rows: analyzedRows,
      counts,
    });
  }

  // Restore original workbook sheet order for display
  const orderedAnalyses = workbook.sheets
    .map((s) => sheetAnalysesMap.get(s.sheetName))
    .filter((a): a is SheetAnalysis => Boolean(a));

  const totals = emptyCounts();
  for (const sa of orderedAnalyses) {
    totals.total += sa.counts.total;
    totals.newCount += sa.counts.newCount;
    totals.updateCount += sa.counts.updateCount;
    totals.unchangedCount += sa.counts.unchangedCount;
    totals.reviewCount += sa.counts.reviewCount;
    totals.errorCount += sa.counts.errorCount;
    totals.ignoredCount += sa.counts.ignoredCount;
    totals.duplicatesInFileCount += sa.counts.duplicatesInFileCount;
  }

  return {
    sheets: orderedAnalyses,
    totals,
    actionableCount: totals.newCount + totals.updateCount,
  };
}

// ============================================================================
// 7. PER-ENTITY ROW ANALYZERS (NO INVENTED VALUES, NO EMPTY OVERWRITES)
// ============================================================================

function analyzeCompanyRow(params: {
  sheetName: string;
  excelRowNumber: number;
  rowKey: string;
  raw: Record<string, unknown>;
  cfg: SheetImportConfig;
  existingCompanies: Company[];
  seenCompaniesInFile: Map<string, { sheetName: string; excelRowNumber: number }>;
  resolution?: RowResolution;
}): AnalyzedRow {
  const { sheetName, excelRowNumber, rowKey, raw, cfg, existingCompanies, seenCompaniesInFile, resolution } =
    params;

  const warnings: string[] = [];
  const nombre = cleanCellString(getMappedCell(raw, cfg, 'nombre'));
  const rawCuit = getMappedCell(raw, cfg, 'cuit');
  const cuitParsed = formatCuit(rawCuit);
  if (cuitParsed.warning) warnings.push(cuitParsed.warning);

  if (!nombre) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companies',
      status: 'error',
      displayTitle: `Fila ${excelRowNumber} (sin nombre)`,
      reason: 'Falta el nombre o razón social de la empresa (campo obligatorio).',
      warnings,
      diffs: [],
    };
  }

  // Duplicate-in-file detection (CUIT or normalized name)
  const normName = normalizeText(nombre);
  const fileKeyCuit = cuitParsed.digits ? `cuit:${cuitParsed.digits}` : '';
  const fileKeyName = `name:${normName}`;
  const prevDup =
    (fileKeyCuit && seenCompaniesInFile.get(fileKeyCuit)) || seenCompaniesInFile.get(fileKeyName);

  if (prevDup && resolution?.action !== 'create_new' && resolution?.action !== 'update_existing') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companies',
      status: 'review',
      displayTitle: nombre,
      displaySubtitle: cuitParsed.formatted || undefined,
      issueKind: 'duplicate_in_file',
      isDuplicateInFile: true,
      reason: `Duplicado dentro del archivo (ya aparece en "${prevDup.sheetName}", fila ${prevDup.excelRowNumber}).`,
      warnings,
      diffs: [],
    };
  }
  if (fileKeyCuit) seenCompaniesInFile.set(fileKeyCuit, { sheetName, excelRowNumber });
  seenCompaniesInFile.set(fileKeyName, { sheetName, excelRowNumber });

  // Match against existing companies
  let matchedExisting: Company | undefined;
  if (resolution?.action === 'update_existing' && resolution.targetRecordId) {
    matchedExisting = existingCompanies.find((c) => c.id === resolution.targetRecordId);
  } else if (resolution?.action !== 'create_new') {
    const byCuit = cuitParsed.digits
      ? existingCompanies.filter((c) => normalizeCuitDigits(c.cuit) === cuitParsed.digits)
      : [];
    const byName = existingCompanies.filter((c) => normalizeText(c.nombre) === normName);

    if (cfg.matchRule === 'cuit_only') {
      if (byCuit.length === 1) matchedExisting = byCuit[0];
      else if (byCuit.length > 1) {
        return {
          rowKey,
          sheetName,
          excelRowNumber,
          target: 'companies',
          status: 'review',
          displayTitle: nombre,
          issueKind: 'ambiguous_company_match',
          reason: `Hay ${byCuit.length} empresas existentes con el mismo CUIT.`,
          ambiguousCandidates: byCuit.map((c) => ({ id: c.id, label: c.nombre, detail: c.cuit })),
          warnings,
          diffs: [],
        };
      }
    } else if (cfg.matchRule === 'name_only') {
      if (byName.length === 1) matchedExisting = byName[0];
      else if (byName.length > 1) {
        return {
          rowKey,
          sheetName,
          excelRowNumber,
          target: 'companies',
          status: 'review',
          displayTitle: nombre,
          issueKind: 'ambiguous_company_match',
          reason: `Hay ${byName.length} empresas existentes con el mismo nombre.`,
          ambiguousCandidates: byName.map((c) => ({ id: c.id, label: c.nombre, detail: c.cuit })),
          warnings,
          diffs: [],
        };
      }
    } else {
      // cuit_or_name (default safest)
      if (byCuit.length === 1 && byName.length === 1 && byCuit[0].id !== byName[0].id) {
        return {
          rowKey,
          sheetName,
          excelRowNumber,
          target: 'companies',
          status: 'review',
          displayTitle: nombre,
          displaySubtitle: cuitParsed.formatted,
          issueKind: 'cuit_name_conflict',
          reason: `El CUIT coincide con "${byCuit[0].nombre}" pero el nombre coincide con "${byName[0].nombre}". Elegí cuál actualizar.`,
          ambiguousCandidates: [
            { id: byCuit[0].id, label: byCuit[0].nombre, detail: `Coincide por CUIT (${byCuit[0].cuit})` },
            { id: byName[0].id, label: byName[0].nombre, detail: `Coincide por Nombre (${byName[0].cuit || 'sin CUIT'})` },
          ],
          warnings,
          diffs: [],
        };
      }
      if (byCuit.length > 1) {
        return {
          rowKey,
          sheetName,
          excelRowNumber,
          target: 'companies',
          status: 'review',
          displayTitle: nombre,
          issueKind: 'ambiguous_company_match',
          reason: `Hay ${byCuit.length} empresas existentes con el CUIT ${cuitParsed.formatted}.`,
          ambiguousCandidates: byCuit.map((c) => ({ id: c.id, label: c.nombre, detail: c.cuit })),
          warnings,
          diffs: [],
        };
      }
      if (byCuit.length === 1) {
        matchedExisting = byCuit[0];
      } else if (byName.length > 1) {
        return {
          rowKey,
          sheetName,
          excelRowNumber,
          target: 'companies',
          status: 'review',
          displayTitle: nombre,
          issueKind: 'ambiguous_company_match',
          reason: `Hay ${byName.length} empresas existentes llamadas "${nombre}".`,
          ambiguousCandidates: byName.map((c) => ({ id: c.id, label: c.nombre, detail: c.cuit || c.localidad })),
          warnings,
          diffs: [],
        };
      } else if (byName.length === 1) {
        matchedExisting = byName[0];
      }
    }
  }

  // Respect updatePreference
  if (matchedExisting && cfg.updatePreference === 'only_new') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companies',
      status: 'unchanged',
      displayTitle: nombre,
      matchedRecordId: matchedExisting.id,
      matchedRecordLabel: matchedExisting.nombre,
      reason: 'Ya existe en el sistema (modo "Solo agregar nuevos").',
      warnings,
      diffs: [],
    };
  }
  if (!matchedExisting && cfg.updatePreference === 'only_update') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companies',
      status: 'ignored',
      displayTitle: nombre,
      reason: 'No existe en el sistema (modo "Solo actualizar existentes").',
      warnings,
      diffs: [],
    };
  }

  // Extract incoming non-empty parsed fields
  const patch: Partial<Company> = {};
  patch.nombre = nombre;
  if (cuitParsed.formatted) patch.cuit = cuitParsed.formatted;

  // Status resolution (supports custom equivalences + inline review resolution)
  const rawStatusCell = getMappedCell(raw, cfg, 'estado');
  if (resolution?.resolvedStatus) {
    const resolved = normalizeCompanyStatus(resolution.resolvedStatus);
    if (resolved.status) patch.estado = resolved.status;
  } else if (isNonEmptyCell(rawStatusCell)) {
    const parsedStatus = normalizeCompanyStatus(rawStatusCell, cfg.statusEquivalences);
    if (parsedStatus.status) {
      patch.estado = parsedStatus.status;
    } else {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'companies',
        status: 'review',
        displayTitle: nombre,
        displaySubtitle: cuitParsed.formatted || undefined,
        issueKind: 'unknown_status',
        rawStatusValue: parsedStatus.rawLabel,
        matchedRecordId: matchedExisting?.id,
        matchedRecordLabel: matchedExisting?.nombre,
        reason: `Estado "${parsedStatus.rawLabel}" no coincide con los 5 estados oficiales. Elegí su equivalencia.`,
        warnings,
        diffs: [],
      };
    }
  } else if (!matchedExisting) {
    // New company with no status cell: use explicit sheet default if known, otherwise ask user!
    if (cfg.defaultCompanyStatus) {
      patch.estado = cfg.defaultCompanyStatus;
    } else {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'companies',
        status: 'review',
        displayTitle: nombre,
        displaySubtitle: cuitParsed.formatted || undefined,
        issueKind: 'unknown_status',
        rawStatusValue: '(vacío)',
        reason: 'La empresa es nueva y no tiene estado informado. Elegí un estado o definí uno para la hoja.',
        warnings,
        diffs: [],
      };
    }
  }

  const stringFields: Array<keyof Company> = [
    'rubro',
    'localidad',
    'direccion',
    'contactoPrincipal',
    'telefonoPrincipal',
    'contactoDifusion',
    'telefonoDifusion',
    'mailDifusion',
    'linkBaseEmpleados',
    'linkContrato',
    'linkPropuesta',
    'contactoCobranza',
    'telefonoCobro',
    'mailCobro',
    'diaVencimiento',
    'motivoBaja',
  ];

  for (const key of stringFields) {
    const cell = getMappedCell(raw, cfg, key);
    if (isNonEmptyCell(cell)) {
      (patch as Record<string, unknown>)[key] = cleanCellString(cell);
    }
  }

  // Date fields
  const dateFields: Array<keyof Company> = [
    'fechaBaseEmpleados',
    'proximaFechaFacturar',
    'fechaProximoAumento',
    'fechaBaja',
  ];
  for (const key of dateFields) {
    const cell = getMappedCell(raw, cfg, key);
    if (isNonEmptyCell(cell)) {
      const parsed = parseSmartDate(cell);
      if (parsed.value) (patch as Record<string, unknown>)[key] = parsed.value;
      if (parsed.warning) warnings.push(`${getFieldLabel('companies', key)}: ${parsed.warning}`);
    }
  }

  // Numeric fields
  const rawEmp = getMappedCell(raw, cfg, 'empleados');
  if (isNonEmptyCell(rawEmp)) {
    const parsed = parseSmartNumber(rawEmp);
    if (parsed.value !== null) patch.empleados = Math.max(0, Math.min(100000, Math.round(parsed.value)));
    if (parsed.warning) warnings.push(`Empleados: ${parsed.warning}`);
  }

  const rawPrecio = getMappedCell(raw, cfg, 'precioIndividual');
  if (isNonEmptyCell(rawPrecio)) {
    const parsed = parseSmartNumber(rawPrecio);
    if (parsed.value !== null) patch.precioIndividual = Math.max(0, parsed.value);
    if (parsed.warning) warnings.push(`Precio Individual: ${parsed.warning}`);
  }

  const rawValAum = getMappedCell(raw, cfg, 'valorAumento');
  if (isNonEmptyCell(rawValAum)) {
    const parsed = parseSmartNumber(rawValAum);
    if (parsed.value !== null) patch.valorAumento = Math.max(0, parsed.value);
    if (parsed.warning) warnings.push(`Valor Aumento: ${parsed.warning}`);
  }

  const rawLat = getMappedCell(raw, cfg, 'lat');
  if (isNonEmptyCell(rawLat)) {
    const parsed = parseSmartNumber(rawLat);
    if (parsed.value !== null) patch.lat = parsed.value;
    if (parsed.warning) warnings.push(`Latitud: ${parsed.warning}`);
  }

  const rawLng = getMappedCell(raw, cfg, 'lng');
  if (isNonEmptyCell(rawLng)) {
    const parsed = parseSmartNumber(rawLng);
    if (parsed.value !== null) patch.lng = parsed.value;
    if (parsed.warning) warnings.push(`Longitud: ${parsed.warning}`);
  }

  // Enum & boolean fields
  const rawFidel = getMappedCell(raw, cfg, 'nivelFidelizacion');
  if (isNonEmptyCell(rawFidel)) {
    const parsed = normalizeLoyaltyLevel(rawFidel);
    if (parsed) patch.nivelFidelizacion = parsed;
    else warnings.push(`Nivel de fidelización "${cleanCellString(rawFidel)}" no reconocido.`);
  }

  const rawFreq = getMappedCell(raw, cfg, 'frecuenciaActualizacion');
  if (isNonEmptyCell(rawFreq)) {
    const parsed = normalizeFrecuencia(rawFreq);
    if (parsed) patch.frecuenciaActualizacion = parsed;
    else warnings.push(`Frecuencia "${cleanCellString(rawFreq)}" no reconocida.`);
  }

  const rawFormula = getMappedCell(raw, cfg, 'formulaAumento');
  if (isNonEmptyCell(rawFormula)) {
    const parsed = normalizeFormulaAumento(rawFormula);
    if (parsed) patch.formulaAumento = parsed;
    else warnings.push(`Fórmula de aumento "${cleanCellString(rawFormula)}" no reconocida.`);
  }

  const rawControlada = getMappedCell(raw, cfg, 'facturacionControlada');
  if (isNonEmptyCell(rawControlada)) {
    const parsed = parseSmartBoolean(rawControlada);
    if (parsed !== null) patch.facturacionControlada = parsed;
  }

  // If localidad matched a known Tucumán city, normalize its exact name
  if (patch.localidad) {
    const matchedLoc = matchTucumanLocalidad(patch.localidad);
    if (matchedLoc) {
      patch.localidad = matchedLoc.name;
      if (patch.lat === undefined && !matchedExisting) patch.lat = matchedLoc.lat;
      if (patch.lng === undefined && !matchedExisting) patch.lng = matchedLoc.lng;
    }
  }

  // UPDATE path: non-destructive merge + exact diff
  if (matchedExisting) {
    const diffs: FieldDiff[] = [];
    const merged: Company = { ...matchedExisting };

    for (const [key, nextVal] of Object.entries(patch)) {
      if (nextVal === undefined || nextVal === '') continue; // Never overwrite valid data with empty!
      const prevVal = (matchedExisting as unknown as Record<string, unknown>)[key];
      const prevStr = formatValueForDiff(prevVal);
      const nextStr = formatValueForDiff(nextVal);
      if (prevStr !== nextStr) {
        diffs.push({
          field: key,
          label: getFieldLabel('companies', key),
          before: prevStr,
          after: nextStr,
        });
        (merged as unknown as Record<string, unknown>)[key] = nextVal;
      }
    }

    if (diffs.length === 0) {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'companies',
        status: 'unchanged',
        displayTitle: matchedExisting.nombre,
        displaySubtitle: matchedExisting.cuit || matchedExisting.estado,
        matchedRecordId: matchedExisting.id,
        matchedRecordLabel: matchedExisting.nombre,
        reason: 'Sin cambios respecto a la ficha existente.',
        warnings,
        diffs: [],
      };
    }

    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companies',
      status: 'update',
      displayTitle: merged.nombre,
      displaySubtitle: `${merged.estado}${merged.cuit ? ` · ${merged.cuit}` : ''}`,
      matchedRecordId: matchedExisting.id,
      matchedRecordLabel: matchedExisting.nombre,
      warnings,
      diffs,
      proposedEntity: merged,
    };
  }

  // CREATE path: strictly zero invented business data (only structural schema defaults)
  const locMatch = patch.localidad ? matchTucumanLocalidad(patch.localidad) : null;
  const newCompany: Company = {
    id: sanitizeFirestoreId(patch.estado === 'Activa' ? 'emp' : 'pros'),
    nombre,
    cuit: patch.cuit || '',
    rubro: patch.rubro || '',
    estado: patch.estado || 'Prospecto',
    localidad: patch.localidad || 'Sin especificar',
    direccion: patch.direccion || '',
    lat: patch.lat ?? locMatch?.lat ?? -26.8241,
    lng: patch.lng ?? locMatch?.lng ?? -65.2226,
    empleados: patch.empleados ?? 0,
    contactoPrincipal: patch.contactoPrincipal || '',
    telefonoPrincipal: patch.telefonoPrincipal || '',
    contactoDifusion: patch.contactoDifusion || '',
    telefonoDifusion: patch.telefonoDifusion || '',
    mailDifusion: patch.mailDifusion || '',
    linkBaseEmpleados: patch.linkBaseEmpleados || '',
    fechaBaseEmpleados: patch.fechaBaseEmpleados || '',
    linkContrato: patch.linkContrato || '',
    linkPropuesta: patch.linkPropuesta || '',
    nivelFidelizacion: patch.nivelFidelizacion || 'Difusión masiva WhatsApp/Email',
    contactoCobranza: patch.contactoCobranza || '',
    telefonoCobro: patch.telefonoCobro || '',
    mailCobro: patch.mailCobro || '',
    diaVencimiento: patch.diaVencimiento || '',
    facturacionControlada: patch.facturacionControlada ?? false,
    precioIndividual: patch.precioIndividual ?? 0,
    proximaFechaFacturar: patch.proximaFechaFacturar || '',
    fechaProximoAumento: patch.fechaProximoAumento || '',
    frecuenciaActualizacion: patch.frecuenciaActualizacion || 'Manual',
    formulaAumento: patch.formulaAumento || 'porcentaje',
    valorAumento: patch.valorAumento ?? 0,
    fechaBaja: patch.fechaBaja || '',
    motivoBaja: patch.motivoBaja || '',
  };

  return {
    rowKey,
    sheetName,
    excelRowNumber,
    target: 'companies',
    status: 'new',
    displayTitle: newCompany.nombre,
    displaySubtitle: `${newCompany.estado}${newCompany.cuit ? ` · ${newCompany.cuit}` : ''}`,
    warnings,
    diffs: [],
    proposedEntity: newCompany,
  };
}

function resolveCompanyLink(
  directory: VirtualCompanyRef[],
  rawName: string,
  rawCuit: string,
  resolution?: RowResolution
): {
  company?: VirtualCompanyRef;
  ambiguous?: AmbiguousCandidate[];
  reason?: string;
} {
  if (resolution?.targetCompanyId) {
    const manual = directory.find((c) => c.id === resolution.targetCompanyId);
    if (manual) return { company: manual };
  }
  const found = findCompanyReference(directory, rawName, rawCuit);
  if (found.match) return { company: found.match };
  return { ambiguous: found.ambiguous, reason: found.reason };
}

function analyzePaymentRow(params: {
  sheetName: string;
  excelRowNumber: number;
  rowKey: string;
  raw: Record<string, unknown>;
  cfg: SheetImportConfig;
  directory: VirtualCompanyRef[];
  existingPayments: PaymentRecord[];
  seenPaymentsInFile: Map<string, { sheetName: string; excelRowNumber: number }>;
  resolution?: RowResolution;
}): AnalyzedRow {
  const {
    sheetName,
    excelRowNumber,
    rowKey,
    raw,
    cfg,
    directory,
    existingPayments,
    seenPaymentsInFile,
    resolution,
  } = params;

  const warnings: string[] = [];
  const rawEmpName = cleanCellString(getMappedCell(raw, cfg, 'empresaNombre'));
  const rawEmpCuit = cleanCellString(getMappedCell(raw, cfg, 'empresaCuit'));
  const rawPeriodo = getMappedCell(raw, cfg, 'periodo');
  const parsedPeriodo = isNonEmptyCell(rawPeriodo)
    ? parseSmartPeriod(rawPeriodo)
    : { value: '', warning: 'Falta el período (formato YYYY-MM).' };

  if (parsedPeriodo.warning) warnings.push(parsedPeriodo.warning);

  if (!rawEmpName && !rawEmpCuit && !resolution?.targetCompanyId) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'payments',
      status: 'error',
      displayTitle: `Fila ${excelRowNumber} (sin empresa)`,
      reason: 'Falta el nombre o CUIT de la empresa en el registro de cobranza.',
      warnings,
      diffs: [],
    };
  }

  if (!parsedPeriodo.value) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'payments',
      status: 'error',
      displayTitle: rawEmpName || rawEmpCuit || `Fila ${excelRowNumber}`,
      reason: parsedPeriodo.warning || 'Falta un período válido (YYYY-MM).',
      warnings,
      diffs: [],
    };
  }

  const link = resolveCompanyLink(directory, rawEmpName, rawEmpCuit, resolution);
  if (!link.company) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'payments',
      status: 'review',
      displayTitle: `${rawEmpName || rawEmpCuit} · ${parsedPeriodo.value}`,
      issueKind: link.ambiguous ? 'ambiguous_company_match' : 'unlinked_company',
      ambiguousCandidates: link.ambiguous,
      reason: link.reason || 'No se pudo vincular la empresa.',
      warnings,
      diffs: [],
    };
  }

  const company = link.company;
  const dedupeKey = `${company.id}::${parsedPeriodo.value}`;
  const prevDup = seenPaymentsInFile.get(dedupeKey);
  if (prevDup && resolution?.action !== 'create_new') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'payments',
      status: 'review',
      displayTitle: `${company.nombre} · ${parsedPeriodo.value}`,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      issueKind: 'duplicate_in_file',
      isDuplicateInFile: true,
      reason: `Pago duplicado en el archivo para la misma empresa y período (fila ${prevDup.excelRowNumber} de "${prevDup.sheetName}").`,
      warnings,
      diffs: [],
    };
  }
  seenPaymentsInFile.set(dedupeKey, { sheetName, excelRowNumber });

  const matchedExisting = existingPayments.find(
    (p) => p.empresaId === company.id && p.periodo === parsedPeriodo.value
  );

  if (matchedExisting && cfg.updatePreference === 'only_new') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'payments',
      status: 'unchanged',
      displayTitle: `${company.nombre} · ${parsedPeriodo.value}`,
      matchedRecordId: matchedExisting.id,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      reason: 'Ya existe cobranza para ese período (modo "Solo agregar nuevos").',
      warnings,
      diffs: [],
    };
  }
  if (!matchedExisting && cfg.updatePreference === 'only_update') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'payments',
      status: 'ignored',
      displayTitle: `${company.nombre} · ${parsedPeriodo.value}`,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      reason: 'No existe cobranza previa para ese período (modo "Solo actualizar existentes").',
      warnings,
      diffs: [],
    };
  }

  const patch: Partial<PaymentRecord> = {};
  const numFields: Array<keyof PaymentRecord> = ['montoFacturado', 'montoCobrado', 'retenciones'];
  for (const key of numFields) {
    const cell = getMappedCell(raw, cfg, key);
    if (isNonEmptyCell(cell)) {
      const parsed = parseSmartNumber(cell);
      if (parsed.value !== null) (patch as Record<string, unknown>)[key] = Math.max(0, parsed.value);
      if (parsed.warning) warnings.push(`${getFieldLabel('payments', key)}: ${parsed.warning}`);
    }
  }

  const dateFields: Array<keyof PaymentRecord> = ['fechaPago', 'fechaVencimiento', 'fechaFacturacion'];
  for (const key of dateFields) {
    const cell = getMappedCell(raw, cfg, key);
    if (isNonEmptyCell(cell)) {
      const parsed = parseSmartDate(cell);
      if (parsed.value) (patch as Record<string, unknown>)[key] = parsed.value;
      if (parsed.warning) warnings.push(`${getFieldLabel('payments', key)}: ${parsed.warning}`);
    }
  }

  const strFields: Array<keyof PaymentRecord> = ['numeroFactura', 'medioPago', 'observaciones', 'loteId'];
  for (const key of strFields) {
    const cell = getMappedCell(raw, cfg, key);
    if (isNonEmptyCell(cell)) {
      (patch as Record<string, unknown>)[key] = cleanCellString(cell);
    }
  }

  const rawFact = getMappedCell(raw, cfg, 'facturada');
  if (isNonEmptyCell(rawFact)) {
    const parsed = parseSmartBoolean(rawFact);
    if (parsed !== null) patch.facturada = parsed;
  }

  const rawMarcado = getMappedCell(raw, cfg, 'marcadoFacturar');
  if (isNonEmptyCell(rawMarcado)) {
    const parsed = parseSmartBoolean(rawMarcado);
    if (parsed !== null) patch.marcadoFacturar = parsed;
  }

  const rawEstado = getMappedCell(raw, cfg, 'estado');
  if (isNonEmptyCell(rawEstado)) {
    const parsedEstado = normalizePaymentStatus(rawEstado, cfg.statusEquivalences);
    if (parsedEstado) patch.estado = parsedEstado;
    else warnings.push(`Estado de cobranza "${cleanCellString(rawEstado)}" no reconocido.`);
  }

  if (matchedExisting) {
    const diffs: FieldDiff[] = [];
    const merged: PaymentRecord = { ...matchedExisting };
    for (const [key, nextVal] of Object.entries(patch)) {
      if (nextVal === undefined || nextVal === '') continue;
      const prevVal = (matchedExisting as unknown as Record<string, unknown>)[key];
      const prevStr = formatValueForDiff(prevVal);
      const nextStr = formatValueForDiff(nextVal);
      if (prevStr !== nextStr) {
        diffs.push({
          field: key,
          label: getFieldLabel('payments', key),
          before: prevStr,
          after: nextStr,
        });
        (merged as unknown as Record<string, unknown>)[key] = nextVal;
      }
    }

    if (diffs.length === 0) {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'payments',
        status: 'unchanged',
        displayTitle: `${company.nombre} · ${parsedPeriodo.value}`,
        matchedRecordId: matchedExisting.id,
        linkedCompanyId: company.id,
        linkedCompanyName: company.nombre,
        reason: 'Sin cambios respecto al registro de cobranza existente.',
        warnings,
        diffs: [],
      };
    }

    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'payments',
      status: 'update',
      displayTitle: `${company.nombre} · ${parsedPeriodo.value}`,
      displaySubtitle: merged.numeroFactura || merged.estado,
      matchedRecordId: matchedExisting.id,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      warnings,
      diffs,
      proposedEntity: merged,
    };
  }

  const facturado = patch.montoFacturado ?? 0;
  const cobrado = patch.montoCobrado ?? 0;
  const retenciones = patch.retenciones ?? 0;
  const inferredStatus: PaymentStatus =
    patch.estado ||
    (facturado > 0 && cobrado + retenciones >= facturado
      ? 'Al día'
      : cobrado + retenciones > 0
        ? 'Parcial'
        : 'Pendiente');

  const newPayment: PaymentRecord = {
    id: sanitizeFirestoreId('pay'),
    empresaId: company.id,
    periodo: parsedPeriodo.value,
    montoFacturado: facturado,
    montoCobrado: cobrado,
    retenciones,
    estado: inferredStatus,
    fechaPago: patch.fechaPago || '',
    fechaVencimiento: patch.fechaVencimiento || '',
    numeroFactura: patch.numeroFactura || '',
    medioPago: patch.medioPago || '',
    observaciones: patch.observaciones || '',
    marcadoFacturar: patch.marcadoFacturar ?? false,
    facturada: patch.facturada ?? facturado > 0,
    fechaFacturacion: patch.fechaFacturacion || '',
    loteId: patch.loteId || '',
  };

  return {
    rowKey,
    sheetName,
    excelRowNumber,
    target: 'payments',
    status: 'new',
    displayTitle: `${company.nombre} · ${parsedPeriodo.value}`,
    displaySubtitle: `${newPayment.estado}${newPayment.numeroFactura ? ` · ${newPayment.numeroFactura}` : ''}`,
    linkedCompanyId: company.id,
    linkedCompanyName: company.nombre,
    warnings,
    diffs: [],
    proposedEntity: newPayment,
  };
}

function analyzeActivityRow(params: {
  sheetName: string;
  excelRowNumber: number;
  rowKey: string;
  raw: Record<string, unknown>;
  cfg: SheetImportConfig;
  directory: VirtualCompanyRef[];
  existingActivities: CompanyActivityRecord[];
  seenInFile: Set<string>;
  resolution?: RowResolution;
}): AnalyzedRow {
  const { sheetName, excelRowNumber, rowKey, raw, cfg, directory, existingActivities, seenInFile, resolution } =
    params;

  const warnings: string[] = [];
  const rawEmpName = cleanCellString(getMappedCell(raw, cfg, 'empresaNombre'));
  const rawEmpCuit = cleanCellString(getMappedCell(raw, cfg, 'empresaCuit'));
  const parsedFecha = parseSmartDate(getMappedCell(raw, cfg, 'fecha'));
  const detalle = cleanCellString(getMappedCell(raw, cfg, 'detalle'));
  const rawTipo = getMappedCell(raw, cfg, 'tipo');
  const tipo = normalizeActivityType(rawTipo) || 'Cambio de estado';
  const estadoAnterior = cleanCellString(getMappedCell(raw, cfg, 'estadoAnterior'));
  const estadoNuevo = cleanCellString(getMappedCell(raw, cfg, 'estadoNuevo'));

  if (!rawEmpName && !rawEmpCuit && !resolution?.targetCompanyId) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companyActivities',
      status: 'error',
      displayTitle: `Fila ${excelRowNumber}`,
      reason: 'Falta el nombre o CUIT de la empresa.',
      warnings,
      diffs: [],
    };
  }
  if (!parsedFecha.value) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companyActivities',
      status: 'error',
      displayTitle: rawEmpName || `Fila ${excelRowNumber}`,
      reason: parsedFecha.warning || 'Falta una fecha válida para el movimiento histórico.',
      warnings,
      diffs: [],
    };
  }
  if (!detalle) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companyActivities',
      status: 'error',
      displayTitle: `${rawEmpName} · ${parsedFecha.value}`,
      reason: 'Falta el detalle o descripción del historial.',
      warnings,
      diffs: [],
    };
  }

  const link = resolveCompanyLink(directory, rawEmpName, rawEmpCuit, resolution);
  if (!link.company) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companyActivities',
      status: 'review',
      displayTitle: `${rawEmpName || rawEmpCuit} · ${parsedFecha.value}`,
      issueKind: link.ambiguous ? 'ambiguous_company_match' : 'unlinked_company',
      ambiguousCandidates: link.ambiguous,
      reason: link.reason || 'No se encontró la empresa vinculada.',
      warnings,
      diffs: [],
    };
  }

  const company = link.company;
  const sig = `${company.id}::${parsedFecha.value}::${tipo}::${normalizeText(detalle)}`;
  if (seenInFile.has(sig)) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companyActivities',
      status: 'review',
      displayTitle: `${company.nombre} · ${parsedFecha.value}`,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      issueKind: 'duplicate_in_file',
      isDuplicateInFile: true,
      reason: 'Registro histórico duplicado dentro del mismo archivo.',
      warnings,
      diffs: [],
    };
  }
  seenInFile.add(sig);

  const existing = existingActivities.find(
    (a) =>
      a.empresaId === company.id &&
      a.fecha === parsedFecha.value &&
      a.tipo === tipo &&
      normalizeText(a.detalle) === normalizeText(detalle)
  );

  if (existing) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companyActivities',
      status: 'unchanged',
      displayTitle: `${company.nombre} · ${tipo}`,
      displaySubtitle: parsedFecha.value,
      matchedRecordId: existing.id,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      reason: 'Este registro histórico ya existe.',
      warnings,
      diffs: [],
    };
  }

  if (cfg.updatePreference === 'only_update') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'companyActivities',
      status: 'ignored',
      displayTitle: `${company.nombre} · ${tipo}`,
      reason: 'Modo "Solo actualizar existentes".',
      warnings,
      diffs: [],
    };
  }

  const record: CompanyActivityRecord = {
    id: sanitizeFirestoreId('act'),
    empresaId: company.id,
    empresaNombre: company.nombre,
    tipo,
    fecha: parsedFecha.value,
    detalle,
    ...(estadoAnterior ? { estadoAnterior } : {}),
    ...(estadoNuevo ? { estadoNuevo } : {}),
  };

  return {
    rowKey,
    sheetName,
    excelRowNumber,
    target: 'companyActivities',
    status: 'new',
    displayTitle: `${company.nombre} · ${tipo}`,
    displaySubtitle: `${parsedFecha.value} · ${detalle.slice(0, 60)}`,
    linkedCompanyId: company.id,
    linkedCompanyName: company.nombre,
    warnings,
    diffs: [],
    proposedEntity: record,
  };
}

function analyzeFidelizacionRow(params: {
  sheetName: string;
  excelRowNumber: number;
  rowKey: string;
  raw: Record<string, unknown>;
  cfg: SheetImportConfig;
  directory: VirtualCompanyRef[];
  existingFidelizaciones: FidelizacionRecord[];
  seenInFile: Set<string>;
  resolution?: RowResolution;
}): AnalyzedRow {
  const { sheetName, excelRowNumber, rowKey, raw, cfg, directory, existingFidelizaciones, seenInFile, resolution } =
    params;

  const warnings: string[] = [];
  const rawEmpName = cleanCellString(getMappedCell(raw, cfg, 'empresaNombre'));
  const rawEmpCuit = cleanCellString(getMappedCell(raw, cfg, 'empresaCuit'));
  const parsedFecha = parseSmartDate(getMappedCell(raw, cfg, 'fecha'));
  const notas = cleanCellString(getMappedCell(raw, cfg, 'notas'));
  const rawTipo = getMappedCell(raw, cfg, 'tipo');
  const tipo = normalizeFidelizacionTipo(rawTipo) || 'Otros';

  if (!rawEmpName && !rawEmpCuit && !resolution?.targetCompanyId) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'fidelizaciones',
      status: 'error',
      displayTitle: `Fila ${excelRowNumber}`,
      reason: 'Falta el nombre o CUIT de la empresa.',
      warnings,
      diffs: [],
    };
  }
  if (!parsedFecha.value) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'fidelizaciones',
      status: 'error',
      displayTitle: rawEmpName || `Fila ${excelRowNumber}`,
      reason: parsedFecha.warning || 'Falta una fecha válida para la acción de fidelización.',
      warnings,
      diffs: [],
    };
  }

  const link = resolveCompanyLink(directory, rawEmpName, rawEmpCuit, resolution);
  if (!link.company) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'fidelizaciones',
      status: 'review',
      displayTitle: `${rawEmpName || rawEmpCuit} · ${parsedFecha.value}`,
      issueKind: link.ambiguous ? 'ambiguous_company_match' : 'unlinked_company',
      ambiguousCandidates: link.ambiguous,
      reason: link.reason || 'No se encontró la empresa vinculada.',
      warnings,
      diffs: [],
    };
  }

  const company = link.company;
  const sig = `${company.id}::${parsedFecha.value}::${tipo}::${normalizeText(notas)}`;
  if (seenInFile.has(sig)) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'fidelizaciones',
      status: 'review',
      displayTitle: `${company.nombre} · ${tipo}`,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      issueKind: 'duplicate_in_file',
      isDuplicateInFile: true,
      reason: 'Acción de fidelización duplicada dentro del archivo.',
      warnings,
      diffs: [],
    };
  }
  seenInFile.add(sig);

  const existing = existingFidelizaciones.find(
    (f) => f.empresaId === company.id && f.fecha === parsedFecha.value && f.tipo === tipo
  );

  if (existing) {
    if (cfg.updatePreference === 'only_new') {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'fidelizaciones',
        status: 'unchanged',
        displayTitle: `${company.nombre} · ${tipo}`,
        matchedRecordId: existing.id,
        linkedCompanyId: company.id,
        linkedCompanyName: company.nombre,
        reason: 'Ya existe esta acción de fidelización.',
        warnings,
        diffs: [],
      };
    }
    const diffs: FieldDiff[] = [];
    const merged: FidelizacionRecord = { ...existing };
    if (notas && notas !== (existing.notas || '')) {
      diffs.push({
        field: 'notas',
        label: 'Notas',
        before: formatValueForDiff(existing.notas),
        after: notas,
      });
      merged.notas = notas;
    }
    if (diffs.length === 0) {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'fidelizaciones',
        status: 'unchanged',
        displayTitle: `${company.nombre} · ${tipo}`,
        displaySubtitle: parsedFecha.value,
        matchedRecordId: existing.id,
        linkedCompanyId: company.id,
        linkedCompanyName: company.nombre,
        reason: 'Sin cambios respecto a la acción existente.',
        warnings,
        diffs: [],
      };
    }
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'fidelizaciones',
      status: 'update',
      displayTitle: `${company.nombre} · ${tipo}`,
      displaySubtitle: parsedFecha.value,
      matchedRecordId: existing.id,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      warnings,
      diffs,
      proposedEntity: merged,
    };
  }

  if (cfg.updatePreference === 'only_update') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'fidelizaciones',
      status: 'ignored',
      displayTitle: `${company.nombre} · ${tipo}`,
      reason: 'Modo "Solo actualizar existentes".',
      warnings,
      diffs: [],
    };
  }

  const record: FidelizacionRecord = {
    id: sanitizeFirestoreId('fid'),
    empresaId: company.id,
    empresaNombre: company.nombre,
    fecha: parsedFecha.value,
    tipo,
    notas,
  };

  return {
    rowKey,
    sheetName,
    excelRowNumber,
    target: 'fidelizaciones',
    status: 'new',
    displayTitle: `${company.nombre} · ${tipo}`,
    displaySubtitle: `${parsedFecha.value}${notas ? ` · ${notas.slice(0, 50)}` : ''}`,
    linkedCompanyId: company.id,
    linkedCompanyName: company.nombre,
    warnings,
    diffs: [],
    proposedEntity: record,
  };
}

function analyzePlanTaskRow(params: {
  sheetName: string;
  excelRowNumber: number;
  rowKey: string;
  raw: Record<string, unknown>;
  cfg: SheetImportConfig;
  directory: VirtualCompanyRef[];
  existingPlanTasks: PlanTask[];
  seenInFile: Set<string>;
  resolution?: RowResolution;
}): AnalyzedRow {
  const { sheetName, excelRowNumber, rowKey, raw, cfg, directory, existingPlanTasks, seenInFile, resolution } =
    params;

  const warnings: string[] = [];
  const titulo = cleanCellString(getMappedCell(raw, cfg, 'titulo'));
  if (!titulo) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'planTasks',
      status: 'error',
      displayTitle: `Fila ${excelRowNumber} (sin título)`,
      reason: 'Falta el título de la tarea (campo obligatorio).',
      warnings,
      diffs: [],
    };
  }

  const rawEmpName = cleanCellString(getMappedCell(raw, cfg, 'empresaNombre'));
  const rawEmpCuit = cleanCellString(getMappedCell(raw, cfg, 'empresaCuit'));
  let linkedCompany: VirtualCompanyRef | undefined;

  if (rawEmpName || rawEmpCuit || resolution?.targetCompanyId) {
    const link = resolveCompanyLink(directory, rawEmpName, rawEmpCuit, resolution);
    if (!link.company) {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'planTasks',
        status: 'review',
        displayTitle: titulo,
        displaySubtitle: rawEmpName || rawEmpCuit,
        issueKind: link.ambiguous ? 'ambiguous_company_match' : 'unlinked_company',
        ambiguousCandidates: link.ambiguous,
        reason: link.reason || 'No se pudo vincular la empresa de esta tarea.',
        warnings,
        diffs: [],
      };
    }
    linkedCompany = link.company;
  }

  const rawFecha = getMappedCell(raw, cfg, 'fechaObjetivo');
  const parsedFecha = isNonEmptyCell(rawFecha) ? parseSmartDate(rawFecha) : { value: '' };
  if (parsedFecha.warning) warnings.push(parsedFecha.warning);

  const sectores = normalizePlanSectors(getMappedCell(raw, cfg, 'sectores'));
  const prioridad = normalizePlanPriority(getMappedCell(raw, cfg, 'prioridad'));
  const estado = normalizePlanStatus(getMappedCell(raw, cfg, 'estado'));
  const semana = cleanCellString(getMappedCell(raw, cfg, 'semana'));
  const linkDrive = cleanCellString(getMappedCell(raw, cfg, 'linkDrive'));

  const sig = `${normalizeText(titulo)}::${parsedFecha.value}::${linkedCompany?.id || ''}`;
  if (seenInFile.has(sig)) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'planTasks',
      status: 'review',
      displayTitle: titulo,
      issueKind: 'duplicate_in_file',
      isDuplicateInFile: true,
      reason: 'Tarea duplicada dentro del archivo.',
      warnings,
      diffs: [],
    };
  }
  seenInFile.add(sig);

  const existing = existingPlanTasks.find(
    (t) =>
      normalizeText(t.titulo) === normalizeText(titulo) &&
      (!parsedFecha.value || t.fechaObjetivo === parsedFecha.value) &&
      (!linkedCompany || !t.empresaId || t.empresaId === linkedCompany.id)
  );

  if (existing) {
    if (cfg.updatePreference === 'only_new') {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'planTasks',
        status: 'unchanged',
        displayTitle: titulo,
        matchedRecordId: existing.id,
        reason: 'Ya existe esta tarea.',
        warnings,
        diffs: [],
      };
    }
    const diffs: FieldDiff[] = [];
    const merged: PlanTask = { ...existing };

    if (sectores.length > 0 && sectores.join(',') !== (existing.sectores || []).join(',')) {
      diffs.push({
        field: 'sectores',
        label: 'Áreas',
        before: formatValueForDiff(existing.sectores),
        after: sectores.join(', '),
      });
      merged.sectores = sectores;
      merged.sector = sectores[0] ?? '';
    }
    if (prioridad && prioridad !== existing.prioridad) {
      diffs.push({ field: 'prioridad', label: 'Prioridad', before: existing.prioridad, after: prioridad });
      merged.prioridad = prioridad;
    }
    if (estado && estado !== existing.estado) {
      diffs.push({ field: 'estado', label: 'Estado', before: existing.estado, after: estado });
      merged.estado = estado;
    }
    if (parsedFecha.value && parsedFecha.value !== existing.fechaObjetivo) {
      diffs.push({
        field: 'fechaObjetivo',
        label: 'Fecha objetivo',
        before: existing.fechaObjetivo,
        after: parsedFecha.value,
      });
      merged.fechaObjetivo = parsedFecha.value;
    }
    if (linkDrive && linkDrive !== (existing.linkDrive || '')) {
      diffs.push({
        field: 'linkDrive',
        label: 'Enlace Drive',
        before: formatValueForDiff(existing.linkDrive),
        after: linkDrive,
      });
      merged.linkDrive = linkDrive;
    }
    if (linkedCompany && linkedCompany.id !== existing.empresaId) {
      diffs.push({
        field: 'empresaNombre',
        label: 'Empresa',
        before: formatValueForDiff(existing.empresaNombre),
        after: linkedCompany.nombre,
      });
      merged.empresaId = linkedCompany.id;
      merged.empresaNombre = linkedCompany.nombre;
    }

    if (diffs.length === 0) {
      return {
        rowKey,
        sheetName,
        excelRowNumber,
        target: 'planTasks',
        status: 'unchanged',
        displayTitle: titulo,
        matchedRecordId: existing.id,
        reason: 'Sin cambios respecto a la tarea existente.',
        warnings,
        diffs: [],
      };
    }

    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'planTasks',
      status: 'update',
      displayTitle: titulo,
      displaySubtitle: linkedCompany?.nombre || merged.estado,
      matchedRecordId: existing.id,
      linkedCompanyId: linkedCompany?.id,
      linkedCompanyName: linkedCompany?.nombre,
      warnings,
      diffs,
      proposedEntity: merged,
    };
  }

  if (cfg.updatePreference === 'only_update') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'planTasks',
      status: 'ignored',
      displayTitle: titulo,
      reason: 'Modo "Solo actualizar existentes".',
      warnings,
      diffs: [],
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  const newTask: PlanTask = {
    id: sanitizeFirestoreId('plan'),
    titulo,
    sector: sectores[0] ?? '',
    sectores,
    fechaObjetivo: parsedFecha.value || today,
    semana: semana || CURRENT_PLAN_WEEK,
    prioridad: prioridad || 'Media',
    estado: estado || 'Pendiente',
    ...(linkedCompany ? { empresaId: linkedCompany.id, empresaNombre: linkedCompany.nombre } : {}),
    ...(linkDrive ? { linkDrive } : {}),
  };

  return {
    rowKey,
    sheetName,
    excelRowNumber,
    target: 'planTasks',
    status: 'new',
    displayTitle: newTask.titulo,
    displaySubtitle: `${newTask.estado} · ${newTask.fechaObjetivo}${linkedCompany ? ` · ${linkedCompany.nombre}` : ''}`,
    linkedCompanyId: linkedCompany?.id,
    linkedCompanyName: linkedCompany?.nombre,
    warnings,
    diffs: [],
    proposedEntity: newTask,
  };
}

function analyzeCobranzaEventRow(params: {
  sheetName: string;
  excelRowNumber: number;
  rowKey: string;
  raw: Record<string, unknown>;
  cfg: SheetImportConfig;
  directory: VirtualCompanyRef[];
  existingEvents: CobranzaEvent[];
  seenInFile: Set<string>;
  resolution?: RowResolution;
}): AnalyzedRow {
  const { sheetName, excelRowNumber, rowKey, raw, cfg, directory, existingEvents, seenInFile, resolution } =
    params;

  const warnings: string[] = [];
  const rawEmpName = cleanCellString(getMappedCell(raw, cfg, 'empresaNombre'));
  const rawEmpCuit = cleanCellString(getMappedCell(raw, cfg, 'empresaCuit'));
  const parsedFecha = parseSmartDate(getMappedCell(raw, cfg, 'fecha'));
  const rawPeriodo = getMappedCell(raw, cfg, 'periodo');
  const parsedPeriodo = isNonEmptyCell(rawPeriodo)
    ? parseSmartPeriod(rawPeriodo)
    : { value: parsedFecha.value ? parsedFecha.value.slice(0, 7) : CURRENT_PERIOD };

  const tipo = normalizeCobranzaEventType(getMappedCell(raw, cfg, 'tipo')) || 'Pago';
  const detalle = cleanCellString(getMappedCell(raw, cfg, 'detalle'));
  const loteId = cleanCellString(getMappedCell(raw, cfg, 'loteId'));
  const parsedMonto = parseSmartNumber(getMappedCell(raw, cfg, 'monto'));
  const parsedRet = parseSmartNumber(getMappedCell(raw, cfg, 'retenciones'));

  if (!rawEmpName && !rawEmpCuit && !resolution?.targetCompanyId) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'cobranzaEvents',
      status: 'error',
      displayTitle: `Fila ${excelRowNumber}`,
      reason: 'Falta el nombre o CUIT de la empresa.',
      warnings,
      diffs: [],
    };
  }
  if (!parsedFecha.value) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'cobranzaEvents',
      status: 'error',
      displayTitle: rawEmpName || `Fila ${excelRowNumber}`,
      reason: parsedFecha.warning || 'Falta una fecha válida.',
      warnings,
      diffs: [],
    };
  }

  const link = resolveCompanyLink(directory, rawEmpName, rawEmpCuit, resolution);
  if (!link.company) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'cobranzaEvents',
      status: 'review',
      displayTitle: `${rawEmpName || rawEmpCuit} · ${parsedFecha.value}`,
      issueKind: link.ambiguous ? 'ambiguous_company_match' : 'unlinked_company',
      ambiguousCandidates: link.ambiguous,
      reason: link.reason || 'No se encontró la empresa vinculada.',
      warnings,
      diffs: [],
    };
  }

  const company = link.company;
  const monto = parsedMonto.value !== null ? Math.max(0, parsedMonto.value) : 0;
  const retenciones = parsedRet.value !== null ? Math.max(0, parsedRet.value) : 0;
  const sig = `${company.id}::${parsedFecha.value}::${tipo}::${monto}::${normalizeText(detalle)}`;

  if (seenInFile.has(sig)) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'cobranzaEvents',
      status: 'review',
      displayTitle: `${company.nombre} · ${tipo}`,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      issueKind: 'duplicate_in_file',
      isDuplicateInFile: true,
      reason: 'Evento de cobranza duplicado dentro del archivo.',
      warnings,
      diffs: [],
    };
  }
  seenInFile.add(sig);

  const existing = existingEvents.find(
    (ev) =>
      ev.empresaId === company.id &&
      ev.fecha === parsedFecha.value &&
      ev.tipo === tipo &&
      (ev.monto || 0) === monto &&
      normalizeText(ev.detalle) === normalizeText(detalle)
  );

  if (existing) {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'cobranzaEvents',
      status: 'unchanged',
      displayTitle: `${company.nombre} · ${tipo}`,
      matchedRecordId: existing.id,
      linkedCompanyId: company.id,
      linkedCompanyName: company.nombre,
      reason: 'Este evento de cobranza ya existe.',
      warnings,
      diffs: [],
    };
  }

  if (cfg.updatePreference === 'only_update') {
    return {
      rowKey,
      sheetName,
      excelRowNumber,
      target: 'cobranzaEvents',
      status: 'ignored',
      displayTitle: `${company.nombre} · ${tipo}`,
      reason: 'Modo "Solo actualizar existentes".',
      warnings,
      diffs: [],
    };
  }

  const record: CobranzaEvent = {
    id: sanitizeFirestoreId('cev'),
    empresaId: company.id,
    empresaNombre: company.nombre,
    periodo: parsedPeriodo.value || CURRENT_PERIOD,
    fecha: parsedFecha.value,
    tipo,
    monto,
    retenciones,
    detalle,
    ...(loteId ? { loteId } : {}),
  };

  return {
    rowKey,
    sheetName,
    excelRowNumber,
    target: 'cobranzaEvents',
    status: 'new',
    displayTitle: `${company.nombre} · ${tipo}`,
    displaySubtitle: `${parsedFecha.value}${detalle ? ` · ${detalle.slice(0, 50)}` : ''}`,
    linkedCompanyId: company.id,
    linkedCompanyName: company.nombre,
    warnings,
    diffs: [],
    proposedEntity: record,
  };
}

// ============================================================================
// 8. ATOMIC COMMIT PAYLOAD & FINAL EXECUTION REPORT BUILDER
// ============================================================================

export function buildCommitPayloadAndReport(params: {
  analysis: WorkbookAnalysis;
  fileName: string;
  mode: ImportMode;
  profileName?: string;
}): {
  payload: UniversalImportCommitPayload;
  draftReport: ImportExecutionReport;
} {
  const payload: UniversalImportCommitPayload = {
    companies: { created: [], updated: [] },
    payments: { created: [], updated: [] },
    companyActivities: { created: [], updated: [] },
    fidelizaciones: { created: [], updated: [] },
    planTasks: { created: [], updated: [] },
    cobranzaEvents: { created: [], updated: [] },
  };

  const moduleMap = new Map<ActiveImportTargetId, ModuleExecutionSummary>();
  const ensureMod = (target: ActiveImportTargetId): ModuleExecutionSummary => {
    let mod = moduleMap.get(target);
    if (!mod) {
      mod = {
        target,
        label: IMPORT_TARGET_SCHEMAS[target].label,
        created: 0,
        updated: 0,
        unchanged: 0,
        skipped: 0,
        errors: 0,
      };
      moduleMap.set(target, mod);
    }
    return mod;
  };

  const issues: ImportExecutionReport['issues'] = [];

  for (const sheet of params.analysis.sheets) {
    if (!sheet.config.enabled || sheet.config.target === 'ignore' || !sheet.permissionAllowed) {
      continue;
    }

    for (const row of sheet.rows) {
      const mod = ensureMod(row.target);

      if (row.status === 'new' && row.proposedEntity) {
        mod.created += 1;
        if (row.target === 'companies') payload.companies.created.push(row.proposedEntity as Company);
        else if (row.target === 'payments') payload.payments.created.push(row.proposedEntity as PaymentRecord);
        else if (row.target === 'companyActivities') {
          payload.companyActivities.created.push(row.proposedEntity as CompanyActivityRecord);
        } else if (row.target === 'fidelizaciones') {
          payload.fidelizaciones.created.push(row.proposedEntity as FidelizacionRecord);
        } else if (row.target === 'planTasks') {
          payload.planTasks.created.push(row.proposedEntity as PlanTask);
        } else if (row.target === 'cobranzaEvents') {
          payload.cobranzaEvents.created.push(row.proposedEntity as CobranzaEvent);
        }
      } else if (row.status === 'update' && row.proposedEntity) {
        mod.updated += 1;
        if (row.target === 'companies') payload.companies.updated.push(row.proposedEntity as Company);
        else if (row.target === 'payments') payload.payments.updated.push(row.proposedEntity as PaymentRecord);
        else if (row.target === 'companyActivities') {
          payload.companyActivities.updated.push(row.proposedEntity as CompanyActivityRecord);
        } else if (row.target === 'fidelizaciones') {
          payload.fidelizaciones.updated.push(row.proposedEntity as FidelizacionRecord);
        } else if (row.target === 'planTasks') {
          payload.planTasks.updated.push(row.proposedEntity as PlanTask);
        } else if (row.target === 'cobranzaEvents') {
          payload.cobranzaEvents.updated.push(row.proposedEntity as CobranzaEvent);
        }
      } else if (row.status === 'unchanged') {
        mod.unchanged += 1;
      } else if (row.status === 'error') {
        mod.errors += 1;
        issues.push({
          sheetName: row.sheetName,
          excelRowNumber: row.excelRowNumber,
          title: row.displayTitle,
          status: 'error',
          reason: row.reason || 'Error de validación.',
        });
      } else {
        // 'review' (unresolved) or 'ignored' are safely skipped without writing
        mod.skipped += 1;
        issues.push({
          sheetName: row.sheetName,
          excelRowNumber: row.excelRowNumber,
          title: row.displayTitle,
          status: row.status === 'review' ? 'review' : 'ignored',
          reason:
            row.status === 'review'
              ? `No importado por requerir revisión: ${row.reason || 'conflicto pendiente'}`
              : row.reason || 'Omitido manualmente.',
        });
      }
    }
  }

  const modules = Array.from(moduleMap.values());
  const totals = modules.reduce(
    (acc, m) => ({
      created: acc.created + m.created,
      updated: acc.updated + m.updated,
      unchanged: acc.unchanged + m.unchanged,
      skipped: acc.skipped + m.skipped,
      errors: acc.errors + m.errors,
    }),
    { created: 0, updated: 0, unchanged: 0, skipped: 0, errors: 0 }
  );

  return {
    payload,
    draftReport: {
      executedAt: new Date().toISOString(),
      fileName: params.fileName,
      mode: params.mode,
      profileName: params.profileName,
      totals,
      modules,
      issues,
      syncedToCloud: false,
    },
  };
}

// ============================================================================
// 9. EXCEL TEMPLATE & REPORT DOWNLOADS
// ============================================================================

export function downloadMultiSheetTemplate(brandName: string): void {
  const wb = XLSX.utils.book_new();

  const companiesSheet = XLSX.utils.json_to_sheet([
    {
      Nombre: 'Ejemplo Empresa S.A.',
      CUIT: '30-71234567-9',
      Estado: 'Activa',
      Rubro: 'Industria y Logística',
      Empleados: 120,
      Localidad: 'San Miguel de Tucumán',
      Direccion: 'Av. Aconquija 1200',
      Contacto_Principal: 'Laura Díaz',
      Telefono_Principal: '3815123456',
      Contacto_Difusion: 'Sofía Pérez',
      Telefono_Difusion: '3815000111',
      Email_Difusion: 'rrhh@ejemplo.com.ar',
      Link_Base_Empleados: '',
      Fecha_Base_Empleados: '',
      Link_Contrato: '',
      Link_Propuesta: '',
      Nivel_Fidelizacion: 'Fidelización Presencial',
      Contacto_Cobranza: 'Martín López',
      Telefono_Cobro: '3815999888',
      Email_Cobro: 'pagos@ejemplo.com.ar',
      Dia_Vencimiento: '15',
      Facturacion_Controlada: 'Sí',
      Precio_Individual: 2500,
      Proxima_Fecha_Facturar: '',
      Fecha_Proximo_Aumento: '',
      Frecuencia_Actualizacion: 'Trimestral',
      Formula_Aumento: 'porcentaje',
      Valor_Aumento: 10,
      Fecha_Baja: '',
      Motivo_Baja: '',
    },
  ]);

  const paymentsSheet = XLSX.utils.json_to_sheet([
    {
      Empresa: 'Ejemplo Empresa S.A.',
      CUIT: '30-71234567-9',
      Periodo: CURRENT_PERIOD,
      Monto_Facturado: 300000,
      Monto_Cobrado: 300000,
      Retenciones: 0,
      Estado: 'Al día',
      Fecha_Pago: new Date().toISOString().slice(0, 10),
      Fecha_Vencimiento: `${CURRENT_PERIOD}-15`,
      Numero_Factura: 'FC-A 0001-00000001',
      Medio_Pago: 'Transferencia Bancaria',
      Observaciones: '',
    },
  ]);

  const historialSheet = XLSX.utils.json_to_sheet([
    {
      Empresa: 'Ejemplo Empresa S.A.',
      Fecha: new Date().toISOString().slice(0, 10),
      Tipo: 'Paso a Activa',
      Detalle: 'Firma de convenio anual',
      Estado_Anterior: 'Prospecto',
      Estado_Nuevo: 'Activa',
    },
  ]);

  const fidelizacionSheet = XLSX.utils.json_to_sheet([
    {
      Empresa: 'Ejemplo Empresa S.A.',
      Fecha: new Date().toISOString().slice(0, 10),
      Tipo: 'Visita',
      Notas: 'Reunión con RRHH para presentación de beneficios',
    },
  ]);

  const tareasSheet = XLSX.utils.json_to_sheet([
    {
      Titulo: 'Enviar propuesta actualizada',
      Sector: 'Empresas',
      Fecha_Objetivo: new Date().toISOString().slice(0, 10),
      Prioridad: 'Media',
      Estado: 'Pendiente',
      Empresa: 'Ejemplo Empresa S.A.',
      Link_Drive: '',
    },
  ]);

  XLSX.utils.book_append_sheet(wb, companiesSheet, 'Empresas');
  XLSX.utils.book_append_sheet(wb, paymentsSheet, 'Cobranzas');
  XLSX.utils.book_append_sheet(wb, historialSheet, 'Historial_Comercial');
  XLSX.utils.book_append_sheet(wb, fidelizacionSheet, 'Fidelizaciones');
  XLSX.utils.book_append_sheet(wb, tareasSheet, 'Tareas_Comerciales');

  XLSX.writeFile(wb, `${brandName}_Plantilla_Completa_MultiHoja.xlsx`);
}

export function downloadImportReportExcel(report: ImportExecutionReport, brandName: string): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = report.modules.map((m) => ({
    Modulo: m.label,
    Nuevos: m.created,
    Actualizados: m.updated,
    Sin_Cambios: m.unchanged,
    Omitidos_Revision: m.skipped,
    Errores: m.errors,
  }));

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumen_Importacion');

  if (report.issues.length > 0) {
    const issueRows = report.issues.map((i) => ({
      Hoja: i.sheetName,
      Fila_Excel: i.excelRowNumber,
      Registro: i.title,
      Tipo: i.status === 'error' ? 'Error' : i.status === 'review' ? 'Requería revisión' : 'Omitido',
      Motivo: i.reason,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(issueRows), 'Detalle_Observaciones');
  }

  const stamp = report.executedAt.slice(0, 16).replace(/[:T]/g, '-');
  XLSX.writeFile(wb, `${brandName}_Informe_Importacion_${stamp}.xlsx`);
}

export { COMPANY_STATUS_OPTIONS };
