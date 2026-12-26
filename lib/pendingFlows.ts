import { todayISO } from './dates';
import { classifyFlow, fetchStationsWithLatest } from './flows';
import { flowKey, roundFlow } from './logForm';
import { isChilean, pinOf, resolveStation } from './riverStation';
import type { Day, Lap, River, WaterLevel } from './types';
import { isWaiting } from './water';
import { flowForLog } from './worldFlows';

// Bajadas guardadas sin poder consultar su caudal (sin señal). Llevan la marca
// `flowPending`; las que dejaste sin caudal a propósito no, y no se tocan.

interface Answer { flow: number; level?: WaterLevel }

const waits = (river: River) => river.laps.some(isWaiting);

export const hasWaiting = (days: Day[]) => days.some((day) => day.rivers.some(waits));

function settle({ flowPending, ...lap }: Lap, answer: Answer | null): Lap {
  // Un nivel elegido a ojo se respeta.
  return answer ? { ...lap, flow: answer.flow, waterLevel: lap.waterLevel ?? answer.level } : lap;
}

// Pregunta los caudales que faltan y devuelve cómo completar un día. Se aplica
// a la versión más nueva de cada día, por si lo editaste mientras tanto. Lo que
// no se pudo preguntar sigue pendiente; si la red no tiene el dato, queda sin él.
export async function findFlows(days: Day[]): Promise<(day: Day) => Day> {
  const waiting = days.flatMap((day) => day.rivers.filter(waits).map((river) => ({ date: day.date, river })));
  const dga = waiting.some(({ river }) => isChilean(river)) ? await fetchStationsWithLatest().catch(() => null) : null;

  // undefined: sin las estaciones de Chile todavía no se sabe.
  const stationOf = (river: River) => (isChilean(river) && !dga ? undefined : resolveStation(river, dga, pinOf(river.laps)));

  const questions = new Map<string, { code: string; date: string }>();
  for (const { date, river } of waiting) {
    const code = stationOf(river);
    if (code) questions.set(flowKey(code, date), { code, date });
  }
  const answers = new Map<string, Answer | null>();
  await Promise.all(Array.from(questions, async ([key, { code, date }]) => {
    try {
      const found = await flowForLog(code, date, todayISO());
      const flow = found && roundFlow(found.flow);
      const station = dga?.find((i) => i.station.code === code)?.station;
      answers.set(key, flow ? { flow, level: (station && classifyFlow(station, flow)) ?? undefined } : null);
    } catch { /* sigue pendiente */ }
  }));

  return (day) => {
    const rivers = day.rivers.map((river) => {
      if (!waits(river)) return river;
      const code = stationOf(river);
      const answer = typeof code === 'string' ? answers.get(flowKey(code, day.date)) : code;
      return answer === undefined ? river : { ...river, laps: river.laps.map((l) => (isWaiting(l) ? settle(l, answer) : l)) };
    });
    return rivers.some((r, i) => r !== day.rivers[i]) ? { ...day, rivers } : day;
  };
}
