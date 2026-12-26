const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const i18n = { 'lib/i18n': { default: { t: (k) => k } } };
// Las fechas de verdad, con el día de hoy fijo.
const dates = { ...loadTs('lib/dates.ts', i18n), todayISO: () => '2026-12-23' };
const cache = new Map();
const load = (file) => loadTs(file, { 'lib/dates': dates, ...i18n }, cache);
const form = load('lib/logForm.ts');
const { summarize } = load('lib/celebration.ts');
const { aggregateRivers, statsForDays } = load('lib/stats.ts');
const { computeTotals } = load('lib/achievements.ts');

const lap = (over = {}) => ({ km: 5.2, hours: 1, minutes: 20, stars: 4, note: 'buena', difficulty: 'IV', section: 'Alto', ...over });
const day = (id, date, rivers, notes = '') => ({ id, date, notes, rivers });
const river = (name, laps, over = {}) => ({ name, country: 'CL', laps, ...over });

const DAYS = [
  day(3, '2026-12-20', [river('Trancura ', [lap({ km: 6, waterLevel: 'medio', flow: 72 })])]),
  day(2, '2026-12-10', [river('trancura', [lap()]), river('Fuy', [lap({ section: 'Las Leonas' })])]),
  day(1, '2026-11-01', [river('Río Trancura', [lap({ km: 4 })], { station: '09414001-3' })]),
];

test('one river written three ways counts once everywhere', () => {
  assert.equal(computeTotals(DAYS).rivers, 2);
  assert.equal(statsForDays(DAYS).rivers, 2);
  const [trancura] = aggregateRivers(DAYS).filter((r) => r.laps === 3);
  assert.equal(trancura.km, 15.2);
});

test('recent rivers come newest first and remember name, station and last lap', () => {
  const [first, second] = form.knownRivers([...DAYS].reverse());
  assert.equal(first.name, 'Trancura');
  assert.equal(first.laps, 3);
  assert.equal(first.lastLap.km, 6);
  assert.equal(first.station, '09414001-3');
  assert.equal(second.name, 'Fuy');
});

test('a new lap repeats the setup but not the water, stars or comment', () => {
  const next = form.riverFromHistory({ name: 'rio trancura', country: 'CL' }, form.knownRivers(DAYS)).laps[0];
  assert.deepEqual(
    { section: next.section, difficulty: next.difficulty, km: next.km, hours: next.hours, minutes: next.minutes },
    { section: 'Alto', difficulty: 'IV', km: 6, hours: 1, minutes: 20 },
  );
  assert.equal(next.flow, undefined);
  assert.equal(next.waterLevel, undefined);
  assert.equal(next.stars, 0);
  assert.equal(next.note, '');
});

test('opening and saving a day unchanged keeps its data', () => {
  const original = DAYS[0];
  const saved = form.dayFromForm(form.formFromDay(original), original.id);
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), JSON.parse(JSON.stringify({
    ...original, rivers: [{ ...original.rivers[0], name: 'Trancura' }],
  })));
});

test('legacy pins move into sections without touching km', () => {
  const start = { lat: -39.2, lng: -71.7 };
  const end = { lat: -39.25, lng: -71.8 };
  const legacy = day(9, '2026-01-01', [river('Fuy', [lap({ section: 'Alto-Medio', startLocation: start, endLocation: end, km: 7 })])]);
  const opened = form.formFromDay(legacy).rivers[0].laps[0];
  assert.deepEqual(opened.sectionLocations, { Alto: { start }, Medio: { end } });
  assert.equal(opened.km, 7);
});

test('a second log on the same date joins that day', () => {
  const added = day(4, '2026-12-20', [river('TRANCURA', [lap()]), river('Liucura', [lap()])], 'tarde');
  const merged = form.mergeIntoDay({ ...DAYS[0], notes: 'mañana' }, added);
  assert.equal(merged.id, 3);
  assert.equal(merged.notes, 'mañana\ntarde');
  assert.deepEqual(merged.rivers.map((r) => [r.name, r.laps.length]), [['Trancura ', 2], ['Liucura', 1]]);
  assert.equal(DAYS[0].rivers[0].laps.length, 1, 'the original day must not change');
});

test('a day that would exceed the database limits is not merged', () => {
  const huge = day(5, '2026-12-20', [river('Fuy', [lap({ note: 'ñ'.repeat(31_000) })])]);
  assert.equal(form.mergeIntoDay(DAYS[0], huge), null);
  assert.equal(form.mergeIntoDay({ ...DAYS[0], notes: 'a'.repeat(3000) }, day(6, '2026-12-20', [], 'b'.repeat(1001))), null);
});

test('sections toggle in river order and Todo means all three', () => {
  assert.equal(form.togglePreset('Medio', 'Alto'), 'Alto-Medio');
  assert.equal(form.togglePreset('Alto-Medio', 'Alto'), 'Medio');
  assert.equal(form.togglePreset('Las Leonas', 'Bajo'), 'Bajo');
  assert.equal(form.togglePreset('', 'Todo'), 'Alto-Medio-Bajo');
  assert.equal(form.togglePreset('Todo', 'Todo'), '');
  assert.equal(form.isPresetActive('Todo', 'Medio'), true);
  assert.equal(form.isPresetActive('Medio-Alto Bío', 'Medio'), false);
});

test('choosing a section brings its known pins and distance', () => {
  const pins = { start: { lat: -39.2, lng: -71.7 }, end: { lat: -39.25, lng: -71.8 } };
  const days = [day(1, '2026-01-01', [river('Fuy', [lap({ sectionLocations: { Alto: pins } })])])];
  const next = form.withSection(lap({ section: '', km: 0 }), 'Alto', days, 'fuy');
  assert.deepEqual(next.sectionLocations, { Alto: pins });
  assert.ok(next.km > 9 && next.km < 11);
  assert.equal(form.withSection(lap({ km: 3 }), 'Bajo', days, 'fuy').km, 3);
  assert.deepEqual(form.customSections(DAYS, 'río fuy'), ['Las Leonas']);
});

test('time steps land on multiples of ten and stay in range', () => {
  assert.deepEqual(form.stepTime({ hours: 1, minutes: 20 }, 1), { hours: 1, minutes: 30 });
  assert.deepEqual(form.stepTime({ hours: 0, minutes: 55 }, 1), { hours: 1, minutes: 0 });
  assert.deepEqual(form.stepTime({ hours: 1, minutes: 5 }, -1), { hours: 1, minutes: 0 });
  assert.deepEqual(form.stepTime({ hours: 0, minutes: 0 }, -1), { hours: 0, minutes: 0 });
  assert.deepEqual(form.stepTime({ hours: 48, minutes: 0 }, 1), { hours: 48, minutes: 0 });
});

test('small rivers keep their decimals and the slider has room', () => {
  assert.equal(form.roundFlow(0.5944), 0.594);
  assert.equal(form.roundFlow(13.42), 13.4);
  assert.equal(form.roundFlow(133.6), 134);
  assert.equal(form.flowScale([], null), 20);
  assert.equal(form.flowScale([72], 300), 400);
  assert.equal(form.flowScale([1500], null), 3000);
});

test('the summary counts laps on the river and finds what was unlocked', () => {
  const added = day(4, '2026-12-23', [river('trancura', [lap({ km: 90, flow: 80 })])]);
  const summary = summarize(DAYS, [added, ...DAYS], added);
  assert.equal(summary.lapNumber, 4);
  assert.equal(summary.flow, 80);
  assert.equal(summary.minutes, 80);
  assert.ok(summary.unlocked.some((a) => a.category === 'distance' && a.target === 100));
  assert.ok(summary.next && !summary.next.unlocked);
});

// Niveles del Trancura: medio desde 70, alto desde 75, crecida desde 80.
const MARKS = { thrMedio: 70, thrAlto: 75, thrCrecida: 80 };
const levelOf = (f) => (f === undefined ? undefined : f >= 80 ? 'crecida' : f >= 75 ? 'alto' : f >= 70 ? 'medio' : 'bajo');
const KEY = form.flowKey('09414001-3', '2026-12-23');

test('the station fills the water and never overrides yours', () => {
  const filled = form.fillFlow(form.nextLap(), KEY, 72.34, levelOf);
  assert.deepEqual([filled.flow, filled.waterLevel, filled.flowFrom], [72.3, 'medio', KEY]);
  assert.equal(form.fillFlow(filled, KEY, 90, levelOf), filled, 'a value already logged stays');
  const mine = form.withFlow(filled, 77, levelOf);
  assert.deepEqual([mine.flow, mine.waterLevel], [77, 'alto']);
  assert.equal(form.fillFlow(mine, form.flowKey('x', '2026-12-22'), 5, levelOf), mine);
  const cleared = form.withFlow(filled, undefined, levelOf);
  assert.equal(form.fillFlow(cleared, KEY, 72, levelOf).flow, undefined, 'clearing it is also a choice');
  assert.equal(form.fillFlow(form.forgetFlow(mine), KEY, 72.34, levelOf).flow, 72.3);
});

test('a run saved before its flow arrives is marked, and only then', () => {
  const unanswered = form.awaitFlow(form.nextLap(), true);
  assert.equal(unanswered.flowPending, '2026-12-23');
  assert.equal(form.awaitFlow(unanswered, true), unanswered, 'nothing to change keeps the same lap');
  const answered = form.awaitFlow(form.fillFlow(unanswered, KEY, 72, levelOf), false);
  assert.deepEqual([answered.flow, answered.flowPending], [72, undefined]);
  assert.equal(form.awaitFlow(unanswered, false).flowPending, undefined, 'the station has no reading');
  // Escribirlo o borrarlo es tu decisión: no queda nada pendiente.
  for (const flow of [77, undefined]) {
    assert.equal(form.awaitFlow(form.withFlow(unanswered, flow, levelOf), true).flowPending, undefined);
  }
  assert.equal(form.anotherLap(unanswered).flowPending, '2026-12-23', 'same river, same day');
  assert.equal(form.nextLap(unanswered).flowPending, undefined, 'another day starts clean');
});

test('editing a day only fills what was left waiting', () => {
  const [waiting, mine, blank] = form.formFromDay(day(1, '2026-12-22', [
    river('Trancura', [lap({ flowPending: '2026-12-22' }), lap({ flow: 60 }), lap()]),
  ])).rivers[0].laps;
  assert.deepEqual([waiting, mine, blank].map(form.isAppFlow), [true, false, false]);
  // Lo que puso la app en esta edición sigue a la fecha si la cambias.
  assert.equal(form.isAppFlow(form.awaitFlow(form.fillFlow(waiting, KEY, 72, levelOf), false)), true);
});

test('changing the date removes the reading of the other day', () => {
  const filled = form.fillFlow(form.nextLap(), KEY, 72, levelOf);
  const other = form.fillFlow(filled, form.flowKey('09414001-3', '2026-12-20'), null, levelOf);
  assert.deepEqual([other.flow, other.waterLevel, other.flowFrom], [undefined, undefined, undefined]);
  const blank = form.nextLap();
  assert.equal(form.fillFlow(blank, KEY, null, levelOf), blank, 'nothing to change keeps the same lap');
});

test('a level chosen by hand is respected', () => {
  const high = form.withLevel(form.nextLap(), 'alto');
  assert.equal(form.fillFlow(high, KEY, 72, levelOf).waterLevel, 'alto');
  assert.equal(form.withFlow({ ...high, flow: 72 }, 60, levelOf).waterLevel, 'alto');
  assert.equal(form.withLevel(high, 'alto').waterLevel, undefined);
  // Al editar, un nivel que calzaba con el caudal lo sigue acompañando.
  const saved = form.formFromDay(DAYS[0]).rivers[0].laps[0];
  assert.equal(form.withFlow(saved, 85, levelOf).waterLevel, 'crecida');
  const uncalibrated = form.withFlow(saved, 85, () => undefined);
  assert.deepEqual([uncalibrated.flow, uncalibrated.waterLevel], [85, 'medio']);
});

test('another lap keeps the water, and nothing internal is saved', () => {
  const first = { ...form.fillFlow(form.nextLap(lap()), KEY, 72, levelOf), stars: 5 };
  const second = form.anotherLap(first);
  assert.deepEqual([second.flow, second.waterLevel, second.section, second.stars], [72, 'medio', 'Alto', 0]);
  assert.notEqual(second.uid, first.uid);
  const saved = form.dayFromForm({ date: '2026-12-23', notes: '', rivers: [{ uid: 'r', name: 'Trancura', country: 'CL', laps: [first, second] }] }, 1);
  assert.deepEqual(Object.keys(saved.rivers[0].laps[1]).filter((k) => /uid|From|By/.test(k)), []);
});

test('changing the river keeps your stars and brings that river setup', () => {
  const known = form.knownRivers(DAYS);
  const current = { ...form.riverFromHistory({ name: 'Trancura', country: 'CL' }, known) };
  current.laps = [{ ...current.laps[0], stars: 5, note: 'épica', flow: 72, flowFrom: KEY }];
  const changed = form.changeRiver(current, form.riverFromHistory({ name: 'Fuy', country: 'CL' }, known));
  assert.deepEqual([changed.uid, changed.name, changed.laps[0].section], [current.uid, 'Fuy', 'Las Leonas']);
  assert.deepEqual([changed.laps[0].stars, changed.laps[0].note, changed.laps[0].flow], [5, 'épica', undefined]);
});

test('logging from a river page joins the draft instead of replacing it', () => {
  const known = form.knownRivers(DAYS);
  const pick = (name, station) => form.riverFromHistory({ name, country: 'CL', station }, known);
  const one = form.withRiver(form.blankForm('2026-12-23'), pick('Trancura'));
  assert.deepEqual(one.rivers.map((r) => r.name), ['Trancura']);
  const two = form.withRiver(one, pick('Fuy'));
  assert.deepEqual(two.rivers.map((r) => r.name), ['Trancura', 'Fuy']);
  const again = form.withRiver(two, pick('río fuy', '10100002-8'));
  assert.equal(again.rivers.length, 2);
  assert.equal(again.rivers[1].station, '10100002-8');
});

test('each level takes a quarter of the slider, right above its button', () => {
  const stops = form.flowStops(300, MARKS);
  assert.deepEqual([0, MARKS.thrMedio, MARKS.thrAlto, MARKS.thrCrecida, 300].map((f) => form.flowPosition(stops, f)), [0, 0.25, 0.5, 0.75, 1]);
  assert.equal(form.flowPosition(stops, 9000), 1);
  for (const flow of [12, 70.4, 73.8, 79, 250]) assert.equal(form.flowAt(stops, form.flowPosition(stops, flow)), flow);
  assert.deepEqual([0, 1].map((x) => form.flowAt(stops, x)), [0, 300]);
});

test('a river without thresholds gets an even slider', () => {
  for (const marks of [null, undefined, { thrMedio: null, thrAlto: null, thrCrecida: null }]) assert.deepEqual(form.flowStops(20, marks), [0, 20]);
  assert.equal(form.flowPosition([0, 20], 5), 0.25);
  assert.equal(form.flowAt([0, 20], 0.3333), 6.7);
  assert.equal(form.flowAt([0, 3000], 0.3333), 1000);
});

test('the tank rises with the water and never overflows', () => {
  const stops = form.flowStops(300, MARKS);
  const fills = [0, 40, 70, 75, 80, 100, 500].map((f) => form.tankFill(f, undefined, stops));
  assert.deepEqual(fills, [...fills].sort((a, b) => a - b));
  assert.equal(fills.at(-1), 1);
  assert.ok(form.tankFill(undefined, 'alto', stops) > form.tankFill(undefined, 'medio', stops));
});

test('runs are ordered by flow, and by eye level only when some lack a number', () => {
  const { waterAmount } = load('lib/water.ts');
  const order = (laps) => {
    const amount = waterAmount(laps);
    return laps.filter((l) => amount(l) !== null).sort((a, b) => amount(b) - amount(a)).map((l) => l.flow ?? l.waterLevel);
  };
  // Un río extranjero no tiene niveles: antes quedaba fuera del historial de agua.
  assert.deepEqual(order([{ flow: 3.28 }, { flow: 12 }, {}, { flow: 4.33 }]), [12, 4.33, 3.28]);
  assert.deepEqual(order([{ flow: 60, waterLevel: 'medio' }, { flow: 90 }, { flow: 20, waterLevel: 'bajo' }]), [90, 60, 20]);
  assert.deepEqual(order([{ waterLevel: 'medio' }, { flow: 90 }, { flow: 80, waterLevel: 'alto' }, { waterLevel: 'crecida' }]), ['crecida', 80, 'medio']);
  assert.deepEqual(order([{}, { flow: 0 }]), []);
});

test('numbers accept comma or dot and survive half-typed text', () => {
  const cases = { '2,5': 2.5, '2.5': 2.5, '2,': 2, '1.234,5': 1234.5, ' 72 ': 72, '0': 0 };
  for (const [text, value] of Object.entries(cases)) assert.equal(form.parseNumber(text), value, text);
  for (const text of ['', ',', '-3', 'abc']) assert.equal(form.parseNumber(text), undefined, text);
});

test('typed time is normalized and stays inside the database limits', () => {
  assert.deepEqual(form.cleanTime(0, 90), { hours: 1, minutes: 30 });
  assert.deepEqual(form.cleanTime(60, 0), { hours: 48, minutes: 0 });
  const saved = form.dayFromForm({ date: '2026-12-23', notes: '', rivers: [
    { uid: 'a', name: 'Fuy', country: 'CL', laps: [{ ...form.nextLap(), hours: 1, minutes: 75 }] },
    { uid: 'b', name: ' ', country: 'CL', laps: [form.nextLap()] },
  ] }, 1);
  assert.deepEqual(saved.rivers.map((r) => r.name), ['Fuy'], 'a river left unpicked is not saved');
  assert.deepEqual([saved.rivers[0].laps[0].hours, saved.rivers[0].laps[0].minutes], [2, 15]);
});

test('"like last time" only while section, class and km are the same', () => {
  const last = form.knownRivers(DAYS).find((r) => r.name === 'Trancura').lastLap;
  const fresh = form.nextLap(last);
  assert.ok(form.sameSetup(fresh, last));
  assert.ok(form.sameSetup({ ...fresh, stars: 5, flow: 80 }, last));
  assert.ok(!form.sameSetup({ ...fresh, difficulty: 'V' }, last));
  assert.ok(!form.sameSetup({ ...fresh, section: 'Bajo' }, last));
});
