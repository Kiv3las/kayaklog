const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

// La función del servidor que manda los avisos de caudal, con el cliente de
// Supabase de verdad y un servidor de mentira al otro lado de fetch.
let handler;
const secrets = { KAYAKLOG_CRON_SECRET: 'a'.repeat(64), SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service' };
globalThis.Deno = { env: { get: (name) => secrets[name] }, serve: (h) => { handler = h; } };
loadTs('supabase/functions/flow-alerts/index.ts', { 'https://esm.sh/@supabase/supabase-js@2': require('@supabase/supabase-js') });
const { toMessage } = loadTs('supabase/functions/flow-alerts/push.ts');

const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, log: console.log, warn: console.warn, error: console.error };
let errors;
beforeEach(() => {
  errors = [];
  console.log = () => {};
  console.warn = (...args) => errors.push(args.join(' '));
  console.error = (...args) => errors.push(args.join(' '));
});
afterEach(() => {
  Object.assign(globalThis, { fetch: real.fetch, setTimeout: real.setTimeout });
  Object.assign(console, { log: real.log, warn: real.warn, error: real.error });
  delete secrets.NVE_API_KEY;
});

const due = (over = {}) => ({
  user_id: 'ana', station_code: '05702001-6', river_name: 'Volcán', direction: 'up', level: 30, flow: 31.2,
  ts: '2026-12-24T21:05:00Z', token: 'ExponentPushToken[ana]', language: 'es', time_zone: 'America/Santiago', ...over,
});

// `answers` responde por el final de la dirección; lo que no se espera, falla.
function serve(answers) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = decodeURIComponent(String(input)).replace(/^https:\/\/(db\.test\/rest\/v1|exp\.host\/--\/api\/v2)/, '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push([`${method} ${url}`, body]);
    const found = Object.keys(answers).find((key) => `${method} ${url}`.startsWith(key));
    if (!found) throw new Error(`No se esperaba ${method} ${url}`);
    const answer = typeof answers[found] === 'function' ? await answers[found](body, url) : answers[found];
    return answer instanceof Response ? answer : answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer);
  };
  return calls;
}
const quiet = {
  'POST /rpc/start_flow_alert_check': [],
  'GET /push_devices': [],
  'PATCH /push_devices': undefined,
  'DELETE /push_devices': undefined,
  'PATCH /flow_alerts': undefined,
};
const run = async () => (await handler(new Request('https://db.test/functions/v1/flow-alerts', { method: 'POST', headers: { 'x-kayaklog-cron': secrets.KAYAKLOG_CRON_SECRET } }))).json();
const ran = (calls, start) => calls.filter(([what]) => what.startsWith(start));

test('a river that reached its level sends one notification per phone and keeps the receipts', async () => {
  const calls = serve({
    ...quiet,
    'POST /rpc/take_flow_alerts': [due(), due({ token: 'ExponentPushToken[ipad]', language: 'en' })],
    'POST /push/send': { data: [{ status: 'ok', id: 'r1' }, { status: 'ok', id: 'r2' }] },
  });
  assert.deepEqual(await run(), { abroad: 0, answered: 0, sent: 2, missed: 0 });
  assert.deepEqual(ran(calls, 'POST /rpc/take_flow_alerts')[0][1], { readings: [] });
  const [[, messages]] = ran(calls, 'POST /push/send');
  assert.deepEqual(messages.map((m) => [m.to, m.title, m.data]), [
    ['ExponentPushToken[ana]', 'Volcán subió a 31,2 m³/s', { station: '05702001-6' }],
    ['ExponentPushToken[ipad]', 'Volcán is up to 31.2 m³/s', { station: '05702001-6' }],
  ]);
  assert.deepEqual(ran(calls, 'PATCH'), [
    ['PATCH /push_devices?token=eq.ExponentPushToken[ana]', { ticket: 'r1' }],
    ['PATCH /push_devices?token=eq.ExponentPushToken[ipad]', { ticket: 'r2' }],
  ]);
  assert.deepEqual(errors, []);
});

test('nothing is asked or sent when another check has just run', async () => {
  const calls = serve({ 'POST /rpc/start_flow_alert_check': null });
  assert.deepEqual(await run(), { skipped: 'checked less than 10 minutes ago' });
  assert.equal(calls.length, 1);
});

test('rivers abroad are read from their own network, and one that fails does not stop the rest', async () => {
  secrets.NVE_API_KEY = 'secreta';
  const at = new Date(Date.now() - 1200_000).toISOString();
  const calls = serve({
    ...quiet,
    'POST /rpc/start_flow_alert_check': ['usgs:03451500', 'nve:2.595.0', 'bafu:2135'],
    'POST /rpc/take_flow_alerts': [],
    'GET https://api.waterdata.usgs.gov/': { features: [{ properties: { time: at, value: '1000' } }] },
    'GET https://hydapi.nve.no/': { data: [{ stationId: '2.595.0', observations: [{ time: at, value: 12.5, correction: 0 }] }] },
    'GET https://': () => new Response('busy', { status: 503 }),
  });
  assert.deepEqual(await run(), { abroad: 3, answered: 2, sent: 0, missed: 0 });
  const [[, { readings }]] = ran(calls, 'POST /rpc/take_flow_alerts');
  assert.deepEqual(readings.sort((a, b) => a.flow - b.flow), [
    { code: 'nve:2.595.0', flow: 12.5, ts: at }, { code: 'usgs:03451500', flow: 28.32, ts: at },
  ]);
  assert.equal(ran(calls, 'POST /push').length, 0); // sin avisos no se le habla a Expo
  assert.equal(errors.length, 1);
  assert.match(errors[0], /bafu HTTP 503/);
  assert.doesNotMatch(errors[0], /2135/);
});

test('when Expo is down the alert waits for the next hour', async () => {
  globalThis.setTimeout = (fn) => real.setTimeout(fn, 0);
  const calls = serve({
    ...quiet,
    'POST /rpc/take_flow_alerts': [due(), due({ user_id: 'leo', station_code: 'usgs:1', token: 'ExponentPushToken[leo]' })],
    'POST /push/send': () => new Response('down', { status: 503 }),
  });
  assert.deepEqual(await run(), { abroad: 0, answered: 0, sent: 0, missed: 2 });
  assert.equal(ran(calls, 'POST /push/send').length, 3); // insistió dos veces
  assert.deepEqual(ran(calls, 'PATCH'), [
    ['PATCH /flow_alerts?user_id=eq.ana&station_code=eq.05702001-6', { met_at: null }],
    ['PATCH /flow_alerts?user_id=eq.leo&station_code=eq.usgs:1', { met_at: null }],
  ]);
});

test('a request Expo rejects is not repeated on the spot', async () => {
  const calls = serve({
    ...quiet,
    'POST /rpc/take_flow_alerts': [due()],
    'POST /push/send': () => Response.json({ errors: [{ code: 'VALIDATION_ERROR', message: due().token }] }, { status: 400 }),
  });
  assert.equal((await run()).missed, 1);
  assert.equal(ran(calls, 'POST /push/send').length, 1);
  assert.match(errors[0], /HTTP 400/);
  assert.doesNotMatch(errors.join(' '), /ExponentPushToken/);
});

test('only alerts without an accepted ticket on any phone are retried, once per account and river', async () => {
  const tablet = { token: 'ExponentPushToken[tablet]' };
  const otherRiver = { station_code: 'usgs:1' };
  const rejected = { status: 'error', details: { error: 'MessageRateExceeded' } };
  const calls = serve({
    ...quiet,
    'POST /rpc/take_flow_alerts': [
      due(), due(tablet),
      due(otherRiver), due({ ...otherRiver, ...tablet }),
      due({ user_id: 'leo', token: 'ExponentPushToken[leo]' }),
    ],
    'POST /push/send': { data: [{ status: 'ok', id: 'r1' }, rejected, rejected, rejected, { status: 'ok' }] },
  });
  assert.deepEqual(await run(), { abroad: 0, answered: 0, sent: 1, missed: 2 });
  assert.deepEqual(ran(calls, 'PATCH'), [
    ['PATCH /push_devices?token=eq.ExponentPushToken[ana]', { ticket: 'r1' }],
    ['PATCH /flow_alerts?user_id=eq.ana&station_code=eq.usgs:1', { met_at: null }],
    ['PATCH /flow_alerts?user_id=eq.leo&station_code=eq.05702001-6', { met_at: null }],
  ]);
});

test('errors from Expo never log the ticket text, device token or an unknown provider code', async () => {
  const token = due().token;
  serve({
    ...quiet,
    'GET /push_devices': [{ token, ticket: 'r1' }],
    'POST /push/getReceipts': { data: { r1: { status: 'error', message: token, details: { error: 'InvalidCredentials' } } } },
    'POST /rpc/take_flow_alerts': [due()],
    'POST /push/send': { data: [{ status: 'error', message: token, details: { error: token } }] },
  });
  await run();
  assert.equal(errors.length, 2);
  assert.match(errors[0], /InvalidCredentials/);
  assert.doesNotMatch(errors.join(' '), /ExponentPushToken/);
});

test('a phone without the app is forgotten, whether Expo says so now or an hour later', async () => {
  const calls = serve({
    ...quiet,
    'GET /push_devices': [
      { token: 'ExponentPushToken[gone]', ticket: 'r1' }, { token: 'ExponentPushToken[fine]', ticket: 'r2' },
      { token: 'ExponentPushToken[waiting]', ticket: 'r3' }, { token: 'ExponentPushToken[nokey]', ticket: 'r4' },
    ],
    'POST /push/getReceipts': { data: {
      r1: { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }, r2: { status: 'ok' },
      r4: { status: 'error', message: 'no key', details: { error: 'InvalidCredentials' } },
    } },
    'POST /rpc/take_flow_alerts': [due({ token: 'ExponentPushToken[old]' }), due()],
    'POST /push/send': { data: [{ status: 'error', message: 'x', details: { error: 'DeviceNotRegistered' } }, { status: 'ok', id: 'r5' }] },
  });
  assert.deepEqual(await run(), { abroad: 0, answered: 0, sent: 1, missed: 0 });
  assert.equal(ran(calls, 'GET')[0][0], 'GET /push_devices?select=token,ticket&ticket=not.is.null&limit=1000');
  assert.deepEqual(ran(calls, 'POST /push/getReceipts')[0][1], { ids: ['r1', 'r2', 'r3', 'r4'] });
  assert.deepEqual(ran(calls, 'DELETE').map(([what]) => what), [
    'DELETE /push_devices?token=eq.ExponentPushToken[gone]', 'DELETE /push_devices?token=eq.ExponentPushToken[old]',
  ]);
  assert.deepEqual(ran(calls, 'PATCH'), [
    ['PATCH /push_devices?token=eq.ExponentPushToken[fine]', { ticket: null }],
    ['PATCH /push_devices?token=eq.ExponentPushToken[nokey]', { ticket: null }],
    ['PATCH /push_devices?token=eq.ExponentPushToken[ana]', { ticket: 'r5' }],
  ]);
  assert.ok(errors.some((e) => /InvalidCredentials/.test(e))); // que se note en los logs si falta la clave de Apple
});

test('a failure reading last hour receipts does not stop the alerts of this hour', async () => {
  serve({
    ...quiet,
    'GET /push_devices': () => Response.json({ message: 'boom' }, { status: 400 }),
    'POST /rpc/take_flow_alerts': [due()],
    'POST /push/send': { data: [{ status: 'ok', id: 'r1' }] },
  });
  assert.equal((await run()).sent, 1);
  assert.match(errors[0], /Recibos/);
  assert.doesNotMatch(errors[0], /boom/);
});

test('a database error is reported without its details', async () => {
  serve({ 'POST /rpc/start_flow_alert_check': () => Response.json({ code: '42501', message: 'permission denied' }, { status: 403 }) });
  const res = await handler(new Request('https://db.test/functions/v1/flow-alerts', { method: 'POST', headers: { 'x-kayaklog-cron': secrets.KAYAKLOG_CRON_SECRET } }));
  assert.equal(res.status, 500);
  assert.doesNotMatch(await res.text(), /permission/);
  assert.match(errors[0], /42501/);
  assert.doesNotMatch(errors[0], /permission denied/);
});

test('each phone reads the alert in its language and its own time', () => {
  const noon = new Date('2026-12-24T15:00:00Z');
  const es = toMessage(due({ direction: 'down', level: 1200.5, flow: 1150 }), noon);
  assert.equal(es.title, 'Volcán bajó a 1.150 m³/s');
  assert.equal(es.body, 'Llegó al nivel que marcaste, 1.200,5 m³/s. Hora del dato: 18:05.');
  const en = toMessage(due({ direction: 'down', language: 'en', time_zone: 'Europe/Oslo' }), noon);
  assert.equal(en.title, 'Volcán is down to 31.2 m³/s');
  assert.equal(en.body, 'It reached the level you set, 30 m³/s. Measured at 22:05.');
  // Una zona horaria que el servidor no conoce no puede dejar a nadie sin aviso.
  assert.match(toMessage(due({ time_zone: 'Marte/Olympus' }), noon).body, /18:05/);
});

test('at night, in the phone time, the alert arrives without sound', () => {
  const at = (iso, zone) => {
    const { sound, interruptionLevel } = toMessage(due({ time_zone: zone }), new Date(iso));
    return sound ?? interruptionLevel;
  };
  assert.equal(at('2026-12-25T00:59:00Z', 'America/Santiago'), 'default'); // 21:59
  assert.equal(at('2026-12-25T01:00:00Z', 'America/Santiago'), 'passive'); // 22:00
  assert.equal(at('2026-12-25T03:10:00Z', 'America/Santiago'), 'passive'); // 00:10
  assert.equal(at('2026-12-25T09:59:00Z', 'America/Santiago'), 'passive'); // 06:59
  assert.equal(at('2026-12-25T10:00:00Z', 'America/Santiago'), 'default'); // 07:00
  assert.equal(at('2026-12-25T10:00:00Z', 'Europe/Oslo'), 'default');
});
