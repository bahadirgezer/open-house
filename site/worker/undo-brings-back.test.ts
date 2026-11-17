// His Undo beside a fresh answer takes back that tap as if he had never made it: what stood before
// it stands again. The answer it replaced is his answer again, the home's step is what it was, and
// an answer on an ad joined into the home, which the tap spoke over, counts again. Tapping the lit
// answer again is another thing: it takes the answer back from then on. Made-up homes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntfyInbox, stepNow } from './lib/testdb.ts';
import { answersThatCount, huntSql, notTurnedAway } from './store.ts';
import { ad, click, finish, H, ok, page, RUN, testDb } from './same-home-common.ts';
import { OWNER_HUNT } from './people.ts';

/** The owner's rule for a home still on their lists (store.ts notTurnedAway). */
const NOT_TURNED_AWAY = notTurnedAway(huntSql(OWNER_HUNT));

ntfyInbox();
const counted = async (env: any, id: string) => (await answersThatCount(env, OWNER_HUNT, id)).map((r) => `${r.id}:${r.thumb}`).sort().join(' ');
const off = (raw: any, id: string) => raw.prepare(`SELECT COUNT(*) AS n FROM properties p WHERE p.id = ? AND ${NOT_TURNED_AWAY}`).get(id)!.n === 0;
const latestAt = (raw: any, id: string) => String(raw.prepare(`SELECT at FROM reactions WHERE property_id = ? AND undone_at IS NULL ORDER BY at DESC, id DESC LIMIT 1`).get(id)?.at ?? '');
const step = (raw: any, id: string) => stepNow(raw, id);
const lastUndo = (raw: any) => JSON.parse(String(raw.prepare(`SELECT data FROM actions WHERE kind = 'undo' ORDER BY id DESC LIMIT 1`).get()!.data));

/** A (Site A) seen first, then B (Site E), each a home of its own with a note. */
async function two() {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1')], listings: [ad('site-a:1', 'p_a')] });
  await ok(env, { run: RUN(2), properties: [H('p_b', '2')], listings: [ad('site-e:2', 'p_b')] });
  await finish(env);
  for (const id of ['p_a', 'p_b']) assert.equal((await click(env, `/p/${id}/note`, { body: 'seen', home: id })).status, 200);
  return { env, raw };
}
/** Not for me on the Site E ad, then Same home: the ad into A, which it keeps off his lists. */
async function joinedWithNo() {
  const { env, raw } = await two();
  assert.equal((await click(env, '/p/p_b/react', { thumb: '-1', home: 'p_b' })).status, 200);
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  const pair = Number(raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id);
  assert.equal((await click(env, `/same/${pair}`, { answer: 'same' })).status, 200);
  assert.equal(String(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into), 'p_a');
  assert.ok(off(raw, 'p_a'), 'his No on the ad keeps the home off his lists');
  return { env, raw };
}

test('Undo of a mistaken answer on a joined home: his answer on its ad stands again', async () => {
  const { env, raw } = await joinedWithNo();
  assert.equal((await click(env, '/p/p_a/react', { thumb: '1', home: 'p_a' })).status, 200);   // Worth a visit, by mistake
  assert.ok(!off(raw, 'p_a'));
  const yes = latestAt(raw, 'p_a');
  assert.equal((await click(env, '/p/p_a/undo', { at: yes, home: 'p_a' })).status, 200);       // Undo
  assert.equal(await counted(env, 'p_a'), 'p_b:-1', 'his No on the Site E ad stands again');
  assert.ok(off(raw, 'p_a'), 'and the home is off his lists again');
  assert.deepEqual(lastUndo(raw), { reaction_at: Number(yes), how: 'undo', restores: null });
});

test('a Worth a visit put in place of his Not for me by mistake, undone: Not for me stands again, and the home is off his lists', async () => {
  const { env, raw } = await two();
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);  // Not for me
  const no = latestAt(raw, 'p_a');
  assert.equal(step(raw, 'p_a'), null);
  assert.equal((await click(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: no })).status, 200);   // Worth a visit instead, by mistake
  const yes = latestAt(raw, 'p_a');
  assert.equal(step(raw, 'p_a'), 'watching');
  assert.deepEqual(lastUndo(raw), { reaction_at: Number(no), how: 'answer', restores: null }, 'the record says the Yes took its place');
  assert.equal((await click(env, '/p/p_a/undo', { at: yes, home: 'p_a' })).status, 200);       // Undo
  assert.equal(latestAt(raw, 'p_a'), no, 'his Not for me stands again, as said then');
  assert.equal(step(raw, 'p_a'), null, 'no step, as before');
  assert.ok(off(raw, 'p_a'));
  assert.deepEqual(lastUndo(raw), { reaction_at: Number(yes), how: 'undo', restores: Number(no) }, 'and that the Undo put it back');
  assert.match(await page(env, 'p_a'), /You: undid it, back to not for me/);
});

test('a Not for me put in place of his Worth a visit by mistake, undone: Worth a visit and its step stand again', async () => {
  const { env, raw } = await two();
  assert.equal((await click(env, '/p/p_a/react', { thumb: '1', home: 'p_a' })).status, 200);   // Worth a visit
  const yes = latestAt(raw, 'p_a');
  assert.equal(step(raw, 'p_a'), 'watching');
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: yes })).status, 200);   // Not for me instead, by mistake
  assert.equal(step(raw, 'p_a'), 'passed');
  assert.ok(off(raw, 'p_a'));
  assert.equal((await click(env, '/p/p_a/undo', { at: latestAt(raw, 'p_a'), home: 'p_a' })).status, 200);   // Undo
  assert.equal(latestAt(raw, 'p_a'), yes, 'his Worth a visit stands again');
  assert.equal(step(raw, 'p_a'), 'watching', 'and its step');
  assert.ok(!off(raw, 'p_a'));
  assert.match(await page(env, 'p_a'), /You: undid it, back to worth a visit/);
});

test('tapping the lit answer again is not Undo: it takes the answer back from then on, for the ad joined in too', async () => {
  const { env, raw } = await joinedWithNo();
  assert.equal((await click(env, '/p/p_a/react', { thumb: '1', home: 'p_a' })).status, 200);
  const yes = latestAt(raw, 'p_a');
  assert.equal((await click(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: yes })).status, 200);   // the lit Worth a visit, tapped again
  assert.equal(await counted(env, 'p_a'), '', 'nothing stands: what he did on the home since the join speaks for the ad');
  assert.ok(!off(raw, 'p_a'));
  assert.deepEqual(lastUndo(raw), { reaction_at: Number(yes), how: 'take-back', restores: null });
  assert.match(await page(env, 'p_a'), /You: took your answer back/);
});
