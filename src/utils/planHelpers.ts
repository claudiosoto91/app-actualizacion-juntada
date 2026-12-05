import * as XLSX from 'xlsx';
import type {
  BonusTicketState,
  Company,
  MarketingEspecial,
  MarketingLog,
  MarketingReelSorteo,
  MetaReport,
  PlanSector,
  PlanTask,
} from '../types';
import { calcIncreaseProjection, calcMonthlyAmount } from './calculations';

export const ALL_PLAN_SECTORS: PlanSector[] = [
  'Marketing',
  'Cobranzas',
  'Comercios',
  'Empresas',
  'General',
];

export interface SectorVisualMeta {
  id: PlanSector;
  label: string;
  owner: string;
  hex: string;
  textClass: string;
  surfaceClass: string;
  borderClass: string;
  activeButtonClass: string;
}

export const SECTOR_VISUALS: Record<PlanSector, SectorVisualMeta> = {
  Marketing: {
    id: 'Marketing',
    label: 'Marketing',
    owner: 'Redes y Difusión',
    hex: '#E52421',
    textClass: 'text-[#C91D1A] dark:text-red-300',
    surfaceClass: 'bg-red-50/45 dark:bg-red-950/30',
    borderClass: 'border-red-200/80 dark:border-red-900/50',
    activeButtonClass: 'bg-[#E52421] text-white border-[#E52421]',
  },
  Cobranzas: {
    id: 'Cobranzas',
    label: 'Cobranzas',
    owner: 'Facturación y Finanzas',
    hex: '#059669',
    textClass: 'text-[#047857] dark:text-emerald-300',
    surfaceClass: 'bg-emerald-50/45 dark:bg-emerald-950/30',
    borderClass: 'border-emerald-200/80 dark:border-emerald-900/50',
    activeButtonClass: 'bg-[#059669] text-white border-[#059669]',
  },
  Comercios: {
    id: 'Comercios',
    label: 'Comercios',
    owner: 'Área Comercial',
    hex: '#2563EB',
    textClass: 'text-[#1D4ED8] dark:text-blue-300',
    surfaceClass: 'bg-blue-50/45 dark:bg-blue-950/30',
    borderClass: 'border-blue-200/80 dark:border-blue-900/50',
    activeButtonClass: 'bg-[#2563EB] text-white border-[#2563EB]',
  },
  Empresas: {
    id: 'Empresas',
    label: 'Empresas',
    owner: 'Convenios y RRHH',
    hex: '#D97706',
    textClass: 'text-[#B45309] dark:text-amber-300',
    surfaceClass: 'bg-amber-50/45 dark:bg-amber-950/30',
    borderClass: 'border-amber-200/80 dark:border-amber-900/50',
    activeButtonClass: 'bg-[#D97706] text-white border-[#D97706]',
  },
  General: {
    id: 'General',
    label: 'General',
    owner: 'Dirección General',
    hex: '#7C3AED',
    textClass: 'text-[#6D28D9] dark:text-violet-300',
    surfaceClass: 'bg-violet-50/45 dark:bg-violet-950/30',
    borderClass: 'border-violet-200/80 dark:border-violet-900/50',
    activeButtonClass: 'bg-[#7C3AED] text-white border-[#7C3AED]',
  },
};

export function getTaskSectors(task: PlanTask): PlanSector[] {
  if (Array.isArray(task.sectores)) {
    return task.sectores.filter((s): s is PlanSector => ALL_PLAN_SECTORS.includes(s));
  }
  if (task.sector && ALL_PLAN_SECTORS.includes(task.sector)) {
    return [task.sector];
  }
  return [];
}

export function normalizePlanTask(task: Partial<PlanTask> & { id: string }): PlanTask {
  let sectores: PlanSector[];
  if (Array.isArray(task.sectores)) {
    sectores = task.sectores.filter((s): s is PlanSector =>
      ALL_PLAN_SECTORS.includes(s as PlanSector)
    );
  } else if (task.sector && ALL_PLAN_SECTORS.includes(task.sector as PlanSector)) {
    sectores = [task.sector as PlanSector];
  } else {
    sectores = [];
  }

  return {
    id: task.id,
    titulo: task.titulo || 'Tarea semanal',
    sector: sectores[0] ?? '',
    sectores,
    fechaObjetivo: task.fechaObjetivo || new Date().toISOString().slice(0, 10),
    semana: task.semana || 'Semana 48 · 23 al 29 Nov 2026',
    prioridad:
      task.prioridad === 'Alta'
        ? 'Alta'
        : task.prioridad === 'Baja'
          ? 'Baja'
          : 'Media',
    estado:
      task.estado === 'En Proceso' || task.estado === 'Completado'
        ? task.estado
        : 'Pendiente',
    empresaId: task.empresaId || '',
    empresaNombre: task.empresaNombre || '',
    linkDrive: task.linkDrive || '',
  };
}

export function exportEmpresasExcel(companies: Company[], brandName = 'Bonus Ticket') {
  const safeBrand = brandName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Bonus Ticket';
  const rows = companies.map((c) => {
    const mensual = calcMonthlyAmount(c.empleados, c.precioIndividual);
    const proj = calcIncreaseProjection(
      c.empleados,
      c.precioIndividual,
      c.formulaAumento,
      c.valorAumento
    );
    return {
      Cliente: c.nombre,
      Rubro: c.rubro || '',
      Estado: c.estado,
      Localidad: c.localidad,
      Direccion: c.direccion,
      Volumen_Usuarios: c.empleados,
      Fecha_Base: c.fechaBaseEmpleados || '',
      Nivel_Atencion: c.nivelFidelizacion,
      Contacto_Principal: c.contactoPrincipal,
      Telefono: c.telefonoPrincipal,
      Contacto_Difusion: c.contactoDifusion,
      Telefono_Difusion: c.telefonoDifusion || '',
      Mail_Difusion: c.mailDifusion,
      Contacto_Cobranza: c.contactoCobranza,
      Mail_Cobro: c.mailCobro,
      Precio_Individual: c.precioIndividual,
      Abono_Mensual_Total: mensual,
      Proximo_Aumento: c.fechaProximoAumento,
      Formula_Aumento: proj.formulaLabel,
      Nuevo_Total_Proyectado: proj.nuevoTotalMensual,
      Fecha_Baja: c.fechaBaja || '',
      Motivo_Baja: c.motivoBaja || '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Clientes');
  XLSX.writeFile(wb, `${safeBrand}_Clientes_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportMarketingExcel(
  metaReports: MetaReport[],
  marketingLogs: MarketingLog[],
  marketingEspeciales: MarketingEspecial[] = [],
  marketingReelsSorteos: MarketingReelSorteo[] = [],
  brandName = 'Bonus Ticket'
) {
  const safeBrand = brandName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Bonus Ticket';
  const metaRows = metaReports.map((r) => ({
    'Período': r.periodo,
    'Fecha de Carga': r.fechaCarga,
    Origen: r.origen,
    Alcance: r.alcance,
    Visualizaciones: r.visualizaciones,
    'Visitas al Perfil': r.visitasPerfil,
    Interacciones: r.interacciones,
    'Clics en Enlace': r.clicsEnlace,
    'Nuevos Seguidores': r.nuevosSeguidores,
    'Análisis Ejecutivo': r.analisisEjecutivo,
  }));

  const especialesRows = marketingEspeciales.map((e) => ({
    'Campaña': e.nombre,
    Tipo: e.tipo || 'Promoción Comercial',
    Estado: e.estado || 'Activa',
    'Fecha de Inicio': e.fechaInicio,
    'Fecha de Fin': e.fechaFin,
    Rubros: Array.isArray(e.rubros) ? e.rubros.join(', ') : '',
    Observaciones: e.observaciones || '',
  }));

  const reelsRows = marketingReelsSorteos.map((r) => ({
    Fecha: r.fecha,
    Formato: r.categoria,
    Objetivo: r.objetivo || 'Marca',
    Canal: r.canal || '',
    'Título/Descripción': r.titulo,
    'Cliente Vinculado': r.empresaNombre || 'General / Marca',
    Enlace: r.enlace || '',
  }));

  const weeklyLogs = marketingLogs.filter((l) => l.tipoEntrega === 'Checklist Semanal');
  const bitacoraRows = weeklyLogs.map((l) => ({
    Semana: l.semana,
    Fecha: l.fecha,
    Cumplimiento: l.checks
      ? `${Object.values(l.checks).filter(Boolean).length}/${Object.keys(l.checks).length}`
      : 'Registrado',
    Notas: l.notas || '',
  }));

  const sheetOrHeader = (rows: Array<Record<string, unknown>>, headers: string[]) =>
    rows.length > 0 ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([headers]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(metaRows, [
      'Período',
      'Fecha de Carga',
      'Origen',
      'Alcance',
      'Visualizaciones',
      'Visitas al Perfil',
      'Interacciones',
      'Clics en Enlace',
      'Nuevos Seguidores',
      'Análisis Ejecutivo',
    ]),
    'Reportes_Rendimiento'
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(especialesRows, [
      'Campaña',
      'Tipo',
      'Estado',
      'Fecha de Inicio',
      'Fecha de Fin',
      'Rubros',
      'Observaciones',
    ]),
    'Campanas_y_Promociones'
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(reelsRows, [
      'Fecha',
      'Formato',
      'Objetivo',
      'Canal',
      'Título/Descripción',
      'Cliente Vinculado',
      'Enlace',
    ]),
    'Entregables_Clave'
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheetOrHeader(bitacoraRows, ['Semana', 'Fecha', 'Cumplimiento', 'Notas']),
    'Bitacora_Semanal'
  );
  XLSX.writeFile(wb, `${safeBrand}_Marketing_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportPlanificacionExcel(
  planTasks: PlanTask[],
  label = 'General',
  brandName = 'Bonus Ticket'
) {
  const safeBrand = brandName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Bonus Ticket';
  const rows = planTasks.map((t) => ({
    Semana: t.semana,
    Titulo: t.titulo,
    Areas_Vinculadas: getTaskSectors(t).join(' + ') || 'Sin etiqueta',
    Estado: t.estado,
    Prioridad: t.prioridad,
    Fecha_Objetivo: t.fechaObjetivo,
    Cliente: t.empresaNombre || 'General',
    Link_Drive: t.linkDrive || '',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Planificacion_Semanal');
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
  XLSX.writeFile(
    wb,
    `${safeBrand}_Planificacion_${safeLabel}_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function exportDashboardConsolidatedExcel(
  state: BonusTicketState,
  activePeriod: string,
  brandName = state.config?.brandName || 'Bonus Ticket'
) {
  const safeBrand = brandName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Bonus Ticket';
  const activeCompanies = state.companies.filter((c) => c.estado === 'Activa');
  const prospects = state.companies.filter((c) => c.estado === 'Prospecto');
  const periodPayments = state.payments.filter((p) => p.periodo === activePeriod);
  const facturado =
    periodPayments.length > 0
      ? periodPayments.reduce((s, p) => s + p.montoFacturado, 0)
      : activeCompanies.reduce((s, c) => s + calcMonthlyAmount(c.empleados, c.precioIndividual), 0);
  const cobrado = periodPayments.reduce((s, p) => s + p.montoCobrado, 0);
  const retenciones = periodPayments.reduce((s, p) => s + p.retenciones, 0);
  const pendiente = Math.max(0, facturado - cobrado - retenciones);
  const latestMeta = [...state.metaReports].sort((a, b) =>
    b.fechaCarga.localeCompare(a.fechaCarga)
  )[0];
  const tasksDone = state.tasks.filter((t) => t.estado === 'Listo').length;

  const kpiSummary = [
    { Indicador: 'Empresa / Marca', Valor: brandName },
    { Indicador: 'Período Analizado', Valor: activePeriod },
    { Indicador: 'Clientes Activos', Valor: activeCompanies.length },
    { Indicador: 'Prospectos en Negociación', Valor: prospects.length },
    {
      Indicador: 'Usuarios / Volumen Activo',
      Valor: activeCompanies.reduce((s, c) => s + c.empleados, 0),
    },
    { Indicador: 'Facturado del Período ($)', Valor: facturado },
    { Indicador: 'Cobrado ($)', Valor: cobrado },
    { Indicador: 'Pendiente de Cobro ($)', Valor: pendiente },
    { Indicador: 'Alcance Redes', Valor: latestMeta?.alcance ?? 0 },
    { Indicador: 'Visualizaciones', Valor: latestMeta?.visualizaciones ?? 0 },
    { Indicador: 'Clics a Web', Valor: latestMeta?.clicsEnlace ?? 0 },
    { Indicador: 'Campañas Registradas', Valor: state.marketingEspeciales.length },
    { Indicador: 'Entregables Producidos', Valor: state.marketingReelsSorteos.length },
    { Indicador: 'Tareas Semanales Listas', Valor: tasksDone },
    { Indicador: 'Tareas Semanales Pendientes/En Proceso', Valor: state.tasks.length - tasksDone },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpiSummary), 'Resumen_KPIs');

  const empRows = state.companies.map((c) => ({
    Cliente: c.nombre,
    Rubro: c.rubro || '',
    Estado: c.estado,
    Localidad: c.localidad,
    Volumen: c.empleados,
    Abono_Mensual: calcMonthlyAmount(c.empleados, c.precioIndividual),
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(empRows), 'Clientes');

  const taskRows = state.tasks.map((t) => ({
    Fecha: t.fecha,
    Tarea: t.titulo,
    Estado: t.estado,
    Cliente: t.empresaNombre || 'General',
    Notas: t.notas || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(taskRows), 'Reuniones_Semanales');

  XLSX.writeFile(wb, `${safeBrand}_Dashboard_${activePeriod}.xlsx`);
}
