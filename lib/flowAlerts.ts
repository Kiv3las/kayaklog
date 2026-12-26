import { useSyncExternalStore } from 'react';
import { getCalendars } from 'expo-localization';
import i18n from './i18n';
import { hasPermission, pushToken, requestPermission } from './notifications';
import { loadAlerts, saveAlerts } from './storage';
import { supabase } from './supabase';

// Avisos de caudal: marcas un río y un nivel, y el servidor te manda una
// notificación cuando el río llega ahí (supabase/functions/flow-alerts). El
// teléfono guarda una copia, para verlos sin señal y mandar después lo que
// cambiaste sin conexión.

export interface FlowAlert {
  station: string;           // código de la estación
  river: string;             // nombre con que llega la notificación
  direction: 'up' | 'down';  // suba a / baje a
  flow: number;              // m³/s
  // Cuándo se vio al río ya en ese nivel; el servidor espera a que salga de ahí y
  // vuelva. Solo importa hasta mandarlo.
  metAt?: string | null;
}

export interface SavedAlerts {
  alerts: FlowAlert[];
  unsent: string[];          // estaciones con un cambio que el servidor no tiene
  registered: boolean;       // el servidor ya sabe a qué teléfono mandar
}

interface State extends SavedAlerts {
  allowed: boolean;          // el teléfono deja mostrar notificaciones
  syncing: boolean;
}

const NONE: State = { alerts: [], unsent: [], registered: false, allowed: true, syncing: false };

let userId: string | null = null;
let accountVersion = 0;
let device: string | null = null; // con qué datos se registró en este arranque
let state = NONE;
const listeners = new Set<() => void>();

function publish(change: Partial<State>) {
  state = { ...state, ...change };
  for (const notify of listeners) notify();
}

function keep(change: Partial<SavedAlerts>) {
  publish(change);
  const { alerts, unsent, registered } = state;
  if (userId) void saveAlerts({ alerts, unsent, registered }, userId);
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
export const useFlowAlerts = () => useSyncExternalStore(subscribe, () => state);

// Abre los avisos de una cuenta; null al cerrar sesión.
export async function openAlerts(id: string | null): Promise<void> {
  if (id !== userId) {
    const version = ++accountVersion;
    userId = id;
    device = null;
    asking = null;
    publish(NONE);
    const saved = id && await loadAlerts(id);
    if (version !== accountVersion) return;
    if (saved) publish({ ...saved, registered: false });
  }
  await syncAlerts();
}

// De a una: dos a la vez podrían cruzarse y deshacer un cambio.
let turn: Promise<void> = Promise.resolve();
export function syncAlerts(): Promise<void> {
  turn = turn.then(() => publish({ syncing: true })).then(sync).catch(() => {}).then(() => publish({ syncing: false }));
  return turn;
}

async function sync() {
  const user = userId;
  if (!user) return;
  const version = accountVersion;
  const hadAlerts = state.alerts.length > 0;
  if (hadAlerts) {
    const allowed = await hasPermission();
    if (version !== accountVersion) return;
    publish({ allowed });
  }

  for (const station of state.unsent) {
    const alert = state.alerts.find((a) => a.station === station);
    const { error } = alert
      ? await supabase.from('flow_alerts').upsert({
        user_id: user, station_code: station, river_name: alert.river,
        direction: alert.direction, flow: alert.flow, met_at: alert.metAt ?? null,
      })
      : await supabase.from('flow_alerts').delete().eq('user_id', user).eq('station_code', station);
    if (version !== accountVersion) return;
    if (error?.code) continue; // el servidor no aceptó este; los demás siguen
    if (error) return;         // sin señal: se manda al volver a la app
    // Si lo cambiaste mientras viajaba, sigue pendiente.
    if (state.alerts.find((a) => a.station === station) === alert) {
      keep({ unsent: state.unsent.filter((s) => s !== station) });
    }
  }

  const { data, error } = await supabase.from('flow_alerts')
    .select('station_code,river_name,direction,flow').eq('user_id', user).order('created_at');
  if (error || version !== accountVersion) return;
  const pending = (station: string) => state.unsent.includes(station);
  keep({
    alerts: [
      ...data.filter((r) => !pending(r.station_code))
        .map((r) => ({ station: r.station_code, river: r.river_name, direction: r.direction, flow: Number(r.flow) })),
      ...state.alerts.filter((a) => pending(a.station)),
    ],
  });
  if (!state.alerts.length) return;
  // También pueden llegar avisos de otro dispositivo en la primera consulta.
  if (!hadAlerts) {
    const allowed = await hasPermission();
    if (version !== accountVersion) return;
    publish({ allowed });
  }
  if (state.allowed) await register(version);
}

// La dirección de este teléfono la da Apple, que sin señal no contesta ni para decir
// que no. Se la espera poco y una sola vez, para no frenar los demás cambios; si
// llega después, se registra entonces.
const WAIT_MS = 10_000;
let asking: Promise<string> | null = null;
let late = false;

function phoneToken(): Promise<string | null> {
  if (!asking) {
    const request = pushToken();
    asking = request;
    late = false;
    request.then(
      () => { if (late && asking === request) void syncAlerts(); },
      () => { if (asking === request) asking = null; },
    );
  }
  if (late) return Promise.race([asking, null]);
  let timer: ReturnType<typeof setTimeout>;
  const tooLong = new Promise<null>((done) => { timer = setTimeout(() => { late = true; done(null); }, WAIT_MS); });
  return Promise.race([asking, tooLong]).finally(() => clearTimeout(timer));
}

// Le dice al servidor a qué teléfono mandar, y en qué idioma y zona horaria. Basta
// una vez por arranque mientras eso no cambie.
async function register(version: number) {
  const language = i18n.language.startsWith('en') ? 'en' : 'es';
  const time_zone = getCalendars()[0]?.timeZone ?? 'America/Santiago';
  const now = `${language} ${time_zone}`;
  if (device === now) return;
  const token = await phoneToken();
  if (!token || version !== accountVersion) return;
  const { error } = await supabase.rpc('register_push_device', { token, language, time_zone });
  if (error || version !== accountVersion) return;
  device = now;
  keep({ registered: true });
}

function change(station: string, alerts: FlowAlert[]) {
  keep({ alerts, unsent: [...state.unsent.filter((s) => s !== station), station] });
}
const except = (station: string) => state.alerts.filter((a) => a.station !== station);

export async function saveAlert(alert: FlowAlert): Promise<void> {
  if (!userId) return;
  const version = accountVersion;
  change(alert.station, [...except(alert.station), alert]);
  // El permiso se pide recién aquí, cuando se entiende para qué es. Mientras lo
  // piensas, la tarjeta no debe decir que falta conexión.
  publish({ syncing: true });
  const allowed = await requestPermission().catch(() => false);
  if (version !== accountVersion) return;
  publish({ allowed });
  await syncAlerts();
}

export function removeAlert(station: string): Promise<void> {
  if (!userId) return Promise.resolve();
  change(station, except(station));
  return syncAlerts();
}

export const isMet = ({ direction, flow }: Pick<FlowAlert, 'direction' | 'flow'>, now: number) =>
  (direction === 'up' ? now >= flow : now <= flow);

interface Thresholds { thrMedio: number | null; thrAlto: number | null; thrCrecida: number | null }

// Nivel con que parte un aviso nuevo: el próximo umbral del río o, si no tiene,
// la mitad más de lo que lleva ahora, en un número redondo (30, 250 o 0,5).
export function suggestLevel({ thrMedio, thrAlto, thrCrecida }: Thresholds, now: number | null): number | undefined {
  const marks = [thrMedio, thrAlto, thrCrecida].filter((n) => n !== null);
  if (now === null) return marks[0];
  const step = 10 ** Math.floor(Math.log10(now * 1.5)) / 2;
  return marks.find((mark) => mark > now) ?? marks.at(-1)
    ?? (Number((Math.round((now * 1.5) / step) * step).toPrecision(2)) || undefined);
}
