import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Link2,
  Loader2,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Save,
  Share2,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import {
  connectGoogleCalendar,
  createInstitutionalGoogleCalendar,
  disconnectGoogleCalendar,
  getCalendarAuthSnapshot,
  grantGoogleCalendarAcl,
  inspectGoogleCalendarsAcl,
  subscribeCalendarAuth,
  verifyGoogleCalendarConnection,
} from '../lib/googleCalendarAuth';
import {
  BONUS_TICKET_TIMEZONE,
  CALENDAR_RESPONSIBLE_META,
  INSTITUTIONAL_CALENDAR_META,
  isValidEmailAddress,
  type CalendarAclInspectionResult,
  type CalendarAuthSnapshot,
  type CalendarConnectionCheckResult,
  type GoogleCalendarConfig,
  type InstitutionalCalendarKey,
  type MemberCalendarAccessState,
} from '../types/calendar';
import type { TeamMember } from '../types';

interface GoogleCalendarConfigSectionProps {
  authToken: string;
  activeMember: TeamMember;
  calendarConfig: GoogleCalendarConfig;
  onUpdateCalendarConfig: (next: GoogleCalendarConfig) => void;
  cloudSyncActive: boolean;
}

const AREA_DISPLAY_LABELS: Record<TeamMember, string> = {
  Ramiro: 'Área Maestra · Ramiro',
  Miguel: 'Empresas · Miguel',
  Nahuel: 'Cobranzas · Nahuel',
  Marketing: 'Marketing · Claudio',
};

const ROLE_LABELS: Record<string, string> = {
  owner: 'Propietario',
  writer: 'Editor',
  reader: 'Lector',
  freeBusyReader: 'Solo disponibilidad',
};

type PendingConfirmation =
  | {
      type: 'create_calendar';
      calendarKey: InstitutionalCalendarKey;
      summary: string;
      description: string;
    }
  | {
      type: 'grant_acl';
      calendarKey: InstitutionalCalendarKey;
      calendarId: string;
      calendarSummary: string;
      member: TeamMember;
      memberName: string;
      email: string;
      role: 'writer' | 'reader';
    };

function formatDateTimeArg(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: BONUS_TICKET_TIMEZONE,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function normalizeTitle(val: string): string {
  return val
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const GoogleCalendarConfigSection: React.FC<GoogleCalendarConfigSectionProps> = ({
  authToken,
  activeMember,
  calendarConfig,
  onUpdateCalendarConfig,
  cloudSyncActive,
}) => {
  const [authSnapshot, setAuthSnapshot] = useState<CalendarAuthSnapshot>(() =>
    getCalendarAuthSnapshot()
  );
  const [checkResult, setCheckResult] = useState<CalendarConnectionCheckResult | null>(null);
  const [aclResult, setAclResult] = useState<CalendarAclInspectionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [inspectingAcl, setInspectingAcl] = useState(false);
  const [mutatingApi, setMutatingApi] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [showDetectedCalendars, setShowDetectedCalendars] = useState(false);
  const [showMobileGuide, setShowMobileGuide] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);

  // Local draft for responsibles' emails (only persisted on explicit Save click)
  const [emailDrafts, setEmailDrafts] = useState<Record<TeamMember, string>>(
    () => ({ ...calendarConfig.responsibles })
  );
  const [emailErrors, setEmailErrors] = useState<Partial<Record<TeamMember, string>>>({});
  const [emailsSavedFeedback, setEmailsSavedFeedback] = useState<string | null>(null);

  useEffect(() => {
    setEmailDrafts({ ...calendarConfig.responsibles });
  }, [
    calendarConfig.responsibles.Ramiro,
    calendarConfig.responsibles.Miguel,
    calendarConfig.responsibles.Nahuel,
    calendarConfig.responsibles.Marketing,
  ]);

  useEffect(() => {
    return subscribeCalendarAuth((next) => {
      setAuthSnapshot(next);
      if (next.status === 'disconnected') {
        setCheckResult(null);
        setAclResult(null);
      }
    });
  }, []);

  const isConnected = authSnapshot.status === 'connected' && authSnapshot.hasToken;
  const isExpired = authSnapshot.status === 'expired';
  const isConnecting = busy || authSnapshot.status === 'connecting';

  const connectedEmailLower = useMemo(
    () =>
      String(
        aclResult?.accountEmail || checkResult?.email || authSnapshot.email || ''
      )
        .trim()
        .toLowerCase(),
    [aclResult?.accountEmail, checkResult?.email, authSnapshot.email]
  );

  const associatedCalendarIds = useMemo(() => {
    return INSTITUTIONAL_CALENDAR_META.map((m) => calendarConfig.calendars[m.key]?.calendarId || '')
      .filter(Boolean);
  }, [calendarConfig.calendars]);

  const runAclInspection = async (calendarIdsOverride?: string[]) => {
    const ids = calendarIdsOverride ?? associatedCalendarIds;
    if (ids.length === 0) {
      setAclResult(null);
      return;
    }
    setInspectingAcl(true);
    setLocalError(null);
    try {
      const inspected = await inspectGoogleCalendarsAcl(authToken, ids);
      setAclResult(inspected);
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'No se pudieron verificar los permisos (ACL) en Google Calendar.'
      );
    } finally {
      setInspectingAcl(false);
    }
  };

  const runVerification = async () => {
    setVerifying(true);
    setLocalError(null);
    try {
      const result = await verifyGoogleCalendarConnection(authToken);
      setCheckResult(result);

      if (result.email && result.email !== calendarConfig.connectedAccountEmail) {
        onUpdateCalendarConfig({
          ...calendarConfig,
          connectedAccountEmail: result.email,
        });
      }

      if (associatedCalendarIds.length > 0) {
        await runAclInspection(associatedCalendarIds);
      }
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error ? err.message : 'No se pudo verificar la conexión con Google Calendar.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleConnect = async (forceConsent = false) => {
    setBusy(true);
    setLocalError(null);
    setActionSuccess(null);
    try {
      await connectGoogleCalendar({ forceConsent });
      await runVerification();
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error ? err.message : 'No se pudo conectar la cuenta de Google Calendar.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setLocalError(null);
    setActionSuccess(null);
    try {
      await disconnectGoogleCalendar();
      setCheckResult(null);
      setAclResult(null);
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error ? err.message : 'No se pudo desconectar la sesión de Google Calendar.'
      );
    } finally {
      setBusy(false);
    }
  };

  const hasUnsavedEmailChanges = useMemo(() => {
    return CALENDAR_RESPONSIBLE_META.some(
      (item) =>
        (emailDrafts[item.member] || '').trim().toLowerCase() !==
        (calendarConfig.responsibles[item.member] || '').trim().toLowerCase()
    );
  }, [emailDrafts, calendarConfig.responsibles]);

  const handleSaveResponsibles = (e: React.FormEvent) => {
    e.preventDefault();
    setEmailsSavedFeedback(null);
    setLocalError(null);

    const nextErrors: Partial<Record<TeamMember, string>> = {};
    const cleaned: Record<TeamMember, string> = {
      Ramiro: '',
      Miguel: '',
      Nahuel: '',
      Marketing: '',
    };

    for (const item of CALENDAR_RESPONSIBLE_META) {
      const val = (emailDrafts[item.member] || '').trim().toLowerCase();
      if (val && !isValidEmailAddress(val)) {
        nextErrors[item.member] = 'Ingresá un correo electrónico válido (ej. usuario@gmail.com).';
      } else {
        cleaned[item.member] = val;
      }
    }

    setEmailErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onUpdateCalendarConfig({
      ...calendarConfig,
      responsibles: cleaned,
    });
    setEmailsSavedFeedback(
      cloudSyncActive
        ? 'Correos de responsables guardados y sincronizados en Firebase Firestore.'
        : 'Correos de responsables guardados en la configuración local.'
    );
  };

  const handleAssociateCalendar = async (
    key: InstitutionalCalendarKey,
    selectedCalendarId: string
  ) => {
    setLocalError(null);
    setActionSuccess(null);
    const meta = INSTITUTIONAL_CALENDAR_META.find((m) => m.key === key)!;
    const found = checkResult?.calendars.find((c) => c.id === selectedCalendarId);

    const nextConfig: GoogleCalendarConfig = {
      ...calendarConfig,
      calendars: {
        ...calendarConfig.calendars,
        [key]: selectedCalendarId
          ? {
              calendarId: selectedCalendarId,
              summary: found?.summary || meta.defaultSummary,
              timeZone: found?.timeZone || BONUS_TICKET_TIMEZONE,
              verifiedAt: new Date().toISOString(),
            }
          : {
              calendarId: '',
              summary: meta.defaultSummary,
              timeZone: BONUS_TICKET_TIMEZONE,
              verifiedAt: '',
            },
      },
    };
    onUpdateCalendarConfig(nextConfig);

    if (isConnected) {
      const nextIds = INSTITUTIONAL_CALENDAR_META.map(
        (m) => nextConfig.calendars[m.key]?.calendarId || ''
      ).filter(Boolean);
      if (nextIds.length > 0) {
        await runAclInspection(nextIds);
      } else {
        setAclResult(null);
      }
    }
  };

  const handleAutoDetectCalendars = async () => {
    if (!checkResult) {
      await runVerification();
      return;
    }
    setLocalError(null);
    setActionSuccess(null);

    const updatedCalendars = { ...calendarConfig.calendars };
    let matchedCount = 0;

    for (const meta of INSTITUTIONAL_CALENDAR_META) {
      const targetNorm = normalizeTitle(meta.defaultSummary);
      const match = checkResult.calendars.find(
        (cal) => normalizeTitle(cal.summary) === targetNorm
      );
      if (match) {
        updatedCalendars[meta.key] = {
          calendarId: match.id,
          summary: match.summary,
          timeZone: match.timeZone || BONUS_TICKET_TIMEZONE,
          verifiedAt: new Date().toISOString(),
        };
        matchedCount += 1;
      }
    }

    if (matchedCount === 0) {
      setActionSuccess(
        'No se encontraron calendarios con los nombres estándar («Bonus Ticket | Empresas», «Cobranzas», «Marketing» o «Compartidas»). Podés crearlos o asociar otros desde cada selector.'
      );
      return;
    }

    const nextConfig: GoogleCalendarConfig = {
      ...calendarConfig,
      calendars: updatedCalendars,
    };
    onUpdateCalendarConfig(nextConfig);
    setActionSuccess(
      `Se asociaron automáticamente ${matchedCount} calendario(s) institucional(es) encontrados en tu cuenta.`
    );

    const nextIds = INSTITUTIONAL_CALENDAR_META.map(
      (m) => nextConfig.calendars[m.key]?.calendarId || ''
    ).filter(Boolean);
    if (nextIds.length > 0) {
      await runAclInspection(nextIds);
    }
  };

  const handleExecuteConfirmedAction = async () => {
    if (!pendingConfirm) return;
    setMutatingApi(true);
    setLocalError(null);
    setActionSuccess(null);

    try {
      if (pendingConfirm.type === 'create_calendar') {
        const created = await createInstitutionalGoogleCalendar(authToken, {
          summary: pendingConfirm.summary,
          description: pendingConfirm.description,
          timeZone: BONUS_TICKET_TIMEZONE,
        });

        const nextConfig: GoogleCalendarConfig = {
          ...calendarConfig,
          calendars: {
            ...calendarConfig.calendars,
            [pendingConfirm.calendarKey]: {
              calendarId: created.id,
              summary: created.summary,
              timeZone: created.timeZone || BONUS_TICKET_TIMEZONE,
              verifiedAt: new Date().toISOString(),
            },
          },
        };
        onUpdateCalendarConfig(nextConfig);

        // Refresh detected calendars and ACLs
        const refreshed = await verifyGoogleCalendarConnection(authToken);
        setCheckResult(refreshed);
        const nextIds = INSTITUTIONAL_CALENDAR_META.map(
          (m) => nextConfig.calendars[m.key]?.calendarId || ''
        ).filter(Boolean);
        if (nextIds.length > 0) {
          await runAclInspection(nextIds);
        }

        setActionSuccess(
          `Calendario «${created.summary}» creado en Google Calendar y asociado correctamente.`
        );
      } else if (pendingConfirm.type === 'grant_acl') {
        await grantGoogleCalendarAcl(authToken, {
          calendarId: pendingConfirm.calendarId,
          email: pendingConfirm.email,
          role: pendingConfirm.role,
        });

        await runAclInspection();
        setActionSuccess(
          `Acceso otorgado a ${pendingConfirm.email} (${ROLE_LABELS[pendingConfirm.role] || pendingConfirm.role}) en «${pendingConfirm.calendarSummary}».`
        );
      }
      setPendingConfirm(null);
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la operación en Google Calendar.'
      );
      setPendingConfirm(null);
    } finally {
      setMutatingApi(false);
    }
  };

  const getMemberCalendarAccess = (
    calendarKey: InstitutionalCalendarKey,
    member: TeamMember
  ): {
    state: MemberCalendarAccessState;
    roleLabel?: string;
    email: string;
  } => {
    const email = (calendarConfig.responsibles[member] || '').trim().toLowerCase();
    if (!email) {
      return { state: 'no_email', email: '' };
    }

    const binding = calendarConfig.calendars[calendarKey];
    if (!binding?.calendarId) {
      return { state: 'calendar_unlinked', email };
    }

    if (!isConnected || !aclResult) {
      return { state: 'pending_verification', email };
    }

    const calAcl = aclResult.calendarsAcl[binding.calendarId];
    if (!calAcl) {
      return { state: 'pending_verification', email };
    }

    if (!calAcl.ok) {
      // If connected account itself matches the email and has access in calendarList, mark verified
      if (connectedEmailLower && email === connectedEmailLower) {
        const listed = checkResult?.calendars.find((c) => c.id === binding.calendarId);
        if (listed) {
          return {
            state: 'access_verified',
            roleLabel: ROLE_LABELS[listed.accessRole] || listed.accessRole,
            email,
          };
        }
      }
      return { state: 'pending_verification', email };
    }

    const matchedRule = calAcl.rules.find(
      (r) =>
        r.scopeType === 'user' &&
        r.scopeValue === email &&
        (r.role === 'owner' || r.role === 'writer' || r.role === 'reader')
    );

    if (matchedRule) {
      return {
        state: 'access_verified',
        roleLabel: ROLE_LABELS[matchedRule.role] || matchedRule.role,
        email,
      };
    }

    if (connectedEmailLower && email === connectedEmailLower) {
      return {
        state: 'access_verified',
        roleLabel: 'Propietario',
        email,
      };
    }

    return { state: 'saved_no_access', email };
  };

  const getResponsibleOverallSummary = (
    member: TeamMember
  ): { label: string; tone: 'neutral' | 'amber' | 'red' | 'emerald' } => {
    const email = (calendarConfig.responsibles[member] || '').trim().toLowerCase();
    if (!email) {
      return { label: 'Sin correo configurado', tone: 'neutral' };
    }

    const expectedCalendars = INSTITUTIONAL_CALENDAR_META.filter((m) =>
      m.expectedMembers.includes(member)
    );
    const states = expectedCalendars.map((m) => getMemberCalendarAccess(m.key, member).state);

    if (states.every((s) => s === 'access_verified')) {
      return { label: 'Acceso verificado', tone: 'emerald' };
    }
    if (states.some((s) => s === 'saved_no_access')) {
      return { label: 'Correo guardado sin acceso', tone: 'red' };
    }
    if (states.every((s) => s === 'calendar_unlinked')) {
      return { label: 'Correo guardado · Calendario sin asociar', tone: 'amber' };
    }
    return { label: 'Correo guardado · Pendiente verificar', tone: 'amber' };
  };

  const effectiveError = localError || authSnapshot.error;

  return (
    <section className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl overflow-hidden">
      {/* Header matching Datos y Cloud panel aesthetic */}
      <div className="px-6 py-4 border-b border-white/10 bg-[#101014] text-white flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Calendar className="w-5 h-5 shrink-0" style={{ color: 'var(--brand-primary)' }} />
          <div>
            <h2 className="text-base font-bold">
              Google Calendar · Configuración y Calendarios ({AREA_DISPLAY_LABELS[activeMember]})
            </h2>
            <p className="text-xs text-neutral-400">
              Conexión oficial, correos de responsables y asociación/permisos de los 4 calendarios
              compartidos
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="flex items-center gap-1.5 text-neutral-300">
            <ShieldCheck className="w-4 h-4 text-neutral-400 shrink-0" />
            <span>Zona horaria: {BONUS_TICKET_TIMEZONE}</span>
          </span>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {/* SUB-BLOCK 1: Connection Status & Account Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  1 · Estado de la conexión con Google Calendar
                </div>
                <div className="mt-1 flex items-center gap-2 text-sm font-bold text-[#101014] dark:text-white">
                  {isConnected ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Cuenta de Google Calendar conectada
                      </span>
                    </>
                  ) : isExpired ? (
                    <>
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="text-amber-700 dark:text-amber-400">
                        Sesión vencida · Requiere reconexión
                      </span>
                    </>
                  ) : authSnapshot.status === 'error' ? (
                    <>
                      <AlertCircle className="w-4 h-4 text-[#DC2626] dark:text-red-400 shrink-0" />
                      <span className="text-[#DC2626] dark:text-red-400">
                        Error de conexión con Google Calendar
                      </span>
                    </>
                  ) : (
                    <>
                      <Calendar className="w-4 h-4 text-neutral-400 shrink-0" />
                      <span className="text-neutral-600 dark:text-neutral-300">
                        Sin conectar todavía
                      </span>
                    </>
                  )}
                </div>
              </div>

              {isConnected && (
                <button
                  type="button"
                  disabled={verifying || isConnecting}
                  onClick={() => void runVerification()}
                  className="px-3 py-1.5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {verifying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Verificar conexión</span>
                </button>
              )}
            </div>

            <div className="pt-3 border-t border-[#F0ECE6] dark:border-[#24242E] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Cuenta de Google conectada
                </div>
                <div className="font-mono font-semibold text-[#101014] dark:text-white mt-0.5 break-all">
                  {checkResult?.email ||
                    authSnapshot.email ||
                    calendarConfig.connectedAccountEmail ||
                    'Ninguna cuenta conectada'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Última verificación real (API)
                </div>
                <div className="font-mono text-neutral-700 dark:text-neutral-300 mt-0.5">
                  {formatDateTimeArg(checkResult?.checkedAt || authSnapshot.lastVerifiedAt)}
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-2.5">
              {!isConnected ? (
                <button
                  type="button"
                  disabled={isConnecting}
                  onClick={() => void handleConnect(true)}
                  className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 bg-white dark:bg-[#23232E] border border-[#DADCE0] dark:border-[#3A3A4A] hover:bg-neutral-50 dark:hover:bg-[#2B2B38] text-[#1F1F1F] dark:text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isConnecting ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="w-4 h-4 shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  )}
                  <span>
                    {isExpired
                      ? 'Reconectar cuenta de Google Calendar'
                      : 'Conectar cuenta de Google Calendar'}
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isConnecting}
                    onClick={() => void handleConnect(true)}
                    className="px-3.5 py-2 bg-[#101014] dark:bg-white text-white dark:text-[#101014] text-xs font-semibold rounded-lg transition-opacity hover:opacity-90 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reconectar / Cambiar cuenta</span>
                  </button>

                  <button
                    type="button"
                    disabled={isConnecting}
                    onClick={() => void handleDisconnect()}
                    className="px-3.5 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#DC2626] text-neutral-700 dark:text-neutral-200 hover:text-[#DC2626] dark:hover:text-red-400 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Desconectar Calendar</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Persistence & Scope Summary */}
          <div className="lg:col-span-5 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-5 space-y-3 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#101014] dark:text-white">
                Persistencia y privacidad
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  cloudSyncActive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {cloudSyncActive ? 'Firestore + Local' : 'Guardado local'}
              </span>
            </div>
            <ul className="space-y-1.5 list-disc pl-4">
              <li>
                Los correos de responsables y la asociación de los 4 calendarios se guardan de
                forma persistente sin modificar el acceso por área ni los datos existentes.
              </li>
              <li>
                Cada cambio en Google Calendar (crear calendario o compartir permisos ACL) solicita
                confirmación explícita antes de ejecutarse.
              </li>
              <li>
                Guardar un correo no implica acceso automático: el estado distingue claramente entre{' '}
                <strong>sin correo</strong>, <strong>guardado sin acceso</strong> y{' '}
                <strong>acceso verificado</strong>.
              </li>
            </ul>
          </div>
        </div>

        {/* Global Error / Success Banners */}
        {effectiveError && (
          <div
            role="alert"
            className="flex items-start gap-2 text-xs text-[#DC2626] dark:text-red-400 bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/55 rounded-lg p-3 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{effectiveError}</span>
          </div>
        )}

        {actionSuccess && (
          <div className="flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/55 rounded-lg p-3 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{actionSuccess}</span>
          </div>
        )}

        {/* SUB-BLOCK 2: Dynamic Responsibles' Google Emails */}
        <form
          onSubmit={handleSaveResponsibles}
          className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>2 · Correos de Google de los Responsables</span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                Configurá dinámicamente el correo de Google de cada integrante para compartir
                calendarios e invitarlos en actividades compartidas.
              </p>
            </div>

            <button
              type="submit"
              disabled={!hasUnsavedEmailChanges}
              className="px-4 py-2 bg-[#101014] dark:bg-white text-white dark:text-[#101014] disabled:opacity-40 text-xs font-bold rounded-lg transition-opacity hover:opacity-90 flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar correos</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {CALENDAR_RESPONSIBLE_META.map((item) => {
              const summary = getResponsibleOverallSummary(item.member);
              const err = emailErrors[item.member];
              const toneClass =
                summary.tone === 'emerald'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : summary.tone === 'red'
                  ? 'text-[#DC2626] dark:text-red-400'
                  : summary.tone === 'amber'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-neutral-500 dark:text-neutral-400';

              return (
                <div
                  key={item.member}
                  className="p-3.5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`cal-email-${item.member}`}
                      className="text-xs font-bold text-[#101014] dark:text-white"
                    >
                      {item.name}{' '}
                      <span className="font-normal text-neutral-500 dark:text-neutral-400">
                        · {item.area}
                      </span>
                    </label>
                    <span className={`text-[11px] font-semibold ${toneClass}`}>
                      {summary.label}
                    </span>
                  </div>

                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id={`cal-email-${item.member}`}
                      type="email"
                      value={emailDrafts[item.member] || ''}
                      onChange={(e) => {
                        setEmailDrafts((prev) => ({ ...prev, [item.member]: e.target.value }));
                        setEmailsSavedFeedback(null);
                        if (emailErrors[item.member]) {
                          setEmailErrors((prev) => ({ ...prev, [item.member]: undefined }));
                        }
                      }}
                      placeholder="correo@gmail.com (sin configurar)"
                      className="w-full pl-8 pr-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] focus:border-[#101014] dark:focus:border-neutral-400 rounded-lg text-xs font-mono text-[#101014] dark:text-white outline-none"
                    />
                  </div>

                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {item.roleSummary}
                  </p>

                  {err && (
                    <p className="text-[11px] font-semibold text-[#DC2626] dark:text-red-400">
                      {err}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {emailsSavedFeedback && (
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{emailsSavedFeedback}</span>
            </div>
          )}
        </form>

        {/* SUB-BLOCK 3: 4 Institutional Shared Calendars Association & Real ACL Verification */}
        <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                <span>3 · Calendarios Compartidos de Bonus Ticket (4 Áreas)</span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                Asociá cada calendario institucional existente o crealo directamente en Google
                Calendar, y verificá o compartí el acceso real de cada responsable.
              </p>
            </div>

            {isConnected && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={verifying || inspectingAcl || mutatingApi}
                  onClick={() => void handleAutoDetectCalendars()}
                  className="px-3 py-1.5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Autodetectar por nombre</span>
                </button>

                <button
                  type="button"
                  disabled={inspectingAcl || associatedCalendarIds.length === 0 || mutatingApi}
                  onClick={() => void runAclInspection()}
                  className="px-3 py-1.5 bg-[#101014] dark:bg-white text-white dark:text-[#101014] text-xs font-semibold rounded-lg transition-opacity hover:opacity-90 flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {inspectingAcl ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  <span>Verificar permisos (ACL)</span>
                </button>
              </div>
            )}
          </div>

          {!isConnected && (
            <div className="p-3.5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-lg text-xs text-neutral-600 dark:text-neutral-300">
              Conectá tu cuenta de Google Calendar en el bloque superior para asociar, crear o
              verificar permisos reales de los 4 calendarios compartidos. La configuración ya
              guardada se mantiene visible debajo.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {INSTITUTIONAL_CALENDAR_META.map((meta) => {
              const binding = calendarConfig.calendars[meta.key];
              const isAssociated = Boolean(binding?.calendarId);
              const calAcl = binding?.calendarId ? aclResult?.calendarsAcl[binding.calendarId] : undefined;

              return (
                <div
                  key={meta.key}
                  className="p-4 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl space-y-3.5 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#101014] dark:text-white">
                          {meta.defaultSummary}
                        </h3>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 leading-relaxed">
                          {meta.description}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          isAssociated
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isAssociated ? 'Asociado' : 'Sin asociar'}
                      </span>
                    </div>

                    {/* Association selector + Create button */}
                    <div className="space-y-2">
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                        Calendario vinculado en Google Calendar
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {isConnected && checkResult ? (
                          <select
                            value={binding?.calendarId || ''}
                            onChange={(e) => void handleAssociateCalendar(meta.key, e.target.value)}
                            disabled={mutatingApi}
                            className="flex-1 min-w-[200px] px-2.5 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs text-[#101014] dark:text-white"
                          >
                            <option value="">— Sin asociar —</option>
                            {binding?.calendarId &&
                              !checkResult.calendars.some((c) => c.id === binding.calendarId) && (
                                <option value={binding.calendarId}>
                                  {binding.summary} (ID guardado no encontrado en esta cuenta)
                                </option>
                              )}
                            {checkResult.calendars.map((cal) => (
                              <option key={cal.id} value={cal.id}>
                                {cal.summary} ({ROLE_LABELS[cal.accessRole] || cal.accessRole})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="flex-1 min-w-[200px] px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs text-neutral-600 dark:text-neutral-300 truncate">
                            {isAssociated ? binding.summary : 'Sin calendario asociado todavía'}
                          </div>
                        )}

                        {isConnected && !isAssociated && (
                          <button
                            type="button"
                            disabled={mutatingApi}
                            onClick={() =>
                              setPendingConfirm({
                                type: 'create_calendar',
                                calendarKey: meta.key,
                                summary: meta.defaultSummary,
                                description: meta.description,
                              })
                            }
                            className="px-3 py-2 text-white text-xs font-semibold rounded-lg transition-opacity hover:opacity-90 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            style={{ backgroundColor: 'var(--brand-primary)' }}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Crear en Google</span>
                          </button>
                        )}
                      </div>

                      {isAssociated && (
                        <div className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400 truncate">
                          ID: {binding.calendarId}
                        </div>
                      )}
                    </div>

                    {calAcl && !calAcl.ok && calAcl.error && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-lg p-2.5">
                        {calAcl.error}
                      </div>
                    )}

                    {/* Per-responsible real ACL status rows */}
                    <div className="pt-2 border-t border-[#E6E2DC] dark:border-[#24242E] space-y-2">
                      <div className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                        Accesos de responsables asignados
                      </div>
                      <div className="divide-y divide-[#ECE7E0] dark:divide-[#24242E] bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg overflow-hidden">
                        {meta.expectedMembers.map((member) => {
                          const respMeta = CALENDAR_RESPONSIBLE_META.find(
                            (r) => r.member === member
                          )!;
                          const access = getMemberCalendarAccess(meta.key, member);
                          const canGrant =
                            isConnected &&
                            isAssociated &&
                            access.state === 'saved_no_access' &&
                            Boolean(access.email);

                          return (
                            <div
                              key={member}
                              className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#101014] dark:text-white">
                                  {respMeta.name}{' '}
                                  <span className="font-normal text-neutral-500 dark:text-neutral-400">
                                    ({respMeta.area})
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 truncate">
                                  {access.email || 'Sin correo configurado'}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {access.state === 'no_email' && (
                                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                    Sin correo
                                  </span>
                                )}
                                {access.state === 'calendar_unlinked' && (
                                  <span className="text-[11px] text-amber-700 dark:text-amber-400">
                                    Calendario sin asociar
                                  </span>
                                )}
                                {access.state === 'pending_verification' && (
                                  <span className="text-[11px] text-amber-700 dark:text-amber-400">
                                    Pendiente verificar
                                  </span>
                                )}
                                {access.state === 'saved_no_access' && (
                                  <span className="text-[11px] font-semibold text-[#DC2626] dark:text-red-400">
                                    Sin acceso
                                  </span>
                                )}
                                {access.state === 'access_verified' && (
                                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>Verificado ({access.roleLabel})</span>
                                  </span>
                                )}

                                {canGrant && (
                                  <button
                                    type="button"
                                    disabled={mutatingApi}
                                    onClick={() =>
                                      setPendingConfirm({
                                        type: 'grant_acl',
                                        calendarKey: meta.key,
                                        calendarId: binding.calendarId,
                                        calendarSummary: binding.summary || meta.defaultSummary,
                                        member,
                                        memberName: respMeta.name,
                                        email: access.email,
                                        role: 'writer',
                                      })
                                    }
                                    className="px-2.5 py-1 bg-[#101014] dark:bg-white text-white dark:text-[#101014] text-[11px] font-semibold rounded-md hover:opacity-90 transition-opacity flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <Share2 className="w-3 h-3" />
                                    <span>Compartir</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {aclResult && (
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Última verificación real de permisos (ACL): {formatDateTimeArg(aclResult.checkedAt)}
            </div>
          )}
        </div>

        {/* SUB-BLOCK 4: Collapsible Detected Calendars Diagnostic Table */}
        {checkResult && (
          <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDetectedCalendars((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F8F6F4] dark:hover:bg-[#14141A] transition-colors cursor-pointer"
            >
              <div className="text-xs font-bold text-[#101014] dark:text-white">
                Calendarios accesibles detectados en esta cuenta ({checkResult.calendars.length})
              </div>
              <div className="flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                <span>{showDetectedCalendars ? 'Ocultar detalle' : 'Ver listado completo'}</span>
                {showDetectedCalendars ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </div>
            </button>

            {showDetectedCalendars && (
              <div className="border-t border-[#F0ECE6] dark:border-[#24242E]">
                {checkResult.calendars.length === 0 ? (
                  <div className="p-4 text-xs text-neutral-500 dark:text-neutral-400">
                    No se encontraron calendarios accesibles para esta cuenta.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8F6F4] dark:bg-[#14141A] border-b border-[#E6E2DC] dark:border-[#24242E] text-[11px] text-neutral-500 dark:text-neutral-400">
                        <tr>
                          <th className="py-2 px-4 font-semibold">Nombre del calendario</th>
                          <th className="py-2 px-4 font-semibold">Permiso</th>
                          <th className="py-2 px-4 font-semibold">Zona horaria</th>
                          <th className="py-2 px-4 font-semibold">ID de calendario</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE6] dark:divide-[#24242E]">
                        {checkResult.calendars.map((cal) => (
                          <tr key={cal.id}>
                            <td className="py-2.5 px-4 font-semibold text-[#101014] dark:text-white">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: cal.backgroundColor || '#4285F4' }}
                                />
                                <span className="truncate max-w-[260px]">{cal.summary}</span>
                                {cal.primary && (
                                  <span className="text-[11px] font-normal text-neutral-500 dark:text-neutral-400">
                                    · Principal
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                              {ROLE_LABELS[cal.accessRole] || cal.accessRole}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-[11px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                              {cal.timeZone || '—'}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-[11px] text-neutral-500 dark:text-neutral-400 truncate max-w-[240px]">
                              {cal.id}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* SUB-BLOCK 5: Collapsible Android & iPhone Mobile Sync Guide (Etapa 7) */}
        <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowMobileGuide((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F8F6F4] dark:hover:bg-[#14141A] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#101014] dark:text-white">
              <Smartphone className="w-4 h-4 text-[#008053] dark:text-[#10B981] shrink-0" />
              <span>Guía rápida: ver calendarios y recordatorios en Android y iPhone</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
              <span>{showMobileGuide ? 'Ocultar guía' : 'Ver pasos'}</span>
              {showMobileGuide ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </div>
          </button>

          {showMobileGuide && (
            <div className="border-t border-[#F0ECE6] dark:border-[#24242E] p-4 space-y-4 text-xs text-neutral-600 dark:text-neutral-300">
              <p className="leading-relaxed">
                Cada integrante recibe automáticamente los eventos en su propio Google Calendar sin
                necesidad de abrir Bonus Ticket: una vez que su correo está compartido en los
                calendarios de su área, solo debe aceptar el correo de invitación de Google Calendar
                una única vez y activar la visibilidad en su celular.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] space-y-2">
                  <div className="font-bold text-[#101014] dark:text-white">
                    En Android (app Google Calendar)
                  </div>
                  <ol className="list-decimal pl-4 space-y-1.5 text-[11px] leading-relaxed">
                    <li>
                      Abrí el correo de invitación que envió Google y tocá{' '}
                      <strong>«Agregar este calendario»</strong>.
                    </li>
                    <li>
                      En la app <strong>Google Calendar</strong>, tocá el menú <strong>☰</strong>{' '}
                      (arriba a la izquierda) y verificá que aparezcan tildados tus calendarios{' '}
                      <strong>Bonus Ticket | ...</strong>
                    </li>
                    <li>
                      Si alguno no aparece enseguida: entrá en{' '}
                      <strong>Configuración → tu cuenta Google → Mostrar más</strong>, seleccioná
                      el calendario de Bonus Ticket y activá el interruptor{' '}
                      <strong>Sincronizar</strong>.
                    </li>
                    <li>
                      Verificá que las notificaciones de la app Google Calendar estén permitidas en
                      los ajustes del teléfono para recibir los recordatorios.
                    </li>
                  </ol>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] space-y-2">
                  <div className="font-bold text-[#101014] dark:text-white">
                    En iPhone / iOS
                  </div>
                  <ol className="list-decimal pl-4 space-y-1.5 text-[11px] leading-relaxed">
                    <li>
                      <strong>Opción recomendada:</strong> instalá la app oficial{' '}
                      <strong>Google Calendar</strong> desde App Store, iniciá sesión con tu correo
                      de Google configurado y tildá tus calendarios <strong>Bonus Ticket | ...</strong>{' '}
                      desde el menú <strong>☰</strong>.
                    </li>
                    <li>
                      <strong>Si preferís Apple Calendar:</strong> abrí desde Safari{' '}
                      <a
                        href="https://calendar.google.com/calendar/syncselect"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline font-semibold text-[#101014] dark:text-white"
                      >
                        calendar.google.com/calendar/syncselect
                      </a>
                      , tildá los calendarios compartidos de Bonus Ticket y guardá los cambios.
                    </li>
                    <li>
                      Activá las notificaciones de la app elegida en{' '}
                      <strong>Configuración → Notificaciones</strong> para recibir alertas antes de
                      cada actividad.
                    </li>
                  </ol>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] text-[11px] space-y-1">
                <div className="font-bold text-[#101014] dark:text-white">
                  Visibilidad esperada por área
                </div>
                <p>
                  <strong>Ramiro (Área Maestra):</strong> Empresas, Cobranzas, Marketing y
                  Compartidas · <strong>Miguel (Empresas):</strong> Empresas, Compartidas y eventos
                  donde figure invitado · <strong>Nahuel (Cobranzas):</strong> Cobranzas,
                  Compartidas y eventos donde figure invitado · <strong>Claudio (Marketing):</strong>{' '}
                  Marketing, Compartidas y eventos donde figure invitado.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal for Mutating Google Calendar API Actions */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#16161D] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-2xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-[#101014] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4" style={{ color: 'var(--brand-primary)' }} />
                <h3 className="text-sm font-bold">
                  {pendingConfirm.type === 'create_calendar'
                    ? 'Confirmar creación en Google Calendar'
                    : 'Confirmar permiso compartido en Google Calendar'}
                </h3>
              </div>
              <button
                type="button"
                disabled={mutatingApi}
                onClick={() => setPendingConfirm(null)}
                className="text-neutral-400 hover:text-white cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
              {pendingConfirm.type === 'create_calendar' ? (
                <>
                  <p>
                    Se creará un nuevo calendario secundario real en la cuenta conectada{' '}
                    <strong className="font-mono text-[#101014] dark:text-white">
                      {checkResult?.email || authSnapshot.email}
                    </strong>
                    :
                  </p>
                  <div className="p-3.5 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl space-y-1.5">
                    <div>
                      <span className="text-neutral-500">Nombre: </span>
                      <strong className="text-[#101014] dark:text-white">
                        {pendingConfirm.summary}
                      </strong>
                    </div>
                    <div>
                      <span className="text-neutral-500">Zona horaria: </span>
                      <span className="font-mono">{BONUS_TICKET_TIMEZONE}</span>
                    </div>
                    <div className="text-[11px] text-neutral-500">{pendingConfirm.description}</div>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    Se agregará una regla de acceso compartido en Google Calendar y Google enviará
                    una notificación por correo al responsable:
                  </p>
                  <div className="p-3.5 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl space-y-2">
                    <div>
                      <span className="text-neutral-500">Calendario: </span>
                      <strong className="text-[#101014] dark:text-white">
                        {pendingConfirm.calendarSummary}
                      </strong>
                    </div>
                    <div>
                      <span className="text-neutral-500">Responsable: </span>
                      <strong className="text-[#101014] dark:text-white">
                        {pendingConfirm.memberName}
                      </strong>{' '}
                      (<span className="font-mono">{pendingConfirm.email}</span>)
                    </div>
                    <div className="pt-1">
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                        Nivel de permiso en Google Calendar
                      </label>
                      <select
                        value={pendingConfirm.role}
                        disabled={mutatingApi}
                        onChange={(e) =>
                          setPendingConfirm({
                            ...pendingConfirm,
                            role: e.target.value === 'reader' ? 'reader' : 'writer',
                          })
                        }
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs text-[#101014] dark:text-white"
                      >
                        <option value="writer">
                          Editor (ver, crear y modificar eventos del calendario)
                        </option>
                        <option value="reader">Lector (solo visualizar eventos del calendario)</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={mutatingApi}
                  onClick={() => setPendingConfirm(null)}
                  className="px-3.5 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] text-neutral-700 dark:text-neutral-300 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={mutatingApi}
                  onClick={() => void handleExecuteConfirmedAction()}
                  className="px-4 py-2 text-white text-xs font-bold rounded-lg transition-opacity hover:opacity-90 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  {mutatingApi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {pendingConfirm.type === 'create_calendar'
                      ? 'Confirmar y crear calendario'
                      : 'Confirmar y compartir acceso'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
