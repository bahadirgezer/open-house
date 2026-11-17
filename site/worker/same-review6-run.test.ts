// Same home?: the run's merges (stamped run.started) and the legacy merges (no joins rows).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, verdict } from './lib/testdb.ts';
import { ad, click, finalFor, finish, H, listed, ok, page, panelLines, RUN, testDb } from './same-home-common.ts';

test('the run merges only homes he never acted on, so its early stamp never silences an answer', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1'), H('p_b', '1A')], listings: [ad('site-a:1', 'p_a'), ad('site-e:2', 'p_b')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'maybe' })] });
  await finish(env);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' })).status, 200);
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);
  // A run that started before both answers sends: B into A. He acted on B: held.
  const res: any = await ok(env, { run: { ...RUN(2), started: Date.now() - 3_000_000 }, merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  console.log('# held:', JSON.stringify(res.held ?? res));
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, null);
  // A third ad, never touched, merged by such a run into A: joined, stamped before his No on A; nothing of his on it to silence.
  await ok(env, { run: RUN(3), properties: [H('p_c', '1B')], listings: [ad('site-b:3', 'p_c')] });
  await ok(env, { run: { ...RUN(4), started: Date.now() - 3_000_000 }, merges: [{ from: 'p_c', into: 'p_a', rule: 'place and facts' }] });
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_c'`).get()!.merged_into, 'p_a');
  console.log('# joins:', JSON.stringify(raw.prepare(`SELECT kind, kept, absorbed, at < (SELECT MIN(at) FROM reactions) AS stamped_before_his_answers FROM joins`).all()));
  await finalFor(env, 5, 'p_a');
  assert.equal(await listed(env, 'p_a'), false, 'his No on A stands');
});

test('a merge from before joins (no joins row) with an answer on the ad: counts until he answers on the home', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1'), H('p_x', '1X')], listings: [ad('site-a:1', 'p_a'), ad('site-e:9', 'p_x')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'maybe' })] });
  await finish(env);
  assert.equal((await click(env, '/p/p_x/react', { thumb: '-1', home: 'p_x' })).status, 200);
  raw.exec(`UPDATE properties SET merged_into = 'p_a' WHERE id = 'p_x'; UPDATE listings SET property_id = 'p_a' WHERE key = 'site-e:9'`);
  await finalFor(env, 2, 'p_a');
  const off = await listed(env, 'p_a');
  const lines = panelLines(await page(env, 'p_a'));
  assert.equal((await click(env, '/p/p_a/react', { thumb: '1', home: 'p_a' })).status, 200);
  const on = await listed(env, 'p_a');
  console.log('# legacy: before his answer on the home, listed', off, JSON.stringify(lines), '| after Worth a visit on it, listed', on);
  assert.deepEqual([off, on], [false, true]);
});
