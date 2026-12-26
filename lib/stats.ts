import { Day, Lap, River } from './types';
import { cleanRiverName, preferredName, riverKey } from './riverNames';

export interface PeriodStats {
  km: number;
  timeMinutes: number;
  laps: number;
  days: number;
  rivers: number;
  countries: number;
  avgRating: number;
}

function lapMinutes(lap: Lap): number {
  return lap.hours * 60 + lap.minutes;
}

// Los días remados son fechas: anotar dos veces la misma no suma otro.
export const paddledDays = (days: Day[]): number => new Set(days.map((d) => d.date)).size;

function computeStats(days: Day[]): PeriodStats {
  let km = 0;
  let timeMinutes = 0;
  let laps = 0;
  let totalStars = 0;
  let ratedLaps = 0;
  const riverSet = new Set<string>();
  const countrySet = new Set<string>();

  for (const day of days) {
    for (const river of day.rivers) {
      riverSet.add(riverKey(river.name, river.country));
      countrySet.add(river.country);
      for (const lap of river.laps) {
        km += lap.km;
        timeMinutes += lapMinutes(lap);
        laps++;
        if (lap.stars > 0) {
          totalStars += lap.stars;
          ratedLaps++;
        }
      }
    }
  }

  return {
    km: Math.round(km * 10) / 10,
    timeMinutes,
    laps,
    days: paddledDays(days),
    rivers: riverSet.size,
    countries: countrySet.size,
    avgRating: ratedLaps > 0 ? Math.round((totalStars / ratedLaps) * 10) / 10 : 0,
  };
}

export function statsForDays(days: Day[]): PeriodStats {
  return computeStats(days);
}

export function formatTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export interface RiverStat {
  name: string;
  country: string;
  difficulty: string;
  sections: string[];
  km: number;
  laps: number;
  timeMinutes: number;
  avgRating: number;
}

export function aggregateRivers(days: Day[]): RiverStat[] {
  interface Accum {
    spellings: Map<string, number>;
    country: string;
    difficulty: string;
    sections: Set<string>;
    km: number;
    laps: number;
    timeMinutes: number;
    totalStars: number;
    ratedLaps: number;
  }
  const map = new Map<string, Accum>();

  for (const day of days) {
    for (const river of day.rivers) {
      const key = riverKey(river.name, river.country);
      let acc = map.get(key);
      if (!acc) {
        acc = {
          spellings: new Map(),
          country: river.country,
          difficulty: river.laps[0]?.difficulty ?? 'III',
          sections: new Set<string>(),
          km: 0, laps: 0, timeMinutes: 0,
          totalStars: 0, ratedLaps: 0,
        };
        map.set(key, acc);
      }
      const name = cleanRiverName(river.name);
      acc.spellings.set(name, (acc.spellings.get(name) ?? 0) + 1);
      for (const lap of river.laps) {
        acc.km += lap.km;
        acc.timeMinutes += lap.hours * 60 + lap.minutes;
        acc.laps++;
        if (lap.stars > 0) { acc.totalStars += lap.stars; acc.ratedLaps++; }
        if (lap.section && lap.section !== '' && lap.section !== 'todo') {
          acc.sections.add(lap.section);
        }
      }
    }
  }

  return Array.from(map.values())
    .map((a) => ({
      name: preferredName(a.spellings),
      country: a.country,
      difficulty: a.difficulty,
      sections: Array.from(a.sections),
      km: Math.round(a.km * 10) / 10,
      laps: a.laps,
      timeMinutes: a.timeMinutes,
      avgRating: a.ratedLaps > 0 ? Math.round((a.totalStars / a.ratedLaps) * 10) / 10 : 0,
    }))
    .sort((a, b) => b.km - a.km);
}
