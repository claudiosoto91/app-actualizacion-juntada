import type { TeamMember } from './index';

export type CalendarConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'expired'
  | 'error';

export const BONUS_TICKET_TIMEZONE = 'America/Argentina/Tucuman';

export type InstitutionalCalendarKey =
  | 'empresas'
  | 'cobranzas'
  | 'marketing'
  | 'compartidas';

export interface InstitutionalCalendarMeta {
  key: InstitutionalCalendarKey;
  defaultSummary: string;
  areaLabel: string;
  description: string;
  expectedMembers: TeamMember[];
}

export const INSTITUTIONAL_CALENDAR_META: readonly InstitutionalCalendarMeta[] = [
  {
    key: 'empresas',
    defaultSummary: 'Bonus Ticket | Empresas',
    areaLabel: 'Empresas',
    description:
      'Agenda operativa del área de Empresas (Miguel) con supervisión del Área Maestra (Ramiro).',
    expectedMembers: ['Ramiro', 'Miguel'],
  },
  {
    key: 'cobranzas',
    defaultSummary: 'Bonus Ticket | Cobranzas',
    areaLabel: 'Cobranzas',
    description:
      'Agenda operativa del área de Cobranzas (Nahuel) con supervisión del Área Maestra (Ramiro).',
    expectedMembers: ['Ramiro', 'Nahuel'],
  },
  {
    key: 'marketing',
    defaultSummary: 'Bonus Ticket | Marketing',
    areaLabel: 'Marketing',
    description:
      'Agenda operativa del área de Marketing (Claudio) con supervisión del Área Maestra (Ramiro).',
    expectedMembers: ['Ramiro', 'Marketing'],
  },
  {
    key: 'compartidas',
    defaultSummary: 'Bonus Ticket | Compartidas',
    areaLabel: 'Compartidas',
    description:
      'Actividades transversales, reuniones de equipo y tareas compartidas entre áreas de Bonus Ticket.',
    expectedMembers: ['Ramiro', 'Miguel', 'Nahuel', 'Marketing'],
  },
] as const;

export interface CalendarResponsibleMeta {
  member: TeamMember;
  name: string;
  area: string;
  roleSummary: string;
}

export const CALENDAR_RESPONSIBLE_META: readonly CalendarResponsibleMeta[] = [
  {
    member: 'Ramiro',
    name: 'Ramiro',
    area: 'Área Maestra',
    roleSummary: 'Supervisión general · Acceso a los 4 calendarios institucionales',
  },
  {
    member: 'Miguel',
    name: 'Miguel',
    area: 'Empresas',
    roleSummary: 'Acceso a Bonus Ticket | Empresas y Bonus Ticket | Compartidas',
  },
  {
    member: 'Nahuel',
    name: 'Nahuel',
    area: 'Cobranzas',
    roleSummary: 'Acceso a Bonus Ticket | Cobranzas y Bonus Ticket | Compartidas',
  },
  {
    member: 'Marketing',
    name: 'Claudio',
    area: 'Marketing',
    roleSummary: 'Acceso a Bonus Ticket | Marketing y Bonus Ticket | Compartidas',
  },
] as const;

export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  description?: string;
  primary: boolean;
  accessRole: 'owner' | 'writer' | 'reader' | 'freeBusyReader' | string;
  timeZone?: string;
  backgroundColor?: string;
}

export interface CalendarConnectionCheckResult {
  connected: boolean;
  email: string;
  verifiedEmail?: boolean;
  calendars: GoogleCalendarSummary[];
  checkedAt: string;
}

export interface CalendarAuthSnapshot {
  status: CalendarConnectionStatus;
  email: string | null;
  displayName: string | null;
  hasToken: boolean;
  lastVerifiedAt: string | null;
  error: string | null;
}

export interface InstitutionalCalendarBinding {
  calendarId: string;
  summary: string;
  timeZone: string;
  verifiedAt?: string;
}

export interface GoogleCalendarConfig {
  timeZone: string;
  connectedAccountEmail: string;
  responsibles: Record<TeamMember, string>;
  calendars: Record<InstitutionalCalendarKey, InstitutionalCalendarBinding>;
  updatedAt: string;
}

export interface GoogleCalendarAclRule {
  id: string;
  role: 'owner' | 'writer' | 'reader' | 'freeBusyReader' | 'none' | string;
  scopeType: string;
  scopeValue: string;
}

export interface CalendarAclInspectionItem {
  ok: boolean;
  rules: GoogleCalendarAclRule[];
  error?: string;
}

export interface CalendarAclInspectionResult {
  accountEmail: string;
  calendarsAcl: Record<string, CalendarAclInspectionItem>;
  checkedAt: string;
}

export type MemberCalendarAccessState =
  | 'no_email'
  | 'calendar_unlinked'
  | 'pending_verification'
  | 'saved_no_access'
  | 'access_verified';

export function createDefaultCalendarConfig(): GoogleCalendarConfig {
  return {
    timeZone: BONUS_TICKET_TIMEZONE,
    connectedAccountEmail: '',
    responsibles: {
      Ramiro: '',
      Miguel: '',
      Nahuel: '',
      Marketing: '',
    },
    calendars: {
      empresas: {
        calendarId: '',
        summary: 'Bonus Ticket | Empresas',
        timeZone: BONUS_TICKET_TIMEZONE,
      },
      cobranzas: {
        calendarId: '',
        summary: 'Bonus Ticket | Cobranzas',
        timeZone: BONUS_TICKET_TIMEZONE,
      },
      marketing: {
        calendarId: '',
        summary: 'Bonus Ticket | Marketing',
        timeZone: BONUS_TICKET_TIMEZONE,
      },
      compartidas: {
        calendarId: '',
        summary: 'Bonus Ticket | Compartidas',
        timeZone: BONUS_TICKET_TIMEZONE,
      },
    },
    updatedAt: '',
  };
}

export function normalizeCalendarConfig(
  raw?: Partial<GoogleCalendarConfig> | null
): GoogleCalendarConfig {
  const base = createDefaultCalendarConfig();
  if (!raw || typeof raw !== 'object') return base;

  const rawResp: Partial<Record<TeamMember, string>> =
    raw.responsibles && typeof raw.responsibles === 'object' ? raw.responsibles : {};
  const rawCals: Partial<
    Record<InstitutionalCalendarKey, Partial<InstitutionalCalendarBinding>>
  > = raw.calendars && typeof raw.calendars === 'object' ? raw.calendars : {};

  const normalizeBinding = (
    key: InstitutionalCalendarKey
  ): InstitutionalCalendarBinding => {
    const incoming = rawCals[key];
    const fallback = base.calendars[key];
    if (!incoming || typeof incoming !== 'object') return fallback;
    return {
      calendarId: String(incoming.calendarId ?? '').trim().slice(0, 260),
      summary: String(incoming.summary ?? fallback.summary).trim().slice(0, 160) || fallback.summary,
      timeZone: String(incoming.timeZone ?? BONUS_TICKET_TIMEZONE).trim().slice(0, 80) || BONUS_TICKET_TIMEZONE,
      verifiedAt: incoming.verifiedAt ? String(incoming.verifiedAt).slice(0, 40) : '',
    };
  };

  return {
    timeZone: String(raw.timeZone ?? BONUS_TICKET_TIMEZONE).trim().slice(0, 80) || BONUS_TICKET_TIMEZONE,
    connectedAccountEmail: String(raw.connectedAccountEmail ?? '').trim().slice(0, 160),
    responsibles: {
      Ramiro: String(rawResp.Ramiro ?? '').trim().toLowerCase().slice(0, 160),
      Miguel: String(rawResp.Miguel ?? '').trim().toLowerCase().slice(0, 160),
      Nahuel: String(rawResp.Nahuel ?? '').trim().toLowerCase().slice(0, 160),
      Marketing: String(rawResp.Marketing ?? '').trim().toLowerCase().slice(0, 160),
    },
    calendars: {
      empresas: normalizeBinding('empresas'),
      cobranzas: normalizeBinding('cobranzas'),
      marketing: normalizeBinding('marketing'),
      compartidas: normalizeBinding('compartidas'),
    },
    updatedAt: String(raw.updatedAt ?? '').slice(0, 40),
  };
}

export function isValidEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export type CalendarSyncStatus = 'synced' | 'error';

export interface TaskCalendarLink {
  id: string; // matches planTaskId
  planTaskId: string;
  googleEventId: string;
  calendarId: string;
  calendarKey: InstitutionalCalendarKey;
  calendarSummary: string;
  eventTitle: string;
  eventDescription: string;
  startIso: string;
  endIso: string;
  allDay: boolean;
  timeZone: string;
  htmlLink: string;
  attendees: string[];
  reminderMinutes: number;
  syncStatus: CalendarSyncStatus;
  lastError?: string;
  lastSyncedAt: string;
}

export interface CreateCalendarEventPayload {
  planTaskId: string;
  calendarId: string;
  calendarKey: InstitutionalCalendarKey;
  summary: string;
  description: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  allDay: boolean;
  timeZone: string;
  reminderMinutes: number;
  attendees?: string[];
}

export interface CreateCalendarEventResponse {
  event: {
    id: string;
    htmlLink: string;
    summary: string;
    startIso: string;
    endIso: string;
    allDay: boolean;
    timeZone: string;
    calendarId?: string;
  };
  reused: boolean;
}

export interface UpdateCalendarEventPayload {
  eventId: string;
  planTaskId: string;
  calendarId: string;
  targetCalendarId?: string;
  calendarKey: InstitutionalCalendarKey;
  summary: string;
  description: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  allDay: boolean;
  timeZone: string;
  reminderMinutes: number;
  attendees: string[];
  hadPreviousAttendees?: boolean;
}

export interface UpdateCalendarEventResponse {
  event: {
    id: string;
    htmlLink: string;
    summary: string;
    startIso: string;
    endIso: string;
    allDay: boolean;
    timeZone: string;
    calendarId: string;
  };
  moved: boolean;
}

export interface DeleteCalendarEventPayload {
  eventId: string;
  calendarId: string;
  notifyAttendees?: boolean;
}

export interface DeleteCalendarEventResponse {
  deleted: boolean;
  alreadyGone?: boolean;
}

export function suggestInstitutionalCalendarKey(
  sectores: string[],
  activeMember: TeamMember
): InstitutionalCalendarKey {
  const areaMatches: InstitutionalCalendarKey[] = [];
  if (sectores.includes('Empresas')) areaMatches.push('empresas');
  if (sectores.includes('Cobranzas')) areaMatches.push('cobranzas');
  if (sectores.includes('Marketing')) areaMatches.push('marketing');

  // Whole-team activities (all 3 operational areas or explicitly General) -> Compartidas
  if (sectores.includes('General') || areaMatches.length === 3) {
    return 'compartidas';
  }
  // Single area -> that area's calendar
  if (areaMatches.length === 1) {
    return areaMatches[0];
  }
  // Two specific areas -> keep on active member's matching area calendar (or first area)
  // and share via attendees so Compartidas stays reserved for whole-team activities
  if (areaMatches.length === 2) {
    if (activeMember === 'Miguel' && areaMatches.includes('empresas')) return 'empresas';
    if (activeMember === 'Nahuel' && areaMatches.includes('cobranzas')) return 'cobranzas';
    if (activeMember === 'Marketing' && areaMatches.includes('marketing')) return 'marketing';
    return areaMatches[0];
  }
  // Comercios or unlabeled -> default to active member's area if specific, otherwise Compartidas
  if (activeMember === 'Miguel') return 'empresas';
  if (activeMember === 'Nahuel') return 'cobranzas';
  if (activeMember === 'Marketing') return 'marketing';
  return 'compartidas';
}

export interface SuggestedParticipantsResult {
  suggestedMembers: TeamMember[];
  isSharedAcrossAreas: boolean;
  requiresManualSelection: boolean;
}

export function suggestParticipantsForTask(
  sectores: string[],
  calendarKey: InstitutionalCalendarKey
): SuggestedParticipantsResult {
  const mapped: TeamMember[] = [];
  if (sectores.includes('Empresas')) mapped.push('Miguel');
  if (sectores.includes('Cobranzas')) mapped.push('Nahuel');
  if (sectores.includes('Marketing')) mapped.push('Marketing');

  // Whole-team ("General") or all 3 operational areas
  if (sectores.includes('General') || mapped.length === 3) {
    return {
      suggestedMembers: ['Ramiro', 'Miguel', 'Nahuel', 'Marketing'],
      isSharedAcrossAreas: true,
      requiresManualSelection: false,
    };
  }

  // Two operational areas -> shared specifically between those responsibles
  if (mapped.length === 2) {
    return {
      suggestedMembers: mapped,
      isSharedAcrossAreas: true,
      requiresManualSelection: false,
    };
  }

  // Single operational area -> if scheduled on a different area's calendar, suggest that responsible
  if (mapped.length === 1) {
    const calendarOwner: TeamMember | null =
      calendarKey === 'empresas'
        ? 'Miguel'
        : calendarKey === 'cobranzas'
        ? 'Nahuel'
        : calendarKey === 'marketing'
        ? 'Marketing'
        : null;
    if (calendarOwner && calendarOwner !== mapped[0]) {
      return {
        suggestedMembers: [mapped[0]],
        isSharedAcrossAreas: true,
        requiresManualSelection: false,
      };
    }
    return {
      suggestedMembers: [],
      isSharedAcrossAreas: false,
      requiresManualSelection: false,
    };
  }

  // Comercios or unlabeled -> manual participant selection
  return {
    suggestedMembers: [],
    isSharedAcrossAreas: false,
    requiresManualSelection: true,
  };
}

export function normalizeTaskCalendarLink(
  raw: Partial<TaskCalendarLink> | null | undefined
): TaskCalendarLink | null {
  if (!raw || typeof raw !== 'object') return null;
  const planTaskId = String(raw.planTaskId || raw.id || '').trim().slice(0, 128);
  if (!planTaskId) return null;

  const allowedKeys: readonly InstitutionalCalendarKey[] = [
    'empresas',
    'cobranzas',
    'marketing',
    'compartidas',
  ];
  const calendarKey: InstitutionalCalendarKey =
    raw.calendarKey && allowedKeys.includes(raw.calendarKey)
      ? raw.calendarKey
      : 'compartidas';

  const attendees = Array.isArray(raw.attendees)
    ? Array.from(
        new Set(
          raw.attendees
            .filter((e): e is string => typeof e === 'string')
            .map((e) => e.trim().toLowerCase().slice(0, 160))
            .filter((e) => isValidEmailAddress(e))
        )
      ).slice(0, 10)
    : [];

  return {
    id: planTaskId,
    planTaskId,
    googleEventId: String(raw.googleEventId || '').trim().slice(0, 260),
    calendarId: String(raw.calendarId || '').trim().slice(0, 260),
    calendarKey,
    calendarSummary: String(raw.calendarSummary || '').trim().slice(0, 160),
    eventTitle: String(raw.eventTitle || '').trim().slice(0, 200),
    eventDescription: String(raw.eventDescription || '').slice(0, 2000),
    startIso: String(raw.startIso || '').trim().slice(0, 40),
    endIso: String(raw.endIso || '').trim().slice(0, 40),
    allDay: Boolean(raw.allDay),
    timeZone: String(raw.timeZone || BONUS_TICKET_TIMEZONE).trim().slice(0, 80) || BONUS_TICKET_TIMEZONE,
    htmlLink: String(raw.htmlLink || '').trim().slice(0, 500),
    attendees,
    reminderMinutes: Number.isFinite(Number(raw.reminderMinutes))
      ? Math.max(-1, Math.min(40320, Math.round(Number(raw.reminderMinutes))))
      : 30,
    syncStatus: raw.syncStatus === 'error' ? 'error' : 'synced',
    lastError: raw.lastError ? String(raw.lastError).slice(0, 500) : '',
    lastSyncedAt: String(raw.lastSyncedAt || '').trim().slice(0, 40),
  };
}

