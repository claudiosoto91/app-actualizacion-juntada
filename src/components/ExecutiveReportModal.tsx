import React, { useEffect, useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { getTeamMemberLabel, type BonusTicketState } from '../types';
import { calcMonthlyAmount, formatARS, formatNumber } from '../utils/calculations';

interface ExecutiveReportModalProps {
  open: boolean;
  onClose: () => void;
  state: BonusTicketState;
  initialDateFrom?: string;
  initialDateTo?: string;
}

export const ExecutiveReportModal: React.FC<ExecutiveReportModalProps> = ({
  open,
  onClose,
  state,
  initialDateFrom = '2026-11-01',
  initialDateTo = '2026-11-30',
}) => {
  const [dateFrom, setDateFrom] = useState(initialDateFrom);
  const [dateTo, setDateTo] = useState(initialDateTo);

  useEffect(() => {
    if (open) {
      setDateFrom(initialDateFrom);
      setDateTo(initialDateTo);
    }
  }, [open, initialDateFrom, initialDateTo]);

  const brandName = state.config?.brandName || 'Bonus Ticket';

  const summary = useMemo(() => {
    const activeCompanies = state.companies.filter((c) => c.estado === 'Activa');
    const prospects = state.companies.filter((c) => c.estado === 'Prospecto');
    const totalEmployees = activeCompanies.reduce((acc, c) => acc + c.empleados, 0);
    const projectedMonthlyMRR = activeCompanies.reduce(
      (acc, c) => acc + calcMonthlyAmount(c.empleados, c.precioIndividual),
      0
    );

    const periodFrom = dateFrom.slice(0, 7);
    const periodTo = dateTo.slice(0, 7);

    const filteredPayments = state.payments.filter(
      (p) => p.periodo >= periodFrom && p.periodo <= periodTo
    );
    const facturado = filteredPayments.reduce((s, p) => s + p.montoFacturado, 0);
    const cobrado = filteredPayments.reduce((s, p) => s + p.montoCobrado, 0);
    const retenciones = filteredPayments.reduce((s, p) => s + p.retenciones, 0);
    const pendiente = Math.max(0, facturado - cobrado - retenciones);
    const vencidas = filteredPayments.filter((p) => p.estado === 'Vencida');

    const filteredReports = state.metaReports.filter(
      (r) => r.fechaCarga >= dateFrom && r.fechaCarga <= dateTo
    );
    const activeReports =
      filteredReports.length > 0 ? filteredReports : state.metaReports.slice(0, 1);
    const alcance = activeReports.reduce((s, r) => s + r.alcance, 0);
    const visualizaciones = activeReports.reduce((s, r) => s + r.visualizaciones, 0);
    const interacciones = activeReports.reduce((s, r) => s + r.interacciones, 0);
    const clics = activeReports.reduce((s, r) => s + r.clicsEnlace, 0);

    const campaignsInRange = (state.marketingEspeciales || []).filter(
      (c) => c.fechaFin >= dateFrom && c.fechaInicio <= dateTo
    );
    const deliverablesInRange = (state.marketingReelsSorteos || []).filter(
      (d) => d.fecha >= dateFrom && d.fecha <= dateTo
    );

    const filteredTasks = state.tasks.filter((t) => t.fecha >= dateFrom && t.fecha <= dateTo);

    return {
      activeCompanies,
      prospects,
      totalEmployees,
      projectedMonthlyMRR,
      facturado,
      cobrado,
      retenciones,
      pendiente,
      vencidas,
      alcance,
      visualizaciones,
      interacciones,
      clics,
      latestReport: activeReports[0],
      campaignsInRange,
      deliverablesInRange,
      filteredTasks,
    };
  }, [state, dateFrom, dateTo]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Controls Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-white/10 bg-[#101014] text-white no-print">
          <div>
            <h2 className="text-lg font-bold">Reporte Ejecutivo 360°</h2>
            <p className="text-xs text-neutral-400">
              Consolidado imprimible / PDF con Comercial, Cobranzas, Marketing y Acuerdos
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs">
              <label className="text-neutral-300 font-medium">Desde</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="px-2.5 py-1.5 bg-white/10 border border-white/20 rounded-md font-mono text-xs text-white"
              />
              <label className="text-neutral-300 font-medium">Hasta</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="px-2.5 py-1.5 bg-white/10 border border-white/20 rounded-md font-mono text-xs text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 text-white text-xs font-semibold rounded-lg transition-opacity hover:opacity-90 flex items-center gap-2 whitespace-nowrap cursor-pointer"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir / Guardar PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar reporte"
              className="p-2 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="p-8 overflow-y-auto space-y-8 bg-white dark:bg-[#14141A] text-[#101014] dark:text-[#F3F4F6]">
          <div className="flex items-start justify-between border-b border-[#E6E2DC] dark:border-[#24242E] pb-6">
            <div>
              <div className="flex items-center gap-2.5 mb-3">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-sm"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  {brandName.slice(0, 1).toUpperCase()}
                </div>
                <span className="text-base font-bold tracking-tight">{brandName}</span>
              </div>
              <h1 className="text-2xl font-bold text-[#101014] dark:text-white">
                Informe Ejecutivo de Gestión 360°
              </h1>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                Período analizado:{' '}
                <span className="font-mono font-semibold text-[#101014] dark:text-white">
                  {dateFrom}
                </span>{' '}
                al{' '}
                <span className="font-mono font-semibold text-[#101014] dark:text-white">
                  {dateTo}
                </span>
              </p>
            </div>
            <div className="text-right text-xs text-neutral-500 dark:text-neutral-400">
              <div className="font-semibold text-[#101014] dark:text-white">Dirección / Gerencia</div>
              <div className="font-mono mt-0.5">{new Date().toLocaleDateString('es-AR')}</div>
            </div>
          </div>

          {/* 3 Sectors Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="border border-[#E6E2DC] dark:border-[#24242E] bg-[#F8F6F4] dark:bg-[#1B1B23] rounded-xl p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-3">
                01. Comercial y Clientes
              </div>
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Clientes Activos</span>
                  <span className="font-mono font-bold tabular-nums">{summary.activeCompanies.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Prospectos activos</span>
                  <span className="font-mono font-bold tabular-nums">{summary.prospects.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Volumen / Usuarios</span>
                  <span className="font-mono font-bold tabular-nums">{formatNumber(summary.totalEmployees)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E6E2DC] dark:border-[#2A2A35]">
                  <span className="text-neutral-600 dark:text-neutral-300">Abono mensual base</span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatARS(summary.projectedMonthlyMRR)}
                  </span>
                </div>
              </div>
            </div>

            <div className="border border-[#E6E2DC] dark:border-[#24242E] bg-[#F8F6F4] dark:bg-[#1B1B23] rounded-xl p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-3">
                02. Cobranzas y Facturación
              </div>
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Facturado período</span>
                  <span className="font-mono font-bold tabular-nums">{formatARS(summary.facturado)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Cobrado</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {formatARS(summary.cobrado)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Pendiente</span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                    {formatARS(summary.pendiente)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E6E2DC] dark:border-[#2A2A35]">
                  <span className="text-neutral-600 dark:text-neutral-300">Cuentas vencidas</span>
                  <span className="font-mono font-bold text-[#DC2626] dark:text-red-400 tabular-nums">
                    {summary.vencidas.length}
                  </span>
                </div>
              </div>
            </div>

            <div className="border border-[#E6E2DC] dark:border-[#24242E] bg-[#F8F6F4] dark:bg-[#1B1B23] rounded-xl p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-3">
                03. Marketing y Comunicación
              </div>
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Alcance / Visualiz.</span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatNumber(summary.alcance)} / {formatNumber(summary.visualizaciones)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Clics / Conversión</span>
                  <span className="font-mono font-bold tabular-nums">{formatNumber(summary.clics)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-300">Campañas en período</span>
                  <span className="font-mono font-bold tabular-nums">{summary.campaignsInRange.length}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E6E2DC] dark:border-[#2A2A35]">
                  <span className="text-neutral-600 dark:text-neutral-300">Entregables clave</span>
                  <span className="font-mono font-bold tabular-nums">{summary.deliverablesInRange.length}</span>
                </div>
              </div>
            </div>
          </div>

          {summary.latestReport?.analisisEjecutivo && (
            <div className="border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-5 bg-[#F8F6F4] dark:bg-[#1B1B23]">
              <div className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                Síntesis de Marketing ({summary.latestReport.periodo})
              </div>
              <p className="text-sm text-neutral-700 dark:text-neutral-200 leading-relaxed">
                {summary.latestReport.analisisEjecutivo}
              </p>
            </div>
          )}

          {/* Active Clients Summary Table */}
          <div>
            <h3 className="text-sm font-bold text-[#101014] dark:text-white mb-3">
              Cartera de Clientes Activos ({summary.activeCompanies.length})
            </h3>
            <div className="border border-[#E6E2DC] dark:border-[#24242E] rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F6F4] dark:bg-[#1B1B23] text-neutral-600 dark:text-neutral-300 border-b border-[#E6E2DC] dark:border-[#24242E]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Cliente</th>
                    <th className="py-2.5 px-3 font-semibold">Rubro</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Unidades</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Precio Unit.</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Abono Mensual</th>
                    <th className="py-2.5 px-3 font-semibold">Próx. Aumento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0ECE6] dark:divide-[#24242E]">
                  {summary.activeCompanies.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-3 font-semibold">{c.nombre}</td>
                      <td className="py-2.5 px-3 text-neutral-500">{c.rubro || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.empleados}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatARS(c.precioIndividual)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                        {formatARS(calcMonthlyAmount(c.empleados, c.precioIndividual))}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-neutral-500">
                        {c.fechaProximoAumento || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Weekly Tasks in Period */}
          <div>
            <h3 className="text-sm font-bold text-[#101014] dark:text-white mb-3">
              Acuerdos de Reunión Semanal ({summary.filteredTasks.length})
            </h3>
            {summary.filteredTasks.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No se registran tareas con fecha dentro del rango seleccionado.
              </p>
            ) : (
              <div className="divide-y divide-[#F0ECE6] dark:divide-[#24242E] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl">
                {summary.filteredTasks.map((t) => (
                  <div key={t.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <div className="font-semibold">{t.titulo}</div>
                      <div className="text-neutral-500 mt-0.5">
                        {getTeamMemberLabel(t.responsable)}{' '}
                        {t.empresaNombre ? `· ${t.empresaNombre}` : ''} · {t.fecha}
                      </div>
                    </div>
                    <span
                      className={`font-semibold whitespace-nowrap ${
                        t.estado === 'Listo'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : t.estado === 'Vencida'
                          ? 'text-[#DC2626] dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {t.estado}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
