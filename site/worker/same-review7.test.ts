// The same-home question: what he said on a home speaks only for the ads that
// are in it now, found by following each ad's own joins upward, and a list never reads every join.
// Made-up homes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntfyInbox } from './lib/testdb.ts';
import { answersThatCount, huntSql, notTurnedAway, opportunitiesToPush } from './store.ts';
import { ad, click, finish, H, ok, RUN, testDb } from './same-home-common.ts';
import { OWNER_HUNT } from './people.ts';

/** The owner's rule for a home still on their lists (store.ts notTurnedAway). */
const NOT_TURNED_AWAY = notTurnedAway(huntSql(OWNER_HUNT));

ntfyInbox();
const top = (raw: any, id: string) => String(raw.prepare(`SELECT COALESCE(merged_into, id) AS t FROM properties WHERE id = ?`).get(id)!.t);
const stands = async (env: any, id: string) => { const c = await answersThatCount(env, OWNER_HUNT, id); return c.length ? Math.max(...c.map((r) => r.thumb)) : null; };
async function pairOf(env: any, raw: any, r: number, a: string, b: string) {
  await ok(env, { run: RUN(r), candidates: [{ a, b, reason: 'same building' }] });
  return Number(raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id);
}

test('an ad put back into a home by Undo is not spoken for by a home it has left', async () => {
  const { env, raw } = testDb();
  // Seen first to last: D (Site B), C (Site C), A (Site A), B (Site E).
  let r = 1;
  for (const [id, n, key] of [['p_d', '4', 'site-b:4'], ['p_c', '3', 'site-c:3'], ['p_a', '1', 'site-a:1'], ['p_b', '2', 'site-e:2']] as const) {
    await ok(env, { run: RUN(r++), properties: [H(id, n)], listings: [ad(key, id)] });
  }
  await finish(env);
  for (const id of ['p_a', 'p_c', 'p_d']) assert.equal((await click(env, `/p/${id}/note`, { body: 'seen', home: id })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '-1', home: 'p_b' })).status, 200);       // Not for me on the Site E ad
  const bd = await pairOf(env, raw, r++, 'p_b', 'p_d');
  assert.equal((await click(env, `/same/${bd}`, { answer: 'same' })).status, 200);                  // the Site E ad into D
  assert.equal((await click(env, `/same/${bd}`, { answer: 'different' })).status, 200);             // Two homes, a moment later
  const ab = await pairOf(env, raw, r++, 'p_a', 'p_b');
  assert.equal((await click(env, `/same/${ab}`, { answer: 'same' })).status, 200);                  // the Site E ad into A
  const ac = await pairOf(env, raw, r++, 'p_a', 'p_c');
  assert.equal((await click(env, `/same/${ac}`, { answer: 'same' })).status, 200);                  // A into C, the Site E ad along
  assert.equal(top(raw, 'p_b'), 'p_c');
  assert.equal((await click(env, '/p/p_c/react', { thumb: '1', home: 'p_c' })).status, 200);       // Worth a visit on C: it speaks for the ad there
  assert.equal(await stands(env, 'p_c'), 1);
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-e:2', home: 'p_c' })).status, 200);   // Not this home: the Site E ad leaves C
  assert.equal(top(raw, 'p_b'), 'p_b');
  assert.equal(await stands(env, 'p_b'), -1, 'alone, his No on the Site E ad stands');
  // Undo of his Two homes on (Site E, D): the Site E ad goes back into D, as it was.
  const two = String(raw.prepare(`SELECT MAX(id) AS id FROM actions WHERE kind = 'same' AND json_extract(data, '$.pair') = ?`).get(bd)!.id);
  assert.equal((await click(env, `/same/${bd}`, { answer: 'undo', undoes: two })).status, 200);
  assert.equal(top(raw, 'p_b'), 'p_d', 'the Undo put the Site E ad back into D');
  assert.equal(await stands(env, 'p_d'), -1, 'nothing said on D since: his No on the Site E ad stands, not his Yes on C, a home it has left');
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM properties p WHERE p.id = 'p_d' AND ${NOT_TURNED_AWAY}`).get()!.n, 0, 'and D is off his lists');
  // What he says now on C, a home the Site E ad has left, never speaks for it.
  const was = String(raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_c' AND undone_at IS NULL ORDER BY at DESC LIMIT 1`).get()!.at);
  assert.equal((await click(env, '/p/p_c/react', { thumb: '0', home: 'p_c', was })).status, 200);
  const back = String(raw.prepare(`SELECT MAX(undone_at) AS t FROM reactions WHERE property_id = 'p_c'`).get()!.t);
  assert.equal((await click(env, '/p/p_c/react', { thumb: '1', home: 'p_c', was: back })).status, 200);
  assert.equal(await stands(env, 'p_d'), -1, 'C, which the Site E ad has left, does not speak for it');
});

// What a list costs must not grow with every join there is: each ad's homes are found through
// the joins that hold it (joins_absorbed), and whether a join still holds through joins_undoes.
// Inside a list each ad's way up is asked again, and an index SQLite builds for the asking
// (AUTOMATIC) is built from every join each time: that reads them all too.
function everyJoinRead(raw: any, sql: string, args: unknown[]) {
  const aliases = new Set([...sql.matchAll(/\bjoins\s+(?:AS\s+)?([a-z]\w*)/gi)].map((m) => m[1]!));
  const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail);
  // The near-miss rule opens two inputs by their hash, for a home near the line (store.ts NEWS): no join is in them.
  const bad = plan.filter((d) => (/VIRTUAL TABLE/.test(d) && !/^(SCAN|SEARCH) of_input\b/.test(d)) || /^SCAN joins\b/.test(d)
    || [...aliases].some((a) => new RegExp(`^(SCAN ${a}\\b|SEARCH ${a} USING AUTOMATIC)`).test(d)));
  return { plan, bad };
}
/** The statement a store function sends, and what it binds, without running it. */
async function sent(call: (env: any) => Promise<unknown>) {
  let sql = '', args: unknown[] = [];
  const st: any = { bind: (...a: unknown[]) => { args = a; return st; }, all: async () => ({ results: [] }), first: async () => null };
  await call({ DB: { prepare: (s: string) => { sql = s; return st; } } });
  return { sql, args };
}

test('a list, a home\'s page and the push read the joins through their indexes only: no join is read for an ad it does not hold', async () => {
  const { raw } = testDb();
  const statements: Array<[string, { sql: string; args: unknown[] }]> = [
    ['the list', { sql: `SELECT p.id FROM properties p WHERE p.merged_into IS NULL AND ${NOT_TURNED_AWAY}`, args: [] }],
    ["a home's page", await sent((env) => answersThatCount(env, OWNER_HUNT, 'p_x'))],
    ['the push', await sent((env) => opportunitiesToPush(env, 5))],
  ];
  for (const [what, { sql, args }] of statements) {
    assert.ok(/\bjoins\b/.test(sql), `${what}: reads the joins`);
    const { plan, bad } = everyJoinRead(raw, sql, args);
    assert.deepEqual(bad, [], `${what}:\n${plan.join('\n')}`);
  }
});
