// Same home?: the panel's new line after Not this home on the ad it names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, verdict } from './lib/testdb.ts';
import { ad, click, finalFor, finish, H, listed, ok, page, panelLines, RUN, sameNewest, testDb } from './same-home-common.ts';

test('Not this home on the Site E ad whose Yes the panel names: the live reply leaves the panel saying it', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1')], listings: [ad('site-a:1', 'p_a')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'maybe' })] });
  await ok(env, { run: RUN(2), properties: [H('p_b', '1A')], listings: [ad('site-e:2', 'p_b')] });
  await finish(env);
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' })).status, 200);
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  await sameNewest(env, raw);
  await finalFor(env, 4, 'p_a');
  const before = panelLines(await page(env, 'p_a'));
  console.log('# the page before:', JSON.stringify(before), '| listed', await listed(env, 'p_a'));
  assert.ok(before.some((l) => /On the Site E ad you answered worth a visit/.test(l)));
  // He takes the Site E ad out, from this page (his page's script: x-live).
  const r = await click(env, '/p/p_a/separate', { listing: 'site-e:2', home: 'p_a' });
  assert.equal(r.status, 200);
  const reply = await r.text();
  const parts = [...reply.matchAll(/id="([a-z]+-p_a)" data-part/g)].map((m) => m[1]);
  console.log('# the live reply redraws:', parts.join(', '));
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, null, 'the Site E ad is its own home again');
  const after = panelLines(await page(env, 'p_a'));
  const onList = await listed(env, 'p_a');
  console.log('# the page drawn again:', JSON.stringify(after), '| listed', onList);
  assert.equal(onList, false, 'his No on the home stands now: off his list');
  assert.ok(parts.includes('decide-p_a'), `the panel still says "${before.join(' | ')}" on his screen: the reply does not redraw it (${parts.join(', ')})`);
});
