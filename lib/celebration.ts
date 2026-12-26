import { computeAchievements, type Achievement, type AchievementsResult } from './achievements';
import { andMore, linesAbout, type Line } from './mascot';
import type { GoalCountry } from './riverGoals';
import { riverKey } from './riverNames';
import type { Day, WaterLevel } from './types';

// Qué mostrar después de guardar: el número de bajada en ese río, los logros
// recién desbloqueados o, si no hubo, el que está más cerca.

export interface SavedSummary {
  river: string;
  country: string;
  station?: string;
  lapNumber: number;     // número de la última bajada en ese río
  laps: number;          // cuántas se guardaron ahora
  rivers: number;
  km: number;
  minutes: number;
  stars: number;         // de la última bajada, igual que el agua
  flow?: number;
  level?: WaterLevel;
  unlocked: Achievement[];
  countries: GoalCountry[]; // avance de ríos por país, ya contando esta bajada
  next: Achievement | null;
  lines: Line[]; // lo que comenta el kayakista
}

export function summarize(before: Day[], after: Day[], added: Day): SavedSummary {
  const river = added.rivers[added.rivers.length - 1];
  const key = riverKey(river.name, river.country);
  let lapNumber = 0;
  for (const day of after) {
    for (const r of day.rivers) if (riverKey(r.name, r.country) === key) lapNumber += r.laps.length;
  }
  const laps = added.rivers.flatMap((r) => r.laps);
  const last = river.laps[river.laps.length - 1];

  const had = new Set(all(computeAchievements(before)).filter((a) => a.unlocked).map((a) => a.id));
  const result = computeAchievements(after);
  const now = all(result);
  // Los ríos legendarios no avanzan de a poco: solo cuentan metas con número.
  const next = now
    .filter((a) => !a.unlocked && a.category !== 'river' && a.category !== 'class' && a.current > 0)
    .sort((a, b) => b.current / b.target - a.current / a.target)[0] ?? null;

  return {
    river: river.name,
    country: river.country,
    station: river.station,
    lapNumber,
    laps: laps.length,
    rivers: added.rivers.length,
    km: Math.round(laps.reduce((sum, l) => sum + l.km, 0) * 10) / 10,
    minutes: laps.reduce((sum, l) => sum + l.hours * 60 + l.minutes, 0),
    stars: last.stars,
    flow: last.flow,
    level: last.waterLevel,
    unlocked: now.filter((a) => a.unlocked && !had.has(a.id)),
    countries: result.countries,
    next,
    lines: andMore(linesAbout(after.find((d) => d.date === added.date) ?? added, before, added)),
  };
}

const all = ({ sections }: AchievementsResult): Achievement[] => [...sections.allTime, ...sections.yearly, ...sections.rivers];
