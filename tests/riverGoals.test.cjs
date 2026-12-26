const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const cache = new Map();
const stubs = {
  'lib/i18n': { default: { t: (key) => key, language: 'es' } },
  'lib/supabase': { supabase: {} },
  '@react-native-async-storage/async-storage': { default: {} },
};
const { RIVER_GOALS, progressPerGoal, searchGoals, goalCountries } = loadTs('lib/riverGoals.ts', stubs, cache);
const { computeAchievements } = loadTs('lib/achievements.ts', stubs, cache);
const { countryByCode } = loadTs('lib/countries.ts', stubs, cache);
const { summarize } = loadTs('lib/celebration.ts', stubs, cache);

const lap = { km: 0, hours: 1, minutes: 0, stars: 3, difficulty: 'III' };
let id = 0;
const day = (name, country = 'CL', laps = 1) => ({
  id: ++id, date: `2026-01-${String((id % 27) + 1).padStart(2, '0')}`, stars: 3,
  rivers: [{ name, country, laps: Array(laps).fill(lap) }],
});
const won = (days) => progressPerGoal(days).flatMap((p, i) => (p.runs ? [`${RIVER_GOALS[i].name}/${RIVER_GOALS[i].country}`] : []));

test('every river goal has a real country and appears once', () => {
  assert.equal(new Set(RIVER_GOALS.map((g) => g.key)).size, RIVER_GOALS.length);
  for (const g of RIVER_GOALS) assert.ok(countryByCode[g.country], `${g.name}: ${g.country}`);
});

test('the Chilean rivers are there and can be found without accents', () => {
  for (const name of ['Volcan', 'yeso', 'Nevados', 'Palguin', 'fuy', 'Puesco', 'Tomatita', 'Newen', 'Puelo', 'futaleufu']) {
    const [first] = searchGoals(name, 6);
    assert.equal(first?.country, 'CL', name);
  }
  assert.deepEqual(searchGoals('ba', 3).map((g) => g.name).slice(0, 2), ['Baker', 'Bashkaus']);
  assert.deepEqual(searchGoals('dirty toilet', 3).map((g) => g.name), ['Carhuello']);
  assert.deepEqual(searchGoals('Río ', 3), []);
  assert.deepEqual(searchGoals('zzz', 3), []);
});

test('logging a river earns its own badge and no other', () => {
  for (const g of RIVER_GOALS) {
    assert.deepEqual(won([day(g.name, g.country)]), [`${g.name}/${g.country}`]);
  }
});

test('sections and spellings of a river count, other countries do not', () => {
  assert.deepEqual(won([day('Río Volcán'), day('Alto Yeso'), day('Biobío'), day('Río Fui')]).sort(),
    ['Bío Bío/CL', 'Fuy/CL', 'Volcán/CL', 'Yeso/CL']);
  assert.deepEqual(won([day('Colorado (Maipo)')]), ['Colorado/CL']);
  assert.deepEqual(won([day('Upper Colorado River', 'US')]), ['Colorado/US']);
  assert.deepEqual(won([day('Volcán', 'EC')]), []);
  assert.deepEqual(won([day('Volcancito')]), []);
});

test('legendary rivers keep unlocking the loose way they always did', () => {
  assert.deepEqual(won([day('Futa')]), ['Futaleufú/CL']);
  assert.deepEqual(won([day('Zambezi', 'ZW')]), ['Zambezi/ZM']);
  assert.deepEqual(won([day('Upper Cherry Creek', 'US')]), ['Upper Cherry/US']);
});

test('runs add up across spellings and point to the river you logged most', () => {
  const at = RIVER_GOALS.findIndex((g) => g.name === 'Fuy');
  const mine = progressPerGoal([day('Fuy'), day('Alto Fuy', 'CL', 3), day('Alto Fuy', 'CL', 2)])[at];
  assert.deepEqual(mine, { runs: 6, river: { name: 'Alto Fuy', country: 'CL' } });
});

test('countries where you have paddled come first, with their count', () => {
  const { countries, sections, unlockedCount, total } = computeAchievements([day('Verzasca', 'CH'), day('Fuy'), day('Yeso')]);
  assert.deepEqual(countries.slice(0, 2).map((c) => [c.code, c.done]), [['CL', 2], ['CH', 1]]);
  assert.equal(countries.reduce((n, c) => n + c.total, 0), RIVER_GOALS.length);
  assert.equal(sections.rivers.filter((a) => a.unlocked).length, 3);
  assert.equal(total, RIVER_GOALS.length + sections.yearly.length + sections.allTime.length);
  assert.ok(unlockedCount >= 3);
  assert.deepEqual(goalCountries([]), []);
  // Sin bajadas parte en el primer país de la lista, que es Chile.
  assert.equal(computeAchievements([]).countries[0].code, 'CL');
});

test('saving a run on a new river reports the badge and the country count', () => {
  const before = [day('Fuy')];
  const added = day('Yeso');
  const { unlocked, countries } = summarize(before, [...before, added], added);
  assert.ok(unlocked.some((a) => a.name === 'Yeso' && a.country === 'CL'));
  assert.deepEqual([countries[0].code, countries[0].done], ['CL', 2]);
  const again = day('Yeso');
  assert.ok(!summarize([...before, added], [...before, added, again], again).unlocked.some((a) => a.name === 'Yeso'));
});

test('ten years of paddling are scored quickly', () => {
  const many = Array.from({ length: 1500 }, (_, i) => day(`Río ${i % 120}`, i % 2 ? 'CL' : 'US'));
  // Tiempo de procesador y no de reloj, que con el computador ocupado cuenta la espera.
  const start = process.cpuUsage();
  progressPerGoal(many);
  const { user, system } = process.cpuUsage(start);
  assert.ok((user + system) / 1000 < 60);
});

test('a run logged from a station counts for the badge of its river', () => {
  const { stationsOfRiver } = loadTs('lib/world/catalog.ts', stubs, cache);
  const { riverOfStation } = loadTs('lib/riverStation.ts', stubs, cache);
  for (const g of RIVER_GOALS.filter((r) => r.country !== 'CL')) {
    for (const s of stationsOfRiver(g.name, g.country)) {
      const { name, country } = riverOfStation({ code: s.code, riverName: s.river }, []);
      assert.deepEqual(won([day(name, country)]), [`${g.name}/${g.country}`], s.code);
    }
  }
});
