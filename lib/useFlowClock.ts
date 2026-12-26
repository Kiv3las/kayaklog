import { useCallback, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useFocusEffect } from 'expo-router';

// La edad cambia aunque el colector no reciba otra medición. Solo la pantalla
// visible mantiene el reloj. La consulta se repite al volver y cada hora.
export function useFlowClock(onRefresh?: () => void): number {
  const [now, setNow] = useState(Date.now);

  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setInterval> | undefined;

    function stop() {
      clearInterval(timer);
      timer = undefined;
    }

    function sync(state: AppStateStatus | null) {
      if (state !== 'active' && state !== null) {
        stop();
        return;
      }
      if (timer !== undefined) return;

      let nextRefresh = 0;
      function tick() {
        const time = Date.now();
        setNow(time);
        if (time >= nextRefresh) {
          nextRefresh = time + 3_600_000;
          onRefresh?.();
        }
      }
      tick();
      timer = setInterval(tick, 60_000);
    }

    const listener = AppState.addEventListener('change', sync);
    sync(AppState.currentState);
    return () => {
      listener.remove();
      stop();
    };
  }, [onRefresh]));

  return now;
}
