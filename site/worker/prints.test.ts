// The prints of ads' photos (lib/prints.ts): the run sends the
// print of each photo it printed, or why it is no picture; the site keeps them by the photo's
// address and gives them back for the ads the run asks about, each ad's photos in its order. What
// they are for is house/identity.py, one set of photos. Everything goes through the Worker, on
// real SQL.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, T0, testDb } from './lib/testdb.ts';

const run = (over: object = {}) => ({ id: 'r_pr', kind: 'normal', started: T0, ...over });
const send = async (env: any, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return JSON.parse(text);
};
const P = (n: number) => n.toString(16).padStart(32, '0');
const url = (ad: string, n: number) => `https://img.test/${ad}/${String(n).padStart(2, '0')}.jpg`;
const held = (raw: any) => raw.prepare(`SELECT url, print, error, at FROM photo_prints ORDER BY url`).all().map((r: any) => ({ ...r }));

/** Two ads in one home: site-a:1 with `n` photos, site-b:V1 with three, and one ad without photos. */
async function ads(env: any, n = 3) {
  await send(env, {
    run: run(), properties: [{ id: 'p_1', postcode: '2800', status: 'for_sale' }],
    listings: [
      { key: 'site-a:1', property_id: 'p_1', source: 'site-a', source_id: '1', url: 'https://x/1', hash: 'h1', row_hash: 'r1',
        data: { photos: Array.from({ length: n }, (_, i) => url('1', i)), epc_kwh: 217, build_year: 1964, condition: 'GOOD' } },
      { key: 'site-b:V1', property_id: 'p_1', source: 'site-b', source_id: 'V1', url: 'https://x/v1', hash: 'h2', row_hash: 'r2',
        data: { photos: [url('V1', 2), url('V1', 0), url('V1', 1)] } },
      { key: 'site-e:Z1', property_id: 'p_1', source: 'site-e', source_id: 'Z1', url: 'https://x/z1', hash: 'h3', row_hash: 'r3', data: {} },
    ],
  });
}

test('the prints of a batch are kept by the photo\'s address, under the run\'s time', async () => {
  const { env, raw } = testDb();
  const res = await send(env, { run: run(), prints: [{ url: url('1', 0), print: P(1) }, { url: url('1', 1), error: 'HTTP 404' }] });
  assert.equal(res.counts.prints, 2);
  assert.deepEqual(held(raw), [{ url: url('1', 0), print: P(1), error: null, at: T0 }, { url: url('1', 1), print: null, error: 'HTTP 404', at: T0 }]);
  await send(env, { run: run(), prints: [{ url: url('1', 0), print: P(1) }, { url: url('1', 1), error: 'HTTP 404' }] });
  assert.equal(held(raw).length, 2, 'the same batch twice changes nothing');
});

test('a print stands, and what was no picture is replaced by what a later run says of it', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(), prints: [{ url: url('1', 0), print: P(1) }, { url: url('1', 1), error: 'HTTP 404' }, { url: url('1', 2), error: 'HTTP 404' }] });
  await send(env, { run: run({ finished: T0 + 500, summary: 'printed' }) });
  await send(env, { run: run({ id: 'r_later', started: T0 + 1_000 }),
    prints: [{ url: url('1', 0), error: 'HTTP 404' }, { url: url('1', 1), print: P(2) }, { url: url('1', 2), error: 'not an image (text/html)' }] });
  assert.deepEqual(held(raw), [
    { url: url('1', 0), print: P(1), error: null, at: T0 },
    { url: url('1', 1), print: P(2), error: null, at: T0 + 1_000 },
    { url: url('1', 2), print: null, error: 'not an image (text/html)', at: T0 + 1_000 },
  ]);
});

test('a print in another shape is refused, naming what, and nothing of the batch is stored', async () => {
  const { env, raw } = testDb();
  const refused = async (row: object, said: RegExp) =>
    assert.match((await send(env, { run: run(), properties: [{ id: 'p_9', postcode: '2800' }], prints: [{ url: url('1', 0), print: P(1) }, row] }, 400)).error, said);
  await refused({ url: 'http://img.test/1.jpg', print: P(1) }, /"url" must be the photo's https address/);
  await refused({ url: url('1', 1), print: 'ABCDEF' + P(1).slice(6) }, /"print" must be 32 hex characters/);
  await refused({ url: url('1', 1), print: P(1).slice(1) }, /"print" must be 32 hex characters/);
  await refused({ url: url('1', 1), print: P(1), error: 'HTTP 404' }, /a print or an error, one of the two/);
  await refused({ url: url('1', 1) }, /a print or an error, one of the two/);
  await refused({ url: url('1', 1), error: 'x'.repeat(301) }, /"error" must say why/);
  await refused({ url: url('1', 1), print: P(1), home: 'p_1' }, /"home" is not part of it/);
  assert.deepEqual(held(raw), []);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM properties`).get().n, 0);
});

test('the table itself holds a print or why there is none, for an https address', () => {
  const { raw } = testDb();
  const put = (u: string, print: string | null, error: string | null) =>
    raw.prepare(`INSERT INTO photo_prints (url, print, error, at) VALUES (?, ?, ?, 1)`).run(u, print, error);
  put(url('1', 0), P(1), null);
  for (const [u, print, error] of [[url('1', 1), 'g'.repeat(32), null], [url('1', 2), P(1), 'HTTP 404'], [url('1', 3), null, null],
    ['http://img.test/1.jpg', P(1), null], [url('1', 4), null, '']] as Array<[string, string | null, string | null]>) {
    assert.throws(() => put(u, print, error), /CHECK constraint failed/, `${u} ${print} ${error}`);
  }
});

test('the run reads each ad\'s photos in its order, with the print or the error held for each', async () => {
  const { env } = testDb();
  await ads(env, 3);
  await send(env, { run: run(), prints: [{ url: url('1', 0), print: P(1) }, { url: url('1', 2), error: 'HTTP 404' }, { url: url('V1', 1), print: P(7) }] });

  const got = await (await get(env, '/api/state?kind=photos&key=site-b:V1&key=site-a:1&key=site-e:Z1&key=site-a:404')).json();

  assert.deepEqual(got.rows, [
    { key: 'site-a:1', photos: [{ url: url('1', 0), print: P(1), error: null }, { url: url('1', 1), print: null, error: null },
      { url: url('1', 2), print: null, error: 'HTTP 404' }] },
    { key: 'site-b:V1', photos: [{ url: url('V1', 2), print: null, error: null }, { url: url('V1', 0), print: null, error: null },
      { url: url('V1', 1), print: P(7), error: null }] },
  ], 'an ad without photos, and one the site does not have, are left out');
});

test('an ad\'s first 40 photos are read, and at most 25 ads a request', async () => {
  const { env } = testDb();
  await ads(env, 45);
  const got = await (await get(env, '/api/state?kind=photos&key=site-a:1')).json();
  assert.deepEqual(got.rows[0].photos.map((p: any) => p.url), Array.from({ length: 40 }, (_, i) => url('1', i)));
  const many = Array.from({ length: 26 }, (_, i) => `key=site-a:${i}`).join('&');
  assert.match((await (await get(env, `/api/state?kind=photos&${many}`)).json()).error, /name 1 to 25 ads/);
  assert.equal((await get(env, '/api/state?kind=photos')).status, 400);
  assert.equal((await get(env, '/api/state?kind=photos&key=nokey')).status, 400);
  assert.equal((await get(env, '/api/state?kind=photos&key=site-a:1', 'wrong')).status, 401);
});

test('the run reads what identity needs of each ad: its energy use, the year it was built, its state', async () => {
  const { env } = testDb();
  await ads(env);
  const rows = (await (await get(env, '/api/state?kind=listings')).json()).rows;
  const of = (key: string) => rows.find((r: any) => r.key === key);
  assert.deepEqual([of('site-a:1').epc_kwh, of('site-a:1').build_year, of('site-a:1').condition], [217, 1964, 'GOOD']);
  assert.deepEqual([of('site-b:V1').epc_kwh, of('site-b:V1').build_year, of('site-b:V1').condition], [null, null, null]);
});
