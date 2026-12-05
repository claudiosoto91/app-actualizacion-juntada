import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  BONUS_TICKET_TIMEZONE,
  isValidEmailAddress,
  type CalendarAclInspectionItem,
  type CalendarAclInspectionResult,
  type CalendarAuthSnapshot,
  type CalendarConnectionCheckResult,
  type CalendarConnectionStatus,
  type CreateCalendarEventPayload,
  type CreateCalendarEventResponse,
  type DeleteCalendarEventPayload,
  type DeleteCalendarEventResponse,
  type GoogleCalendarAclRule,
  type GoogleCalendarSummary,
  type UpdateCalendarEventPayload,
  type UpdateCalendarEventResponse,
} from '../types/calendar';

export class CalendarApiError extends Error {
  code?: string;
  status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'CalendarApiError';
    this.code = code;
    this.status = status;
  }
}

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.calendars',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.acls',
  'https://www.googleapis.com/auth/userinfo.email',
] as const;

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_APP_NAME = 'bonus-ticket-calendar-oauth';

// Dedicated secondary Firebase App instance so Google Calendar OAuth stays
// strictly independent from Bonus Ticket's existing Firestore auth session.
function getCalendarFirebaseApp(): FirebaseApp {
  const existing = getApps().find((a) => a.name === CALENDAR_APP_NAME);
  return existing ?? initializeApp(firebaseConfig, CALENDAR_APP_NAME);
}

const calendarAuth: Auth = getAuth(getCalendarFirebaseApp());

function createCalendarProvider(forceConsent = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  GOOGLE_CALENDAR_SCOPES.forEach((scope) => {
    provider.addScope(scope);
  });
  provider.setCustomParameters({
    prompt: forceConsent ? 'consent select_account' : 'select_account',
  });
  return provider;
}

// OAuth access token is cached strictly in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let isSigningIn = false;

let snapshot: CalendarAuthSnapshot = {
  status: 'disconnected',
  email: null,
  displayName: null,
  hasToken: false,
  lastVerifiedAt: null,
  error: null,
};

type Listener = (next: CalendarAuthSnapshot) => void;
const listeners = new Set<Listener>();

function updateSnapshot(patch: Partial<CalendarAuthSnapshot>): CalendarAuthSnapshot {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((fn) => fn(snapshot));
  return snapshot;
}

// Keep memory token synchronized with Firebase Auth state on the isolated app
onAuthStateChanged(calendarAuth, (user: User | null) => {
  if (user) {
    if (cachedAccessToken) {
      updateSnapshot({
        status: 'connected',
        email: user.email ?? snapshot.email,
        displayName: user.displayName ?? snapshot.displayName,
        hasToken: true,
        error: null,
      });
    } else if (!isSigningIn) {
      // Browser reloaded: Firebase remembers the account, but the in-memory OAuth token
      // must be refreshed explicitly via reconnect.
      updateSnapshot({
        status: 'expired',
        email: user.email ?? null,
        displayName: user.displayName ?? null,
        hasToken: false,
      });
    }
  } else {
    cachedAccessToken = null;
    updateSnapshot({
      status: 'disconnected',
      email: null,
      displayName: null,
      hasToken: false,
      lastVerifiedAt: null,
    });
  }
});

export function getCalendarAuthSnapshot(): CalendarAuthSnapshot {
  return snapshot;
}

export function subscribeCalendarAuth(listener: Listener): () => void {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

export function getCalendarAccessToken(): string | null {
  return cachedAccessToken;
}

export function markCalendarTokenExpired(reason?: string): void {
  cachedAccessToken = null;
  updateSnapshot({
    status: 'expired',
    hasToken: false,
    error:
      reason ||
      'La sesión de autorización con Google Calendar expiró. Reconectá la cuenta para continuar.',
  });
}

function requireAccessToken(): string {
  const token = cachedAccessToken;
  if (!token) {
    markCalendarTokenExpired(
      'No hay una sesión activa de Google Calendar en este navegador. Conectá o reconectá la cuenta.'
    );
    throw new CalendarApiError(
      'No hay una sesión activa de Google Calendar en este navegador. Conectá o reconectá la cuenta.',
      'GOOGLE_TOKEN_EXPIRED',
      401
    );
  }
  return token;
}

function addOneDayYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

async function extractGoogleErrorMessage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
  };
  if (typeof body.error === 'string' && body.error) return body.error;
  if (body.error && typeof body.error === 'object' && body.error.message) {
    return body.error.message;
  }
  return '';
}

function formatPopupError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Se cerró la ventana de autorización antes de completar la conexión.';
  }
  if (code === 'auth/popup-blocked') {
    return 'El navegador bloqueó la ventana emergente de Google. Permití popups para este sitio e intentá nuevamente.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Este dominio no está autorizado en la configuración de Google/Firebase.';
  }
  return err instanceof Error
    ? err.message
    : 'No se pudo completar la autorización con Google Calendar.';
}

export async function connectGoogleCalendar(options?: {
  forceConsent?: boolean;
}): Promise<{ email: string; accessToken: string }> {
  isSigningIn = true;
  updateSnapshot({
    status: 'connecting',
    error: null,
  });

  try {
    const provider = createCalendarProvider(Boolean(options?.forceConsent));
    const result = await signInWithPopup(calendarAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;

    if (!accessToken) {
      throw new Error(
        'Google no devolvió un token de acceso para Google Calendar. Intentá reconectar y aceptar los permisos solicitados.'
      );
    }

    cachedAccessToken = accessToken;
    const email = result.user.email || '';

    updateSnapshot({
      status: 'connected',
      email: email || null,
      displayName: result.user.displayName || null,
      hasToken: true,
      error: null,
    });

    return { email, accessToken };
  } catch (err: unknown) {
    const message = formatPopupError(err);
    const nextStatus: CalendarConnectionStatus = snapshot.email ? 'expired' : 'error';
    updateSnapshot({
      status: nextStatus,
      hasToken: Boolean(cachedAccessToken),
      error: message,
    });
    throw new Error(message);
  } finally {
    isSigningIn = false;
  }
}

export async function disconnectGoogleCalendar(): Promise<void> {
  cachedAccessToken = null;
  try {
    await signOut(calendarAuth);
  } finally {
    updateSnapshot({
      status: 'disconnected',
      email: null,
      displayName: null,
      hasToken: false,
      lastVerifiedAt: null,
      error: null,
    });
  }
}

export async function verifyGoogleCalendarConnection(
  _areaAuthToken?: string
): Promise<CalendarConnectionCheckResult> {
  const accessToken = requireAccessToken();

  let userInfoRes: Response | null = null;
  let calListRes: Response;
  try {
    const [uiRes, clRes] = await Promise.all([
      fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => null),
      fetch(`${CALENDAR_API_BASE}/users/me/calendarList?minAccessRole=reader&maxResults=50`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    ]);
    userInfoRes = uiRes;
    calListRes = clRes;
  } catch {
    const msg = 'No se pudo establecer comunicación con Google Calendar API. Verificá tu conexión.';
    updateSnapshot({ status: 'error', error: msg });
    throw new CalendarApiError(msg, 'NETWORK_ERROR', 0);
  }

  if (calListRes.status === 401) {
    const msg =
      'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta para renovar permisos.';
    markCalendarTokenExpired(msg);
    throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
  }

  if (calListRes.status === 403) {
    const detail = (await extractGoogleErrorMessage(calListRes)) || 'Permisos insuficientes en Google Calendar API.';
    const msg = `Google Calendar rechazó el acceso (${detail}). Verificá haber aceptado todos los permisos al conectar.`;
    updateSnapshot({ status: 'error', error: msg });
    throw new CalendarApiError(msg, 'FORBIDDEN', 403);
  }

  if (!calListRes.ok) {
    const detail = await extractGoogleErrorMessage(calListRes);
    const msg =
      detail ||
      `Google Calendar devolvió un error inesperado (HTTP ${calListRes.status}). Intentá nuevamente.`;
    updateSnapshot({ status: 'error', error: msg });
    throw new CalendarApiError(msg, 'API_ERROR', calListRes.status);
  }

  const userInfo =
    userInfoRes && userInfoRes.ok
      ? ((await userInfoRes.json().catch(() => ({}))) as {
          email?: string;
          verified_email?: boolean;
        })
      : {};

  const calList = (await calListRes.json().catch(() => ({}))) as {
    items?: Array<{
      id?: string;
      summary?: string;
      description?: string;
      primary?: boolean;
      accessRole?: string;
      timeZone?: string;
      backgroundColor?: string;
    }>;
  };

  const calendars: GoogleCalendarSummary[] = (Array.isArray(calList.items) ? calList.items : [])
    .filter((item) => typeof item.id === 'string' && item.id.length > 0)
    .map((item) => ({
      id: String(item.id),
      summary: String(item.summary || item.id),
      description: item.description ? String(item.description) : undefined,
      primary: Boolean(item.primary),
      accessRole: String(item.accessRole || 'reader'),
      timeZone: item.timeZone ? String(item.timeZone) : undefined,
      backgroundColor: item.backgroundColor ? String(item.backgroundColor) : undefined,
    }));

  const primaryCal = calendars.find((c) => c.primary);
  const email = String(userInfo.email || snapshot.email || primaryCal?.id || '');
  const checkedAt = new Date().toISOString();

  const verified: CalendarConnectionCheckResult = {
    connected: true,
    email,
    verifiedEmail: Boolean(userInfo.verified_email),
    calendars,
    checkedAt,
  };

  updateSnapshot({
    status: 'connected',
    email: verified.email || snapshot.email,
    hasToken: true,
    lastVerifiedAt: checkedAt,
    error: null,
  });

  return verified;
}

export async function createInstitutionalGoogleCalendar(
  _areaAuthToken: string,
  params: { summary: string; description: string; timeZone?: string }
): Promise<GoogleCalendarSummary> {
  const accessToken = requireAccessToken();
  const summary = params.summary.trim().slice(0, 160);
  const description = params.description.trim().slice(0, 500);
  const timeZone = (params.timeZone || BONUS_TICKET_TIMEZONE).trim().slice(0, 80);

  if (!summary) {
    throw new CalendarApiError('El nombre del calendario es obligatorio.', 'BAD_REQUEST', 400);
  }

  const createRes = await fetch(`${CALENDAR_API_BASE}/calendars`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ summary, description, timeZone }),
  });

  if (createRes.status === 401) {
    const msg =
      'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
    markCalendarTokenExpired(msg);
    throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
  }

  if (createRes.status === 403) {
    const detail = (await extractGoogleErrorMessage(createRes)) || 'permisos insuficientes';
    throw new CalendarApiError(
      `Google Calendar no permitió crear el calendario (${detail}). Reconectá aceptando todos los permisos.`,
      'FORBIDDEN',
      403
    );
  }

  if (!createRes.ok) {
    const detail = await extractGoogleErrorMessage(createRes);
    throw new CalendarApiError(
      detail || `No se pudo crear el calendario en Google Calendar (HTTP ${createRes.status}).`,
      'API_ERROR',
      createRes.status
    );
  }

  const created = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    summary?: string;
    description?: string;
    timeZone?: string;
  };

  if (!created.id) {
    throw new CalendarApiError(
      'Google Calendar no devolvió el identificador del calendario creado.',
      'API_ERROR',
      502
    );
  }

  return {
    id: String(created.id),
    summary: String(created.summary || summary),
    description: created.description ? String(created.description) : description,
    primary: false,
    accessRole: 'owner',
    timeZone: String(created.timeZone || timeZone),
  };
}

export async function inspectGoogleCalendarsAcl(
  _areaAuthToken: string,
  calendarIds: string[]
): Promise<CalendarAclInspectionResult> {
  const accessToken = requireAccessToken();
  const uniqueIds = Array.from(
    new Set(calendarIds.map((id) => id.trim().slice(0, 260)).filter(Boolean))
  ).slice(0, 10);

  let accountEmail = (snapshot.email || '').trim().toLowerCase();
  if (!accountEmail) {
    const uiRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => null);
    if (uiRes && uiRes.ok) {
      const ui = (await uiRes.json().catch(() => ({}))) as { email?: string };
      accountEmail = String(ui.email || '').trim().toLowerCase();
    }
  }

  const calendarsAcl: Record<string, CalendarAclInspectionItem> = {};

  for (const calId of uniqueIds) {
    const aclRes = await fetch(
      `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(calId)}/acl?maxResults=100`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (aclRes.status === 401) {
      const msg =
        'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
      markCalendarTokenExpired(msg);
      throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
    }

    if (aclRes.status === 403) {
      calendarsAcl[calId] = {
        ok: false,
        rules: [],
        error:
          'Solo el propietario del calendario puede consultar la lista de permisos compartidos (ACL).',
      };
      continue;
    }

    if (aclRes.status === 404) {
      calendarsAcl[calId] = {
        ok: false,
        rules: [],
        error: 'El calendario asociado no se encontró en esta cuenta de Google Calendar.',
      };
      continue;
    }

    if (!aclRes.ok) {
      calendarsAcl[calId] = {
        ok: false,
        rules: [],
        error: `No se pudieron leer los permisos de este calendario (HTTP ${aclRes.status}).`,
      };
      continue;
    }

    const aclData = (await aclRes.json().catch(() => ({}))) as {
      items?: Array<{
        id?: string;
        role?: string;
        scope?: { type?: string; value?: string };
      }>;
    };

    const rules: GoogleCalendarAclRule[] = (Array.isArray(aclData.items) ? aclData.items : [])
      .filter((item) => item && typeof item.role === 'string')
      .map((item) => ({
        id: String(item.id || ''),
        role: String(item.role || 'reader'),
        scopeType: String(item.scope?.type || ''),
        scopeValue: String(item.scope?.value || '').trim().toLowerCase(),
      }));

    calendarsAcl[calId] = { ok: true, rules };
  }

  return {
    accountEmail,
    calendarsAcl,
    checkedAt: new Date().toISOString(),
  };
}

export async function grantGoogleCalendarAcl(
  _areaAuthToken: string,
  params: { calendarId: string; email: string; role: 'writer' | 'reader' }
): Promise<GoogleCalendarAclRule> {
  const accessToken = requireAccessToken();
  const calendarId = params.calendarId.trim().slice(0, 260);
  const email = params.email.trim().toLowerCase().slice(0, 160);
  const role: 'writer' | 'reader' = params.role === 'reader' ? 'reader' : 'writer';

  if (!calendarId || !isValidEmailAddress(email)) {
    throw new CalendarApiError(
      'Indicá un calendario y un correo electrónico válido para compartir.',
      'BAD_REQUEST',
      400
    );
  }

  const grantRes = await fetch(
    `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/acl?sendNotifications=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role,
        scope: {
          type: 'user',
          value: email,
        },
      }),
    }
  );

  if (grantRes.status === 401) {
    const msg =
      'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
    markCalendarTokenExpired(msg);
    throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
  }

  if (grantRes.status === 403) {
    const detail = (await extractGoogleErrorMessage(grantRes)) || 'acceso denegado';
    throw new CalendarApiError(
      `No tenés permisos de propietario sobre este calendario para compartirlo (${detail}).`,
      'FORBIDDEN',
      403
    );
  }

  if (grantRes.status === 404) {
    throw new CalendarApiError(
      'El calendario seleccionado no existe o ya no está disponible en Google Calendar.',
      'NOT_FOUND',
      404
    );
  }

  if (!grantRes.ok) {
    const detail = await extractGoogleErrorMessage(grantRes);
    throw new CalendarApiError(
      detail || `No se pudo compartir el calendario en Google Calendar (HTTP ${grantRes.status}).`,
      'API_ERROR',
      grantRes.status
    );
  }

  const createdRule = (await grantRes.json().catch(() => ({}))) as {
    id?: string;
    role?: string;
    scope?: { type?: string; value?: string };
  };

  return {
    id: String(createdRule.id || `user:${email}`),
    role: String(createdRule.role || role),
    scopeType: String(createdRule.scope?.type || 'user'),
    scopeValue: String(createdRule.scope?.value || email).trim().toLowerCase(),
  };
}

export async function createGoogleCalendarEvent(
  _areaAuthToken: string,
  payload: CreateCalendarEventPayload
): Promise<CreateCalendarEventResponse> {
  const accessToken = requireAccessToken();

  const planTaskId = payload.planTaskId.trim().slice(0, 128);
  const calendarId = payload.calendarId.trim().slice(0, 260);
  const summary = payload.summary.trim().slice(0, 200);
  const description = payload.description.trim().slice(0, 2000);
  const date = payload.date.trim();
  const startTime = payload.startTime.trim() || '09:00';
  const endTime = payload.endTime.trim() || '10:00';
  const allDay = Boolean(payload.allDay);
  const timeZone = (payload.timeZone || BONUS_TICKET_TIMEZONE).trim().slice(0, 80);
  const reminderMinutes = Number.isFinite(Number(payload.reminderMinutes))
    ? Math.max(-1, Math.min(40320, Math.round(Number(payload.reminderMinutes))))
    : 30;
  const attendees = Array.from(
    new Set(
      (payload.attendees || [])
        .map((a) => a.trim().toLowerCase().slice(0, 160))
        .filter((a) => isValidEmailAddress(a))
    )
  ).slice(0, 10);

  if (!planTaskId || !calendarId || !summary || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new CalendarApiError('Faltan datos obligatorios para crear el evento.', 'BAD_REQUEST', 400);
  }
  if (!allDay && endTime <= startTime) {
    throw new CalendarApiError(
      'La hora de finalización debe ser posterior a la hora de inicio.',
      'BAD_REQUEST',
      400
    );
  }

  // Anti-duplication lookup by extendedProperties.private.bonusTicketTaskId
  const lookupUrl = `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(
    calendarId
  )}/events?privateExtendedProperty=${encodeURIComponent(
    `bonusTicketTaskId=${planTaskId}`
  )}&showDeleted=false&maxResults=1`;

  const lookupRes = await fetch(lookupUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (lookupRes.status === 401) {
    const msg =
      'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
    markCalendarTokenExpired(msg);
    throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
  }

  if (lookupRes.ok) {
    const lookupData = (await lookupRes.json().catch(() => ({}))) as {
      items?: Array<{
        id?: string;
        status?: string;
        htmlLink?: string;
        summary?: string;
        start?: { date?: string; dateTime?: string; timeZone?: string };
        end?: { date?: string; dateTime?: string; timeZone?: string };
      }>;
    };
    const existingEvent = (lookupData.items || []).find(
      (ev) => ev.id && ev.status !== 'cancelled'
    );
    if (existingEvent && existingEvent.id) {
      const existingAllDay = Boolean(existingEvent.start?.date && !existingEvent.start?.dateTime);
      return {
        event: {
          id: String(existingEvent.id),
          htmlLink: String(existingEvent.htmlLink || ''),
          summary: String(existingEvent.summary || summary),
          startIso: String(existingEvent.start?.dateTime || existingEvent.start?.date || date),
          endIso: String(existingEvent.end?.dateTime || existingEvent.end?.date || date),
          allDay: existingAllDay,
          timeZone: String(existingEvent.start?.timeZone || timeZone),
          calendarId,
        },
        reused: true,
      };
    }
  }

  const startPayload = allDay
    ? { date }
    : { dateTime: `${date}T${startTime}:00-03:00`, timeZone };
  const endPayload = allDay
    ? { date: addOneDayYmd(date) }
    : { dateTime: `${date}T${endTime}:00-03:00`, timeZone };

  const eventBody: Record<string, unknown> = {
    summary,
    description,
    start: startPayload,
    end: endPayload,
    reminders:
      reminderMinutes >= 0
        ? {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: reminderMinutes }],
          }
        : { useDefault: true },
    extendedProperties: {
      private: {
        bonusTicketTaskId: planTaskId,
        bonusTicketCalendarKey: payload.calendarKey,
      },
    },
  };

  if (attendees.length > 0) {
    eventBody.attendees = attendees.map((email) => ({ email }));
  }

  const sendUpdates = attendees.length > 0 ? 'all' : 'none';
  const createRes = await fetch(
    `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(
      calendarId
    )}/events?sendUpdates=${sendUpdates}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(eventBody),
    }
  );

  if (createRes.status === 401) {
    const msg =
      'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
    markCalendarTokenExpired(msg);
    throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
  }

  if (createRes.status === 403) {
    const detail = (await extractGoogleErrorMessage(createRes)) || 'acceso denegado';
    throw new CalendarApiError(
      `No tenés permisos de escritura sobre este calendario (${detail}). Verificá tus permisos en Datos y Cloud.`,
      'FORBIDDEN',
      403
    );
  }

  if (createRes.status === 404) {
    throw new CalendarApiError(
      'El calendario destino no existe o ya no está accesible para esta cuenta. Revisá la asociación en Datos y Cloud.',
      'NOT_FOUND',
      404
    );
  }

  if (!createRes.ok) {
    const detail = await extractGoogleErrorMessage(createRes);
    throw new CalendarApiError(
      detail || `No se pudo crear el evento en Google Calendar (HTTP ${createRes.status}).`,
      'API_ERROR',
      createRes.status
    );
  }

  const created = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    htmlLink?: string;
    summary?: string;
    start?: { date?: string; dateTime?: string; timeZone?: string };
    end?: { date?: string; dateTime?: string; timeZone?: string };
  };

  if (!created.id) {
    throw new CalendarApiError(
      'Google Calendar no devolvió el identificador del evento creado.',
      'API_ERROR',
      502
    );
  }

  return {
    event: {
      id: String(created.id),
      htmlLink: String(created.htmlLink || ''),
      summary: String(created.summary || summary),
      startIso: String(
        created.start?.dateTime ||
          created.start?.date ||
          (allDay ? date : `${date}T${startTime}:00-03:00`)
      ),
      endIso: String(
        created.end?.dateTime ||
          created.end?.date ||
          (allDay ? addOneDayYmd(date) : `${date}T${endTime}:00-03:00`)
      ),
      allDay,
      timeZone: String(created.start?.timeZone || timeZone),
      calendarId,
    },
    reused: false,
  };
}

export async function updateGoogleCalendarEvent(
  _areaAuthToken: string,
  payload: UpdateCalendarEventPayload
): Promise<UpdateCalendarEventResponse> {
  const accessToken = requireAccessToken();

  const eventId = payload.eventId.trim().slice(0, 260);
  const sourceCalendarId = payload.calendarId.trim().slice(0, 260);
  const targetCalendarId = (payload.targetCalendarId || sourceCalendarId).trim().slice(0, 260);
  const summary = payload.summary.trim().slice(0, 200);
  const description = payload.description.trim().slice(0, 2000);
  const date = payload.date.trim();
  const startTime = payload.startTime.trim() || '09:00';
  const endTime = payload.endTime.trim() || '10:00';
  const allDay = Boolean(payload.allDay);
  const timeZone = (payload.timeZone || BONUS_TICKET_TIMEZONE).trim().slice(0, 80);
  const reminderMinutes = Number.isFinite(Number(payload.reminderMinutes))
    ? Math.max(-1, Math.min(40320, Math.round(Number(payload.reminderMinutes))))
    : 30;
  const attendees = Array.from(
    new Set(
      (payload.attendees || [])
        .map((a) => a.trim().toLowerCase().slice(0, 160))
        .filter((a) => isValidEmailAddress(a))
    )
  ).slice(0, 10);
  const sendUpdates = attendees.length > 0 || payload.hadPreviousAttendees ? 'all' : 'none';

  let effectiveCalendarId = sourceCalendarId;
  let moved = false;

  if (targetCalendarId && targetCalendarId !== sourceCalendarId) {
    const moveRes = await fetch(
      `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(
        sourceCalendarId
      )}/events/${encodeURIComponent(eventId)}/move?destination=${encodeURIComponent(
        targetCalendarId
      )}&sendUpdates=${sendUpdates}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (moveRes.status === 401) {
      const msg =
        'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
      markCalendarTokenExpired(msg);
      throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
    }

    if (moveRes.status === 404 || moveRes.status === 410) {
      throw new CalendarApiError(
        'Este evento ya no existe en Google Calendar (posiblemente fue eliminado directamente desde Google Calendar). Podés desvincularlo o volver a crearlo.',
        'GOOGLE_EVENT_NOT_FOUND',
        404
      );
    }

    if (moveRes.status === 403) {
      const detail = (await extractGoogleErrorMessage(moveRes)) || 'acceso denegado';
      throw new CalendarApiError(
        `No tenés permisos para mover el evento al calendario destino (${detail}).`,
        'FORBIDDEN',
        403
      );
    }

    if (!moveRes.ok) {
      const detail = await extractGoogleErrorMessage(moveRes);
      throw new CalendarApiError(
        detail || `No se pudo mover el evento al nuevo calendario (HTTP ${moveRes.status}).`,
        'API_ERROR',
        moveRes.status
      );
    }

    effectiveCalendarId = targetCalendarId;
    moved = true;
  }

  const startPayload = allDay
    ? { date, dateTime: null }
    : { date: null, dateTime: `${date}T${startTime}:00-03:00`, timeZone };
  const endPayload = allDay
    ? { date: addOneDayYmd(date), dateTime: null }
    : { date: null, dateTime: `${date}T${endTime}:00-03:00`, timeZone };

  const patchBody: Record<string, unknown> = {
    summary,
    description,
    start: startPayload,
    end: endPayload,
    attendees: attendees.map((email) => ({ email })),
    reminders:
      reminderMinutes >= 0
        ? {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: reminderMinutes }],
          }
        : { useDefault: true },
    extendedProperties: {
      private: {
        bonusTicketTaskId: payload.planTaskId.trim().slice(0, 128),
        bonusTicketCalendarKey: payload.calendarKey,
      },
    },
  };

  const patchRes = await fetch(
    `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(
      effectiveCalendarId
    )}/events/${encodeURIComponent(eventId)}?sendUpdates=${sendUpdates}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(patchBody),
    }
  );

  if (patchRes.status === 401) {
    const msg =
      'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
    markCalendarTokenExpired(msg);
    throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
  }

  if (patchRes.status === 404 || patchRes.status === 410) {
    throw new CalendarApiError(
      'Este evento ya no existe en Google Calendar (posiblemente fue eliminado directamente desde Google Calendar). Podés desvincularlo o volver a crearlo.',
      'GOOGLE_EVENT_NOT_FOUND',
      404
    );
  }

  if (patchRes.status === 403) {
    const detail = (await extractGoogleErrorMessage(patchRes)) || 'acceso denegado';
    throw new CalendarApiError(
      `No tenés permisos para modificar este evento (${detail}).`,
      'FORBIDDEN',
      403
    );
  }

  if (!patchRes.ok) {
    const detail = await extractGoogleErrorMessage(patchRes);
    throw new CalendarApiError(
      detail || `No se pudo actualizar el evento en Google Calendar (HTTP ${patchRes.status}).`,
      'API_ERROR',
      patchRes.status
    );
  }

  const updated = (await patchRes.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    htmlLink?: string;
    summary?: string;
    start?: { date?: string; dateTime?: string; timeZone?: string };
    end?: { date?: string; dateTime?: string; timeZone?: string };
  };

  if (updated.status === 'cancelled') {
    throw new CalendarApiError(
      'El evento figura como cancelado/eliminado en Google Calendar. Podés desvincularlo o volver a crearlo.',
      'GOOGLE_EVENT_NOT_FOUND',
      404
    );
  }

  return {
    event: {
      id: String(updated.id || eventId),
      htmlLink: String(updated.htmlLink || ''),
      summary: String(updated.summary || summary),
      startIso: String(
        updated.start?.dateTime ||
          updated.start?.date ||
          (allDay ? date : `${date}T${startTime}:00-03:00`)
      ),
      endIso: String(
        updated.end?.dateTime ||
          updated.end?.date ||
          (allDay ? addOneDayYmd(date) : `${date}T${endTime}:00-03:00`)
      ),
      allDay,
      timeZone: String(updated.start?.timeZone || timeZone),
      calendarId: effectiveCalendarId,
    },
    moved,
  };
}

export async function deleteGoogleCalendarEvent(
  _areaAuthToken: string,
  payload: DeleteCalendarEventPayload
): Promise<DeleteCalendarEventResponse> {
  const accessToken = requireAccessToken();
  const eventId = payload.eventId.trim().slice(0, 260);
  const calendarId = payload.calendarId.trim().slice(0, 260);
  const sendUpdates = payload.notifyAttendees ? 'all' : 'none';

  const deleteRes = await fetch(
    `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(eventId)}?sendUpdates=${sendUpdates}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (deleteRes.status === 401) {
    const msg =
      'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.';
    markCalendarTokenExpired(msg);
    throw new CalendarApiError(msg, 'GOOGLE_TOKEN_EXPIRED', 401);
  }

  if (deleteRes.status === 404 || deleteRes.status === 410) {
    return { deleted: true, alreadyGone: true };
  }

  if (deleteRes.status === 403) {
    const detail = (await extractGoogleErrorMessage(deleteRes)) || 'acceso denegado';
    throw new CalendarApiError(
      `No tenés permisos para eliminar este evento en Google Calendar (${detail}).`,
      'FORBIDDEN',
      403
    );
  }

  if (!deleteRes.ok && deleteRes.status !== 204) {
    const detail = await extractGoogleErrorMessage(deleteRes);
    throw new CalendarApiError(
      detail || `No se pudo eliminar el evento de Google Calendar (HTTP ${deleteRes.status}).`,
      'API_ERROR',
      deleteRes.status
    );
  }

  return { deleted: true, alreadyGone: false };
}
