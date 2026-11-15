import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedVerdicts, session, testDb } from '../lib/testdb.ts';

test('opportunities lists current opportunities, then the top maybes, the best scored first', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'opportunity', 90, 1000], ['p_b', 'opportunity', 80, 2000], ['p_c', 'maybe', 70, 1500], ['p_d', 'no', 10, 1500]]);
  const html = await (await browse(env, '/', { headers: { cookie: await session(env) } })).text();
  const at = (id: string) => html.indexOf(`p=${id}"`);
  assert.ok(at('p_a') > -1 && at('p_a') < at('p_b'), 'the best scored opportunity first, though it is the older');
  assert.ok(at('p_a') < at('p_c'), 'maybes after opportunities');
  assert.ok(!html.includes('p=p_d"'), 'a no is not on the home screen');
});

test('Today says what changed on a home he knew since he last had it open, and keeps no line of its own', async () => {
  const { env, raw } = testDb();
  const now = Date.now(), h = 3_600_000;
  await seedVerdicts(env, [['p_a', 'opportunity', 90, now - 30 * h]]);
  raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, 'p_a', 'page')`).run(now - 3 * h);
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES ('p_a', 'site-a:a', ?, 'price', '510000', '500000'), ('p_a', 'site-a:a', ?, 'price', '500000', '480000')`)
    .run(now - 5 * h, now - h);
  const cookie = await session(env);
  const page = await (await browse(env, '/', { headers: { cookie } })).text();
  const html = page.split('<section class="detail')[0]!;   // the list, not the home open beside it on a desktop
  assert.ok(html.includes('<b class="ureason u-price" id="ur-p_a" data-part data-home="p_a">Price down € 20.000</b>'), 'the drop since his open, not the one before it');
  assert.ok(html.includes('<i class="udot" role="img" aria-label="Unread"></i>'));
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM settings WHERE key IN ('looked_at', 'looked_prev')`).get()!.n, 0, 'what he has read is worked out, not written');
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM opens`).get()!.n, 1, 'a list drawn is not an open');
});
