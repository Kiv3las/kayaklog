const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const GAULEY = 'usgs:03189100';
const HOUR = 3600_000;
const realFetch = globalThis.fetch;
let store;
let api;
let resolveStation;
let pinOf;
let rivers;

beforeEach(() => {
  store = new Map();
  const storage = { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); } };
  const cache = new Map();
  const stubs = {
    '@react-native-async-storage/async-storage': { default: storage },
    'lib/supabase': { supabase: {} },
    'lib/i18n': { default: { t: (k) => k } },
    'lib/dates': { isoFromDate: (d) => d.toISOString().slice(0, 10) },
  };
  api = loadTs('lib/worldFlows.ts', stubs, cache);
  rivers = loadTs('lib/riverStation.ts', stubs, cache);
  ({ resolveStation, pinOf } = rivers);
});
afterEach(() => { globalThis.fetch = realFetch; });

const usgs = (...rows) => ({ features: rows.map(([ms, cfs]) => ({ properties: { time: new Date(ms).toISOString(), value: String(cfs) } })) });
function serve(body) {
  const urls = [];
  globalThis.fetch = async (url) => { urls.push(url); return new Response(JSON.stringify(typeof body === 'function' ? body(url) : body)); };
  return urls;
}
const offline = () => { globalThis.fetch = async () => { throw new TypeError('Network request failed'); }; };

test('days follow the local time of the river, including daylight saving', () => {
  const { dayIn, startOfDayIn } = loadTs('lib/zonedDays.ts');
  assert.equal(startOfDayIn('2026-07-01', 'America/New_York'), Date.parse('2026-07-01T04:00:00Z'));
  assert.equal(startOfDayIn('2026-12-23', 'America/New_York'), Date.parse('2026-12-23T05:00:00Z'));
  assert.equal(startOfDayIn('2026-03-29', 'Europe/Ljubljana'), Date.parse('2026-03-28T23:00:00Z'));
  assert.equal(startOfDayIn('2026-03-30', 'Europe/Ljubljana'), Date.parse('2026-03-29T22:00:00Z'));
  assert.equal(dayIn(Date.parse('2026-12-23T02:00:00Z'), 'America/Los_Angeles'), '2026-12-22');
  assert.equal(dayIn(Date.parse('2026-12-23T05:00:00Z'), 'America/New_York'), '2026-12-23');
});

test('readings add up across visits and expire after a week', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const r = (hoursAgo, flow) => ({ ts: new Date(now - hoursAgo * HOUR).toISOString(), flow, isSample: false });
  const merged = api.mergeReadings([r(200, 1), r(5, 2), r(3, 3)], [r(3, 30), r(1, 4)], now);
  assert.deepEqual(merged.map((x) => x.flow), [2, 30, 4]);
  assert.deepEqual(api.mergeReadings([r(300, 1), r(200, 2)], [], now).map((x) => x.flow), [2], 'keeps the last known reading');
});

test('an international station has trend, history and no thresholds', async () => {
  const now = Date.now();
  serve(usgs([now - 25 * HOUR, 1000], [now - 2 * HOUR, 2000], [now - HOUR, 2100]));
  const current = await api.worldCurrent(GAULEY);
  assert.equal(current.station.riverName, 'Gauley River');
  assert.equal(current.latest.flow, 59.47);
  assert.equal(current.dayAgo.flow, 28.32);
  const detail = await api.stationDetail(GAULEY);
  assert.equal(detail.hourly.length, 3);
  assert.ok(detail.daily.length >= 2);
  assert.deepEqual([detail.forecast, detail.station.thrAlto], [[], null]);
});

test('coming back within minutes does not ask the network again', async () => {
  const urls = serve(usgs([Date.now() - HOUR, 1000]));
  await Promise.all([api.stationDetail(GAULEY), api.stationDetail(GAULEY)]);
  await api.worldCurrent(GAULEY);
  assert.equal(urls.length, 1);
});

test('without signal the last reading stays, and an unknown one fails', async () => {
  offline();
  await assert.rejects(api.stationDetail(GAULEY));
  assert.equal(await api.cachedStationDetail(GAULEY), null);
  serve(usgs([Date.now() - HOUR, 1000]));
  await api.stationDetail(GAULEY);
  offline();
  const known = await api.cachedStationDetail(GAULEY);
  assert.equal(known.hourly.at(-1).flow, 28.32);
});

test('the flow of a past day averages that local day only', async () => {
  const day = Date.parse('2025-09-20T04:00:00Z'); // 00:00 en Virginia Occidental
  const urls = serve(usgs([day - HOUR, 9000], [day + HOUR, 2000], [day + 5 * HOUR, 3000], [day + 25 * HOUR, 9000]));
  assert.equal((await api.dayFlow(GAULEY, '2025-09-20')).toFixed(2), (2500 * 0.028316846592).toFixed(2));
  assert.match(urls[0], /datetime=2025-09-20T04:00:00Z\/2025-09-21T03:59:59Z/);
});

test('a network that only has the latest reading has no past days', async () => {
  serve([{ przeplyw: '4', przeplyw_data: new Date().toISOString().slice(0, 19).replace('T', ' ') }]);
  const { stations } = require('../lib/world/catalog.json');
  assert.equal(await api.dayFlow(`imgw:${stations.imgw[0].split('|')[0]}`, '2025-05-10'), null);
});

test('source details follow the station', () => {
  const info = api.sourceInfo(GAULEY);
  assert.equal(info.timeZone, 'America/New_York');
  assert.equal(info.page, 'https://waterdata.usgs.gov/monitoring-location/USGS-03189100/');
  assert.equal(info.shortHistory, false);
  assert.deepEqual(api.sourceInfo('09414001-3'), { name: 'DGA', timeZone: 'America/Santiago', stationId: '09414001-3', shortHistory: false, live: true });
  // Finlandia publica el promedio de ayer: no sirve para avisar.
  assert.deepEqual([GAULEY, 'syke:1003'].map((code) => api.sourceInfo(code).live), [true, false]);
});

test('a river finds its station, and an ambiguous one is not guessed', () => {
  const dga = [{ station: { code: '1', riverName: 'Trancura (Puesco)' } }, { station: { code: '2', riverName: 'Fuy' } }];
  assert.equal(resolveStation({ name: 'Río Trancura', country: 'CL' }, dga), '1');
  assert.equal(resolveStation({ name: 'Fuy', country: 'CL', station: '9' }, dga), '9', 'the chosen station wins');
  assert.equal(resolveStation({ name: 'Fuy', country: 'CL' }, null), null);
  assert.equal(resolveStation({ name: 'Fuy', country: 'AR' }, dga), null);
  assert.equal(resolveStation({ name: 'Rhein', country: 'DE' }, dga), null);
  const near = { lat: 50.36, lng: 7.6 }; // Koblenz
  assert.match(resolveStation({ name: 'Rhein', country: 'DE' }, dga, near), /^wsv:/);
  assert.deepEqual(pinOf([{ sectionLocations: { Alto: { end: near } } }]), near);
  assert.equal(pinOf([{}]), undefined);
});

test('a run logged today takes the current flow, and a past one its daily mean', async () => {
  const today = new Date().toISOString().slice(0, 10);
  serve(usgs([Date.now() - 2 * HOUR, 1000], [Date.now() - HOUR, 2000]));
  assert.deepEqual(await api.flowForLog(GAULEY, today, today), { flow: 56.63, kind: 'now' });
  const noon = Date.parse('2025-09-20T16:00:00Z');
  serve(usgs([noon, 1000], [noon + HOUR, 3000]));
  const past = await api.flowForLog(GAULEY, '2025-09-20', today);
  assert.deepEqual([past.kind, past.flow.toFixed(1)], ['day', '56.6']);
  serve(usgs());
  assert.equal(await api.flowForLog(GAULEY, '2025-09-21', today), null);
  offline();
  await assert.rejects(api.flowForLog(GAULEY, '2025-09-22', today));
});

test('station names become river names without losing which river it is', () => {
  const dga = ['Trancura', 'Trancura (Puesco)', 'Colorado (Maipo)', 'Carhuello (Dirty Toilet)'];
  assert.equal(rivers.logName('Trancura (Puesco)', dga), 'Trancura');
  assert.equal(rivers.logName('Colorado (Maipo)', dga), 'Colorado (Maipo)');
  assert.equal(rivers.logName('Carhuello (Dirty Toilet)', [...dga, 'Río Carhuello']), 'Carhuello');
  const items = dga.map((riverName, i) => ({ station: { code: `${i}`, riverName, name: `Estación ${i}` } }));
  assert.deepEqual(rivers.stationChoices({ name: 'río trancura', country: 'CL' }, items).map((c) => c.code), ['0', '1']);
  const soca = rivers.stationChoices({ name: 'Soča', country: 'SI' }, null, { lat: 46.33, lng: 13.6 });
  assert.deepEqual(soca.map((c) => c.place), ['Kršovec I', 'Log Čezsoški', 'Kobarid I', 'Solkan I']);
});

test('a station becomes a river to log, with its country', () => {
  assert.deepEqual(rivers.riverOfStation({ code: '09412001-2', riverName: 'Trancura (Puesco)' }, ['Trancura']),
    { name: 'Trancura', country: 'CL', station: '09412001-2' });
  assert.deepEqual(rivers.riverOfStation({ code: GAULEY, riverName: 'x' }, []).country, 'US');
  const swedish = rivers.riverOfStation({ code: 'smhi:10016', riverName: 'Magnor' }, []);
  assert.deepEqual([swedish.name, swedish.country], ['Göta Älv', 'SE']);
  // Noruega informa el río y además la cuenca: vale el río.
  const norwegian = rivers.riverOfStation({ code: 'nve:12.136.0', riverName: 'x' }, []);
  assert.deepEqual([norwegian.name, norwegian.country], ['Åbjøra', 'NO']);
});
