// Días civiles en la hora local de un río, sin importar dónde esté el teléfono.

const formats = new Map<string, Intl.DateTimeFormat>();

// Diferencia con UTC, en ms, que tiene una zona horaria en un instante.
function zoneOffset(ms: number, timeZone: string): number {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    });
    formats.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  // Algunos motores escriben la medianoche como 24.
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute);
  return local - Math.floor(ms / 60_000) * 60_000;
}

export function dayIn(ms: number, timeZone: string): string {
  return new Date(ms + zoneOffset(ms, timeZone)).toISOString().slice(0, 10);
}

// Instante en que empieza un día (YYYY-MM-DD) en esa zona.
export function startOfDayIn(day: string, timeZone: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  return utc - zoneOffset(utc - zoneOffset(utc, timeZone), timeZone);
}
