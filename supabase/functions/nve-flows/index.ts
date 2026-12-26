// Supabase Edge Function: nve-flows
//
// NVE entrega los caudales de Noruega con una clave gratis por cliente. Dentro
// de la app cualquiera podría sacarla y gastar su cuota, así que vive aquí como
// secreto (NVE_API_KEY) y el teléfono le pregunta a esta función.
//
// Deploy:  supabase functions deploy nve-flows
// (verify_jwt queda encendido: comprueba la firma del token que mira hasSession.)
import { fetchNveFlows, hasSession, parseQuery } from './nve.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });
  if (!hasSession(req)) return Response.json({ error: 'Sign in first' }, { status: 401 });
  const key = Deno.env.get('NVE_API_KEY');
  if (!key) return Response.json({ error: 'NVE_API_KEY is not set' }, { status: 503 });
  const query = parseQuery(await req.json().catch(() => null));
  if (!query) return Response.json({ error: 'Invalid query' }, { status: 400 });
  try {
    return Response.json(await fetchNveFlows(query, key));
  } catch (err) {
    console.error('[nve-flows]', err instanceof Error ? err.message : String(err));
    return Response.json({ error: 'NVE did not answer' }, { status: 502 });
  }
});
