process.env.TZ = 'America/Santiago';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

// Lo que pasa cuando cambia el día con la app abierta o guardada. `screen` hace de
// pantalla: recuerda cuántas veces le avisaron y qué fecha vería.
function open(t, now) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  const app = { resume: null, notices: 0 };
  const stubs = {
    react: {
      useMemo: (make) => make(),
      useSyncExternalStore: (subscribe, get) => { app.subscribe ??= subscribe; return get(); },
    },
    'react-native': { AppState: { addEventListener: (_, listener) => { app.resume = () => listener('active'); return { remove: () => { app.resume = null; } }; } } },
    'lib/i18n': { default: { t: (key) => key, language: 'es' } },
  };
  const cache = new Map();
  const { useToday } = loadTs('lib/useToday.ts', stubs, cache);
  useToday();
  app.close = app.subscribe(() => { app.notices++; });
  return { ...loadTs('lib/statsPeriod.ts', stubs, cache), app, useToday };
}
const at = (...parts) => new Date(...parts).getTime();

test('on january 1st the day, the year and stats move on by themselves', (t) => {
  const { app, useToday, useStatsPeriod } = open(t, at(2026, 11, 31, 23, 59, 50));
  assert.deepEqual([useToday(), useStatsPeriod()], ['2026-12-31', { type: 'year', start: '2026-01-01' }]);
  const before = app.notices;
  t.mock.timers.tick(9_999);
  assert.deepEqual([useToday(), app.notices], ['2026-12-31', before]);
  t.mock.timers.tick(1);
  assert.equal(app.notices, before + 1, 'the screens hear about it at midnight');
  assert.deepEqual([useToday(), useStatsPeriod()], ['2027-01-01', { type: 'year', start: '2027-01-01' }]);
  t.mock.timers.tick(24 * 3600_000);
  assert.deepEqual([useToday(), app.notices], ['2027-01-02', before + 2], 'and every night after');
  app.close();
  t.mock.timers.tick(48 * 3600_000);
  assert.equal(app.notices, before + 2);
});

test('coming back to the app on another day is enough', (t) => {
  const { app, useToday } = open(t, at(2026, 11, 30, 18));
  const before = app.notices;
  t.mock.timers.setTime(at(2027, 0, 2, 9)); // guardada: los relojes no corrieron
  app.resume();
  assert.ok(app.notices > before);
  assert.equal(useToday(), '2027-01-02');
  app.close();
});

test('the clock change at midnight does not skip or repeat a day', (t) => {
  const { app, useToday } = open(t, at(2027, 3, 3, 22)); // esa noche en Chile dura una hora más
  t.mock.timers.tick(2 * 3600_000);
  assert.equal(useToday(), '2027-04-03');
  const before = app.notices;
  t.mock.timers.tick(3600_000);
  assert.deepEqual([useToday(), app.notices], ['2027-04-04', before + 1]);
  app.close();
});

test('stats stays on a past period but follows the one in progress', (t) => {
  const { app, setStatsPeriod, useStatsPeriod } = open(t, at(2026, 11, 31, 12));
  const cases = [
    [{ type: 'year', start: '2025-01-01' }, '2025-01-01'],
    [{ type: 'month', start: '2026-11-01' }, '2026-11-01'],
    [{ type: 'month', start: '2026-12-01' }, '2027-01-01'],
    [{ type: 'week', start: '2026-12-28' }, '2026-12-28'], // la semana sigue hasta el 3 de enero
    [{ type: 'year', start: '2026-01-01' }, '2027-01-01'],
  ];
  for (const [chosen, later] of cases) {
    t.mock.timers.setTime(at(2026, 11, 31, 12));
    setStatsPeriod(chosen);
    assert.deepEqual(useStatsPeriod(), chosen);
    t.mock.timers.setTime(at(2027, 0, 1, 12));
    assert.deepEqual(useStatsPeriod(), { type: chosen.type, start: later });
  }
  app.close();
});

test('the goals of the year start again from zero', () => {
  const { computeAchievements } = loadTs('lib/achievements.ts', {
    'lib/i18n': { default: { t: (key) => key, language: 'es' } },
    'lib/supabase': { supabase: {} },
    '@react-native-async-storage/async-storage': { default: {} },
  });
  const lap = { km: 5, hours: 1, minutes: 0, stars: 3, difficulty: 'III' };
  const days = Array.from({ length: 12 }, (_, i) => ({
    id: i, date: `2026-12-${String(i + 1).padStart(2, '0')}`, stars: 3, rivers: [{ name: `Río ${i}`, country: 'CL', laps: [lap] }],
  }));
  const list = (year) => computeAchievements(days, year).sections.yearly;
  assert.ok(list(2026).some((a) => a.unlocked));
  assert.ok(list(2027).length > 0 && list(2027).every((a) => a.current === 0 && !a.unlocked));
});
