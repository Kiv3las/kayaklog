const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = readFileSync(join(__dirname, '../supabase/functions/collect-flows/index.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

const catalog = [
  { code: '09412001-2', lat: -39.364166, lng: -71.583336 },
  { code: '09414001-3', lat: -39.332222, lng: -71.81917 },
  { code: '10100002-8', lat: -39.874443, lng: -71.89167 },
];
const [puesco, trancura, fuy] = catalog.map(station => station.code);
const now = Date.parse('2026-11-27T15:42:38Z');
const hour = 3_600_000;

function reading(station_code, ageHours, flow) {
  return { station_code, ts: new Date(now - ageHours * hour).toISOString(), flow };
}

class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}

function collector({
  caudal = async () => [], cwl = async () => [], catalogError, writeError,
  existing = [], lookupErrors = [], updateErrors = [],
} = {}) {
  const writes = [];
  const stored = structuredClone(existing);
  let handle;
  const client = {
    from(table) {
      if (table === 'flow_stations') {
        return {
          select(columns) {
            assert.deepEqual(new Set(columns.split(',')), new Set(['code', 'lat', 'lng']));
            return this;
          },
          eq(column, value) {
            assert.equal(column, 'active');
            assert.equal(value, true);
            return this;
          },
          async order() { return { data: catalogError ? null : catalog, error: catalogError }; },
        };
      }
      assert.equal(table, 'flow_readings');
      return {
        async upsert(rows, options) {
          assert.ok(Array.isArray(rows));
          assert.equal(options.onConflict, 'station_code,ts');
          assert.equal(options.ignoreDuplicates, true);
          writes.push(structuredClone(rows));
          if (writeError) return { error: writeError };
          for (const row of rows) {
            const exists = stored.some(r => r.station_code === row.station_code && Date.parse(r.ts) === Date.parse(row.ts));
            if (!exists) stored.push(structuredClone(row));
          }
          return { error: null };
        },
        select(columns) {
          assert.equal(columns, 'station_code,ts');
          return {
            eq(column, value) {
              assert.equal(column, 'is_sample');
              assert.equal(value, true);
              return this;
            },
            async in(column, times) {
              assert.equal(column, 'ts');
              const timestamps = new Set(times.map(Date.parse));
              const data = stored.filter(r => r.is_sample && timestamps.has(Date.parse(r.ts)))
                .map(r => ({ station_code: r.station_code, ts: r.ts.replace(/Z$/, '+00:00') }));
              return { data, error: lookupErrors.shift() };
            },
          };
        },
        update(values) {
          const conditions = {};
          return {
            eq(column, value) { conditions[column] = value; return this; },
            then(resolve, reject) {
              try {
                assert.equal(conditions.is_sample, true);
                assert.ok(conditions.station_code && conditions.ts);
                const error = updateErrors.shift();
                const row = stored.find(r => r.station_code === conditions.station_code &&
                  Date.parse(r.ts) === Date.parse(conditions.ts) && r.is_sample === conditions.is_sample);
                if (!error && row) Object.assign(row, values);
                resolve({ error });
              } catch (err) { reject(err); }
            },
          };
        },
      };
    },
  };
  const imports = {
    '../_shared/cron.ts': { rejectNonCron: () => null },
    'https://esm.sh/@supabase/supabase-js@2': { createClient: () => client },
    './caudal.ts': { fetchCaudalReadings: caudal },
    './chilewaterlevels.ts': { fetchChileWaterLevelsReadings: cwl },
  };
  vm.runInNewContext(code, {
    exports: {},
    require: (name) => { assert.ok(imports[name], name); return imports[name]; },
    Deno: { env: { get: () => 'test-only' }, serve: (fn) => { handle = fn; } },
    Date: TestDate, Request, Response, AbortSignal, URL,
    console: { log() {}, warn() {}, error() {} },
  });
  return {
    writes, stored,
    async run() {
      const response = await handle(new Request('https://example.invalid', { method: 'POST' }));
      return { status: response.status, body: await response.json() };
    },
  };
}

test('stores the newest measured flow per station and consistently favors Caudal for ties on retry', async () => {
  const puescoLatest = reading(puesco, 0.25, 26.5);
  const trancuraLatest = reading(trancura, 1.5, 41);
  const c = collector({
    caudal: async () => [puescoLatest, reading(puesco, 2, 25), reading(trancura, 2.5, 45)],
    cwl: async () => [reading(puesco, 0.25, 20), trancuraLatest],
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const { status, body } = await c.run();
    assert.equal(status, 200);
    assert.equal(body.collected, 2);
    assert.equal(body.fresh, 2);
    assert.deepEqual(body.missing, [fuy]);
    assert.deepEqual(body.providers, [
      { name: 'Caudal App', accepted: 3 },
      { name: 'Chile Water Levels', accepted: 2 },
    ]);
    assert.deepEqual(c.writes[attempt].sort((a, b) => a.station_code.localeCompare(b.station_code)), [
      { ...puescoLatest, is_sample: false }, { ...trancuraLatest, is_sample: false },
    ]);
  }
  assert.equal(c.writes.length, 2);
});

test('a working source can supply fresh gauges when the other source fails', async () => {
  const unavailable = async () => { throw new Error('upstream unavailable'); };
  const available = async () => [reading(fuy, 1, 77)];
  for (const providers of [{ caudal: unavailable, cwl: available }, { caudal: available, cwl: unavailable }]) {
    const c = collector(providers);
    const { status, body } = await c.run();
    assert.equal(status, 200);
    assert.equal(body.fresh, 1);
    assert.deepEqual(new Set(body.missing), new Set([puesco, trancura]));
    const failed = body.providers.find(provider => provider.error);
    assert.equal(failed.name, providers.caudal === unavailable ? 'Caudal App' : 'Chile Water Levels');
    assert.match(failed.error, /upstream unavailable/);
    assert.equal(c.writes[0][0].station_code, fuy);
  }
});

test('rejects unknown stations, invalid values and times outside the collection window', async () => {
  const valid = reading(puesco, 6, 0);
  const c = collector({ caudal: async () => [
    valid, reading(puesco, -1, 56), reading(trancura, 25, 98),
    reading(trancura, 1, -3), reading(trancura, 1, Infinity), reading(trancura, 1, NaN),
    { station_code: fuy, flow: 30, ts: 'invalid' }, reading('other', 1, 45),
  ] });
  const { status, body } = await c.run();
  assert.equal(status, 200);
  assert.equal(body.collected, 1);
  assert.equal(body.fresh, 1);
  assert.deepEqual(c.writes, [[{ ...valid, is_sample: false }]]);
});

test('stores dated observations up to 24 hours old but flags a run with no fresh measurements', async () => {
  const stale = reading(trancura, 24, 101);
  const c = collector({ cwl: async () => [stale] });
  const { status, body } = await c.run();
  assert.equal(status, 503);
  assert.equal(body.collected, 1);
  assert.equal(body.fresh, 0);
  assert.deepEqual(c.writes, [[{ ...stale, is_sample: false }]]);
});

test('preserves stored readings when all providers are unavailable or have no data', async () => {
  const c = collector({
    caudal: async () => { throw new Error('upstream unavailable'); },
    cwl: async () => [],
  });
  const { status, body } = await c.run();
  assert.equal(status, 503);
  assert.equal(body.fresh, 0);
  assert.deepEqual(new Set(body.missing), new Set([puesco, trancura, fuy]));
  assert.deepEqual(c.writes, []);
});

test('reports database failures when loading the catalog or persisting the batch', async () => {
  const c = collector({ catalogError: { message: 'cannot read stations' } });
  assert.equal((await c.run()).status, 500);
  assert.deepEqual(c.writes, []);
  const withWriteFailure = collector({
    caudal: async () => [reading(fuy, 0.5, 76)], writeError: { message: 'could not persist' },
  });
  assert.equal((await withWriteFailure.run()).status, 500);
});

test('retains real readings on conflict and replaces only a sample with the same station and timestamp', async () => {
  const real = { ...reading(puesco, 1, 37), is_sample: false };
  const sample = { ...reading(trancura, 2, 99), is_sample: true };
  const otherHour = { ...reading(trancura, 1, 89), is_sample: true };
  const otherStation = { ...reading(fuy, 2, 79), is_sample: true };
  const c = collector({
    existing: [real, sample, otherHour, otherStation],
    caudal: async () => [reading(puesco, 1, 39), reading(trancura, 2, 40)],
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await c.run()).status, 200);
    assert.deepEqual(c.stored, [real, { ...sample, flow: 40, is_sample: false }, otherHour, otherStation]);
  }
});

test('retries after a sample lookup or update fails, keeping earlier inserts', async () => {
  const error = { message: 'temporary failure' };
  for (const failures of [{ lookupErrors: [error] }, { updateErrors: [error] }]) {
    const sample = { ...reading(fuy, 1, 88), is_sample: true };
    const measured = { ...reading(puesco, 2, 30), is_sample: false };
    const c = collector({
      existing: [sample], ...failures,
      caudal: async () => [reading(fuy, 1, 78), measured],
    });
    assert.equal((await c.run()).status, 500);
    assert.deepEqual(c.stored, [sample, measured]);
    assert.equal((await c.run()).status, 200);
    assert.deepEqual(c.stored, [{ ...sample, flow: 78, is_sample: false }, measured]);
  }
});
