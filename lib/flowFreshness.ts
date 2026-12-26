import type { FlowReading } from './flows';

// El colector corre cada hora. Tras seis horas sin lectura ya no mostramos
// el dato como caudal actual, aunque siga siendo útil como última medición.
export const FLOW_STALE_AFTER_MS = 6 * 3600_000;

type Translate = (key: any, options?: any) => string;

export function hourlyReadingsInRange(readings: FlowReading[], range: '24h' | '7d', now: number): FlowReading[] {
  const since = now - (range === '24h' ? 1 : 7) * 86400_000;
  return readings.filter((reading) => {
    const ts = Date.parse(reading.ts);
    return ts >= since && ts <= now;
  });
}

export function isFlowStale(iso: string, now = Date.now()): boolean {
  const timestamp = new Date(iso).getTime();
  return !Number.isFinite(timestamp) || now - timestamp > FLOW_STALE_AFTER_MS;
}

// Compartido por tarjetas y mapa: la antigüedad siempre usa la hora real
// de la medición, nunca la hora de descarga o de lectura de la caché.
export function timeAgoLabel(t: Translate, iso: string, now = Date.now()): string {
  const timestamp = new Date(iso).getTime();
  if (!Number.isFinite(timestamp)) return t('flows.unknownReadingTime');
  const mins = Math.max(0, Math.round((now - timestamp) / 60000));
  if (mins < 1) return t('flows.justNow');
  const time =
    mins < 60 ? t('flows.minutes', { count: mins })
    : mins < 48 * 60 ? t('flows.hours', { count: Math.round(mins / 60) })
    : t('flows.days', { count: Math.round(mins / 1440) });
  return t('flows.updatedAgo', { time });
}

export function flowReadingLabel(t: Translate, iso: string, now = Date.now()): string {
  const ago = timeAgoLabel(t, iso, now);
  return isFlowStale(iso, now) ? t('flows.staleReading', { ago }) : ago;
}
