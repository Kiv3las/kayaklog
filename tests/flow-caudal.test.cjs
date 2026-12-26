const assert = require('node:assert/strict');
const { test } = require('node:test');
const { fetchCaudalReadings } = require('../supabase/functions/collect-flows/caudal.ts');

// Reduced from the public list_rivers and get_river responses on November 27, 2026.
const fuy = { code: '10100002-8', lat: -39.874443, lng: -71.89167 };
const sanPedro = { code: '10111001-K', lat: -39.775555, lng: -72.45722 };
const fuyRiver = {
  id: 'fuy', cod_bna: fuy.code, metric_type: 'caudal',
  coords: { lat: -39.87436, lng: -71.89158 },
  current: { caudal: 74.622, nivel: 2.34, timestamp: '2026-11-27T14:45:00', updated_at: '2026-11-27T18:01:19.953405' },
  forecast: [{ date: '2026-11-28', caudal_pred: 72.1 }],
  recent_history: [{ date: '2026-11-27', caudal_avg: 74.622 }],
};
const sanPedroRiver = {
  id: 'san-pedro', cod_bna: sanPedro.code, metric_type: 'caudal',
  current: { caudal: 317, timestamp: '2026-11-27T07:30:00', updated_at: '2026-11-27T18:05:21.981399' },
};

function mockCaudal(t, rivers, { detail = sanPedroRiver, format = 'sse', listError } = {}) {
  const calls = [];
  const endpoint = 'https://caudalapp.cl/mcp';
  const version = '2025-03-26';
  const session = 'caudal-test-session';
  function response(message, headers = {}) {
    if (format === 'json') return Response.json(message, { headers });
    const sse = 'event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/message"}\r\n\r\n' +
      'event: message\r\ndata: ' + JSON.stringify(message) + '\r\n\r\n';
    return new Response(sse, { headers: { 'Content-Type': 'text/event-stream', ...headers } });
  }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(String(url), endpoint);
    const headers = new Headers(options.headers);
    if (options.method === 'DELETE') {
      assert.equal(headers.get('Mcp-Session-Id'), session);
      calls.push('close');
      return new Response(null, { status: 204 });
    }
    assert.equal(options.method, 'POST');
    const { jsonrpc, method, params, id } = JSON.parse(options.body);
    assert.equal(jsonrpc, '2.0');
    if (method === 'initialize') {
      assert.equal(params.protocolVersion, version);
      calls.push(method);
      return response({ jsonrpc, id, result: { protocolVersion: version } }, { 'Mcp-Session-Id': session });
    }
    assert.equal(headers.get('Mcp-Session-Id'), session);
    if (method === 'notifications/initialized') {
      calls.push(method);
      return new Response(null, { status: 202 });
    }
    assert.equal(method, 'tools/call');
    calls.push(params.name);
    if (params.name === 'list_rivers' && listError) return response({ jsonrpc, id, error: { code: -32603, message: listError } });
    if (params.name === 'get_river') assert.deepEqual(params.arguments, { river_id: 'san-pedro' });
    else assert.equal(params.name, 'list_rivers');
    const payload = params.name === 'list_rivers' ? rivers : detail;
    return response({ jsonrpc, id, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } });
  });
  return calls;
}

for (const format of ['json', 'sse']) {
  test(`reads current measurements from MCP ${format} and queries the missing San Pedro detail`, async (t) => {
    const calls = mockCaudal(t, [fuyRiver], { format });
    assert.deepEqual(await fetchCaudalReadings([fuy, sanPedro]), [
      { station_code: fuy.code, flow: 74.622, ts: '2026-11-27T17:45:00.000Z' },
      { station_code: sanPedro.code, flow: 317, ts: '2026-11-27T10:30:00.000Z' },
    ]);
    assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'list_rivers', 'get_river', 'close']);
  });
}

test('reuses the list entry for San Pedro when it is present', async (t) => {
  const calls = mockCaudal(t, [sanPedroRiver]);
  assert.equal((await fetchCaudalReadings([sanPedro])).length, 1);
  assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'list_rivers', 'close']);
});

test('closes the MCP session when the provider returns a JSON-RPC error', async (t) => {
  const calls = mockCaudal(t, [], { listError: 'River data unavailable' });
  await assert.rejects(fetchCaudalReadings([fuy]), /River data unavailable/);
  assert.equal(calls.at(-1), 'close');
});

test('converts Chilean winter and summer, including the two sides of a clock change', async (t) => {
  const observations = [
    ['2026-07-15T14:45:00', '2026-07-15T18:45:00.000Z'],
    ['2026-11-27T14:45:00', '2026-11-27T17:45:00.000Z'],
    ['2026-04-04T23:30:00-03:00', '2026-04-05T02:30:00.000Z'],
    ['2026-04-04T23:30:00-04:00', '2026-04-05T03:30:00.000Z'],
    ['2026-09-06T01:00:00', '2026-09-06T04:00:00.000Z'],
  ];
  const invalid = ['2026-04-04T23:30:00', '2026-09-06T00:30:00', '2026-02-30T14:30:00', ''];
  mockCaudal(t, [...observations.map(([local]) => local), ...invalid].map(timestamp => ({
    ...fuyRiver, current: { ...fuyRiver.current, timestamp },
  })));
  const readings = await fetchCaudalReadings([fuy]);
  assert.deepEqual(readings.map(r => r.ts), observations.map(([, utc]) => utc));
});

test('uses only a dated numeric observed discharge, including a valid zero', async (t) => {
  mockCaudal(t, [
    { ...fuyRiver, metric_type: 'nivel' },
    { ...fuyRiver, current: { ...fuyRiver.current, caudal: null } },
    { ...fuyRiver, current: { ...fuyRiver.current, caudal: '74.622' } },
    { ...fuyRiver, current: { ...fuyRiver.current, caudal: -1 } },
    { ...fuyRiver, current: { ...fuyRiver.current, timestamp: null } },
    { ...fuyRiver, current: { ...fuyRiver.current, caudal: 0 } },
  ]);
  assert.deepEqual(await fetchCaudalReadings([fuy]), [
    { station_code: fuy.code, flow: 0, ts: '2026-11-27T17:45:00.000Z' },
  ]);
});

test('verifies base-only codes and the two known check-digit discrepancies against coordinates', async (t) => {
  const futa = { code: '10702002-0', lat: -43.17861, lng: -71.7575 };
  const carhuello = { code: '09417008-7', lat: -39.243332, lng: -71.844444 };
  const liucura = { code: '09416001-4', lat: -39.260555, lng: -71.82694 };
  const caburgua = { code: '09417002-8', lat: -39.24389, lng: -71.84417 };
  const futaRiver = { ...fuyRiver, id: 'futaleufu', cod_bna: '10702002', coords: { lat: -43.178635, lng: -71.757454 } };
  const carhuelloRiver = { ...fuyRiver, id: 'carhuello', cod_bna: '09417008-K', coords: { lat: -39.243336, lng: -71.844444 } };
  const liucuraRiver = { ...fuyRiver, id: 'liucura', cod_bna: '09416001-6', coords: { lat: -39.26046, lng: -71.82685 } };
  mockCaudal(t, [
    futaRiver, carhuelloRiver, liucuraRiver,
    { ...futaRiver, coords: fuyRiver.coords }, { ...futaRiver, coords: undefined },
    { ...carhuelloRiver, id: 'caburgua' }, { ...carhuelloRiver, coords: fuyRiver.coords },
    { ...liucuraRiver, cod_bna: '09416001-5' },
    { ...carhuelloRiver, id: 'otra-estacion', cod_bna: '09417009' },
  ]);
  const readings = await fetchCaudalReadings([futa, carhuello, liucura, caburgua]);
  assert.deepEqual(readings.map(r => r.station_code), [futa.code, carhuello.code, liucura.code]);
});
