// Supabase Edge Function: flow-alerts
//
// El cron flow-alerts-hourly la llama cada hora, después del colector de la DGA.
// Compara el caudal de cada río marcado con el nivel elegido y manda la
// notificación. Qué avisos tocan lo decide la base (supabase/flow_alerts.sql).
//
// Deploy:  supabase functions deploy flow-alerts
// Con el secreto NVE_API_KEY también revisa los ríos de Noruega.
import { rejectNonCron } from '../_shared/cron.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SOURCES, fetchReadings, parseCode } from '../_shared/sources.ts';
import { fetchNveFlows } from '../nve-flows/nve.ts';
import { deliveryError, ExpoRequestError, fetchReceipts, send, toMessage, type Due, type Ticket } from './push.ts';

const AT_ONCE = 8;
const ASK_FOR_MS = 60_000;          // Supabase corta la función a los 150 s
const LOOK_BACK_MS = 6 * 3600_000;

SOURCES.nve.load = async (id, from, to) => {
  const key = Deno.env.get('NVE_API_KEY');
  if (!key) throw new Error('Falta NVE_API_KEY');
  return (await fetchNveFlows({ stations: [id], from, to }, key))[id] ?? [];
};

// Ni los textos de error de la base ni las respuestas de terceros se copian
// a los registros: pueden contener identificadores de cuentas o de teléfonos.
function reason(err: unknown): string {
  if (err instanceof ExpoRequestError) return err.message;
  if (err instanceof Error && /^(?:NVE respondió )?HTTP \d{3}$/.test(err.message)) return err.message;
  const code = (err as { code?: unknown })?.code;
  return typeof code === 'string' && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : 'Error de consulta';
}

// Última lectura de cada estación de otros países. La red que no responde queda
// para la próxima hora.
async function latestAbroad(codes: string[]): Promise<{ code: string; flow: number; ts: string }[]> {
  const until = Date.now() + ASK_FOR_MS;
  const queue = [...codes];
  const found: { code: string; flow: number; ts: string }[] = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let code = queue.shift(); code && Date.now() < until; code = queue.shift()) {
      try {
        const last = (await fetchReadings(code, Date.now() - LOOK_BACK_MS)).at(-1);
        if (last) found.push({ code, flow: last.flow, ts: last.ts });
      } catch (err) {
        console.warn('[flow-alerts]', parseCode(code)?.source ?? 'Estación inválida', reason(err));
      }
    }
  }));
  return found;
}

Deno.serve(async (req) => {
  const rejected = rejectNonCron(req);
  if (rejected) return rejected;
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    // supabase-js no lanza sus errores: los entrega.
    const must = async <T>(request: PromiseLike<{ data: T; error: unknown }>): Promise<T> => {
      const { data, error } = await request;
      if (error) throw error;
      return data;
    };
    const forget = (token: string) => must(db.from('push_devices').delete().eq('token', token));

    const abroad: string[] | null = await must(db.rpc('start_flow_alert_check'));
    if (!abroad) return Response.json({ skipped: 'checked less than 10 minutes ago' });

    // Cómo les fue a los envíos de la hora pasada. Una falla aquí no detiene los
    // avisos de ahora.
    try {
      const waiting: { token: string; ticket: string }[] = await must(
        db.from('push_devices').select('token,ticket').not('ticket', 'is', null).limit(1000)) ?? [];
      const receipts: Record<string, Ticket> = waiting.length ? await fetchReceipts(waiting.map((d) => d.ticket)) : {};
      for (const { token, ticket } of waiting) {
        const receipt = receipts[ticket];
        if (!receipt) continue;
        if (receipt.status === 'error') console.error('[flow-alerts] No llegó:', deliveryError(receipt));
        if (receipt.details?.error === 'DeviceNotRegistered') await forget(token);
        else await must(db.from('push_devices').update({ ticket: null }).eq('token', token));
      }
    } catch (err) {
      console.error('[flow-alerts] Recibos:', reason(err));
    }

    const readings = await latestAbroad(abroad);
    const due: Due[] = await must(db.rpc('take_flow_alerts', { readings })) ?? [];
    const tickets = await send(due.map((d) => toMessage(d)));

    // met_at pertenece al aviso, no a cada teléfono. Solo se reintenta si
    // Expo no aceptó el envío en ninguno de los teléfonos de esa cuenta.
    const key = (d: Due) => `${d.user_id} ${d.station_code}`;
    const missed = new Map(due.map((d) => [key(d), d]));
    let sent = 0;
    for (const [i, ticket] of tickets.entries()) {
      if (!ticket) continue;
      if (ticket.status === 'ok' && typeof ticket.id === 'string' && ticket.id) {
        sent++;
        missed.delete(key(due[i]));
        await must(db.from('push_devices').update({ ticket: ticket.id }).eq('token', due[i].token));
      } else if (ticket.details?.error === 'DeviceNotRegistered') await forget(due[i].token);
      else console.error('[flow-alerts] No salió:', deliveryError(ticket));
    }
    for (const { user_id, station_code } of missed.values()) {
      await must(db.from('flow_alerts').update({ met_at: null }).eq('user_id', user_id).eq('station_code', station_code));
    }

    const result = { abroad: abroad.length, answered: readings.length, sent, missed: missed.size };
    console.log('[flow-alerts]', JSON.stringify(result));
    return Response.json(result);
  } catch (err) {
    console.error('[flow-alerts]', reason(err));
    return Response.json({ error: 'Could not check the flow alerts' }, { status: 500 });
  }
});
