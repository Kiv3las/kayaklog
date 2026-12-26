import { createContext } from 'react';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { fetchWithTimeout, withStorageTimeout } from './supabase';

const RESET_URL = 'kayaklog://auth/reset';
const origin = process.env.EXPO_PUBLIC_SUPABASE_URL!.replace(/\/+$/, '');
const apiKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;
const key = `kayak-recovery-${new URL(origin).hostname.split('.')[0]}`;

function post(path: string, body: Record<string, string>) {
  return fetchWithTimeout(`${origin}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// PKCE S256 con las API nativas de Expo. En Hermes no se puede depender
// de la disponibilidad de WebCrypto para que el SDK genere el desafío.
export async function requestRecovery(email: string): Promise<boolean> {
  const bytes = Crypto.getRandomValues(new Uint8Array(32));
  const verifier = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  const challenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const response = await post(`recover?redirect_to=${encodeURIComponent(RESET_URL)}`, {
    email, code_challenge: challenge, code_challenge_method: 's256',
  });
  if (!response.ok) return false;
  await withStorageTimeout(() => SecureStore.setItemAsync(key, verifier), 'guardar verificador');
  return true;
}

export const isResetUrl = (url: string) => url.split(/[?#]/, 1)[0] === RESET_URL;

interface Recovery {
  email: string;
  changePassword: (password: string) => Promise<boolean>;
}

// undefined durante la validación del enlace, null si falta o ya expiró.
export const RecoveryContext = createContext<Recovery | null | undefined>(null);

export async function readRecovery(url: string): Promise<Recovery | null> {
  if (!isResetUrl(url)) return null;
  const [, query, fragment] = /^kayaklog:\/\/auth\/reset(?:\?([^#]*))?(?:#(.*))?$/.exec(url) ?? [];
  if (!!query === !!fragment) return null;
  const params = new URLSearchParams(query || fragment);
  if (params.has('error') || params.getAll('type').length > 1) return null;
  const type = params.get('type');
  if (type !== null && type !== 'recovery') return null;
  let access_token: string | null;
  let refresh_token: string | null;
  if (query) {
    // El canje requiere el verificador generado aquí al pedir el correo.
    const auth_code = params.get('code');
    if (!auth_code || params.getAll('code').length !== 1 || params.has('access_token') || params.has('refresh_token')) return null;
    const code_verifier = await withStorageTimeout(() => SecureStore.getItemAsync(key), 'leer verificador');
    if (!code_verifier) return null;
    const response = await post('token?grant_type=pkce', { auth_code, code_verifier });
    if (!response.ok) return null;
    ({ access_token, refresh_token } = await response.json());
    await withStorageTimeout(() => SecureStore.deleteItemAsync(key), 'borrar verificador');
  } else {
    // Correos enviados por versiones anteriores, con el flujo implícito.
    if (type !== 'recovery' || params.has('code') ||
        params.getAll('access_token').length !== 1 || params.getAll('refresh_token').length !== 1) return null;
    access_token = params.get('access_token');
    refresh_token = params.get('refresh_token');
  }
  if (!access_token || !refresh_token) return null;
  // Nunca se modifica la sesión de la cuenta abierta. La de recuperación solo
  // vive en memoria hasta abandonar el formulario.
  const { auth } = createClient(origin, apiKey, {
    auth: { storageKey: key, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout },
  });
  const { data: { session }, error } = await auth.setSession({ access_token, refresh_token });
  if (error || !session?.user.email || !session.expires_at) return null;
  const expires = session.expires_at * 1000;
  let used = false;
  return {
    email: session.user.email,
    changePassword: async (password) => {
      if (used || Date.now() >= expires) return false;
      used = true;
      const { error } = await auth.updateUser({ password });
      if (error) {
        used = false;
        return false;
      }
      void auth.signOut({ scope: 'local' }).catch(() => {});
      return true;
    },
  };
}
