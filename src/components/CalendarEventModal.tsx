import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Link2,
  Loader2,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Unlink,
  Users,
  X,
} from 'lucide-react';
import type { PlanTask, TeamMember } from '../types';
import {
  BONUS_TICKET_TIMEZONE,
  CALENDAR_RESPONSIBLE_META,
  INSTITUTIONAL_CALENDAR_META,
  isValidEmailAddress,
  suggestInstitutionalCalendarKey,
  suggestParticipantsForTask,
  type CalendarAuthSnapshot,
  type GoogleCalendarConfig,
  type InstitutionalCalendarKey,
  type TaskCalendarLink,
} from '../types/calendar';
import {
  CalendarApiError,
  connectGoogleCalendar,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  getCalendarAuthSnapshot,
  subscribeCalendarAuth,
  updateGoogleCalendarEvent,
} from '../lib/googleCalendarAuth';
import { getTaskSectors } from '../utils/planHelpers';

interface CalendarEventModalProps {
  task: PlanTask;
  existingLink: TaskCalendarLink | null;
  activeMember: TeamMember;
  authToken: string;
  calendarConfig: GoogleCalendarConfig;
  onSyncingChange: (taskId: string, syncing: boolean) => void;
  onSavedLink: (link: TaskCalendarLink) => void;
  onDeletedLink: (planTaskId: string) => void;
  onOpenCalendarSettings: () => void;
  onClose: () => void;
}

const REMINDER_OPTIONS: Array<{ value: number; label: string }> = [
  { value: -1, label: 'Predeterminado de Google Calendar' },
  { value: 10, label: '10 minutos antes' },
  { value: 30, label: '30 minutos antes' },
  { value: 60, label: '1 hora antes' },
  { value: 1440, label: '1 día antes' },
];

function getTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extractYmd(isoOrYmd?: string): string {
  if (!isoOrYmd) return '';
  const match = isoOrYmd.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function extractHm(iso?: string): string {
  if (!iso) return '';
  const match = iso.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : '';
}

function buildInitialDescription(task: PlanTask): string {
  const sectors = getTaskSectors(task);
  const lines: string[] = [];
  if (sectors.length > 0) {
    lines.push(`Etiquetas: ${sectors.join(', ')}`);
  }
  lines.push(`Prioridad: ${task.prioridad}`);
  if (task.semana) {
    lines.push(`Semana: ${task.semana}`);
  }
  if (task.empresaNombre) {
    lines.push(`Empresa / Comunidad: ${task.empresaNombre}`);
  }
  if (task.linkDrive) {
    lines.push(`Enlace Drive: ${task.linkDrive}`);
  }
  lines.push('Origen: Bonus Ticket · Planificación Semanal');
  return lines.join('\n');
}

function formatDateDisplay(ymd: string): string {
  const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return ymd;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatSyncedSchedule(link: TaskCalendarLink): string {
  const datePart = extractYmd(link.startIso);
  if (link.allDay) {
    return `${formatDateDisplay(datePart)} · Todo el día`;
  }
  const startHm = extractHm(link.startIso);
  const endHm = extractHm(link.endIso);
  if (startHm && endHm) {
    return `${formatDateDisplay(datePart)} · ${startHm} a ${endHm} hs`;
  }
  return formatDateDisplay(datePart) || link.startIso;
}

function formatReminderLabel(minutes: number): string {
  const found = REMINDER_OPTIONS.find((opt) => opt.value === minutes);
  if (found) return found.label;
  if (minutes < 0) return 'Predeterminado de Google Calendar';
  return `${minutes} minutos antes`;
}

export const CalendarEventModal: React.FC<CalendarEventModalProps> = ({
  task,
  existingLink,
  activeMember,
  authToken,
  calendarConfig,
  onSyncingChange,
  onSavedLink,
  onDeletedLink,
  onOpenCalendarSettings,
  onClose,
}) => {
  const taskSectors = useMemo(() => getTaskSectors(task), [task]);
  const isSynced =
    existingLink?.syncStatus === 'synced' && Boolean(existingLink.googleEventId);

  const defaultCalendarKey = useMemo<InstitutionalCalendarKey>(() => {
    if (existingLink?.calendarKey) return existingLink.calendarKey;
    return suggestInstitutionalCalendarKey(taskSectors, activeMember);
  }, [existingLink, taskSectors, activeMember]);

  const initialDate = useMemo(() => {
    return (
      extractYmd(existingLink?.startIso) ||
      extractYmd(task.fechaObjetivo) ||
      getTodayYmd()
    );
  }, [existingLink, task.fechaObjetivo]);

  // Resolve initial participant selection (from existingLink when editing/retrying, or auto-suggested from labels when creating)
  const initialParticipantState = useMemo(() => {
    const emailByMember = calendarConfig.responsibles;
    const configuredMemberEmails = new Map<string, TeamMember>();
    CALENDAR_RESPONSIBLE_META.forEach((meta) => {
      const em = (emailByMember[meta.member] || '').trim().toLowerCase();
      if (isValidEmailAddress(em)) {
        configuredMemberEmails.set(em, meta.member);
      }
    });

    if (existingLink) {
      const members: TeamMember[] = [];
      const extras: string[] = [];
      (existingLink.attendees || []).forEach((raw) => {
        const em = raw.trim().toLowerCase();
        if (!isValidEmailAddress(em)) return;
        const matchedMember = configuredMemberEmails.get(em);
        if (matchedMember && !members.includes(matchedMember)) {
          members.push(matchedMember);
        } else if (!matchedMember && !extras.includes(em)) {
          extras.push(em);
        }
      });
      return { members, extras };
    }

    const suggested = suggestParticipantsForTask(taskSectors, defaultCalendarKey);
    const membersWithEmail = suggested.suggestedMembers.filter((m) =>
      isValidEmailAddress(emailByMember[m] || '')
    );
    return { members: membersWithEmail, extras: [] as string[] };
  }, [calendarConfig.responsibles, defaultCalendarKey, existingLink, taskSectors]);

  const [authSnapshot, setAuthSnapshot] = useState<CalendarAuthSnapshot>(() =>
    getCalendarAuthSnapshot()
  );
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  // Mode: 'view' (synced event detail) vs 'form' (create, retry, or edit/reschedule)
  const [mode, setMode] = useState<'view' | 'form'>(isSynced ? 'view' : 'form');
  const [showUnlinkConfirm, setShowUnlinkConfirm] = useState(false);
  const [unlinkingBusy, setUnlinkingBusy] = useState(false);
  const [externalEventGone, setExternalEventGone] = useState(false);

  // Form fields
  const [summary, setSummary] = useState<string>(existingLink?.eventTitle || task.titulo);
  const [calendarKey, setCalendarKey] =
    useState<InstitutionalCalendarKey>(defaultCalendarKey);
  const [date, setDate] = useState<string>(initialDate);
  const [allDay, setAllDay] = useState<boolean>(existingLink?.allDay ?? false);
  const [startTime, setStartTime] = useState<string>(
    extractHm(existingLink?.startIso) || '09:00'
  );
  const [endTime, setEndTime] = useState<string>(
    extractHm(existingLink?.endIso) || '10:00'
  );
  const [reminderMinutes, setReminderMinutes] = useState<number>(
    existingLink?.reminderMinutes ?? 30
  );
  const [description, setDescription] = useState<string>(
    existingLink?.eventDescription || buildInitialDescription(task)
  );
  const [selectedMembers, setSelectedMembers] = useState<TeamMember[]>(
    initialParticipantState.members
  );
  const [extraEmails, setExtraEmails] = useState<string[]>(
    initialParticipantState.extras
  );
  const [extraEmailInput, setExtraEmailInput] = useState<string>('');
  const [extraEmailError, setExtraEmailError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    existingLink?.syncStatus === 'error' && existingLink.lastError
      ? existingLink.lastError
      : null
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    return subscribeCalendarAuth(setAuthSnapshot);
  }, []);

  const participantSuggestion = useMemo(
    () => suggestParticipantsForTask(taskSectors, calendarKey),
    [taskSectors, calendarKey]
  );

  const missingSuggestedMembers = useMemo(() => {
    return participantSuggestion.suggestedMembers.filter(
      (member) => !isValidEmailAddress(calendarConfig.responsibles[member] || '')
    );
  }, [participantSuggestion.suggestedMembers, calendarConfig.responsibles]);

  const resolvedAttendees = useMemo(() => {
    const set = new Set<string>();
    selectedMembers.forEach((m) => {
      const em = (calendarConfig.responsibles[m] || '').trim().toLowerCase();
      if (isValidEmailAddress(em)) set.add(em);
    });
    extraEmails.forEach((em) => {
      const clean = em.trim().toLowerCase();
      if (isValidEmailAddress(clean)) set.add(clean);
    });
    return Array.from(set).slice(0, 10);
  }, [selectedMembers, extraEmails, calendarConfig.responsibles]);

  const selectedCalendarBinding = calendarConfig.calendars[calendarKey];
  const selectedCalendarMeta = INSTITUTIONAL_CALENDAR_META.find(
    (m) => m.key === calendarKey
  );
  const hasCalendarId = Boolean(selectedCalendarBinding?.calendarId);
  const isGoogleConnected = authSnapshot.hasToken && authSnapshot.status === 'connected';
  const isEditingExisting = isSynced && mode === 'form';

  const getResponsibleLabelForEmail = (email: string): string | null => {
    const clean = email.trim().toLowerCase();
    const found = CALENDAR_RESPONSIBLE_META.find(
      (m) => (calendarConfig.responsibles[m.member] || '').trim().toLowerCase() === clean
    );
    return found ? `${found.name} (${found.area})` : null;
  };

  const handleToggleMember = (member: TeamMember) => {
    if (!isValidEmailAddress(calendarConfig.responsibles[member] || '')) return;
    setSelectedMembers((prev) =>
      prev.includes(member) ? prev.filter((m) => m !== member) : [...prev, member]
    );
  };

  const handleAddExtraEmail = () => {
    setExtraEmailError(null);
    const clean = extraEmailInput.trim().toLowerCase();
    if (!clean) return;
    if (!isValidEmailAddress(clean)) {
      setExtraEmailError('Ingresá un correo electrónico válido.');
      return;
    }
    if (resolvedAttendees.includes(clean)) {
      setExtraEmailError('Este correo ya está incluido en los participantes.');
      return;
    }
    if (resolvedAttendees.length >= 10) {
      setExtraEmailError('Se permite un máximo de 10 participantes por evento.');
      return;
    }
    setExtraEmails((prev) => [...prev, clean]);
    setExtraEmailInput('');
  };

  const handleRemoveExtraEmail = (email: string) => {
    setExtraEmails((prev) => prev.filter((e) => e !== email));
  };

  const handleConnectInline = async () => {
    setConnectingGoogle(true);
    setErrorMessage(null);
    try {
      await connectGoogleCalendar({ forceConsent: true });
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No se pudo conectar la cuenta de Google Calendar.'
      );
    } finally {
      setConnectingGoogle(false);
    }
  };

  const enterEditMode = () => {
    if (!existingLink) return;
    setSummary(existingLink.eventTitle || task.titulo);
    setCalendarKey(existingLink.calendarKey);
    setDate(extractYmd(existingLink.startIso) || extractYmd(task.fechaObjetivo) || getTodayYmd());
    setAllDay(existingLink.allDay);
    setStartTime(extractHm(existingLink.startIso) || '09:00');
    setEndTime(extractHm(existingLink.endIso) || '10:00');
    setReminderMinutes(existingLink.reminderMinutes ?? 30);
    setDescription(existingLink.eventDescription || buildInitialDescription(task));

    const emailToMember = new Map<string, TeamMember>();
    CALENDAR_RESPONSIBLE_META.forEach((m) => {
      const em = (calendarConfig.responsibles[m.member] || '').trim().toLowerCase();
      if (isValidEmailAddress(em)) emailToMember.set(em, m.member);
    });
    const nextMembers: TeamMember[] = [];
    const nextExtras: string[] = [];
    (existingLink.attendees || []).forEach((raw) => {
      const em = raw.trim().toLowerCase();
      if (!isValidEmailAddress(em)) return;
      const member = emailToMember.get(em);
      if (member && !nextMembers.includes(member)) nextMembers.push(member);
      else if (!member && !nextExtras.includes(em)) nextExtras.push(em);
    });
    setSelectedMembers(nextMembers);
    setExtraEmails(nextExtras);
    setErrorMessage(null);
    setStatusNotice(null);
    setExternalEventGone(false);
    setShowUnlinkConfirm(false);
    setMode('form');
  };

  const validateForm = (): string | null => {
    if (!summary.trim()) return 'Ingresá un título para el evento.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Seleccioná una fecha válida.';
    if (!allDay && endTime <= startTime) {
      return 'La hora de finalización debe ser posterior a la hora de inicio.';
    }
    if (!hasCalendarId) {
      return 'El calendario institucional seleccionado todavía no está asociado en Datos y Cloud.';
    }
    if (!isGoogleConnected) {
      return 'Conectá tu sesión de Google Calendar primero para continuar.';
    }
    return null;
  };

  const executeCreateEvent = async () => {
    const validationErr = validateForm();
    if (validationErr) {
      setErrorMessage(validationErr);
      return;
    }

    const trimmedSummary = summary.trim();
    const timeZone = selectedCalendarBinding.timeZone || BONUS_TICKET_TIMEZONE;
    const calendarSummary =
      selectedCalendarBinding.summary ||
      selectedCalendarMeta?.defaultSummary ||
      'Bonus Ticket';

    setSubmitting(true);
    setErrorMessage(null);
    setStatusNotice(null);
    setExternalEventGone(false);
    onSyncingChange(task.id, true);

    try {
      const response = await createGoogleCalendarEvent(authToken, {
        planTaskId: task.id,
        calendarId: selectedCalendarBinding.calendarId,
        calendarKey,
        summary: trimmedSummary,
        description: description.trim(),
        date,
        startTime,
        endTime,
        allDay,
        timeZone,
        reminderMinutes,
        attendees: resolvedAttendees,
      });

      const savedLink: TaskCalendarLink = {
        id: task.id,
        planTaskId: task.id,
        googleEventId: response.event.id,
        calendarId: selectedCalendarBinding.calendarId,
        calendarKey,
        calendarSummary,
        eventTitle: response.event.summary || trimmedSummary,
        eventDescription: description.trim(),
        startIso: response.event.startIso,
        endIso: response.event.endIso,
        allDay: response.event.allDay,
        timeZone: response.event.timeZone || timeZone,
        htmlLink: response.event.htmlLink,
        attendees: resolvedAttendees,
        reminderMinutes,
        syncStatus: 'synced',
        lastError: '',
        lastSyncedAt: new Date().toISOString(),
      };

      onSavedLink(savedLink);
      setMode('view');
      setStatusNotice(
        response.reused
          ? 'Se vinculó el evento ya existente en Google Calendar para evitar duplicados.'
          : resolvedAttendees.length > 0
          ? `Evento creado en Google Calendar e invitaciones enviadas a ${resolvedAttendees.length} participante${resolvedAttendees.length === 1 ? '' : 's'}.`
          : 'Evento creado correctamente en Google Calendar.'
      );
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo crear el evento en Google Calendar.';
      setErrorMessage(message);

      const failedLink: TaskCalendarLink = {
        id: task.id,
        planTaskId: task.id,
        googleEventId: existingLink?.googleEventId || '',
        calendarId: selectedCalendarBinding.calendarId,
        calendarKey,
        calendarSummary,
        eventTitle: trimmedSummary,
        eventDescription: description.trim(),
        startIso: allDay ? date : `${date}T${startTime}:00-03:00`,
        endIso: allDay ? date : `${date}T${endTime}:00-03:00`,
        allDay,
        timeZone,
        htmlLink: existingLink?.htmlLink || '',
        attendees: resolvedAttendees,
        reminderMinutes,
        syncStatus: 'error',
        lastError: message,
        lastSyncedAt: new Date().toISOString(),
      };
      onSavedLink(failedLink);
    } finally {
      setSubmitting(false);
      onSyncingChange(task.id, false);
    }
  };

  const executeUpdateEvent = async () => {
    if (!existingLink || !existingLink.googleEventId) {
      await executeCreateEvent();
      return;
    }

    const validationErr = validateForm();
    if (validationErr) {
      setErrorMessage(validationErr);
      return;
    }

    const trimmedSummary = summary.trim();
    const timeZone = selectedCalendarBinding.timeZone || BONUS_TICKET_TIMEZONE;
    const calendarSummary =
      selectedCalendarBinding.summary ||
      selectedCalendarMeta?.defaultSummary ||
      'Bonus Ticket';

    setSubmitting(true);
    setErrorMessage(null);
    setStatusNotice(null);
    setExternalEventGone(false);
    onSyncingChange(task.id, true);

    try {
      const response = await updateGoogleCalendarEvent(authToken, {
        eventId: existingLink.googleEventId,
        planTaskId: task.id,
        calendarId: existingLink.calendarId,
        targetCalendarId: selectedCalendarBinding.calendarId,
        calendarKey,
        summary: trimmedSummary,
        description: description.trim(),
        date,
        startTime,
        endTime,
        allDay,
        timeZone,
        reminderMinutes,
        attendees: resolvedAttendees,
        hadPreviousAttendees: (existingLink.attendees || []).length > 0,
      });

      const updatedLink: TaskCalendarLink = {
        id: task.id,
        planTaskId: task.id,
        googleEventId: response.event.id || existingLink.googleEventId,
        calendarId: response.event.calendarId || selectedCalendarBinding.calendarId,
        calendarKey,
        calendarSummary,
        eventTitle: response.event.summary || trimmedSummary,
        eventDescription: description.trim(),
        startIso: response.event.startIso,
        endIso: response.event.endIso,
        allDay: response.event.allDay,
        timeZone: response.event.timeZone || timeZone,
        htmlLink: response.event.htmlLink || existingLink.htmlLink,
        attendees: resolvedAttendees,
        reminderMinutes,
        syncStatus: 'synced',
        lastError: '',
        lastSyncedAt: new Date().toISOString(),
      };

      onSavedLink(updatedLink);
      setMode('view');
      setStatusNotice(
        response.moved
          ? 'Evento movido y actualizado en Google Calendar sobre el mismo registro.'
          : 'Evento actualizado correctamente en Google Calendar.'
      );
    } catch (err: unknown) {
      if (err instanceof CalendarApiError && err.code === 'GOOGLE_EVENT_NOT_FOUND') {
        setExternalEventGone(true);
        setErrorMessage(err.message);
      } else {
        const message =
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar el evento en Google Calendar.';
        setErrorMessage(message);
      }
    } finally {
      setSubmitting(false);
      onSyncingChange(task.id, false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEditingExisting) {
      await executeUpdateEvent();
    } else {
      await executeCreateEvent();
    }
  };

  const handleUnlinkOnly = () => {
    onDeletedLink(task.id);
    onClose();
  };

  const handleDeleteEventAndUnlink = async () => {
    if (!existingLink || !existingLink.googleEventId) {
      handleUnlinkOnly();
      return;
    }
    if (!isGoogleConnected) {
      setErrorMessage(
        'Conectá tu cuenta de Google Calendar primero para eliminar el evento remoto, o elegí «Solo desvincular de Bonus Ticket».'
      );
      return;
    }

    setUnlinkingBusy(true);
    setErrorMessage(null);
    onSyncingChange(task.id, true);
    try {
      await deleteGoogleCalendarEvent(authToken, {
        eventId: existingLink.googleEventId,
        calendarId: existingLink.calendarId,
        notifyAttendees: (existingLink.attendees || []).length > 0,
      });
      onDeletedLink(task.id);
      onClose();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'No se pudo eliminar el evento de Google Calendar.'
      );
    } finally {
      setUnlinkingBusy(false);
      onSyncingChange(task.id, false);
    }
  };

  const busy = submitting || unlinkingBusy;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0A2239]/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-[#132336] rounded-2xl border border-neutral-200 dark:border-[#1F344D] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="bg-[#0A2239] dark:bg-[#19304A] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <Calendar className="w-4 h-4 text-[#10B981] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight truncate">
                {isEditingExisting
                  ? 'Editar / Reprogramar evento'
                  : isSynced
                  ? 'Evento en Google Calendar'
                  : 'Agregar a Google Calendar'}
              </h2>
              <p className="text-[11px] text-neutral-300 mt-0.5 truncate">
                {isEditingExisting
                  ? 'Los cambios actualizan el mismo evento existente sin duplicarlo'
                  : isSynced
                  ? 'Tarea vinculada con un evento real de Google Calendar'
                  : 'Calendarización opcional e independiente por tarea'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Cerrar ventana de Google Calendar"
            className="p-1.5 text-neutral-400 hover:text-white disabled:opacity-40 rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* BODY */}
        <div className="overflow-y-auto p-5 space-y-4">
          {statusNotice && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A] dark:text-emerald-400" />
              <span>{statusNotice}</span>
            </div>
          )}

          {isSynced && existingLink && mode === 'view' ? (
            /* ALREADY SCHEDULED — FULL MANAGEMENT DETAIL VIEW (ETAPA 6) */
            <div className="space-y-4">
              {errorMessage && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="p-4 rounded-xl bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16A34A] dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Sincronizado en Google Calendar</span>
                  </span>
                  <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                    {existingLink.timeZone || BONUS_TICKET_TIMEZONE}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                    Título del evento
                  </div>
                  <div className="text-sm font-bold text-[#0A2239] dark:text-[#F3F4F6] mt-0.5">
                    {existingLink.eventTitle || task.titulo}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Calendario institucional
                    </div>
                    <div className="text-xs font-semibold text-[#0A2239] dark:text-[#F3F4F6] mt-0.5">
                      {existingLink.calendarSummary ||
                        calendarConfig.calendars[existingLink.calendarKey]?.summary ||
                        existingLink.calendarKey}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Fecha y horario
                    </div>
                    <div className="text-xs font-mono text-[#0A2239] dark:text-[#F3F4F6] mt-0.5">
                      {formatSyncedSchedule(existingLink)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Recordatorio
                    </div>
                    <div className="text-xs text-[#0A2239] dark:text-[#F3F4F6] mt-0.5">
                      {formatReminderLabel(existingLink.reminderMinutes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Participantes invitados
                    </div>
                    <div className="text-xs text-[#0A2239] dark:text-[#F3F4F6] mt-0.5">
                      {existingLink.attendees && existingLink.attendees.length > 0
                        ? `${existingLink.attendees.length} invitado${existingLink.attendees.length === 1 ? '' : 's'}`
                        : 'Solo calendario destino'}
                    </div>
                  </div>
                </div>

                {existingLink.attendees && existingLink.attendees.length > 0 && (
                  <div className="pt-2 border-t border-neutral-200/70 dark:border-[#1F344D] space-y-1.5">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      <span>Invitados en este evento</span>
                    </div>
                    <div className="space-y-1">
                      {existingLink.attendees.map((email) => {
                        const label = getResponsibleLabelForEmail(email);
                        return (
                          <div
                            key={email}
                            className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#132336] border border-neutral-200/80 dark:border-[#1F344D]"
                          >
                            <span className="font-medium text-[#0A2239] dark:text-[#F3F4F6] truncate">
                              {label || email}
                            </span>
                            {label && (
                              <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                                {email}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {existingLink.eventDescription && (
                  <div className="pt-2 border-t border-neutral-200/70 dark:border-[#1F344D]">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                      Descripción
                    </div>
                    <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-line">
                      {existingLink.eventDescription}
                    </p>
                  </div>
                )}
              </div>

              {/* Inline Unlink / Delete Event Confirmation Panel */}
              {showUnlinkConfirm && (
                <div className="p-4 rounded-xl bg-red-50/80 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-red-800 dark:text-red-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626] dark:text-red-400" />
                    <div>
                      <div className="font-bold">
                        ¿Cómo querés desvincular este evento?
                      </div>
                      <p className="text-[11px] text-red-700/90 dark:text-red-300/90 mt-0.5">
                        La tarea seguirá existiendo normalmente en tu tablero de Planificación Semanal.
                      </p>
                    </div>
                  </div>

                  {!isGoogleConnected && (
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white/80 dark:bg-[#132336] border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-200">
                      <span>Para borrar el evento en Google Calendar primero conectá Google.</span>
                      <button
                        type="button"
                        disabled={connectingGoogle || unlinkingBusy}
                        onClick={() => void handleConnectInline()}
                        className="px-2.5 py-1 bg-[#0A2239] dark:bg-[#19304A] text-white font-semibold rounded-md whitespace-nowrap shrink-0"
                      >
                        {connectingGoogle ? 'Conectando...' : 'Conectar Google'}
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={unlinkingBusy || !isGoogleConnected}
                      onClick={() => void handleDeleteEventAndUnlink()}
                      className="px-3 py-1.5 bg-[#DC2626] hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      {unlinkingBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>Eliminar en Google Calendar y desvincular</span>
                    </button>

                    <button
                      type="button"
                      disabled={unlinkingBusy}
                      onClick={handleUnlinkOnly}
                      className="px-3 py-1.5 bg-white dark:bg-[#132336] border border-neutral-300 dark:border-[#29415F] hover:border-[#0A2239] text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Solo desvincular</span>
                    </button>

                    <button
                      type="button"
                      disabled={unlinkingBusy}
                      onClick={() => setShowUnlinkConfirm(false)}
                      className="px-2.5 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#0A2239] dark:hover:text-white"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-200 dark:border-[#1F344D]">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={existingLink.htmlLink || 'https://calendar.google.com'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 bg-[#008053] hover:bg-[#006843] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                  >
                    <span>Abrir en Google Calendar</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <button
                    type="button"
                    disabled={unlinkingBusy}
                    onClick={enterEditMode}
                    className="px-3 py-2 bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] hover:border-[#0A2239] dark:hover:border-neutral-400 text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Editar / Reprogramar</span>
                  </button>

                  {!showUnlinkConfirm && (
                    <button
                      type="button"
                      disabled={unlinkingBusy}
                      onClick={() => setShowUnlinkConfirm(true)}
                      className="px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Desvincular</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={unlinkingBusy}
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#0A2239] dark:hover:text-white rounded-lg"
                >
                  Cerrar
                </button>
              </div>
            </div>
          ) : (
            /* CREATE, RETRY AFTER ERROR, OR EDIT/RESCHEDULE FORM */
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Google Session Status Banner */}
              {!isGoogleConnected && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <Link2 className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706] dark:text-amber-400" />
                    <div>
                      <div className="font-semibold">
                        Sesión de Google Calendar no activa en este navegador
                      </div>
                      <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                        {authSnapshot.email
                          ? `Reconectá ${authSnapshot.email} para continuar.`
                          : 'Conectá la cuenta institucional de Google para sincronizar este evento.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={connectingGoogle}
                    onClick={() => void handleConnectInline()}
                    className="px-3 py-1.5 bg-[#0A2239] dark:bg-[#19304A] hover:bg-neutral-800 dark:hover:bg-[#234061] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {connectingGoogle ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Conectando...</span>
                      </>
                    ) : (
                      <span>{authSnapshot.email ? 'Reconectar Google' : 'Conectar Google'}</span>
                    )}
                  </button>
                </div>
              )}

              {/* 404/410 External Deletion Recovery Card */}
              {externalEventGone ? (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800/70 space-y-2.5 text-xs text-amber-900 dark:text-amber-100">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706] dark:text-amber-400" />
                    <div>
                      <div className="font-bold">
                        El evento fue eliminado directamente en Google Calendar
                      </div>
                      <p className="text-[11px] text-amber-800/90 dark:text-amber-200/90 mt-0.5">
                        Podés volver a crearlo ahora mismo con estos datos o desvincular esta tarea sin eliminarla.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={submitting || !hasCalendarId || !isGoogleConnected}
                      onClick={() => void executeCreateEvent()}
                      className="px-3 py-1.5 bg-[#008053] hover:bg-[#006843] disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Volver a crear en Google Calendar</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleUnlinkOnly}
                      className="px-3 py-1.5 bg-white dark:bg-[#132336] border border-amber-300 dark:border-amber-700 text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Desvincular de Bonus Ticket</span>
                    </button>
                  </div>
                </div>
              ) : (
                errorMessage && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                )
              )}

              {/* Task Context Summary */}
              <div className="px-3 py-2 rounded-lg bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-600 dark:text-neutral-300">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[#0A2239] dark:text-[#F3F4F6]">
                    {taskSectors.length > 0 ? taskSectors.join(' + ') : 'Sin etiqueta'}
                  </span>
                  <span className="text-neutral-300">·</span>
                  <span>Prioridad {task.prioridad}</span>
                  {task.empresaNombre && (
                    <>
                      <span className="text-neutral-300">·</span>
                      <span className="truncate max-w-[180px]">{task.empresaNombre}</span>
                    </>
                  )}
                </div>
                <span className="font-mono text-[10px] text-neutral-500 dark:text-neutral-400">
                  {BONUS_TICKET_TIMEZONE}
                </span>
              </div>

              {/* Event Title */}
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Título del evento *
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] bg-white dark:bg-[#132336] rounded-lg text-sm text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                />
              </div>

              {/* Target Institutional Calendar */}
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Calendario de destino *
                </label>
                <select
                  value={calendarKey}
                  onChange={(e) =>
                    setCalendarKey(e.target.value as InstitutionalCalendarKey)
                  }
                  className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] bg-white dark:bg-[#132336] rounded-lg text-xs text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                >
                  {INSTITUTIONAL_CALENDAR_META.map((meta) => {
                    const binding = calendarConfig.calendars[meta.key];
                    const linked = Boolean(binding?.calendarId);
                    const label = binding?.summary || meta.defaultSummary;
                    return (
                      <option key={meta.key} value={meta.key}>
                        {label} {linked ? '' : '(Sin asociar en Datos y Cloud)'}
                      </option>
                    );
                  })}
                </select>
                {!hasCalendarId && (
                  <div className="mt-2 p-2.5 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-200">
                    <span>
                      Este calendario aún no está asociado a un calendario real de Google.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCalendarSettings();
                      }}
                      className="px-2.5 py-1 bg-white dark:bg-[#132336] border border-amber-300 dark:border-amber-700 rounded-md font-semibold text-[#0A2239] dark:text-[#F3F4F6] hover:border-[#0A2239] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Settings className="w-3 h-3" />
                      <span>Datos y Cloud</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Date & All-Day Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Fecha del evento *
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] bg-white dark:bg-[#132336] rounded-lg text-xs font-mono text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                  />
                </div>

                <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-neutral-200 dark:border-[#1F344D] bg-[#F3F6F9] dark:bg-[#0E1B2B] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allDay}
                    onChange={(e) => setAllDay(e.target.checked)}
                    className="rounded border-neutral-300 text-[#008053] focus:ring-[#008053]"
                  />
                  <span className="text-xs font-semibold text-[#0A2239] dark:text-[#F3F4F6]">
                    Evento de día completo
                  </span>
                </label>
              </div>

              {/* Start / End Time */}
              {!allDay && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                      Hora de inicio
                    </label>
                    <div className="relative">
                      <Clock className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="time"
                        required
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 border border-neutral-300 dark:border-[#29415F] bg-white dark:bg-[#132336] rounded-lg text-xs font-mono text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                      Hora de finalización
                    </label>
                    <div className="relative">
                      <Clock className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="time"
                        required
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 border border-neutral-300 dark:border-[#29415F] bg-white dark:bg-[#132336] rounded-lg text-xs font-mono text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* ETAPA 5: PARTICIPANTES / INVITADOS */}
              <div className="p-3.5 rounded-xl bg-[#F3F6F9] dark:bg-[#0E1B2B] border border-[#DDE4EC] dark:border-[#1F344D] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0A2239] dark:text-[#F3F4F6]">
                    <Users className="w-3.5 h-3.5 text-[#008053] dark:text-[#10B981]" />
                    <span>Participantes / Invitados</span>
                  </div>
                  <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                    {resolvedAttendees.length > 0
                      ? `${resolvedAttendees.length} seleccionado${resolvedAttendees.length === 1 ? '' : 's'}`
                      : 'Opcional'}
                  </span>
                </div>

                {participantSuggestion.requiresManualSelection && (
                  <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
                    Esta tarea no tiene etiquetas de área específicas; seleccioná manualmente a quién invitar si corresponde.
                  </p>
                )}

                {missingSuggestedMembers.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 flex items-start justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-200">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D97706] dark:text-amber-400" />
                      <span>
                        Falta configurar el correo de Google de{' '}
                        <strong>
                          {missingSuggestedMembers
                            .map((m) => {
                              const meta = CALENDAR_RESPONSIBLE_META.find((r) => r.member === m);
                              return meta ? `${meta.name} (${meta.area})` : m;
                            })
                            .join(', ')}
                        </strong>{' '}
                        para invitarlo automáticamente.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCalendarSettings();
                      }}
                      className="px-2 py-1 bg-white dark:bg-[#132336] border border-amber-300 dark:border-amber-700 rounded text-[10px] font-semibold text-[#0A2239] dark:text-[#F3F4F6] whitespace-nowrap shrink-0"
                    >
                      Configurar
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {CALENDAR_RESPONSIBLE_META.map((meta) => {
                    const email = (calendarConfig.responsibles[meta.member] || '')
                      .trim()
                      .toLowerCase();
                    const hasEmail = isValidEmailAddress(email);
                    const checked = selectedMembers.includes(meta.member);
                    const isSuggested = participantSuggestion.suggestedMembers.includes(
                      meta.member
                    );

                    return (
                      <button
                        key={meta.member}
                        type="button"
                        disabled={!hasEmail}
                        onClick={() => handleToggleMember(meta.member)}
                        className={`text-left px-2.5 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                          !hasEmail
                            ? 'bg-neutral-50 dark:bg-[#132336]/50 border-neutral-200/80 dark:border-[#1F344D]/70 opacity-75 cursor-not-allowed'
                            : checked
                            ? 'bg-[#0A2239] dark:bg-[#19304A] border-[#0A2239] dark:border-[#486B94] text-white'
                            : 'bg-white dark:bg-[#132336] border-neutral-200 dark:border-[#1F344D] text-[#0A2239] dark:text-[#F3F4F6] hover:border-[#0A2239] dark:hover:border-neutral-400'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate flex items-center gap-1">
                            <span>{meta.name}</span>
                            <span
                              className={`text-[10px] font-normal ${
                                checked
                                  ? 'text-neutral-300'
                                  : 'text-neutral-500 dark:text-neutral-400'
                              }`}
                            >
                              · {meta.area}
                            </span>
                          </div>
                          <div
                            className={`text-[10px] font-mono truncate mt-0.5 ${
                              !hasEmail
                                ? isSuggested
                                  ? 'text-[#D97706] dark:text-amber-400 font-sans font-semibold'
                                  : 'text-neutral-400 font-sans'
                                : checked
                                ? 'text-emerald-300'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {hasEmail ? email : 'Sin correo configurado'}
                          </div>
                        </div>
                        {checked && <Check className="w-3.5 h-3.5 shrink-0 text-[#10B981]" />}
                      </button>
                    );
                  })}
                </div>

                {/* Optional manual guest email */}
                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Mail className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        value={extraEmailInput}
                        onChange={(e) => {
                          setExtraEmailInput(e.target.value);
                          if (extraEmailError) setExtraEmailError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddExtraEmail();
                          }
                        }}
                        placeholder="Invitar otro correo (opcional)..."
                        className="w-full pl-8 pr-2.5 py-1.5 bg-white dark:bg-[#132336] border border-neutral-300 dark:border-[#29415F] rounded-lg text-xs font-mono text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleAddExtraEmail}
                      className="px-2.5 py-1.5 bg-white dark:bg-[#132336] border border-neutral-300 dark:border-[#29415F] hover:border-[#0A2239] text-[#0A2239] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Agregar</span>
                    </button>
                  </div>

                  {extraEmailError && (
                    <p className="text-[11px] text-[#DC2626] dark:text-red-400 font-medium">
                      {extraEmailError}
                    </p>
                  )}

                  {extraEmails.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {extraEmails.map((em) => (
                        <span
                          key={em}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white dark:bg-[#132336] border border-neutral-200 dark:border-[#1F344D] text-[11px] font-mono text-[#0A2239] dark:text-[#F3F4F6]"
                        >
                          <span>{em}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveExtraEmail(em)}
                            aria-label={`Quitar ${em}`}
                            className="text-neutral-400 hover:text-[#DC2626]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {resolvedAttendees.length > 0 && (
                  <p className="text-[11px] text-[#008053] dark:text-[#10B981] font-medium">
                    Se {isEditingExisting ? 'actualizará' : 'creará'} un único evento y Google Calendar enviará invitaciones por correo a los {resolvedAttendees.length} participante{resolvedAttendees.length === 1 ? '' : 's'}.
                  </p>
                )}
              </div>

              {/* Reminder */}
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Recordatorio
                </label>
                <select
                  value={reminderMinutes}
                  onChange={(e) => setReminderMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] bg-white dark:bg-[#132336] rounded-lg text-xs text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300"
                >
                  {REMINDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Description */}
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Descripción del evento
                </label>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 dark:border-[#29415F] bg-white dark:bg-[#132336] rounded-lg text-xs text-[#0A2239] dark:text-[#F3F4F6] focus:outline-none focus:border-[#0A2239] dark:focus:border-neutral-300 resize-y"
                />
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-between gap-2 pt-3 border-t border-neutral-200 dark:border-[#1F344D]">
                {existingLink?.syncStatus === 'error' ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleUnlinkOnly}
                    className="text-xs font-medium text-neutral-500 hover:text-[#DC2626] inline-flex items-center gap-1"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>Descartar error</span>
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      if (isEditingExisting) {
                        setErrorMessage(null);
                        setExternalEventGone(false);
                        setMode('view');
                      } else {
                        onClose();
                      }
                    }}
                    className="px-4 py-2 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#0A2239] dark:hover:text-white disabled:opacity-50 rounded-lg"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !hasCalendarId || !isGoogleConnected}
                    className="px-4 py-2 bg-[#008053] hover:bg-[#006843] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>
                          {isEditingExisting
                            ? 'Actualizando evento...'
                            : 'Enviando a Google Calendar...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Calendar className="w-3.5 h-3.5" />
                        <span>
                          {isEditingExisting
                            ? 'Guardar cambios en Calendar'
                            : existingLink?.syncStatus === 'error'
                            ? 'Reintentar calendarización'
                            : 'Agregar a Google Calendar'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
