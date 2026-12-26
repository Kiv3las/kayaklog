// Redes oficiales que publican caudales. Le preguntan a cada una, por UNA
// estación, tanto el teléfono (lib/world/sources.ts) como los avisos del servidor
// (flow-alerts); aquí se traduce cada formato a lecturas en m³/s. Las estaciones
// salen de scripts/build-river-catalog.mjs, y scripts/check-river-sources.mjs
// comprueba en vivo que todas sigan respondiendo.

export interface Reading { ts: string; flow: number; isSample: boolean }

export type WorldSource =
  | 'usgs' | 'hubeau' | 'ea' | 'eah' | 'sepa' | 'bafu' | 'smhi' | 'syke'
  | 'wsv' | 'arso' | 'imgw' | 'chmi' | 'aca' | 'bz' | 'fvg' | 'lom' | 'ehyd' | 'nve';

type Point = [ms: number, flow: number];

interface Source {
  name: string;       // sigla corta: "dato USGS de hace 20 min"
  words: string;      // cómo buscar el país, además de su nombre en la app
  country: string;    // código ISO, como en lib/countries.ts
  timeZone: string;
  credit: string;     // atribución que pide la licencia, en su idioma
  page: string;       // sitio público; {id} se reemplaza por la estación
  basinOnly?: true;   // nombra la estación y la cuenca, pero no el río
  daily?: true;       // publica un promedio por día, con uno o dos días de atraso
  // Días de historial que entrega de una vez; 0 si solo publica el último dato.
  history: number;
  load: (id: string, from: number, to: number) => Promise<Point[]>;
  // Promedio de un día pasado, para redes cuyo tiempo real dura poco.
  dayMean?: (id: string, day: string) => Promise<number | null>;
}

const TIMEOUT_MS = 15_000;
const SLOW_TIMEOUT_MS = 30_000;      // Inglaterra tarda entre 2 y 17 s
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const CFS = 0.028316846592;          // 1 pie³/s en m³/s
const ML_PER_DAY = 1000 / 86_400;    // 1 megalitro/día en m³/s

async function getText(url: string, timeout = TIMEOUT_MS): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}
// Para redes que publican todas sus estaciones en un solo archivo: varias
// estaciones a la vista comparten una descarga.
const shared = new Map<string, { at: number; text: Promise<string> }>();
function getShared(url: string): Promise<string> {
  const last = shared.get(url);
  if (last && Date.now() - last.at < 60_000) return last.text;
  const text = getText(url);
  shared.set(url, { at: Date.now(), text });
  text.catch(() => shared.delete(url));
  return text;
}
const getJson = async (url: string, timeout?: number): Promise<any> => JSON.parse(await getText(url, timeout));

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19) + 'Z';
const isoDay = (ms: number) => iso(ms).slice(0, 10);
// Number(null) y Number('') dan 0: sin esto, "sin dato" se leería como río seco.
const num = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const two = (n: number) => String(n).padStart(2, '0');

// Fecha y hora de pared en Europa central ("23/12/2026", "19:20"). Se pide con
// un margen de un par de horas, así que basta la hora de invierno (UTC+1).
function centralEurope(ms: number) {
  const d = new Date(ms + HOUR);
  return {
    y: String(d.getUTCFullYear()), m: two(d.getUTCMonth() + 1), d: two(d.getUTCDate()),
    h: two(d.getUTCHours()), min: two(d.getUTCMinutes()),
  };
}

const EA_CREDIT = 'Contains Environment Agency data © Crown copyright. Open Government Licence v3.0.';

export const SOURCES: Record<WorldSource, Source> = {
  usgs: {
    name: 'USGS', words: 'usa eeuu united states', country: 'US', timeZone: 'America/New_York', history: 7,
    credit: 'U.S. Geological Survey, National Water Information System.',
    page: 'https://waterdata.usgs.gov/monitoring-location/USGS-{id}/',
    async load(id, from, to) {
      const { features } = await getJson('https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items?f=json&parameter_code=00060'
        + `&monitoring_location_id=USGS-${id}&datetime=${iso(from)}/${iso(to)}&limit=5000&skipGeometry=true&properties=time,value`);
      return features.map((f: any) => [Date.parse(f.properties.time), num(f.properties.value) * CFS]);
    },
  },
  hubeau: {
    name: "Hub'Eau", words: 'france', country: 'FR', timeZone: 'Europe/Paris', history: 7,
    credit: "Hub'Eau, HydroPortail (SCHAPI, DREAL). Licence Ouverte.",
    page: 'https://www.hydro.eaufrance.fr/stationhydro/{id}/fiche',
    async load(id, from, to) {
      if (to < Date.now() - 30 * DAY) return []; // más atrás responde con error
      const { data } = await getJson('https://hubeau.eaufrance.fr/api/v2/hydrometrie/observations_tr?grandeur_hydro=Q&size=5000&fields=date_obs,resultat_obs'
        + `&code_entite=${id}&date_debut_obs=${iso(from)}&date_fin_obs=${iso(to)}`);
      return data.map((d: any) => [Date.parse(d.date_obs), num(d.resultat_obs) / 1000]);
    },
    // El tiempo real guarda un mes; antes de eso está el promedio diario.
    async dayMean(id, day) {
      const { data } = await getJson('https://hubeau.eaufrance.fr/api/v2/hydrometrie/obs_elab?grandeur_hydro_elab=QmnJ&fields=date_obs_elab,resultat_obs_elab'
        + `&code_entite=${id}&date_debut_obs_elab=${day}&date_fin_obs_elab=${day}`);
      const value = num(data[0]?.resultat_obs_elab) / 1000;
      return Number.isFinite(value) ? value : null;
    },
  },
  ea: {
    name: 'EA', words: 'england inglaterra united kingdom', country: 'GB', timeZone: 'Europe/London', history: 7, credit: EA_CREDIT,
    page: 'https://check-for-flooding.service.gov.uk/river-and-sea-levels',
    async load(id, from, to) {
      const unit = id.endsWith('-Ml_d') ? ML_PER_DAY : 1;
      // Pedir por rango de fechas demora varias veces más que "desde": el
      // rango queda solo para días pasados.
      const when = Date.now() - to < DAY ? `since=${iso(from)}` : `startdate=${isoDay(from)}&enddate=${isoDay(to)}`;
      const { items } = await getJson(`https://environment.data.gov.uk/flood-monitoring/id/measures/${encodeURIComponent(id)}/readings?${when}&_limit=2000`, SLOW_TIMEOUT_MS);
      return items.map((r: any) => [Date.parse(r.dateTime), num(r.value) * unit]);
    },
  },
  eah: {
    name: 'EA', words: 'england inglaterra united kingdom', country: 'GB', timeZone: 'Europe/London', history: 7, credit: EA_CREDIT,
    page: 'https://environment.data.gov.uk/hydrology/station/{id}',
    async load(id, from, to) {
      const { items } = await getJson(`https://environment.data.gov.uk/hydrology/id/measures/${id}-flow-i-900-m3s-qualified/readings.json`
        + `?mineq-date=${isoDay(from)}&maxeq-date=${isoDay(to)}&_limit=2000`);
      // Viene sin zona; la red publica en UTC.
      return items.map((r: any) => [Date.parse(`${r.dateTime}Z`), num(r.value)]);
    },
  },
  sepa: {
    name: 'SEPA', words: 'scotland escocia united kingdom', country: 'GB', timeZone: 'Europe/London', history: 7,
    credit: 'Contains SEPA data © Scottish Environment Protection Agency. Open Government Licence v3.0.',
    page: 'https://waterlevels.sepa.org.uk/',
    async load(id, from, to) {
      const [series] = await getJson('https://timeseries.sepa.org.uk/KiWIS/KiWIS?service=kisters&type=queryServices&datasource=0&request=getTimeseriesValues'
        + `&ts_id=${id}&from=${iso(from)}&to=${iso(to)}&returnfields=Timestamp,Value&format=json`);
      return series.data.map(([ts, value]: [string, number | null]) => [Date.parse(ts), num(value)]);
    },
  },
  bafu: {
    name: 'BAFU', words: 'switzerland', country: 'CH', timeZone: 'Europe/Zurich', history: 7,
    credit: 'Bundesamt für Umwelt BAFU, Hydrologie (via api.existenz.ch).',
    page: 'https://www.hydrodaten.admin.ch/en/seen-und-fluesse/stations-and-data/{id}',
    async load(id, from, to) {
      const { payload } = await getJson('https://api.existenz.ch/apiv1/hydro/daterange?parameters=flow'
        + `&locations=${id}&startdate=${isoDay(from)}&enddate=${isoDay(to + DAY)}`);
      return payload.map((p: any) => [p.timestamp * 1000, num(p.val)]);
    },
  },
  smhi: {
    name: 'SMHI', words: 'sweden', country: 'SE', timeZone: 'Europe/Stockholm', history: 1, basinOnly: true,
    credit: 'SMHI. CC BY 4.0.',
    page: 'https://www.smhi.se/data/hydrologi/ladda-ner-hydrologiska-observationer',
    async load(id) {
      const { value } = await getJson(`https://opendata-download-hydroobs.smhi.se/api/version/latest/parameter/2/station/${id}/period/latest-day/data.json`);
      return value.map((v: any) => [v.date, num(v.value)]);
    },
  },
  syke: {
    name: 'SYKE', words: 'finland', country: 'FI', timeZone: 'Europe/Helsinki', history: 7, basinOnly: true, daily: true,
    credit: 'Suomen ympäristökeskus SYKE. CC BY 4.0.',
    page: 'https://www.vesi.fi/karttapalvelu/',
    async load(id, from, to) {
      const { value } = await getJson('https://rajapinnat.ymparisto.fi/api/Hydrologiarajapinta/1.1/odata/Virtaama?$select=Aika,Arvo&$orderby=Aika%20desc&$top=40'
        + `&$filter=Paikka_Id%20eq%20${id}%20and%20Aika%20ge%20datetime%27${isoDay(from)}T00:00:00%27%20and%20Aika%20le%20datetime%27${isoDay(to)}T00:00:00%27`);
      // Un valor por día: se ubica al mediodía para no caer en el día vecino.
      return value.map((v: any) => [Date.parse(`${v.Aika}Z`) + 12 * HOUR, num(v.Arvo)]);
    },
  },
  wsv: {
    name: 'WSV', words: 'germany', country: 'DE', timeZone: 'Europe/Berlin', history: 7,
    credit: 'Wasserstraßen- und Schifffahrtsverwaltung des Bundes, PEGELONLINE. DL-DE→Zero 2.0.',
    page: 'https://www.pegelonline.wsv.de/gast/start',
    async load(id, from, to) {
      const list = await getJson(`https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/${id}/Q/measurements.json?start=${iso(from)}&end=${iso(to)}`);
      return list.map((m: any) => [Date.parse(m.timestamp), num(m.value)]);
    },
  },
  arso: {
    name: 'ARSO', words: 'slovenia', country: 'SI', timeZone: 'Europe/Ljubljana', history: 0,
    credit: 'Agencija Republike Slovenije za okolje (ARSO).',
    page: 'https://www.arso.gov.si/vode/podatki/',
    async load(id) {
      const xml = await getShared('https://www.arso.gov.si/xml/vode/hidro_podatki_zadnji.xml');
      const start = xml.search(new RegExp(`<postaja\\s[^>]*sifra="${id}"`));
      if (start < 0) return [];
      const block = xml.slice(start, xml.indexOf('</postaja>', start));
      const pick = (tag: string) => block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
      return [[Date.parse(`${pick('datum_cet')?.replace(' ', 'T')}:00+01:00`), num(pick('pretok'))]];
    },
  },
  imgw: {
    name: 'IMGW', words: 'poland', country: 'PL', timeZone: 'Europe/Warsaw', history: 0,
    credit: 'Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. '
      + 'Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.',
    page: 'https://hydro.imgw.pl/#/station/hydro/{id}',
    async load(id) {
      const [s] = await getJson(`https://danepubliczne.imgw.pl/api/data/hydro/id/${id}`);
      return s?.przeplyw_data ? [[Date.parse(`${s.przeplyw_data.replace(' ', 'T')}Z`), num(s.przeplyw)]] : [];
    },
  },
  chmi: {
    name: 'ČHMÚ', words: 'czechia czech republic chequia', country: 'CZ', timeZone: 'Europe/Prague', history: 1,
    credit: 'Český hydrometeorologický ústav (ČHMÚ). CC BY 4.0.',
    page: 'https://hydro.chmi.cz/hppsoldv/hpps_main.php',
    async load(id) {
      const { objList } = await getJson(`https://opendata.chmi.cz/hydrology/now/data/${id}.json`);
      const flow = objList[0]?.tsList.find((s: any) => s.tsConID === 'Q' && s.unit === 'M3_S');
      return (flow?.tsData ?? []).map((d: any) => [Date.parse(d.dt), num(d.value)]);
    },
  },
  aca: {
    name: 'ACA', words: 'spain catalonia cataluna', country: 'ES', timeZone: 'Europe/Madrid', history: 1,
    credit: "Agència Catalana de l'Aigua (ACA).",
    page: 'https://aplicacions.aca.gencat.cat/sdim21/',
    async load(id, from, to) {
      const at = (ms: number) => { const c = centralEurope(ms); return `${c.d}/${c.m}/${c.y}T${c.h}:${c.min}:00`; };
      // Entrega las 200 lecturas más nuevas del rango (unas 16 h): se avanza
      // hacia atrás hasta cubrirlo.
      const points: Point[] = [];
      for (let until = to + 2 * HOUR, page = 0; page < 4; page++) {
        const { observations = [] } = await getJson(`https://aplicacions.aca.gencat.cat/sdim2/apirest/data/AFORAMENT-EST/${id}`
          + `?limit=200&from=${at(from)}&to=${at(until)}`);
        for (const o of observations) points.push([o.time, num(o.value)]);
        const oldest = Math.min(...observations.map((o: any) => o.time));
        if (observations.length < 200 || oldest >= until) break;
        until = oldest;
      }
      return points;
    },
  },
  bz: {
    name: 'Alto Adige', words: 'italy south tyrol alto adige', country: 'IT', timeZone: 'Europe/Rome', history: 7,
    credit: 'Provincia Autonoma di Bolzano – Alto Adige, Ufficio Idrologia. CC0.',
    page: 'https://meteo.provincia.bz.it/dati-stazioni.asp',
    async load(id, from, to) {
      const at = (ms: number) => { const c = centralEurope(ms); return c.y + c.m + c.d + c.h + c.min; };
      const list = await getJson('https://geoservices.buergernetz.bz.it/services/meteo/v1/timeseries?sensor_code=Q'
        + `&station_code=${id}&date_from=${at(from)}&date_to=${at(to + 2 * HOUR)}`);
      return list.map((p: any) => [
        Date.parse(p.DATE.replace(/CES?T$/, (z: string) => (z === 'CEST' ? '+02:00' : '+01:00'))), num(p.VALUE),
      ]);
    },
  },
  fvg: {
    name: 'Friuli', words: 'italy friuli venezia giulia', country: 'IT', timeZone: 'Europe/Rome', history: 7,
    credit: 'Fonte: Protezione Civile della Regione Friuli Venezia Giulia. CC BY 4.0.',
    page: 'https://monitor.protezionecivile.fvg.it/',
    async load(id, from, to) {
      const { measures } = await getJson(`https://monitor.protezionecivile.fvg.it/api/stations/${id}/sensors/27/measures?from=${iso(from)}&to=${iso(to)}`);
      // Viene sin zona; la red publica en UTC.
      return measures.map((m: any) => [Date.parse(`${m.dt.replace(' ', 'T')}Z`), num(m.value)]);
    },
  },
  lom: {
    name: 'ARPA Lombardia', words: 'italy lombardy', country: 'IT', timeZone: 'Europe/Rome', history: 7,
    credit: 'ARPA Lombardia. CC0.',
    page: 'https://www.dati.lombardia.it/d/647i-nhxk',
    async load(id, from, to) {
      // Todo el año en hora de invierno (UTC+1). Guarda solo el año en curso.
      const at = (ms: number) => iso(ms + HOUR).slice(0, 19);
      const list = await getJson('https://www.dati.lombardia.it/resource/647i-nhxk.json?$select=data,valore,stato&$order=data&$limit=2000'
        + `&idsensore=${id}&$where=data%20between%20%27${at(from)}%27%20and%20%27${at(to)}%27`);
      // Estados que parten con N (NA, NV…): sin dato o no válido.
      return list.map((r: any) => [Date.parse(`${r.data.slice(0, 19)}+01:00`), /^N/.test(r.stato ?? '') ? NaN : num(r.valore)]);
    },
  },
  ehyd: {
    name: 'eHYD', words: 'austria', country: 'AT', timeZone: 'Europe/Vienna', history: 0,
    credit: 'Hydrographischer Dienst Österreich (eHYD). CC BY 4.0.',
    page: 'https://ehyd.gv.at/',
    async load(id) {
      const { features } = await getJson(`https://gis.lfrz.gv.at/api/geodata/i000501/ogc/features/v1/collections/i000501:pegel_aktuell/items/pegel_aktuell.${id}?f=json`);
      return features.map(({ properties: p }: any) => [Date.parse(p.zeitpunkt), p.parameter === 'Q' && p.einheit === 'm³/s' ? num(p.wert) : NaN]);
    },
  },
  nve: {
    name: 'NVE', words: 'norway norge', country: 'NO', timeZone: 'Europe/Oslo', history: 7,
    credit: 'Norges vassdrags- og energidirektorat (NVE), HydAPI. NLOD.',
    page: 'https://sildre.nve.no/station/{id}',
    // Pide clave, así que cada uno pone su manera de preguntar: el teléfono, a
    // nuestro servidor; el servidor, directo a NVE.
    load: () => Promise.reject(new Error('Falta cómo preguntarle a NVE')),
  },
};

export function isNveStationId(id: unknown): id is string {
  return typeof id === 'string' && /^\d{1,4}\.\d{1,5}\.\d{1,3}$/.test(id);
}

export function parseCode(code: string): { source: WorldSource; id: string } | null {
  // Los avisos también vienen de la base, no solo del catálogo. El ID pasa
  // a las URL de los proveedores y al patrón que lee el XML de Eslovenia.
  if (typeof code !== 'string' || code.length > 64) return null;
  const at = code.indexOf(':');
  const source = code.slice(0, at) as WorldSource;
  if (at <= 0 || !Object.prototype.hasOwnProperty.call(SOURCES, source)) return null;
  const id = code.slice(at + 1);
  const valid = source === 'nve' ? isNveStationId(id) : /^[A-Za-z0-9_-]+$/.test(id);
  return valid ? { source, id } : null;
}

// Lecturas de una estación, de la más antigua a la más nueva y a lo más una
// por hora, como las de la DGA. Cada red ordena distinto, repite lecturas y
// marca "sin dato" a su manera (nulo, vacío o negativo).
export async function fetchReadings(code: string, from: number, to = Date.now()): Promise<Reading[]> {
  const parsed = parseCode(code);
  if (!parsed) throw new Error(`Estación desconocida: ${code}`);
  const points = (await SOURCES[parsed.source].load(parsed.id, from, to))
    .filter(([ms, flow]) => Number.isFinite(ms) && Number.isFinite(flow) && flow >= 0 && ms <= to + HOUR)
    .sort((a, b) => a[0] - b[0]);
  const hourly = new Map<number, Point>();
  for (const point of points) hourly.set(Math.floor(point[0] / HOUR), point);
  return [...hourly.values()].map(([ms, flow]) => ({
    ts: new Date(ms).toISOString(), flow: Number(flow.toPrecision(4)), isSample: false,
  }));
}
