const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const i18n = { default: { t: (key, { name }) => `${key} ${name}` } };
const {
  searchWorld, worldStation, stationsOfRiver, stationsInRegion, timeZoneOf, toFlowStation,
} = loadTs('lib/world/catalog.ts', { 'lib/i18n': i18n });
const catalog = require('../lib/world/catalog.json');

test('every network contributes well-formed stations with unique ids', () => {
  const total = Object.values(catalog.stations).reduce((n, rows) => n + rows.length, 0);
  assert.ok(total > 10_000, `only ${total} stations`);
  for (const [source, rows] of Object.entries(catalog.stations)) {
    assert.ok(rows.length > 0, `${source} is empty`);
    assert.equal(new Set(rows.map((r) => r.split('|')[0])).size, rows.length, `${source} repeats ids`);
    for (const row of rows) {
      const [id, river, , lat, lng, extra] = row.split('|');
      assert.ok(id && river && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && extra === undefined, `${source}: ${row}`);
      assert.doesNotMatch(row, /&#|undefined|\bnull\b/, `${source}: ${row}`);
    }
  }
});

test('search finds rivers without accents, by place, state and foreign name', () => {
  const first = (q) => searchWorld(q)[0];
  assert.equal(first('gauley').country, 'US');
  assert.match(first('gauley').river, /Gauley/);
  assert.equal(first('soca').river, 'Soča');
  assert.equal(first('SOČA').country, 'SI');
  assert.equal(first('durance').country, 'FR');
  assert.match(first('durance embrun').place, /Embrun/);
  assert.equal(first('rin').river, 'Rhein');
  assert.match(first('gauley west virginia').place, /WV$/);
  assert.ok(searchWorld('salza austria').every((s) => s.country === 'AT'));
});

test('Norwegian rivers are found the way paddlers write them', () => {
  const river = (q) => { const [s] = searchWorld(q); return `${s?.country} ${s?.river}`; };
  assert.equal(river('Sjoa'), 'NO Sjoa');
  assert.equal(river('raundalselva'), 'NO Raundalselvi');
  assert.equal(river('Strandaelva'), 'NO Strandaelvi');
  assert.equal(river('Jori'), 'NO Jora');
  assert.equal(river('rosten'), 'NO Vorma-Lågen');
  assert.ok(searchWorld('noruega', 100).every((s) => s.country === 'NO'));
  // Los noruegos de los logros quedan unidos a su estación (el Glomåga no tiene).
  for (const name of ['Rauma', 'Sogndal', 'Sjoa', 'Raundalselva', 'Driva']) assert.ok(stationsOfRiver(name, 'NO').length > 0, name);
});

test('rivers with that name come before places that only mention it', () => {
  const results = searchWorld('colorado', 10);
  assert.ok(results.every((s) => /^Colorado/.test(s.river)), results.map((s) => s.river).join(', '));
});

test('short, empty and unknown searches return nothing', () => {
  for (const q of ['', ' ', 'a', 'zzzzqqq', '()']) assert.deepEqual(searchWorld(q), []);
});

test('a saved code opens its station and unknown codes do not', () => {
  const gauley = searchWorld('gauley')[0];
  assert.deepEqual(worldStation(gauley.code), gauley);
  assert.equal(worldStation('usgs:000'), null);
  assert.equal(worldStation('09414001-3'), null);
  assert.equal(worldStation('constructor:1'), null);
});

test('stations of a logged river stay in its country, nearest first', () => {
  const drau = stationsOfRiver('Drau', 'AT');
  assert.ok(drau.length > 1 && drau.every((s) => s.country === 'AT'));
  const last = drau.at(-1);
  assert.equal(stationsOfRiver('drau', 'AT', last)[0].code, last.code);
  assert.deepEqual(stationsOfRiver('Drau', 'CL'), []);
  assert.deepEqual(stationsOfRiver('', 'US'), []);
});

test('basin-only networks never present the basin as the river', () => {
  const swedish = searchWorld('dalalven')[0];
  assert.equal(swedish.basin, 'Dalälven');
  assert.notEqual(swedish.river, 'Dalälven');
  const station = toFlowStation(swedish);
  assert.equal(station.name, 'flows.basin Dalälven');
  assert.equal(station.thrMedio, null);
});

test('countries can be searched in Spanish and English', () => {
  for (const [query, country] of [['soca slovenia', 'SI'], ['soca eslovenia', 'SI'], ['spey scotland', 'GB'], ['ter cataluña', 'ES'], ['inn switzerland', 'CH']]) {
    const results = searchWorld(query);
    assert.ok(results.length > 0 && results.every((s) => s.country === country), query);
  }
});

test('US stations use the local time of their state', () => {
  assert.equal(timeZoneOf(searchWorld('gauley west virginia')[0]), 'America/New_York');
  assert.equal(timeZoneOf(searchWorld('colorado river arizona')[0]), 'America/Phoenix');
  assert.equal(timeZoneOf(searchWorld('deschutes oregon')[0]), 'America/Los_Angeles');
  assert.equal(timeZoneOf(searchWorld('soca')[0]), 'Europe/Ljubljana');
});

test('a map shows a spread of stations from afar and every one up close', () => {
  const europe = stationsInRegion({ latitude: 50, longitude: 10, latitudeDelta: 25, longitudeDelta: 40 });
  assert.ok(europe.length > 20 && europe.length <= 70, `${europe.length}`);
  assert.ok(new Set(europe.map((s) => s.country)).size > 5);
  const bovec = stationsInRegion({ latitude: 46.34, longitude: 13.58, latitudeDelta: 0.1, longitudeDelta: 0.1 });
  assert.ok(bovec.some((s) => s.river === 'Soča') && bovec.some((s) => s.river === 'Koritnica'));
  assert.deepEqual(stationsInRegion({ latitude: -39, longitude: -71, latitudeDelta: 4, longitudeDelta: 4 }), []);
});

test('dragging the map keeps the stations that were already showing', () => {
  const codes = (latitude, longitude) =>
    stationsInRegion({ latitude, longitude, latitudeDelta: 12, longitudeDelta: 14 }).map((s) => s.code);
  const before = codes(46, 2);
  const after = new Set(codes(46.5, 1.5));
  const kept = before.filter((code) => after.has(code)).length;
  assert.ok(kept >= before.length * 0.8, `${kept} of ${before.length}`);
});

test('Norwegian stations are named after their river, not after its basin', async () => {
  const { norwegianName } = await import('../scripts/build-river-catalog.mjs');
  const name = (id, station, hierarchy) => norwegianName(id, station, hierarchy).join(' | ');
  assert.equal(name('2.595.0', 'Faukstad', 'Sjoa/Vorma-Lågen/Glommavassdraget'), 'Sjoa | Faukstad ~Glomma');
  assert.equal(name('103.3.0', 'Rauma v/Stuguflåten', 'Rauma'), 'Rauma | Stuguflåten');
  assert.equal(name('62.117.0', 'Raundalselva ved Voll', 'Raundalselvi/Vossovassdraget'), 'Raundalselvi | Voll ~Vosso');
  assert.equal(name('62.5.0', 'Bulken (Vangsvatnet)', 'Vossovassdraget'), 'Vosso | Bulken (Vangsvatnet)');
  assert.equal(name('6.38.0', 'Akerselva v/Elvebakken', 'Nordmarkvassdraget'), 'Akerselva | Elvebakken ~Nordmark');
  assert.equal(name('12.70.0', 'Etna', 'Randselva/Drammensvassdraget'), 'Etna | ~Drammen');
  assert.equal(name('150.1.0', 'Sørra', 'Alsten og Tjøtta'), 'Sørra | ');
  assert.equal(name('9.9.0', 'Nuevo', 'Glommavassdraget'), 'Nuevo | ~Glomma');
});
