import { useMemo, useSyncExternalStore } from 'react';
import type { ImperativeRouter } from 'expo-router';
import { todayISO } from './dates';
import { periodOf, type Period } from './period';
import type { StatsPeriodType } from './types';
import { useToday } from './useToday';

// El período que muestra Stats. Vive fuera de la pantalla para que Inicio pueda
// abrirla en un mes: los params de URL quedan pegados entre pestañas. Sin `start` es
// el que está en curso, que avanza solo con el calendario.
let shown: { type: StatsPeriodType; start?: string } = { type: 'year' };
const listeners = new Set<() => void>();

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

export function useStatsPeriod(): Period {
  const { type, start } = useSyncExternalStore(subscribe, () => shown);
  const today = useToday();
  return useMemo(() => (start ? { type, start } : periodOf(type, today)), [type, start, today]);
}

export function setStatsPeriod(next: Period) {
  const running = periodOf(next.type, todayISO()).start === next.start;
  shown = running ? { type: next.type } : next;
  for (const notify of listeners) notify();
}

export function openStats(router: Pick<ImperativeRouter, 'navigate'>, next: Period) {
  setStatsPeriod(next);
  router.navigate('/(tabs)/stats');
}
