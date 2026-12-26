const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');

// La función del servidor que guarda la clave de Noruega.
let handler;
const secrets = {};
globalThis.Deno = { env: { get: (name) => secrets[name] }, serve: (h) => { handler = h; } };
const { fetchNveFlows, parseQuery } = require('../supabase/functions/nve-flows/nve.ts');
require('../supabase/functions/nve-flows/index.ts');

const FROM = Date.parse('2026-12-24T06:00:00Z');
const TO = Date.parse('2026-12-24T12:00:00Z');
const query = { stations: ['2.595.0', '103.3.0'], from: FROM, to: TO };
const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; delete secrets.NVE_API_KEY; });

// Respuesta con la forma que documenta HydAPI para Observations.
const series = (stationId, observations) => ({
  stationId, stationName: 'Faukstad', parameter: 1001, parameterName: 'Vannføring', parameterNameEng: 'Discharge', serieVersionNo: 1,
  method: 'Instantaneous', unit: 'm³/s', observationCount: observations.length,
  observations: observations.map(([time, value, correction = 0]) => ({ time, value, correction, quality: 1 })),
});
const answer = (...data) => ({ apiVersion: '1.0', license: 'https://data.norge.no/nlod/en', itemCount: data.length, data });

const token = (claims) => `Bearer e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.firma`;
const post = (body, Authorization = token({ role: 'authenticated', email: 'niño+ñandú@example.test' })) => handler(new Request('https://example.test/nve-flows', {
  method: 'POST', headers: Authorization ? { Authorization } : {}, body: typeof body === 'string' ? body : JSON.stringify(body),
}));

test('several stations travel in one request that carries the key only in its header', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(options.redirect, 'error');
    calls.push([url, options.headers['X-API-Key']]);
    return Response.json(answer(
      series('2.595.0', [['2026-12-24T10:00:00Z', 12.3456789], ['2026-12-24T11:00:00Z', 0]]),
      series('103.3.0', []),
    ));
  };
  assert.deepEqual(await fetchNveFlows(query, 'secreta'), {
    '2.595.0': [[Date.parse('2026-12-24T10:00:00Z'), 12.3456789], [Date.parse('2026-12-24T11:00:00Z'), 0]],
    '103.3.0': [],
  });
  assert.deepEqual(calls, [['https://hydapi.nve.no/api/v1/Observations?StationId=2.595.0,103.3.0&Parameter=1001&ResolutionTime=0'
    + '&ReferenceTime=2026-12-24T06:00:00Z/2026-12-24T12:00:00Z', 'secreta']]);
});

test('gaps and values nobody measured are left out, ice corrections stay', async () => {
  globalThis.fetch = async () => Response.json(answer(series('2.595.0', [
    ['2026-12-24T07:00:00Z', null], ['2026-12-24T08:00:00Z', 5, 13], ['2026-12-24T08:30:00Z', 5, 14],
    ['2026-12-24T09:00:00Z', 5, 15], ['2026-12-24T09:30:00Z', 5, 16], ['2026-12-24T10:00:00Z', 6.5, 1],
  ])));
  assert.deepEqual(await fetchNveFlows(query, 'k'), { '2.595.0': [[Date.parse('2026-12-24T10:00:00Z'), 6.5]] });
});

test('only small, well formed queries reach NVE', () => {
  assert.deepEqual(parseQuery(query), query);
  const bad = [
    null, 'x', {}, { ...query, stations: [] }, { ...query, stations: '2.595.0' }, { ...query, stations: ['2.595.0&Parameter=1'] },
    { ...query, stations: Array(41).fill('2.595.0') }, { ...query, stations: [2] }, { ...query, from: TO, to: FROM },
    { ...query, from: TO - 9 * 86_400_000 }, { ...query, from: '2026-12-24' }, { stations: ['2.595.0'], from: FROM },
  ];
  for (const body of bad) assert.equal(parseQuery(body), null, JSON.stringify(body));
});

test('only someone signed in gets an answer, not whoever has the public key', async () => {
  secrets.NVE_API_KEY = 'secreta';
  globalThis.fetch = async () => assert.fail('le preguntó a NVE');
  for (const who of [null, token({ role: 'anon' }), token({}), 'Bearer sb_publishable_abc', 'Bearer a.b.c', 'Bearer']) {
    assert.equal((await post(query, who)).status, 401, `${who}`);
  }
});

test('the function explains what is missing and never lets the key out', async () => {
  const logs = [];
  console.error = (...args) => logs.push(args.join(' '));
  assert.equal((await handler(new Request('https://example.test/nve-flows'))).status, 405);
  assert.equal((await post(query)).status, 503); // todavía sin clave
  secrets.NVE_API_KEY = 'secreta';
  assert.equal((await post({ stations: [] })).status, 400);
  assert.equal((await post('esto no es json')).status, 400);
  globalThis.fetch = async () => new Response('secreta', { status: 429 });
  const refused = await post(query);
  assert.equal(refused.status, 502);
  assert.deepEqual(logs, ['[nve-flows] NVE respondió HTTP 429']);
  assert.doesNotMatch(await refused.text(), /secreta/);
  globalThis.fetch = async () => Response.json(answer(series('2.595.0', [['2026-12-24T10:00:00Z', 12.3]])));
  const good = await post(query);
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), { '2.595.0': [[Date.parse('2026-12-24T10:00:00Z'), 12.3]] });
});
