// Same home?: what the panel of a joined home says about the answer that stands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, verdict } from './lib/testdb.ts';
import { ad, click, finalFor, finish, H, listed, ok, page, panelLines, RUN, sameNewest, testDb, lit } from './same-home-common.ts';

/** A (Site A) seen first, B (Site E) later. He does `onB` on B, then `onA` on A; Same home (A stays). */
async function two(onA: string, onB: string, tierA = 'maybe') {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1')], listings: [ad('site-a:1', 'p_a')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: tierA })] });
  await ok(env, { run: RUN(2), properties: [H('p_b', '1A')], listings: [ad('site-e:2', 'p_b')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_b', tier: 'maybe' })] });
  await finish(env);
  for (const [id, did] of [['p_b', onB], ['p_a', onA]] as const) {
    const r = did === 'note' ? await click(env, `/p/${id}/note`, { body: 'ask about the roof', home: id }) : await click(env, `/p/${id}/react`, { thumb: did, home: id });
    assert.equal(r.status, 200);
  }
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  await sameNewest(env, raw);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a');
  return { env, raw };
}

test('Worth a visit on B, then Not for me on A, Same home within half an hour: the panel says both "Off your list" and "it stays on your Opportunities"', async () => {
  const { env } = await two('-1', '1');
  await finalFor(env, 4, 'p_a');
  const html = await page(env, 'p_a');
  const lines = panelLines(html);
  console.log('#', JSON.stringify({ listed: await listed(env, 'p_a'), lit: lit(html), lines }));
  assert.equal(await listed(env, 'p_a'), true);
  assert.ok(!(lines.includes('Off your list') && lines.some((l) => /stays on your Opportunities|that answer stands for this home/.test(l))), `the panel contradicts itself: ${JSON.stringify(lines)}`);
});

test('a joined home the judge put under "no": the panel says his Yes on the ad keeps it on his Opportunities, and it is not there', async () => {
  const { env } = await two('note', '1', 'no');
  const html = await page(env, 'p_a');
  const lines = panelLines(html);
  const on = await listed(env, 'p_a');
  console.log('#', JSON.stringify({ listed: on, lit: lit(html), lines }));
  if (lines.some((l) => /stays on your Opportunities/.test(l))) assert.equal(on, true, `the panel says "${lines.join(' | ')}" but the home is not on his Opportunities`);
});

test('a joined home whose ads are all gone: the panel says it stays on his Opportunities, and it is not there', async () => {
  const { env } = await two('note', '1');
  await ok(env, { run: RUN(5), properties: [{ ...H('p_a', '1'), status: 'gone' }] });
  const html = await page(env, 'p_a');
  const lines = panelLines(html);
  const on = await listed(env, 'p_a');
  console.log('#', JSON.stringify({ listed: on, lit: lit(html), lines }));
  if (lines.some((l) => /stays on your Opportunities/.test(l))) assert.equal(on, true, `the panel says "${lines.join(' | ')}" but the home is not on his Opportunities`);
});

test('own Yes, ad No; own No said after the join; own taken back after the join: no line', async () => {
  for (const [onA, onB, after] of [['1', '-1', null], ['note', '1', '-1'], ['1', '-1', '0']] as const) {
    const { env, raw } = await two(onA, onB);
    if (after === '-1') assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);
    if (after === '0') {
      const at = raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_a' AND undone_at IS NULL`).get()!.at;
      assert.equal((await click(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: String(at) })).status, 200);
    }
    const lines = panelLines(await page(env, 'p_a'));
    console.log('#', onA, onB, after, JSON.stringify(lines));
    assert.ok(!lines.some((l) => /you answered (worth a visit|not for me), so/.test(l)), JSON.stringify(lines));
  }
});

test('no own answer; Yes on one ad, No on another: the line names the Yes ad only', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1')], listings: [ad('site-a:1', 'p_a')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'maybe' })] });
  await ok(env, { run: RUN(2), properties: [H('p_b', '1A'), H('p_c', '1B')], listings: [ad('site-e:2', 'p_b'), ad('site-b:3', 'p_c')] });
  await finish(env);
  assert.equal((await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '-1', home: 'p_b' })).status, 200);
  assert.equal((await click(env, '/p/p_c/react', { thumb: '1', home: 'p_c' })).status, 200);
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }, { a: 'p_a', b: 'p_c', reason: 'same building' }] });
  for (const r of raw.prepare(`SELECT id FROM match_candidates ORDER BY id`).all() as any[]) assert.equal((await click(env, `/same/${r.id}`, { answer: 'same' })).status, 200);
  const lines = panelLines(await page(env, 'p_a'));
  console.log('#', JSON.stringify(lines));
  assert.deepEqual(lines, ['On the Site B ad you answered worth a visit: that answer stands for this home']);
});
