import { useCallback, useEffect, useRef, useState } from 'react';
import type { StationCurrent } from './flows';
import { cachedWorldCurrent, worldCurrent } from './worldFlows';

export interface WorldFlow {
  item: StationCurrent | null;
  loading: boolean;
}

// Una lista avisa a cada rato qué está a la vista, también cuando se redibuja
// porque una red falló. Sin esta pausa le preguntaría sin parar.
const RETRY_MS = 60_000;

// Caudales de varias estaciones internacionales a la vez. Cada una le pregunta
// a su propia red, así que aparecen a medida que responden: una red lenta no
// frena a las demás. `reload` no cambia nunca, para dárselo a useFlowClock.
export function useWorldFlows(codes: string[]) {
  const [flows, setFlows] = useState<Record<string, WorldFlow>>({});
  const key = codes.join('|');
  const wanted = useRef<string[]>([]);
  const askAgain = useRef(new Map<string, number>()); // desde cuándo se puede repetir cada una

  const load = useCallback(async (code: string) => {
    askAgain.current.set(code, Infinity);
    setFlows((prev) => (prev[code]?.item ? prev : { ...prev, [code]: { item: null, loading: true } }));
    void cachedWorldCurrent(code).then((item) => {
      if (item?.latest) setFlows((prev) => (prev[code]?.item ? prev : { ...prev, [code]: { item, loading: true } }));
    });
    const item = await worldCurrent(code).catch(() => null);
    if (!item) askAgain.current.set(code, Date.now() + RETRY_MS);
    setFlows((prev) => ({ ...prev, [code]: { item: item ?? prev[code]?.item ?? null, loading: false } }));
  }, []);

  useEffect(() => {
    wanted.current = key ? key.split('|') : [];
    for (const code of wanted.current) {
      if (Date.now() >= (askAgain.current.get(code) ?? 0)) void load(code);
    }
  }, [key, load]);

  const reload = useCallback(async () => { await Promise.all(wanted.current.map(load)); }, [load]);
  return { flows, reload };
}
