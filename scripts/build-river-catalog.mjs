#!/usr/bin/env node
// Genera lib/world/catalog.json: las estaciones de Europa y Estados Unidos que
// publican caudal, con el nombre de su río. La app lo lleva incluido para poder
// buscar ríos sin señal; el caudal se pide en vivo a cada red (supabase/functions/_shared/sources.ts).
//
//   node scripts/build-river-catalog.mjs            # todas las redes
//   node scripts/build-river-catalog.mjs usgs arso  # solo algunas
//
// Si una red falla o devuelve muchas menos estaciones que antes, se conservan
// las filas que ya había: una caída de un servicio no puede borrar un país.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../lib/world/catalog.json', import.meta.url));
const HEADERS = { 'User-Agent': 'river-flow-client/1.0', Accept: 'application/json, text/xml, */*' };
const HOUR = 3600_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(50_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? await res.json() : await res.text();
    } catch (err) {
      if (attempt === 2) throw new Error(`${new URL(url).host}: ${err.message}`);
    }
  }
}

// ── Nombres ─────────────────────────────────────────────────────────────────

const SMALL = new Set(['de', 'del', 'des', 'du', 'la', 'le', 'les', 'las', 'los', 'of', 'the', 'at', 'near', 'above', 'below',
  'in', 'on', 'and', 'bei', 'am', 'an', 'der', 'im', 'nad', 'pod', 'w', 'a', 'i', 'y', 'd']);

export function titleCase(text) {
  return text.toLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{N}.'’]*/gu, (word, at) => (at > 0 && SMALL.has(word) ? word
    // "O'BANNON" → "O'Bannon", pero "MARTIN'S" → "Martin's".
    : word.replace(/^\p{L}(?:['’]\p{L}(?=\p{L}))?/u, (head) => head.toUpperCase())));
}
const isShouting = (s) => s === s.toUpperCase() && /\p{L}{2}/u.test(s);
const tidy = (s) => (isShouting(s) ? titleCase(s) : s).replace(/\s+/g, ' ').replace(/^[\s,.;-]+|[\s,;-]+$/g, '');

const US_WORDS = {
  R: 'River', RIV: 'River', RV: 'River', RVR: 'River', C: 'Creek', CR: 'Creek', CRK: 'Creek', CK: 'Creek',
  BR: 'Branch', B: 'Branch', BK: 'Brook', FK: 'Fork', FRK: 'Fork', F: 'Fork', PR: 'Prong', STR: 'Stream', STRM: 'Stream',
  LK: 'Lake', SPGS: 'Springs', SPG: 'Spring', CH: 'Channel', CN: 'Canal', TRIB: 'Tributary', AR: 'Arkansas',
  N: 'North', S: 'South', E: 'East', W: 'West', M: 'Middle',
  NF: 'North Fork', SF: 'South Fork', EF: 'East Fork', WF: 'West Fork', MF: 'Middle Fork',
  NB: 'North Branch', SB: 'South Branch', EB: 'East Branch', WB: 'West Branch',
  LTL: 'Little', LT: 'Little', L: 'Little', BG: 'Big', MT: 'Mount', ST: 'St.',
};
// En nombres con minúsculas solo se expanden abreviaturas inequívocas: "Rv", "Ck".
const US_WORDS_MIXED = new Set(['RIV', 'RV', 'RVR', 'CR', 'CRK', 'CK', 'BR', 'BK', 'FK', 'FRK', 'STR', 'STRM', 'SPGS', 'SPG', 'TRIB', 'LTL',
  'N', 'S', 'E', 'W', 'R', 'NF', 'SF', 'EF', 'WF', 'MF', 'NB', 'SB', 'EB', 'WB']);
const US_PLACE = {
  '@': 'at', at: 'at', a: 'at', near: 'near', nr: 'near', nea: 'near', above: 'above', abv: 'above', ab: 'above',
  abov: 'above', below: 'below', blw: 'below', belo: 'below', bl: 'below', bel: 'below',
  us: 'upstream of', upstr: 'upstream of', ds: 'downstream of', dnstr: 'downstream of',
};
// Dónde termina el río y empieza el lugar: "AT", "NR", "0.2 MI DS", "WEST OF"…
const US_SPLIT = new RegExp(
  '\\s+(?:(?=[\\d.]+\\s*(?:mi|mile|miles)\\b)|(?=(?:[NS]?[EW]|north|south|(?:north|south)?(?:east|west))\\s+of\\b)|'
  + '(@|at|near|nr|nea|above|abv|ab|abov|below|blw|belo|bl|bel|af|bf|in|on|ds|us|upstream|downstream|dnstr|upstr)\\.?\\s+)', 'i');

// "MF FLATHEAD R NR WEST GLACIER MT" → río "Middle Fork Flathead River",
// lugar "near West Glacier, MT".
export function splitUsName(raw) {
  const shouting = isShouting(raw.replace(/\bnr\b/g, ''));
  let name = raw.replace(/\s+/g, ' ').trim()
    // "N.UMPQUA" y "S.BR.TENMILE" vienen pegados.
    .replace(/\b([NSEWMF]|[NSEWM]F|BR)\.(?=[A-Za-z])/g, '$1 ')
    // "M F FLATHEAD" → "MF FLATHEAD": horquilla (fork) o brazo (branch).
    .replace(/^([NSEWM])\.? ([FB])\.? /, '$1$2 ');
  // California escribe "RIVER A BARSTOW" por "at".
  if (shouting) name = name.replace(/\b(R|C|CR|RIVER|CREEK|SLOUGH|TRABUCO|WEIR) A (?=\S)/, '$1 AT ');
  const cut = name.match(US_SPLIT);
  let riverRaw = cut ? name.slice(0, cut.index) : name;
  let rest = cut ? name.slice(cut.index + cut[0].length) : '';
  const connector = (cut?.[1] ?? '').toLowerCase();
  // "SWEETWATER CREEK,BROWNSVILLE RD,…": lo que sigue a la coma es el lugar.
  const comma = riverRaw.indexOf(',');
  const extra = comma > 0 ? riverRaw.slice(comma + 1) : '';
  if (comma > 0) riverRaw = riverRaw.slice(0, comma);
  // El estado final queda siempre como ", WV".
  rest = rest.replace(/[\s,.]+([A-Za-z]{2})\.?$/, (all, st) => (/^[A-Z]{2}$/.test(st) ? `, ${st}` : all));
  const state = rest.match(/, [A-Z]{2}$/)?.[0] ?? '';
  const river = tidy(riverRaw.split(' ').map((w) => {
    const key = w.replace(/\.$/, '').toUpperCase();
    return shouting || US_WORDS_MIXED.has(key) ? US_WORDS[key] ?? w : w;
  }).join(' '));
  const spot = tidy(rest.slice(0, rest.length - state.length));
  const place = [tidy(extra), [US_PLACE[connector] ?? connector, spot].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return { river: shouting ? titleCase(river) : river, place: (place + state).replace(/\bof of\b/, 'of') };
}

const dropLead = (s, re) => { const out = s.replace(re, ''); return out ? out[0].toUpperCase() + out.slice(1) : s; };
const FR_ARTICLE = /^(?:la|le|les)\s+|^l['’]\s*/i;

// Friuli y Lombardía informan el lugar pero no el río. Cada estación se ubicó
// por sus coordenadas en el cauce con nombre más cercano, según OpenStreetMap.
const ITALIAN_RIVERS = {
  fvg: {
    Natisone: [35, 86], Isonzo: [66], Fella: [90], Stella: [104], Sile: [106], Noncello: [132], Vipacco: [165], Lemene: [172],
    Tagliamento: [239, 526], Cellina: [241], 'Scolmatore Corno': [513], Slizza: [571], 'Rio del Lago': [572],
  },
  lom: {
    Adda: [10793, 10797, 10799, 10805, 22520], Agogna: [22534], Arno: [22517], Bevera: [22516], Breggia: [22528], Brembo: [22515],
    Certesa: [22587], Cherio: [22588], Chiese: [10798, 22511], Lambro: [10802, 10803, 10804, 22079, 22522, 22537],
    'Lambro Meridionale': [22531], Liro: [22512], Lura: [22525], Mallero: [10794], Mella: [22077], Mincio: [22030],
    Oglio: [22028, 22078], Olona: [10800, 22524], Poschiavino: [22532], Serio: [22518, 22519], Terdoppio: [22521], Ticino: [22027],
  },
};
// Los ríos que vienen de Eslovenia también se buscan por su otro nombre.
const SLOVENE_NAMES = { Isonzo: 'Soča', Vipacco: 'Vipava' };
// Lugares que vienen con el río pegado: "Venzone Tagliamento".
const ITALIAN_PLACES = { 132: 'Pordenone', 241: 'Prescudin', 513: 'Tagliamento', 526: 'Venzone' };

// [río, lugar] de una estación; una nueva, aún sin río, queda con su propio nombre.
function italianName(net, id, station) {
  const river = Object.keys(ITALIAN_RIVERS[net]).find((r) => ITALIAN_RIVERS[net][r].includes(Number(id)));
  if (!river) return [station, ''];
  const place = ITALIAN_PLACES[id] ?? station.replace(/(?:\s+(?:idro|\d|ss\d+))+$/i, '');
  return [river, [place, SLOVENE_NAMES[river]].filter(Boolean).join(' · ')];
}

// NVE dice en qué río está cada estación ("Sjoa/Vorma-Lågen/Glommavassdraget"),
// menos en el cauce principal, donde solo da la cuenca. Esas se ubicaron igual
// que las italianas (el Etna viene anotado en el río donde desemboca). Los números son los de la estación sin el ".0" final.
const NORWEGIAN_RIVERS = {
  Glomma: '2.17 2.43 2.112 2.122 2.227 2.269 2.393 2.410 2.412 2.429 2.441 2.453 2.489 2.603 2.604 2.605 2.1254',
  Nidelva: '19.109 19.127 19.128 123.20 123.22', Storelva: '18.10 55.37 56.13 79.25 85.2', Farelva: '16.133 16.497 16.523',
  Hallingdalselva: '12.9 12.97 12.167', Lærdalselvi: '73.1 73.2 73.4', Altaelva: '212.9 212.11', Aurlandselvi: '72.7 72.22',
  Drammenselva: '12.285 12.534', Fortunselvi: '75.18 75.100', Gaula: '83.2 83.7', Helgåa: '127.6 127.11', Nea: '123.21 123.34',
  Skibotnelva: '205.3 205.8', Skienselva: '16.522 16.524', Stjørdalselva: '124.12 124.16', Suldalslågen: '36.6 36.34', Adamsfjordelva: '229.22',
  Akerselva: '6.9', Etna: '12.70', Begna: '12.290', Bjerkreimselva: '27.25', Bjoreio: '50.11', Bolstadelvi: '62.115', Brattlandsdalåa: '36.121', Daleelva: '61.10',
  Dalelva: '79.24', Ekso: '63.18', Elvegårdselva: '173.22', Follaelva: '129.5', Frostdøla: '73.21', Grytebekken: '6.10', Hobølelva: '3.22',
  Hæreidselvi: '74.1', Kautokeinoelva: '212.10', Kolfosselva: '94.2', Kvænangselva: '209.3', Kåfjordelva: '206.2', Levangselva: '126.3',
  Loelva: '88.4', Lundereidelva: '17.10', Mosseelva: '3.23', Myrkdalselvi: '62.10', Mørkriselvi: '75.22', Målselva: '196.35', Måna: '16.19',
  Neidenelva: '244.2', Nepåselva: '148.2', Ranelva: '156.49', Reisaelva: '208.3', Råheimsdalselva: '83.12', Sagelva: '85.12', Sagåa: '313.8',
  Snarumselva: '12.99', Steinkjerelva: '128.8', Stenselva: '1.49', Storutla: '74.109', Storåna: '20.2', Storåni: '12.76', Storåselva: '128.24',
  Strandaelvi: '62.116', Straumen: '16.187', Tinne: '16.23', Tista: '1.50', Tokke: '16.117', Tømmerelva: '189.4', Tørrfjordelva: '166.3',
  Usteåne: '12.164', Vosso: '62.5', Ørjeelva: '1.48', Ådalselva: '12.15', Åmdalselva: '95.4',
};
// Miden el agua de un techo, un túnel o una escalera de peces, no la del río.
const NOT_A_RIVER = /grønt tak|regnbed|fisketrapp|smoltrør|ålerør|overføring|lukeslipp|minstevannføring|kilde \d/i;
// Costas, islas y comunas que NVE pone donde iría el río, y arroyos sin nombre.
const NORWEGIAN_AREA = /vassdraget$|kommuner?$|^kyst | og |omegn$|landet$|fjorden øst$|^(?:svalbard|magerøya|nordfolda)$|^(?:elv|bekk) (?:fra|i) /i;

const sameNorwegian = (a, b) => [a, b].map((s) => s.toLowerCase().replace(/elv[ai]?$/, '')).every((s, i, all) => s === all[0]);

export function norwegianName(id, station, hierarchy) {
  const [first, ...above] = hierarchy.split('/');
  // "Vossovassdraget" es "la cuenca del Vosso".
  const basin = [first, ...above].reverse().find((s) => /vassdraget$/i.test(s))?.replace(/[s-]?vassdraget$/i, '');
  const number = id.replace(/\.0$/, '');
  // "Rauma v/Stuguflåten": el Rauma en Stuguflåten.
  const [, spotRiver, spot] = station.match(/^(.+?)\s*(?: ved |\bv\/|[,/])\s*(.+)$/) ?? [];
  const river = Object.keys(NORWEGIAN_RIVERS).find((r) => NORWEGIAN_RIVERS[r].split(' ').includes(number))
    ?? (NORWEGIAN_AREA.test(first) ? spotRiver ?? station : first.replace(/\s*\(.*\)$/, ''));
  const place = spotRiver && sameNorwegian(spotRiver, river) ? spot : station === river ? '' : station;
  return [river, [place, basin && !sameNorwegian(basin, river) && `~${basin}`].filter(Boolean).join(' ')];
}

// ── Redes ───────────────────────────────────────────────────────────────────
// Cada una devuelve [id, río, lugar, lat, lng].

const RECENT = 3 * 24 * HOUR;

let hydrology;
// Catálogo de hidrología de Inglaterra, compartido por sus dos redes. Algunos
// campos vienen repetidos como lista: ["River Dove", "Dove"].
const hydrologyStations = () => (hydrology ??= get('https://environment.data.gov.uk/hydrology/id/stations.json?observedProperty=waterFlow&status.label=Active&_limit=2000&_projection=stationGuid,riverName,label,lat,long')
  .then(({ items }) => items.map((s) => {
    const [id, river, label, lat, lng] = [s.stationGuid, s.riverName, s.label, s.lat, s.long].map((v) => [v].flat()[0]);
    return { id, river, label, lat, lng };
  }).filter((s) => s.lat)));

const sources = {
  async usgs(now) {
    const base = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections';
    const since = iso(now - RECENT);
    const [latest, meta] = await Promise.all([
      get(`${base}/latest-continuous/items?f=json&parameter_code=00060&datetime=${since}/..&limit=50000&properties=monitoring_location_id,value`),
      get(`${base}/combined-metadata/items?f=json&parameter_code=00060&data_type=Continuous%20values&end=${iso(now - 10 * 24 * HOUR)}/..&limit=50000&skipGeometry=true&properties=monitoring_location_id,monitoring_location_name,site_type_code`),
    ]);
    const names = new Map(meta.features.filter((f) => f.properties.site_type_code === 'ST')
      .map((f) => [f.properties.monitoring_location_id, f.properties.monitoring_location_name]));
    const rows = new Map();
    for (const f of latest.features) {
      const id = f.properties.monitoring_location_id;
      if (f.properties.value === null || !f.geometry || !names.has(id)) continue;
      const { river, place } = splitUsName(names.get(id));
      rows.set(id, [id.replace(/^USGS-/, ''), river, place, f.geometry.coordinates[1], f.geometry.coordinates[0]]);
    }
    return [...rows.values()];
  },

  async hubeau(now) {
    const base = 'https://hubeau.eaufrance.fr/api/v2/hydrometrie';
    // Qué estaciones publican caudal (Q) y no solo altura: una hora completa,
    // ya recibida, en cuatro ventanas para no esperar una respuesta enorme.
    const windows = [0, 1, 2, 3].map((i) => {
      const from = now - 4 * HOUR + i * HOUR / 4;
      return get(`${base}/observations_tr?grandeur_hydro=Q&date_debut_obs=${iso(from)}&date_fin_obs=${iso(from + HOUR / 4)}&size=20000&fields=code_station`);
    });
    const [stations, ...active] = await Promise.all([
      get(`${base}/referentiel/stations?en_service=true&size=10000&format=json&fields=code_station,libelle_station,libelle_cours_eau,longitude_station,latitude_station`),
      ...windows,
    ]);
    const live = new Set(active.flatMap((w) => w.data.map((d) => d.code_station)));
    return stations.data.filter((s) => live.has(s.code_station)).map((s) => {
      // "La Durance à Embrun [La Clapière]" → "Embrun [La Clapière]"
      const place = s.libelle_station.match(/\s(?:à|au|aux|en)\s+(.+)$/)?.[1] ?? s.libelle_station;
      const river = s.libelle_cours_eau || s.libelle_station.replace(/\s(?:à|au|aux|en)\s+.+$/, '');
      return [s.code_station, dropLead(river.replace(/[[\]]/g, ''), FR_ARTICLE), place, s.latitude_station, s.longitude_station];
    });
  },

  async ea(now) {
    const base = 'https://environment.data.gov.uk/flood-monitoring';
    const [stations, latest, named] = await Promise.all([
      get(`${base}/id/stations?parameter=flow&_limit=10000`),
      get(`${base}/data/readings?latest&parameter=flow&_limit=10000`),
      hydrologyStations(),
    ]);
    // Tres de cada cuatro vienen sin río: se toma del otro catálogo inglés
    // cuando hay una estación en el mismo punto (a menos de ~300 m).
    const riverNear = (lat, lng) => named.find((h) => h.river
      && Math.hypot((h.lat - lat) * 111, (h.lng - lng) * 111 * Math.cos(lat * Math.PI / 180)) < 0.3)?.river;
    const live = new Set(latest.items.filter((r) => typeof r.value === 'number' && Date.parse(r.dateTime) > now - RECENT)
      .map((r) => r.measure.split('/').pop()));
    return stations.items.flatMap((s) => {
      const measure = [s.measures ?? []].flat().map((m) => m['@id'].split('/').pop()).find((id) => live.has(id));
      if (!measure || typeof s.lat !== 'number') return [];
      const label = tidy([s.label].flat()[0]).replace(/\s+(?:gs|gsm|fgs|fgs gsm)$/i, '');
      const river = [s.riverName].flat()[0] || riverNear(s.lat, s.long);
      return [[measure, dropLead(river || label, /^river\s+/i), river ? label : '', s.lat, s.long]];
    });
  },

  async eah(now) {
    const base = 'https://environment.data.gov.uk/hydrology';
    const [stations, latest] = await Promise.all([
      hydrologyStations(),
      get(`${base}/data/readings.json?latest&observedProperty=waterFlow&period=900&_limit=2000`),
    ]);
    const live = new Set(latest.items.filter((r) => Date.parse(`${r.dateTime}Z`) > now - RECENT)
      .map((r) => r.measure['@id'].split('/').pop().slice(0, 36)));
    return stations.filter((s) => live.has(s.id)).map((s) => [s.id, dropLead(s.river || s.label, /^river\s+/i), s.label, s.lat, s.lng]);
  },

  async sepa(now) {
    const base = 'https://timeseries.sepa.org.uk/KiWIS/KiWIS?service=kisters&type=queryServices&datasource=0&format=json';
    const [series, stations] = await Promise.all([
      get(`${base}&request=getTimeseriesList&stationparameter_name=Flow&ts_name=15minute&returnfields=station_name,station_no,station_latitude,station_longitude,ts_id,coverage`),
      get(`${base}&request=getStationList&returnfields=station_no,river_name`),
    ]);
    const rivers = new Map(stations.slice(1).map(([no, river]) => [no, river]));
    return series.slice(1).filter((r) => r[6] && Date.parse(r[6]) > now - RECENT && r[2]).map(([name, no, lat, lng, ts]) => {
      const river = (rivers.get(no) || '').replace(/\s*\(.*\)$/, '');
      return [ts, river || name, river ? name : '', Number(lat), Number(lng)];
    });
  },

  async bafu() {
    const base = 'https://api.existenz.ch/apiv1/hydro';
    const [places, latest] = await Promise.all([get(`${base}/locations`), get(`${base}/latest?parameters=flow`)]);
    const live = new Set(latest.payload.map((r) => r.loc));
    return Object.values(places.payload).map((p) => p.details).filter((d) => live.has(d.id) && d.lat)
      .map((d) => [d.id, d['water-body-name'], d.name, d.lat, d.lon]);
  },

  async smhi(now) {
    const list = await get('https://opendata-download-hydroobs.smhi.se/api/version/latest/parameter/2.json');
    // SMHI nombra la estación por el lugar y solo informa la cuenca, que puede
    // no ser el río donde está: se marca con "~" y la app la muestra como tal.
    return list.station.filter((s) => s.active && s.to > now - RECENT)
      .map((s) => [s.key, tidy(s.name), s.catchmentName ? `~${tidy(s.catchmentName)}` : '', s.latitude, s.longitude]);
  },

  async syke(now) {
    const base = 'https://rajapinnat.ymparisto.fi/api/Hydrologiarajapinta/1.1/odata';
    const day = iso(now - 6 * 24 * HOUR).slice(0, 10);
    // La API entrega de a 500 filas y sin total por página: se piden en paralelo.
    const pages = (path, n) => Promise.all(Array.from({ length: n }, (_, i) => get(`${base}/${path}&$top=500&$skip=${i * 500}`)))
      .then((r) => r.flatMap((p) => p.value));
    const [places, flows] = await Promise.all([
      pages('Paikka?$filter=Suure_Id%20eq%202&$orderby=Paikka_Id', 2),
      pages(`Virtaama?$filter=Aika%20ge%20datetime%27${day}T00:00:00%27&$select=Paikka_Id&$orderby=Paikka_Id`, 6),
    ]);
    const live = new Set(flows.map((f) => f.Paikka_Id));
    const degrees = (s) => { const v = String(s).padStart(6, '0'); return +v.slice(0, 2) + +v.slice(2, 4) / 60 + +v.slice(4, 6) / 3600; };
    return places.filter((p) => live.has(p.Paikka_Id) && p.KoordLat)
      .map((p) => {
        // "Jalasjoki, Luopa" trae el río; el resto solo el lugar y su cuenca.
        const [, river, spot] = p.Nimi.match(/^(\S*(?:joki|älven)),\s*(.+)$/) ?? [null, p.Nimi, ''];
        const basin = p.PaaVesalNimi && p.PaaVesalNimi !== river ? `~${p.PaaVesalNimi}` : '';
        return [String(p.Paikka_Id), river, `${spot} ${basin}`.trim(), degrees(p.KoordLat), degrees(p.KoordLong)];
      });
  },

  async wsv() {
    const list = await get('https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations.json?timeseries=Q&includeTimeseries=true&includeCurrentMeasurement=true');
    return list.filter((s) => s.latitude && s.timeseries.some((t) => t.shortname === 'Q' && t.currentMeasurement))
      .map((s) => [s.uuid, tidy(s.water.longname), tidy(s.longname), s.latitude, s.longitude]);
  },

  async arso() {
    const xml = await get('https://www.arso.gov.si/xml/vode/hidro_podatki_zadnji.xml', 'text');
    const pick = (block, tag) => (block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] ?? '')
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&amp;/g, '&');
    return [...xml.matchAll(/<postaja\s([^>]*)>(.*?)<\/postaja>/gs)].filter(([, , body]) => pick(body, 'pretok')).map(([, attrs, body]) => {
      const attr = (name) => attrs.match(new RegExp(`${name}="([^"]*)"`))?.[1];
      return [attr('sifra'), pick(body, 'reka'), pick(body, 'merilno_mesto'), Number(attr('wgs84_sirina')), Number(attr('wgs84_dolzina'))];
    });
  },

  async imgw(now) {
    const list = await get('https://danepubliczne.imgw.pl/api/data/hydro/');
    return list.filter((s) => s.przeplyw && s.lat && Date.parse(`${s.przeplyw_data.replace(' ', 'T')}Z`) > now - RECENT)
      .map((s) => [s.id_stacji, s.rzeka, s.stacja, Number(s.lat), Number(s.lon)]);
  },

  async chmi() {
    const { data } = await get('https://opendata.chmi.cz/hydrology/now/metadata/meta1.json');
    const col = Object.fromEntries(data.data.header.split(',').map((h, i) => [h, i]));
    const rows = new Map(data.data.values.filter((v) => v[col.SPAQ_UNIT] === 'M3_S')
      .map((v) => [v[col.objID], [v[col.objID], v[col.STREAM_NAME], v[col.STATION_NAME], v[col.GEOGR1], v[col.GEOGR2]]]));
    return [...rows.values()];
  },

  async aca() {
    const { providers } = await get('https://aplicacions.aca.gencat.cat/sdim2/apirest/catalog?componentType=aforament');
    return providers.flatMap((p) => p.sensors).filter((s) => s.unit === 'm³/s' && s.state === 'online' && s.location).map((s) => {
      const [lat, lng] = s.location.split(' ').map(Number);
      const listed = (s.componentAdditionalInfo?.Riu ?? '').trim();
      const river = /^n\/d$/i.test(listed) ? '' : titleCase(listed);
      return [s.sensor, dropLead(river || s.componentDesc, /^riu\s+/i), s.componentDesc.replace(/\s*\(.*\)$/, '').replace(/_/g, ' - '), lat, lng];
    });
  },

  async bz() {
    const base = 'https://geoservices.buergernetz.bz.it/services/meteo/v1';
    const [stations, sensors] = await Promise.all([get(`${base}/stations`), get(`${base}/sensors?sensor_code=Q`)]);
    const live = new Set(sensors.map((s) => s.SCODE));
    return stations.features.map((f) => f.properties).filter((s) => live.has(s.SCODE)).map((s) => {
      // "PASSER BEI MERAN" / "PASSIRIO A MERANO": el río en alemán y el nombre
      // italiano como lugar, para que la búsqueda encuentre cualquiera de los dos.
      const [river, place] = tidy(s.NAME_D).split(/\s+(?:bei|-)\s+/i);
      const italian = tidy(s.NAME_I);
      return [s.SCODE, river, [place, italian].filter((x, i, a) => x && a.indexOf(x) === i && x !== tidy(s.NAME_D)).join(' · '), s.LAT, s.LONG];
    });
  },

  async fvg(now) {
    const { measures } = await get('https://monitor.protezionecivile.fvg.it/api/sensors/27/measures/latest');
    return measures.filter((m) => m.value !== null && Date.parse(`${m.dt.replace(' ', 'T')}Z`) > now - RECENT)
      .map((m) => [m.station_id, ...italianName('fvg', m.station_id, m.station_name), m.lat, m.lon]);
  },

  async lom(now) {
    const base = 'https://www.dati.lombardia.it/resource';
    const stations = await get(`${base}/nf78-nj6b.json?tipologia=Portata%20fiume&$limit=200`);
    const mine = stations.map((s) => `'${s.idsensore}'`).join(',');
    const recent = encodeURIComponent(`idsensore in (${mine}) and stato not like 'N%' and data > '${iso(now - RECENT).slice(0, 19)}'`);
    const latest = await get(`${base}/647i-nhxk.json?$select=idsensore&$group=idsensore&$limit=200&$where=${recent}`);
    const live = new Set(latest.map((r) => r.idsensore));
    return stations.filter((s) => live.has(s.idsensore)).map((s) => [s.idsensore, ...italianName('lom', s.idsensore, s.nomestazione), s.lat, s.lng]);
  },

  async ehyd() {
    const base = 'https://gis.lfrz.gv.at/api/geodata/i000501/ogc/features/v1/collections/i000501:pegel_aktuell/items';
    const { features } = await get(`${base}?f=json&limit=2000`);
    return features.filter((f) => f.properties.parameter === 'Q' && f.properties.einheit === 'm³/s' && f.properties.wert !== null)
      .map((f) => [String(f.properties.hzbnr), f.properties.gewaesser, f.properties.messstelle, f.geometry.coordinates[1], f.geometry.coordinates[0]]);
  },

  async nve() {
    // Las lecturas piden clave, pero el mapa abierto de NVE dice qué estaciones
    // en servicio publican caudal (1001) en tiempo real.
    const { features } = await get('https://kart.nve.no/enterprise/rest/services/HydrologiskeData3/MapServer/3/query?f=json&outSR=4326'
      + `&outFields=stasjonnr,stasjonnavn,elvenavnhierarki&where=${encodeURIComponent('stasjonparameterkode=1001 AND stasjonstatus=1')}`);
    return features.filter(({ attributes: a }) => !NOT_A_RIVER.test(a.stasjonnavn))
      .map(({ attributes: a, geometry: g }) => [a.stasjonnr, ...norwegianName(a.stasjonnr, a.stasjonnavn, a.elvenavnhierarki), g.y, g.x]);
  },
};

// ── Salida ──────────────────────────────────────────────────────────────────

const clean = (s) => String(s ?? '').replace(/[|\n\r]+/g, ' ').replace(/\s+/g, ' ').trim();

function toRows(list) {
  // Algunas redes repiten estaciones en su lista.
  return [...new Map(list.map((row) => [String(row[0]), row])).values()]
    .map(([id, river, place, lat, lng]) => [clean(id), clean(river), clean(place), Number(lat), Number(lng)])
    .filter(([id, river, , lat, lng]) => id && river && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0))
    .map(([id, river, place, lat, lng]) => [id, river, place === river ? '' : place, lat.toFixed(3), lng.toFixed(3)].join('|'))
    .sort((a, b) => a.localeCompare(b, 'en'));
}

async function main() {
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((s) => !sources[s]);
  if (unknown.length) throw new Error(`Red desconocida: ${unknown.join(', ')}. Hay: ${Object.keys(sources).join(', ')}`);
  const previous = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => ({ stations: {} }));
  const now = Date.now();
  let failed = 0;
  const stations = Object.fromEntries(await Promise.all(Object.entries(sources).map(async ([id, load]) => {
    const old = previous.stations[id] ?? [];
    if (wanted.length && !wanted.includes(id)) return [id, old];
    const start = Date.now();
    try {
      const rows = toRows(await load(now));
      if (rows.length === 0 || rows.length < old.length * 0.6) throw new Error(`solo ${rows.length} estaciones (antes ${old.length})`);
      console.log(`${id.padEnd(7)} ${String(rows.length).padStart(5)} estaciones  ${((Date.now() - start) / 1000).toFixed(1)} s`);
      return [id, rows];
    } catch (err) {
      failed++;
      console.error(`${id.padEnd(7)} FALLÓ: ${err.message}. Se conservan ${old.length}.`);
      return [id, old];
    }
  })));
  const body = Object.entries(stations).map(([id, rows]) => `${JSON.stringify(id)}: [\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]`).join(',\n');
  await writeFile(OUT, `{"built": ${JSON.stringify(iso(now).slice(0, 10))}, "stations": {\n${body}\n}}\n`);
  const total = Object.values(stations).reduce((n, r) => n + r.length, 0);
  console.log(`Total: ${total} estaciones`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
