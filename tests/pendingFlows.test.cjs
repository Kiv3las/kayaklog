const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const GAULEY = 'usgs:03189100';
const TRANCURA = '09414001-3';
const TODAY = '2026-12-23';
const realFetch = globalThis.fetch;

let session; // null: el teléfono todavía no recupera la sesión
let readings; // lo que responde la base para un día; un Error es "sin señal"
let boardDown;
let asked;
let api;
let flows;

const row = (over = {}) => ({
  code: TRANCURA, name: 'Río Trancura en Curarrehue', river_name: 'Trancura', region: 'Araucanía', lat: -39.3, lng: -71.6,
  thr_medio: 70, thr_alto: 75, thr_crecida: 85, is_sample: false, series: [], ...over,
});

beforeEach(() => {
  session = { access_token: 'x' };
  readings = [];
  boardDown = false;
  asked = [];
  const answer = () => {
    asked.push('day');
    return readings instanceof Error ? Promise.reject(readings) : Promise.resolve({ data: readings.map((flow) => ({ flow })), error: null });
  };
  const query = { select: () => query, eq: () => query, gte: () => query, lt: answer };
  const store = new Map();
  const cache = new Map();
  const stubs = {
    '@react-native-async-storage/async-storage': {
      default: { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); } },
    },
    'lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session }, error: null }) },
        rpc: async () => (boardDown ? { data: null, error: new Error('sin señal') } : { data: [row()], error: null }),
        from: () => (boardDown ? { select: () => { throw new Error('sin señal'); } } : query),
      },
    },
    'lib/i18n': { default: { t: (k) => k } },
    'lib/dates': {
      todayISO: () => TODAY,
      addDaysToISO: (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10),
      isoFromDate: (d) => d.toISOString().slice(0, 10),
    },
  };
  api = loadTs('lib/pendingFlows.ts', stubs, cache);
  flows = loadTs('lib/flows.ts', stubs, cache);
});
afterEach(() => { globalThis.fetch = realFetch; });

const lap = (over = {}) => ({ km: 5, hours: 1, minutes: 0, stars: 4, note: '', ...over });
const day = (rivers, date = '2026-12-22') => ({ id: 1, date, notes: '', rivers });
const chile = (laps, over = {}) => ({ name: 'Trancura', country: 'CL', laps, ...over });
const pending = (over = {}) => lap({ flowPending: '2026-12-22', ...over });

test('a run saved without signal gets its flow, and one left without flow stays as it was', async () => {
  readings = [70, 74];
  const before = day([chile([pending(), lap()])]);
  assert.equal(api.hasWaiting([before]), true);
  const done = (await api.findFlows([before]))(before);
  const [first, second] = done.rivers[0].laps;
  assert.deepEqual([first.flow, first.waterLevel, 'flowPending' in first], [72, 'medio', false]);
  assert.equal(second, before.rivers[0].laps[1], 'left without flow on purpose');
  assert.equal(api.hasWaiting([done]), false);
});

test('a level chosen by eye is kept when the flow arrives', async () => {
  readings = [72];
  const before = day([chile([pending({ waterLevel: 'alto' })])]);
  const [done] = (await api.findFlows([before]))(before).rivers[0].laps;
  assert.deepEqual([done.flow, done.waterLevel], [72, 'alto']);
});

test('without an answer the run keeps waiting; if the network lacks that day, it stops', async () => {
  const before = day([chile([pending()])]);
  readings = new Error('sin señal');
  assert.equal((await api.findFlows([before]))(before), before);
  readings = [];
  const [done] = (await api.findFlows([before]))(before).rivers[0].laps;
  assert.deepEqual([done.flow, 'flowPending' in done], [undefined, false]);
});

test('an empty answer without a session is not taken as a day without readings', async () => {
  session = null;
  await assert.rejects(flows.fetchDayFlow(TRANCURA, '2026-12-22'));
  const before = day([chile([pending()], { station: TRANCURA })]);
  assert.equal((await api.findFlows([before]))(before), before);
  assert.deepEqual(asked, []);
});

test('without the Chilean stations nothing is decided yet', async () => {
  boardDown = true;
  const before = day([chile([pending()]), chile([pending()], { station: TRANCURA })]);
  assert.equal((await api.findFlows([before]))(before), before);
});

test('a river without a station stops waiting', async () => {
  const before = day([chile([pending()], { name: 'Estero Sin Nombre' })]);
  assert.equal(api.hasWaiting([(await api.findFlows([before]))(before)]), false);
});

test('runs on the same river and day ask once, and what you edited meanwhile stays', async () => {
  readings = [72];
  const before = day([chile([pending(), pending()])]);
  const complete = await api.findFlows([before]);
  assert.deepEqual(asked, ['day']);
  const edited = { ...before, notes: 'gran día', rivers: [chile([pending({ stars: 5 }), lap({ flow: 60 })])] };
  const done = complete(edited);
  assert.equal(done.notes, 'gran día');
  assert.deepEqual(done.rivers[0].laps.map((l) => [l.stars, l.flow]), [[5, 72], [4, 60]]);
  const moved = { ...before, date: '2026-12-20' };
  assert.equal(complete(moved), moved, 'another date is another question');
});

test('a river abroad is completed even while Chile cannot be asked', async () => {
  boardDown = true;
  globalThis.fetch = async () => new Response(JSON.stringify({
    features: [500, 700].map((cfs, i) => ({ properties: { time: `2026-12-22T1${i + 5}:00:00Z`, value: String(cfs) } })),
  }));
  const before = day([{ name: 'Gauley', country: 'US', station: GAULEY, laps: [pending()] }, chile([pending()])]);
  const done = (await api.findFlows([before]))(before);
  assert.equal(done.rivers[0].laps[0].flow, 17);
  assert.equal(done.rivers[1], before.rivers[1]);
});

test('a run stops waiting after a month', async () => {
  const old = day([chile([pending({ flowPending: '2026-11-20' })])], '2026-11-20');
  assert.equal(api.hasWaiting([old]), false);
  assert.equal(api.hasWaiting([day([chile([pending({ flowPending: '2026-11-25' })])], '2026-11-20')]), true);
});
