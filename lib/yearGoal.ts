import { daysBetween } from './dates';
import i18n from './i18n';
import type { Line } from './mascot';
import { daysBetweenISO } from './period';
import { paddledDays } from './stats';
import type { Day } from './types';

// La meta del año: cuántos días quieres remar. Cada año tiene la suya, y en
// diciembre ya se puede poner la del que viene.

export type YearGoals = Record<string, number>; // { "2027": 52 }

export const MOST_DAYS = 365;

// Lo que llega de la cuenta, sin nada que no sea una meta.
export function cleanGoals(raw: unknown): YearGoals {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw).filter(([year, goal]) =>
    /^\d{4}$/.test(year) && Number.isInteger(goal) && goal > 0 && goal <= MOST_DAYS));
}

const yearOf = (iso: string) => Number(iso.slice(0, 4));

// Los años a los que se les puede poner meta.
export function yearsToPlan(today: string): number[] {
  const year = yearOf(today);
  return today.slice(5, 7) === '12' ? [year, year + 1] : [year];
}

// De qué año es la meta que va junto a los días de `year`. En diciembre, si este no
// tiene, la que importa es la del que viene. null: un año que pasó sin meta.
export function goalYear(goals: YearGoals, year: number, today: string): number | null {
  if (goals[year]) return year;
  return year === yearOf(today) ? yearsToPlan(today).at(-1)! : null;
}

export interface GoalProgress {
  year: number;
  goal: number;
  done: number;     // días remados
  left: number;     // los que faltan
  daysLeft: number; // los que quedan para remar: hoy cuenta si aún no lo remaste
  ahead: boolean;   // el año todavía no parte
}

export function goalProgress(days: Day[], year: number, goal: number, today: string): GoalProgress {
  const [first, last] = [`${year}-01-01`, `${year}-12-31`];
  const from = today < first ? first : today;
  const done = paddledDays(daysBetweenISO(days, first, last));
  const daysLeft = today > last ? 0 : daysBetween(from, last) + (days.some((d) => d.date === from) ? 0 : 1);
  return { year, goal, done, left: Math.max(0, goal - done), daysLeft, ahead: today < first };
}

// Cómo queda la meta al anotar un día nuevo. null si no la mueve, si ya estaba
// cumplida o si el año terminó sin llegar.
export function goalAfter(goals: YearGoals | null, before: Day[], after: Day[], date: string, today: string): GoalProgress | null {
  const goal = goals?.[yearOf(date)];
  if (!goal || before.some((d) => d.date === date)) return null;
  const now = goalProgress(after, yearOf(date), goal, today);
  return now.done === goal || (now.left > 0 && now.daysLeft > 0) ? now : null;
}

// ── Ritmo ──

export interface Pace { n: number; per: 'week' | 'month' }

const LENGTH = { week: 7, month: 30.4 } as const;
const byMonth = (daysLeft: number) => daysLeft >= 60; // con menos, "al mes" ya no dice nada

// Con qué ritmo alcanza, en días enteros: "n por semana" o "n al mes", el que menos
// se pasa. Con dos semanas o menos, o si ya no alcanza, ninguno: ahí dice más
// cuántos días quedan.
export function paceFor({ left, daysLeft }: Pick<GoalProgress, 'left' | 'daysLeft'>): Pace | null {
  if (left === 0 || daysLeft <= 14 || left > daysLeft) return null;
  const enough = (per: Pace['per']): Pace => ({ per, n: Math.ceil((left * LENGTH[per]) / daysLeft - 1e-9) });
  const [week, month] = [enough('week'), enough('month')];
  // Cuatro al mes se dice "1 por semana".
  return byMonth(daysLeft) && month.n !== 4 && month.n / LENGTH.month < week.n / LENGTH.week ? month : week;
}

export const paceText = ({ n, per }: Pace): string => i18n.t(`goal.${per}`, { n });

const NAMED: Pace[] = [{ n: 1, per: 'month' }, { n: 2, per: 'month' }, { n: 1, per: 'week' }, { n: 2, per: 'week' }];

type Standing = Pick<GoalProgress, 'done' | 'daysLeft'>;

// Metas con nombre: a cuántos días llegas con ese ritmo de aquí a fin de año.
export function namedGoals({ done, daysLeft }: Standing): { pace: Pace; goal: number }[] {
  return NAMED
    .filter(({ per }) => per === 'week' || byMonth(daysLeft))
    .map((pace) => ({ pace, goal: done + Math.floor((pace.n * daysLeft) / LENGTH[pace.per]) }))
    .filter(({ goal }) => goal > done && goal <= MOST_DAYS);
}

// Con cuál parte quien todavía no tiene: un día por semana.
export const suggestGoal = ({ done, daysLeft }: Standing) =>
  Math.min(MOST_DAYS, done + Math.max(1, Math.floor(daysLeft / LENGTH.week)));

// ── Textos ──

// La línea bajo los días: con qué ritmo llegas, o cómo terminó.
export function goalText(progress: GoalProgress, today: string): string {
  const { year, goal, done, left, daysLeft, ahead } = progress;
  if (ahead) return i18n.t('goal.startsIn', { year, count: daysBetween(today, `${year}-01-01`) });
  if (left === 0) return done > goal ? i18n.t('goal.passed', { goal, extra: done - goal }) : i18n.t('goal.met', { goal });
  if (daysLeft === 0) return i18n.t('goal.missed', { goal });
  const pace = paceFor(progress);
  return pace ? i18n.t('goal.withPace', { goal, pace: paceText(pace) }) : i18n.t('goal.runningOut', { goal, year, count: daysLeft });
}

// Lo que dice el kayakista mientras eliges, según cuántos días por semana pide.
export function goalLine({ left, daysLeft }: Pick<GoalProgress, 'left' | 'daysLeft'>): Line {
  if (left > 0 && left === daysLeft) return 'doctor'; // una vez al día
  const weekly = left === 0 ? 0 : left / (daysLeft / LENGTH.week);
  return weekly < 0.5 ? 'doBetter' : weekly < 2 ? 'lockIn' : weekly < 4 ? 'job' : 'giveBreak';
}
