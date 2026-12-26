const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

const { riverKey, foldText, cleanRiverName, preferredName } = loadTs('lib/riverNames.ts');

test('spellings of one river share a key', () => {
  const spellings = ['Trancura', 'trancura', 'Trancura ', ' TRANCURA', 'Río Trancura', 'rio  trancura', 'Trancura River'];
  assert.deepEqual(new Set(spellings.map((s) => riverKey(s, 'CL'))), new Set(['trancura|CL']));
  assert.equal(riverKey('Futaleufú', 'CL'), riverKey('futaleufu', 'CL'));
  assert.equal(riverKey('San Pedro (Lago Riñihue)', 'CL'), riverKey('san pedro lago rinihue', 'CL'));
});

test('different rivers keep different keys', () => {
  assert.notEqual(riverKey('Blanco', 'CL'), riverKey('Blanco', 'AR'));
  assert.notEqual(riverKey('Trancura', 'CL'), riverKey('Trancura Alto', 'CL'));
  assert.notEqual(riverKey('Little White Salmon', 'US'), riverKey('White Salmon', 'US'));
});

test('a name that is only the generic word is not emptied', () => {
  assert.equal(riverKey('Río', 'CL'), 'rio|CL');
  assert.equal(riverKey('River', 'US'), 'river|US');
  assert.equal(riverKey('Rio Grande', 'US'), 'grande|US');
});

test('foreign letters fold for search and other alphabets survive', () => {
  assert.equal(foldText('Nysa Kłodzka'), 'nysa klodzka');
  assert.equal(foldText('Soča'), 'soca');
  assert.equal(foldText('Weiße Elster'), 'weisse elster');
  assert.equal(foldText("L'Aber Wrac'h"), 'l aber wrac h');
  assert.notEqual(riverKey('Чуя', 'RU'), riverKey('Катунь', 'RU'));
});

test('Norwegian rivers share a key whatever the dialect of their ending', () => {
  const same = ['Raundalselva', 'Raundalselvi', 'raundalselv', 'Raundal'].map((n) => riverKey(n, 'NO'));
  assert.equal(new Set(same).size, 1, same.join(' '));
  assert.equal(riverKey('Sogndalselvi', 'NO'), riverKey('Sogndal', 'NO'));
  // Nombres donde "elva" no es "río".
  for (const name of ['Selva', 'Huelva', 'Loelva']) assert.equal(riverKey(name, 'ES'), `${name.toLowerCase()}|ES`);
});

test('names are cleaned and shown in their most used spelling', () => {
  assert.equal(cleanRiverName('  Río   Claro '), 'Río Claro');
  assert.equal(preferredName(new Map([['trancura', 1], ['Trancura', 3]])), 'Trancura');
  assert.equal(preferredName(new Map([['Fuy', 1], ['fuy', 1]])), 'Fuy');
});
