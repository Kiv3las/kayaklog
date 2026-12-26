// El texto de los avisos y su envío por el servicio de Expo:
// https://docs.expo.dev/push-notifications/sending-notifications/

// Fila de take_flow_alerts: un aviso para un teléfono.
export interface Due {
  user_id: string;
  station_code: string;
  river_name: string;
  direction: 'up' | 'down';
  level: number;      // el que marcaste
  flow: number;       // el que lleva el río
  ts: string;
  token: string;
  language: string;
  time_zone: string;
}

export interface Ticket { status: 'ok' | 'error'; id?: string; details?: { error?: string } }

// Los mensajes de Expo pueden incluir el token del teléfono. Para diagnosticar
// fallos de entrega basta el código conocido o el estado HTTP.
const EXPO_ERRORS = new Set([
  'DeviceNotRegistered', 'InvalidCredentials', 'MessageTooBig', 'MessageRateExceeded', 'MismatchSenderId',
]);
export function deliveryError(ticket: Ticket): string {
  const code = ticket.details?.error;
  return code && EXPO_ERRORS.has(code) ? code : 'Error de entrega';
}

export class ExpoRequestError extends Error {
  constructor(status?: number) {
    super(status ? `Expo respondió HTTP ${status}` : 'Expo no respondió');
  }
}

const EXPO = 'https://exp.host/--/api/v2/push';
const MAX_MESSAGES = 100;
const WAITS_MS = [1000, 4000];     // esperas antes de reintentar
const EXPIRES_S = 6 * 3600;        // un caudal de ayer ya no sirve de aviso

const TEXT = {
  es: {
    title: (river: string, up: boolean, flow: string) => `${river} ${up ? 'subió' : 'bajó'} a ${flow} m³/s`,
    body: (level: string, time: string) => `Llegó al nivel que marcaste, ${level} m³/s. Hora del dato: ${time}.`,
  },
  en: {
    title: (river: string, up: boolean, flow: string) => `${river} is ${up ? 'up' : 'down'} to ${flow} m³/s`,
    body: (level: string, time: string) => `It reached the level you set, ${level} m³/s. Measured at ${time}.`,
  },
};

// "18:05" en la hora del teléfono.
function clock(at: Date, timeZone: string): string {
  const format = (zone: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(at);
  try { return format(timeZone); } catch { return format('America/Santiago'); }
}

export function toMessage(due: Due, now = new Date()) {
  const text = due.language === 'en' ? TEXT.en : TEXT.es;
  // Los mismos números que muestra la app (lib/formatFlow.ts).
  const number = new Intl.NumberFormat(due.language === 'en' ? 'en-US' : 'es-CL', { maximumFractionDigits: 3 });
  // De noche entra callado: queda en la pantalla, pero no suena ni la enciende.
  const hour = Number(clock(now, due.time_zone).slice(0, 2));
  const night = hour >= 22 || hour < 7;
  return {
    to: due.token,
    title: text.title(due.river_name, due.direction === 'up', number.format(due.flow)),
    body: text.body(number.format(due.level), clock(new Date(due.ts), due.time_zone)),
    data: { station: due.station_code },
    // Un aviso nuevo del mismo río reemplaza al anterior.
    collapseId: due.station_code,
    channelId: 'flow-alerts',
    ttl: EXPIRES_S,
    ...(night ? { interruptionLevel: 'passive' } : { sound: 'default', priority: 'high' }),
  };
}

async function post(path: string, body: unknown): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${EXPO}/${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (res?.ok) return (await res.json()).data;
    // Solo vale insistir si Expo está caído, saturado o no respondió.
    const passing = !res || res.status === 429 || res.status >= 500;
    if (!passing || attempt >= WAITS_MS.length) {
      throw new ExpoRequestError(res?.status);
    }
    await new Promise((done) => setTimeout(done, WAITS_MS[attempt]));
  }
}

// Un recibo por mensaje, en el mismo orden; null si Expo no lo recibió.
export async function send(messages: ReturnType<typeof toMessage>[]): Promise<(Ticket | null)[]> {
  const tickets: (Ticket | null)[] = [];
  for (let i = 0; i < messages.length; i += MAX_MESSAGES) {
    const group = messages.slice(i, i + MAX_MESSAGES);
    try {
      const answer: Ticket[] = await post('send', group);
      tickets.push(...group.map((_, at) => answer[at] ?? null));
    } catch (err) {
      console.error('[flow-alerts]', err instanceof ExpoRequestError ? err.message : 'Respuesta de Expo inválida');
      tickets.push(...group.map(() => null));
    }
  }
  return tickets;
}

// Qué pasó después con cada envío. Lo que Apple todavía no responde, no viene.
export function fetchReceipts(ids: string[]): Promise<Record<string, Ticket>> {
  return post('getReceipts', { ids });
}
