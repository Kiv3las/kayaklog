import { addDaysToISO, formatMonthYear, isoFromDate, mondayOf, parseDateISO, weekRangeLabel } from './dates';
import type { Day, StatsPeriodType } from './types';

// Una semana (de lunes a domingo), un mes o un año. Se identifica por su primer
// día, así dos períodos iguales se comparan como texto.
export interface Period {
  type: StatsPeriodType;
  start: string; // YYYY-MM-DD
}

export function periodOf(type: StatsPeriodType, iso: string): Period {
  if (type === 'week') return { type, start: isoFromDate(mondayOf(parseDateISO(iso))) };
  return { type, start: type === 'month' ? `${iso.slice(0, 7)}-01` : `${iso.slice(0, 4)}-01-01` };
}

export function shiftPeriod({ type, start }: Period, by: number): Period {
  if (type === 'week') return { type, start: addDaysToISO(start, by * 7) };
  const [year, month] = start.split('-').map(Number);
  return { type, start: isoFromDate(type === 'month' ? new Date(year, month - 1 + by, 1, 12) : new Date(year + by, 0, 1, 12)) };
}

export const periodEnd = (period: Period) => addDaysToISO(shiftPeriod(period, 1).start, -1);

export const daysBetweenISO = (days: Day[], from: string, to: string) => days.filter((d) => d.date >= from && d.date <= to);

export const daysIn = (days: Day[], period: Period) => daysBetweenISO(days, period.start, periodEnd(period));

export function periodLabel({ type, start }: Period): string {
  if (type === 'week') return weekRangeLabel(parseDateISO(start));
  const [year, month] = start.split('-').map(Number);
  return type === 'month' ? formatMonthYear(year, month) : `${year}`;
}

// El período anterior. Si este va a medias, solo hasta la misma altura: comparar
// diez días de diciembre con todo noviembre siempre saldría perdiendo.
export function previousRange(period: Period, today: string): { period: Period; from: string; to: string; partial: boolean } {
  const before = shiftPeriod(period, -1);
  const partial = today >= period.start && today < periodEnd(period);
  // Al 31 le corresponde un "30 de noviembre" y un "31": como texto da lo mismo.
  const to = !partial ? periodEnd(before)
    : period.type === 'week' ? addDaysToISO(before.start, (parseDateISO(today).getDay() + 6) % 7)
    : period.type === 'month' ? before.start.slice(0, 8) + today.slice(8)
    : before.start.slice(0, 4) + today.slice(4);
  return { period: before, from: before.start, to, partial };
}
