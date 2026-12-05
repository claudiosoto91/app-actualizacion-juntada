import type { TeamMember } from './index';

export type RecurringAlertPriority = 'Baja' | 'Media' | 'Alta';

export interface RecurringAlert {
  id: string;
  titulo: string;
  descripcion: string;
  diaDelMes: number; // 1..31 (se ajusta al último día en meses más cortos)
  diasAnticipacion: number; // 0..15 (0 = mismo día)
  prioridad: RecurringAlertPriority;
  creadoPor: TeamMember;
  areasDestino: TeamMember[]; // 1..4 áreas (colaborativo)
  activa: boolean;
  lastCompletedPeriod: string; // '' o 'YYYY-MM' (se reinicia automáticamente cada nuevo mes)
  lastCompletedBy: string; // '' o TeamMember
  lastCompletedAt: string; // '' o ISO timestamp
}

export interface ArgentinaDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  period: string; // YYYY-MM
  ymd: string; // YYYY-MM-DD
}

export type MonthlyAlertStatus =
  | 'completada'
  | 'vencida'
  | 'hoy'
  | 'proxima'
  | 'programada'
  | 'pausada';

export interface MonthlyAlertEvaluation {
  status: MonthlyAlertStatus;
  effectiveDueDay: number;
  triggerStartDay: number;
  dueDateYmd: string;
  daysDiff: number; // negative = vencida hace |daysDiff| días, 0 = hoy, positive = faltan días
  isCompletedThisMonth: boolean;
  shouldShowInPopup: boolean;
  urgencyRank: number; // lower = more urgent
}

export const ALL_TEAM_MEMBERS: TeamMember[] = ['Ramiro', 'Miguel', 'Nahuel', 'Marketing'];

export const ALERT_AREA_META: Record<
  TeamMember,
  { areaName: string; memberName: string; shortLabel: string }
> = {
  Ramiro: { areaName: 'Dirección General', memberName: 'Ramiro', shortLabel: 'Área Maestra (Ramiro)' },
  Miguel: { areaName: 'Empresas', memberName: 'Miguel', shortLabel: 'Empresas (Miguel)' },
  Nahuel: { areaName: 'Cobranzas', memberName: 'Nahuel', shortLabel: 'Cobranzas (Nahuel)' },
  Marketing: { areaName: 'Marketing', memberName: 'Claudio', shortLabel: 'Marketing (Claudio)' },
};

export const ANTICIPACION_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'El mismo día de vencimiento' },
  { value: 1, label: '1 día antes' },
  { value: 2, label: '2 días antes' },
  { value: 3, label: '3 días antes' },
  { value: 5, label: '5 días antes' },
  { value: 7, label: '7 días antes' },
];

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function formatMonthYearEs(year: number, month: number): string {
  const name = MONTH_NAMES_ES[Math.max(0, Math.min(11, month - 1))] || 'Mes';
  return `${name} ${year}`;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function getEffectiveDueDay(diaDelMes: number, year: number, month: number): number {
  const clamped = Math.max(1, Math.min(31, Math.round(diaDelMes) || 1));
  return Math.min(clamped, getDaysInMonth(year, month));
}

export function getCurrentArgentinaDateParts(now: Date = new Date()): ArgentinaDateParts {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Tucuman',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(formatted);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      return {
        year,
        month,
        day,
        period: `${match[1]}-${match[2]}`,
        ymd: formatted,
      };
    }
  } catch {
    // Fallback to local clock if timezone formatting is unavailable
  }

  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const mStr = String(month).padStart(2, '0');
  const dStr = String(day).padStart(2, '0');
  return {
    year,
    month,
    day,
    period: `${year}-${mStr}`,
    ymd: `${year}-${mStr}-${dStr}`,
  };
}

export function evaluateAlertForMonth(
  alert: RecurringAlert,
  dateParts: ArgentinaDateParts = getCurrentArgentinaDateParts()
): MonthlyAlertEvaluation {
  const effectiveDueDay = getEffectiveDueDay(alert.diaDelMes, dateParts.year, dateParts.month);
  const leadDays = Math.max(0, Math.min(15, Math.round(alert.diasAnticipacion) || 0));
  const triggerStartDay = Math.max(1, effectiveDueDay - leadDays);
  const dueDateYmd = `${dateParts.period}-${String(effectiveDueDay).padStart(2, '0')}`;
  const daysDiff = effectiveDueDay - dateParts.day;
  const isCompletedThisMonth = alert.lastCompletedPeriod === dateParts.period;

  if (!alert.activa) {
    return {
      status: 'pausada',
      effectiveDueDay,
      triggerStartDay,
      dueDateYmd,
      daysDiff,
      isCompletedThisMonth,
      shouldShowInPopup: false,
      urgencyRank: 50,
    };
  }

  if (isCompletedThisMonth) {
    return {
      status: 'completada',
      effectiveDueDay,
      triggerStartDay,
      dueDateYmd,
      daysDiff,
      isCompletedThisMonth: true,
      shouldShowInPopup: false,
      urgencyRank: 40,
    };
  }

  if (daysDiff < 0) {
    return {
      status: 'vencida',
      effectiveDueDay,
      triggerStartDay,
      dueDateYmd,
      daysDiff,
      isCompletedThisMonth: false,
      shouldShowInPopup: true,
      urgencyRank: 10,
    };
  }

  if (daysDiff === 0) {
    return {
      status: 'hoy',
      effectiveDueDay,
      triggerStartDay,
      dueDateYmd,
      daysDiff: 0,
      isCompletedThisMonth: false,
      shouldShowInPopup: true,
      urgencyRank: 20,
    };
  }

  if (dateParts.day >= triggerStartDay) {
    return {
      status: 'proxima',
      effectiveDueDay,
      triggerStartDay,
      dueDateYmd,
      daysDiff,
      isCompletedThisMonth: false,
      shouldShowInPopup: true,
      urgencyRank: 30,
    };
  }

  return {
    status: 'programada',
    effectiveDueDay,
    triggerStartDay,
    dueDateYmd,
    daysDiff,
    isCompletedThisMonth: false,
    shouldShowInPopup: false,
    urgencyRank: 35,
  };
}

export function isValidTeamMember(value: unknown): value is TeamMember {
  return (
    value === 'Ramiro' ||
    value === 'Miguel' ||
    value === 'Nahuel' ||
    value === 'Marketing'
  );
}

export function normalizeRecurringAlert(raw: unknown): RecurringAlert | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<RecurringAlert>;
  const id = String(obj.id || '').trim();
  const titulo = String(obj.titulo || '').trim().slice(0, 160);
  if (!id || !titulo) return null;

  const creadoPor: TeamMember = isValidTeamMember(obj.creadoPor) ? obj.creadoPor : 'Ramiro';
  const rawAreas = Array.isArray(obj.areasDestino) ? obj.areasDestino : [creadoPor];
  const uniqueAreas: TeamMember[] = [];
  for (const area of rawAreas) {
    if (isValidTeamMember(area) && !uniqueAreas.includes(area)) {
      uniqueAreas.push(area);
    }
  }
  if (uniqueAreas.length === 0) {
    uniqueAreas.push(creadoPor);
  }

  const diaDelMes = Math.max(1, Math.min(31, Math.round(Number(obj.diaDelMes) || 1)));
  const diasAnticipacion = Math.max(0, Math.min(15, Math.round(Number(obj.diasAnticipacion) || 0)));
  const prioridad: RecurringAlertPriority =
    obj.prioridad === 'Alta' || obj.prioridad === 'Baja' ? obj.prioridad : 'Media';

  const rawPeriod = String(obj.lastCompletedPeriod || '').trim();
  const lastCompletedPeriod = /^\d{4}-\d{2}$/.test(rawPeriod) ? rawPeriod : '';
  const rawCompletedBy = String(obj.lastCompletedBy || '').trim();
  const lastCompletedBy = isValidTeamMember(rawCompletedBy) ? rawCompletedBy : '';
  const lastCompletedAt = String(obj.lastCompletedAt || '').trim().slice(0, 40);

  return {
    id,
    titulo,
    descripcion: String(obj.descripcion || '').trim().slice(0, 600),
    diaDelMes,
    diasAnticipacion,
    prioridad,
    creadoPor,
    areasDestino: uniqueAreas,
    activa: obj.activa !== false,
    lastCompletedPeriod,
    lastCompletedBy,
    lastCompletedAt,
  };
}

export function getPopupAlertsForMember(
  alerts: RecurringAlert[],
  member: TeamMember,
  dateParts: ArgentinaDateParts = getCurrentArgentinaDateParts()
): Array<{ alert: RecurringAlert; evaluation: MonthlyAlertEvaluation }> {
  const priorityOrder: Record<RecurringAlertPriority, number> = {
    Alta: 0,
    Media: 1,
    Baja: 2,
  };

  return alerts
    .filter((alert) => alert.areasDestino.includes(member))
    .map((alert) => ({
      alert,
      evaluation: evaluateAlertForMonth(alert, dateParts),
    }))
    .filter(({ evaluation }) => evaluation.shouldShowInPopup)
    .sort((a, b) => {
      if (a.evaluation.urgencyRank !== b.evaluation.urgencyRank) {
        return a.evaluation.urgencyRank - b.evaluation.urgencyRank;
      }
      if (a.evaluation.daysDiff !== b.evaluation.daysDiff) {
        return a.evaluation.daysDiff - b.evaluation.daysDiff;
      }
      return priorityOrder[a.alert.prioridad] - priorityOrder[b.alert.prioridad];
    });
}
