import { supabase } from '../supabase';

// Noruega (NVE) es la única red que pide una clave. La guarda nuestro servidor
// (supabase/functions/nve-flows) y el teléfono le pregunta a él.
//
// La cuota es por clave, o sea una para toda la app: las estaciones que se piden
// a la vez (el mapa, los favoritos) viajan en una sola consulta.

type Point = [ms: number, flow: number];
interface Waiting {
  id: string;
  from: number;
  to: number;
  resolve: (points: Point[]) => void;
  reject: (err: unknown) => void;
}

const TOGETHER_MS = 30;
const MAX_STATIONS = 40; // el mismo tope que en el servidor
const HOUR = 3600_000;

let waiting: Waiting[] = [];

async function send(group: Waiting[]) {
  try {
    const { data, error } = await supabase.functions.invoke('nve-flows', {
      body: {
        stations: [...new Set(group.map((w) => w.id))],
        from: Math.min(...group.map((w) => w.from)),
        to: Math.max(...group.map((w) => w.to)),
      },
    });
    if (error) throw error;
    for (const w of group) w.resolve(data[w.id] ?? []);
  } catch (err) {
    for (const w of group) w.reject(err);
  }
}

function sendAll() {
  // Solo van juntas las del mismo rango: un día de agosto y las últimas horas
  // harían pedir meses enteros.
  const groups = new Map<string, Waiting[]>();
  for (const w of waiting) {
    const range = `${Math.round(w.from / HOUR)}|${Math.round(w.to / HOUR)}`;
    groups.set(range, [...(groups.get(range) ?? []), w]);
  }
  waiting = [];
  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i += MAX_STATIONS) void send(group.slice(i, i + MAX_STATIONS));
  }
}

export function loadNve(id: string, from: number, to: number): Promise<Point[]> {
  return new Promise((resolve, reject) => {
    if (waiting.length === 0) setTimeout(sendAll, TOGETHER_MS);
    waiting.push({ id, from, to, resolve, reject });
  });
}
