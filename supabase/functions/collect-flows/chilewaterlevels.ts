// Fuente: Chile Water Levels (chilewaterlevels.com), datos provisionales de la DGA.
// https://chilewaterlevels.com/llms-full.txt y /<región>/llms-full.txt publican
// la atribución, las rutas JSON, las unidades y los códigos de cada estación.
// Solo se incluyen códigos coincidentes con nuestro catálogo. En particular,
// Angostura Chacabuco y la descarga argentina no miden nuestras estaciones Baker y Futaleufú.
const regions = [
  { path: 'pucon', codes: ['09414001-3', '09412001-2', '09416001-4', '09417008-7', '09417002-8'] },
  { path: 'maipo', codes: ['05704016-5', '05704017-3', '05702001-6'] },
  { path: 'baker', codes: ['11614001-2', '11711000-1', '11701001-5'] },
  { path: 'panguipulli', codes: ['10100002-8', '10111001-K'] },
];

// Estas fichas publican caudal de la estación incluso cuando el formato
// GOES/mapa omite los indicadores de calidad de la respuesta antigua.
const measuredFlowCodes = new Set([
  '05704016-5', '05704017-3', '05702001-6', // El Ingenio, Yeso, Volcán
  '09414001-3', '09412001-2', '09417002-8', // Trancura (dos estaciones), Ojos del Caburgua
  '11711000-1', // Pascua antes de la junta con el Quetrú
]);

interface Reading { station_code: string; ts: string; flow: number }
type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
}

function reading(code: string, flow: unknown, timestamp: unknown): Reading | null {
  if (typeof flow !== 'number' || !Number.isFinite(flow) || flow <= 0 ||
      typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) ||
      timestamp <= 0 || timestamp > Date.now()) return null;
  return { station_code: code, ts: new Date(timestamp).toISOString(), flow };
}

function hasObservedFlow(current: Fields, code: string, derived: unknown): boolean {
  if (current.via === 'dga' || current.via === 'caudalrio') {
    return current.code === code && current.estimated === false &&
      current.extrapolated === false && current.unconfirmed === false;
  }
  if (current.via !== 'goes' && current.via !== 'scrape') return false;
  // 'via' describe la transmisión. Comprobar por separado si el proveedor
  // derivó el caudal o señaló algún problema con la medición.
  return measuredFlowCodes.has(code) && current.origin === 'live' && current.dgaTx === 1 &&
    current.noFlowReason === null && Array.isArray(derived) &&
    derived.every(item => typeof item === 'string' && item !== code);
}

function stationReading(stations: Fields, code: string, derived: unknown): Reading | null {
  const station = fields(stations[code]);
  const current = fields(station.current);
  const flags = [current.estimated, current.extrapolated, current.unconfirmed, current.calculated];
  if (station.code !== code || (current.code !== undefined && current.code !== code) ||
      flags.some(flag => flag !== undefined && flag !== false) || current.noFlowReason != null ||
      !hasObservedFlow(current, code, derived) ||
      typeof current.dgaStatus !== 'string' || !current.dgaStatus.startsWith('Transmitiendo') ||
      typeof current.t !== 'number' || !Number.isSafeInteger(current.t)) return null;
  // current.t está documentado como segundos UTC de la observación. generatedAt
  // y fetchedAt son horas de consulta, también cuando origin es 'cached'.
  return reading(code, current.flow, current.t * 1000);
}

function panguipulliReading(gauges: Fields, code: string): Reading | null {
  const key = code === '10100002-8' ? 'fuy' : 'sanpedro';
  const gauge = fields(gauges[key]);
  const live = (gauge.src === 'goes' || gauge.src === 'scrape') && gauge.ok === true &&
    gauge.txError === false && gauge.txStuck === false && gauge.stale === false;
  if (gauge.code !== code || gauge.available !== true || gauge.estimated !== false ||
      (gauge.ok !== true && gauge.reason !== 'stale') ||
      (!live && gauge.src !== 'dga' && gauge.src !== 'caudalrio') ||
      typeof gauge.iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(gauge.iso) ||
      Date.parse(gauge.iso) !== gauge.t) return null;
  return reading(code, gauge.cms, gauge.t);
}

export async function fetchChileWaterLevelsReadings(codes: string[]): Promise<Reading[]> {
  const requested = new Set(codes);
  const tasks = regions.filter((region) => region.codes.some((code) => requested.has(code))).map(async (region) => {
    const panguipulli = region.path === 'panguipulli';
    const endpoint = panguipulli ? 'current' : 'data';
    const response = await fetch(`https://chilewaterlevels.com/${region.path}/api/${endpoint}`, {
      signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Chile Water Levels ${region.path}: HTTP ${response.status}`);
    const payload = fields(await response.json());
    const collection = panguipulli ? payload.gauges : payload.stations;
    const derived = fields(fields(payload.source).direct).derived;
    if (!collection || typeof collection !== 'object' || Array.isArray(collection)) {
      throw new Error(`Chile Water Levels ${region.path}: formato desconocido`);
    }
    const result: Reading[] = [];
    for (const code of region.codes) {
      if (!requested.has(code)) continue;
      const value = panguipulli ? panguipulliReading(fields(collection), code) : stationReading(fields(collection), code, derived);
      if (value) result.push(value);
    }
    return result;
  });

  const results = await Promise.allSettled(tasks);
  const readings: Reading[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') readings.push(...result.value);
    else console.warn('Chile Water Levels:', String(result.reason));
  }
  if (results.length && results.every((r) => r.status === 'rejected')) {
    throw new Error('Chile Water Levels: ninguna región respondió correctamente');
  }
  return readings;
}
