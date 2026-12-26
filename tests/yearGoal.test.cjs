const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const cache = new Map();
// Los textos vuelven como "clave(a=1,b=2)", para ver con qué se armaron.
const say = (k, o) => (o ? `${k}(${Object.entries(o).map(([name, value]) => `${name}=${value}`).join(',')})` : k);
const load = (file) => loadTs(file, { 'lib/i18n': { default: { t: say, language: 'es' } } }, cache);
const { cleanGoals, goalAfter, goalLine, goalProgress, goalText, goalYear, namedGoals, paceFor, suggestGoal, yearsToPlan } = load('lib/yearGoal.ts');
const { addDaysToISO } = load('lib/dates.ts');

const days = (...dates) => dates.map((date, id) => ({ id, date, notes: '', rivers: [] }));

test('only whole goals of a real year get in', () => {
  assert.deepEqual(cleanGoals({ 2026: 52, 2027: 0, 2028: 400, 2029: 1.5, 2030: '60', x: 10, 2031: null }), { 2026: 52 });
  for (const nothing of [null, undefined, 'hola', 7, []]) assert.deepEqual(cleanGoals(nothing), {});
});

test('December lets you plan the next year, and shows it if this one has no goal', () => {
  assert.deepEqual(yearsToPlan('2026-11-30'), [2026]);
  assert.deepEqual(yearsToPlan('2026-12-01'), [2026, 2027]);
  assert.equal(goalYear({}, 2026, '2026-11-30'), 2026);
  assert.equal(goalYear({}, 2026, '2026-12-25'), 2027);
  assert.equal(goalYear({ 2026: 40 }, 2026, '2026-12-25'), 2026);
  assert.equal(goalYear({ 2025: 40 }, 2025, '2026-12-25'), 2025);
  assert.equal(goalYear({}, 2025, '2026-12-25'), null);
});

test('counts days paddled, not entries, and only those of the year', () => {
  const log = days('2025-12-31', '2026-01-01', '2026-10-20', '2026-10-20', '2026-12-24');
  assert.deepEqual(goalProgress(log, 2026, 10, '2026-12-25'), { year: 2026, goal: 10, done: 3, left: 7, daysLeft: 7, ahead: false });
  // Hoy ya no cuenta como día por delante si lo remaste.
  assert.equal(goalProgress([...log, ...days('2026-12-25')], 2026, 10, '2026-12-25').daysLeft, 6);
  assert.equal(goalProgress([], 2026, 10, '2026-12-31').daysLeft, 1);
  assert.equal(goalProgress([], 2025, 10, '2026-01-01').daysLeft, 0);
  assert.deepEqual(goalProgress(log, 2027, 52, '2026-12-25'), { year: 2027, goal: 52, done: 0, left: 52, daysLeft: 365, ahead: true });
  assert.equal(goalProgress([], 2028, 52, '2028-01-01').daysLeft, 366);
  assert.equal(goalProgress(log, 2026, 2, '2026-12-25').left, 0);
});

test('saving a day tells how the goal is left, only when it moves', () => {
  const after = (goals, before, date, today = '2026-12-25') => goalAfter(goals, before, [...before, ...days(date)], date, today);
  const before = days('2026-10-20', '2026-12-24');
  assert.equal(after({ 2026: 5 }, before, '2026-12-25').left, 2);
  assert.equal(after({ 2026: 3 }, before, '2026-12-25').left, 0);  // justo ahora la cumple
  assert.equal(after({ 2026: 2 }, before, '2026-12-25'), null);    // ya estaba cumplida
  assert.equal(after({ 2026: 5 }, before, '2026-12-24'), null);    // segunda bajada del mismo día
  assert.equal(after({ 2027: 52 }, before, '2026-12-25'), null);   // este año no tiene meta
  assert.equal(after(null, before, '2026-12-25'), null);
  // Anotar un día atrasado: cuenta para su año, y si ya terminó solo si con él se cumple.
  assert.equal(after({ 2025: 9 }, before, '2025-03-01'), null);
  assert.equal(after({ 2025: 1 }, before, '2025-03-01').left, 0);
  // El último del año, sin más días por delante.
  assert.equal(after({ 2026: 9 }, before, '2026-12-31', '2026-12-31'), null);
});

test('the pace it names always gets you there, and the one a week less would not', () => {
  const size = { week: 7, month: 30.4 };
  for (let daysLeft = 15; daysLeft <= 366; daysLeft++) {
    for (let left = 1; left <= daysLeft; left++) {
      const { n, per } = paceFor({ left, daysLeft });
      assert.ok((n * daysLeft) / size[per] >= left - 1e-6, `${n}/${per} no alcanza para ${left} en ${daysLeft}`);
      assert.ok(((n - 1) * daysLeft) / size[per] < left, `${n}/${per} sobra para ${left} en ${daysLeft}`);
      if (daysLeft < 60) assert.equal(per, 'week');
    }
  }
  assert.equal(paceFor({ left: 5, daysLeft: 14 }), null);  // quedan días contados
  assert.equal(paceFor({ left: 41, daysLeft: 40 }), null); // ya no alcanza
  assert.equal(paceFor({ left: 0, daysLeft: 200 }), null);
});

test('each named goal comes back with the pace it was named after, any day of the year', () => {
  for (const [year, length] of [[2027, 365], [2028, 366]]) {
    for (let i = 0; i < length; i++) {
      const today = addDaysToISO(`${year}-01-01`, i);
      for (const log of [[], days(today), days(`${year}-01-01`, addDaysToISO(today, -1))]) {
        const standing = goalProgress(log, year, 1, today);
        for (const { pace, goal } of namedGoals(standing)) {
          const { left, daysLeft } = goalProgress(log, year, goal, today);
          if (daysLeft > 14) assert.deepEqual(paceFor({ left, daysLeft }), pace, `${today}: ${goal}`);
        }
      }
    }
  }
  const full = goalProgress([], 2027, 1, '2026-12-25');
  assert.deepEqual(namedGoals(full).map(({ goal }) => goal), [12, 24, 52, 104]);
  assert.equal(suggestGoal(full), 52);
  // Una semana por delante: "al mes" ya no dice nada.
  const late = goalProgress(days('2026-10-20', '2026-12-24'), 2026, 1, '2026-12-25');
  assert.deepEqual(namedGoals(late).map(({ pace, goal }) => [pace.per, goal]), [['week', 3], ['week', 4]]);
  assert.equal(suggestGoal(late), 3);
  assert.deepEqual(namedGoals(goalProgress(days('2026-12-31'), 2026, 1, '2026-12-31')), []);
});

test('the line under the days says where the goal stands', () => {
  const text = (log, year, goal, today) => goalText(goalProgress(log, year, goal, today), today);
  assert.equal(text([], 2027, 52, '2026-12-25'), 'goal.startsIn(year=2027,count=7)');
  assert.equal(text([], 2027, 52, '2026-12-31'), 'goal.startsIn(year=2027,count=1)');
  assert.equal(text([], 2027, 52, '2027-01-01'), 'goal.withPace(goal=52,pace=goal.week(n=1))');
  assert.equal(text([], 2027, 24, '2027-01-01'), 'goal.withPace(goal=24,pace=goal.month(n=2))');
  assert.equal(text(days('2026-12-24'), 2026, 5, '2026-12-25'), 'goal.runningOut(goal=5,year=2026,count=7)');
  assert.equal(text([], 2026, 200, '2026-11-01'), 'goal.runningOut(goal=200,year=2026,count=61)');
  assert.equal(text(days('2026-01-02', '2026-01-03'), 2026, 2, '2026-06-01'), 'goal.met(goal=2)');
  assert.equal(text(days('2026-01-02', '2026-01-03', '2026-01-04'), 2026, 2, '2026-06-01'), 'goal.passed(goal=2,extra=1)');
  assert.equal(text(days('2025-01-02'), 2025, 5, '2026-01-01'), 'goal.missed(goal=5)');
});

test('the kayaker reacts to how much the goal asks for', () => {
  const says = (goal) => goalLine(goalProgress([], 2027, goal, '2026-12-25'));
  assert.deepEqual([1, 12, 24, 27, 52, 104, 105, 208, 209, 364, 365].map(says),
    ['doBetter', 'doBetter', 'doBetter', 'lockIn', 'lockIn', 'lockIn', 'job', 'job', 'giveBreak', 'giveBreak', 'doctor']);
  assert.equal(goalLine({ left: 0, daysLeft: 0 }), 'doBetter');
  assert.equal(goalLine({ left: 3, daysLeft: 0 }), 'giveBreak');
});
