const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const { SOURCES, fetchReadings, parseCode } = loadTs('lib/world/sources.ts');
const { countryByCode } = loadTs('lib/countries.ts');
const catalog = require('../lib/world/catalog.json');

const NOW = Date.parse('2026-12-23T19:30:00Z');
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// Responde a cada petición con un cuerpo de verdad (recortado) y anota la URL.
function serve(...bodies) {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    const body = bodies[Math.min(urls.length, bodies.length) - 1];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body));
  };
  return urls;
}
const read = (code, from = NOW - 26 * 3600_000, to = NOW) => fetchReadings(code, from, to);
const brief = (list) => list.map((r) => [r.ts, r.flow]);

test('Friuli reads UTC and Lombardy reads winter time and skips invalid values', async () => {
  let urls = serve({ result: 'OK', count: 2, total: 2, measures: [
    { station_id: 526, dt: '2026-12-23 19:15:00', value: 210.8 }, { station_id: 526, dt: '2026-12-23 18:00:00', value: 218.1 },
  ] });
  assert.deepEqual(brief(await read('fvg:526')), [['2026-12-23T18:00:00.000Z', 218.1], ['2026-12-23T19:15:00.000Z', 210.8]]);
  assert.match(urls[0], /stations\/526\/sensors\/27\/measures\?from=2026-12-22T17:30:00Z&to=2026-12-23T19:30:00Z/);
  urls = serve([
    { data: '2026-12-23T19:00:00.000', valore: '49.389', stato: 'VA' }, { data: '2026-12-23T18:00:00.000', valore: '-999', stato: 'VA' },
    { data: '2026-12-23T17:00:00.000', valore: '50', stato: 'NA' },
  ]);
  assert.deepEqual(brief(await read('lom:22520')), [['2026-12-23T18:00:00.000Z', 49.39]]);
  assert.match(urls[0], /idsensore=22520&\$where=data%20between%20%272026-12-22T18:30:00%27%20and%20%272026-12-23T20:30:00%27/);
});

test('every source is catalogued, credited and has a known country and zone', () => {
  assert.deepEqual(Object.keys(SOURCES).sort(), Object.keys(catalog.stations).sort());
  for (const [id, s] of Object.entries(SOURCES)) {
    assert.ok(countryByCode[s.country], `${id}: ${s.country}`);
    assert.ok(s.name && s.credit && s.page.startsWith('https://'), id);
    assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', { timeZone: s.timeZone }), id);
  }
});

test('every station ID in the shipped catalog is accepted by the shared parser', () => {
  for (const [source, stations] of Object.entries(catalog.stations)) {
    for (const row of stations) {
      const id = row.split('|')[0];
      assert.deepEqual(parseCode(`${source}:${id}`), { source, id });
    }
  }
});

test('malformed station codes stop before contacting a provider', async () => {
  const urls = serve({});
  for (const code of [
    'usgs:', 'usgs:1:2', 'ea:a/b', 'bafu:abc?x', 'usgs:1&x', 'arso:10.0',
    'nve:1', 'nve:1.2.3,2.3.4', 'nve:1.2.3 ', 'usgs:' + '1'.repeat(60),
  ]) {
    assert.equal(parseCode(code), null, code);
    await assert.rejects(read(code), /desconocida/);
  }
  assert.deepEqual(urls, []);
});

test('USGS converts cubic feet to m³/s and never reads a gap as a dry river', async () => {
  const urls = serve({ features: [
    { properties: { time: '2026-12-23T18:30:00+00:00', value: '850' } },
    { properties: { time: '2026-12-23T19:15:00+00:00', value: null } },
    { properties: { time: '2026-12-23T17:30:00+00:00', value: '876' } },
  ] });
  assert.deepEqual(brief(await read('usgs:03189100')), [
    ['2026-12-23T17:30:00.000Z', 24.81], ['2026-12-23T18:30:00.000Z', 24.07],
  ]);
  assert.match(urls[0], /monitoring_location_id=USGS-03189100&datetime=2026-12-22T17:30:00Z\/2026-12-23T19:30:00Z/);
});

test("Hub'Eau converts litres and sorts, and old days use the daily mean", async () => {
  serve({ data: [
    { date_obs: '2026-12-23T18:20:00Z', resultat_obs: 280 }, { date_obs: '2026-12-23T02:20:00Z', resultat_obs: 443 },
  ] });
  assert.deepEqual(brief(await read('hubeau:J705401001')), [
    ['2026-12-23T02:20:00.000Z', 0.443], ['2026-12-23T18:20:00.000Z', 0.28],
  ]);
  serve({ data: [{ date_obs_elab: '2025-05-10', resultat_obs_elab: 61 }] });
  assert.equal(await SOURCES.hubeau.dayMean('J705401001', '2025-05-10'), 0.061);
  serve({ data: [] });
  assert.equal(await SOURCES.hubeau.dayMean('J705401001', '2025-05-10'), null);
});

test('English flood gauges handle both units and past dates', async () => {
  const items = [{ dateTime: '2026-12-23T19:00:00Z', value: 7.959 }];
  let urls = serve({ items });
  assert.deepEqual(brief(await read('ea:F2102-flow-logged-i-15_min-m3_s', Date.now() - 3600_000, Date.now() + 1)), [['2026-12-23T19:00:00.000Z', 7.959]]);
  assert.match(urls[0], /\?since=/);
  urls = serve({ items: [{ dateTime: '2026-12-01T12:00:00Z', value: 86.4 }] });
  const past = Date.parse('2026-12-01T00:00:00Z');
  assert.deepEqual(brief(await read('ea:3390TH-flow--Mean-15_min-Ml_d', past, past + 86_399_000)), [['2026-12-01T12:00:00.000Z', 1]]);
  assert.match(urls[0], /\?startdate=2026-12-01&enddate=2026-12-01/);
});

test('English hydrology times without a zone are UTC', async () => {
  serve({ items: [{ dateTime: '2026-12-23T18:30:00', value: 1.345 }] });
  assert.deepEqual(brief(await read('eah:48513a18-e485-4317-ae92-93bf4f7f3e54')), [['2026-12-23T18:30:00.000Z', 1.345]]);
});

test('Scotland, Switzerland, Sweden and Germany', async () => {
  serve([{ ts_id: '67191010', rows: '2', data: [['2026-12-23T18:30:00.000Z', 3.749], ['2026-12-23T19:15:00.000Z', null]] }]);
  assert.deepEqual(brief(await read('sepa:67191010')), [['2026-12-23T18:30:00.000Z', 3.749]]);
  serve({ payload: [{ timestamp: 1798053000, loc: '2009', par: 'flow', val: 86.52 }] });
  assert.deepEqual(brief(await read('bafu:2009')), [['2026-12-23T19:10:00.000Z', 86.52]]);
  serve({ value: [{ date: 1798052400000, value: 37.6, quality: 'O' }] });
  assert.deepEqual(brief(await read('smhi:2357')), [['2026-12-23T19:00:00.000Z', 37.6]]);
  serve([{ timestamp: '2026-12-23T20:15:00+01:00', value: 1.11 }]);
  assert.deepEqual(brief(await read('wsv:abc')), [['2026-12-23T19:15:00.000Z', 1.11]]);
});

test('Finland publishes one value per day, placed at noon', async () => {
  serve({ value: [{ Aika: '2026-12-21T00:00:00', Arvo: '25.55' }, { Aika: '2026-12-22T00:00:00', Arvo: null }] });
  assert.deepEqual(brief(await read('syke:894')), [['2026-12-21T12:00:00.000Z', 25.55]]);
});

test('Slovenia picks its station out of the national file', async () => {
  const xml = '<arsopodatki><postaja  sifra="1060"  wgs84_dolzina="15.9953"><reka>Mura</reka><datum_cet>2026-12-23 19:30</datum_cet><pretok>69.2</pretok></postaja>'
    + '<postaja  sifra="1070"  wgs84_dolzina="16.05448"><reka>Mura</reka><datum_cet>2026-12-23 20:00</datum_cet><pretok></pretok></postaja></arsopodatki>';
  serve(xml);
  assert.deepEqual(brief(await read('arso:1060')), [['2026-12-23T18:30:00.000Z', 69.2]]);
  assert.deepEqual(await read('arso:1070'), []);
  assert.deepEqual(await read('arso:9999'), []);
});

test('Poland, Czechia and Austria', async () => {
  serve([{ id_stacji: '151140030', przeplyw: '0.11', przeplyw_data: '2026-12-23 18:50:00' }]);
  assert.deepEqual(brief(await read('imgw:151140030')), [['2026-12-23T18:50:00.000Z', 0.11]]);
  serve([{ id_stacji: '151140030', przeplyw: null, przeplyw_data: null }]);
  assert.deepEqual(await read('imgw:151140030'), []);
  serve({ objList: [{ objID: 'x', tsList: [
    { tsConID: 'H', unit: 'CM', tsData: [{ dt: '2026-12-23T19:00:00Z', value: 99 }] },
    { tsConID: 'Q', unit: 'M3_S', tsData: [{ dt: '2026-12-23T19:10:00Z', value: 1.724 }] },
  ] }] });
  assert.deepEqual(brief(await read('chmi:x')), [['2026-12-23T19:10:00.000Z', 1.724]]);
  const at = { zeitpunkt: '2026-12-23T20:00:00+01:00', wert: 58.7, einheit: 'm³/s', parameter: 'Q' };
  serve({ features: [{ properties: at }] });
  assert.deepEqual(brief(await read('ehyd:203323')), [['2026-12-23T19:00:00.000Z', 58.7]]);
  // Si la estación pasa a informar altura, no se muestra como caudal.
  serve({ features: [{ properties: { ...at, wert: 212, einheit: 'cm', parameter: 'W' } }] });
  assert.deepEqual(await read('ehyd:203323'), []);
});

test('South Tyrol understands winter and summer time', async () => {
  serve([{ DATE: '2026-12-23T19:20:00CET', VALUE: 38.9 }]);
  assert.deepEqual(brief(await read('bz:19850PG')), [['2026-12-23T18:20:00.000Z', 38.9]]);
  serve([{ DATE: '2025-05-11T00:00:00CEST', VALUE: 36.4 }]);
  assert.deepEqual(brief(await read('bz:19850PG')), [['2025-05-10T22:00:00.000Z', 36.4]]);
});

test('Catalonia pages back until the range is covered', async () => {
  const page = (newest, n) => ({ observations: Array.from({ length: n }, (_, i) => ({ value: '2.5', time: newest - i * 300_000 })) });
  const urls = serve(page(NOW, 200), page(NOW - 199 * 300_000, 120));
  const list = await read('aca:CALC001230');
  assert.equal(urls.length, 2);
  assert.match(urls[0], /from=22\/12\/2026T18:30:00&to=23\/12\/2026T22:30:00/);
  assert.equal(list.at(-1).ts, new Date(NOW).toISOString());
  assert.ok(list.length >= 26 && list.every((r) => r.flow === 2.5));
});

test('readings are hourly, ascending, unique, and drop negative or future values', async () => {
  const row = (time, value) => ({ properties: { time, value } });
  serve({ features: [
    row('2026-12-23T18:45:00Z', '100'), row('2026-12-23T18:00:00Z', '90'), row('2026-12-23T18:45:00Z', '100'),
    row('2026-12-23T17:59:00Z', '80'), row('2026-12-23T19:10:00Z', '-999999'), row('2027-01-01T00:00:00Z', '5'),
  ] });
  assert.deepEqual((await read('usgs:1')).map((r) => r.ts), ['2026-12-23T17:59:00.000Z', '2026-12-23T18:45:00.000Z']);
});

test('server errors and unknown stations reject instead of returning zeros', async () => {
  globalThis.fetch = async () => new Response('busy', { status: 503 });
  await assert.rejects(read('usgs:1'), /HTTP 503/);
  await assert.rejects(read('nope:1'), /desconocida/);
  assert.equal(parseCode('09414001-3'), null);
});

// Noruega le pregunta a nuestro servidor, que guarda la clave.
function norway(reply) {
  const asked = [];
  const { fetchReadings: ask } = loadTs('lib/world/sources.ts', {
    'lib/supabase': { supabase: { functions: { invoke: async (name, { body }) => { asked.push([name, body]); return reply(body); } } } },
  });
  return { asked, ask };
}
const HOUR = 3600_000;

test('Norwegian stations on screen travel together and each gets its own readings', async () => {
  const { asked, ask } = norway(() => ({ data: { '2.595.0': [[NOW - HOUR, 12.34567], [NOW, 12.5]], '103.3.0': [[NOW, 3]] }, error: null }));
  const lists = await Promise.all([
    ask('nve:2.595.0', NOW - 26 * HOUR, NOW), ask('nve:103.3.0', NOW - 26 * HOUR + 4, NOW + 4),
    ask('nve:62.15.0', NOW - 26 * HOUR, NOW), ask('nve:2.595.0', NOW - 26 * HOUR, NOW),
  ]);
  assert.deepEqual(asked, [['nve-flows', { stations: ['2.595.0', '103.3.0', '62.15.0'], from: NOW - 26 * HOUR, to: NOW + 4 }]]);
  assert.deepEqual(lists.map(brief), [
    [['2026-12-23T18:30:00.000Z', 12.35], ['2026-12-23T19:30:00.000Z', 12.5]], [['2026-12-23T19:30:00.000Z', 3]], [],
    [['2026-12-23T18:30:00.000Z', 12.35], ['2026-12-23T19:30:00.000Z', 12.5]],
  ]);
});

test('an old day is asked apart from the latest hours and a large map is split', async () => {
  const { asked, ask } = norway(() => ({ data: {}, error: null }));
  const august = Date.parse('2026-08-10T22:00:00Z');
  await Promise.all([
    ask('nve:2.595.0', august, august + 24 * HOUR),
    ...Array.from({ length: 41 }, (_, i) => ask(`nve:${i + 1}.1.0`, NOW - 26 * HOUR, NOW)),
  ]);
  assert.deepEqual(asked.map(([, body]) => [body.stations.length, body.to - body.from]), [[1, 24 * HOUR], [40, 26 * HOUR], [1, 26 * HOUR]]);
});

test('when the server cannot answer every waiting station fails, and the next try asks again', async () => {
  let up = false;
  const { asked, ask } = norway(() => (up ? { data: { '2.595.0': [[NOW, 9]] }, error: null } : { data: null, error: new Error('503') }));
  const results = await Promise.allSettled([ask('nve:2.595.0', NOW - HOUR, NOW), ask('nve:103.3.0', NOW - HOUR, NOW)]);
  assert.deepEqual(results.map((r) => r.reason?.message), ['503', '503']);
  up = true;
  assert.deepEqual(brief(await ask('nve:2.595.0', NOW - HOUR, NOW)), [['2026-12-23T19:30:00.000Z', 9]]);
  assert.equal(asked.length, 2);
});
