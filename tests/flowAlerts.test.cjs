const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

// Los avisos de caudal en el teléfono: la copia local y lo que viaja al servidor.
// `server.rows` hace de tabla flow_alerts; `server.online = false`, de río sin señal.
function phone({ stored = {}, rows = [], permission = true } = {}) {
  const server = { rows: structuredClone(rows), online: true, devices: [], asked: 0, tokens: 0, reject: null };
  const disk = structuredClone(stored);
  const state = { permission, language: 'es', zone: 'America/Santiago', token: 'ExponentPushToken[x]' };
  const offline = { data: null, error: { message: 'Network request failed', code: '' } };
  const reply = (work) => ({ then: (done, fail) => Promise.resolve().then(() => (server.online ? work() : offline)).then(done, fail) });
  const supabase = {
    from: () => ({
      upsert: (row) => reply(() => {
        if (server.reject === row.station_code) return { error: { message: 'check', code: '23514' } };
        const same = (r) => r.user_id === row.user_id && r.station_code === row.station_code;
        server.rows = server.rows.some(same) ? server.rows.map((r) => (same(r) ? row : r)) : [...server.rows, row];
        return { error: null };
      }),
      delete: () => ({ eq: (_a, user) => ({ eq: (_b, station) => reply(() => {
        server.rows = server.rows.filter((r) => r.user_id !== user || r.station_code !== station);
        return { error: null };
      }) }) }),
      select: () => ({ eq: (_column, id) => ({ order: () => reply(() => {
        server.asked++;
        return { data: server.rows.filter((r) => r.user_id === id).map(({ met_at, user_id, ...r }) => ({ ...r })), error: null };
      }) }) }),
    }),
    rpc: (name, device) => reply(() => { server.devices.push([name, device]); return { error: null }; }),
  };
  const lib = loadTs('lib/flowAlerts.ts', {
    'lib/supabase': { supabase },
    'lib/storage': { loadAlerts: async (id) => disk[id] ?? null, saveAlerts: async (saved, id) => { disk[id] = structuredClone(saved); } },
    'lib/notifications': {
      hasPermission: async () => state.permission,
      requestPermission: async () => state.permission,
      pushToken: async () => { if (!server.online) throw new Error('sin red'); server.tokens++; return state.token; },
    },
    'lib/i18n': { default: { get language() { return state.language; } } },
    'expo-localization': { getCalendars: () => [{ timeZone: state.zone }] },
    react: { useSyncExternalStore: (_subscribe, get) => get() },
  });
  return { ...lib, server, disk, state, now: () => lib.useFlowAlerts() };
}
const volcan = { station: '05702001-6', river: 'Volcán', direction: 'up', flow: 30, metAt: null };
const yeso = { station: '05704017-3', river: 'Yeso', direction: 'down', flow: 8.5, metAt: null };
const row = (a, user_id = 'ana') => ({ user_id, station_code: a.station, river_name: a.river, direction: a.direction, flow: a.flow, met_at: a.metAt });
const brief = (alerts) => alerts.map((a) => `${a.river} ${a.direction} ${a.flow}`);

test('a new alert reaches the server and registers this phone once', async () => {
  const p = phone();
  await p.openAlerts('ana');
  assert.equal(p.server.tokens, 0); // sin avisos no se le pide nada a Expo
  await p.saveAlert(volcan);
  assert.deepEqual(p.server.rows, [row(volcan)]);
  assert.deepEqual(p.server.devices, [['register_push_device', { token: 'ExponentPushToken[x]', language: 'es', time_zone: 'America/Santiago' }]]);
  const { alerts, unsent, registered, allowed, syncing } = p.now();
  assert.deepEqual([brief(alerts), unsent, registered, allowed, syncing], [['Volcán up 30'], [], true, true, false]);
  await p.saveAlert(yeso);
  assert.equal(p.server.devices.length, 1);
  // Con otro idioma o en otro país se registra de nuevo, solo al volver a la app.
  Object.assign(p.state, { language: 'en', zone: 'Europe/Oslo' });
  await p.syncAlerts();
  assert.deepEqual(p.server.devices[1][1], { token: 'ExponentPushToken[x]', language: 'en', time_zone: 'Europe/Oslo' });
});

test('changes made without signal are kept and sent later', async () => {
  const p = phone({ rows: [row(yeso)], stored: { ana: { alerts: [yeso], unsent: [], registered: true } } });
  p.server.online = false;
  await p.openAlerts('ana');
  assert.deepEqual(brief(p.now().alerts), ['Yeso down 8.5']);
  await p.saveAlert(volcan);
  await p.saveAlert({ ...volcan, flow: 35 });
  await p.removeAlert(yeso.station);
  assert.deepEqual([brief(p.now().alerts), p.now().unsent], [['Volcán up 35'], [volcan.station, yeso.station]]);

  // Se cerró la app y se abrió con señal.
  const later = phone({ rows: p.server.rows, stored: p.disk });
  await later.openAlerts('ana');
  assert.deepEqual(later.server.rows, [row({ ...volcan, flow: 35 })]);
  assert.deepEqual([brief(later.now().alerts), later.now().unsent, later.disk.ana.unsent], [['Volcán up 35'], [], []]);
});

test('a change made while the previous one travels is not lost', async () => {
  const p = phone();
  await p.openAlerts('ana');
  const first = p.saveAlert(volcan);
  const second = p.saveAlert({ ...volcan, direction: 'down', flow: 12 });
  await Promise.all([first, second]);
  assert.deepEqual(p.server.rows.map((r) => [r.direction, r.flow]), [['down', 12]]);
  assert.deepEqual([brief(p.now().alerts), p.now().unsent], [['Volcán down 12'], []]);
});

test('alerts made on another phone appear here, and an unsent one stays', async () => {
  const p = phone({ rows: [row(yeso), row({ ...volcan, flow: 99 })], stored: { ana: { alerts: [volcan], unsent: [volcan.station], registered: false } } });
  p.server.reject = volcan.station; // uno que el servidor no acepta no frena al resto
  await p.openAlerts('ana');
  assert.deepEqual([brief(p.now().alerts), p.now().unsent], [['Yeso down 8.5', 'Volcán up 30'], [volcan.station]]);
});

test('without permission the alert is saved but no phone is registered until it is turned on', async () => {
  const p = phone({ permission: false });
  await p.openAlerts('ana');
  await p.saveAlert(volcan);
  assert.deepEqual([p.server.rows.length, p.server.devices.length, p.now().allowed, p.now().registered], [1, 0, false, false]);
  p.state.permission = true;
  await p.syncAlerts();
  assert.deepEqual([p.server.devices.length, p.now().allowed, p.now().registered], [1, true, true]);
});

test('a new phone checks permission before registering alerts from another device', async () => {
  const p = phone({ permission: false, rows: [row(volcan), row(yeso, 'leo')] });
  await p.openAlerts('ana');
  assert.deepEqual(brief(p.now().alerts), ['Volcán up 30']);
  assert.equal(p.now().allowed, false);
  assert.equal(p.server.tokens, 0);
});

test('permission from a previous session does not affect another account', async () => {
  const p = phone();
  await p.openAlerts('ana');
  const result = Promise.withResolvers();
  p.state.permission = result.promise;
  const saved = p.saveAlert(volcan);
  await p.openAlerts('leo');
  result.resolve(false);
  await saved;
  assert.deepEqual([p.now().alerts, p.now().allowed, p.server.devices], [[], true, []]);
});

test('a phone address that takes too long does not hold back the other changes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  const p = phone();
  let arrive;
  p.state.token = new Promise((done) => { arrive = done; });
  await p.openAlerts('ana');
  const saved = p.saveAlert(volcan);
  await settle();
  assert.deepEqual([p.server.rows.length, p.now().syncing], [1, true]);
  const next = p.saveAlert(yeso); // espera su turno
  t.mock.timers.tick(10_000);
  await Promise.all([saved, next]); // y no vuelve a esperar los 10 segundos
  assert.deepEqual(p.server.rows.map((r) => r.river_name), ['Volcán', 'Yeso']);
  assert.deepEqual([p.now().syncing, p.now().registered, p.server.devices.length], [false, false, 0]); // la tarjeta lo dice

  arrive('ExponentPushToken[tarde]');
  await settle();
  assert.deepEqual(p.server.devices.map(([, d]) => d.token), ['ExponentPushToken[tarde]']);
  assert.deepEqual([p.now().syncing, p.now().registered, p.server.tokens], [false, true, 1]);
});

test('an address asked by the previous account does not register the next one', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = phone();
  let arrive;
  p.state.token = new Promise((done) => { arrive = done; });
  await p.openAlerts('ana');
  void p.saveAlert(volcan);
  for (let i = 0; i < 20; i++) await new Promise(setImmediate);
  const out = p.openAlerts(null);
  arrive('ExponentPushToken[ana]');
  await out;
  assert.equal(p.server.devices.length, 0);
});

test('each account has its own alerts on the same phone', async () => {
  const p = phone({ rows: [row(volcan)] });
  await p.openAlerts('ana');
  await p.saveAlert(yeso);
  await p.openAlerts(null);
  assert.deepEqual(p.now().alerts, []);
  await p.syncAlerts();
  assert.deepEqual(p.now().alerts, []);
  p.server.rows = [];
  await p.openAlerts('leo');
  assert.deepEqual([p.now().alerts, p.now().registered], [[], false]);
  await p.saveAlert(volcan);
  assert.equal(p.server.devices.length, 2); // el teléfono pasa a la cuenta nueva
});

test('the first level offered is the next mark of the river, or half more than now', () => {
  const { suggestLevel, isMet } = phone();
  const maipo = { thrMedio: 30, thrAlto: 50, thrCrecida: 100 };
  assert.deepEqual([null, 0, 20, 30, 49, 70, 300].map((now) => suggestLevel(maipo, now)), [30, 30, 30, 50, 50, 100, 100]);
  const plain = { thrMedio: null, thrAlto: null, thrCrecida: null };
  assert.deepEqual([null, 0, 0.34, 0.8, 20.5, 177].map((now) => suggestLevel(plain, now)), [undefined, undefined, 0.5, 1, 30, 250]);
  assert.deepEqual([isMet(volcan, 30), isMet(volcan, 29.9), isMet(yeso, 8.5), isMet(yeso, 8.6)], [true, false, true, false]);
});
