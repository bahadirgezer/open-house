// Same home?: his answer on a joined home, once that home is itself joined into another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntfyInbox } from './lib/testdb.ts';
import { ad, click, finalFor, finish, H, homes, listed, ok, page, panelLines, RUN, sameNewest, testDb, lit } from './same-home-common.ts';

const inbox = ntfyInbox();

/** A (Site A), B (Site E), C (Site B): three ads of one flat, each a home of its own. `first`
 *  is seen first. He writes a note on A and says Worth a visit on B; Same home joins B into A
 *  (A seen before B either way). Then, on the joined home A, he says Not for me: that speaks for
 *  B too (the spec, and the author's test 4). Then a note on C, and Same home of C and A. */
async function nested(first: 'A' | 'C') {
  const before = inbox.length;
  const { env, raw } = testDb();
  const order = first === 'A'
    ? [['p_a', '1', 'site-a:1'], ['p_b', '1A', 'site-e:2'], ['p_c', '1B', 'site-b:3']]
    : [['p_c', '1B', 'site-b:3'], ['p_a', '1', 'site-a:1'], ['p_b', '1A', 'site-e:2']];
  let r = 1;
  for (const [id, num, key] of order) await ok(env, { run: RUN(r++), properties: [H(id!, num!)], listings: [ad(key!, id!)] });
  await finish(env);
  assert.equal((await click(env, '/p/p_a/note', { body: 'ask about the roof', home: 'p_a' })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' })).status, 200);
  await ok(env, { run: RUN(r++), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  await sameNewest(env, raw);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a');
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);   // on the joined home: speaks for B too
  await finalFor(env, r++, 'p_a');
  const aListed = await listed(env, 'p_a');
  const aPushed = inbox.length - before;
  assert.equal((await click(env, '/p/p_c/note', { body: 'same flat?', home: 'p_c' })).status, 200);
  await ok(env, { run: RUN(r++), candidates: [{ a: 'p_a', b: 'p_c', reason: 'same building' }] });
  await sameNewest(env, raw);
  const kept = String(raw.prepare(`SELECT id FROM properties WHERE merged_into IS NULL`).get()!.id);
  await finalFor(env, r++, kept);
  const html = await page(env, kept);
  const o = { first, kept, homes: homes(raw), aListedBefore: aListed, aPushedBefore: aPushed, listed: await listed(env, kept), pushed: inbox.length - before - aPushed, lit: lit(html), lines: panelLines(html) };
  console.log('#', JSON.stringify(o));
  return o;
}

test('Not for me on the joined home A+B stands once A+B is joined with C, whichever ad the site saw first', async () => {
  const a = await nested('A');
  const c = await nested('C');
  assert.equal(a.aListedBefore, false, 'his No on A+B: off his list');
  assert.equal(c.aListedBefore, false, 'his No on A+B: off his list');
  assert.deepEqual([c.listed, c.pushed], [a.listed, a.pushed], `C seen first (C stays) vs A seen first (A stays): ${JSON.stringify(c)} vs ${JSON.stringify(a)}`);
});

test('the same, the other way round: A+B (No said on it) takes in C+D (No said on it, over a Yes on D)', async () => {
  // A+B: B Yes, then No on A after the join. C+D: D Yes, then No on C after the join. Then A and C.
  const out: any[] = [];
  for (const first of ['A', 'C'] as const) {
    const before = inbox.length;
    const { env, raw } = testDb();
    const ids = first === 'A' ? ['p_a', 'p_b', 'p_c', 'p_d'] : ['p_c', 'p_d', 'p_a', 'p_b'];
    const keys: Record<string, string> = { p_a: 'site-a:1', p_b: 'site-e:2', p_c: 'site-b:3', p_d: 'site-c:4' };
    const nums: Record<string, string> = { p_a: '1', p_b: '1A', p_c: '1B', p_d: '1C' };
    let r = 1;
    for (const id of ids) await ok(env, { run: RUN(r++), properties: [H(id, nums[id]!)], listings: [ad(keys[id]!, id)] });
    await finish(env);
    for (const [home, other] of [['p_a', 'p_b'], ['p_c', 'p_d']] as const) {
      assert.equal((await click(env, `/p/${home}/note`, { body: 'note', home })).status, 200);
      assert.equal((await click(env, `/p/${other}/react`, { thumb: '1', home: other })).status, 200);
      await ok(env, { run: RUN(r++), candidates: [{ a: home, b: other, reason: 'same building' }] });
      await sameNewest(env, raw);
      assert.equal((await click(env, `/p/${home}/react`, { thumb: '-1', home })).status, 200);
    }
    await ok(env, { run: RUN(r++), candidates: [{ a: 'p_a', b: 'p_c', reason: 'same building' }] });
    await sameNewest(env, raw);
    const kept = String(raw.prepare(`SELECT id FROM properties WHERE merged_into IS NULL`).get()!.id);
    await finalFor(env, r++, kept);
    const html = await page(env, kept);
    const o = { first, kept, homes: homes(raw), listed: await listed(env, kept), pushed: inbox.length - before, lit: lit(html), lines: panelLines(html) };
    console.log('#', JSON.stringify(o));
    out.push(o);
  }
  assert.deepEqual(out.map((o) => o.listed), [false, false], 'he said Not for me on both joined homes, after each join: nothing of his says Worth a visit any more');
});
