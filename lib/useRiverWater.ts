import { useCallback, useEffect, useMemo, useState } from 'react';
import { todayISO } from './dates';
import { classifyFlow, type FlowStation, type StationCurrent } from './flows';
import { flowKey, flowScale, roundFlow, type FormRiver } from './logForm';
import { riverKey } from './riverNames';
import { pinOf, resolveStation, stationChoices } from './riverStation';
import type { Day, WaterLevel } from './types';
import { toFlowStation, worldStation } from './world/catalog';
import { flowForLog, isWorldCode, sourceInfo } from './worldFlows';

export interface RiverWater {
  code: string | null;
  key: string | null;               // estación|fecha del dato
  station: FlowStation | null;
  source: string;                   // "DGA", "USGS"…
  choices: { code: string; place: string }[];
  // none: el río no tiene estación reconocida; empty: la estación no tiene dato
  // de ese día; error: no se pudo preguntar.
  status: 'none' | 'loading' | 'ready' | 'empty' | 'error';
  found: number | null;
  settled: boolean;                 // ya se sabe qué estación es
  scale: number | null;             // tope del control; null sin referencias
  levelOf: (flow: number | undefined) => WaterLevel | undefined;
  retry: () => void;
}

// El agua de un río del formulario: su estación y el caudal del día elegido.
export function useRiverWater({ river, date, days, dga, dgaFailed, reloadDga, enabled }: {
  river: FormRiver;
  date: string;
  days: Day[];
  dga: StationCurrent[] | null;
  dgaFailed: boolean;
  reloadDga: () => void;
  enabled: boolean;
}): RiverWater {
  const { name, country, station: chosen } = river;
  const near = pinOf(river.laps);
  // Sin el tablero todavía no se sabe si un río chileno tiene estación.
  const settled = !!chosen || country !== 'CL' || dga !== null;
  const code = settled ? resolveStation({ name, country, station: chosen }, dga, near) : null;
  const key = code && flowKey(code, date);

  const [answer, setAnswer] = useState<{ key: string; found: number | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!code || !key || !enabled) return;
    let active = true;
    flowForLog(code, date, todayISO()).then(
      (data) => { if (active) setAnswer({ key, found: data && roundFlow(data.flow), failed: false }); },
      () => { if (active) setAnswer({ key, found: null, failed: true }); },
    );
    return () => { active = false; };
  }, [code, key, date, enabled, attempt]);
  const retry = useCallback(() => {
    if (!settled) return reloadDga();
    setAnswer(null);
    setAttempt((n) => n + 1);
  }, [settled, reloadDga]);

  const current = answer?.key === key ? answer : null;
  const found = current?.found ?? null;
  const status = !settled ? (dgaFailed ? 'error' : 'loading')
    : !code ? 'none'
    : !current ? 'loading'
    : current.failed ? 'error'
    : found === null ? 'empty' : 'ready';

  const station = useMemo(() => {
    if (!code) return null;
    if (!isWorldCode(code)) return dga?.find((i) => i.station.code === code)?.station ?? null;
    const world = worldStation(code);
    return world && toFlowStation(world);
  }, [code, dga]);
  const levelOf = useCallback(
    (flow: number | undefined) => (station && flow ? classifyFlow(station, flow) ?? undefined : undefined),
    [station],
  );
  const choices = useMemo(
    () => stationChoices({ name, country }, dga, near),
    [name, country, dga, near?.lat, near?.lng],
  );
  const known = useMemo(() => {
    const target = riverKey(name, country);
    return days.flatMap((d) => d.rivers).filter((r) => riverKey(r.name, r.country) === target)
      .flatMap((r) => r.laps).map((l) => l.flow).filter((f): f is number => !!f);
  }, [days, name, country]);
  const flood = station?.thrCrecida;
  const scale = found || flood || known.length > 0 ? flowScale([found, ...known], flood) : null;

  return { code, key, station, source: code ? sourceInfo(code).name : '', choices, status, found, settled, scale, levelOf, retry };
}
