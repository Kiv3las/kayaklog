import { addDaysToISO, daysBetween, parseDateISO } from './dates';
import { riverKey } from './riverNames';
import { computeStreaks } from './streak';
import type { Day, Difficulty, River } from './types';

// Qué dice el kayakista y con qué cara. El texto de cada frase está en
// `mascot.*` de los idiomas; aquí se decide cuál toca. Para sumar una: su texto
// en los dos idiomas, su cara en MOOD y el momento en que la dice más abajo.

export type Mood = 'calm' | 'cheer' | 'tease' | 'wait';

const MOOD = {
  svenFlow: 'cheer',
  church: 'cheer',
  doctor: 'cheer',
  passport: 'cheer',
  newRecord: 'cheer',
  goalReached: 'cheer',
  fiveStars: 'cheer',
  oneMore: 'tease',
  shuttleKeys: 'wait',
  riverCalled: 'cheer',
  checkFlow: 'tease',
  spiderweb: 'wait',
  drySuit: 'calm',
  indus: 'tease',
  giveBreak: 'tease',
  roughDay: 'tease',
  doBetter: 'tease',
  remembered: 'tease',
  rockGarden: 'tease',
  sameRiver: 'tease',
  noPaddle: 'wait',
  flood: 'wait',
  job: 'wait',
  lockIn: 'calm',
} as const satisfies Record<string, Mood>;

export type Line = keyof typeof MOOD;

export const moodOf = (line: Line): Mood => MOOD[line];

const isSunday = (iso: string) => parseDateISO(iso).getDay() === 0;

const keyOf = (r: River) => riverKey(r.name, r.country);

// En las tres que siguen, `earlier` son los días de río anteriores, del más
// nuevo al más antiguo.

// ¿Este día rompe tu récord de días seguidos? Solo el día en que lo pasa: si
// no, en un viaje largo diría lo mismo todas las tardes.
function breaksRecord(day: Day, earlier: Day[]): boolean {
  const dates = new Set(earlier.map((d) => d.date));
  let start = day.date;
  let run = 1;
  for (let prev = addDaysToISO(start, -1); dates.has(prev); prev = addDaysToISO(start, -1)) { start = prev; run++; }
  const record = computeStreaks(earlier.filter((d) => d.date < start)).longest;
  return record > 0 && run === record + 1;
}

// La primera de la temporada: la del año nuevo, si venías de una semana sin
// remar, o la de volver después de dos meses.
function startsSeason(day: Day, earlier: Day[]): boolean {
  const last = earlier[0]?.date;
  if (!last) return false;
  const away = daysBetween(last, day.date);
  return away >= 60 || (away >= 7 && last.slice(0, 4) !== day.date.slice(0, 4));
}

// Cada tercer día de río seguido en el mismo.
function sameRiverAgain(day: Day, earlier: Day[]): boolean {
  const [key, another] = new Set(day.rivers.map(keyOf));
  if (!key || another) return false;
  const change = earlier.findIndex((d) => !d.rivers.some((r) => keyOf(r) === key));
  return (1 + (change === -1 ? earlier.length : change)) % 3 === 0;
}

// Lo que merece comentario en un día de río, de lo más raro a lo más común.
// `day` es todo lo de ese día; `past`, el registro antes de anotar `logged`.
export function linesAbout(day: Day, past: Day[] = [], logged: Day = day): Line[] {
  const rivers = new Set(day.rivers.map(keyOf));
  const been = new Set(past.flatMap((d) => d.rivers.map((r) => r.country)));
  const laps = logged.rivers.flatMap((r) => r.laps);
  const ran = (...classes: Difficulty[]) => laps.some((l) => l.difficulty && classes.includes(l.difficulty));
  // Si el día ya estaba anotado, esto se dijo entonces: la segunda bajada de la
  // tarde ya no es tu día número 50.
  const isNew = past.every((d) => d.date !== day.date);
  const earlier = isNew ? past.filter((d) => d.date < day.date).sort((a, b) => (a.date < b.date ? 1 : -1)) : [];

  const lines: (Line | false)[] = [
    isNew && (past.length + 1) % 50 === 0 && 'job',
    been.size > 0 && logged.rivers.some((r) => !been.has(r.country)) && 'passport',
    breaksRecord(day, earlier) && 'newRecord',
    startsSeason(day, earlier) && 'remembered',
    rivers.size > 2 && 'svenFlow',
    laps.some((l) => l.waterLevel === 'crecida') && 'flood',
    ran('IV') && 'indus',
    isSunday(day.date) && 'church',
    ran('V', 'VI') && 'giveBreak',
    sameRiverAgain(day, earlier) && 'sameRiver',
    laps.some((l) => l.waterLevel === 'bajo') && 'rockGarden',
    laps.some((l) => l.stars > 0 && l.stars < 3) && 'roughDay',
    laps.at(-1)?.stars === 5 && 'fiveStars',
    rivers.size === 1 && day.rivers.reduce((n, r) => n + r.laps.length, 0) >= 3 && 'oneMore',
    ran('I', 'II') && !ran('III', 'IV', 'V', 'VI') && 'doBetter',
    'doctor',
  ];
  return lines.filter((line) => line !== false);
}

// Las que vienen bien cualquier día: siguen saliendo mientras lo tocas.
const ANYTIME: Line[] = [
  'lockIn', 'shuttleKeys', 'riverCalled', 'checkFlow', 'drySuit', 'giveBreak', 'doBetter', 'doctor',
];
export const andMore = (lines: Line[]): Line[] => [...new Set([...lines, ...ANYTIME])];

// Lo que dice en Inicio según cuánto llevas sin remar. La primera es la que
// muestra; tocándolo pasan las demás.
export function linesForHome(days: Day[], today: string): Line[] {
  const now = days.find((d) => d.date === today);
  if (now) return andMore(linesAbout(now, days.filter((d) => d !== now)));

  const last = days.reduce((max, d) => (d.date > max ? d.date : max), '');
  const away = last ? daysBetween(last, today) : Infinity;
  // Rota con la fecha: cada día abre con otra, pero durante el día es la misma.
  const turn = daysBetween('2026-01-01', today);
  const lines = rotate<Line>(
    away >= 30 ? ['noPaddle', 'spiderweb', 'riverCalled', 'checkFlow']
      : away >= 7 ? ['doBetter', 'spiderweb', 'noPaddle', 'lockIn', 'riverCalled']
        : ['lockIn', 'doctor', 'shuttleKeys', 'checkFlow', 'drySuit', 'riverCalled', 'giveBreak'],
    turn,
  );
  return andMore(isSunday(today) ? ['church', ...lines] : lines);
}

function rotate<T>(list: T[], by: number): T[] {
  const start = by % list.length;
  return [...list.slice(start), ...list.slice(0, start)];
}

// Cada cuántos cambios de pestaña cruza la pantalla por la cascada: entre 3 y 6,
// para que sorprenda sin cansar.
let changesLeft = 3;
export function timeToFall(random: () => number = Math.random): boolean {
  changesLeft -= 1;
  if (changesLeft > 0) return false;
  changesLeft = 3 + Math.floor(random() * 4);
  return true;
}
