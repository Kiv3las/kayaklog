const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./helpers/loadTs.cjs');

for (const job of ['collect-flows', 'collect-forecasts', 'flow-alerts']) {
  test(job + ' only runs for the project scheduler', async () => {
    const key = 'a'.repeat(64);
    let secret, handler;
    globalThis.Deno = {
      env: { get: (name) => name === 'KAYAKLOG_CRON_SECRET' ? secret : undefined },
      serve: (fn) => { handler = fn; },
    };
    let calls = 0;
    loadTs('supabase/functions/' + job + '/index.ts', {
      'https://esm.sh/@supabase/supabase-js@2': { createClient() { calls++; throw Error(); } },
    });
    const request = (value, method = 'POST') => new Request('https://example.test', {
      method, headers: value ? { 'x-kayaklog-cron': value } : {},
    });
    assert.equal((await handler(request(key))).status, 403);
    secret = key;
    assert.equal((await handler(request(key, 'GET'))).status, 405);
    for (const invalid of [null, 'a', 'b'.repeat(64), 'é'.repeat(64)]) {
      assert.equal((await handler(request(invalid))).status, 403);
    }
    assert.equal(calls, 0);
    const { rejectNonCron } = loadTs('supabase/functions/_shared/cron.ts');
    assert.equal(rejectNonCron(request(key)), null);
  });
}
