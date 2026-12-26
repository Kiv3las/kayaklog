const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const ready = () => new Promise(setImmediate);
const day = (name) => ({ id: 1, date: '2026-12-26', notes: name, rivers: [] });
const user = (id) => ({ id, user_metadata: { name: id } });

// Monta el proveedor sin un simulador. Una llamada a render lee el estado
// actual, mientras que las respuestas del servidor pueden demorarse.
function phone({ offline = null, remote = {} } = {}) {
  const hooks = [];
  let n = 0;
  let listener;
  const disk = { ana: [day('ana')], leo: [day('leo')] };
  const calls = { notifications: 0, reminders: 0, remote: [], offlineLogout: false };
  const auth = {
    getUser: async () => ({ data: { user: null }, error: { status: calls.status } }),
    onAuthStateChange: (f) => {
      listener = f;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    signOut: async ({ scope }) => {
      assert.equal(scope, 'local');
      if (calls.offlineLogout) return { error: new Error('sin red') };
      listener('SIGNED_OUT', null);
      return { error: null };
    },
  };
  const { AppProvider } = loadTs('lib/AppContext.tsx', {
    react: {
      createContext: () => ({ Provider: 'provider' }),
      useState: (initial) => {
        const key = n++;
        if (!(key in hooks)) hooks[key] = initial;
        return [hooks[key], (v) => { hooks[key] = typeof v === 'function' ? v(hooks[key]) : v; }];
      },
      useRef: (initial) => hooks[n++] ??= { current: initial },
      useEffect: (effect) => { if (!listener) effect(); },
      useCallback: (f) => f,
    },
    'lib/supabase': {
      supabase: { auth, functions: { invoke: async () => ({ error: null }) } },
      offlineUser: async () => offline,
      forgetRevokedSession: async () => {
        if (calls.storageFailure) throw new Error('llavero no disponible');
        listener('SIGNED_OUT', null);
      },
    },
    'lib/notifications': {
      stopPush: async () => { calls.notifications++; },
      cancelAll: async () => { calls.reminders++; },
    },
    'lib/storage': {
      loadDays: async (id) => disk[id] ?? [],
      saveDays: async (days, id) => { disk[id] = days; },
      loadSettings: async () => ({ notifEnabled: false, notifTime: '21:00' }),
      saveSettings: async () => {},
      loadPendingOps: async () => ({ upserts: [], deletes: [], settingsDirty: false }),
      savePendingOps: async () => {},
      clearUserData: async (id) => { delete disk[id]; },
    },
    'lib/sync': {
      fetchDaysFromSupabase: async (id) => { calls.remote.push(id); return remote[id] ?? [day(id)]; },
      fetchSettings: async (id) => ({ notifEnabled: id === 'ana', notifTime: '21:00' }),
    },
  });
  const render = () => { n = 0; return AppProvider({ children: null }).props.value; };
  render();
  return { render, disk, calls, auth, login: (id) => listener('SIGNED_IN', { user: user(id) }), event: listener };
}

test('offline launch keeps the correct local log and does not sync with a missing session', async () => {
  const p = phone({ offline: user('ana') });
  p.event('INITIAL_SESSION', null);
  await ready();
  assert.equal(p.render().user.id, 'ana');
  assert.deepEqual(p.render().days, [day('ana')]);
  assert.deepEqual(p.calls.remote, []);
});

test('a late result from a prior account cannot replace the new log or restore a purged cache', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = Promise.withResolvers();
  const p = phone({ remote: { ana: pending.promise } });
  p.login('ana');
  t.mock.timers.tick(0);
  await ready();
  assert.deepEqual(p.calls.remote, ['ana']);
  const old = p.render();
  assert.equal(await old.signOut(), true);
  assert.deepEqual([p.render().user, p.render().days], [null, []]);
  p.login('leo');
  t.mock.timers.tick(0);
  await ready();
  pending.resolve([day('old')]);
  await old.addDay(day('stale'));
  await ready();
  assert.deepEqual(p.render().days, [day('leo')]);
  assert.equal(p.render().settings.notifEnabled, false);
  assert.equal(p.disk.ana, undefined);
  assert.deepEqual([p.calls.notifications, p.calls.reminders], [1, 1]);
});

test('a failed sign out leaves the user and pending local log intact', async () => {
  const p = phone({ offline: user('ana') });
  await ready();
  p.calls.offlineLogout = true;
  assert.equal(await p.render().signOut(), false);
  assert.equal(p.render().user.id, 'ana');
  assert.deepEqual(p.disk.ana, [day('ana')]);
  assert.deepEqual([p.calls.notifications, p.calls.reminders], [0, 0]);
});

test('a server sign out invalidates a pending offline read and cancels notifications', async () => {
  const pending = Promise.withResolvers();
  const p = phone({ offline: pending.promise });
  p.event('SIGNED_OUT', null);
  pending.resolve(user('ana'));
  await ready();
  assert.deepEqual([p.render().user, p.render().days, p.render().isLoading], [null, [], false]);
  assert.deepEqual([p.calls.notifications, p.calls.reminders], [1, 1]);
});

test('new accounts do not share the unsynced day lists of other accounts', async () => {
  const storage = loadTs('lib/storage.ts', {
    '@react-native-async-storage/async-storage': { default: { getItem: async () => null } },
  });
  const ana = await storage.loadPendingOps('ana');
  ana.upserts.push(42);
  ana.deletes.push(43);
  assert.deepEqual(await storage.loadPendingOps('leo'), { upserts: [], deletes: [], settingsDirty: false });
});

test('a confirmed 401 closes the log but a temporary server error keeps it usable', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = phone();
  for (const status of [503, 401]) {
    p.calls.status = status;
    p.event('INITIAL_SESSION', { user: user('ana') });
    t.mock.timers.tick(0);
    await ready();
    assert.equal(p.render().user?.id, status === 503 ? 'ana' : undefined);
  }
  assert.deepEqual(p.render().days, []);
  assert.equal(p.calls.notifications, 1);
});

test('account deletion hides the log and clears its cache even if the final keychain operation fails', async () => {
  const p = phone({ offline: user('ana') });
  await ready();
  p.calls.storageFailure = true;
  assert.equal(await p.render().deleteAccount(), true);
  assert.deepEqual([p.render().user, p.render().days, p.disk.ana], [null, [], undefined]);
  assert.deepEqual([p.calls.notifications, p.calls.reminders], [1, 1]);
});
