// What the map's card says about a postcode, and what its colouring shades by: homes seen there
// in the last 30 days, his answers on homes there, and the median asking price per m² over 90
// days with how many homes it rests on. Every number comes from the database; a postcode the
// database knows nothing about is not in the answer, and the card says "No data here".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, session, testDb } from '../lib/testdb.ts';

type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string) => browse(env, path, { redirect: 'manual', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } });
const DAY = 86_400_000;

function home(raw: any, id: string, postcode: string | null, o: { price?: number | null; m2?: number | null; seen?: number; merged?: string } = {}) {
  const at = Date.now() - (o.seen ?? 1) * DAY;
  raw.prepare(`INSERT INTO properties (id, postcode, price, living_m2, first_seen, last_seen, merged_into) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, postcode, o.price === undefined ? 400000 : o.price, o.m2 === undefined ? 100 : o.m2, at, at, o.merged ?? null);
}
function answer(raw: any, id: string, thumb: 1 | -1, at: number, undone = false) {
  raw.prepare(`INSERT INTO reactions (property_id, at, thumb, undone_at) VALUES (?, ?, ?, ?)`).run(id, at, thumb, undone ? at + 1 : null);
}

test('the facts per postcode: homes in 30 days, his answers, and the median price per m² over 90 days with its count', async () => {
  const { env, raw } = testDb();
  // 2800: three homes this month, two of them at 3.000 and 4.000 per m² and one with no price; one
  // at 9.000 two months ago, which counts for the price only; one not seen for a year, for neither.
  home(raw, 'p_1', '2800', { price: 300000, m2: 100 });
  home(raw, 'p_2', '2800', { price: 400000, m2: 100, seen: 29 });
  home(raw, 'p_3', '2800', { price: null });
  home(raw, 'p_4', '2800', { price: 900000, m2: 100, seen: 60 });
  home(raw, 'p_5', '2800', { price: 100000, m2: 100, seen: 365 });
  // 2801: two homes priced, the median of an even count is the mean of the middle two; one with no price, one absurd.
  home(raw, 'p_6', '2801', { price: 330000, m2: 110 });
  home(raw, 'p_7', '2801', { price: 360000, m2: 100 });
  home(raw, 'p_8', '2801', { price: null });
  home(raw, 'p_9', '2801', { price: 1, m2: 0 });
  // A home merged into another counts once, as the one that stays.
  home(raw, 'p_10', '2801', { merged: 'p_6' });
  // His answers: the one that stands counts, a taken-back one does not.
  answer(raw, 'p_1', 1, 10);
  answer(raw, 'p_2', -1, 10);
  answer(raw, 'p_3', 1, 10, true);
  answer(raw, 'p_3', -1, 20);
  answer(raw, 'p_5', 1, 10);
  // Postcodes that are not four digits are nobody's.
  home(raw, 'p_x', '<script>');
  home(raw, 'p_y', null);
  const res = await as(env, '/search/facts');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), {
    seen_days: 30, price_days: 90,
    postcodes: {
      '2800': { seen: 3, yes: 2, no: 2, price: 4000, priced: 3 },
      '2801': { seen: 4, yes: 0, no: 0, price: 3300, priced: 2 },
    },
  });
});

test('a postcode with only old homes says what it has: no homes this month, its answers, no price', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_1', '2811', { seen: 200 });
  answer(raw, 'p_1', -1, 10);
  home(raw, 'p_2', '8200', { seen: 200 });
  assert.deepEqual((await (await as(env, '/search/facts')).json() as any).postcodes, {
    '2811': { seen: 0, yes: 0, no: 1, price: null, priced: 0 },
  });
});

test('the facts are his: without a session, the login page', async () => {
  const { env } = testDb();
  const res = await browse(env, '/search/facts', { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal((await as(env, '/search/facts')).status, 200);
  assert.equal((await browse(env, '/search/facts', { method: 'POST', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } })).status, 405);
});

test('his answers count on the map as on his lists: an ad joined into a home speaks for it until he answers on the home', async () => {
  const { env, raw } = testDb();
  // 2800: nothing said on the home; Worth a visit on the ad joined into it.
  home(raw, 'p_1', '2800');
  home(raw, 'p_2', '2800', { merged: 'p_1' });
  answer(raw, 'p_2', 1, 20);
  // 2801: Not for me on the home, then Worth a visit on the ad joined into it: the Yes stands.
  home(raw, 'p_3', '2801');
  home(raw, 'p_4', '2801', { merged: 'p_3' });
  answer(raw, 'p_3', -1, 10);
  answer(raw, 'p_4', 1, 20);
  // 2811: Worth a visit on the ad, then Not for me on the home: what he said on the home speaks for both.
  home(raw, 'p_5', '2811');
  home(raw, 'p_6', '2811', { merged: 'p_5' });
  answer(raw, 'p_6', 1, 20);
  answer(raw, 'p_5', -1, 30);
  const pcs = (await (await as(env, '/search/facts')).json() as any).postcodes;
  const said = Object.fromEntries(Object.entries(pcs).map(([pc, x]: [string, any]) => [pc, [x.yes, x.no]]));
  assert.deepEqual(said, { '2800': [1, 0], '2801': [1, 0], '2811': [0, 1] });
});
