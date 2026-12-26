import { timingSafeEqual } from 'node:crypto';

// El gateway valida el JWT, que también puede ser la clave pública de la app.
// Solo las tareas de este proyecto reciben además la clave privada del cron.
export function rejectNonCron(req: Request): Response | null {
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });
  const secret = Deno.env.get('KAYAKLOG_CRON_SECRET');
  const supplied = req.headers.get('x-kayaklog-cron');
  const encoder = new TextEncoder();
  if (!secret || !supplied || !/^[a-f0-9]{64}$/.test(secret) || !/^[a-f0-9]{64}$/.test(supplied)
    || !timingSafeEqual(encoder.encode(supplied), encoder.encode(secret))) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  return null;
}
