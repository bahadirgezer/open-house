// Same home?: taking a join apart and its Undo must give back the answer that stood.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, ntfyInbox, verdict } from './lib/testdb.ts';
import { ad, click, finalFor, finish, H, listed, ok, page, panelLines, RUN, sameNewest, testDb } from './same-home-common.ts';

const inbox = ntfyInbox();
const lastSame = (raw: any) => String(raw.prepare(`SELECT MAX(id) AS id FROM actions WHERE kind = 'same'`).get()!.id);

/** Worth a visit on B (Site E); a note on A (Site A, seen first); Same home (A stays); then Not for me on A: it speaks for B. */
async function joinedThenNo() {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1')], listings: [ad('site-a:1', 'p_a')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'maybe' })] });
  await ok(env, { run: RUN(2), properties: [H('p_b', '1A')], listings: [ad('site-e:2', 'p_b')] });
  await finish(env);
  assert.equal((await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' })).status, 200);
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  const pair = await sameNewest(env, raw);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a');
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);
  return { env, raw, pair };
}

test('Not this home on the Site E ad, then its Undo: the home is as it was, his No on it standing', async () => {
  const before = inbox.length;
  const { env, raw, pair } = await joinedThenNo();
  await finalFor(env, 4, 'p_a');
  const was = { listed: await listed(env, 'p_a'), pushed: inbox.length - before, lines: panelLines(await page(env, 'p_a')) };
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:2', home: 'p_a' })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, null);
  assert.equal((await click(env, `/same/${pair}`, { answer: 'undo', undoes: lastSame(raw), from: 'home', home: 'p_a' })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a', 'the Undo put the Site E ad back');
  await finalFor(env, 5, 'p_a');
  const now = { listed: await listed(env, 'p_a'), pushed: inbox.length - before, lines: panelLines(await page(env, 'p_a')) };
  console.log('# before Not this home:', JSON.stringify(was), '| after it and its Undo:', JSON.stringify(now));
  assert.deepEqual([now.listed, now.pushed], [was.listed, was.pushed], 'Not this home and its Undo changed which answer stands');
});

test('Two homes on the pair, then its Undo (on /same): the same', async () => {
  const before = inbox.length;
  const { env, raw, pair } = await joinedThenNo();
  await finalFor(env, 4, 'p_a');
  const was = { listed: await listed(env, 'p_a'), pushed: inbox.length - before };
  assert.equal((await click(env, `/same/${pair}`, { answer: 'different' })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, null);
  assert.equal((await click(env, `/same/${pair}`, { answer: 'undo', undoes: lastSame(raw) })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a');
  await finalFor(env, 5, 'p_a');
  const now = { listed: await listed(env, 'p_a'), pushed: inbox.length - before, lines: panelLines(await page(env, 'p_a')) };
  console.log('# before Two homes:', JSON.stringify(was), '| after it and its Undo:', JSON.stringify(now));
  assert.deepEqual([now.listed, now.pushed], [was.listed, was.pushed], 'Two homes and its Undo changed which answer stands');
});

test('taken apart, answered again on the ad while apart, then the Undo: his newer word on the ad stands beside the home\'s', async () => {
  const before = inbox.length;
  const { env, raw, pair } = await joinedThenNo();
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:2', home: 'p_a' })).status, 200);
  // On the Site E ad, its own home again: he takes back his Worth a visit and says it again, after his No on the home.
  const at = raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_b' AND undone_at IS NULL`).get()!.at;
  assert.equal((await click(env, '/p/p_b/react', { thumb: '0', home: 'p_b', was: String(at) })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' })).status, 200);
  assert.equal((await click(env, `/same/${pair}`, { answer: 'undo', undoes: lastSame(raw), from: 'home', home: 'p_a' })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a', 'the Undo put the Site E ad back');
  await finalFor(env, 5, 'p_a');
  assert.equal(await listed(env, 'p_a'), true, 'his Worth a visit on the ad is newer than the No that once spoke for it');
  // Not pushed: taking a home apart marks it told (he is looking at it himself), and the Undo carries the mark back.
  assert.equal(inbox.length - before, 0);
});
