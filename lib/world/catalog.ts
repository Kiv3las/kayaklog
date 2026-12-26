import i18n from '../i18n';
import { foldText, riverCore } from '../riverNames';
import { countryByCode } from '../countries';
import { haversineKm } from '../geo';
import type { FlowStation } from '../flows';
import type { LatLng } from '../types';
import { SOURCES, parseCode, type WorldSource } from './sources';

// Buscador de las estaciones de Europa y Estados Unidos. El catálogo viaja con
// la app (scripts/build-river-catalog.mjs), así que funciona sin señal, y se lee
// recién cuando hace falta.

export interface WorldStation {
  code: string;    // "usgs:03189100"
  source: WorldSource;
  river: string;
  place: string;
  basin: string;   // solo Suecia, Finlandia y Noruega la informan
  country: string;
  lat: number;
  lng: number;
}

interface Row {
  source: WorldSource;
  raw: string;     // id|río|lugar|lat|lng
  river: string;   // nombre comparable del río
  core: string;    // lo mismo sin "river"/"río"
  lat: number;
  lng: number;
  words: string;   // todo lo buscable, con un espacio antes de cada palabra
}

// Ríos que cruzan fronteras y cambian de nombre: cómo los escribe alguien en
// español o inglés → cómo los llama la red del país. Se busca con ambos: "oder"
// es el Oder alemán y también el Odra checo.
const ALIASES: Record<string, string> = {
  rin: 'rhein', rhine: 'rhein', danubio: 'donau', danube: 'donau', rodano: 'rhone', sena: 'seine', loira: 'loire',
  garona: 'garonne', tamesis: 'thames', elba: 'elbe', oder: 'odra', vistula: 'wisla', moldava: 'vltava',
  drava: 'drau', sava: 'sava', adigio: 'etsch', adige: 'etsch', eno: 'inn', isonzo: 'soca', mosela: 'mosel',
  jori: 'jora', bovra: 'bovri', gudbrandsdalslagen: 'vorma lagen',
};

const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', PR: 'Puerto Rico', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

// Hora local de cada estado (en los que tienen dos, la de la mayoría).
const US_ZONES: Record<string, string> = {
  'America/Chicago': 'AL AR IL IA KS LA MN MS MO NE ND OK SD TN TX WI',
  'America/Denver': 'CO ID MT NM UT WY',
  'America/Phoenix': 'AZ',
  'America/Los_Angeles': 'CA NV OR WA',
  'America/Anchorage': 'AK',
  'Pacific/Honolulu': 'HI',
  'America/Puerto_Rico': 'PR',
};

const usState = (place: string) => place.match(/, ([A-Z]{2})$/)?.[1] ?? '';

const catalog = () => (require('./catalog.json') as { stations: Record<string, string[]> }).stations;

let index: Row[] | null = null;

// Armar el índice toma un cuarto de segundo, una vez: solo lo hacen el buscador
// y el mapa.
function rows(): Row[] {
  if (index) return index;
  const stations = catalog();
  index = [];
  for (const source of Object.keys(SOURCES) as WorldSource[]) {
    const country = foldText(`${countryByCode[SOURCES[source].country]?.name ?? ''} ${SOURCES[source].words}`);
    for (const raw of stations[source] ?? []) {
      const [, river, place, lat, lng] = raw.split('|');
      const name = foldText(river);
      const state = source === 'usgs' ? STATES[usState(place)] ?? '' : '';
      index.push({
        source, raw, river: name, core: riverCore(river), lat: Number(lat), lng: Number(lng),
        words: ` ${name} ${foldText(`${place.replace('~', ' ')} ${state}`)} ${country}`,
      });
    }
  }
  return index;
}

function toStation({ source, raw }: Pick<Row, 'source' | 'raw'>): WorldStation {
  const [id, river, where, lat, lng] = raw.split('|');
  const [place, basin = ''] = where.split('~').map((s) => s.trim());
  const country = source === 'usgs' && usState(where) === 'PR' ? 'PR' : SOURCES[source].country;
  return { code: `${source}:${id}`, source, river, place, basin, country, lat: Number(lat), lng: Number(lng) };
}

export function timeZoneOf(s: WorldStation): string {
  const state = s.source === 'usgs' ? usState(s.place) : '';
  const zone = state && Object.keys(US_ZONES).find((z) => US_ZONES[z].split(' ').includes(state));
  return zone || SOURCES[s.source].timeZone;
}

// Todas las palabras deben calzar al inicio de alguna del río, lugar, estado o
// país. Primero los ríos que se llaman así; después los que solo la contienen.
// Con `country` busca solo ahí, y sin texto entrega todos sus ríos.
export function searchWorld(query: string, limit = 30, country?: string): WorldStation[] {
  const words = foldText(query).split(' ').filter(Boolean);
  // "Raundalselva" debe encontrar "Raundalselvi": la terminación no se compara.
  const others = words.map((w) => ALIASES[w] ?? w.replace(/(.elv)(?:a|i|en)$/, '$1'));
  const names = [words.join(' '), words.map((w) => ALIASES[w] ?? w).join(' ')];
  if (names[0].length < 2 && !country) return [];
  const cores = names.map(riverCore);
  const rankOf = (row: Row, name: string, core: string) => (
    !name ? 3
    : row.core === core || row.river === name ? 0
    : row.river.startsWith(name) ? 1
    : row.river.includes(` ${name}`) ? 2 : 3);
  const hits: { row: Row; rank: number }[] = [];
  for (const row of rows()) {
    if (country && SOURCES[row.source].country !== country) continue;
    if (!words.every((w, i) => row.words.includes(` ${w}`) || row.words.includes(` ${others[i]}`))) continue;
    hits.push({ row, rank: Math.min(rankOf(row, names[0], cores[0]), rankOf(row, names[1], cores[1])) });
  }
  const byName = (a: Row, b: Row) => (a.river < b.river ? -1 : a.river > b.river ? 1 : 0);
  return hits
    .sort((a, b) => a.rank - b.rank || (a.rank < 3 ? a.row.river.length - b.row.river.length : 0) || byName(a.row, b.row))
    .slice(0, limit)
    .map((h) => toStation(h.row));
}

// Países con estaciones, sin leer el catálogo.
export const WORLD_COUNTRIES = [...new Set(Object.values(SOURCES).map((s) => s.country))];

// Encuadre de un país en el mapa, sin que una isla lejana lo aleje.
export function regionOfCountry(country: string) {
  const own = rows().filter((r) => SOURCES[r.source].country === country);
  const middle = (values: number[]) => {
    values.sort((a, b) => a - b);
    return [values[Math.floor(values.length * 0.03)], values[Math.floor(values.length * 0.97)]];
  };
  const [south, north] = middle(own.map((r) => r.lat));
  const [west, east] = middle(own.map((r) => r.lng));
  return {
    latitude: (south + north) / 2, longitude: (west + east) / 2,
    latitudeDelta: (north - south) * 1.2, longitudeDelta: (east - west) * 1.2,
  };
}

export function worldStation(code: string): WorldStation | null {
  const parsed = parseCode(code);
  if (!parsed) return null;
  const raw = catalog()[parsed.source]?.find((r) => r.startsWith(`${parsed.id}|`));
  return raw ? toStation({ source: parsed.source, raw }) : null;
}

// Estaciones de un río ya nombrado, la más cercana a `near` primero.
export function stationsOfRiver(name: string, country: string, near?: LatLng): WorldStation[] {
  const core = riverCore(name);
  if (!core) return [];
  const found = rows().filter((r) => r.core === core || r.core === ALIASES[core]).map(toStation).filter((s) => s.country === country);
  return near ? found.sort((a, b) => haversineKm(near, a) - haversineKm(near, b)) : found;
}

// Estaciones visibles en un mapa. De lejos muestra a lo más una por celda, así
// se reparten en vez de amontonarse; al acercarse aparecen todas. Las celdas
// son fijas en el mundo, no en la pantalla: al arrastrar siguen las mismas.
export function stationsInRegion(region: {
  latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number;
}, columns = 6, perColumn = 8): WorldStation[] {
  const height = 2 ** Math.round(Math.log2(region.latitudeDelta / perColumn));
  const width = 2 ** Math.round(Math.log2(region.longitudeDelta / columns));
  const cells = new Map<string, Row>();
  for (const row of rows()) {
    if (Math.abs(row.lat - region.latitude) > region.latitudeDelta / 2
      || Math.abs(row.lng - region.longitude) > region.longitudeDelta / 2) continue;
    const cell = `${Math.floor(row.lat / height)}|${Math.floor(row.lng / width)}`;
    if (!cells.has(cell)) cells.set(cell, row);
  }
  return [...cells.values()].map(toStation);
}

// La misma forma que las estaciones de la DGA, para reutilizar sus pantallas.
// Sin umbrales calibrados: la app muestra el caudal sin clasificar el nivel.
export function toFlowStation(s: WorldStation): FlowStation {
  const basin = s.basin && i18n.t('flows.basin', { name: s.basin });
  return {
    code: s.code, riverName: s.river, name: [s.place, basin].filter(Boolean).join(' · '),
    region: countryByCode[s.country]?.name ?? s.country, lat: s.lat, lng: s.lng,
    thrMedio: null, thrAlto: null, thrCrecida: null,
  };
}
