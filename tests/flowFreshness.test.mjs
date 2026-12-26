import assert from 'node:assert/strict';
import test from 'node:test';
import i18next from 'i18next';
import es from '../lib/locales/es.ts';
import en from '../lib/locales/en.ts';
import { flowReadingLabel, hourlyReadingsInRange, isFlowStale, timeAgoLabel } from '../lib/flowFreshness.ts';

const now = Date.parse('2026-11-02T14:00:00Z');
const instance = i18next.createInstance();
await instance.init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: 'es',
  interpolation: { escapeValue: false },
});

test('hourly readings remain current until more than six hours old', () => {
  assert.equal(isFlowStale('2026-11-02T13:00:00Z', now), false);
  assert.equal(isFlowStale('2026-11-02T08:00:00Z', now), false);
  assert.equal(isFlowStale('2026-11-02T07:59:59Z', now), true);
});

test('the five-day outage is shown as an old measurement in both languages', () => {
  const iso = '2026-10-28T14:00:00Z';
  assert.equal(isFlowStale(iso, now), true);
  assert.equal(
    flowReadingLabel(instance.getFixedT('es'), iso, now),
    'Sin actualización · última lectura hace 5 días',
  );
  assert.equal(
    flowReadingLabel(instance.getFixedT('en'), iso, now),
    'Not updated · last reading 5 days ago',
  );
});

test('refreshing the display preserves measurement age until a new reading arrives', () => {
  const t = instance.getFixedT('es');
  const cached = '2026-10-28T14:00:00Z';
  assert.match(flowReadingLabel(t, cached, now + 86400_000), /hace 6 días$/);
  assert.equal(flowReadingLabel(t, '2026-11-02T13:00:00Z', now), 'hace 1 hora');
});

test('invalid dates cannot silently appear as current', () => {
  const t = instance.getFixedT('es');
  assert.equal(isFlowStale('invalid', now), true);
  assert.equal(flowReadingLabel(t, 'invalid', now), 'Sin actualización · última lectura sin fecha conocida');
  assert.equal(timeAgoLabel(t, '2026-11-02T14:01:00Z', now), 'recién');
});

test('Baker stays in the seven-day history after four days offline, then ages out', () => {
  const baker = [{ ts: '2026-11-26T17:00:00-03:00', flow: 404.73, isSample: false }];
  const today = Date.parse('2026-11-30T13:45:00-03:00');
  assert.deepEqual(hourlyReadingsInRange(baker, '24h', today), []);
  assert.deepEqual(hourlyReadingsInRange(baker, '7d', today), baker);
  assert.deepEqual(hourlyReadingsInRange(baker, '7d', today + 4 * 86400_000), []);
  assert.deepEqual(hourlyReadingsInRange([], '7d', today), []);
});

test('hourly history includes both time boundaries and excludes future and invalid readings', () => {
  for (const [range, days] of [['24h', 1], ['7d', 7]]) {
    const start = now - days * 86400_000;
    const rows = [start - 1, start, now, now + 1].map((ts) => ({
      ts: new Date(ts).toISOString(), flow: 0, isSample: false,
    }));
    rows.push({ ts: 'invalid', flow: 5, isSample: false });
    assert.deepEqual(hourlyReadingsInRange(rows, range, now), rows.slice(1, 3));
    assert.deepEqual(hourlyReadingsInRange(rows, range, now + 1), rows.slice(2, 4));
  }
});
