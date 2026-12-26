// Caudales de Noruega desde HydAPI, la API oficial de NVE:
// https://hydapi.nve.no/UserDocumentation/
import { isNveStationId } from '../_shared/sources.ts';

export type Point = [ms: number, flow: number];
export interface Query { stations: string[]; from: number; to: number }

// Supabase comprueba la firma del token, pero también deja pasar la clave pública
// de la app, que cualquiera puede sacar. Aquí se pide además una sesión.
export function hasSession(req: Request): boolean {
  try {
    const payload = req.headers.get('Authorization')!.split('.')[1];
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).role === 'authenticated';
  } catch {
    return false;
  }
}

const MAX_STATIONS = 40;
const MAX_RANGE = 8 * 86_400_000;

// La consulta que manda el teléfono, o null si no sirve. La cuota de la clave es
// una para toda la app: los topes evitan que un pedido la gaste entera.
export function parseQuery(body: unknown): Query | null {
  const { stations, from, to } = (body ?? {}) as Record<string, unknown>;
  if (!Array.isArray(stations) || stations.length === 0 || stations.length > MAX_STATIONS) return null;
  if (!stations.every(isNveStationId)) return null;
  if (typeof from !== 'number' || typeof to !== 'number' || !(to > from && to - from <= MAX_RANGE)) return null;
  return { stations, from, to };
}

// Códigos de NVE para valores que nadie midió en esa estación: copiados de una
// vecina (13), sacados de la estadística (14), sin resultado (15) o rechazados (16).
const NOT_MEASURED = new Set([13, 14, 15, 16]);

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19) + 'Z';

// Lecturas en m³/s de cada estación. Una estación sin datos en ese rango viene
// vacía; una que NVE no conoce, no viene.
export async function fetchNveFlows({ stations, from, to }: Query, key: string): Promise<Record<string, Point[]>> {
  // 1001 es caudal; resolución 0, el valor tal como se midió.
  const res = await fetch(`https://hydapi.nve.no/api/v1/Observations?StationId=${stations.join(',')}`
    + `&Parameter=1001&ResolutionTime=0&ReferenceTime=${iso(from)}/${iso(to)}`, {
    headers: { 'X-API-Key': key, Accept: 'application/json' },
    redirect: 'error', // La clave solo se entrega a HydAPI.
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`NVE respondió HTTP ${res.status}`);
  const { data } = await res.json() as {
    data: { stationId: string; observations: { time: string; value: number | null; correction: number }[] }[];
  };
  return Object.fromEntries(data.map((series) => [series.stationId, series.observations
    .filter((o) => o.value !== null && !NOT_MEASURED.has(o.correction))
    .map((o): Point => [Date.parse(o.time), o.value as number])]));
}
