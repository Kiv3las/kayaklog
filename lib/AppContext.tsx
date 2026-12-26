import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { Day, Settings } from './types';
import {
  loadDays, saveDays, loadSettings, saveSettings, clearUserData,
  loadPendingOps, savePendingOps,
} from './storage';
import { cancelAll, refreshNotificationSchedule, stopPush } from './notifications';
import { forgetRevokedSession, offlineUser, supabase, type AppUser } from './supabase';
import {
  fetchDaysFromSupabase,
  fetchSettings,
  upsertDay,
  deleteDay as remoteDeleteDay,
  upsertSettings,
  pushAllDays,
} from './sync';

interface AppContextValue {
  days: Day[];
  settings: Settings;
  user: AppUser | null;
  displayName: string;
  isLoading: boolean;
  isSyncing: boolean;
  addDay: (day: Day) => Promise<void>;
  updateDay: (day: Day) => Promise<void>;
  deleteDay: (id: number) => Promise<void>;
  updateSettings: (settings: Settings) => Promise<void>;
  updateName: (name: string) => Promise<boolean>;
  signOut: () => Promise<boolean>;
  deleteAccount: () => Promise<boolean>;
}

const defaults: Settings = { notifEnabled: false, notifTime: '21:00' };
const AppContext = createContext<AppContextValue | null>(null);

// Registran el resultado de una escritura remota en la cola offline: si
// falló queda pendiente para el próximo sync; si llegó, se saca de la cola
// (cubre el caso "editado offline y re-editado ya con conexión").
async function markUpsertResult(userId: string, dayId: number, ok: boolean): Promise<void> {
  try {
    const p = await loadPendingOps(userId);
    const queued = p.upserts.includes(dayId);
    if (ok && queued) p.upserts = p.upserts.filter((i) => i !== dayId);
    else if (!ok && !queued) p.upserts.push(dayId);
    else return;
    await savePendingOps(p, userId);
  } catch { /* best-effort */ }
}

async function markDeleteResult(userId: string, dayId: number, ok: boolean): Promise<void> {
  try {
    const p = await loadPendingOps(userId);
    // Un borrado anula cualquier edición pendiente del mismo día.
    p.upserts = p.upserts.filter((i) => i !== dayId);
    const queued = p.deletes.includes(dayId);
    if (ok && queued) p.deletes = p.deletes.filter((i) => i !== dayId);
    else if (!ok && !queued) p.deletes.push(dayId);
    await savePendingOps(p, userId);
  } catch { /* best-effort */ }
}

async function markSettingsResult(userId: string, ok: boolean): Promise<void> {
  try {
    const p = await loadPendingOps(userId);
    if (p.settingsDirty === !ok) return;
    p.settingsDirty = !ok;
    await savePendingOps(p, userId);
  } catch { /* best-effort */ }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [days, setDays] = useState<Day[]>([]);
  const [settings, setSettings] = useState<Settings>(defaults);
  const [user, setUser] = useState<AppUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  const accountId = useRef<string | null>(null);
  const generation = useRef(0);

  const loadUserData = useCallback(async (userId: string, localOnly = false) => {
    const load = ++generation.current;
    const current = () => load === generation.current && accountId.current === userId;
    setIsLoading(true);

    // 1. Load local cache immediately for snappy UX
    const [localDays, localSettings] = await Promise.all([
      loadDays(userId),
      loadSettings(userId),
    ]);
    if (!current()) return;
    setDays([...localDays].sort((a, b) => b.date.localeCompare(a.date)));
    setSettings(localSettings);
    setIsLoading(false);

    if (localOnly) return;

    // 2. Background sync from Supabase (source of truth)
    setIsSyncing(true);
    try {
      // 2a. Drenar la cola offline ANTES de leer el remoto: así el fetch ya
      // trae las ediciones/borrados hechos sin conexión y el merge no los
      // pisa con la versión antigua del servidor.
      const pending = await loadPendingOps(userId);
      if (!current()) return;
      if (pending.upserts.length > 0) {
        const toPush = localDays.filter((d) => pending.upserts.includes(d.id));
        if (await pushAllDays(toPush, userId)) pending.upserts = [];
      }
      if (!current()) return;
      if (pending.deletes.length > 0) {
        const results = await Promise.all(pending.deletes.map((id) => remoteDeleteDay(id, userId)));
        pending.deletes = pending.deletes.filter((_, i) => !results[i]);
      }
      if (!current()) return;
      if (pending.settingsDirty) {
        if (await upsertSettings(localSettings, userId)) pending.settingsDirty = false;
      }
      if (!current()) return;
      await savePendingOps(pending, userId);
      if (!current()) return;
      const stillPendingUpserts = new Set(pending.upserts);
      const stillPendingDeletes = new Set(pending.deletes);

      const [remoteDays, remoteSettings] = await Promise.all([
        fetchDaysFromSupabase(userId),
        fetchSettings(userId),
      ]);

      if (!current()) return;

      // Merge instead of overwriting: any day in the local cache whose id is
      // NOT in the remote set was added/edited while offline and never made
      // it to the server. Overwriting would silently lose those rows. Keep
      // them and push them up now that we're online again. Days still in the
      // pending queue (push failed above) win over their remote version, and
      // pending deletes are filtered out of the remote set.
      if (remoteDays.length > 0) {
        const remoteIds = new Set(remoteDays.map((d) => d.id));
        const remoteKept = remoteDays.filter(
          (d) => !stillPendingDeletes.has(d.id) && !stillPendingUpserts.has(d.id),
        );
        const localWins = localDays.filter(
          (d) => stillPendingUpserts.has(d.id) || (!remoteIds.has(d.id) && !stillPendingDeletes.has(d.id)),
        );
        const newToRemote = localDays.filter((d) => !remoteIds.has(d.id) && !stillPendingDeletes.has(d.id));
        const merged = [...remoteKept, ...localWins]
          .sort((a, b) => b.date.localeCompare(a.date));
        setDays(merged);
        await saveDays(merged, userId);
        if (current() && newToRemote.length > 0) {
          await pushAllDays(newToRemote, userId);
        }
      } else if (localDays.length > 0) {
        // First login or empty remote: push the whole local cache up.
        await pushAllDays(localDays, userId);
      }

      // Settings editados offline (aún en cola) no se pisan con los remotos.
      if (current() && remoteSettings && !pending.settingsDirty) {
        setSettings(remoteSettings);
        await saveSettings(remoteSettings, userId);
      }
    } catch {
      // Offline — local cache is fine
    } finally {
      if (current()) setIsSyncing(false);
    }
  }, []);

  const switchAccount = useCallback((next: AppUser | null) => {
    const id = next?.id ?? null;
    if (id !== accountId.current || !next) {
      accountId.current = id;
      generation.current++;
      setDays([]);
      setSettings(defaults);
      setIsSyncing(false);
      setIsLoading(!!next);
    }
    setUser(next);
  }, []);

  const signedOut = useCallback(() => {
    switchAccount(null);
    void stopPush().catch(() => {});
    void cancelAll().catch(() => {});
  }, [switchAccount]);

  // Si ya no existe la sesión en el servidor, cerrar la vista de la cuenta
  // incluso cuando falla el borrado en el llavero.
  const forgetRevoked = useCallback(async (id: string) => {
    if (accountId.current !== id) return;
    try {
      await forgetRevokedSession();
    } catch {
      if (accountId.current === id) signedOut();
    }
  }, [signedOut]);

  useEffect(() => {
    let mounted = true;
    let resolved = false;

    // Solo lectura de la caché mientras Supabase restaura la sesión. Si ya
    // hubo un inicio o cierre real, esta lectura tardía no lo puede deshacer.
    void offlineUser().then((last) => {
      if (!mounted || resolved) return;
      switchAccount(last);
      if (last) void loadUserData(last.id, true);
    });

    // Los callbacks de Supabase se ejecutan con el candado de sesión tomado.
    // Las consultas se difieren hasta que se libere.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        resolved = true;
        signedOut();
        return;
      }
      const next = session?.user;
      // INITIAL_SESSION puede venir sin sesión al vencer el token sin red.
      if (!next) return;
      resolved = true;
      const changed = accountId.current !== next.id;
      switchAccount(next);
      if (!changed && event === 'USER_UPDATED') return;
      const epoch = ++generation.current;
      setTimeout(() => {
        if (!mounted || epoch !== generation.current) return;
        void loadUserData(next.id);
        if (event !== 'INITIAL_SESSION') return;
        const load = generation.current;
        void supabase.auth.getUser().then(({ data, error }) => {
          if (!mounted || load !== generation.current) return;
          if (error?.status === 401 || error?.status === 403) {
            void forgetRevoked(next.id);
          } else if (data.user?.id === next.id && data.user.updated_at !== next.updated_at) {
            setUser(data.user);
          }
        }).catch(() => {}); // sin conexión se conserva la sesión local
      }, 0);
    });

    return () => {
      mounted = false;
      generation.current++;
      subscription.unsubscribe();
    };
  }, [forgetRevoked, loadUserData, signedOut, switchAccount]);

  const addDay = useCallback(async (day: Day) => {
    if (!user || user.id !== accountId.current) return;
    const userId = user.id;
    setDays((prev) => {
      if (accountId.current !== userId) return prev;
      const next = [...prev, day].sort((a, b) => b.date.localeCompare(a.date));
      void saveDays(next, userId);
      return next;
    });
    void upsertDay(day, userId).then((ok) => {
      if (accountId.current === userId) return markUpsertResult(userId, day.id, ok);
    });
  }, [user]);

  const updateDay = useCallback(async (day: Day) => {
    if (!user || user.id !== accountId.current) return;
    const userId = user.id;
    setDays((prev) => {
      if (accountId.current !== userId) return prev;
      const next = prev
        .map((d) => (d.id === day.id ? day : d))
        .sort((a, b) => b.date.localeCompare(a.date));
      void saveDays(next, userId);
      return next;
    });
    void upsertDay(day, userId).then((ok) => {
      if (accountId.current === userId) return markUpsertResult(userId, day.id, ok);
    });
  }, [user]);

  const deleteDay = useCallback(async (id: number) => {
    if (!user || user.id !== accountId.current) return;
    const userId = user.id;
    setDays((prev) => {
      if (accountId.current !== userId) return prev;
      const next = prev.filter((d) => d.id !== id);
      void saveDays(next, userId);
      void refreshNotificationSchedule(settings, next);
      return next;
    });
    void remoteDeleteDay(id, userId).then((ok) => {
      if (accountId.current === userId) return markDeleteResult(userId, id, ok);
    });
  }, [user, settings]);

  const updateSettings = useCallback(async (newSettings: Settings) => {
    if (!user || user.id !== accountId.current) return;
    const userId = user.id;
    setSettings(newSettings);
    await saveSettings(newSettings, userId);
    if (userId !== accountId.current) return;
    await refreshNotificationSchedule(newSettings, days);
    if (userId !== accountId.current) return;
    void upsertSettings(newSettings, userId).then((ok) => {
      if (accountId.current === userId) return markSettingsResult(userId, ok);
    });
  }, [user, days]);

  const updateName = useCallback(async (name: string): Promise<boolean> => {
    if (!user || accountId.current !== user.id) return false;
    const { data, error } = await supabase.auth.updateUser({ data: { name } });
    if (error) return false;
    if (data.user && data.user.id === accountId.current) setUser(data.user);
    return true;
  }, [user]);

  const signOut = useCallback(async (): Promise<boolean> => {
    if (!user || user.id !== accountId.current) return false;
    try {
      // Incluso scope local requiere red. Si la revocación falló, conserva
      // los cambios sin sincronizar y avisa al usuario de que sigue dentro.
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) return false;
      await clearUserData(user.id).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }, [user]);

  const deleteAccount = useCallback(async (): Promise<boolean> => {
    if (!user || user.id !== accountId.current) return false;
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    if (error) return false;
    await forgetRevoked(user.id);
    await clearUserData(user.id).catch(() => {});
    return true;
  }, [forgetRevoked, user]);

  const displayName: string = user?.user_metadata?.name ?? 'paddler';

  return (
    <AppContext.Provider value={{
      days, settings, user, displayName, isLoading, isSyncing,
      addDay, updateDay, deleteDay, updateSettings, updateName, signOut, deleteAccount,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
