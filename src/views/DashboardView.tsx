import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileBarChart2,
  Kanban,
  Megaphone,
  Receipt,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { BonusTicketState, PaymentStatus, ViewId, WeeklyTask } from '../types';
import {
  calcMonthlyAmount,
  daysOverdue,
  formatARS,
  formatNumber,
  formatPeriodLabel,
} from '../utils/calculations';
import {
  SECTOR_VISUALS,
  exportDashboardConsolidatedExcel,
  getTaskSectors,
} from '../utils/planHelpers';

interface DashboardViewProps {
  state: BonusTicketState;
  activePeriod: string;
  onChangePeriod: (period: string) => void;
  onOpenExecutiveReport: (dateFrom?: string, dateTo?: string) => void;
  onNavigate: (view: ViewId) => void;
  onAddTask?: (task: WeeklyTask) => void;
  onUpdateTask?: (task: WeeklyTask) => void;
  onDeleteTask?: (taskId: string) => void;
}

function computeEffectivePaymentStatus(
  facturado: number,
  cobrado: number,
  retenciones: number,
  fechaVencimiento: string,
  explicitStatus?: PaymentStatus
): PaymentStatus {
  const saldo = Math.max(0, facturado - cobrado - retenciones);
  if (facturado > 0 && saldo <= 0) return 'Al día';
  if (cobrado + retenciones > 0 && saldo > 0) return 'Parcial';
  if (
    facturado > 0 &&
    (explicitStatus === 'Vencida' || (saldo > 0 && daysOverdue(fechaVencimiento) > 0))
  ) {
    return 'Vencida';
  }
  return 'Pendiente';
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  activePeriod,
  onChangePeriod,
  onOpenExecutiveReport,
  onNavigate,
}) => {
  const periodOptions = useMemo(() => {
    const set = new Set<string>([activePeriod, '2026-11', '2026-10', '2026-09', '2026-12']);
    state.payments.forEach((p) => {
      if (p.periodo) set.add(p.periodo);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [state.payments, activePeriod]);

  // 1. Resumen de Empresas (mismas métricas que en la sección Empresas)
  const empresasSummary = useMemo(() => {
    const activas = state.companies.filter((c) => c.estado === 'Activa');
    const conPropuesta = state.companies.filter((c) => c.estado === 'Prospecto');
    const totalEmpleados = activas.reduce((sum, c) => sum + (c.empleados || 0), 0);
    const facturacionProyectada = activas.reduce(
      (sum, c) => sum + calcMonthlyAmount(c.empleados, c.precioIndividual),
      0
    );
    const activasSinAumento = activas.filter((c) => {
      if (!c.fechaProximoAumento) return false;
      const diffDays =
        (new Date(`${c.fechaProximoAumento}T00:00:00`).getTime() - Date.now()) /
        (1000 * 60 * 60 * 24);
      return diffDays <= 30;
    }).length;

    return {
      totalEmpresas: state.companies.length,
      activasCount: activas.length,
      conPropuestaCount: conPropuesta.length,
      totalEmpleados,
      facturacionProyectada,
      activasSinAumento,
    };
  }, [state.companies]);

  // 2. Resumen de Cobranzas (mismas métricas que en la sección Cobranzas para el período activo)
  const cobranzasSummary = useMemo(() => {
    const activeClients = state.companies.filter((c) => c.estado === 'Activa');
    const paymentByCompany = new Map(
      state.payments.filter((p) => p.periodo === activePeriod).map((p) => [p.empresaId, p])
    );

    let facturado = 0;
    let cobradoEfectivo = 0;
    let retenciones = 0;
    let saldoPendiente = 0;
    let alDiaCount = 0;
    let vencidasCount = 0;
    let facturadasCount = 0;

    for (const company of activeClients) {
      const p = paymentByCompany.get(company.id);
      const isFacturada = Boolean(p?.facturada || (p?.montoFacturado ?? 0) > 0);
      const fact = isFacturada ? p?.montoFacturado ?? 0 : 0;
      const cob = p?.montoCobrado ?? 0;
      const ret = p?.retenciones ?? 0;
      const saldo = Math.max(0, fact - cob - ret);
      const venc = p?.fechaVencimiento || `${activePeriod}-20`;
      const estado = computeEffectivePaymentStatus(fact, cob, ret, venc, p?.estado);

      facturado += fact;
      cobradoEfectivo += cob;
      retenciones += ret;
      saldoPendiente += saldo;
      if (isFacturada) facturadasCount += 1;
      if (estado === 'Al día') alDiaCount += 1;
      if (estado === 'Vencida') vencidasCount += 1;
    }

    const porcentajeCobrado =
      facturado > 0 ? Math.min(100, Math.round(((cobradoEfectivo + retenciones) / facturado) * 100)) : 0;

    return {
      clientesActivos: activeClients.length,
      facturadasCount,
      facturado,
      cobradoEfectivo,
      retenciones,
      saldoPendiente,
      alDiaCount,
      vencidasCount,
      porcentajeCobrado,
    };
  }, [state.companies, state.payments, activePeriod]);

  // 3. Resumen de Marketing (último reporte Meta + Especiales + Reels/Sorteos)
  const marketingSummary = useMemo(() => {
    const sortedReports = [...state.metaReports].sort((a, b) =>
      b.fechaCarga.localeCompare(a.fechaCarga)
    );
    const latest = sortedReports[0] || null;
    const especiales = state.marketingEspeciales || [];
    const especialesMes = especiales.filter(
      (e) => e.fechaInicio.slice(0, 7) === activePeriod || e.fechaFin.slice(0, 7) === activePeriod
    );
    const reelsSorteos = state.marketingReelsSorteos || [];
    const reelsMes = reelsSorteos.filter((r) => r.fecha.slice(0, 7) === activePeriod);

    return {
      latest,
      totalReports: sortedReports.length,
      especialesTotal: especiales.length,
      especialesMes: especialesMes.length,
      reelsTotal: reelsSorteos.length,
      reelsMes: reelsMes.length,
    };
  }, [state.metaReports, state.marketingEspeciales, state.marketingReelsSorteos, activePeriod]);

  // 4. Resumen de Planificación Semanal
  const planSummary = useMemo(() => {
    const tasks = state.planTasks || [];
    const porHacer = tasks.filter((t) => t.estado === 'Pendiente').length;
    const enProceso = tasks.filter((t) => t.estado === 'En Proceso').length;
    const hechas = tasks.filter((t) => t.estado === 'Completado').length;
    const pendientesPrioritarias = tasks
      .filter((t) => t.estado !== 'Completado')
      .sort((a, b) => {
        const prio: Record<string, number> = { Alta: 0, Media: 1, Baja: 2 };
        const diff = (prio[a.prioridad] ?? 1) - (prio[b.prioridad] ?? 1);
        if (diff !== 0) return diff;
        return (a.fechaObjetivo || '9999-12-31').localeCompare(b.fechaObjetivo || '9999-12-31');
      })
      .slice(0, 5);

    return {
      total: tasks.length,
      porHacer,
      enProceso,
      hechas,
      pendientesPrioritarias,
    };
  }, [state.planTasks]);

  const brandName =
    state.config?.brandName && state.config.brandName !== 'Syncro'
      ? state.config.brandName
      : 'Bonus Ticket';

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
            Resumen general de Empresas, Cobranzas, Marketing y Planificación semanal
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#101014] dark:text-[#F3F4F6] tracking-tight">
            Panel General
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg px-3 py-2">
            <Calendar className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0" />
            <select
              aria-label="Seleccionar período"
              value={activePeriod}
              onChange={(e) => onChangePeriod(e.target.value)}
              className="text-xs font-semibold text-[#101014] dark:text-[#F3F4F6] bg-transparent focus:outline-none"
            >
              {periodOptions.map((p) => (
                <option key={p} value={p}>
                  {formatPeriodLabel(p)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => exportDashboardConsolidatedExcel(state, activePeriod, brandName)}
            className="px-3.5 py-2 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar Excel</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenExecutiveReport(`${activePeriod}-01`, `${activePeriod}-30`)}
            className="px-4 py-2 bg-[#E52421] hover:bg-[#C91D1A] text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileBarChart2 className="w-3.5 h-3.5" />
            <span>Reporte Ejecutivo</span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 1. RESUMEN DE EMPRESAS                                            */}
      {/* ================================================================= */}
      <section aria-label="Resumen de Empresas" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#E52421]" />
            <h2 className="text-base font-bold text-[#101014] dark:text-[#F3F4F6]">
              Resumen de Empresas
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('empresas')}
            className="text-xs font-semibold text-[#E52421] dark:text-[#FF5A57] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Ir a Empresas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Empresas activas
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#16A34A] dark:text-emerald-400 mt-1.5">
              {empresasSummary.activasCount}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              De {empresasSummary.totalEmpresas} empresas en ficha maestra
            </div>
          </div>

          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Empresas con propuesta
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#D97706] dark:text-amber-400 mt-1.5">
              {empresasSummary.conPropuestaCount}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Prospectos y propuestas en seguimiento
            </div>
          </div>

          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-neutral-500 dark:text-neutral-400">
              <span>Empleados cubiertos</span>
              <Users className="w-3.5 h-3.5 text-neutral-400" />
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1.5">
              {formatNumber(empresasSummary.totalEmpleados)}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Beneficiarios en convenios activos
            </div>
          </div>

          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-neutral-500 dark:text-neutral-400">
              <span>Abono mensual proyectado</span>
              <TrendingUp className="w-3.5 h-3.5 text-neutral-400" />
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1.5 truncate">
              {formatARS(empresasSummary.facturacionProyectada)}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              {empresasSummary.activasSinAumento > 0
                ? `${empresasSummary.activasSinAumento} con aumento próximo (≤30d)`
                : 'Base mensual de empresas activas'}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2. RESUMEN DE COBRANZAS                                           */}
      {/* ================================================================= */}
      <section aria-label="Resumen de Cobranzas" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#E52421]" />
            <h2 className="text-base font-bold text-[#101014] dark:text-[#F3F4F6]">
              Resumen de Cobranzas · {formatPeriodLabel(activePeriod)}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('cobranzas')}
            className="text-xs font-semibold text-[#E52421] dark:text-[#FF5A57] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Ir a Cobranzas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Clientes activos
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1.5">
              {cobranzasSummary.clientesActivos}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              {cobranzasSummary.facturadasCount} facturados este mes
            </div>
          </div>

          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Facturado
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1.5 truncate">
              {formatARS(cobranzasSummary.facturado)}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Total emitido en {formatPeriodLabel(activePeriod)}
            </div>
          </div>

          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Cobrado efectivo
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#16A34A] dark:text-emerald-400 mt-1.5 truncate">
              {formatARS(cobranzasSummary.cobradoEfectivo)}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              {cobranzasSummary.porcentajeCobrado}% recuperado · {cobranzasSummary.alDiaCount} al día
            </div>
          </div>

          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Saldo pendiente
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#D97706] dark:text-amber-400 mt-1.5 truncate">
              {formatARS(cobranzasSummary.saldoPendiente)}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Retenciones: {formatARS(cobranzasSummary.retenciones)}
            </div>
          </div>

          <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-neutral-500 dark:text-neutral-400">
              <span>Cuentas vencidas</span>
              {cobranzasSummary.vencidasCount > 0 && (
                <AlertCircle className="w-3.5 h-3.5 text-[#DC2626] dark:text-red-400" />
              )}
            </div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums mt-1.5 ${
                cobranzasSummary.vencidasCount > 0
                  ? 'text-[#DC2626] dark:text-red-400'
                  : 'text-[#16A34A] dark:text-emerald-400'
              }`}
            >
              {cobranzasSummary.vencidasCount}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              {cobranzasSummary.vencidasCount > 0
                ? 'Requieren gestión de cobro'
                : 'Sin vencimientos pendientes'}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 3. MARKETING + PLANIFICACIÓN SEMANAL                              */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Marketing Overview (6 cols) */}
        <section
          aria-label="Resumen de Marketing"
          className="lg:col-span-6 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5 flex flex-col justify-between gap-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#E52421]" />
              <div>
                <h2 className="text-base font-bold text-[#101014] dark:text-[#F3F4F6]">
                  Resumen de Marketing
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {marketingSummary.latest
                    ? `Último reporte Meta: ${marketingSummary.latest.periodo}`
                    : 'Sin reportes Meta cargados todavía'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('marketing')}
              className="text-xs font-semibold text-[#E52421] dark:text-[#FF5A57] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>Ir a Marketing</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg p-3.5">
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Alcance
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1">
                {formatNumber(marketingSummary.latest?.alcance || 0)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg p-3.5">
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Visualizaciones
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1">
                {formatNumber(marketingSummary.latest?.visualizaciones || 0)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg p-3.5">
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Interacciones
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1">
                {formatNumber(marketingSummary.latest?.interacciones || 0)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg p-3.5">
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Clics en enlace
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#E52421] dark:text-[#FF5A57] mt-1">
                {formatNumber(marketingSummary.latest?.clicsEnlace || 0)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg p-3.5">
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Nuevos seguidores
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#16A34A] dark:text-emerald-400 mt-1">
                +{formatNumber(marketingSummary.latest?.nuevosSeguidores || 0)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg p-3.5">
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Especiales / Reels
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#101014] dark:text-[#F3F4F6] mt-1">
                {marketingSummary.especialesTotal} · {marketingSummary.reelsTotal}
              </div>
            </div>
          </div>
        </section>

        {/* Planificación Semanal Overview (6 cols) */}
        <section
          aria-label="Resumen de Planificación semanal"
          className="lg:col-span-6 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-5 flex flex-col justify-between gap-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Kanban className="w-4 h-4 text-[#E52421]" />
              <div>
                <h2 className="text-base font-bold text-[#101014] dark:text-[#F3F4F6]">
                  Planificación semanal
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {planSummary.porHacer} por hacer · {planSummary.enProceso} en proceso ·{' '}
                  {planSummary.hechas} hechas
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('planificacion')}
              className="text-xs font-semibold text-[#E52421] dark:text-[#FF5A57] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>Ver tablero</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {planSummary.pendientesPrioritarias.length === 0 ? (
            <div className="bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg p-6 text-center flex flex-col items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5 text-[#16A34A] dark:text-emerald-400" />
              <p className="text-sm font-semibold text-[#101014] dark:text-[#F3F4F6]">
                Todas las tareas semanales están completas
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Podés cargar nuevas tareas desde Planificación semanal o desde cada área.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EC]/70 dark:divide-[#262A36] bg-white dark:bg-[#1A1D26] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg overflow-hidden">
              {planSummary.pendientesPrioritarias.map((task) => {
                const sectors = getTaskSectors(task);
                const firstSector = sectors[0];
                const vis = firstSector ? SECTOR_VISUALS[firstSector] : null;
                return (
                  <div
                    key={task.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: vis ? vis.hex : '#9CA3AF' }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-[#101014] dark:text-[#F3F4F6] truncate">
                          {task.titulo}
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          {sectors.length > 0 ? sectors.join(' · ') : 'General'} ·{' '}
                          {task.empresaNombre || task.fechaObjetivo}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
                      {task.estado === 'En Proceso' ? (
                        <span className="inline-flex items-center gap-1 text-[#D97706] dark:text-amber-400 font-sans font-semibold">
                          <Clock className="w-3 h-3" />
                          En proceso
                        </span>
                      ) : (
                        <span className="font-sans font-medium">Por hacer</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
