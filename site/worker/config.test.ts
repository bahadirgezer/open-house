// A secret that is missing or empty must never open a door. Found while deploying: a slip set
// three secrets to the empty string, and an empty password would have matched an empty password.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from './api.ts';
import worker from './index.ts';
import { browse, CTX, get, post, session, testDb } from './lib/testdb.ts';
import { WRANGLER } from './lib/wrangler-fixture.ts';
import { mailReady } from './mail.ts';
import { signinRoute } from './signin.ts';

const SECRETS = ['SITE_PASSWORD', 'SESSION_SECRET', 'INGEST_TOKEN', 'NTFY_TOPIC'];   // the topic may be missing, never empty
const form = (password: string) => ({ method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: new URLSearchParams({ password }) });

test('with a secret missing or empty the site answers nothing, to anyone', async () => {
  for (const name of SECRETS) {
    for (const value of name === 'NTFY_TOPIC' ? ['', '   '] : ['', undefined, '   ']) {
      const { env } = testDb();
      const cookie = await session(env);                       // even a session signed before the secret went missing
      (env as any)[name] = value;
      const tries = [await browse(env, '/'), await browse(env, '/', { headers: { cookie } }), await browse(env, '/login/'),
        await browse(env, '/login/password', form('')), await get(env, '/api/state?kind=meta', ''), await get(env, '/api/state?kind=meta'),
        await post(env, '/api/ingest', {}, ''), await browse(env, '/manifest.webmanifest')];
      for (const res of tries) {
        assert.equal(res.status, 503, `${name}=${JSON.stringify(value)}: ${res.url}`);
        assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
        assert.ok(!res.headers.get('set-cookie'));
      }
      await assert.rejects(worker.scheduled({} as any, env), /not configured/, 'and the cron pushes nothing');
    }
  }
});

test('an empty password and an empty token are never the right one', async () => {
  const { env } = testDb();
  assert.equal((await browse(env, '/login/password', form(''))).status, 401);
  assert.equal((await browse(env, '/login/password', form('pw'))).status, 303);
  assert.equal((await get(env, '/api/state?kind=meta', '')).status, 401);
  const bare = await worker.fetch(new Request('https://house.test/api/state?kind=meta', { headers: { authorization: 'Bearer ' } }), env);
  assert.equal(bare.status, 401);
  // The second lock, behind the first: asked directly, with the secrets empty, the two doors stay shut.
  const hollow = { ...env, SITE_PASSWORD: '', INGEST_TOKEN: '' } as typeof env;
  const empty = new Request('https://house.test/login/password', form(''));
  assert.equal((await signinRoute(empty, hollow, CTX, new URL(empty.url), Date.now())).status, 401);
  assert.equal((await handleApi(new Request('https://house.test/api/state?kind=meta'), hollow)).status, 401);
  assert.equal((await handleApi(new Request('https://house.test/api/state?kind=meta', { headers: { authorization: 'Bearer ' } }), hollow)).status, 401);
});

test('the ntfy topic is optional: without it every page answers, the run gets in and the cron ends well', async () => {
  const { env } = testDb();
  delete (env as { NTFY_TOPIC?: string }).NTFY_TOPIC;
  const cookie = await session(env);
  for (const path of ['/', '/settings', '/notifications', '/health']) assert.equal((await browse(env, path, { headers: { cookie } })).status, 200, path);
  assert.equal((await get(env, '/api/state?kind=meta')).status, 200);
  await worker.scheduled({} as any, env);
});

test('the mail\'s four secrets are optional: without them every page answers, and sign-in by email is off', async () => {
  const { env } = testDb();
  for (const name of ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN', 'ZOHO_ACCOUNT_ID']) assert.equal((env as Record<string, unknown>)[name], undefined, name);
  assert.equal((await browse(env, '/', { headers: { cookie: await session(env) } })).status, 200);
  assert.equal((await browse(env, '/login/')).status, 200);
  assert.equal(mailReady(env), false);
});

test('the Worker keeps no traces: one would keep the address looked up for a place', () => {
  for (const { name, text } of WRANGLER) {
    const conf = JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as { observability: { traces: { enabled: boolean } } };
    assert.equal(conf.observability.traces.enabled, false, name);
  }
});
