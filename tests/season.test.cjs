const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

// Con las fechas reales de la app: aquí lo que se prueba es el calendario.
const words = {
  'days.short': ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
  'months.short': ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'],
  'months.long': ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
};
const cache = new Map();
// Lo que no está arriba vuelve como "clave(a=1,b=2)", para ver con qué se armó.
const say = (k, o) => words[k] ?? (o ? `${k}(${Object.entries(o).map(([name, value]) => `${name}=${value}`).join(',')})` : k);
const load = (file) => loadTs(file, {
  'lib/i18n': { default: { t: say, language: 'es' } },
  'lib/flows': { flowChangePct: () => null, flowTrend: () => 'flat' },
}, cache);
const { daysIn, periodEnd, periodLabel, periodOf, previousRange, shiftPeriod } = load('lib/period.ts');
const { bucketsOf, daysNote, formatMetric, raceOf, recapOf, shortMetric, topRivers } = load('lib/season.ts');
const { computeTotals } = load('lib/achievements.ts');
const { shadeOf } = load('lib/dayShades.ts');

const lap = (over = {}) => ({ km: 5, hours: 1, minutes: 0, stars: 3, note: '', difficulty: 'III', ...over });
let id = 0;
const day = (date, rivers) => ({ id: ++id, date, notes: '', rivers });
const river = (name, laps = [lap()], country = 'CL') => ({ name, country, laps });

test('a period starts on its first day and moves across years', () => {
  assert.deepEqual(periodOf('week', '2026-12-27'), { type: 'week', start: '2026-12-21' });
  assert.deepEqual(periodOf('month', '2026-12-23'), { type: 'month', start: '2026-12-01' });
  assert.equal(shiftPeriod(periodOf('month', '2026-12-23'), 1).start, '2027-01-01');
  assert.equal(shiftPeriod(periodOf('month', '2026-01-05'), -1).start, '2025-12-01');
  assert.equal(shiftPeriod(periodOf('year', '2026-06-01'), -1).start, '2025-01-01');
  assert.equal(periodEnd(periodOf('month', '2028-02-10')), '2028-02-29');
  assert.equal(periodEnd(periodOf('week', '2026-12-31')), '2027-01-03');
  assert.equal(periodLabel(periodOf('month', '2026-12-23')), 'Diciembre 2026');
});

test('a month keeps its first and last day and nothing else', () => {
  const days = ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01'].map((d) => day(d, [river('Fuy')]));
  assert.deepEqual(daysIn(days, periodOf('month', '2026-12-10')).map((d) => d.date), ['2026-12-01', '2026-12-31']);
});

test('a year has twelve months, and the weeks of a month never leave it', () => {
  const days = [day('2026-10-20', [river('Trancura')]), day('2026-12-22', [river('Trancura', [lap(), lap()])]), day('2026-12-23', [river('Fuy')])];
  const months = bucketsOf(days, periodOf('year', '2026-12-23'));
  assert.equal(months.length, 12);
  assert.deepEqual(months.map((m) => m.stats.days), [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 2]);
  assert.equal(months[11].stats.laps, 3);
  const weeks = bucketsOf(days, periodOf('month', '2026-12-23'));
  assert.deepEqual([weeks[0].from, weeks[0].to, weeks.at(-1).to], ['2026-12-01', '2026-12-06', '2026-12-31']);
  assert.equal(weeks.reduce((sum, w) => sum + w.stats.days, 0), 2);
  assert.deepEqual(bucketsOf(days, periodOf('week', '2026-12-23')).map((d) => d.stats.laps), [0, 2, 1, 0, 0, 0, 0]);
});

test('a period under way is compared up to the same point', () => {
  assert.deepEqual(previousRange(periodOf('month', '2026-12-23'), '2026-12-23'),
    { period: { type: 'month', start: '2026-11-01' }, from: '2026-11-01', to: '2026-11-23', partial: true });
  assert.equal(previousRange(periodOf('year', '2026-12-23'), '2026-12-23').to, '2025-12-23');
  assert.equal(previousRange(periodOf('week', '2026-12-23'), '2026-12-23').to, '2026-12-16');
  assert.equal(previousRange(periodOf('week', '2026-12-27'), '2026-12-27').partial, false, 'on its last day it is complete');
  assert.equal(previousRange(periodOf('month', '2026-10-10'), '2026-12-23').to, '2026-09-30');
});

test('a date logged twice is still one day on the river', () => {
  const days = [day('2026-12-24', [river('Fuy')]), day('2026-12-24', [river('Trancura')]), day('2026-12-25', [river('Fuy')])];
  const months = bucketsOf(days, periodOf('year', '2026-12-25'));
  assert.deepEqual([months[11].stats.days, months[11].stats.laps], [2, 3]);
  assert.deepEqual([computeTotals(days).days, computeTotals(days).bestMonthDays, computeTotals([]).bestMonthDays], [2, 2, 0]);
});

test('the days are compared in words with the period before', () => {
  const days = ['2025-03-01', '2025-12-25', '2025-12-26', '2026-01-10', '2026-11-20', '2026-12-05', '2026-12-06'].map((d) => day(d, [river('Fuy')]));
  const change = (type, iso, today = '2026-12-25') => daysNote(days, periodOf(type, iso), today);
  assert.deepEqual(change('year', '2026-12-25'), { diff: 2, text: 'stats.change.more(n=2,when=stats.whenSoFar.year(name=2025))' });
  assert.deepEqual(change('year', '2026-12-25', '2026-12-31'), { diff: 1, text: 'stats.change.more(n=1,when=stats.when.year(name=2025))' });
  assert.deepEqual(change('month', '2026-12-25'), { diff: 1, text: 'stats.change.more(n=1,when=stats.whenSoFar.month(name=noviembre))' });
  assert.equal(change('month', '2026-02-01').text, 'stats.change.fewer(n=1,when=stats.when.month(name=enero))');
  assert.match(change('week', '2026-12-08').text, /^stats\.change\.fewer\(n=2,when=stats\.when\.week\b/);
  assert.equal(change('month', '2026-07-01').text, 'stats.change.same(n=0,when=stats.when.month(name=junio))');
  // Sin registros anteriores no hay comparación: va el último día.
  assert.deepEqual(change('year', '2025-06-01'), { diff: 0, text: 'stats.lastDay(date=26 Dic)' });
  assert.deepEqual(change('month', '2024-06-01'), { diff: 0, text: '' });
});

test('the race counts the days reached on each date of both years', () => {
  const days = ['2025-01-02', '2025-01-02', '2025-06-15', '2025-12-31', '2026-01-01', '2026-01-02', '2026-06-14'].map((d) => day(d, [river('Fuy')]));
  const race = raceOf(days, periodOf('year', '2026-06-20'), '2026-06-20');
  const at = (date) => { const { now, before } = race.find((d) => d.date === date); return [now, before]; };
  assert.equal(race.length, 365);
  assert.deepEqual([at('2026-01-01'), at('2026-01-02'), at('2026-06-14'), at('2026-06-15'), at('2026-06-20')], [[1, 0], [2, 1], [3, 1], [3, 2], [3, 2]]);
  assert.deepEqual([at('2026-06-21'), at('2026-12-31')], [[null, 2], [null, 3]], 'what is still to come has no count');
  assert.equal(raceOf(days, periodOf('year', '2025-01-01'), '2026-06-20'), null);
});

test('with a goal there is a race even if last year is empty, once you paddle', () => {
  const days = [day('2026-02-03', [river('Fuy')])];
  const race = raceOf(days, periodOf('year', '2026-06-20'), '2026-06-20', 20);
  assert.deepEqual([race[33].now, race[364].before], [1, 0]);
  assert.equal(raceOf(days, periodOf('year', '2026-06-20'), '2026-06-20'), null);
  assert.equal(raceOf([], periodOf('year', '2026-06-20'), '2026-06-20', 20), null);
});

test('the race keeps february 29 of either year', () => {
  const days = ['2027-03-01', '2028-02-29', '2028-03-01', '2029-03-01'].map((d) => day(d, [river('Fuy')]));
  const leap = raceOf(days, periodOf('year', '2028-06-01'), '2029-12-31');
  assert.equal(leap.length, 366);
  assert.deepEqual([leap[59].date, leap[59].now, leap[60].now, leap[60].before], ['2028-02-29', 1, 2, 1]);
  const after = raceOf(days, periodOf('year', '2029-06-01'), '2029-12-31');
  assert.deepEqual([after[58].before, after[59].date, after[59].before], [0, '2029-03-01', 2]);
});

test('a day gets more color the closer it is to the highest', () => {
  assert.deepEqual([1, 2, 3, 6].map((v) => shadeOf(v, 6)), [0, 0, 1, 2]);
  assert.deepEqual([shadeOf(1, 1), shadeOf(0, 5), shadeOf(0, 0)], [2, 0, 0]);
});

test('rivers are ranked by runs, even without kilometers', () => {
  const none = { km: 0 };
  const days = [day('2026-12-01', [river('Fuy', [lap(none)]), river('Trancura', [lap(none), lap(none)])]), day('2026-12-02', [river('río trancura', [lap(none)])])];
  assert.deepEqual(topRivers(days).map((r) => [r.name, r.laps]), [['Trancura', 3], ['Fuy', 1]]);
});

test('the recap picks the highest water, the best run and the new rivers', () => {
  const days = [
    day('2026-10-20', [river('Trancura', [lap({ flow: 177, waterLevel: 'crecida', stars: 5 })])]),
    day('2026-12-22', [river('Trancura', [lap({ flow: 72, stars: 5, note: 'épica', difficulty: 'IV' })]), river('Fuy', [lap({ stars: 4 })])]),
  ];
  const year = recapOf(days, periodOf('year', '2026-12-23'));
  assert.deepEqual([year.high.flow, year.high.date, year.high.level], [177, '2026-10-20', 'crecida']);
  assert.equal(year.best.note, 'épica', 'between equals, the one with a comment');
  assert.deepEqual([year.hardest, year.newRivers, year.stats.rivers], ['IV', 0, 2]);
  const december = recapOf(days, periodOf('month', '2026-12-23'));
  assert.deepEqual([december.high.flow, december.high.readings, year.high.readings, december.newRivers], [72, 1, 2, 1]);
  const october = recapOf(days, periodOf('month', '2026-10-20'));
  assert.equal(october.best, null, 'a single run has nothing to compete with');
  const empty = recapOf(days, periodOf('month', '2026-03-01'));
  assert.deepEqual([empty.stats.days, empty.high, empty.best, empty.rivers], [0, null, null, []]);
});

test('numbers fit where they are shown', () => {
  assert.deepEqual([70, 599, 1297, 18580].map((m) => formatMetric('timeMinutes', m, 'es')), ['1h 10m', '9h 59m', '22h', '310h']);
  assert.equal(formatMetric('km', 12.34, 'es'), '12,3');
  assert.deepEqual([shortMetric('timeMinutes', 40, 'es'), shortMetric('timeMinutes', 70, 'es'), shortMetric('timeMinutes', 300, 'es'), shortMetric('timeMinutes', 725, 'es'), shortMetric('km', 12.4, 'es'), shortMetric('km', 5.2, 'es'), shortMetric('days', 0, 'es')],
    ['40m', '1,2h', '5h', '12h', '12', '5,2', '']);
});
