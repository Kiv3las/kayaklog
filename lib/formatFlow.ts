import { flowChangePct, flowTrend } from './flows';

export const FLOW_TIME_ZONE = 'America/Santiago';

const spanish = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 });
const english = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });

export function formatFlowValue(value: number, language: string): string {
  return (language.startsWith('es') ? spanish : english).format(value);
}

// En Estados Unidos los ríos se conversan en pies cúbicos por segundo. Tres
// cifras, como los publica el USGS.
export function toCfs(flow: number): number {
  return Number((flow / 0.028316846592).toPrecision(3));
}

export function changeLabel(t: (key: any, options?: any) => string, latest: number, dayAgo: number | null | undefined): string | null {
  if (dayAgo == null) return null;
  const pct = flowChangePct(latest, dayAgo);
  if (pct === null) return null;
  if (flowTrend(latest, dayAgo) === 'flat') return t('flows.trendFlat');
  return t('flows.change24h', { pct: pct > 0 ? `+${pct}` : `${pct}` });
}
