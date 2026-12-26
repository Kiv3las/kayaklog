const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash, randomFillSync } = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');
const { loadTs } = require('./helpers/loadTs.cjs');

process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://kayak.test.invalid';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'test';

// SDK real con llavero y transporte en memoria. Ni el usuario ni los enlaces
// salen del proceso de prueba.
const key = 'sb-kayak-auth-token';
const RESET_URL = 'kayaklog://auth/reset';
function open() {
  const disk = new Map();
  const calls = [];
  let challenge;
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const profile = { id: 'ana', email: 'ana@example.invalid' };
  const payload = Buffer.from(JSON.stringify({ exp: expires })).toString('base64url');
  const token = 'e30.' + payload + '.YQ';
  const request = async (input, init) => {
    const url = new URL(input);
    calls.push([init.method, url.pathname]);
    if (url.pathname === '/auth/v1/recover') {
      assert.equal(url.searchParams.get('redirect_to'), RESET_URL);
      const body = JSON.parse(init.body);
      assert.equal(body.code_challenge_method, 's256');
      assert.equal(body.code_verifier, undefined);
      challenge = body.code_challenge;
      return Response.json({});
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
      const { code_verifier } = JSON.parse(init.body);
      assert.equal(createHash('sha256').update(code_verifier).digest('base64url'), challenge);
      return Response.json({ access_token: token, refresh_token: 'local', user: profile, expires_in: 3600 });
    }
    if (url.pathname === '/auth/v1/user') return Response.json(profile);
    if (url.pathname === '/auth/v1/logout') return Response.json({});
    throw new Error('unexpected request');
  };
  const stubs = {
    'react-native': { AppState: { addEventListener() {} } },
    'expo-crypto': {
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      CryptoEncoding: { BASE64: 'base64' },
      getRandomValues: randomFillSync,
      digestStringAsync: async (algorithm, data, { encoding }) => createHash(algorithm).update(data).digest(encoding),
    },
    'expo-secure-store': {
      getItemAsync: async (k) => disk.get(k) ?? null,
      setItemAsync: async (k, value) => { disk.set(k, value); },
      deleteItemAsync: async (k) => { disk.delete(k); },
    },
    '@supabase/supabase-js': { createClient: (url, anon, options) => {
      if (options.auth.storageKey === key) return { auth: { startAutoRefresh() {} }, storage: options.auth.storage };
      return createClient(url, anon, { ...options, global: { fetch: request } });
    } },
  };
  const cache = new Map();
  const lib = loadTs('lib/supabase.ts', stubs, cache);
  const recovery = loadTs('lib/recovery.ts', { ...stubs, 'lib/supabase': { ...lib, fetchWithTimeout: request } }, cache);
  return { ...lib, ...recovery, disk, calls, token };
}

test('offline use accepts an expired session from the keychain, never a standalone user marker', async () => {
  const m = open();
  m.disk.set(key, JSON.stringify({ user: { id: 'ana' } }));
  assert.equal(await m.offlineUser(), null);
  const p = open();
  p.disk.set(key, JSON.stringify({
    user: { id: 'ana', updated_at: 'old' }, expires_at: 1, access_token: 'test', refresh_token: 'test',
  }));
  assert.equal((await p.offlineUser()).id, 'ana');
  await p.supabase.storage.removeItem(key);
  assert.equal(await p.offlineUser(), null);
  assert.equal(p.disk.has(key), false);
});

test('unrelated routes, ambiguous parameters and non-recovery callbacks are ignored', async () => {
  const p = open();
  const fragment = '#type=recovery&access_token=' + p.token + '&refresh_token=local';
  for (const url of [
    'kayaklog://other' + fragment, RESET_URL + '/extra' + fragment, 'https://auth/reset' + fragment,
    RESET_URL + fragment + '&type=signup', RESET_URL + '?code=example' + fragment,
    RESET_URL + '?code=example&type=signup', RESET_URL + fragment.replace('recovery', 'signup'),
    RESET_URL + '?code=example', RESET_URL,
  ]) assert.equal(await p.readRecovery(url), null);
  assert.deepEqual(p.calls, []);
});

test('a PKCE reset from the same phone uses the dedicated recovery verifier and never the main session', async () => {
  const p = open();
  p.disk.set(key, 'existing account');
  assert.equal(await p.requestRecovery('ana@example.invalid'), true);
  const reset = await p.readRecovery(RESET_URL + '?code=example');
  assert.equal(reset?.email, 'ana@example.invalid');
  assert.equal(await reset.changePassword('test-only'), true);
  assert.equal(await reset.changePassword('test-only'), false);
  assert.deepEqual(p.calls.filter(([method]) => method === 'PUT'), [['PUT', '/auth/v1/user']]);
  assert.deepEqual([...p.disk.entries()], [[key, 'existing account']]);
});

test('old recovery email links still work without writing credentials to the main account', async () => {
  const p = open();
  const link = RESET_URL + '#type=recovery&access_token=' + p.token + '&refresh_token=local';
  const reset = await p.readRecovery(link);
  assert.equal(reset?.email, 'ana@example.invalid');
  assert.equal(await reset.changePassword('test-only'), true);
  assert.equal(p.disk.size, 0);
});
