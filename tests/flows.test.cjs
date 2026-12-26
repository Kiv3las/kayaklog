const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the real data layer without loading native storage or auth in Node.
const compiled = ts.transpileModule(readFileSync(resolve(__dirname, '../lib/flows.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const station = {
  code: '09414001-3', name: 'Trancura antes Llafenco', river_name: 'Trancura',
  region: 'Araucanía', lat: -39.3, lng: -71.8,
  thr_medio: 80, thr_alto: 150, thr_crecida: 300,
};
const oldReading = { ts: '2026-10-28T14:00:00.000Z', flow: '134.08', is_sample: false };

function setup({ recent = [], last = [oldReading], lastError = null, cached = null } = {}) {
  const queries = [];
  const cache = new Map(cached ? [['kayak_flows_cache_v1_test', JSON.stringify(cached)]] : []);
  const supabase = {
    rpc: async () => ({ data: null, error: { code: 'PGRST202' } }),
    from(table) {
      const query = { table, filters: {} };
      const builder = {
        select() { return this; },
        eq(key, value) { query.filters[key] = value; return this; },
        gte(key, value) { query.since = value; return this; },
        order(key, value) { query.ascending = value?.ascending; return this; },
        limit(value) { query.limit = value; return this; },
        then(onFulfilled, onRejected) {
          queries.push(query);
          const result = table === 'flow_stations'
            ? { data: [station], error: null }
            : query.since
              ? { data: recent, error: null }
              : { data: last, error: lastError };
          return Promise.resolve(result).then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://test.supabase.co' } },
    setTimeout, clearTimeout,
    require(name) {
      if (name === './supabase') return { supabase };
      if (name === './dates') return { isoFromDate: (date) => date.toISOString().slice(0, 10) };
      if (name === '@react-native-async-storage/async-storage') return { __esModule: true, default: {
        getItem: async (key) => cache.get(key) ?? null,
        setItem: async (key, value) => { cache.set(key, value); },
      } };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { flows: exports, queries };
}

test('board fallback keeps the last real reading when the 26-hour window is empty', async () => {
  const { flows, queries } = setup();
  const [item] = await flows.fetchStationsWithLatest();
  assert.equal(item.latest.ts, oldReading.ts);
  assert.equal(item.latest.flow, 134.08);
  assert.equal(item.dayAgo, null);
  assert.equal(item.series.length, 1);
  assert.equal(queries.at(-1).limit, 1);
  assert.equal(queries.at(-1).ascending, false);
  assert.equal(queries.at(-1).filters.station_code, station.code);
});

test('board leaves a station without any readings empty', async () => {
  const { flows } = setup({ last: [] });
  const [item] = await flows.fetchStationsWithLatest();
  assert.equal(item.latest, null);
  assert.equal(item.series.length, 0);
});

test('recent readings do not trigger an extra latest-reading lookup', async () => {
  const recent = [{ ...oldReading, station_code: station.code, ts: new Date().toISOString() }];
  const { flows, queries } = setup({ recent });
  const [item] = await flows.fetchStationsWithLatest();
  assert.equal(item.latest.ts, recent[0].ts);
  assert.equal(queries.length, 2);
});

test('history fallback also keeps the last timestamp beyond seven days', async () => {
  const outdated = { ...oldReading, ts: new Date(Date.now() - 8 * 86400_000).toISOString() };
  const { flows } = setup({ last: [outdated] });
  const readings = await flows.fetchStationHistory(station.code, 7);
  assert.equal(readings.length, 1);
  assert.equal(readings[0].ts, outdated.ts);
});

test('a failed latest-reading lookup preserves the existing board cache', async () => {
  const cached = [{ station: { code: station.code }, latest: { ts: oldReading.ts, flow: 134.08 } }];
  const { flows } = setup({ cached, lastError: { message: 'network unavailable' } });
  const [item] = await flows.fetchStationsWithLatest();
  assert.equal(item.latest.ts, oldReading.ts);
  assert.equal(item.latest.flow, 134.08);
});
