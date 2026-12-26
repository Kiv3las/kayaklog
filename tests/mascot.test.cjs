const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const cache = new Map();
const stubs = { 'lib/i18n': { default: { t: (key) => key, language: 'es' } } };
const { linesAbout, linesForHome, moodOf, timeToFall } = loadTs('lib/mascot.ts', stubs, cache);
const { summarize } = loadTs('lib/celebration.ts', stubs, cache);
const es = loadTs('lib/locales/es.ts', stubs, cache).default;
const en = loadTs('lib/locales/en.ts', stubs, cache).default;

const WEDNESDAY = '2026-12-23';
const SUNDAY = '2026-12-20';
const river = (name, difficulty = 'III', stars = 4) => ({
  name, country: 'CL', laps: [{ km: 0, hours: 1, minutes: 0, stars, note: '', difficulty }],
});
const day = (date, ...rivers) => ({ id: Date.parse(date), date, notes: '', rivers });

test('a class IV run would be an Indus class III', () => {
  assert.equal(linesAbout(day(WEDNESDAY, river('Fuy', 'IV')))[0], 'indus');
  assert.ok(!linesAbout(day(WEDNESDAY, river('Fuy', 'III'))).includes('indus'));
  assert.ok(!linesAbout(day(WEDNESDAY, river('Fuy', 'V'))).includes('indus'));
});

test('a run on a Sunday is church', () => {
  assert.equal(linesAbout(day(SUNDAY, river('Fuy')))[0], 'church');
  assert.ok(!linesAbout(day(WEDNESDAY, river('Fuy'))).includes('church'));
});

test('more than two different rivers in a day is Sven flow', () => {
  const three = day(SUNDAY, river('Fuy', 'IV'), river('Puesco'), river('Palguín'));
  assert.deepEqual(linesAbout(three).slice(0, 3), ['svenFlow', 'indus', 'church']);
  // Dos ríos, o el mismo tres veces, no alcanzan.
  assert.ok(!linesAbout(day(WEDNESDAY, river('Fuy'), river('Puesco'))).includes('svenFlow'));
  assert.ok(!linesAbout(day(WEDNESDAY, river('Fuy'), river('Río Fuy'), river('fuy'))).includes('svenFlow'));
});

test('saving counts the rivers of the whole day but judges only the new run', () => {
  const morning = day(WEDNESDAY, river('Fuy', 'IV'), river('Puesco'));
  const added = { ...day(WEDNESDAY, river('Palguín')) };
  const after = { ...morning, rivers: [...morning.rivers, ...added.rivers] };
  const { lines } = summarize([morning], [after], added);
  assert.equal(lines[0], 'svenFlow');
  assert.ok(!lines.includes('indus'));
});

test('a bad day, an easy one and a normal one get their own comment', () => {
  assert.equal(linesAbout(day(WEDNESDAY, river('Fuy', 'III', 1)))[0], 'roughDay');
  assert.equal(linesAbout(day(WEDNESDAY, river('Fuy', 'II')))[0], 'doBetter');
  assert.equal(linesAbout(day(WEDNESDAY, river('Fuy', 'V')))[0], 'giveBreak');
  assert.deepEqual(linesAbout(day(WEDNESDAY, river('Fuy'))), ['doctor']);
  // Sin estrellas puestas no es un mal día.
  assert.ok(!linesAbout(day(WEDNESDAY, river('Fuy', 'III', 0))).includes('roughDay'));
});

// Lo que dice al guardar un día nuevo, sabiendo lo que ya había.
const saying = (added, before) => summarize(before, [...before, added], added).lines;
const abroad = (name, country) => ({ ...river(name), country });
const at = (name, waterLevel, difficulty) => ({ ...river(name, difficulty), laps: [{ ...river(name, difficulty).laps[0], waterLevel }] });

test('a new country stamps the passport, once', () => {
  const home = day('2026-12-18', river('Fuy'));
  const norway = day(WEDNESDAY, abroad('Sjoa', 'NO'));
  assert.equal(saying(norway, [home])[0], 'passport');
  assert.ok(!saying(day('2026-12-24', abroad('Rauma', 'NO')), [home, norway]).includes('passport'));
  // Ni el primer día de todos ni la segunda bajada del mismo día.
  assert.ok(!saying(day(WEDNESDAY, river('Fuy')), []).includes('passport'));
  const both = { ...norway, rivers: [...norway.rivers, abroad('Rauma', 'NO')] };
  assert.ok(!summarize([home, norway], [home, both], day(WEDNESDAY, abroad('Rauma', 'NO'))).lines.includes('passport'));
});

test('high and low water get their own comment, medium does not', () => {
  assert.equal(linesAbout(day(WEDNESDAY, at('Fuy', 'crecida', 'IV')))[0], 'flood');
  assert.ok(linesAbout(day(WEDNESDAY, at('Fuy', 'crecida', 'IV'))).includes('indus'));
  assert.equal(linesAbout(day(WEDNESDAY, at('Fuy', 'bajo')))[0], 'rockGarden');
  for (const level of ['medio', 'alto', undefined]) assert.deepEqual(linesAbout(day(WEDNESDAY, at('Fuy', level))), ['doctor']);
});

test('beating your record of days in a row is said the day you pass it', () => {
  const run = (...dates) => dates.map((d) => day(d, river(`Río ${d}`)));
  const record = run('2026-12-01', '2026-12-02');
  assert.ok(!saying(day('2026-12-21', river('Fuy')), [...record, ...run('2026-12-20')]).includes('newRecord'), 'only ties it');
  assert.equal(saying(day('2026-12-22', river('Fuy')), [...record, ...run('2026-12-20', '2026-12-21')])[0], 'newRecord');
  assert.ok(!saying(day('2026-12-23', river('Fuy')), [...record, ...run('2026-12-20', '2026-12-21', '2026-12-22')]).includes('newRecord'));
  // Sin una racha anterior no hay récord que romper.
  assert.ok(!saying(day('2026-12-21', river('Fuy')), run('2026-12-20')).includes('newRecord'));
});

test('the first run of the season remembers how to paddle', () => {
  const after = (last, date) => saying(day(date, river('Fuy')), [day(last, river('Trancura'))]).includes('remembered');
  assert.ok(after('2026-10-20', '2026-12-24'), 'two months away');
  assert.ok(after('2026-12-20', '2027-01-05'), 'first of the year');
  assert.ok(!after('2026-12-30', '2027-01-02'), 'paddled three days before');
  assert.ok(!after('2026-11-20', '2026-12-24'), 'only a month');
  assert.ok(!saying(day('2026-12-24', river('Fuy')), []).includes('remembered'), 'nothing to remember yet');
});

test('every 50 days on the river he asks about work', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => day(new Date(Date.UTC(2026, 0, 1 + 2 * i)).toISOString().slice(0, 10), river(`Río ${i}`)));
  const next = day('2026-12-24', river('Fuy'));
  assert.equal(saying(next, many(49))[0], 'job');
  assert.equal(saying(next, many(99))[0], 'job');
  for (const n of [0, 48, 50]) assert.ok(!saying(next, many(n)).includes('job'), `${n} before`);
  // La segunda bajada del día 50 no lo repite; en Inicio sigue siendo su día.
  const again = { ...next, rivers: [...next.rivers, river('Yeso')] };
  assert.ok(!summarize([...many(49), next], [...many(49), again], day('2026-12-24', river('Yeso'))).lines.includes('job'));
  assert.equal(linesForHome([...many(49), next], '2026-12-24')[0], 'job');
});

test('the third day in a row on one river, and then every third', () => {
  const dates = ['2026-12-01', '2026-12-03', '2026-12-08', '2026-12-10', '2026-12-15', '2026-12-17'];
  const said = dates.map((date, i) => saying(day(date, river('Río Fuy')), dates.slice(0, i).map((d) => day(d, river('Fuy')))).includes('sameRiver'));
  assert.deepEqual(said, [false, false, true, false, false, true]);
  // Otro río entremedio corta la cuenta, y un día con dos ríos no es "el mismo".
  const before = [day('2026-12-01', river('Fuy')), day('2026-12-03', river('Puesco')), day('2026-12-08', river('Fuy'))];
  assert.ok(!saying(day('2026-12-10', river('Fuy')), before).includes('sameRiver'));
  const twice = [day('2026-12-01', river('Fuy')), day('2026-12-03', river('Fuy'))];
  assert.ok(!saying(day('2026-12-08', river('Fuy'), river('Puesco')), twice).includes('sameRiver'));
});

test('five stars and a third lap get their own lines, never on a different river', () => {
  const fuy = river('Fuy', 'III', 5);
  assert.equal(linesAbout(day(WEDNESDAY, fuy))[0], 'fiveStars');
  const twice = day(WEDNESDAY, fuy, fuy);
  const third = day(WEDNESDAY, river('Fuy'));
  assert.ok(!linesAbout(twice).includes('oneMore'));
  assert.equal(summarize([twice], [day(WEDNESDAY, fuy, fuy, river('Fuy'))], third).lines[0], 'oneMore');
  assert.ok(!linesAbout(day(WEDNESDAY, fuy, fuy, river('Yeso'))).includes('oneMore'));
});

test('the order of the log does not change what he says', () => {
  const before = [day('2026-12-08', river('Fuy')), day('2026-12-01', river('Fuy')), day('2026-12-03', river('Fuy'))];
  const lines = saying(day('2026-12-10', river('Fuy')), before);
  assert.deepEqual(saying(day('2026-12-10', river('Fuy')), [...before].reverse()), lines);
});

test('at home he teases more the longer you stay away', () => {
  assert.ok(linesForHome([], WEDNESDAY).includes('noPaddle'));
  assert.ok(linesForHome([day('2026-10-20', river('Trancura'))], WEDNESDAY).includes('noPaddle'));
  assert.ok(linesForHome([day('2026-12-10', river('Fuy'))], WEDNESDAY).includes('spiderweb'));
  const yesterday = linesForHome([day('2026-12-22', river('Fuy'))], WEDNESDAY);
  assert.ok(['lockIn', 'doctor', 'shuttleKeys', 'checkFlow', 'drySuit', 'riverCalled', 'giveBreak'].includes(yesterday[0]) && !yesterday.includes('noPaddle'));
});

test('at home, a day already on the river gets its own comment', () => {
  const days = [day(WEDNESDAY, river('Fuy', 'IV')), day('2026-12-16', river('Trancura'))];
  assert.deepEqual(linesForHome(days, WEDNESDAY).slice(0, 3), ['indus', 'doctor', 'lockIn']);
});

test('tapping him goes on to every phrase that suits any day, and to none that would be false', () => {
  const list = linesForHome([day(WEDNESDAY, river('Fuy'))], WEDNESDAY);
  for (const line of ['lockIn', 'riverCalled', 'checkFlow', 'shuttleKeys', 'drySuit', 'giveBreak', 'doBetter', 'doctor']) assert.ok(list.includes(line), line);
  for (const line of ['svenFlow', 'indus', 'church', 'noPaddle', 'fiveStars', 'roughDay', 'oneMore', 'spiderweb', 'goalReached']) assert.ok(!list.includes(line), line);
});

test('on Sundays he invites you to church even if you have not paddled', () => {
  assert.equal(linesForHome([day('2026-12-18', river('Fuy'))], SUNDAY)[0], 'church');
  assert.equal(linesForHome([], SUNDAY)[0], 'church');
});

test('the first line changes from one day to the next and stays put within a day', () => {
  const days = [day('2026-12-20', river('Fuy'))];
  const opening = ['2026-12-22', '2026-12-23', '2026-12-24'].map((d) => linesForHome(days, d)[0]);
  assert.equal(new Set(opening).size, 3);
  assert.deepEqual(linesForHome(days, WEDNESDAY), linesForHome(days, WEDNESDAY));
});

test('no line repeats in a list and every line has a text and a face', () => {
  const lists = [
    linesForHome([], SUNDAY), linesForHome([], WEDNESDAY), linesForHome([day('2026-12-22', river('Fuy'))], WEDNESDAY),
    linesForHome([day(WEDNESDAY, river('Fuy'))], WEDNESDAY),
    linesAbout(day(SUNDAY, river('A', 'IV', 1), river('B', 'V'), river('C', 'II'))),
  ];
  for (const list of lists) assert.equal(new Set(list).size, list.length);
  assert.deepEqual(Object.keys(es.mascot.lines).sort(), Object.keys(en.mascot.lines).sort());
  for (const line of Object.keys(es.mascot.lines)) assert.ok(['calm', 'cheer', 'tease', 'wait'].includes(moodOf(line)), line);
});

test('he only jumps off the waterfall now and then, never twice in a row', () => {
  const picks = [0, 0.999, 0.5];
  const jumps = [];
  for (let change = 1; change <= 20; change++) if (timeToFall(() => picks[jumps.length % 3])) jumps.push(change);
  const gaps = jumps.map((change, i) => change - (jumps[i - 1] ?? 0));
  assert.equal(gaps[0], 3);
  assert.deepEqual(gaps.slice(1, 4), [3, 6, 5]);
});

// Una "apertura" de la app: el mismo teléfono, el módulo cargado de nuevo.
function openApp(phone) {
  const store = loadTs('lib/useMascot.ts', {
    react: { useSyncExternalStore: (subscribe, read) => { subscribe(() => {}); return read(); } },
    '@react-native-async-storage/async-storage': { default: {
      getItem: async (key) => phone[key] ?? null, setItem: async (key, value) => { phone[key] = value; },
    } },
  });
  store.useMascot();
  return store;
}
const settled = () => new Promise((resolve) => { setTimeout(resolve, 5); });

test('closing him hides him until tomorrow, even after reopening the app', async () => {
  const phone = {};
  let app = openApp(phone);
  assert.equal(app.isAround(app.useMascot(), WEDNESDAY), false, 'he waits until the choice is read');
  await settled();
  assert.equal(app.isAround(app.useMascot(), WEDNESDAY), true);
  app.closeMascot(WEDNESDAY);
  assert.equal(app.isAround(app.useMascot(), WEDNESDAY), false);
  app = openApp(phone);
  await settled();
  assert.equal(app.isAround(app.useMascot(), WEDNESDAY), false);
  assert.equal(app.isAround(app.useMascot(), '2026-12-24'), true);
});

test('the switch in settings turns him off for good and brings him back at once', async () => {
  const phone = {};
  let app = openApp(phone);
  await settled();
  app.setMascotOn(false);
  app = openApp(phone);
  await settled();
  assert.equal(app.isAround(app.useMascot(), '2027-06-01'), false);
  app.setMascotOn(true);
  assert.equal(app.isAround(app.useMascot(), WEDNESDAY), true);
  app.closeMascot(WEDNESDAY);
  app.setMascotOn(true); // cerrado hoy, encendido hoy
  assert.equal(app.isAround(app.useMascot(), WEDNESDAY), true);
});

test('a damaged choice on the phone does not lose him', async () => {
  const app = openApp({ kayak_mascot_v1: '{no es json' });
  await settled();
  assert.equal(app.isAround(app.useMascot(), WEDNESDAY), true);
});
