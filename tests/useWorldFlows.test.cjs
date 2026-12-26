const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers/loadTs.cjs');

// Lo justo de React para llamar al hook como lo haría una pantalla: cada
// llamada es un dibujo nuevo con las estaciones que están a la vista.
function screen(answer) {
  const cells = [];
  let at = 0;
  const asked = [];
  const react = {
    useState(first) {
      const cell = (cells[at++] ??= { value: first });
      return [cell.value, (next) => { cell.value = typeof next === 'function' ? next(cell.value) : next; }];
    },
    useRef(first) { return (cells[at++] ??= { current: first }); },
    useCallback(fn) { return (cells[at++] ??= fn); },
    useEffect(run, deps) {
      const known = cells[at++];
      if (known?.every((d, i) => d === deps[i])) return;
      cells[at - 1] = deps;
      run();
    },
  };
  const { useWorldFlows } = loadTs('lib/useWorldFlows.ts', {
    react,
    'lib/worldFlows': {
      cachedWorldCurrent: async () => null,
      worldCurrent: async (code) => { asked.push(code); return answer(code); },
    },
  });
  return { asked, show: (...codes) => { at = 0; return useWorldFlows(codes); } };
}
const settled = () => new Promise((resolve) => { setImmediate(resolve); });
const down = () => { throw new Error('sin red'); };

test('a network that is down is not asked over and over while its station stays on screen', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T15:00:00Z') });
  const { asked, show } = screen(down);
  for (let i = 0; i < 5; i++) {
    show('nve:2.595.0');
    await settled();
    show(); // la lista se redibuja y por un instante no ve nada
    await settled();
  }
  assert.deepEqual(asked, ['nve:2.595.0']);
  assert.equal(show('nve:2.595.0').flows['nve:2.595.0'].loading, false);

  t.mock.timers.tick(60_000);
  show();
  show('nve:2.595.0');
  await settled();
  assert.equal(asked.length, 2, 'a minute later it gets another chance');
});

test('refreshing asks again at once, even right after a failure', async () => {
  let up = false;
  const { asked, show } = screen(() => (up ? { latest: { flow: 12 } } : down()));
  const { reload } = show('usgs:03192000');
  await settled();
  up = true;
  await reload();
  assert.equal(asked.length, 2);
  assert.equal(show('usgs:03192000').flows['usgs:03192000'].item.latest.flow, 12);
});

test('a station that answered is not asked again when it comes back into view', async () => {
  const { asked, show } = screen(() => ({ latest: { flow: 3 } }));
  show('bafu:2605');
  await settled();
  show();
  show('bafu:2605', 'bafu:2215');
  await settled();
  assert.deepEqual(asked, ['bafu:2605', 'bafu:2215']);
});
