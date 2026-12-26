import { useMemo, useSyncExternalStore } from 'react';
import type { User } from '@supabase/supabase-js';
import { loadGoals, saveGoals } from './storage';
import { supabase } from './supabase';
import type { Day } from './types';
import { cleanGoals, goalProgress, goalYear, type GoalProgress, type YearGoals } from './yearGoal';

// Dónde vive la meta de cada año: en el perfil de la cuenta, junto al nombre, así te
// sigue a otro teléfono. Este guarda una copia, para verla y cambiarla sin señal.

export interface SavedGoals {
  goals: YearGoals;
  unsent: string[]; // años con un cambio que la cuenta no tiene
}

const NONE: SavedGoals = { goals: {}, unsent: [] };

let userId: string | null = null;
let state: SavedGoals | null = null; // null: todavía no se lee
const listeners = new Set<() => void>();

function publish(next: SavedGoals | null) {
  state = next;
  for (const notify of listeners) notify();
}

function keep(next: SavedGoals) {
  publish(next);
  if (userId) void saveGoals(next, userId);
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
export const useYearGoals = (): YearGoals | null => useSyncExternalStore(subscribe, () => state)?.goals ?? null;

export interface ShownGoal {
  year: number;
  progress: GoalProgress | null; // null: ese año aún no tiene meta
}

// La meta que va junto a los días de un año; null si no hay ninguna que mostrar.
export function useGoalBeside(days: Day[], year: number, today: string): ShownGoal | null {
  const goals = useYearGoals();
  return useMemo(() => {
    const of = goals && goalYear(goals, year, today);
    return of ? { year: of, progress: goals[of] ? goalProgress(days, of, goals[of], today) : null } : null;
  }, [goals, days, year, today]);
}

// Lo de la cuenta, con lo que cambiaste aquí y todavía no le llega.
function merge(account: YearGoals, { goals, unsent }: SavedGoals): YearGoals {
  const merged = { ...account };
  for (const year of unsent) {
    if (goals[year]) merged[year] = goals[year];
    else delete merged[year];
  }
  return merged;
}

// De a uno: dos envíos cruzados podrían deshacer un cambio.
let turn: Promise<void> = Promise.resolve();
const inTurn = (work: () => Promise<void>) => (turn = turn.then(work).catch(() => {}));

// Abre las metas de una cuenta, o las pone al día si ya estaban; null al cerrar
// sesión.
export function openGoals(user: Pick<User, 'id' | 'updated_at' | 'user_metadata'> | null): Promise<void> {
  const id = user?.id ?? null;
  if (id !== userId) {
    userId = id;
    publish(null);
  }
  return inTurn(async () => {
    if (!user || id !== userId) return;
    if (!state) {
      const saved = await loadGoals(user.id);
      if (id !== userId) return;
      publish(saved ?? NONE);
    }
    // Al partir sin señal el usuario es solo un esbozo: no trae sus metas.
    if (user.updated_at) keep({ goals: merge(cleanGoals(user.user_metadata?.day_goals), state!), unsent: state!.unsent });
    await send();
  });
}

export function setGoal(year: number, goal: number | null): Promise<void> {
  const { goals, unsent } = state ?? NONE;
  const { [year]: _, ...rest } = goals;
  keep({
    goals: goal === null ? rest : { ...rest, [year]: goal },
    unsent: [...unsent.filter((y) => y !== `${year}`), `${year}`],
  });
  return sendGoals();
}

// Manda lo que cambiaste sin señal.
export const sendGoals = (): Promise<void> => inTurn(send);

async function send() {
  const user = userId;
  if (!user || !state?.unsent.length) return;
  // Con lo último de la cuenta, para no pisar la meta que pusiste en otro teléfono.
  const { data, error } = await supabase.auth.getUser();
  if (error || user !== userId || data.user.id !== user) return;
  const sent = state!;
  const goals = merge(cleanGoals(data.user.user_metadata?.day_goals), sent);
  const { error: refused } = await supabase.auth.updateUser({ data: { day_goals: Object.keys(goals).length > 0 ? goals : null } });
  if (refused || user !== userId) return;
  // Si cambiaste una mientras viajaba, sigue pendiente.
  const unsent = state!.unsent.filter((year) => state!.goals[year] !== sent.goals[year]);
  keep({ goals: merge(goals, { goals: state!.goals, unsent }), unsent });
}
