import { useSyncExternalStore } from 'react';
import type { ImperativeRouter } from 'expo-router';
import type { River } from './types';

// Qué debe mostrar la pestaña de registro. Los params de URL no son confiables
// entre cambios de tab (quedan pegados de la visita anterior), así que todos
// los botones que abren el formulario pasan por aquí:
//   {}         registrar; si quedó un borrador, se retoma tal cual
//   { river }  registrar en ese río, sumándolo al borrador si hay uno
//   { date }   registrar ese día, elegido en el calendario
//   { editId } editar un día guardado
export interface LogIntent {
  river?: Pick<River, 'name' | 'country' | 'station'>;
  date?: string;
  editId?: string;
}

// `id` cambia con cada pedido: la pantalla lo usa para saber que es uno nuevo.
let state: LogIntent & { id: number } = { id: 0 };
const listeners = new Set<() => void>();

function setIntent(intent: LogIntent) {
  state = { ...intent, id: state.id + 1 };
  for (const notify of listeners) notify();
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

export const useLogIntent = () => useSyncExternalStore(subscribe, () => state);

export function openLog(router: Pick<ImperativeRouter, 'canDismiss' | 'dismissTo' | 'navigate'>, intent: LogIntent = {}) {
  setIntent(intent);
  // Desde la página de un río hay que cerrarla para llegar a la pestaña; entre
  // pestañas no hay nada que cerrar y dismissTo no hace nada.
  if (router.canDismiss()) router.dismissTo('/(tabs)/add');
  else router.navigate('/(tabs)/add');
}

// Entrega lo pedido una sola vez: volver a montar la pantalla no suma el río de
// nuevo ni cambia otra vez la fecha.
export function takeLogRequest(): Pick<LogIntent, 'river' | 'date'> {
  const { river, date } = state;
  if (river || date) state = { ...state, river: undefined, date: undefined };
  return { river, date };
}

// Vuelve al registro nuevo al salir de una edición.
export const clearLogIntent = () => setIntent({});
