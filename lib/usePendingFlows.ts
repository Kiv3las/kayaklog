import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useApp } from './AppContext';
import { findFlows, hasWaiting } from './pendingFlows';

const RETRY_MS = 60_000;

// Completa los caudales pendientes: al abrir la app, al volver a ella y cada
// minuto mientras falte alguno. Nada avisa que volvió la señal, así que se
// intenta de nuevo.
export function usePendingFlows() {
  const { days, updateDay, isLoading, isSyncing } = useApp();
  const latest = useRef(days);
  latest.current = days;
  // Durante la sincronización no: podría pisar lo que se complete.
  const waiting = !isLoading && !isSyncing && hasWaiting(days);

  useEffect(() => {
    if (!waiting) return;
    let active = true;
    let busy = false;
    const run = async () => {
      if (busy || AppState.currentState === 'background') return;
      busy = true;
      const complete = await findFlows(latest.current);
      busy = false;
      if (!active) return;
      for (const day of latest.current) {
        const done = complete(day);
        if (done !== day) void updateDay(done);
      }
    };
    void run();
    const timer = setInterval(run, RETRY_MS);
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void run(); });
    return () => {
      active = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [waiting, updateDay]);
}
