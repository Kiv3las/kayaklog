const assert = require('node:assert/strict');
const { test } = require('node:test');
const { fetchChileWaterLevelsReadings } = require('../supabase/functions/collect-flows/chilewaterlevels.ts');

// Campos de las respuestas públicas del 27/11/2026; la observación es del día anterior.
const trancura = {
  code: '09414001-3', flow: 73.07, level: 1.21, t: 1795724880, estimated: false,
  extrapolated: false, unconfirmed: false, dgaStatus: 'Transmitiendo Sin Alerta',
  noFlowReason: null, via: 'caudalrio', fetchedAt: 1795725491720, origin: 'cached',
};
const fuy = {
  code: '10100002-8', cms: 78.71, level: 2.38, t: 1795718700000, iso: '2026-11-26T18:45:00.000Z',
  estimated: false, src: 'caudalrio', available: true, ok: false, reason: 'stale',
};

function useSources(t, fixtures, now = '2026-11-27T23:00:00Z') {
  const urls = [];
  t.mock.method(Date, 'now', () => Date.parse(now));
  t.mock.method(global, 'fetch', async (url) => {
    const { hostname, pathname } = new URL(url);
    assert.equal(hostname, 'chilewaterlevels.com');
    urls.push(pathname);
    assert.ok(Object.hasOwn(fixtures, pathname), pathname);
    const data = fixtures[pathname];
    return data instanceof Response ? data : Response.json(data);
  });
  return urls;
}

test('returns exact station observations with the original sensor time across regional formats', async (t) => {
  const maipo = { ...trancura, code: '05704017-3', flow: 11.3, level: 1.35, t: 1795723200 };
  const urls = useSources(t, {
    '/pucon/api/data': { stations: { [trancura.code]: { code: trancura.code, current: trancura } } },
    '/maipo/api/data': { stations: { [maipo.code]: { code: maipo.code, current: maipo } } },
    '/panguipulli/api/current': { gauges: { fuy } },
  });
  const values = await fetchChileWaterLevelsReadings([trancura.code, fuy.code, maipo.code, trancura.code]);
  assert.deepEqual(values, [
    { station_code: trancura.code, ts: '2026-11-26T20:28:00.000Z', flow: 73.07 },
    { station_code: maipo.code, ts: '2026-11-26T20:00:00.000Z', flow: 11.3 },
    { station_code: fuy.code, ts: fuy.iso, flow: 78.71 },
  ]);
  assert.equal(new Set(urls).size, 3);
  assert.equal(urls.length, 3);
});

// El 30/11, Maipo publicó el BNA en la estación y la hora UTC en current.t (segundos).
const ingenio = {
  code: '05704016-5', tx: 'Satellite',
  current: {
    flow: 218.489, t: 1796050080, level: null, levelT: null, noFlowReason: null,
    staleSecAtFetch: 4040, dgaStatus: 'Transmitiendo (satélite NOAA GOES)', dgaTx: 1,
    via: 'goes', fetchedAt: 1796054120240, origin: 'live',
  },
};
const yeso = {
  code: '05704017-3', tx: 'GPRS',
  current: {
    flow: 10.74, t: 1796049300, level: null, levelT: null, noFlowReason: null,
    staleSecAtFetch: 3642, dgaStatus: 'Transmitiendo Sin Alerta', dgaTx: 1,
    via: 'scrape', fetchedAt: 1796052941995, origin: 'live',
  },
};
const volcan = {
  code: '05702001-6', tx: 'Satellite',
  current: { ...ingenio.current, flow: 34.087, t: 1796048520, staleSecAtFetch: 5600 },
};

test('accepts the November 30 Maipo satellite and web observations with the station-level BNA', async (t) => {
  useSources(t, {
    '/maipo/api/data': {
      generatedAt: 1796054120240, source: { direct: { derived: [] } },
      stations: { [ingenio.code]: ingenio, [yeso.code]: yeso, [volcan.code]: volcan },
    },
  }, '2026-11-30T16:00:00Z');
  assert.deepEqual(await fetchChileWaterLevelsReadings([ingenio.code, yeso.code, volcan.code]), [
    { station_code: ingenio.code, ts: '2026-11-30T14:48:00.000Z', flow: 218.489 },
    { station_code: yeso.code, ts: '2026-11-30T14:35:00.000Z', flow: 10.74 },
    { station_code: volcan.code, ts: '2026-11-30T14:22:00.000Z', flow: 34.087 },
  ]);
});

test('checks identity, quality, source and observation time in the Maipo satellite format', async (t) => {
  const stations = { [ingenio.code]: ingenio };
  useSources(t, { '/maipo/api/data': {
    generatedAt: 1796054120240, source: { direct: { derived: [] } }, stations,
  } }, '2026-11-30T16:00:00Z');
  for (const invalid of [
    { code: yeso.code }, { via: 'model' }, { dgaTx: 0 }, { dgaStatus: 'Error en transmisión' },
    { estimated: true }, { extrapolated: true }, { unconfirmed: true }, { calculated: true },
    { flow: null, level: 2.2 }, { noFlowReason: 'Solo nivel' },
    { t: null }, { t: 1796054120240 }, { t: Date.parse('2026-11-30T17:00:00Z') / 1000 },
  ]) {
    stations[ingenio.code] = { ...ingenio, current: { ...ingenio.current, ...invalid } };
    assert.deepEqual(await fetchChileWaterLevelsReadings([ingenio.code]), [], JSON.stringify(invalid));
  }
  stations[ingenio.code] = { ...ingenio, code: yeso.code };
  assert.deepEqual(await fetchChileWaterLevelsReadings([ingenio.code]), []);
});

test('excludes regionally declared derived flows and stations without verified measurement metadata', async (t) => {
  const liucura = { code: '09416001-4', tx: 'Satellite', current: { ...ingenio.current } };
  useSources(t, {
    '/maipo/api/data': { source: { direct: { derived: [ingenio.code] } },
      stations: { [ingenio.code]: ingenio, [yeso.code]: yeso } },
    '/pucon/api/data': { source: { direct: { derived: [] } }, stations: { [liucura.code]: liucura } },
  }, '2026-11-30T16:00:00Z');
  assert.deepEqual(await fetchChileWaterLevelsReadings([ingenio.code, yeso.code, liucura.code]), [
    { station_code: yeso.code, ts: '2026-11-30T14:35:00.000Z', flow: 10.74 },
  ]);
});

test('reads Ojos del Caburgua and Pascua from their own gauges in the November 30 regional reports', async (t) => {
  const ojos = { code: '09417002-8', current: { ...yeso.current, flow: 36.05, fetchedAt: 1796052955793 } };
  const pascua = { code: '11711000-1', current: { ...ingenio.current, flow: 498.93, t: 1796049780, fetchedAt: 1796054190013 } };
  useSources(t, {
    '/pucon/api/data': { source: { direct: { derived: [] } }, stations: { [ojos.code]: ojos } },
    '/baker/api/data': { source: { direct: { derived: [] } }, stations: { [pascua.code]: pascua } },
  }, '2026-11-30T16:00:00Z');
  assert.deepEqual(await fetchChileWaterLevelsReadings([ojos.code, pascua.code]), [
    { station_code: ojos.code, ts: '2026-11-30T14:35:00.000Z', flow: 36.05 },
    { station_code: pascua.code, ts: '2026-11-30T14:43:00.000Z', flow: 498.93 },
  ]);
});

test('skips every estimated, extrapolated, unconfirmed, invalid or mismatched station value', async (t) => {
  const station = { code: trancura.code, current: trancura };
  useSources(t, { '/pucon/api/data': { stations: { [station.code]: station } } });
  for (const invalid of [
    { estimated: true }, { estimated: null }, { estimated: undefined }, { extrapolated: true }, { unconfirmed: true },
    { calculated: true }, { noFlowReason: 'Stage only' }, { flow: null }, { flow: 0 },
    { t: null }, { t: 1795724880000 }, { t: 1796000000 }, { code: '09412001-2' },
    { dgaStatus: 'Error en transmisión' }, { via: 'model' },
  ]) {
    station.current = { ...trancura, ...invalid };
    assert.deepEqual(await fetchChileWaterLevelsReadings([trancura.code]), [], JSON.stringify(invalid));
  }
});

test('Panguipulli requires explicit sensor time, confirmed attribution and observed flow', async (t) => {
  const gauges = { fuy };
  useSources(t, { '/panguipulli/api/current': { gauges, now: 1795724880000 } });
  for (const invalid of [
    { estimated: true }, { estimated: undefined }, { iso: undefined }, { iso: '2026-11-26 18:45' },
    { t: 1795724880000 }, { available: false }, { code: '10111001-K' }, { reason: 'invalid' },
    { cms: null }, { src: 'estimated' },
  ]) {
    gauges.fuy = { ...fuy, ...invalid };
    assert.deepEqual(await fetchChileWaterLevelsReadings([fuy.code]), [], JSON.stringify(invalid));
  }
});

test('accepts a live Fuy satellite measurement only with successful transmission and a matching clock', async (t) => {
  const satellite = {
    code: fuy.code, available: true, ok: true, stale: false, reason: null,
    txError: false, txStuck: false, src: 'goes', cms: 72.177, level: null,
    t: 1796049900000, iso: '2026-11-30T14:45:00.000Z', estimated: false,
  };
  const gauges = { fuy: satellite };
  useSources(t, { '/panguipulli/api/current': { now: 1796054193797, gauges } }, '2026-11-30T16:00:00Z');
  assert.deepEqual(await fetchChileWaterLevelsReadings([fuy.code]), [
    { station_code: fuy.code, ts: satellite.iso, flow: 72.177 },
  ]);
  for (const invalid of [
    { stale: true }, { txStuck: true }, { txError: true }, { txError: undefined },
    { ok: false, reason: 'stale' }, { estimated: true }, { src: 'model' },
    { cms: null, level: 2.2 }, { t: 1796054193797 }, { iso: undefined },
  ]) {
    gauges.fuy = { ...satellite, ...invalid };
    assert.deepEqual(await fetchChileWaterLevelsReadings([fuy.code]), [], JSON.stringify(invalid));
  }
});

test('does not substitute nearby gauges, dam releases, thresholds or stage for missing flow', async (t) => {
  const bravo = {
    ...trancura, code: '11614001-2', flow: null, t: null, level: 2.28,
    noFlowReason: 'Caudal temporarily unavailable from the DGA map (level 2.28 m only)',
  };
  const urls = useSources(t, {
    '/baker/api/data': { stations: {
      [bravo.code]: { code: bravo.code, current: bravo },
      '11536004-3': { code: '11536004-3', current: { ...trancura, code: '11536004-3' } },
    } },
  });
  assert.deepEqual(await fetchChileWaterLevelsReadings(['10702002-0', '11530000-8']), []);
  assert.deepEqual(urls, []);
  assert.deepEqual(await fetchChileWaterLevelsReadings([bravo.code, '11530000-8']), []);
  assert.deepEqual(urls, ['/baker/api/data']);
});

test('keeps working regions, and reports complete provider failures', async (t) => {
  useSources(t, {
    '/pucon/api/data': new Response('unavailable', { status: 503 }),
    '/panguipulli/api/current': { gauges: { fuy } },
  });
  t.mock.method(console, 'warn', () => {});
  const values = await fetchChileWaterLevelsReadings([trancura.code, fuy.code]);
  assert.deepEqual(values.map((v) => v.station_code), [fuy.code]);
  await assert.rejects(fetchChileWaterLevelsReadings([trancura.code]), /ninguna región/);
});
