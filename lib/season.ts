import { addDaysToISO, formatDayMonth, formatMonthYear, monthName } from './dates';
import { computeTotals } from './achievements';
import { formatFlowValue } from './formatFlow';
import i18n from './i18n';
import { daysBetweenISO, daysIn, periodEnd, periodOf, previousRange, shiftPeriod, type Period } from './period';
import { riverKey } from './riverNames';
import { aggregateRivers, formatTime, paddledDays, statsForDays, type PeriodStats, type RiverStat } from './stats';
import type { Day, Difficulty, WaterLevel } from './types';

// La temporada vista por partes: cuánto hubo en cada mes, cómo va contra el
// período anterior y qué merece aparecer en el resumen.

export type Metric = keyof PeriodStats;

export const METRIC_ICON = {
  days: 'calendar-outline', laps: 'repeat-outline', timeMinutes: 'time-outline', km: 'speedometer-outline',
  rivers: 'water-outline', countries: 'globe-outline', avgRating: 'star-outline',
} as const satisfies Record<Metric, string>;

export function formatMetric(metric: Metric, value: number, language: string): string {
  // Desde diez horas los minutos ya no dicen nada.
  if (metric === 'timeMinutes') return formatTime(value >= 600 ? Math.round(value / 60) * 60 : Math.round(value));
  if (metric === 'km' || metric === 'avgRating') return formatFlowValue(Math.round(value * 10) / 10, language);
  return `${Math.round(value)}`;
}

// Lo mismo en tres o cuatro letras, para caber sobre una barra: "40m", "1,2h",
// "12h".
export function shortMetric(metric: Metric, value: number, language: string): string {
  if (value === 0) return '';
  if (metric === 'timeMinutes' && value < 60) return `${value}m`;
  const shown = metric === 'timeMinutes' ? value / 60 : value;
  return formatMetric('km', shown >= 10 ? Math.round(shown) : shown, language) + (metric === 'timeMinutes' ? 'h' : '');
}

export interface Bucket {
  label: string;
  from: string;
  to: string;
  stats: PeriodStats;
}

// Las barras de un período: los días de la semana, las semanas del mes o los
// meses del año. Las semanas se cortan en los bordes del mes.
export function bucketsOf(days: Day[], period: Period): Bucket[] {
  const end = periodEnd(period);
  const parts: { label: string; from: string; to: string }[] = [];
  if (period.type === 'year') {
    for (let i = 0; i < 12; i++) {
      const month = shiftPeriod(periodOf('month', period.start), i);
      parts.push({ label: monthName(i + 1), from: month.start, to: periodEnd(month) });
    }
  } else if (period.type === 'month') {
    for (let week = periodOf('week', period.start); week.start <= end; week = shiftPeriod(week, 1)) {
      const to = periodEnd(week);
      parts.push({ label: `S${parts.length + 1}`, from: week.start < period.start ? period.start : week.start, to: to > end ? end : to });
    }
  } else {
    const names = i18n.t('days.short', { returnObjects: true }) as string[];
    names.forEach((label, i) => { const day = addDaysToISO(period.start, i); parts.push({ label, from: day, to: day }); });
  }
  return parts.map((part) => ({ ...part, stats: statsForDays(daysBetweenISO(days, part.from, part.to)) }));
}

export interface DaysNote { diff: number; text: string }

// Lo que acompaña al número de días: la comparación con el período anterior,
// "6 más que en 2025 a esta fecha". Quien recién empieza no tiene con qué
// compararse: ahí va el último día que remó.
export function daysNote(days: Day[], period: Period, today: string): DaysNote {
  const mine = daysIn(days, period);
  if (!days.some((d) => d.date < period.start)) {
    const last = mine.map((d) => d.date).sort().pop();
    return { diff: 0, text: last ? i18n.t('stats.lastDay', { date: formatDayMonth(last) }) : '' };
  }
  const { period: before, from, to, partial } = previousRange(period, today);
  const diff = paddledDays(mine) - paddledDays(daysBetweenISO(days, from, to));
  const [year, month] = before.start.split('-').map(Number);
  // "en noviembre", pero "in November".
  const monthOnly = formatMonthYear(year, month).replace(` ${year}`, '');
  const name = period.type === 'year' ? `${year}` : i18n.language === 'es' ? monthOnly.toLowerCase() : monthOnly;
  const when = i18n.t(`stats.${partial ? 'whenSoFar' : 'when'}.${period.type}`, { name });
  const key = diff > 0 ? 'more' : diff < 0 ? 'fewer' : 'same';
  return { diff, text: i18n.t(`stats.change.${key}`, { n: Math.abs(diff), when }) };
}

export interface RaceDay {
  date: string;
  now: number | null; // null: todavía no llega
  before: number;
}

// El año contra el anterior: cuántos días remados llevabas en cada fecha. null si
// no hay contra qué correr: ni el año anterior ni, con días en este, una meta.
export function raceOf(days: Day[], year: Period, today: string, goal?: number): RaceDay[] | null {
  const datesIn = (period: Period) => [...new Set(daysIn(days, period).map((d) => d.date))].sort();
  const last = shiftPeriod(year, -1);
  const [mine, theirs] = [datesIn(year), datesIn(last)];
  if (theirs.length === 0 && !(goal && mine.length > 0)) return null;
  const race: RaceDay[] = [];
  const end = periodEnd(year);
  let now = 0;
  let before = 0;
  for (let date = year.start; date <= end; date = addDaysToISO(date, 1)) {
    const same = last.start.slice(0, 4) + date.slice(4);
    while (now < mine.length && mine[now] <= date) now++;
    while (before < theirs.length && theirs[before] <= same) before++;
    race.push({ date, now: date <= today ? now : null, before });
  }
  return race;
}

// Tus ríos del período, del que más bajaste al que menos.
export const topRivers = (days: Day[]): RiverStat[] =>
  aggregateRivers(days).sort((a, b) => b.laps - a.laps || b.timeMinutes - a.timeMinutes || b.km - a.km);

interface Moment { river: string; country: string; date: string }

export interface Recap {
  stats: PeriodStats;
  hardest: Difficulty | null;
  streak: number;
  rivers: RiverStat[];
  newRivers: number;   // los que nunca habías bajado; 0 si antes no había registro
  high: (Moment & { flow: number; level?: WaterLevel; readings: number }) | null; // readings: entre cuántas se eligió
  best: (Moment & { stars: number; note: string; section?: string }) | null;
}

export function recapOf(days: Day[], period: Period): Recap {
  const mine = daysIn(days, period);
  const totals = computeTotals(mine);
  const before = new Set(days.filter((d) => d.date < period.start).flatMap((d) => d.rivers).map((r) => riverKey(r.name, r.country)));
  const now = new Set(mine.flatMap((d) => d.rivers).map((r) => riverKey(r.name, r.country)));
  const laps = mine.flatMap((day) => day.rivers.flatMap((river) => river.laps.map((lap) => ({
    lap, moment: { river: river.name, country: river.country, date: day.date },
  }))));

  const measured = laps.filter(({ lap }) => lap.flow).sort((a, b) => b.lap.flow! - a.lap.flow!);
  const high = measured[0];
  // Con una sola bajada no hay cuál elegir. Entre iguales, la que comentaste.
  const best = laps.length < 2 ? undefined : laps.filter(({ lap }) => lap.stars > 0).sort((a, b) =>
    b.lap.stars - a.lap.stars || Number(!!b.lap.note) - Number(!!a.lap.note) || b.moment.date.localeCompare(a.moment.date))[0];

  return {
    stats: statsForDays(mine),
    hardest: totals.hardestClass,
    streak: totals.longestStreak,
    rivers: topRivers(mine),
    newRivers: before.size === 0 ? 0 : Array.from(now).filter((key) => !before.has(key)).length,
    high: high ? { ...high.moment, flow: high.lap.flow!, level: high.lap.waterLevel, readings: measured.length } : null,
    best: best ? { ...best.moment, stars: best.lap.stars, note: best.lap.note, section: best.lap.section } : null,
  };
}
