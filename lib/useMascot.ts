import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Si el kayakista se asoma en Inicio. Cerrarlo lo esconde hasta mañana; apagarlo
// en Ajustes, hasta que lo enciendas de nuevo. Se guarda solo en este teléfono.
const KEY = 'kayak_mascot_v1';

interface Mascot { on: boolean; closedOn: string | null }

let mascot: Mascot | null = null; // null mientras se lee del teléfono
let loading = false;
const listeners = new Set<() => void>();

function publish(next: Mascot) {
  mascot = next;
  for (const notify of listeners) notify();
}

function load() {
  if (mascot || loading) return;
  loading = true;
  AsyncStorage.getItem(KEY)
    .then((raw) => JSON.parse(raw ?? '{}') as Partial<Mascot>)
    .catch(() => ({}))
    .then((saved) => publish({ on: true, closedOn: null, ...saved }));
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  load();
  return () => { listeners.delete(notify); };
};

export const useMascot = () => useSyncExternalStore(subscribe, () => mascot);

export const isAround = (m: Mascot | null, today: string) => !!m?.on && m.closedOn !== today;

function save(next: Mascot) {
  publish(next);
  void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export const closeMascot = (today: string) => save({ on: true, closedOn: today });
// Encenderlo lo trae de vuelta aunque lo hayas cerrado hoy.
export const setMascotOn = (on: boolean) => save({ on, closedOn: null });
