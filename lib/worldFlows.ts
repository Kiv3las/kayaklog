import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  buildCurrent, fetchDayFlow, fetchStationDetail, fetchStationsWithLatest, loadCachedDetail, loadCachedStations,
  type FlowDaily, type FlowReading, type StationCurrent, type StationDetail,
} from './flows';
import { isFlowStale } from './flowFreshness';
import { FLOW_TIME_ZONE } from './formatFlow';
import { timeZoneOf, toFlowStation, worldStation, type WorldStation } from './world/catalog';
import { SOURCES, fetchReadings, parseCode } from './world/sources';
import { dayIn, startOfDayIn } from './zonedDays';

// Un solo lugar para pedir el caudal de cualquier estación. Las de Chile siguen
// saliendo de Supabase (lib/flows.ts); las demás, de su red oficial.

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const KEEP_MS = 7 * DAY;
// Las redes publican cada 15 a 60 minutos: volver a una pantalla antes de esto
// no repite la consulta.
const FRESH_MS = 10 * 60_000;

export const isWorldCode = (code: string) => parseCode(code) !== null;

export interface SourceInfo {
  name: string;
  timeZone: string;
  credit?: string;      // solo redes internacionales; el de la DGA es un texto de la app
  page?: string;
  stationId: string;
  shortHistory: boolean; // publica menos de 7 días: el resto se junta en el teléfono
  live: boolean;         // publica durante el día: se puede avisar cuando cambia
}

export function sourceInfo(code: string): SourceInfo {
  const parsed = parseCode(code);
  if (!parsed) return { name: 'DGA', timeZone: FLOW_TIME_ZONE, stationId: code, shortHistory: false, live: true };
  const source = SOURCES[parsed.source];
  const station = worldStation(code);
  return {
    name: source.name,
    timeZone: station ? timeZoneOf(station) : source.timeZone,
    credit: source.credit,
    page: source.page.replace('{id}', encodeURIComponent(parsed.id)),
    stationId: parsed.id,
    shortHistory: source.history < 7,
    live: !source.daily,
  };
}

// ── Lecturas guardadas en el teléfono ───────────────────────────────────────

const cacheKey = (code: string) => `kayak_world_flow_v1_${code}`;

async function loadReadings(code: string): Promise<FlowReading[]> {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(code));
    const packed = raw ? (JSON.parse(raw) as [number, number][]) : [];
    return packed.map(([seconds, flow]) => ({ ts: new Date(seconds * 1000).toISOString(), flow, isSample: false }));
  } catch {
    return [];
  }
}

// Une lo guardado con lo recién bajado, a lo más una lectura por hora de los
// últimos 7 días. Así las redes que solo publican el último dato van formando
// su historial, y un corte de la red no borra la última lectura conocida.
export function mergeReadings(known: FlowReading[], fresh: FlowReading[], now: number): FlowReading[] {
  const byHour = new Map<number, FlowReading>();
  for (const r of [...known, ...fresh]) byHour.set(Math.floor(Date.parse(r.ts) / HOUR), r);
  const all = [...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  const recent = all.filter((r) => Date.parse(r.ts) >= now - KEEP_MS);
  return recent.length > 0 ? recent : all.slice(-1);
}

const requests = new Map<string, { at: number; days: number; readings: Promise<FlowReading[]> }>();

async function download(code: string, days: number): Promise<FlowReading[]> {
  const now = Date.now();
  const [known, fresh] = await Promise.all([loadReadings(code), fetchReadings(code, now - days * DAY, now)]);
  const merged = mergeReadings(known, fresh, now);
  const packed = merged.map((r) => [Math.round(Date.parse(r.ts) / 1000), r.flow]);
  void AsyncStorage.setItem(cacheKey(code), JSON.stringify(packed)).catch(() => {});
  return merged;
}

function refreshReadings(code: string, days: number): Promise<FlowReading[]> {
  const last = requests.get(code);
  if (last && last.days >= days && Date.now() - last.at < FRESH_MS) return last.readings;
  const readings = download(code, days);
  requests.set(code, { at: Date.now(), days, readings });
  // Una falla no se recuerda: el próximo intento vuelve a preguntar.
  readings.catch(() => { if (requests.get(code)?.readings === readings) requests.delete(code); });
  return readings;
}

// ── Consultas ───────────────────────────────────────────────────────────────

function find(code: string): WorldStation {
  const station = worldStation(code);
  if (!station) throw new Error(`Estación desconocida: ${code}`);
  return station;
}

export function dailyMeans(readings: FlowReading[], timeZone: string): FlowDaily[] {
  const byDay = new Map<string, number[]>();
  for (const r of readings) {
    const day = dayIn(Date.parse(r.ts), timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), r.flow]);
  }
  return [...byDay.entries()].map(([day, flows]) => ({
    day, avg: flows.reduce((a, b) => a + b, 0) / flows.length, min: Math.min(...flows), max: Math.max(...flows),
  }));
}

function toDetail(station: WorldStation, hourly: FlowReading[]): StationDetail {
  return {
    station: toFlowStation(station), hourly, daily: dailyMeans(hourly, timeZoneOf(station)),
    forecast: [], forecastIssuedAt: null, hasFlowForecast: false,
  };
}

// Ficha de una estación internacional sin lecturas. Viene con la app, así que se
// puede mostrar aunque su red no responda.
export function emptyDetail(code: string): StationDetail | null {
  const station = worldStation(code);
  return station && toDetail(station, []);
}

// Detalle de una estación. Sin red devuelve lo último visto en el teléfono; si
// no hay nada guardado, falla para que la pantalla ofrezca reintentar.
export async function stationDetail(code: string): Promise<StationDetail> {
  if (!isWorldCode(code)) return fetchStationDetail(code);
  const station = find(code);
  try {
    return toDetail(station, await refreshReadings(code, 7));
  } catch (err) {
    const known = await loadReadings(code);
    if (known.length > 0) return toDetail(station, known);
    throw err;
  }
}

export async function cachedStationDetail(code: string): Promise<StationDetail | null> {
  if (!isWorldCode(code)) return loadCachedDetail(code);
  const known = await loadReadings(code);
  const station = worldStation(code);
  return station && known.length > 0 ? toDetail(station, known) : null;
}

// Estación internacional sin lecturas todavía, para mostrarla mientras cargan.
export function emptyCurrent(code: string): StationCurrent | null {
  const station = worldStation(code);
  return station && buildCurrent(toFlowStation(station), []);
}

// Última lectura y serie de ~26 h de una estación internacional.
export async function worldCurrent(code: string): Promise<StationCurrent> {
  const station = toFlowStation(find(code));
  const readings = await refreshReadings(code, sourceInfo(code).live ? 26 / 24 : 7)
    .catch(async (err) => {
      const known = await loadReadings(code);
      if (known.length > 0) return known;
      throw err;
    });
  return buildCurrent(station, readings);
}

export async function cachedWorldCurrent(code: string): Promise<StationCurrent | null> {
  const station = worldStation(code);
  return station && buildCurrent(toFlowStation(station), await loadReadings(code));
}

// Promedio de un día del registro, en la hora local del río; null si la red no
// lo tiene.
export async function dayFlow(code: string, day: string): Promise<number | null> {
  const parsed = parseCode(code);
  if (!parsed) return fetchDayFlow(code, day);
  const zone = timeZoneOf(find(code));
  const from = startOfDayIn(day, zone);
  const to = Math.min(startOfDayIn(new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10), zone) - 1, Date.now());
  const within = (r: FlowReading) => Date.parse(r.ts) >= from && Date.parse(r.ts) <= to;
  let readings: FlowReading[] = [];
  let failure: unknown = null;
  try {
    readings = (await fetchReadings(code, from, to)).filter(within);
  } catch (err) {
    failure = err;
  }
  if (readings.length === 0) readings = (await loadReadings(code)).filter(within);
  if (readings.length > 0) return readings.reduce((sum, r) => sum + r.flow, 0) / readings.length;
  const mean = await SOURCES[parsed.source].dayMean?.(parsed.id, day);
  if (mean == null && failure) throw failure;
  return mean ?? null;
}

export interface LogFlow {
  flow: number;
  kind: 'now' | 'day';
}

// En el río no suele haber señal: ahí vale el tablero que viste antes de salir.
async function chileanCurrent(code: string): Promise<StationCurrent | undefined> {
  const board = await fetchStationsWithLatest().catch(async (err) => {
    const known = await loadCachedStations();
    if (known) return known;
    throw err;
  });
  return board.find((i) => i.station.code === code);
}

// Caudal para anotar en una bajada: el de ahora si fue hoy, o el promedio de ese
// día. null si la red no lo tiene.
export async function flowForLog(code: string, day: string, today: string): Promise<LogFlow | null> {
  if (day === today) {
    const current = isWorldCode(code) ? await worldCurrent(code) : await chileanCurrent(code);
    const latest = current?.latest;
    if (latest && !latest.isSample && !isFlowStale(latest.ts)) return { flow: latest.flow, kind: 'now' };
  }
  const flow = await dayFlow(code, day);
  return flow === null ? null : { flow, kind: 'day' };
}
