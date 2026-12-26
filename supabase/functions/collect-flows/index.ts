// collect-flows-hourly llama esta función cada hora al minuto 5. El tablero y
// el historial usan la hora original de la observación para calcular su edad.
import { rejectNonCron } from '../_shared/cron.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { fetchCaudalReadings } from './caudal.ts';
import { fetchChileWaterLevelsReadings } from './chilewaterlevels.ts';

interface Reading { station_code: string; ts: string; flow: number }
const HOUR = 3_600_000;

Deno.serve(async (req) => {
  const rejected = rejectNonCron(req);
  if (rejected) return rejected;
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const { data: stations, error } = await supabase.from('flow_stations')
      .select('code,lat,lng').eq('active', true).order('sort_order');
    if (error) throw error;
    if (!stations?.length) throw new Error('Catálogo de estaciones vacío');
    const codes = stations.map(station => String(station.code));
    const active = new Set(codes);
    const sources = [
      { name: 'Caudal App', request: fetchCaudalReadings(stations) },
      { name: 'Chile Water Levels', request: fetchChileWaterLevelsReadings(codes) },
    ];
    const responses = await Promise.allSettled(sources.map(source => source.request));
    const now = Date.now();
    const latest = new Map<string, Reading>();
    const providers = responses.map((response, index) => {
      const name = sources[index].name;
      if (response.status === 'rejected') return { name, accepted: 0, error: String(response.reason) };
      let accepted = 0;
      for (const reading of response.value) {
        const time = Date.parse(reading.ts);
        if (!active.has(reading.station_code) || !Number.isFinite(time) || time > now || time < now - 24 * HOUR ||
            !Number.isFinite(reading.flow) || reading.flow < 0) continue;
        accepted++;
        const previous = latest.get(reading.station_code);
        if (!previous || time > Date.parse(previous.ts)) {
          latest.set(reading.station_code, { ...reading, ts: new Date(time).toISOString() });
        }
      }
      return { name, accepted };
    });
    const rows = [...latest.values()].map(reading => ({ ...reading, is_sample: false }));
    if (rows.length) {
      const { error: writeError } = await supabase.from('flow_readings')
        .upsert(rows, { onConflict: 'station_code,ts', ignoreDuplicates: true });
      if (writeError) throw writeError;

      // Una observación que llega tarde puede coincidir con una fila del colector anterior.
      // Solo los datos de ejemplo pueden reemplazarse, incluso si dos corridas se solapan.
      const timestamps = [...new Set(rows.map(row => row.ts))];
      const { data: samples, error: sampleError } = await supabase.from('flow_readings')
        .select('station_code,ts').eq('is_sample', true).in('ts', timestamps);
      if (sampleError) throw sampleError;
      for (const sample of samples ?? []) {
        const measured = latest.get(sample.station_code);
        if (!measured || Date.parse(measured.ts) !== Date.parse(sample.ts)) continue;
        const { error: updateError } = await supabase.from('flow_readings')
          .update({ flow: measured.flow, is_sample: false })
          .eq('station_code', sample.station_code).eq('ts', sample.ts).eq('is_sample', true);
        if (updateError) throw updateError;
      }
    }
    const fresh = rows.filter(r => now - Date.parse(r.ts) <= 6 * HOUR).length;
    const result = { collected: rows.length, fresh, missing: codes.filter(code => !latest.has(code)), providers };
    console.log('[collect-flows]', JSON.stringify(result));
    return Response.json(result, { status: fresh ? 200 : 503 });
  } catch (err) {
    const message = err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err);
    console.error('[collect-flows]', message);
    return Response.json({ error: message }, { status: 500 });
  }
});
