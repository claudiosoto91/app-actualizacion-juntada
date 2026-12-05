import { DEFAULT_COMPANY_CONFIG, type BonusTicketState } from '../types';
import { createDefaultCalendarConfig } from '../types/calendar';

const MONTH_SHORT_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

function getIsoWeekNumber(date: Date): number {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function buildWeekLabel(monday: Date): string {
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const weekNum = getIsoWeekNumber(monday);
  const d1 = String(monday.getDate()).padStart(2, '0');
  const d2 = String(sunday.getDate()).padStart(2, '0');
  const m1 = MONTH_SHORT_ES[monday.getMonth()];
  const m2 = MONTH_SHORT_ES[sunday.getMonth()];
  const y2 = sunday.getFullYear();
  if (m1 === m2) {
    return `Semana ${weekNum} · ${d1} al ${d2} ${m2} ${y2}`;
  }
  return `Semana ${weekNum} · ${d1} ${m1} al ${d2} ${m2} ${y2}`;
}

function buildDynamicPlanWeeks(referenceDate: Date = new Date()): string[] {
  const day = referenceDate.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const currentMonday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + diffToMonday
  );

  return [-1, 0, 1, 2].map((offset) => {
    const monday = new Date(currentMonday);
    monday.setDate(currentMonday.getDate() + offset * 7);
    return buildWeekLabel(monday);
  });
}

const now = new Date();

export const CURRENT_PERIOD = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

export const PLAN_WEEKS = buildDynamicPlanWeeks(now);

export const CURRENT_PLAN_WEEK = PLAN_WEEKS[1];

export const SEED_DATA: BonusTicketState = {
  config: { ...DEFAULT_COMPANY_CONFIG },
  calendarConfig: createDefaultCalendarConfig(),
  calendarLinks: [],
  recurringAlerts: [],
  companies: [],
  tasks: [],
  planTasks: [],
  payments: [],
  metaReports: [],
  marketingLogs: [],
  marketingEspeciales: [],
  marketingReelsSorteos: [],
  fidelizaciones: [],
  companyActivities: [],
  cobranzaEvents: [],
  cobranzaResets: [],
};
