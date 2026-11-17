// The postcode areas the map on The search draws: one file, fetched by the page and kept by his
// browser, never inlined in a page. site/postcodes/SOURCE.md says where it comes from.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browse, session, testDb } from '../lib/testdb.ts';
import { shapesPath } from './shapes.ts';

type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
const FILE = readFileSync(new URL('../../postcodes/belgium-postcodes.topo.json', import.meta.url), 'utf8');

test('the shapes are one file at an address that names its content, kept by his browser for a year', async () => {
  const { env } = testDb();
  const path = await shapesPath();
  assert.match(path, /^\/search\/postcodes\.[0-9a-f]{12}\.json$/);
  const res = await as(env, path);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'private, max-age=31536000, immutable', 'kept: the next file has another address');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', 'and private, as every answer is');
  assert.equal(await res.text(), FILE, 'the committed file, byte for byte');
  const topo = JSON.parse(FILE);
  assert.equal(topo.objects.postcodes.geometries.length, 1144);
  assert.equal(topo.meta.attribution, '© OpenStreetMap contributors');
});

test('the address changes with the content, and nothing else is served under it', async () => {
  const { env } = testDb();
  const path = await shapesPath();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(FILE)));
  assert.equal(path, `/search/postcodes.${[...digest.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')}.json`);
  for (const other of ['/search/postcodes.000000000000.json', '/search/postcodes.json', `${path}x`]) {
    const res = await as(env, other);
    assert.equal(res.status, 404, other);
    assert.equal(res.headers.get('cache-control'), 'no-store', `${other} is not kept`);
  }
  assert.equal((await as(env, path, { method: 'POST' })).status, 405);
  const head = await as(env, path, { method: 'HEAD' });
  assert.equal(head.status, 200);
});

test('without a session the shapes are not served: the login page is', async () => {
  const { env } = testDb();
  const res = await browse(env, await shapesPath(), { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location') ?? '', /^\/login\//);
});
