import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { todayISO, untilMidnight } from './dates';

// Revisa la fecha a medianoche y cada vez que se vuelve a la app, porque mientras
// está guardada los relojes se detienen.
function subscribe(changed: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(check, untilMidnight());
    changed();
  };
  check();
  const back = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
  return () => { clearTimeout(timer); back.remove(); };
}

// El día de hoy para una pantalla que puede quedar abierta: el año, la meta y la
// racha pasan solos al día siguiente.
export const useToday = () => useSyncExternalStore(subscribe, todayISO);
