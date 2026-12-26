import {
  fetchStationsWithLatest, matchStationForRiver, paddlesForStation, type Paddle, type StationCurrent,
} from './flows';
import { baseName, riverCore } from './riverNames';
import type { Day, Lap, LatLng, River } from './types';
import { stationsOfRiver, worldStation } from './world/catalog';
import { SOURCES } from './world/sources';
import { isWorldCode, worldCurrent } from './worldFlows';

export type RiverRef = Pick<River, 'name' | 'country' | 'station'>;

// Qué estación mide un río del registro: la que elegiste al registrarlo; si no,
// la de la DGA con ese nombre (Chile) o la internacional del mismo río más
// cercana a tus puntos. Con varias candidatas y sin puntos no adivina.
export function resolveStation(
  river: RiverRef, dga: StationCurrent[] | null, near?: LatLng,
): string | null {
  if (river.station) return river.station;
  if (!river.name.trim()) return null;
  if (river.country === 'CL') {
    const match = dga && (matchStationForRiver(dga, river.name) ?? matchStationForRiver(dga, riverCore(river.name)));
    return match?.station.code ?? null;
  }
  const found = stationsOfRiver(river.name, river.country, near);
  return found.length === 1 || (near && found.length > 0) ? found[0].code : null;
}

// Estaciones entre las que puedes elegir para un río, la más cercana primero.
export function stationChoices(river: RiverRef, dga: StationCurrent[] | null, near?: LatLng): { code: string; place: string }[] {
  const core = riverCore(baseName(river.name));
  if (!core) return [];
  if (river.country === 'CL') {
    return (dga ?? []).filter((i) => riverCore(baseName(i.station.riverName)) === core)
      .map((i) => ({ code: i.station.code, place: i.station.name }));
  }
  return stationsOfRiver(river.name, river.country, near).slice(0, 20).map((s) => ({ code: s.code, place: s.place || s.basin || s.river }));
}

// Nombre con que un río de la DGA queda en tu registro. En "Trancura (Puesco)"
// el paréntesis distingue la estación: se quita si el río ya existe sin él.
// "Colorado (Maipo)" lo conserva, porque hay más de un Colorado.
export function logName(riverName: string, others: string[]): string {
  const base = baseName(riverName);
  return others.some((o) => o !== riverName && riverCore(o) === riverCore(base)) ? base : riverName;
}

// El río que mide una estación, tal como debe quedar en tu registro. Suecia y
// Finlandia nombran la estación y la cuenca, no el río: ahí vale la cuenca.
export function riverOfStation(station: { code: string; riverName: string }, others: string[]): RiverRef {
  const world = worldStation(station.code);
  return world
    ? { name: (SOURCES[world.source].basinOnly && world.basin) || world.river, country: world.country, station: world.code }
    : { name: logName(station.riverName, others), country: 'CL', station: station.code };
}

// Un punto cualquiera de las bajadas de un río, para ubicarlo.
export function pinOf(laps: Lap[]): LatLng | undefined {
  for (const lap of laps) {
    const sections = Object.values(lap.sectionLocations ?? {});
    const pin = [lap.startLocation, lap.endLocation, ...sections.flatMap((s) => [s.start, s.end])].find(Boolean);
    if (pin) return pin;
  }
  return undefined;
}

// ¿Lo mide la DGA?
export const isChilean = (river: RiverRef) => (river.station ? !isWorldCode(river.station) : river.country === 'CL');

// Caudal actual de un río del registro, de la red que corresponda.
export async function currentForRiver(river: RiverRef, near?: LatLng): Promise<StationCurrent | null> {
  const dga = isChilean(river) ? await fetchStationsWithLatest() : null;
  const code = resolveStation(river, dga, near);
  if (!code) return null;
  return dga ? dga.find((i) => i.station.code === code) ?? null : worldCurrent(code);
}

// Tus bajadas en una estación, con el mismo criterio que el "Caudal ahora".
export function paddlesAt(days: Day[], dga: StationCurrent[], code: string): Paddle[] {
  if (!isWorldCode(code)) return paddlesForStation(days, dga, code);
  const country = worldStation(code)?.country;
  return paddlesForStation(days.map((day) => ({
    ...day,
    rivers: day.rivers.filter((r) => r.station || r.country === country)
      .map((r) => ({ ...r, station: resolveStation(r, null, pinOf(r.laps)) ?? undefined })),
  })), [], code);
}
