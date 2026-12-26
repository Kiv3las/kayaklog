#!/usr/bin/env node
// Comprueba en vivo cada red de supabase/functions/_shared/sources.ts con estaciones al azar del
// catálogo: cuántas responden, con qué antigüedad y qué caudal.
//
//   node scripts/check-river-sources.mjs [cantidad por red] [red…]
//
// La app le pregunta por Noruega a nuestro servidor; aquí se le pregunta directo
// a NVE, con la clave en la variable NVE_API_KEY. Sin ella, se salta.
import { readFile } from 'node:fs/promises';
import { SOURCES, fetchReadings } from '../supabase/functions/_shared/sources.ts';
import { fetchNveFlows } from '../supabase/functions/nve-flows/nve.ts';

const nveKey = process.env.NVE_API_KEY;
SOURCES.nve.load = async (id, from, to) => (await fetchNveFlows({ stations: [id], from, to }, nveKey))[id] ?? [];

const [count = '3', ...only] = process.argv.slice(2);
const { stations } = JSON.parse(await readFile(new URL('../lib/world/catalog.json', import.meta.url), 'utf8'));
const now = Date.now();
let broken = 0;

await Promise.all(Object.keys(SOURCES).filter((s) => !only.length || only.includes(s)).map(async (source) => {
  if (source === 'nve' && !nveKey) { console.log('nve se salta: falta NVE_API_KEY'); return; }
  const rows = [...stations[source]].sort(() => Math.random() - 0.5).slice(0, Number(count));
  const lines = await Promise.all(rows.map(async (row) => {
    const [id, river, place] = row.split('|');
    const start = Date.now();
    try {
      const list = await fetchReadings(`${source}:${id}`, now - SOURCES[source].history * 86_400_000 - 3600_000, now);
      const last = list.at(-1);
      const age = last ? `${((now - Date.parse(last.ts)) / 3600_000).toFixed(1)} h` : 'sin datos';
      return { ok: !!last, text: `  ${river} · ${place}: ${last?.flow ?? '–'} m³/s, ${age}, ${list.length} lecturas, ${((Date.now() - start) / 1000).toFixed(1)} s` };
    } catch (err) {
      return { ok: false, text: `  ${river} · ${place}: ERROR ${err.message}` };
    }
  }));
  const good = lines.filter((l) => l.ok).length;
  if (good === 0) broken++;
  console.log(`${source} ${good}/${lines.length}\n${lines.map((l) => l.text).join('\n')}`);
}));
if (broken) { console.error(`${broken} redes sin ninguna respuesta`); process.exitCode = 1; }
