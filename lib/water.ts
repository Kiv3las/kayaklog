import { addDaysToISO, todayISO } from './dates';
import type { Lap, WaterLevel } from './types';

// Water level shared by the add form and the river detail. Ordinal so laps can
// be compared ("most/least water"); each level has a color and an i18n key.
export const WATER_LEVELS: WaterLevel[] = ['bajo', 'medio', 'alto', 'crecida'];

export const WATER_LEVEL_RANK: Record<WaterLevel, number> = {
  bajo: 1, medio: 2, alto: 3, crecida: 4,
};

export const WATER_LEVEL_COLOR: Record<WaterLevel, string> = {
  bajo: '#5ac8fa',    // light blue — low
  medio: '#0a84ff',   // blue — normal
  alto: '#0066cc',    // deep blue — high
  crecida: '#ff9500', // orange — flood
};

export const WATER_LEVEL_I18N: Record<WaterLevel, string> = {
  bajo: 'water.bajo', medio: 'water.medio', alto: 'water.alto', crecida: 'water.crecida',
};

// Pasado este plazo se deja de intentar: ya no es falta de señal.
const WAIT_DAYS = 30;

// ¿Esta bajada todavía espera su caudal?
export function isWaiting(lap: Pick<Lap, 'flow' | 'flowPending'>): boolean {
  return !lap.flow && !!lap.flowPending && addDaysToISO(lap.flowPending, WAIT_DAYS) >= todayISO();
}

export function waterRank(level?: WaterLevel): number {
  return level ? WATER_LEVEL_RANK[level] : 0;
}

// Para ordenar las bajadas de un río por agua. Si todas las que anotaron algo
// tienen caudal, manda el número; si no, el nivel a ojo. null: no se sabe.
export function waterAmount(laps: Pick<Lap, 'flow' | 'waterLevel'>[]) {
  const byFlow = laps.every((l) => l.flow || !l.waterLevel);
  return ({ flow, waterLevel }: Pick<Lap, 'flow' | 'waterLevel'>): number | null => {
    if (byFlow) return flow || null;
    return waterLevel ? waterRank(waterLevel) * 100_000 + (flow ?? 0) : null;
  };
}
