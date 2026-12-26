const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

// La meta del año en el teléfono. `cloud.users` hace de cuentas y `cloud.online =
// false`, de río sin señal; `disk` es la copia que sobrevive a cerrar la app.
function newCloud(users) {
  return { users: structuredClone(users), online: true, signedIn: 'ana', writes: 0, during: null };
}
const userOf = (cloud, id = cloud.signedIn) => ({ id, updated_at: 'hoy', user_metadata: structuredClone(cloud.users[id]) });

function phone(cloud, disk = {}) {
  const reply = async (work) => {
    await new Promise(setImmediate);
    return cloud.online ? { data: { user: work() }, error: null } : { data: { user: null }, error: { message: 'Network request failed' } };
  };
  const supabase = { auth: {
    getUser: () => reply(() => userOf(cloud)),
    updateUser: async ({ data }) => {
      const id = cloud.signedIn;
      const answer = await reply(() => {
        cloud.writes++;
        for (const [key, value] of Object.entries(data)) {
          if (value === null) delete cloud.users[id][key];
          else cloud.users[id][key] = structuredClone(value);
        }
        return userOf(cloud, id);
      });
      cloud.during?.(); // lo que pasa en el teléfono antes de que vuelva la respuesta
      return answer;
    },
  } };
  const store = loadTs('lib/goalStore.ts', {
    'lib/supabase': { supabase },
    'lib/storage': { loadGoals: async (id) => structuredClone(disk[id] ?? null), saveGoals: async (saved, id) => { disk[id] = structuredClone(saved); } },
    'lib/i18n': { default: { t: (k) => k, language: 'es' } },
    react: { useSyncExternalStore: (_subscribe, get) => get(), useMemo: (make) => make() },
  });
  return { ...store, disk, goals: () => store.useYearGoals() };
}

test('a goal shows at once and reaches the account, next to the name', async () => {
  const cloud = newCloud({ ana: { name: 'Ana' } });
  const p = phone(cloud);
  assert.equal(p.goals(), null); // antes de leer no se muestra "pon tu meta"
  await p.openGoals(userOf(cloud));
  assert.deepEqual(p.goals(), {});
  assert.equal(cloud.writes, 0);
  const sent = p.setGoal(2027, 52);
  assert.deepEqual(p.goals(), { 2027: 52 });
  assert.deepEqual(p.disk.ana.unsent, ['2027']);
  await sent;
  assert.deepEqual(cloud.users.ana, { name: 'Ana', day_goals: { 2027: 52 } });
  assert.deepEqual(p.disk.ana, { goals: { 2027: 52 }, unsent: [] });
  await p.sendGoals();
  assert.equal(cloud.writes, 1); // sin cambios no se manda nada
  await p.setGoal(2027, null);
  assert.deepEqual(cloud.users.ana, { name: 'Ana' }); // sin metas no queda rastro
  assert.deepEqual(p.goals(), {});
});

test('a goal set with no signal survives closing the app and is sent later', async () => {
  const cloud = newCloud({ ana: { name: 'Ana', day_goals: { 2026: 40 } } });
  const p = phone(cloud);
  await p.openGoals(userOf(cloud));
  const before = userOf(cloud);
  cloud.online = false;
  await p.setGoal(2027, 60);
  assert.deepEqual(p.goals(), { 2026: 40, 2027: 60 });

  // Se abre de nuevo, todavía en el río: el usuario es un esbozo sin metas.
  const again = phone(cloud, p.disk);
  await again.openGoals({ id: 'ana', user_metadata: { name: 'Ana' } });
  assert.deepEqual(again.goals(), { 2026: 40, 2027: 60 });
  // La sesión guardada tampoco sabe del cambio, y no lo borra.
  await again.openGoals(before);
  assert.deepEqual(again.goals(), { 2026: 40, 2027: 60 });
  assert.deepEqual(cloud.users.ana.day_goals, { 2026: 40 });

  cloud.online = true;
  await again.sendGoals();
  assert.deepEqual(cloud.users.ana.day_goals, { 2026: 40, 2027: 60 });
  assert.deepEqual(again.disk.ana.unsent, []);
});

test('two phones: each change is kept, and removing one is respected', async () => {
  const cloud = newCloud({ ana: { name: 'Ana', day_goals: { 2026: 40 } } });
  const [a, b] = [phone(cloud), phone(cloud)];
  await a.openGoals(userOf(cloud));
  await b.openGoals(userOf(cloud));
  await a.setGoal(2027, 52);
  await b.setGoal(2026, 45); // no sabe de la de 2027
  assert.deepEqual(cloud.users.ana.day_goals, { 2026: 45, 2027: 52 });
  assert.deepEqual(b.goals(), { 2026: 45, 2027: 52 });
  await b.setGoal(2027, null);
  assert.deepEqual(a.goals(), { 2026: 40, 2027: 52 });
  await a.openGoals(userOf(cloud)); // al renovarse la sesión
  assert.deepEqual(a.goals(), { 2026: 45 });
});

test('changing your mind while it travels keeps the last one', async () => {
  const cloud = newCloud({ ana: {} });
  const p = phone(cloud);
  await p.openGoals(userOf(cloud));
  let last;
  cloud.during = () => { cloud.during = null; last = p.setGoal(2027, 104); };
  await p.setGoal(2027, 52);
  assert.deepEqual(p.goals(), { 2027: 104 });
  await last;
  assert.deepEqual(cloud.users.ana.day_goals, { 2027: 104 });
  assert.deepEqual(p.disk.ana, { goals: { 2027: 104 }, unsent: [] });
});

test('one account never sees or receives the goals of another', async () => {
  const cloud = newCloud({ ana: {}, beto: { day_goals: { 2027: 12 } } });
  const p = phone(cloud);
  await p.openGoals(userOf(cloud));
  cloud.online = false;
  await p.setGoal(2027, 300);
  const out = p.openGoals(null);
  assert.equal(p.goals(), null); // al tiro, sin esperar lo que esté viajando
  await out;
  cloud.online = true;
  cloud.signedIn = 'beto';
  await p.openGoals(userOf(cloud));
  await p.sendGoals();
  assert.deepEqual(p.goals(), { 2027: 12 });
  assert.deepEqual(cloud.users, { ana: {}, beto: { day_goals: { 2027: 12 } } });
  assert.equal(cloud.writes, 0);
});

test('what goes beside the days: the goal, the invitation or nothing', async () => {
  const cloud = newCloud({ ana: { day_goals: { 2025: 30, 2027: 52, 2028: 'mil' } } });
  const p = phone(cloud);
  assert.equal(p.useGoalBeside([], 2026, '2026-06-01'), null);
  await p.openGoals(userOf(cloud));
  const days = [{ id: 1, date: '2025-03-01', notes: '', rivers: [] }];
  assert.deepEqual(p.useGoalBeside(days, 2026, '2026-06-01'), { year: 2026, progress: null });
  assert.equal(p.useGoalBeside(days, 2026, '2026-12-25').progress.goal, 52);
  assert.equal(p.useGoalBeside(days, 2025, '2026-12-25').progress.left, 29);
  assert.equal(p.useGoalBeside(days, 2024, '2026-12-25'), null);
});
