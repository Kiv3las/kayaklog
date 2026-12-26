import { countryByCode } from './countries';
import { baseName, foldText, riverCore, riverKey } from './riverNames';
import type { Day, River } from './types';

// Ríos que valen un logro, por país. Para sumar uno basta escribirlo aquí:
// aparece en Logros y también al buscar un río para registrarlo.
export interface RiverGoal {
  key: string;
  name: string;
  country: string;
  legendary: boolean;
  cores: string[]; // formas de escribirlo, listas para comparar
  folded: string;
}

const LEGENDARY: Record<string, string[]> = {
  CL: [
    'Futaleufú', 'Fuy', 'Palguín', 'Nevados', 'Puesco', 'Puelo', 'Trancura', 'Claro', 'Blanco',
    'Baker', 'Pascua', 'Bravo', 'Mayer', 'Cuervo',
  ],
  US: ['Fantasy Falls', 'Upper Cherry', 'Little White Salmon', 'Royal Gorge'],
  CA: ['Stikine'],
  NO: ['Rauma', 'Sogndal', 'Glomåga'],
  IS: ['Keldua'],
  NP: ['Humla Karnali'],
  PK: ['Indus'],
  TJ: ['Muksu'],
  KG: ['Sary-Jaz'],
  RU: ['Bashkaus'],
  ZM: ['Zambezi'],
  MG: ['Ikopa'],
  NZ: ['Kaituna'],
};

const CLASSICS: Record<string, string[]> = {
  // Los que faltaban y los demás que tienen estación de caudal en la app.
  CL: [
    'Volcán', 'Yeso', 'Tomatita', 'Newen', 'Maipo', 'Colorado', 'Teno', 'Maule', 'Achibueno', 'Ñuble',
    'Laja', 'Bío Bío', 'Liucura', 'Carhuello', 'San Pedro', 'Gol Gol', 'Palena', 'Cisnes',
  ],
  AR: ['Manso', 'Mendoza', 'Atuel', 'Aluminé'],
  PE: ['Apurímac', 'Colca', 'Cotahuasi', 'Marañón'],
  EC: ['Quijos', 'Misahuallí', 'Jondachi', 'Hollín'],
  CO: ['Samaná', 'Fonce', 'Suárez', 'Chicamocha'],
  CR: ['Pacuare', 'Reventazón', 'Sarapiquí'],
  MX: ['Alseseca', 'Santo Domingo', 'Antigua'],
  US: ['Gauley', 'Colorado', 'Green', 'North Fork Payette', 'Chattooga', 'Arkansas', 'Youghiogheny'],
  CA: ['Ottawa', 'Magpie', 'Cheakamus', 'Kicking Horse'],
  NO: [
    'Sjoa', 'Raundalselva', 'Driva', 'Jori', 'Ulvåa', 'Otta', 'Bøvra', 'Valldøla', 'Jostedøla', 'Utla', 'Lærdalselva',
    'Teigdalselva', 'Myrkdalselvi', 'Etna',
  ],
  IS: ['Hvítá'],
  CH: ['Verzasca', 'Vorderrhein', 'Inn', 'Simme', 'Saane'],
  AT: ['Ötztaler Ache', 'Sanna', 'Salza', 'Lieser', 'Inn'],
  FR: ['Ubaye', 'Guil', 'Guisane', 'Durance', 'Verdon'],
  IT: ['Sesia', 'Noce', 'Egua', 'Passirio', 'Dora Baltea'],
  SI: ['Soča', 'Koritnica', 'Sava'],
  ES: ['Noguera Pallaresa', 'Gállego', 'Ésera', 'Miño'],
  PT: ['Paiva'],
  GB: ['Dart', 'Etive', 'Tryweryn', 'Orchy', 'Tees'],
  DE: ['Loisach', 'Ammer', 'Isar'],
  TR: ['Çoruh'],
  NP: ['Marsyangdi', 'Sun Kosi', 'Kali Gandaki', 'Dudh Kosi'],
  IN: ['Siang', 'Zanskar'],
  PK: ['Braldu'],
  RU: ['Chulyshman', 'Katun', 'Chuya'],
  UG: ['White Nile'],
  NZ: ['Hokitika', 'Whataroa', 'Arahura', 'Rangitata'],
  AU: ['Franklin', 'Tully', 'North Johnstone'],
};

// Otras formas en que alguien anota el mismo río.
const ALSO: Record<string, string[]> = {
  Fuy: ['Fui'],
  'Bío Bío': ['Biobío'],
  'Gol Gol': ['Golgol'],
  Carhuello: ['Dirty Toilet'],
  Colorado: ['Grand Canyon'],
  Youghiogheny: ['Yough'],
  'Ötztaler Ache': ['Ötz', 'Oetz'],
  Passirio: ['Passer'],
  'White Nile': ['Nilo Blanco', 'Nile'],
  // Así los escribe NVE, la red que los mide.
  Jori: ['Jora'],
  Bøvra: ['Bøvri'],
  Valldøla: ['Valldalselva'],
  Jostedøla: ['Jostedalselva'],
};

const padded = (name: string) => ` ${riverCore(name)} `;
const spellings = (name: string) => [name, ...(ALSO[name] ?? [])];

// Por país, en el orden en que están escritos arriba; en cada uno, los
// legendarios primero.
export const RIVER_GOALS: RiverGoal[] = [...new Set([...Object.keys(CLASSICS), ...Object.keys(LEGENDARY)])]
  .flatMap((country) => {
    const legends = LEGENDARY[country] ?? [];
    return [...legends, ...(CLASSICS[country] ?? [])].map((name, i) => ({
      key: riverKey(name, country), name, country, legendary: i < legends.length,
      cores: spellings(name).map(padded), folded: foldText(name),
    }));
  });

interface Logged { river: Pick<River, 'name' | 'country'>; core: string; folded: string; runs: number }

// ¿Este río del registro cumple el logro? "Alto Fuy" vale por Fuy; el Colorado
// de Estados Unidos no vale por el de Chile.
function counts(goal: RiverGoal, { river, core, folded }: Logged): boolean {
  if (river.country === goal.country && goal.cores.some((n) => core.includes(n))) return true;
  // Los legendarios ya se ganaban con cualquier parte del nombre ("Futa") y en
  // cualquier país. Sigue igual para que nadie pierda uno que ya tiene.
  return goal.legendary && folded.length >= 3 && (folded.includes(goal.folded) || goal.folded.includes(folded));
}

export interface GoalProgress {
  runs: number;
  river?: Pick<River, 'name' | 'country'>; // el que más bajaste, tal como lo anotaste
}

// Cuántas bajadas tuyas cuentan para cada río, en el orden de RIVER_GOALS.
export function progressPerGoal(days: Day[]): GoalProgress[] {
  const logged = new Map<string, Logged>();
  for (const day of days) {
    for (const { name, country, laps } of day.rivers) {
      const id = `${name}|${country}`;
      const row = logged.get(id) ?? { river: { name, country }, core: padded(baseName(name)), folded: foldText(name), runs: 0 };
      row.runs += Math.max(1, laps.length);
      logged.set(id, row);
    }
  }
  const mostRun = [...logged.values()].sort((a, b) => b.runs - a.runs);
  return RIVER_GOALS.map((goal) => {
    const mine = mostRun.filter((l) => counts(goal, l));
    return { runs: mine.reduce((sum, l) => sum + l.runs, 0), river: mine[0]?.river };
  });
}

// Ríos con logro que calzan con lo escrito en el buscador del registro.
export function searchGoals(query: string, limit: number): RiverGoal[] {
  const words = riverCore(query);
  if (words.length < 2) return [];
  return RIVER_GOALS
    .filter((g) => g.cores.some((core) => core.includes(` ${words}`)))
    // Primero los que empiezan así: "ba" debe dar Baker antes que Dora Baltea.
    .sort((a, b) => Number(!a.folded.startsWith(words)) - Number(!b.folded.startsWith(words)))
    .slice(0, limit);
}

export interface GoalCountry { code: string; name: string; flag: string; done: number; total: number }

// Avance por país: primero donde ya remaste, el resto en el orden de la lista.
export function goalCountries(earned: { country: string; unlocked: boolean }[]): GoalCountry[] {
  const found = new Map<string, GoalCountry>();
  for (const { country, unlocked } of earned) {
    const { name, flag } = countryByCode[country];
    const row = found.get(country) ?? { code: country, name, flag, done: 0, total: 0 };
    row.total++;
    if (unlocked) row.done++;
    found.set(country, row);
  }
  return [...found.values()].sort((a, b) => b.done - a.done);
}
