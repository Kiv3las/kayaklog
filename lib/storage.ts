import AsyncStorage from '@react-native-async-storage/async-storage';
import { Day, Settings } from './types';
import type { LogDraft } from './logForm';
import type { SavedAlerts } from './flowAlerts';
import type { SavedGoals } from './goalStore';

function daysKey(userId: string) { return `kayak_days_v4_${userId}`; }
function settingsKey(userId: string) { return `kayak_settings_v1_${userId}`; }
function pendingKey(userId: string) { return `kayak_pending_v1_${userId}`; }
function draftKey(userId: string) { return `kayak_draft_v1_${userId}`; }
function alertsKey(userId: string) { return `kayak_alerts_v1_${userId}`; }
function goalsKey(userId: string) { return `kayak_goals_v1_${userId}`; }

// Operaciones hechas offline que aún no llegan al servidor. Sin esta cola,
// el sync al reconectar pisaba con la versión remota los días editados o
// borrados sin conexión (solo sobrevivían los días NUEVOS).
export interface PendingOps {
  upserts: number[];       // ids de días creados/editados offline
  deletes: number[];       // ids de días borrados offline
  settingsDirty: boolean;  // settings cambiados offline
}

export async function loadPendingOps(userId: string): Promise<PendingOps> {
  // Cada cola necesita sus propios arrays, incluso antes de la primera escritura.
  const empty: PendingOps = { upserts: [], deletes: [], settingsDirty: false };
  try {
    const raw = await AsyncStorage.getItem(pendingKey(userId));
    return raw ? { ...empty, ...(JSON.parse(raw) as Partial<PendingOps>) } : empty;
  } catch {
    return empty;
  }
}

export async function savePendingOps(ops: PendingOps, userId: string): Promise<void> {
  await AsyncStorage.setItem(pendingKey(userId), JSON.stringify(ops));
}

export async function loadDays(userId: string): Promise<Day[]> {
  try {
    const raw = await AsyncStorage.getItem(daysKey(userId));
    if (!raw) return [];
    return JSON.parse(raw) as Day[];
  } catch {
    return [];
  }
}

export async function saveDays(days: Day[], userId: string): Promise<void> {
  await AsyncStorage.setItem(daysKey(userId), JSON.stringify(days));
}

export async function loadSettings(userId: string): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(settingsKey(userId));
    if (!raw) return { notifEnabled: false, notifTime: '21:00' };
    return JSON.parse(raw) as Settings;
  } catch {
    return { notifEnabled: false, notifTime: '21:00' };
  }
}

export async function saveSettings(settings: Settings, userId: string): Promise<void> {
  await AsyncStorage.setItem(settingsKey(userId), JSON.stringify(settings));
}

// Bajada a medio escribir. Vive solo en el teléfono: sobrevive a cambiar de
// pestaña, cerrar la app o quedarse sin batería en el río.
export async function loadDraft(userId: string): Promise<LogDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(draftKey(userId));
    const draft = raw ? (JSON.parse(raw) as LogDraft) : null;
    return draft && Array.isArray(draft.rivers) && draft.rivers.length > 0 ? draft : null;
  } catch {
    return null;
  }
}

export async function saveDraft(draft: LogDraft | null, userId: string): Promise<void> {
  try {
    if (draft) await AsyncStorage.setItem(draftKey(userId), JSON.stringify(draft));
    else await AsyncStorage.removeItem(draftKey(userId));
  } catch { /* best-effort */ }
}

// Copia de los avisos de caudal, que viven en el servidor.
export async function loadAlerts(userId: string): Promise<SavedAlerts | null> {
  try {
    const raw = await AsyncStorage.getItem(alertsKey(userId));
    return raw ? (JSON.parse(raw) as SavedAlerts) : null;
  } catch {
    return null;
  }
}

export async function saveAlerts(alerts: SavedAlerts, userId: string): Promise<void> {
  try { await AsyncStorage.setItem(alertsKey(userId), JSON.stringify(alerts)); } catch { /* best-effort */ }
}

// Copia de la meta de cada año, que vive en el perfil de la cuenta.
export async function loadGoals(userId: string): Promise<SavedGoals | null> {
  try {
    const raw = await AsyncStorage.getItem(goalsKey(userId));
    return raw ? (JSON.parse(raw) as SavedGoals) : null;
  } catch {
    return null;
  }
}

export async function saveGoals(goals: SavedGoals, userId: string): Promise<void> {
  try { await AsyncStorage.setItem(goalsKey(userId), JSON.stringify(goals)); } catch { /* best-effort */ }
}

export async function clearUserData(userId: string): Promise<void> {
  await AsyncStorage.multiRemove([
    daysKey(userId), settingsKey(userId), pendingKey(userId), draftKey(userId), alertsKey(userId), goalsKey(userId),
    'kayak_last_user_v1', // versiones anteriores a la 1.3
  ]);
}
