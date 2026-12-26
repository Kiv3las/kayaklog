import { todayISO } from './dates';
import { haversineKm } from './geo';
import { cleanRiverName, preferredName, riverKey } from './riverNames';
import { isPresetCombo, normalizeSection, sectionParts } from './sections';
import type { Day, Lap, SectionLoc, WaterLevel } from './types';

// Lógica del formulario de registro, sin interfaz: qué se rellena solo, cómo se
// guarda y cómo se suma una bajada a un día que ya existe.

export interface FormLap extends Lap {
  uid: string;
  // De dónde salió el caudal: "estación|fecha" si lo trajo la app, 'user' si lo
  // escribiste, ajustaste o borraste tú. Uno tuyo no se vuelve a tocar.
  flowFrom?: string;
  // El nivel sigue al caudal hasta que eliges uno a mano.
  levelBy?: 'user';
}

export interface FormRiver {
  uid: string;
  name: string;
  country: string;
  station?: string;
  laps: FormLap[];
}

export interface LogDraft {
  date: string; // YYYY-MM-DD
  notes: string;
  rivers: FormRiver[];
}

let counter = 0;
const uid = () => `${Date.now().toString(36)}-${counter++}`;

// ID bigint creado en el cliente para poder guardar sin conexión. Date.now()
// solo choca entre dispositivos que escriben en el mismo milisegundo, y RLS
// descarta la segunda escritura en silencio: los 3 dígitos al azar lo evitan.
export function newDayId(): number {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}

// ── Punto de partida ────────────────────────────────────────────────────────

const EMPTY_LAP: Lap = { km: 0, hours: 0, minutes: 0, stars: 0, note: '', difficulty: 'III', section: '' };

// Una bajada nueva parte igual que la última en ese río: tramo, clase, km,
// tiempo y puntos. Lo que cambia cada vez (agua, estrellas, comentario) no se
// copia: guardarlo sin querer ensuciaría el registro.
export function nextLap(last?: Lap): FormLap {
  if (!last) return { ...EMPTY_LAP, uid: uid() };
  const { stars, note, waterLevel, flow, flowPending, ...setup } = last;
  return { ...EMPTY_LAP, ...setup, uid: uid() };
}

// Otra bajada en el mismo río y día: además, la misma agua.
export function anotherLap({ waterLevel, flow, flowPending, flowFrom, levelBy, ...last }: FormLap): FormLap {
  return { ...nextLap(last), waterLevel, flow, flowPending, flowFrom, levelBy };
}

export function emptyRiver(country = 'CL'): FormRiver {
  return { uid: uid(), name: '', country, laps: [nextLap()] };
}

export function blankForm(date: string, country?: string): LogDraft {
  return { date, notes: '', rivers: [emptyRiver(country)] };
}

export interface KnownRiver {
  key: string;
  name: string;
  country: string;
  station?: string;
  laps: number;
  lastDate: string;
  lastLap: Lap;
}

// Tus ríos, del que bajaste hace menos al que bajaste hace más.
export function knownRivers(days: Day[]): KnownRiver[] {
  const found = new Map<string, KnownRiver & { spellings: Map<string, number> }>();
  const newestFirst = [...days].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  for (const day of newestFirst) {
    for (const river of day.rivers) {
      const name = cleanRiverName(river.name);
      if (!name || river.laps.length === 0) continue;
      const key = riverKey(name, river.country);
      let known = found.get(key);
      if (!known) {
        known = {
          key, name, country: river.country, laps: 0, lastDate: day.date,
          lastLap: river.laps[river.laps.length - 1], spellings: new Map(),
        };
        found.set(key, known);
      }
      known.laps += river.laps.length;
      known.station ??= river.station;
      known.spellings.set(name, (known.spellings.get(name) ?? 0) + 1);
    }
  }
  return Array.from(found.values()).map(({ spellings, ...river }) => ({ ...river, name: preferredName(spellings) }));
}

export function riverFromHistory(river: { name: string; country: string; station?: string }, known: KnownRiver[]): FormRiver {
  const match = known.find((k) => k.key === riverKey(river.name, river.country));
  return {
    uid: uid(),
    name: match?.name ?? cleanRiverName(river.name),
    country: river.country,
    station: river.station ?? match?.station,
    laps: [nextLap(match?.lastLap)],
  };
}

// Cambiar el río de una bajada a medio llenar: las estrellas y el comentario
// son de la bajada; el tramo, los km y el agua, del río.
export function changeRiver(current: FormRiver, picked: FormRiver): FormRiver {
  return {
    ...picked,
    uid: current.uid,
    laps: current.laps.map((l) => ({ ...picked.laps[0], uid: l.uid, stars: l.stars, note: l.note })),
  };
}

// Suma un río a lo que ya hay en el formulario. Si ya estaba, se sigue con ese.
export function withRiver(form: LogDraft, river: FormRiver): LogDraft {
  const key = riverKey(river.name, river.country);
  if (form.rivers.some((r) => riverKey(r.name, r.country) === key)) {
    return {
      ...form,
      rivers: form.rivers.map((r) => (riverKey(r.name, r.country) === key && river.station ? { ...r, station: river.station } : r)),
    };
  }
  const empty = form.rivers.find((r) => !r.name.trim());
  return {
    ...form,
    rivers: empty ? form.rivers.map((r) => (r === empty ? changeRiver(r, river) : r)) : [...form.rivers, river],
  };
}

// ── Editar y guardar ────────────────────────────────────────────────────────

// Muestra el inicio y final antiguos (uno por lap) dentro de los puntos por
// tramo. Solo reordena lo guardado: no toca los km ni trae nada del historial.
function withSectionPins(lap: Lap): Lap {
  const parts = sectionParts(lap.section);
  if (lap.sectionLocations || parts.length === 0 || (!lap.startLocation && !lap.endLocation)) return lap;
  const pins: Record<string, SectionLoc> = { [parts[0]]: { start: lap.startLocation } };
  const last = parts[parts.length - 1];
  pins[last] = { ...pins[last], end: lap.endLocation };
  return { ...lap, sectionLocations: pins };
}

export function formFromDay(day: Day): LogDraft {
  return {
    date: day.date,
    notes: day.notes,
    rivers: day.rivers.map((river) => ({
      ...river,
      uid: uid(),
      laps: river.laps.map((lap) => ({
        ...withSectionPins(lap), uid: uid(),
        flowFrom: lap.flow ? 'user' : undefined, levelBy: lap.waterLevel ? 'user' as const : undefined,
      })),
    })),
  };
}

// Un río que se agregó y quedó sin elegir no se guarda.
export function dayFromForm(form: LogDraft, id: number): Day {
  return {
    id,
    date: form.date,
    notes: form.notes.trim(),
    rivers: form.rivers.filter((r) => r.name.trim()).map(({ uid: _, ...river }) => ({
      ...river,
      name: cleanRiverName(river.name),
      laps: river.laps.map(({ uid: _uid, flowFrom: _from, levelBy: _by, ...lap }) => ({
        ...lap, ...cleanTime(lap.hours, lap.minutes), note: lap.note.trim(), section: lap.section?.trim() ?? '',
      })),
    })),
  };
}

export function isBlank(form: LogDraft): boolean {
  return !form.notes.trim() && form.rivers.every((r) => !r.name.trim());
}

// Límites de la base (check_constraints.sql), con holgura: un día más grande
// lo rechazaría el servidor y quedaría pendiente para siempre.
const MAX_NOTES = 4000;
const MAX_RIVERS_BYTES = 60_000;

// Otra bajada el mismo día se suma a ese día en vez de crear uno repetido, que
// contaría doble en las estadísticas. Devuelve null si no cabe.
export function mergeIntoDay(existing: Day, added: Day): Day | null {
  const rivers = existing.rivers.map((r) => ({ ...r, laps: [...r.laps] }));
  for (const river of added.rivers) {
    const same = rivers.find((r) => riverKey(r.name, r.country) === riverKey(river.name, river.country));
    if (same) {
      same.laps.push(...river.laps);
      same.station ??= river.station;
    } else {
      rivers.push(river);
    }
  }
  const notes = [existing.notes, added.notes].map((n) => n.trim()).filter(Boolean).join('\n');
  // Los nombres pueden traer tildes: hasta 3 bytes por letra en el peor caso.
  if (notes.length > MAX_NOTES || encodeURIComponent(JSON.stringify(rivers)).replace(/%../g, 'x').length > MAX_RIVERS_BYTES) return null;
  return { ...existing, rivers, notes };
}

// ── Tramos ──────────────────────────────────────────────────────────────────

const PRESET_PARTS = ['Alto', 'Medio', 'Bajo'];

export function isPresetActive(section: string | undefined, preset: string): boolean {
  if (!section || !isPresetCombo(section)) return section === preset;
  const parts = sectionParts(section);
  return preset === 'Todo' ? PRESET_PARTS.every((p) => parts.includes(p)) : parts.includes(preset);
}

// "Todo" marca los tres tramos (o los quita). Se guarda como combinación
// explícita para que cada tramo tenga su inicio y final.
export function togglePreset(current: string, preset: string): string {
  if (preset === 'Todo') return isPresetActive(current, 'Todo') ? '' : PRESET_PARTS.join('-');
  const parts = isPresetCombo(current) ? sectionParts(current) : [];
  const next = parts.includes(preset) ? parts.filter((p) => p !== preset) : [...parts, preset];
  return PRESET_PARTS.filter((p) => next.includes(p)).join('-');
}

// ¿La bajada sigue siendo como la última en ese río?
export function sameSetup(lap: Lap, last: Lap): boolean {
  return normalizeSection(lap.section ?? '') === normalizeSection(last.section ?? '')
    && (lap.difficulty ?? 'III') === (last.difficulty ?? 'III') && lap.km === last.km;
}

// Tramos con nombre propio que ya usaste en este río.
export function customSections(days: Day[], riverName: string): string[] {
  const key = riverKey(riverName);
  const found = new Set<string>();
  for (const day of days) {
    for (const river of day.rivers) {
      if (riverKey(river.name) !== key) continue;
      for (const lap of river.laps) {
        const section = (lap.section ?? '').trim();
        if (section && !isPresetCombo(section)) found.add(section);
      }
    }
  }
  return Array.from(found).sort();
}

// Inicio y final ya registrados para un tramo del río.
function knownPins(days: Day[], riverName: string, part: string): SectionLoc | undefined {
  const key = riverKey(riverName);
  for (const day of days) {
    for (const river of day.rivers) {
      if (riverKey(river.name) !== key) continue;
      for (const lap of river.laps) {
        const pins = lap.sectionLocations?.[part];
        if (pins?.start || pins?.end) return { start: pins.start, end: pins.end };
        if (normalizeSection(lap.section ?? '') === normalizeSection(part) && (lap.startLocation || lap.endLocation)) {
          return { start: lap.startLocation, end: lap.endLocation };
        }
      }
    }
  }
  return undefined;
}

// Distancia en línea recta de los tramos que tienen inicio y final. 0 si no
// hay nada que medir.
export function pinnedKm(section: string | undefined, pins: Record<string, SectionLoc> | undefined): number {
  let total = 0;
  for (const part of sectionParts(section)) {
    const loc = pins?.[part];
    if (loc?.start && loc?.end) total += haversineKm(loc.start, loc.end);
  }
  return Math.round(total * 10) / 10;
}

// Cambiar de tramo trae sus puntos del historial y recalcula los km. Los
// puntos que la bajada ya tenía nunca se pisan.
export function withSection<T extends Lap>(lap: T, section: string, days: Day[], riverName: string): T {
  const pins: Record<string, SectionLoc> = { ...(withSectionPins({ ...lap, section }).sectionLocations ?? {}) };
  for (const part of sectionParts(section)) {
    if (!pins[part]?.start && !pins[part]?.end) {
      const known = knownPins(days, riverName, part);
      if (known) pins[part] = known;
    }
  }
  const km = pinnedKm(section, pins);
  return {
    ...lap,
    section,
    sectionLocations: Object.keys(pins).length > 0 ? pins : lap.sectionLocations,
    ...(km > 0 ? { km } : {}),
  };
}

export function withPins<T extends Lap>(lap: T, part: string, pins: SectionLoc): T {
  const sectionLocations = { ...(lap.sectionLocations ?? {}), [part]: pins };
  const km = pinnedKm(lap.section, sectionLocations);
  return { ...lap, sectionLocations, ...(km > 0 ? { km } : {}) };
}

// ── Números y tiempo ────────────────────────────────────────────────────────

// Lo escrito en un campo numérico, con coma o punto decimal. undefined si está
// vacío o no es un número.
export function parseNumber(text: string): number | undefined {
  const plain = text.trim().replace(/[.,](?=.*[.,])/g, '').replace(',', '.');
  const n = Number(plain);
  return plain && Number.isFinite(n) && n >= 0 ? n : undefined;
}

const MAX_MINUTES = 48 * 60;

// "90 min" pasa a 1 h 30 min, dentro de lo que acepta la base.
export function cleanTime(hours: number, minutes: number): { hours: number; minutes: number } {
  const total = Math.min(MAX_MINUTES, Math.max(0, Math.round(hours * 60 + minutes)));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

// Botones −/+: avanzan de a 10 minutos y caen en un múltiplo de 10.
export function stepTime(lap: Pick<Lap, 'hours' | 'minutes'>, direction: 1 | -1): { hours: number; minutes: number } {
  const now = lap.hours * 60 + lap.minutes;
  return cleanTime(0, direction > 0 ? Math.floor(now / 10) * 10 + 10 : Math.ceil(now / 10) * 10 - 10);
}

// ── Agua ────────────────────────────────────────────────────────────────────

// Nivel que corresponde a un caudal; undefined si el río no está calibrado.
type LevelOf = (flow: number | undefined) => WaterLevel | undefined;

export const flowKey = (station: string, date: string) => `${station}|${date}`;

// Pone en la bajada el dato de la estación, salvo que el caudal ya sea tuyo. Si
// cambió la fecha o la estación, el dato anterior se retira al tiro: era de otra
// agua. `found` es null mientras no se sabe o si la red no lo tiene.
export function fillFlow(lap: FormLap, key: string | null, found: number | null, levelOf: LevelOf): FormLap {
  if (lap.flowFrom === 'user' || (key && lap.flowFrom === key)) return lap;
  const chosen = lap.levelBy === 'user' ? lap.waterLevel : undefined;
  if (key && found !== null) {
    const flow = roundFlow(found);
    return { ...lap, flow, flowFrom: key, waterLevel: chosen ?? levelOf(flow) };
  }
  return lap.flowFrom ? { ...lap, flow: undefined, flowFrom: undefined, waterLevel: chosen } : lap;
}

// Marca la bajada mientras no se sepa el caudal. Si la guardas así, sin señal o
// antes de que llegue el dato, la app lo completa después (lib/pendingFlows.ts).
export function awaitFlow(lap: FormLap, unanswered: boolean): FormLap {
  const waits = unanswered && !lap.flow && lap.flowFrom !== 'user';
  return waits === !!lap.flowPending ? lap : { ...lap, flowPending: waits ? todayISO() : undefined };
}

// Al editar un día, la app solo cambia el caudal que quedó pendiente o el que
// puso ella misma en esa edición.
export const isAppFlow = (lap: FormLap) => !!lap.flowPending || (!!lap.flowFrom && lap.flowFrom !== 'user');

// Caudal puesto por ti. El nivel lo acompaña, salvo que hayas elegido uno que
// no calzaba con el caudal: ahí mandas tú.
export function withFlow(lap: FormLap, flow: number | undefined, levelOf: LevelOf): FormLap {
  const follows = lap.levelBy !== 'user' || !lap.waterLevel || lap.waterLevel === levelOf(lap.flow);
  return { ...lap, flow, flowFrom: 'user', flowPending: undefined, waterLevel: follows ? levelOf(flow) ?? lap.waterLevel : lap.waterLevel };
}

export function withLevel(lap: FormLap, level: WaterLevel): FormLap {
  return { ...lap, waterLevel: lap.waterLevel === level ? undefined : level, levelBy: 'user' };
}

// Deja la bajada lista para volver a recibir el dato de la estación.
export function forgetFlow(lap: FormLap): FormLap {
  return { ...lap, flow: undefined, waterLevel: undefined, flowFrom: undefined, levelBy: undefined };
}

// Tres cifras significativas: 134, 13,4 o 0,594. Redondear a entero borraría
// los ríos chicos.
export function roundFlow(flow: number): number {
  return flow >= 100 ? Math.round(flow) : Number(flow.toPrecision(3));
}

// Tope del control deslizante: holgado sobre lo conocido y en números redondos.
export function flowScale(values: (number | null | undefined)[], flood?: number | null): number {
  const high = Math.max(20, flood ? flood * 1.25 : 0, ...values.map((v) => (v ? v * 1.5 : 0)));
  const unit = 10 ** Math.floor(Math.log10(high));
  return Math.ceil(high / unit) * unit;
}

interface Thresholds { thrMedio: number | null; thrAlto: number | null; thrCrecida: number | null }

// Topes del recorrido del control. Con umbrales, cada nivel ocupa un cuarto y
// queda justo sobre su botón: en el Trancura "medio" va de 70 a 75, y en una
// escala pareja no habría cómo apuntarle.
export function flowStops(max: number, marks?: Thresholds | null): number[] {
  const { thrMedio, thrAlto, thrCrecida } = marks ?? {};
  return thrMedio && thrAlto && thrCrecida && max > thrCrecida ? [0, thrMedio, thrAlto, thrCrecida, max] : [0, max];
}

// Dónde queda un caudal en el recorrido, de 0 a 1.
export function flowPosition(stops: number[], flow: number): number {
  const above = stops.findIndex((stop) => flow < stop);
  if (above < 1) return above === 0 ? 0 : 1;
  const low = stops[above - 1];
  return (above - 1 + (flow - low) / (stops[above] - low)) / (stops.length - 1);
}

// Lo inverso, en pasos redondos que el dedo alcance a distinguir (el recorrido
// mide unos 300 puntos).
export function flowAt(stops: number[], position: number): number {
  'worklet';
  const parts = stops.length - 1;
  const part = Math.min(parts - 1, Math.floor(position * parts));
  const low = stops[part];
  const range = stops[part + 1] - low;
  const step = 10 ** Math.ceil(Math.log10((range * parts) / 300));
  return Number((Math.round((low + range * (position * parts - part)) / step) * step).toPrecision(4));
}

const LEVEL_POSITION: Record<WaterLevel, number> = { bajo: 0.125, medio: 0.375, alto: 0.625, crecida: 0.875 };

// Cuánto se llena el estanque, de 0 a 1: sube a la par con el control. Sin
// caudal lo llena el nivel elegido a ojo.
export function tankFill(flow: number | undefined, level: WaterLevel | undefined, stops: number[]): number {
  return 0.08 + 0.92 * (flow ? flowPosition(stops, flow) : level ? LEVEL_POSITION[level] : 0);
}
