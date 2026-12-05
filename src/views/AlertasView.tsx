import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { TeamMember } from '../types';
import {
  ALERT_AREA_META,
  ALL_TEAM_MEMBERS,
  ANTICIPACION_OPTIONS,
  evaluateAlertForMonth,
  formatMonthYearEs,
  getCurrentArgentinaDateParts,
  type RecurringAlert,
  type RecurringAlertPriority,
} from '../types/alerts';
import { sanitizeFirestoreId } from '../utils/calculations';

interface AlertasViewProps {
  alerts: RecurringAlert[];
  activeMember: TeamMember;
  onSaveAlert: (alert: RecurringAlert) => void;
  onDeleteAlert: (alertId: string) => void;
  onOpenStartupPopup: () => void;
}

type ScopeFilter = 'mi_area' | 'creadas_por_mi' | 'todas';
type StatusFilter = 'todas' | 'pendientes' | 'completadas' | 'pausadas';

interface AlertFormState {
  id: string | null;
  titulo: string;
  descripcion: string;
  diaDelMes: number;
  diasAnticipacion: number;
  prioridad: RecurringAlertPriority;
  areasDestino: TeamMember[];
  activa: boolean;
}

function buildEmptyForm(activeMember: TeamMember): AlertFormState {
  return {
    id: null,
    titulo: '',
    descripcion: '',
    diaDelMes: 5,
    diasAnticipacion: 0,
    prioridad: 'Media',
    areasDestino: [activeMember],
    activa: true,
  };
}

export const AlertasView: React.FC<AlertasViewProps> = ({
  alerts,
  activeMember,
  onSaveAlert,
  onDeleteAlert,
  onOpenStartupPopup,
}) => {
  const today = getCurrentArgentinaDateParts();
  const monthLabel = formatMonthYearEs(today.year, today.month);
  const memberMeta = ALERT_AREA_META[activeMember];

  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('mi_area');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todas');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<AlertFormState>(() => buildEmptyForm(activeMember));
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const evaluatedAlerts = useMemo(() => {
    return alerts.map((alert) => ({
      alert,
      evaluation: evaluateAlertForMonth(alert, today),
    }));
  }, [alerts, today]);

  const myAreaEvaluated = useMemo(
    () => evaluatedAlerts.filter(({ alert }) => alert.areasDestino.includes(activeMember)),
    [evaluatedAlerts, activeMember]
  );

  const kpis = useMemo(() => {
    const pendingMyArea = myAreaEvaluated.filter(
      ({ alert, evaluation }) => alert.activa && !evaluation.isCompletedThisMonth
    ).length;
    const duePopupMyArea = myAreaEvaluated.filter(
      ({ evaluation }) => evaluation.shouldShowInPopup
    ).length;
    const completedThisMonth = myAreaEvaluated.filter(
      ({ evaluation }) => evaluation.isCompletedThisMonth
    ).length;
    const sharedActive = evaluatedAlerts.filter(
      ({ alert }) => alert.activa && alert.areasDestino.length > 1
    ).length;

    return {
      pendingMyArea,
      duePopupMyArea,
      completedThisMonth,
      sharedActive,
    };
  }, [myAreaEvaluated, evaluatedAlerts]);

  const filteredAlerts = useMemo(() => {
    return evaluatedAlerts
      .filter(({ alert }) => {
        if (scopeFilter === 'mi_area') return alert.areasDestino.includes(activeMember);
        if (scopeFilter === 'creadas_por_mi') return alert.creadoPor === activeMember;
        return true;
      })
      .filter(({ alert, evaluation }) => {
        if (statusFilter === 'pendientes') return alert.activa && !evaluation.isCompletedThisMonth;
        if (statusFilter === 'completadas') return evaluation.isCompletedThisMonth;
        if (statusFilter === 'pausadas') return !alert.activa;
        return true;
      })
      .sort((a, b) => {
        if (a.evaluation.urgencyRank !== b.evaluation.urgencyRank) {
          return a.evaluation.urgencyRank - b.evaluation.urgencyRank;
        }
        if (a.alert.diaDelMes !== b.alert.diaDelMes) {
          return a.alert.diaDelMes - b.alert.diaDelMes;
        }
        return a.alert.titulo.localeCompare(b.alert.titulo, 'es');
      });
  }, [evaluatedAlerts, scopeFilter, statusFilter, activeMember]);

  const openCreateModal = () => {
    setForm(buildEmptyForm(activeMember));
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (alert: RecurringAlert) => {
    setForm({
      id: alert.id,
      titulo: alert.titulo,
      descripcion: alert.descripcion,
      diaDelMes: alert.diaDelMes,
      diasAnticipacion: alert.diasAnticipacion,
      prioridad: alert.prioridad,
      areasDestino: [...alert.areasDestino],
      activa: alert.activa,
    });
    setFormError('');
    setModalOpen(true);
  };

  const toggleTargetArea = (member: TeamMember) => {
    setForm((prev) => {
      const exists = prev.areasDestino.includes(member);
      if (exists) {
        if (prev.areasDestino.length <= 1) return prev;
        return {
          ...prev,
          areasDestino: prev.areasDestino.filter((m) => m !== member),
        };
      }
      return {
        ...prev,
        areasDestino: [...prev.areasDestino, member],
      };
    });
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const titulo = form.titulo.trim();
    if (!titulo) {
      setFormError('Ingresá un título para la alerta mensual.');
      return;
    }
    const dia = Math.round(Number(form.diaDelMes));
    if (!Number.isFinite(dia) || dia < 1 || dia > 31) {
      setFormError('El día del mes debe ser un número entre 1 y 31.');
      return;
    }
    if (form.areasDestino.length === 0) {
      setFormError('Seleccioná al menos un área destinataria.');
      return;
    }

    const existing = form.id ? alerts.find((a) => a.id === form.id) : null;
    const saved: RecurringAlert = {
      id: existing ? existing.id : sanitizeFirestoreId('alr'),
      titulo: titulo.slice(0, 160),
      descripcion: form.descripcion.trim().slice(0, 600),
      diaDelMes: dia,
      diasAnticipacion: Math.max(0, Math.min(15, Math.round(Number(form.diasAnticipacion) || 0))),
      prioridad: form.prioridad,
      creadoPor: existing ? existing.creadoPor : activeMember,
      areasDestino: form.areasDestino,
      activa: form.activa,
      lastCompletedPeriod: existing ? existing.lastCompletedPeriod : '',
      lastCompletedBy: existing ? existing.lastCompletedBy : '',
      lastCompletedAt: existing ? existing.lastCompletedAt : '',
    };

    onSaveAlert(saved);
    setModalOpen(false);
  };

  const handleToggleCompletedThisMonth = (alert: RecurringAlert) => {
    const alreadyCompleted = alert.lastCompletedPeriod === today.period;
    if (alreadyCompleted) {
      onSaveAlert({
        ...alert,
        lastCompletedPeriod: '',
        lastCompletedBy: '',
        lastCompletedAt: '',
      });
    } else {
      onSaveAlert({
        ...alert,
        lastCompletedPeriod: today.period,
        lastCompletedBy: activeMember,
        lastCompletedAt: new Date().toISOString(),
      });
    }
  };

  const handleToggleActive = (alert: RecurringAlert) => {
    onSaveAlert({
      ...alert,
      activa: !alert.activa,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
            Ciclo {monthLabel} · Renovación automática mes a mes · {memberMeta.shortLabel}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#101014] dark:text-[#F3F4F6] tracking-tight">
            Alertas Mensuales Recurrentes
          </h1>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Programá tareas que se repiten automáticamente todos los meses en la fecha elegida,
            compartilas con otras áreas y recibí un pop-up al ingresar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenStartupPopup}
            className="px-3.5 py-2.5 bg-[#F8F6F4] dark:bg-[#16161D] border border-[#E6E2DC] dark:border-[#24242E] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-white text-xs font-semibold rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
          >
            <BellRing className="w-4 h-4" />
            <span>Ver pop-up de inicio</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 flex items-center gap-2 cursor-pointer"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <Plus className="w-4 h-4" />
            <span>Nueva alerta mensual</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Pendientes este mes
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-[#101014] dark:text-white mt-1 tabular-nums">
            {kpis.pendingMyArea}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            En {memberMeta.areaName}
          </div>
        </div>

        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Activas en pop-up hoy
          </div>
          <div
            className={`text-2xl sm:text-3xl font-bold mt-1 tabular-nums ${
              kpis.duePopupMyArea > 0
                ? 'text-[#DC2626] dark:text-red-400'
                : 'text-[#101014] dark:text-white'
            }`}
          >
            {kpis.duePopupMyArea}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Vencidas, hoy o en aviso
          </div>
        </div>

        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Completadas en {monthLabel.split(' ')[0]}
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {kpis.completedThisMonth}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Se renuevan el próximo mes
          </div>
        </div>

        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-4 sm:p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Compartidas entre áreas
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-[#101014] dark:text-white mt-1 tabular-nums">
            {kpis.sharedActive}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Alertas colaborativas activas
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['mi_area', `Mi área (${memberMeta.areaName})`],
              ['creadas_por_mi', 'Creadas por mí'],
              ['todas', 'Todas las áreas'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScopeFilter(id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                scopeFilter === id
                  ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                  : 'bg-white dark:bg-[#1B1B23] text-neutral-600 dark:text-neutral-300 border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['todas', 'Todas'],
              ['pendientes', 'Pendientes este mes'],
              ['completadas', 'Completadas'],
              ['pausadas', 'Pausadas'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                statusFilter === id
                  ? 'text-white'
                  : 'bg-white dark:bg-[#1B1B23] text-neutral-600 dark:text-neutral-300 border border-[#E6E2DC] dark:border-[#2A2A35]'
              }`}
              style={statusFilter === id ? { backgroundColor: 'var(--brand-primary)' } : undefined}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Alert List */}
      {filteredAlerts.length === 0 ? (
        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] flex items-center justify-center mx-auto">
            <Bell className="w-6 h-6 text-neutral-400" />
          </div>
          <div className="text-base font-bold text-[#101014] dark:text-white">
            {alerts.length === 0
              ? 'Todavía no hay alertas mensuales configuradas'
              : 'No hay alertas que coincidan con este filtro'}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
            Creá tu primera alerta mensual recurrente (por ejemplo, cierre de facturación, envío de
            liquidaciones o revisión de campañas) y elegí si querés compartirla con otras áreas.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 inline-flex items-center gap-2 cursor-pointer"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Plus className="w-4 h-4" />
              <span>Crear primera alerta mensual</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAlerts.map(({ alert, evaluation }) => {
            const creatorMeta = ALERT_AREA_META[alert.creadoPor];
            const isShared = alert.areasDestino.length > 1;
            const completedByMeta =
              alert.lastCompletedBy &&
              (alert.lastCompletedBy === 'Ramiro' ||
                alert.lastCompletedBy === 'Miguel' ||
                alert.lastCompletedBy === 'Nahuel' ||
                alert.lastCompletedBy === 'Marketing')
                ? ALERT_AREA_META[alert.lastCompletedBy]
                : null;

            const statusConfig = {
              vencida: {
                label: `Vencida hace ${Math.abs(evaluation.daysDiff)} ${
                  Math.abs(evaluation.daysDiff) === 1 ? 'día' : 'días'
                }`,
                borderClass: 'border-l-[#DC2626]',
                textClass: 'text-[#DC2626] dark:text-red-400',
              },
              hoy: {
                label: 'Vence hoy',
                borderClass: 'border-l-amber-500',
                textClass: 'text-amber-700 dark:text-amber-400',
              },
              proxima: {
                label: `En aviso · Vence en ${evaluation.daysDiff} ${
                  evaluation.daysDiff === 1 ? 'día' : 'días'
                }`,
                borderClass: 'border-l-sky-500',
                textClass: 'text-sky-700 dark:text-sky-400',
              },
              programada: {
                label: `Programada · Faltan ${evaluation.daysDiff} días`,
                borderClass: 'border-l-neutral-400 dark:border-l-neutral-600',
                textClass: 'text-neutral-600 dark:text-neutral-300',
              },
              completada: {
                label: `Completada en ${monthLabel.split(' ')[0]}`,
                borderClass: 'border-l-emerald-600',
                textClass: 'text-emerald-700 dark:text-emerald-400',
              },
              pausada: {
                label: 'Pausada',
                borderClass: 'border-l-neutral-300 dark:border-l-neutral-700',
                textClass: 'text-neutral-500 dark:text-neutral-400',
              },
            }[evaluation.status];

            return (
              <div
                key={alert.id}
                className={`bg-white dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] border-l-4 ${statusConfig.borderClass} rounded-2xl p-4 sm:p-5 transition-colors ${
                  !alert.activa ? 'opacity-70' : ''
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left: Day badge + main info */}
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="w-16 shrink-0 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl py-2.5 px-2 text-center">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Día
                      </div>
                      <div className="text-2xl font-bold text-[#101014] dark:text-white leading-none mt-0.5 tabular-nums">
                        {String(alert.diaDelMes).padStart(2, '0')}
                      </div>
                      <div className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-1">
                        c/ mes
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        <span className={`font-bold flex items-center gap-1 ${statusConfig.textClass}`}>
                          {evaluation.status === 'vencida' ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : evaluation.status === 'completada' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : evaluation.status === 'pausada' ? (
                            <BellOff className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{statusConfig.label}</span>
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

                        {alert.diasAnticipacion > 0 && (
                          <>
                            <span className="text-neutral-300 dark:text-neutral-600">•</span>
                            <span className="text-neutral-500 dark:text-neutral-400">
                              Pop-up desde {alert.diasAnticipacion}{' '}
                              {alert.diasAnticipacion === 1 ? 'día antes' : 'días antes'}
                            </span>
                          </>
                        )}

                        {evaluation.effectiveDueDay !== alert.diaDelMes && (
                          <>
                            <span className="text-neutral-300 dark:text-neutral-600">•</span>
                            <span className="text-neutral-500 dark:text-neutral-400">
                              Este mes: día {evaluation.effectiveDueDay}
                            </span>
                          </>
                        )}
                      </div>

                      <h3 className="text-base font-bold text-[#101014] dark:text-white leading-snug">
                        {alert.titulo}
                      </h3>

                      {alert.descripcion && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed whitespace-pre-line">
                          {alert.descripcion}
                        </p>
                      )}

                      <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <span>
                          Creada por{' '}
                          <strong className="text-[#101014] dark:text-neutral-200">
                            {creatorMeta.memberName} ({creatorMeta.areaName})
                          </strong>
                        </span>

                        <span className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                          {isShared ? (
                            <Share2 className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                          ) : (
                            <Users className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                          )}
                          <span>
                            {isShared ? 'Compartida en:' : 'Área:'}{' '}
                            <strong className="text-[#101014] dark:text-white">
                              {alert.areasDestino
                                .map((m) => ALERT_AREA_META[m].areaName)
                                .join(', ')}
                            </strong>
                          </span>
                        </span>

                        {evaluation.isCompletedThisMonth && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Completada este mes
                            {completedByMeta ? ` por ${completedByMeta.memberName}` : ''} · Se
                            reactiva el mes próximo
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 lg:justify-end">
                    {alert.activa && (
                      <button
                        type="button"
                        onClick={() => handleToggleCompletedThisMonth(alert)}
                        className={`px-3 py-2 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
                          evaluation.isCompletedThisMonth
                            ? 'bg-[#F8F6F4] dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] text-neutral-700 dark:text-neutral-200 hover:border-[#101014]'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                      >
                        {evaluation.isCompletedThisMonth ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reabrir mes</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Completada este mes</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleToggleActive(alert)}
                      className="px-3 py-2 bg-[#F8F6F4] dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-neutral-200 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      {alert.activa ? 'Pausar' : 'Activar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(alert)}
                      aria-label="Editar alerta"
                      className="p-2 bg-[#F8F6F4] dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400 text-neutral-600 dark:text-neutral-300 rounded-lg transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === alert.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteAlert(alert.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2.5 py-2 bg-[#DC2626] text-white text-xs font-bold rounded-lg cursor-pointer"
                        >
                          Eliminar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-2 text-xs text-neutral-500 hover:text-[#101014] dark:hover:text-white cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(alert.id)}
                        aria-label="Eliminar alerta"
                        className="p-2 bg-[#F8F6F4] dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-red-400 text-neutral-500 hover:text-[#DC2626] dark:hover:text-red-400 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-[#101014] text-white border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <CalendarDays className="w-5 h-5" style={{ color: 'var(--brand-primary)' }} />
                <div>
                  <h2 className="text-base font-bold">
                    {form.id ? 'Editar alerta mensual' : 'Nueva alerta mensual recurrente'}
                  </h2>
                  <p className="text-[11px] text-neutral-400">
                    Se activará automáticamente todos los meses en la fecha indicada
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 text-neutral-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="flex-1 overflow-y-auto p-6 space-y-5">
              <div>
                <label className="block text-xs font-bold text-[#101014] dark:text-white mb-1.5">
                  Título de la tarea mensual *
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={form.titulo}
                  onChange={(e) => setForm((prev) => ({ ...prev, titulo: e.target.value }))}
                  placeholder="Ej.: Enviar liquidaciones mensuales o cerrar facturación"
                  className="w-full px-3.5 py-2.5 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl text-sm text-[#101014] dark:text-white focus:outline-none focus:border-[#101014] dark:focus:border-white"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#101014] dark:text-white mb-1.5">
                  Detalle o instrucciones (opcional)
                </label>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={form.descripcion}
                  onChange={(e) => setForm((prev) => ({ ...prev, descripcion: e.target.value }))}
                  placeholder="Agregá pasos, links o notas útiles para las áreas que verán esta alerta..."
                  className="w-full px-3.5 py-2.5 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl text-xs text-[#101014] dark:text-white focus:outline-none focus:border-[#101014] dark:focus:border-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#101014] dark:text-white mb-1.5">
                    Día del mes *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={form.diaDelMes}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        diaDelMes: Math.max(1, Math.min(31, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl text-sm font-bold text-[#101014] dark:text-white tabular-nums"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#101014] dark:text-white mb-1.5">
                    Anticipación del pop-up
                  </label>
                  <select
                    value={form.diasAnticipacion}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, diasAnticipacion: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2.5 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl text-xs font-semibold text-[#101014] dark:text-white"
                  >
                    {ANTICIPACION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#101014] dark:text-white mb-1.5">
                    Prioridad
                  </label>
                  <select
                    value={form.prioridad}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        prioridad: e.target.value as RecurringAlertPriority,
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl text-xs font-semibold text-[#101014] dark:text-white"
                  >
                    <option value="Alta">Alta</option>
                    <option value="Media">Media</option>
                    <option value="Baja">Baja</option>
                  </select>
                </div>
              </div>

              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 -mt-2">
                Se repetirá automáticamente todos los meses el día {form.diaDelMes}. Si elegís 29,
                30 o 31, en meses más cortos se dispara el último día del mes.
              </p>

              {/* Collaborative Area Sharing */}
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-bold text-[#101014] dark:text-white">
                      Compartir con áreas (Colaborativo) *
                    </label>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      El pop-up de inicio aparecerá en todas las áreas que marques acá
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, areasDestino: [activeMember] }))}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#F8F6F4] dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] rounded-lg cursor-pointer"
                    >
                      Solo mi área
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, areasDestino: [...ALL_TEAM_MEMBERS] }))
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#101014] dark:bg-white text-white dark:text-[#101014] rounded-lg cursor-pointer"
                    >
                      Todas las áreas
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {ALL_TEAM_MEMBERS.map((member) => {
                    const meta = ALERT_AREA_META[member];
                    const selected = form.areasDestino.includes(member);
                    const isSelf = member === activeMember;
                    return (
                      <button
                        key={member}
                        type="button"
                        onClick={() => toggleTargetArea(member)}
                        className={`text-left p-3 rounded-xl border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                          selected
                            ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014] border-[#101014] dark:border-white'
                            : 'bg-[#F8F6F4] dark:bg-[#1B1B23] text-[#101014] dark:text-neutral-200 border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">
                            {meta.areaName} {isSelf ? '· Tu área' : ''}
                          </div>
                          <div
                            className={`text-[11px] truncate ${
                              selected
                                ? 'text-white/75 dark:text-[#101014]/70'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {meta.memberName}
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                            selected
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-neutral-300 dark:border-neutral-600'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {form.id && (
                <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.activa}
                    onChange={(e) => setForm((prev) => ({ ...prev, activa: e.target.checked }))}
                    className="w-4 h-4 rounded accent-[#101014]"
                  />
                  <span className="text-xs font-semibold text-[#101014] dark:text-white">
                    Alerta activa (mostrar automáticamente todos los meses)
                  </span>
                </label>
              )}

              {formError && (
                <div className="text-xs font-semibold text-[#DC2626] dark:text-red-400 bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/50 rounded-lg px-3.5 py-2.5">
                  {formError}
                </div>
              )}

              <div className="pt-2 border-t border-[#E6E2DC] dark:border-[#24242E] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-[#101014] dark:hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 cursor-pointer"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  {form.id ? 'Guardar cambios' : 'Crear alerta mensual'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
