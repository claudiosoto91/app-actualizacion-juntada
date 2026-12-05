import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Download,
  ExternalLink,
  GripVertical,
  History,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  Company,
  PlanColumnStatus,
  PlanPriority,
  PlanSector,
  PlanTask,
  TeamMember,
} from '../types';
import {
  INSTITUTIONAL_CALENDAR_META,
  type CalendarAuthSnapshot,
  type GoogleCalendarConfig,
  type TaskCalendarLink,
} from '../types/calendar';
import {
  connectGoogleCalendar,
  deleteGoogleCalendarEvent,
  getCalendarAuthSnapshot,
  subscribeCalendarAuth,
} from '../lib/googleCalendarAuth';
import { CalendarEventModal } from '../components/CalendarEventModal';
import { CURRENT_PLAN_WEEK, PLAN_WEEKS } from '../data/seedData';
import { sanitizeFirestoreId } from '../utils/calculations';
import {
  ALL_PLAN_SECTORS,
  SECTOR_VISUALS,
  exportPlanificacionExcel,
  getTaskSectors,
} from '../utils/planHelpers';

interface PlanificacionViewProps {
  planTasks: PlanTask[];
  companies: Company[];
  activeMember: TeamMember;
  authToken: string;
  calendarConfig: GoogleCalendarConfig;
  calendarLinks: TaskCalendarLink[];
  onAddPlanTask: (task: PlanTask) => void;
  onUpdatePlanTask: (task: PlanTask) => void;
  onDeletePlanTask: (taskId: string) => void;
  onUpsertCalendarLink: (link: TaskCalendarLink) => void;
  onDeleteCalendarLink: (planTaskId: string) => void;
  onOpenCalendarSettings: () => void;
}

const COLUMNS: Array<{
  id: PlanColumnStatus;
  title: string;
  subtitle: string;
  accentText: string;
}> = [
  {
    id: 'Pendiente',
    title: 'Pendiente',
    subtitle: 'Acuerdos cargados para arrancar',
    accentText: 'text-[#0A2239] dark:text-[#F3F4F6]',
  },
  {
    id: 'En Proceso',
    title: 'En Proceso',
    subtitle: 'En ejecución esta semana',
    accentText: 'text-[#D97706] dark:text-amber-400',
  },
  {
    id: 'Completado',
    title: 'Completado',
    subtitle: 'Entregado y cerrado',
    accentText: 'text-[#16A34A] dark:text-emerald-400',
  },
];

function mapMemberToSector(member: TeamMember): PlanSector {
  switch (member) {
    case 'Marketing':
      return 'Marketing';
    case 'Nahuel':
      return 'Cobranzas';
    case 'Miguel':
      return 'Empresas';
    default:
      return 'General';
  }
}

function getNextStatus(status: PlanColumnStatus): PlanColumnStatus | null {
  if (status === 'Pendiente') return 'En Proceso';
  if (status === 'En Proceso') return 'Completado';
  return null;
}

function getPrevStatus(status: PlanColumnStatus): PlanColumnStatus | null {
  if (status === 'Completado') return 'En Proceso';
  if (status === 'En Proceso') return 'Pendiente';
  return null;
}

const PRIORITY_RANK: Record<PlanPriority, number> = {
  Alta: 0,
  Media: 1,
  Baja: 2,
};

const PRIORITY_TEXT_CLASS: Record<PlanPriority, string> = {
  Alta: 'text-[#008053] dark:text-[#10B981]',
  Media: 'text-[#D97706] dark:text-amber-400',
  Baja: 'text-neutral-400',
};

const HISTORY_PAGE_SIZE = 20;
type HistoryLabelOption = PlanSector | 'Sin etiqueta';

function formatCardCalendarSummary(link: TaskCalendarLink): string {
  const areaLabel =
    INSTITUTIONAL_CALENDAR_META.find((m) => m.key === link.calendarKey)?.areaLabel ||
    link.calendarKey;
  const dateMatch = link.startIso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dateShort = dateMatch ? `${dateMatch[3]}/${dateMatch[2]}` : '';
  const invCount = Array.isArray(link.attendees) ? link.attendees.length : 0;
  const invSuffix = invCount > 0 ? `${invCount} inv.` : '';
  if (link.allDay) {
    return [areaLabel, dateShort, 'Todo el día', invSuffix].filter(Boolean).join(' · ');
  }
  const timeMatch = link.startIso.match(/T(\d{2}:\d{2})/);
  const timeShort = timeMatch ? `${timeMatch[1]} hs` : '';
  return [areaLabel, dateShort, timeShort, invSuffix].filter(Boolean).join(' · ');
}

export const PlanificacionView: React.FC<PlanificacionViewProps> = ({
  planTasks,
  companies,
  activeMember,
  authToken,
  calendarConfig,
  calendarLinks,
  onAddPlanTask,
  onUpdatePlanTask,
  onDeletePlanTask,
  onUpsertCalendarLink,
  onDeleteCalendarLink,
  onOpenCalendarSettings,
}) => {
  const mySector = mapMemberToSector(activeMember);

  // Filters: "Todas" mode groups all tasks, or multi-select individual labels (can uncheck all!)
  const [selectedWeek, setSelectedWeek] = useState<string>(CURRENT_PLAN_WEEK);
  const [showAllMode, setShowAllMode] = useState<boolean>(true);
  const [selectedFilterSectors, setSelectedFilterSectors] = useState<PlanSector[]>([
    ...ALL_PLAN_SECTORS,
  ]);
  const [priorityFilter, setPriorityFilter] = useState<'Todas' | PlanPriority>('Todas');
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  // Trello Drag & Drop state
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<PlanColumnStatus | null>(null);
  const [editingAreasTaskId, setEditingAreasTaskId] = useState<string | null>(null);

  // Quick Monday live-capture form state (multi-area, allows unchecking all)
  const [titulo, setTitulo] = useState('');
  const [formSectors, setFormSectors] = useState<PlanSector[]>([mySector]);
  const [fechaObjetivo, setFechaObjetivo] = useState('2026-11-27');
  const [prioridad, setPrioridad] = useState<PlanPriority>('Media');
  const [empresaId, setEmpresaId] = useState('');

  // Full Card Edit Modal state
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitulo, setEditTitulo] = useState('');
  const [editSectors, setEditSectors] = useState<PlanSector[]>([]);
  const [editFechaObjetivo, setEditFechaObjetivo] = useState('2026-11-27');
  const [editPrioridad, setEditPrioridad] = useState<PlanPriority>('Media');
  const [editEstado, setEditEstado] = useState<PlanColumnStatus>('Pendiente');
  const [editEmpresaId, setEditEmpresaId] = useState('');

  // Finished Tasks History Table state (independent label & date filters + 20/page pagination)
  const [historyShowAllLabels, setHistoryShowAllLabels] = useState<boolean>(true);
  const [historySelectedLabels, setHistorySelectedLabels] = useState<HistoryLabelOption[]>([]);
  const [historyDateFrom, setHistoryDateFrom] = useState<string>('');
  const [historyDateTo, setHistoryDateTo] = useState<string>('');
  const [historyPage, setHistoryPage] = useState<number>(1);

  // Optional per-card Google Calendar scheduling state (Etapas 4, 5 y 6)
  const [calendarModalTaskId, setCalendarModalTaskId] = useState<string | null>(null);
  const [syncingTaskIds, setSyncingTaskIds] = useState<Record<string, boolean>>({});
  const [pendingDeleteScheduled, setPendingDeleteScheduled] = useState<{
    task: PlanTask;
    link: TaskCalendarLink;
  } | null>(null);
  const [deletingScheduledBusy, setDeletingScheduledBusy] = useState(false);
  const [deletingScheduledError, setDeletingScheduledError] = useState<string | null>(null);
  const [calendarAuthSnapshot, setCalendarAuthSnapshot] = useState<CalendarAuthSnapshot>(() =>
    getCalendarAuthSnapshot()
  );

  useEffect(() => {
    return subscribeCalendarAuth(setCalendarAuthSnapshot);
  }, []);

  const calendarLinkByTaskId = useMemo(() => {
    const map = new Map<string, TaskCalendarLink>();
    calendarLinks.forEach((link) => {
      if (link.planTaskId) {
        map.set(link.planTaskId, link);
      }
    });
    return map;
  }, [calendarLinks]);

  const activeCalendarTask = useMemo(() => {
    if (!calendarModalTaskId) return null;
    return planTasks.find((t) => t.id === calendarModalTaskId) ?? null;
  }, [planTasks, calendarModalTaskId]);

  const handleCalendarSyncingChange = (taskId: string, syncing: boolean) => {
    setSyncingTaskIds((prev) => {
      if (syncing) return { ...prev, [taskId]: true };
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
  };

  const handleRequestDeleteTask = (task: PlanTask, link: TaskCalendarLink | null) => {
    if (link && link.syncStatus === 'synced' && link.googleEventId) {
      setDeletingScheduledError(null);
      setPendingDeleteScheduled({ task, link });
      return;
    }
    onDeletePlanTask(task.id);
  };

  const handleConfirmDeleteTaskAndCalendarEvent = async () => {
    if (!pendingDeleteScheduled) return;
    const { task, link } = pendingDeleteScheduled;
    setDeletingScheduledBusy(true);
    setDeletingScheduledError(null);
    handleCalendarSyncingChange(task.id, true);
    try {
      await deleteGoogleCalendarEvent(authToken, {
        eventId: link.googleEventId,
        calendarId: link.calendarId,
        notifyAttendees: (link.attendees || []).length > 0,
      });
      onDeletePlanTask(task.id);
      setPendingDeleteScheduled(null);
    } catch (err: unknown) {
      setDeletingScheduledError(
        err instanceof Error
          ? err.message
          : 'No se pudo eliminar el evento de Google Calendar.'
      );
    } finally {
      setDeletingScheduledBusy(false);
      handleCalendarSyncingChange(task.id, false);
    }
  };

  const handleConfirmDeleteTaskOnly = () => {
    if (!pendingDeleteScheduled) return;
    onDeletePlanTask(pendingDeleteScheduled.task.id);
    setPendingDeleteScheduled(null);
    setDeletingScheduledError(null);
  };

  const weekOptions = useMemo(() => {
    const set = new Set<string>(PLAN_WEEKS);
    planTasks.forEach((t) => {
      if (t.semana) set.add(t.semana);
    });
    return Array.from(set);
  }, [planTasks]);

  const weekScopedTasks = useMemo(() => {
    return planTasks.filter((t) =>
      selectedWeek === 'TODAS' ? true : t.semana === selectedWeek
    );
  }, [planTasks, selectedWeek]);

  const visibleTasks = useMemo(() => {
    return weekScopedTasks
      .filter((t) => {
        if (showAllMode) return true;
        if (selectedFilterSectors.length === 0) return false;
        const taskSectors = getTaskSectors(t);
        return taskSectors.some((s) => selectedFilterSectors.includes(s));
      })
      .filter((t) => (priorityFilter === 'Todas' ? true : t.prioridad === priorityFilter))
      .sort((a, b) => {
        if (a.prioridad !== b.prioridad) {
          return PRIORITY_RANK[a.prioridad] - PRIORITY_RANK[b.prioridad];
        }
        return a.fechaObjetivo.localeCompare(b.fechaObjetivo);
      });
  }, [weekScopedTasks, showAllMode, selectedFilterSectors, priorityFilter]);

  const stats = useMemo(() => {
    const total = visibleTasks.length;
    const completadas = visibleTasks.filter((t) => t.estado === 'Completado').length;
    const enProceso = visibleTasks.filter((t) => t.estado === 'En Proceso').length;
    const pendientes = visibleTasks.filter((t) => t.estado === 'Pendiente').length;
    const pct = total > 0 ? Math.round((completadas / total) * 100) : 0;
    return { total, completadas, enProceso, pendientes, pct };
  }, [visibleTasks]);

  // All finished tasks across all weeks, ordered newest first
  const allCompletedTasks = useMemo(() => {
    return planTasks
      .filter((t) => t.estado === 'Completado')
      .sort((a, b) => {
        const byDate = (b.fechaObjetivo || '').localeCompare(a.fechaObjetivo || '');
        if (byDate !== 0) return byDate;
        return b.id.localeCompare(a.id);
      });
  }, [planTasks]);

  const filteredHistoryTasks = useMemo(() => {
    return allCompletedTasks
      .filter((t) => {
        if (historyShowAllLabels) return true;
        if (historySelectedLabels.length === 0) return false;
        const sectors = getTaskSectors(t);
        if (sectors.length === 0) {
          return historySelectedLabels.includes('Sin etiqueta');
        }
        return sectors.some((s) => historySelectedLabels.includes(s));
      })
      .filter((t) => {
        if (historyDateFrom && (t.fechaObjetivo || '') < historyDateFrom) return false;
        if (historyDateTo && (t.fechaObjetivo || '') > historyDateTo) return false;
        return true;
      });
  }, [
    allCompletedTasks,
    historyShowAllLabels,
    historySelectedLabels,
    historyDateFrom,
    historyDateTo,
  ]);

  const historyTotalPages = Math.max(1, Math.ceil(filteredHistoryTasks.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, historyTotalPages);
  const historyStartIdx = (safeHistoryPage - 1) * HISTORY_PAGE_SIZE;
  const paginatedHistoryTasks = useMemo(() => {
    return filteredHistoryTasks.slice(historyStartIdx, historyStartIdx + HISTORY_PAGE_SIZE);
  }, [filteredHistoryTasks, historyStartIdx]);

  const handleToggleHistoryLabel = (label: HistoryLabelOption) => {
    setHistoryPage(1);
    if (historyShowAllLabels) {
      setHistoryShowAllLabels(false);
      setHistorySelectedLabels([label]);
      return;
    }
    setHistorySelectedLabels((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const handleResetHistoryLabels = () => {
    setHistoryShowAllLabels(true);
    setHistorySelectedLabels([]);
    setHistoryPage(1);
  };

  const handleClearHistoryDates = () => {
    setHistoryDateFrom('');
    setHistoryDateTo('');
    setHistoryPage(1);
  };

  // Filter toggle handlers
  const handleSelectAllFilter = () => {
    setShowAllMode(true);
    setSelectedFilterSectors([...ALL_PLAN_SECTORS]);
  };

  const handleUncheckAllFilters = () => {
    setShowAllMode(false);
    setSelectedFilterSectors([]);
  };

  const handleSelectOnlyMyArea = () => {
    setShowAllMode(false);
    setSelectedFilterSectors([mySector]);
  };

  const handleToggleFilterSector = (sec: PlanSector) => {
    if (showAllMode) {
      // Leaving "Todas" mode: uncheck the clicked label from the full set
      setShowAllMode(false);
      setSelectedFilterSectors(ALL_PLAN_SECTORS.filter((s) => s !== sec));
      return;
    }
    setSelectedFilterSectors((prev) =>
      prev.includes(sec) ? prev.filter((s) => s !== sec) : [...prev, sec]
    );
  };

  // Form multi-label toggle (allows unchecking ALL labels)
  const toggleFormSector = (sec: PlanSector) => {
    setFormSectors((prev) =>
      prev.includes(sec) ? prev.filter((s) => s !== sec) : [...prev, sec]
    );
  };

  // Card inline multi-label toggle (allows unchecking ALL labels)
  const toggleCardSector = (task: PlanTask, sec: PlanSector) => {
    const current = getTaskSectors(task);
    const next: PlanSector[] = current.includes(sec)
      ? current.filter((s) => s !== sec)
      : [...current, sec];
    onUpdatePlanTask({
      ...task,
      sector: next[0] ?? '',
      sectores: next,
    });
  };

  const setCardSectors = (task: PlanTask, next: PlanSector[]) => {
    onUpdatePlanTask({
      ...task,
      sector: next[0] ?? '',
      sectores: next,
    });
  };

  const openEditModal = (task: PlanTask) => {
    setEditingTaskId(task.id);
    setEditTitulo(task.titulo);
    setEditSectors(getTaskSectors(task));
    setEditFechaObjetivo(task.fechaObjetivo);
    setEditPrioridad(task.prioridad);
    setEditEstado(task.estado);
    setEditEmpresaId(task.empresaId || '');
  };

  const closeEditModal = () => {
    setEditingTaskId(null);
  };

  const toggleEditSector = (sec: PlanSector) => {
    setEditSectors((prev) =>
      prev.includes(sec) ? prev.filter((s) => s !== sec) : [...prev, sec]
    );
  };

  const handleSaveEditedTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTaskId || !editTitulo.trim()) return;
    const original = planTasks.find((t) => t.id === editingTaskId);
    if (!original) return;

    const linkedCompany = companies.find((c) => c.id === editEmpresaId);

    onUpdatePlanTask({
      ...original,
      titulo: editTitulo.trim(),
      sector: editSectors[0] ?? '',
      sectores: editSectors,
      fechaObjetivo: editFechaObjetivo,
      prioridad: editPrioridad,
      estado: editEstado,
      empresaId: linkedCompany?.id || '',
      empresaNombre: linkedCompany?.nombre || '',
    });

    closeEditModal();
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim()) return;
    const linkedCompany = companies.find((c) => c.id === empresaId);
    const chosenWeek = selectedWeek !== 'TODAS' ? selectedWeek : CURRENT_PLAN_WEEK;

    onAddPlanTask({
      id: sanitizeFirestoreId('plan'),
      titulo: titulo.trim(),
      sector: formSectors[0] ?? '',
      sectores: formSectors,
      fechaObjetivo,
      semana: chosenWeek,
      prioridad,
      estado: 'Pendiente',
      empresaId: linkedCompany?.id || '',
      empresaNombre: linkedCompany?.nombre || '',
      linkDrive: '',
    });

    setTitulo('');
    setEmpresaId('');
    setPrioridad('Media');
  };

  // Drag & Drop Handlers (Trello movement)
  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    setDraggingTaskId(taskId);
    e.dataTransfer.setData('text/plain', taskId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOverColumn = (e: React.DragEvent, colId: PlanColumnStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCol !== colId) {
      setDragOverCol(colId);
    }
  };

  const handleDropOnColumn = (e: React.DragEvent, colId: PlanColumnStatus) => {
    e.preventDefault();
    const droppedId = e.dataTransfer.getData('text/plain') || draggingTaskId;
    setDraggingTaskId(null);
    setDragOverCol(null);
    if (!droppedId) return;
    const target = planTasks.find((t) => t.id === droppedId);
    if (target && target.estado !== colId) {
      onUpdatePlanTask({ ...target, estado: colId });
    }
  };

  const handleCopyWhatsAppSummary = async () => {
    const headerWeek = selectedWeek === 'TODAS' ? 'Todas las semanas' : selectedWeek;
    const scopeTitle = showAllMode
      ? 'Todas las tareas'
      : selectedFilterSectors.length > 0
      ? `Etiquetas: ${selectedFilterSectors.join(', ')}`
      : 'Sin etiquetas seleccionadas';

    const lines: string[] = [
      `*NEXUS · PLANIFICACIÓN SEMANAL*`,
      `${headerWeek} (${scopeTitle})`,
      `Cumplimiento: ${stats.completadas}/${stats.total} (${stats.pct}%)`,
      '',
    ];

    const sectorsToPrint: PlanSector[] = showAllMode
      ? ALL_PLAN_SECTORS
      : selectedFilterSectors;

    for (const sec of sectorsToPrint) {
      const secTasks = visibleTasks.filter((t) => getTaskSectors(t).includes(sec));
      if (secTasks.length === 0) continue;

      const vis = SECTOR_VISUALS[sec];
      lines.push(`*${vis.label.toUpperCase()} (${vis.owner})*`);

      secTasks.forEach((t) => {
        const sectors = getTaskSectors(t);
        const multiLabel = sectors.length > 1 ? ` [${sectors.join(' + ')}]` : '';
        const prio = t.prioridad === 'Alta' ? ' [ALTA]' : t.prioridad === 'Media' ? ' [MEDIA]' : ' [BAJA]';
        const emp = t.empresaNombre ? ` · ${t.empresaNombre}` : '';
        if (t.estado === 'Completado') {
          lines.push(`- [x] ${t.titulo}${emp}${multiLabel} (Completado)`);
        } else {
          const st = t.estado === 'En Proceso' ? ' (En Proceso)' : ' (Pendiente)';
          lines.push(`- [ ] ${t.titulo}${emp}${multiLabel}${prio}${st} · Obj: ${t.fechaObjetivo}`);
        }
      });

      lines.push('');
    }

    const unlabeled = visibleTasks.filter((t) => getTaskSectors(t).length === 0);
    if (unlabeled.length > 0) {
      lines.push('*SIN ETIQUETA*');
      unlabeled.forEach((t) => {
        const emp = t.empresaNombre ? ` · ${t.empresaNombre}` : '';
        if (t.estado === 'Completado') {
          lines.push(`- [x] ${t.titulo}${emp} (Completado)`);
        } else {
          lines.push(`- [ ] ${t.titulo}${emp} (${t.estado}) · Obj: ${t.fechaObjetivo}`);
        }
      });
      lines.push('');
    }

    if (visibleTasks.length === 0) {
      lines.push('Sin tareas registradas para el filtro seleccionado.');
    }

    const text = lines.join('\n').trim();

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }

    setCopiedFeedback(true);
    window.setTimeout(() => setCopiedFeedback(false), 2600);
  };

  const isOnlyMyAreaActive =
    !showAllMode &&
    selectedFilterSectors.length === 1 &&
    selectedFilterSectors[0] === mySector;

  const isNoneSelected = !showAllMode && selectedFilterSectors.length === 0;

  return (
    <div className="space-y-6">
      {/* HEADER + EXCEL + WHATSAPP SUMMARY */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
            Tablero estilo Trello · Arrastrá tarjetas entre columnas y etiquetá una o varias áreas
          </p>
          <h1 className="text-2xl font-bold text-[#0A2239] dark:text-[#F3F4F6] tracking-tight">
            Planificación Semanal
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)] rounded-lg px-3 py-2">
            <Calendar className="w-4 h-4 text-neutral-500 dark:text-neutral-400 shrink-0" />
            <select
              aria-label="Seleccionar semana"
              value={selectedWeek}
              onChange={(e) => setSelectedWeek(e.target.value)}
              className="text-xs font-semibold text-[#0A2239] dark:text-[#F3F4F6] bg-transparent focus:outline-none"
            >
              {weekOptions.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
              <option value="TODAS">Todas las semanas</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() =>
              exportPlanificacionExcel(
                visibleTasks,
                selectedWeek === 'TODAS' ? 'Todas' : selectedWeek
              )
            }
            className="px-3.5 py-2 bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)] hover:border-[#0A2239] dark:hover:border-neutral-400 text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Reporte Excel</span>
          </button>

          <a
            href="https://calendar.google.com"
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir Google Calendar en una nueva pestaña"
            className="px-3.5 py-2 bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)] hover:border-[#0A2239] dark:hover:border-neutral-400 text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Calendar className="w-3.5 h-3.5 text-[#008053] dark:text-[#10B981]" />
            <span>Google Calendar</span>
            <ExternalLink className="w-3 h-3 text-neutral-400" />
          </a>

          <button
            type="button"
            onClick={() => void handleCopyWhatsAppSummary()}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 ${
              copiedFeedback
                ? 'bg-[#16A34A] text-white'
                : 'bg-[#0A2239] dark:bg-[#19304A] hover:bg-neutral-800 dark:hover:bg-[#234061] text-white'
            }`}
          >
            {copiedFeedback ? (
              <>
                <Check className="w-4 h-4" />
                <span>Resumen copiado para WhatsApp</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="w-4 h-4" />
                <span>Copiar Resumen para WhatsApp</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* PROGRESS BAR + COLOR LEGEND BY LABEL */}
      <section className="bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Cumplimiento semanal ·{' '}
              <span className="text-[#0A2239] dark:text-[#F3F4F6] font-semibold">
                {selectedWeek === 'TODAS' ? 'Todas las semanas' : selectedWeek}
              </span>
            </div>
            <div className="flex items-baseline gap-3 mt-1">
              <span className="text-3xl font-bold font-mono tabular-nums text-[#0A2239] dark:text-[#F3F4F6]">
                {stats.pct}%
              </span>
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                <strong className="font-mono text-[#16A34A] dark:text-emerald-400 tabular-nums">
                  {stats.completadas}
                </strong>{' '}
                completadas ·{' '}
                <strong className="font-mono text-[#D97706] dark:text-amber-400 tabular-nums">
                  {stats.enProceso}
                </strong>{' '}
                en proceso ·{' '}
                <strong className="font-mono text-[#0A2239] dark:text-[#F3F4F6] tabular-nums">
                  {stats.pendientes}
                </strong>{' '}
                pendientes
              </span>
            </div>
          </div>

          {/* Label Color Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            {ALL_PLAN_SECTORS.map((sec) => {
              const vis = SECTOR_VISUALS[sec];
              const count = weekScopedTasks.filter((t) =>
                getTaskSectors(t).includes(sec)
              ).length;
              return (
                <div key={sec} className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                  <span
                    className="w-3 h-3 rounded-[3px] shrink-0"
                    style={{ backgroundColor: vis.hex }}
                  />
                  <span className="font-semibold text-[#0A2239] dark:text-[#F3F4F6]">{vis.label}</span>
                  <span className="font-mono text-neutral-400 tabular-nums">({count})</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="w-full h-2.5 bg-[#E5E8EE] dark:bg-[#19304A] border border-[#DDE4EC] dark:border-[#1F344D] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#008053] transition-all duration-300"
            style={{ width: `${stats.pct}%` }}
          />
        </div>
      </section>

      {/* QUICK LIVE MONDAY MEETING CAPTURE FORM (MULTI-LABEL + UNCHECK ALL) */}
      <section className="bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-bold text-[#0A2239] dark:text-[#F3F4F6]">
              Nueva Tarea · Carga rápida para Reunión de Lunes
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Tildá una o varias etiquetas (o destildá todas si es general sin etiqueta); también
              aparecen acá las tareas creadas desde Empresas, Cobranzas y Marketing
            </p>
          </div>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            Ingresan en <strong className="text-[#0A2239] dark:text-[#F3F4F6]">Pendiente</strong>
          </span>
        </div>

        <form onSubmit={handleQuickAdd} className="space-y-3.5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-6">
              <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                Título de la tarea / acuerdo *
              </label>
              <input
                required
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ej. Lanzar campaña conjunta con Sanatorio Modelo y enviar factura"
                className="w-full px-3 py-2 bg-white dark:bg-[#132336] border border-neutral-300 dark:border-[#29415F] rounded-lg text-sm text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                Fecha objetivo
              </label>
              <input
                type="date"
                required
                value={fechaObjetivo}
                onChange={(e) => setFechaObjetivo(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-[#132336] border border-neutral-300 dark:border-[#29415F] rounded-lg text-sm font-mono text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                Prioridad
              </label>
              <select
                value={prioridad}
                onChange={(e) => setPrioridad(e.target.value as PlanPriority)}
                className="w-full px-2.5 py-2 border border-neutral-300 dark:border-[#29415F] rounded-lg text-sm bg-white dark:bg-[#132336] text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
              >
                <option value="Baja">Baja</option>
                <option value="Media">Media</option>
                <option value="Alta">Alta</option>
              </select>
            </div>

            <div className="lg:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full py-2 px-4 bg-[#008053] hover:bg-[#006843] text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 h-[38px]"
              >
                <Plus className="w-4 h-4" />
                <span>Nueva Tarea</span>
              </button>
            </div>
          </div>

          {/* Multi-label selector with Todas & Destildar todas */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mr-1">
              Etiquetas:
            </span>
            {ALL_PLAN_SECTORS.map((sec) => {
              const vis = SECTOR_VISUALS[sec];
              const isSelected = formSectors.includes(sec);
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => toggleFormSector(sec)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                    isSelected
                      ? vis.activeButtonClass
                      : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-neutral-700 dark:text-neutral-200 hover:border-neutral-400 dark:hover:border-[#3B597D]'
                  }`}
                >
                  {isSelected ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <span
                      className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                      style={{ backgroundColor: vis.hex }}
                    />
                  )}
                  <span>{vis.label}</span>
                </button>
              );
            })}

            <span className="text-neutral-300 px-0.5" aria-hidden="true">
              |
            </span>

            <button
              type="button"
              onClick={() => setFormSectors([...ALL_PLAN_SECTORS])}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#0A2239] dark:text-[#F3F4F6] hover:bg-neutral-100 dark:hover:bg-[#19304A] transition-colors"
            >
              Todas
            </button>

            <button
              type="button"
              onClick={() => setFormSectors([])}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-neutral-500 dark:text-neutral-400 hover:text-[#DC2626] hover:bg-red-50/50 dark:hover:bg-red-950/30 transition-colors"
            >
              Destildar todas
            </button>
          </div>

          <div className="pt-1">
            <div className="max-w-md">
              <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Empresa / Comunidad vinculada (opcional)
              </label>
              <select
                value={empresaId}
                onChange={(e) => setEmpresaId(e.target.value)}
                className="w-full px-3 py-1.5 bg-white dark:bg-[#132336] border border-neutral-300 dark:border-[#29415F] rounded-lg text-xs text-[#0A2239] dark:text-[#F3F4F6]"
              >
                <option value="">Sin empresa específica / Comunidad Bonus</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.estado})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </form>
      </section>

      {/* FILTER BAR: "Todas" + "Solo mi área" + MULTI-CHECK LABELS + "Destildar todas" */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#EBF0F5] dark:bg-[#172A40] border border-[#DDE4EC] dark:border-[#1F344D] rounded-xl">
          <button
            type="button"
            onClick={handleSelectAllFilter}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              showAllMode
                ? 'bg-[#0A2239] dark:bg-[#19304A] text-white'
                : 'text-neutral-700 dark:text-neutral-200 hover:bg-white/70 dark:hover:bg-[#192E45] hover:text-[#0A2239] dark:hover:text-white'
            }`}
          >
            Todas ({weekScopedTasks.length})
          </button>

          <button
            type="button"
            onClick={handleSelectOnlyMyArea}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              isOnlyMyAreaActive
                ? 'bg-[#008053] text-white'
                : 'text-neutral-700 dark:text-neutral-200 hover:bg-white/70 dark:hover:bg-[#192E45] hover:text-[#0A2239] dark:hover:text-white'
            }`}
          >
            Solo mi área ({mySector})
          </button>

          <span className="text-neutral-300 px-0.5 hidden sm:inline" aria-hidden="true">
            |
          </span>

          {ALL_PLAN_SECTORS.map((sec) => {
            const vis = SECTOR_VISUALS[sec];
            const isChecked = showAllMode || selectedFilterSectors.includes(sec);
            return (
              <button
                key={sec}
                type="button"
                onClick={() => handleToggleFilterSector(sec)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  isChecked
                    ? vis.activeButtonClass
                    : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-neutral-500 dark:text-neutral-400 hover:text-[#0A2239] dark:hover:text-white'
                }`}
              >
                {isChecked ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0 opacity-60"
                    style={{ backgroundColor: vis.hex }}
                  />
                )}
                <span>{vis.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleUncheckAllFilters}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              isNoneSelected
                ? 'bg-white dark:bg-[#132336] text-[#DC2626] dark:text-red-400 font-semibold'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-[#DC2626] hover:bg-white/70 dark:hover:bg-[#192E45]'
            }`}
          >
            Destildar todas
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-neutral-500 dark:text-neutral-400">Prioridad:</span>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'Todas' | PlanPriority)}
            className="px-3 py-1.5 bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] rounded-lg text-xs font-medium text-[#0A2239] dark:text-[#F3F4F6]"
          >
            <option value="Todas">Todas</option>
            <option value="Alta">Solo Alta</option>
            <option value="Media">Solo Media</option>
            <option value="Baja">Solo Baja</option>
          </select>
        </div>
      </div>

      {/* EMPTY STATE WHEN ALL LABELS ARE UNCHECKED */}
      {isNoneSelected && (
        <div className="bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-bold text-[#0A2239] dark:text-[#F3F4F6]">
              Todas las etiquetas están destildadas
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Tildá una o más etiquetas arriba para filtrar por área, o presioná{' '}
              <strong className="text-[#0A2239] dark:text-[#F3F4F6]">Todas</strong> para agrupar todas las tareas.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSelectAllFilter}
            className="px-4 py-2 bg-[#0A2239] dark:bg-[#19304A] hover:bg-neutral-800 dark:hover:bg-[#234061] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            Ver Todas las tareas
          </button>
        </div>
      )}

      {/* TRELLO-STYLE 3-COLUMN DRAG-AND-DROP BOARD */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {COLUMNS.map((col) => {
          const colTasks = visibleTasks.filter((t) => t.estado === col.id);
          const isDropTarget = dragOverCol === col.id;

          return (
            <section
              key={col.id}
              onDragOver={(e) => handleDragOverColumn(e, col.id)}
              onDragLeave={() => {
                if (dragOverCol === col.id) setDragOverCol(null);
              }}
              onDrop={(e) => handleDropOnColumn(e, col.id)}
              className={`rounded-xl border p-4 space-y-3 min-h-[420px] transition-colors ${
                isDropTarget
                  ? 'bg-red-50/40 dark:bg-red-950/25 border-[#008053] ring-2 ring-[#008053]/20'
                  : 'bg-[#F3F6F9] dark:bg-[#0E1B2B] border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)]'
              }`}
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#DDE4EC] dark:border-[#1F344D]">
                <div>
                  <h3 className={`text-sm font-bold ${col.accentText}`}>{col.title}</h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{col.subtitle}</p>
                </div>
                <span className="font-mono text-sm font-bold text-[#0A2239] dark:text-[#F3F4F6] tabular-nums">
                  {colTasks.length}
                </span>
              </div>

              {colTasks.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-neutral-400 border border-dashed border-neutral-300 dark:border-[#29415F] rounded-lg">
                  {isDropTarget
                    ? `Soltá la tarjeta acá para pasarla a ${col.title}`
                    : `Sin tareas en ${col.title.toLowerCase()} · Arrastrá una tarjeta acá`}
                </div>
              ) : (
                <div className="space-y-3">
                  {colTasks.map((task) => {
                    const prevStatus = getPrevStatus(task.estado);
                    const nextStatus = getNextStatus(task.estado);
                    const isDone = task.estado === 'Completado';
                    const taskSectors = getTaskSectors(task);
                    const primaryVisual =
                      taskSectors.length > 0 ? SECTOR_VISUALS[taskSectors[0]] : null;
                    const isDragging = draggingTaskId === task.id;
                    const isEditingAreas = editingAreasTaskId === task.id;
                    const calendarLink = calendarLinkByTaskId.get(task.id) ?? null;
                    const isCalendarSyncing = Boolean(syncingTaskIds[task.id]);
                    const isCalendarSynced =
                      calendarLink?.syncStatus === 'synced' && Boolean(calendarLink.googleEventId);
                    const isCalendarError = calendarLink?.syncStatus === 'error';

                    return (
                      <article
                        key={task.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, task.id)}
                        onDragEnd={() => {
                          setDraggingTaskId(null);
                          setDragOverCol(null);
                        }}
                        className={`rounded-xl border overflow-hidden cursor-grab active:cursor-grabbing transition-all ${
                          isDragging
                            ? 'opacity-50 scale-[0.98]'
                            : isDone || !primaryVisual
                            ? 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D]'
                            : `${primaryVisual.surfaceClass} bg-white dark:bg-[#132336] ${primaryVisual.borderClass} hover:shadow-xs`
                        }`}
                      >
                        {/* Trello-style Multi-Label Top Color Bar */}
                        <div className="w-full h-2 flex" aria-hidden="true">
                          {taskSectors.length > 0 ? (
                            taskSectors.map((sec) => (
                              <div
                                key={sec}
                                className="flex-1 h-full"
                                style={{ backgroundColor: SECTOR_VISUALS[sec].hex }}
                              />
                            ))
                          ) : (
                            <div className="flex-1 h-full bg-neutral-300 dark:bg-[#264263]" />
                          )}
                        </div>

                        <div className="p-4">
                          {/* Clean unboxed multi-label header + drag grip */}
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                              <GripVertical className="w-3.5 h-3.5 text-neutral-400 shrink-0 -ml-1" />
                              {taskSectors.length > 0 ? (
                                taskSectors.map((sec, idx) => {
                                  const vis = SECTOR_VISUALS[sec];
                                  return (
                                    <React.Fragment key={sec}>
                                      {idx > 0 && (
                                        <span aria-hidden="true" className="text-neutral-300">
                                          +
                                        </span>
                                      )}
                                      <span className={`font-bold ${vis.textClass}`}>
                                        {vis.label}
                                      </span>
                                    </React.Fragment>
                                  );
                                })
                              ) : (
                                <span className="font-medium text-neutral-400">Sin etiqueta</span>
                              )}
                              <span aria-hidden="true" className="text-neutral-300">
                                ·
                              </span>
                              <span className="font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                                {task.fechaObjetivo}
                              </span>
                            </div>

                            <span
                              className={`text-[11px] font-bold whitespace-nowrap shrink-0 ${PRIORITY_TEXT_CLASS[task.prioridad]}`}
                            >
                              {task.prioridad}
                            </span>
                          </div>

                          <h4
                            className={`text-sm font-semibold leading-snug mb-2 ${
                              isDone ? 'line-through text-neutral-500 dark:text-neutral-400' : 'text-[#0A2239] dark:text-[#F3F4F6]'
                            }`}
                          >
                            {task.titulo}
                          </h4>

                          {(task.empresaNombre || task.linkDrive) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-300 mb-3">
                              {task.empresaNombre && (
                                <span className="truncate max-w-full font-medium">
                                  {task.empresaNombre}
                                </span>
                              )}
                              {task.linkDrive && (
                                <a
                                  href={task.linkDrive}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#008053] dark:text-[#10B981] hover:underline font-medium inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>Drive</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          )}

                          {/* Inline Multi-Label Editor (allows unchecking all) */}
                          {isEditingAreas && (
                            <div className="mb-3 p-2.5 bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] rounded-lg space-y-2">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold text-neutral-600 dark:text-neutral-300">
                                  Etiquetas de esta tarjeta:
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setCardSectors(task, [...ALL_PLAN_SECTORS])}
                                    className="text-[#0A2239] dark:text-[#F3F4F6] hover:underline font-medium"
                                  >
                                    Todas
                                  </button>
                                  <span className="text-neutral-300">·</span>
                                  <button
                                    type="button"
                                    onClick={() => setCardSectors(task, [])}
                                    className="text-neutral-500 dark:text-neutral-400 hover:text-[#DC2626] font-medium"
                                  >
                                    Destildar
                                  </button>
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {ALL_PLAN_SECTORS.map((sec) => {
                                  const vis = SECTOR_VISUALS[sec];
                                  const active = taskSectors.includes(sec);
                                  return (
                                    <button
                                      key={sec}
                                      type="button"
                                      onClick={() => toggleCardSector(task, sec)}
                                      className={`px-2 py-1 rounded border text-[11px] font-semibold transition-colors flex items-center gap-1 ${
                                        active
                                          ? vis.activeButtonClass
                                          : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-neutral-600 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-[#3B597D]'
                                      }`}
                                    >
                                      {active && <Check className="w-3 h-3" />}
                                      <span>{vis.label}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Optional Calendar Sync Status Indicator (only shown when syncing, synced, or error) */}
                          {(isCalendarSyncing || isCalendarSynced || isCalendarError) && (
                            <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px]">
                              {isCalendarSyncing ? (
                                <span className="inline-flex items-center gap-1.5 text-[#008053] dark:text-[#10B981] font-medium">
                                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                  <span>Sincronizando con Google Calendar...</span>
                                </span>
                              ) : isCalendarSynced && calendarLink ? (
                                <button
                                  type="button"
                                  onClick={() => setCalendarModalTaskId(task.id)}
                                  title="Ver detalle del evento en Google Calendar"
                                  className="inline-flex items-center gap-1.5 text-[#16A34A] dark:text-emerald-400 hover:underline font-medium truncate max-w-full"
                                >
                                  <Calendar className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    {formatCardCalendarSummary(calendarLink)}
                                  </span>
                                </button>
                              ) : isCalendarError ? (
                                <button
                                  type="button"
                                  onClick={() => setCalendarModalTaskId(task.id)}
                                  title={
                                    calendarLink?.lastError ||
                                    'Error al sincronizar con Google Calendar · Reintentar'
                                  }
                                  className="inline-flex items-center gap-1.5 text-[#DC2626] dark:text-red-400 hover:underline font-medium truncate max-w-full"
                                >
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    Error al sincronizar · Reintentar
                                  </span>
                                </button>
                              ) : null}
                            </div>
                          )}

                          {/* 1-Click Move + Edit Labels + Calendar + Delete */}
                          <div className="pt-3 border-t border-neutral-200/60 dark:border-[#1F344D]/60 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {prevStatus && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdatePlanTask({ ...task, estado: prevStatus })
                                  }
                                  title={`Retroceder a ${prevStatus}`}
                                  className="px-2 py-1 bg-white dark:bg-[#132336] hover:bg-neutral-100 dark:hover:bg-[#19304A] border border-neutral-200 dark:border-[#1F344D] rounded-md text-[11px] font-medium text-[#0A2239] dark:text-[#F3F4F6] transition-colors inline-flex items-center gap-1"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                  <span>{prevStatus}</span>
                                </button>
                              )}

                              {nextStatus && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdatePlanTask({ ...task, estado: nextStatus })
                                  }
                                  title={`Avanzar a ${nextStatus}`}
                                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors inline-flex items-center gap-1 ${
                                    nextStatus === 'Completado'
                                      ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                                      : 'bg-[#0A2239] dark:bg-[#19304A] hover:bg-neutral-800 dark:hover:bg-[#234061] text-white'
                                  }`}
                                >
                                  <span>{nextStatus}</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}

                              {task.estado === 'Pendiente' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdatePlanTask({ ...task, estado: 'Completado' })
                                  }
                                  title="Marcar directo como Completado"
                                  className="p-1 text-neutral-400 hover:text-[#16A34A] rounded-md transition-colors"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setCalendarModalTaskId(task.id)}
                                title={
                                  isCalendarSyncing
                                    ? 'Sincronizando con Google Calendar...'
                                    : isCalendarSynced
                                    ? 'Calendarizada en Google Calendar · Ver detalle'
                                    : isCalendarError
                                    ? 'Error al sincronizar con Google Calendar · Reintentar'
                                    : 'Agregar a Google Calendar'
                                }
                                aria-label={
                                  isCalendarSynced
                                    ? 'Ver evento en Google Calendar'
                                    : 'Agregar a Google Calendar'
                                }
                                className={`p-1.5 rounded-md transition-colors ${
                                  isCalendarSyncing
                                    ? 'text-[#008053] dark:text-[#10B981]'
                                    : isCalendarSynced
                                    ? 'text-[#16A34A] dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                    : isCalendarError
                                    ? 'text-[#DC2626] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                                    : 'text-neutral-400 hover:text-[#0A2239] dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#19304A]'
                                }`}
                              >
                                {isCalendarSyncing ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Calendar className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(task)}
                                title="Editar tarjeta"
                                className="p-1.5 rounded-md text-neutral-400 hover:text-[#0A2239] dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#19304A] transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingAreasTaskId(isEditingAreas ? null : task.id)
                                }
                                title="Editar etiquetas de esta tarjeta"
                                className={`p-1.5 rounded-md transition-colors ${
                                  isEditingAreas
                                    ? 'bg-[#0A2239] dark:bg-[#19304A] text-white'
                                    : 'text-neutral-400 hover:text-[#0A2239] dark:hover:text-white'
                                }`}
                              >
                                <Users className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRequestDeleteTask(task, calendarLink)}
                                title="Eliminar tarea"
                                className="p-1.5 text-neutral-400 hover:text-[#DC2626] rounded-md transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* HISTORIAL DE TAREAS FINALIZADAS (ÚLTIMAS 20 + PAGINACIÓN + FILTROS INDEPENDIENTES) */}
      <section className="bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] shadow-[0_1px_2px_rgba(10,34,57,0.04)] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DDE4EC] dark:border-[#1F344D] bg-[#EBF0F5] dark:bg-[#172A40] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <History className="w-4 h-4 text-[#16A34A] dark:text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-[#0A2239] dark:text-[#F3F4F6]">
                Historial de Tareas Finalizadas ({filteredHistoryTasks.length})
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Muestra siempre las últimas 20 finalizadas por página · Filtros de etiquetas y
                fechas independientes entre sí
              </p>
            </div>
          </div>

          {(!historyShowAllLabels || historyDateFrom || historyDateTo) && (
            <button
              type="button"
              onClick={() => {
                handleResetHistoryLabels();
                handleClearHistoryDates();
              }}
              className="px-3 py-1.5 bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] hover:border-[#0A2239] dark:hover:border-neutral-400 text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              Limpiar todos los filtros
            </button>
          )}
        </div>

        {/* Independent Filters Bar: Etiquetas (left) + Fechas (right) */}
        <div className="px-5 py-3.5 border-b border-[#DDE4EC] dark:border-[#1F344D] bg-[#F3F6F9] dark:bg-[#0E1B2B] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Independent Label Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 mr-1">Etiquetas:</span>
            <button
              type="button"
              onClick={handleResetHistoryLabels}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                historyShowAllLabels
                  ? 'bg-[#0A2239] dark:bg-[#19304A] border-[#0A2239] dark:border-[#486B94] text-white'
                  : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-neutral-600 dark:text-neutral-300 hover:border-[#0A2239] dark:hover:border-neutral-400 hover:text-[#0A2239] dark:hover:text-white'
              }`}
            >
              Todas
            </button>

            {ALL_PLAN_SECTORS.map((sec) => {
              const vis = SECTOR_VISUALS[sec];
              const isSelected = !historyShowAllLabels && historySelectedLabels.includes(sec);
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => handleToggleHistoryLabel(sec)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                    isSelected
                      ? vis.activeButtonClass
                      : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-neutral-600 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-[#3B597D] hover:text-[#0A2239] dark:hover:text-white'
                  }`}
                >
                  {isSelected ? (
                    <Check className="w-3 h-3 shrink-0" />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: vis.hex }}
                    />
                  )}
                  <span>{vis.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => handleToggleHistoryLabel('Sin etiqueta')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap flex items-center gap-1 ${
                !historyShowAllLabels && historySelectedLabels.includes('Sin etiqueta')
                  ? 'bg-neutral-700 border-neutral-700 text-white'
                  : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-neutral-500 dark:text-neutral-400 hover:border-neutral-400 dark:hover:border-[#3B597D] hover:text-[#0A2239] dark:hover:text-white'
              }`}
            >
              {!historyShowAllLabels && historySelectedLabels.includes('Sin etiqueta') && (
                <Check className="w-3 h-3 shrink-0" />
              )}
              <span>Sin etiqueta</span>
            </button>
          </div>

          {/* Independent Date Range Filter */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Fechas:</span>
            <div className="flex items-center gap-1.5">
              <label htmlFor="history-date-from" className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Desde
              </label>
              <input
                id="history-date-from"
                type="date"
                value={historyDateFrom}
                onChange={(e) => {
                  setHistoryDateFrom(e.target.value);
                  setHistoryPage(1);
                }}
                className="px-2.5 py-1 bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] rounded-lg text-xs font-mono tabular-nums text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label htmlFor="history-date-to" className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Hasta
              </label>
              <input
                id="history-date-to"
                type="date"
                value={historyDateTo}
                onChange={(e) => {
                  setHistoryDateTo(e.target.value);
                  setHistoryPage(1);
                }}
                className="px-2.5 py-1 bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] rounded-lg text-xs font-mono tabular-nums text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
              />
            </div>
            {(historyDateFrom || historyDateTo) && (
              <button
                type="button"
                onClick={handleClearHistoryDates}
                className="px-2 py-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400 hover:text-[#DC2626] transition-colors whitespace-nowrap"
              >
                Limpiar fechas
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        {paginatedHistoryTasks.length === 0 ? (
          <div className="p-10 text-center text-xs text-neutral-500 dark:text-neutral-400">
            {allCompletedTasks.length === 0
              ? 'Todavía no hay tareas finalizadas registradas.'
              : 'No se encontraron tareas finalizadas para los filtros seleccionados.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DDE4EC] dark:border-[#1F344D] bg-[#EBF0F5]/80 dark:bg-[#172A40]/85 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                  <th className="py-2.5 px-4 whitespace-nowrap">Fecha</th>
                  <th className="py-2.5 px-4">Tarea finalizada</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Etiquetas</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Empresa</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Prioridad</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE4EC]/70 dark:divide-[#1F344D] text-xs">
                {paginatedHistoryTasks.map((task) => {
                  const sectors = getTaskSectors(task);
                  return (
                    <tr
                      key={task.id}
                      className="hover:bg-[#EBF0F5]/60 dark:hover:bg-[#1B324B]/70 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                        {task.fechaObjetivo || '—'}
                      </td>
                      <td className="py-3 px-4 min-w-[240px]">
                        <div className="font-semibold text-[#0A2239] dark:text-[#F3F4F6] leading-snug">
                          {task.titulo}
                        </div>
                        {task.semana && (
                          <div className="text-[11px] text-neutral-400 mt-0.5">{task.semana}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {sectors.length > 0 ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {sectors.map((sec, idx) => {
                              const vis = SECTOR_VISUALS[sec];
                              return (
                                <React.Fragment key={sec}>
                                  {idx > 0 && (
                                    <span aria-hidden="true" className="text-neutral-300">
                                      +
                                    </span>
                                  )}
                                  <span
                                    className={`inline-flex items-center gap-1 font-bold ${vis.textClass}`}
                                  >
                                    <span
                                      className="w-2 h-2 rounded-[2px] shrink-0"
                                      style={{ backgroundColor: vis.hex }}
                                    />
                                    {vis.label}
                                  </span>
                                </React.Fragment>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-neutral-400">Sin etiqueta</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-neutral-700 dark:text-neutral-200 whitespace-nowrap">
                        {task.empresaNombre || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`font-bold ${PRIORITY_TEXT_CLASS[task.prioridad]}`}>
                          {task.prioridad}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(task)}
                            title="Editar tarea"
                            className="p-1.5 text-neutral-400 hover:text-[#0A2239] dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#19304A] rounded-md transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdatePlanTask({ ...task, estado: 'En Proceso' })}
                            title="Reabrir (volver a En Proceso)"
                            className="p-1.5 text-neutral-400 hover:text-[#D97706] hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePlanTask(task.id)}
                            title="Eliminar tarea"
                            className="p-1.5 text-neutral-400 hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="px-5 py-3 border-t border-[#DDE4EC] dark:border-[#1F344D] bg-[#EBF0F5]/70 dark:bg-[#172A40]/75 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-neutral-600 dark:text-neutral-300 font-mono tabular-nums">
            {filteredHistoryTasks.length === 0 ? (
              <span>0 resultados</span>
            ) : (
              <span>
                Mostrando {historyStartIdx + 1}–
                {Math.min(historyStartIdx + HISTORY_PAGE_SIZE, filteredHistoryTasks.length)} de{' '}
                {filteredHistoryTasks.length} tareas finalizadas
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeHistoryPage <= 1}
              onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1.5 bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] hover:border-[#0A2239] dark:hover:border-neutral-400 disabled:opacity-40 disabled:hover:border-neutral-200 rounded-lg text-xs font-medium text-[#0A2239] dark:text-[#F3F4F6] inline-flex items-center gap-1 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>

            <div className="flex items-center gap-1">
              {Array.from({ length: historyTotalPages }, (_, idx) => idx + 1)
                .filter(
                  (pageNum) =>
                    pageNum === 1 ||
                    pageNum === historyTotalPages ||
                    Math.abs(pageNum - safeHistoryPage) <= 1
                )
                .map((pageNum, idx, arr) => {
                  const prevPage = arr[idx - 1];
                  const showEllipsis = prevPage !== undefined && pageNum - prevPage > 1;
                  return (
                    <React.Fragment key={pageNum}>
                      {showEllipsis && (
                        <span className="px-1 text-neutral-400 select-none">…</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setHistoryPage(pageNum)}
                        className={`min-w-[30px] h-7 px-2 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors ${
                          pageNum === safeHistoryPage
                            ? 'bg-[#0A2239] dark:bg-[#19304A] border-[#0A2239] dark:border-[#486B94] text-white'
                            : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-[#0A2239] dark:text-[#F3F4F6] hover:border-[#0A2239] dark:hover:border-neutral-400'
                        }`}
                      >
                        {pageNum}
                      </button>
                    </React.Fragment>
                  );
                })}
            </div>

            <button
              type="button"
              disabled={safeHistoryPage >= historyTotalPages}
              onClick={() => setHistoryPage((p) => Math.min(historyTotalPages, p + 1))}
              className="px-2.5 py-1.5 bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] hover:border-[#0A2239] dark:hover:border-neutral-400 disabled:opacity-40 disabled:hover:border-neutral-200 rounded-lg text-xs font-medium text-[#0A2239] dark:text-[#F3F4F6] inline-flex items-center gap-1 transition-colors"
            >
              <span>Siguiente</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* EDIT EXISTING CARD MODAL */}
      {editingTaskId && (
        <div
          className="fixed inset-0 z-50 bg-[#0A2239]/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeEditModal}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-[#132336] rounded-2xl border border-neutral-200 dark:border-[#1F344D] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#0A2239] dark:bg-[#19304A] text-white px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold tracking-tight">Editar tarjeta</h2>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Modificá título, etiquetas, fecha, prioridad, columna o empresa vinculada
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                aria-label="Cerrar modal de edición"
                className="p-1.5 text-neutral-400 hover:text-white rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedTask} className="p-5 space-y-4">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Título de la tarea / acuerdo *
                </label>
                <input
                  required
                  autoFocus
                  value={editTitulo}
                  onChange={(e) => setEditTitulo(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] rounded-lg text-sm text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-200">
                    Etiquetas / áreas vinculadas
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setEditSectors([...ALL_PLAN_SECTORS])}
                      className="font-semibold text-[#0A2239] dark:text-[#F3F4F6] hover:underline"
                    >
                      Todas
                    </button>
                    <span className="text-neutral-300">·</span>
                    <button
                      type="button"
                      onClick={() => setEditSectors([])}
                      className="font-medium text-neutral-500 dark:text-neutral-400 hover:text-[#DC2626]"
                    >
                      Destildar todas
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_PLAN_SECTORS.map((sec) => {
                    const vis = SECTOR_VISUALS[sec];
                    const selected = editSectors.includes(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => toggleEditSector(sec)}
                        className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 ${
                          selected
                            ? vis.activeButtonClass
                            : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-neutral-700 dark:text-neutral-200 hover:border-neutral-400 dark:hover:border-[#3B597D]'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span
                            className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                            style={{ backgroundColor: selected ? '#FFFFFF' : vis.hex }}
                          />
                          <span className="truncate">{vis.label}</span>
                        </span>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Fecha objetivo
                  </label>
                  <input
                    type="date"
                    required
                    value={editFechaObjetivo}
                    onChange={(e) => setEditFechaObjetivo(e.target.value)}
                    className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] rounded-lg text-xs font-mono text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Prioridad
                  </label>
                  <select
                    value={editPrioridad}
                    onChange={(e) => setEditPrioridad(e.target.value as PlanPriority)}
                    className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] rounded-lg text-xs bg-white dark:bg-[#132336] text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                  >
                    <option value="Baja">Baja</option>
                    <option value="Media">Media</option>
                    <option value="Alta">Alta</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Columna / Estado
                  </label>
                  <select
                    value={editEstado}
                    onChange={(e) => setEditEstado(e.target.value as PlanColumnStatus)}
                    className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] rounded-lg text-xs bg-white dark:bg-[#132336] text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                  >
                    <option value="Pendiente">Pendiente</option>
                    <option value="En Proceso">En Proceso</option>
                    <option value="Completado">Completado</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Empresa / Comunidad vinculada
                </label>
                <select
                  value={editEmpresaId}
                  onChange={(e) => setEditEmpresaId(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] rounded-lg text-xs bg-white dark:bg-[#132336] text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                >
                  <option value="">Sin empresa específica</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre} ({c.estado})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-[#1F344D]">
                <button
                  type="button"
                  onClick={closeEditModal}
                  className="px-4 py-2 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#0A2239] dark:hover:text-white rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#008053] hover:bg-[#006843] text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  Guardar cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* OPTIONAL PER-TASK GOOGLE CALENDAR MODAL (ETAPAS 4, 5 y 6) */}
      {activeCalendarTask && (
        <CalendarEventModal
          task={activeCalendarTask}
          existingLink={calendarLinkByTaskId.get(activeCalendarTask.id) ?? null}
          activeMember={activeMember}
          authToken={authToken}
          calendarConfig={calendarConfig}
          onSyncingChange={handleCalendarSyncingChange}
          onSavedLink={onUpsertCalendarLink}
          onDeletedLink={onDeleteCalendarLink}
          onOpenCalendarSettings={onOpenCalendarSettings}
          onClose={() => setCalendarModalTaskId(null)}
        />
      )}

      {/* SPECIAL CONFIRMATION WHEN DELETING A SCHEDULED TASK (ETAPA 6) */}
      {pendingDeleteScheduled && (
        <div
          className="fixed inset-0 z-50 bg-[#0A2239]/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingScheduledBusy) setPendingDeleteScheduled(null);
          }}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#132336] rounded-2xl border border-neutral-200 dark:border-[#1F344D] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#0A2239] dark:bg-[#19304A] text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <h2 className="text-sm font-bold tracking-tight">
                  Eliminar tarea calendarizada
                </h2>
              </div>
              <button
                type="button"
                disabled={deletingScheduledBusy}
                onClick={() => setPendingDeleteScheduled(null)}
                aria-label="Cerrar confirmación"
                className="p-1 text-neutral-400 hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-neutral-700 dark:text-neutral-300">
              <p>
                La tarea{' '}
                <strong className="text-[#0A2239] dark:text-white">
                  «{pendingDeleteScheduled.task.titulo}»
                </strong>{' '}
                está vinculada a un evento en{' '}
                <strong className="text-[#0A2239] dark:text-white">
                  {pendingDeleteScheduled.link.calendarSummary ||
                    pendingDeleteScheduled.link.calendarKey}
                </strong>
                . Elegí qué querés hacer con el evento en Google Calendar:
              </p>

              {!(calendarAuthSnapshot.hasToken && calendarAuthSnapshot.status === 'connected') && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-200">
                  <span>
                    Conectá Google Calendar si también querés borrar el evento remoto.
                  </span>
                  <button
                    type="button"
                    disabled={deletingScheduledBusy}
                    onClick={() => {
                      setDeletingScheduledError(null);
                      void connectGoogleCalendar({ forceConsent: true }).catch((err: unknown) => {
                        setDeletingScheduledError(
                          err instanceof Error
                            ? err.message
                            : 'No se pudo conectar Google Calendar.'
                        );
                      });
                    }}
                    className="px-2.5 py-1 bg-[#0A2239] dark:bg-[#19304A] text-white font-semibold rounded-md whitespace-nowrap shrink-0"
                  >
                    Conectar Google
                  </button>
                </div>
              )}

              {deletingScheduledError && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{deletingScheduledError}</span>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={
                    deletingScheduledBusy ||
                    !(
                      calendarAuthSnapshot.hasToken &&
                      calendarAuthSnapshot.status === 'connected'
                    )
                  }
                  onClick={() => void handleConfirmDeleteTaskAndCalendarEvent()}
                  className="w-full px-4 py-2.5 bg-[#DC2626] hover:bg-red-700 disabled:opacity-45 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  {deletingScheduledBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Eliminar tarea y evento de Google Calendar</span>
                </button>

                <button
                  type="button"
                  disabled={deletingScheduledBusy}
                  onClick={handleConfirmDeleteTaskOnly}
                  className="w-full px-4 py-2 bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] hover:border-[#0A2239] dark:hover:border-neutral-400 text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors"
                >
                  Eliminar solo la tarea (conservar evento en Calendar)
                </button>

                <button
                  type="button"
                  disabled={deletingScheduledBusy}
                  onClick={() => setPendingDeleteScheduled(null)}
                  className="w-full px-4 py-2 text-xs font-medium text-neutral-500 dark:text-neutral-400 hover:text-[#0A2239] dark:hover:text-white rounded-lg"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
