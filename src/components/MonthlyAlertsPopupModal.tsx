import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Share2,
  X,
} from 'lucide-react';
import type { TeamMember } from '../types';
import {
  ALERT_AREA_META,
  formatMonthYearEs,
  getCurrentArgentinaDateParts,
  type MonthlyAlertEvaluation,
  type RecurringAlert,
} from '../types/alerts';

interface MonthlyAlertsPopupModalProps {
  open: boolean;
  activeMember: TeamMember;
  items: Array<{ alert: RecurringAlert; evaluation: MonthlyAlertEvaluation }>;
  isManualPreview?: boolean;
  onMarkCompleted: (alert: RecurringAlert) => void;
  onGoToAlerts: () => void;
  onClose: () => void;
}

export const MonthlyAlertsPopupModal: React.FC<MonthlyAlertsPopupModalProps> = ({
  open,
  activeMember,
  items,
  isManualPreview = false,
  onMarkCompleted,
  onGoToAlerts,
  onClose,
}) => {
  if (!open) return null;

  const today = getCurrentArgentinaDateParts();
  const monthLabel = formatMonthYearEs(today.year, today.month);
  const memberMeta = ALERT_AREA_META[activeMember];
  const overdueCount = items.filter((i) => i.evaluation.status === 'vencida').length;
  const dueTodayCount = items.filter((i) => i.evaluation.status === 'hoy').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="monthly-alerts-popup-title"
    >
      <div className="bg-white dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 bg-[#101014] text-white border-b border-white/10 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <BellRing className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Recordatorio de inicio · {memberMeta.shortLabel} · {monthLabel}
              </div>
              <h2
                id="monthly-alerts-popup-title"
                className="text-lg sm:text-xl font-bold text-white tracking-tight mt-0.5"
              >
                {items.length > 0
                  ? `${items.length} ${
                      items.length === 1
                        ? 'alerta mensual pendiente'
                        : 'alertas mensuales pendientes'
                    }`
                  : 'Sin alertas pendientes para hoy'}
              </h2>
              {items.length > 0 && (
                <p className="text-xs text-neutral-300 mt-1">
                  {overdueCount > 0
                    ? `${overdueCount} vencida${overdueCount > 1 ? 's' : ''}`
                    : null}
                  {overdueCount > 0 && dueTodayCount > 0 ? ' · ' : null}
                  {dueTodayCount > 0
                    ? `${dueTodayCount} vence${dueTodayCount > 1 ? 'n' : ''} hoy`
                    : null}
                  {overdueCount === 0 && dueTodayCount === 0
                    ? 'Alertas próximas activadas por anticipación mensual'
                    : null}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar recordatorio"
            className="p-1.5 text-neutral-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3 bg-[#F8F6F4] dark:bg-[#0E0E13]">
          {items.length === 0 ? (
            <div className="bg-white dark:bg-[#16161D] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-8 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="text-sm font-bold text-[#101014] dark:text-white">
                Todo al día en {memberMeta.areaName}
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
                {isManualPreview
                  ? 'Actualmente no hay alertas mensuales vencidas ni dentro de su ventana de aviso para esta área. Cuando llegue la fecha programada de cada mes, este pop-up aparecerá automáticamente al ingresar.'
                  : 'Todas las tareas mensuales de esta fecha ya fueron completadas.'}
              </p>
            </div>
          ) : (
            items.map(({ alert, evaluation }) => {
              const isOverdue = evaluation.status === 'vencida';
              const isToday = evaluation.status === 'hoy';
              const isShared = alert.areasDestino.length > 1;
              const creatorMeta = ALERT_AREA_META[alert.creadoPor];
              const sharedOtherAreas = alert.areasDestino
                .filter((a) => a !== activeMember)
                .map((a) => ALERT_AREA_META[a].areaName);

              const statusText = isOverdue
                ? `Vencida hace ${Math.abs(evaluation.daysDiff)} ${
                    Math.abs(evaluation.daysDiff) === 1 ? 'día' : 'días'
                  }`
                : isToday
                ? 'Vence hoy'
                : `Vence en ${evaluation.daysDiff} ${evaluation.daysDiff === 1 ? 'día' : 'días'}`;

              const statusAccentClass = isOverdue
                ? 'border-l-[#DC2626]'
                : isToday
                ? 'border-l-amber-500'
                : 'border-l-sky-500';

              const statusTextClass = isOverdue
                ? 'text-[#DC2626] dark:text-red-400'
                : isToday
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-sky-700 dark:text-sky-400';

              return (
                <div
                  key={alert.id}
                  className={`bg-white dark:bg-[#16161D] border border-[#E6E2DC] dark:border-[#24242E] border-l-4 ${statusAccentClass} rounded-xl p-4 sm:p-5 space-y-3`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className={`font-bold flex items-center gap-1 ${statusTextClass}`}>
                          {isOverdue ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{statusText}</span>
                        </span>
                        <span className="text-neutral-300 dark:text-neutral-600">•</span>
                        <span className="font-semibold text-neutral-600 dark:text-neutral-300">
                          Día {String(evaluation.effectiveDueDay).padStart(2, '0')} de cada mes
                        </span>
                        <span className="text-neutral-300 dark:text-neutral-600">•</span>
                        <span
                          className={`font-semibold ${
                            alert.prioridad === 'Alta'
                              ? 'text-[#DC2626] dark:text-red-400'
                              : alert.prioridad === 'Media'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          Prioridad {alert.prioridad}
                        </span>
                      </div>

                      <h3 className="text-sm sm:text-base font-bold text-[#101014] dark:text-white leading-snug">
                        {alert.titulo}
                      </h3>

                      {alert.descripcion && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed whitespace-pre-line">
                          {alert.descripcion}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onMarkCompleted(alert)}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Completada este mes</span>
                    </button>
                  </div>

                  <div className="pt-2.5 border-t border-[#F0ECE6] dark:border-[#24242E] flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                    <span>
                      Creada por{' '}
                      <strong className="text-[#101014] dark:text-neutral-200">
                        {creatorMeta.memberName} ({creatorMeta.areaName})
                      </strong>
                    </span>
                    {isShared && (
                      <span className="inline-flex items-center gap-1 font-medium text-neutral-600 dark:text-neutral-300">
                        <Share2 className="w-3 h-3 shrink-0" />
                        <span>
                          Compartida también con: {sharedOtherAreas.join(', ')}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white dark:bg-[#14141A] border-t border-[#E6E2DC] dark:border-[#24242E] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onGoToAlerts}
            className="px-4 py-2 bg-[#F8F6F4] dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span>Ir a sección Alertas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-[#101014] dark:bg-white text-white dark:text-[#101014] hover:opacity-90 text-xs font-bold rounded-lg transition-opacity cursor-pointer"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
