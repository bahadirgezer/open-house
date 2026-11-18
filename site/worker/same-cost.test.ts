// The pairs that wait are read on every page that shows the "Same home?" row. A pair waits only
// while no other pair holds his answer about the same two homes; that check must look at the
// decided pairs alone, by an index. Read the other way it reads every pair for every pair, on
// every page, and a few pages can use up what a free database may read in a day.
//
// The decided pairs themselves are read once a statement too: a list of the two homes each is
// about, which every pair looks itself up in. Read for each pair anew, each answer he gave made
// every pair that waits read about seven more rows, every time the rule was asked.
//
// And the rule is asked once per change: a call reads many rows, there are many calls a day, and
// a world would ask it in each of its four statements. Which pairs wait
// is worked out once after each write of the run or answer of his (lib/cache.ts), every page
// that shows a count or a row reads that, and a world (same.ts worldStatements: the pairs, then
// their homes, the joins standing there and their ads) is read by the pairs' ids.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './lib/testdb.ts';
import { pairPage, waitingIds, waitingRow, WAITING, WAITING_ROWS } from './same.ts';

type Env = Parameters<typeof waitingRow>[0];
type Sent = { sql: string; args: unknown[] };

const plan = (sql: string, args: unknown[] = []): string[] => {
  const { raw } = testDb();
  return (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail);
};

test('the waiting check reads the decided pairs by their index, not every pair', () => {
  const others = plan(`SELECT m.id FROM match_candidates m WHERE ${WAITING}`).filter((d) => /\bd\b/.test(d));
  assert.ok(others.length > 0, 'the plan names the other pairs, d');
  for (const d of others) assert.match(d, /USING (COVERING )?INDEX match_candidates_decided/, d);
});

test('the waiting check reads the decided pairs once, not once for every pair it looks at', () => {
  const { raw } = testDb();
  const rows = raw.prepare(`EXPLAIN QUERY PLAN SELECT m.id FROM match_candidates m WHERE ${WAITING}`).all() as Array<{ id: number; parent: number; detail: string }>;
  const at = new Map(rows.map((r) => [r.id, r]));
  const above = (r: { parent: number }): string[] => { const p = at.get(r.parent); return p ? [p.detail, ...above(p)] : []; };
  const others = rows.filter((r) => /\bd\b/.test(r.detail));
  assert.ok(others.length > 0, 'the plan names the other pairs, d');
  // Inside nothing that is asked again for each pair m: a correlated subquery runs once a row.
  for (const d of others) assert.deepEqual(above(d).filter((x) => /CORRELATED/.test(x)), [], d.detail);
});

test('a pair waits while no other pair holds his answer about its two homes, whichever way round, and whatever ids that pair was raised under', async () => {
  const { env, raw } = testDb();
  const home = raw.prepare(`INSERT INTO properties (id, postcode, price, merged_into, first_seen, last_seen) VALUES (?, '2800', 400000, ?, 1000, 1000)`);
  const ad = raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
                          VALUES (?, ?, 'site-a', ?, 'https://x/', '{}', 'h', 'r', 1000, 1000)`);
  const pair = (a: string, b: string, adsA: string[], adsB: string[], decided: string | null = null) => Number(raw.prepare(
    `INSERT INTO match_candidates (a, b, reason, at, ads_a, ads_b, decided, decided_at, his_at, apart)
     VALUES (?, ?, 'same place', 1000, ?, ?, ?, ?, ?, ?) RETURNING id`).get(a, b, JSON.stringify(adsA), JSON.stringify(adsB), decided,
    decided && 2000, decided && 2000, decided === 'different' ? 1 : 0)!.id);
  for (const id of ['p_a', 'p_b', 'p_c', 'p_d', 'p_e', 'p_f']) { home.run(id, null); ad.run(`site-a:${id}`, id, id); }
  // Homes merged since into p_a, p_b, p_c and p_d: their ads are there now.
  for (const [id, into] of [['p_w', 'p_a'], ['p_x', 'p_b'], ['p_y', 'p_c'], ['p_z', 'p_d']]) { home.run(id, into); ad.run(`site-a:${id}`, into, id); }
  const ab = pair('p_a', 'p_b', ['site-a:p_a'], ['site-a:p_b']);
  const cd = pair('p_c', 'p_d', ['site-a:p_c'], ['site-a:p_d']);
  const ef = pair('p_e', 'p_f', ['site-a:p_e'], ['site-a:p_f']);
  assert.deepEqual(await waitingIds(env), [ab, cd, ef]);
  // His answers, on pairs raised under the ids of the homes merged away. A side with no ad is in no home.
  pair('p_w', 'p_x', ['site-a:p_w'], ['site-a:p_x'], 'different');     // p_a and p_b
  pair('p_y', 'p_z', ['site-a:p_z'], ['site-a:p_y'], 'different');     // p_d and p_c, the other way round
  pair('p_e', 'p_w', [], ['site-a:p_f'], 'different');                  // nothing and p_f
  assert.deepEqual(await waitingIds(env), [ef]);
});

/** The statements a read sends, caught on their way: nothing is run, and every one finds nothing
 *  (so what is kept once per change is not there, and is worked out). */
async function sent(read: (env: Env) => Promise<unknown>): Promise<Sent[]> {
  const got: Sent[] = [];
  const statement = (sql: string, args: unknown[] = []): unknown => {
    const s = { sql, args };
    return { ...s, bind: (...next: unknown[]) => statement(sql, next),
      first: async () => { got.push(s); return null; }, all: async () => { got.push(s); return { results: [] }; }, run: async () => { got.push(s); return { meta: {} }; } };
  };
  const DB = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: Sent[]) => { got.push(...list.map(({ sql, args }) => ({ sql, args }))); return list.map(() => ({ results: [] })); },
  };
  await read({ DB } as unknown as Env);
  return got;
}
/** How many times a statement asks the waiting rule: the times its plan looks at the decided pairs, d. */
const asks = (s: Sent): number => plan(s.sql, s.args).filter((d) => /\bd\b.*match_candidates_decided/.test(d)).length;

test('the waiting rule is asked once, by what is kept once per change; a world is read by its pairs\' ids', async () => {
  for (const [what, read] of [['the row on Today', waitingRow], ['the first pair that waits', (env: Env) => pairPage(env, null)]] as const) {
    const all = await sent(read);
    const asking = all.filter((s) => asks(s) > 0);
    assert.equal(asking.length, 1, `${what}: one statement asks the rule`);
    assert.equal(asks(asking[0]!), 1, `${what}: once`);
    // It also reads where each is, for the screens of the stack (lib/screens.ts): the same one statement.
    assert.equal(asking[0]!.sql, WAITING_ROWS, `${what}: the statement that works out every pair that waits`);
    const world = all.filter((s) => /^(WITH shown|SELECT m\.id, m\.a, m\.b)/.test(s.sql));
    assert.equal(world.length, 4, `${what}: the pairs, their homes, the joins standing there, their ads`);
    for (const s of world) assert.ok(plan(s.sql, s.args).some((d) => /^SEARCH m USING INTEGER PRIMARY KEY/.test(d)), `${what}: by id: ${s.sql.slice(0, 60)}`);
  }
});

test('the open pairs are walked by their index, in the stack\'s order: not every pair', () => {
  const steps = plan(`SELECT m.id FROM match_candidates m WHERE ${WAITING} ORDER BY m.at, m.id`);
  assert.match(steps[0]!, /^SCAN m USING INDEX match_candidates_open\b/, steps[0]);
  assert.ok(!steps.some((d) => /^SCAN m\b(?! USING INDEX match_candidates_open)/.test(d)), steps.join('\n'));
  assert.ok(!steps.some((d) => /USE TEMP B-TREE FOR ORDER BY/.test(d) && !/SUBQUERY|LIST SUBQUERY/.test(d)), 'in the index\'s order');
});

test('the pairs that wait, with where each is, are walked by their index in the stack\'s order; each home by its id', () => {
  const steps = plan(WAITING_ROWS);
  assert.match(steps[0]!, /^SCAN m USING INDEX match_candidates_open\b/, steps.join('\n'));
  assert.ok(!steps.some((d) => /^SCAN (m|pa|pb)\b(?! USING INDEX match_candidates_open)/.test(d)), steps.join('\n'));
  assert.ok(steps.some((d) => /^SEARCH pa USING INDEX sqlite_autoindex_properties_1|^SEARCH pa USING INTEGER PRIMARY KEY|^SEARCH pa USING (COVERING )?INDEX/.test(d)), steps.join('\n'));
  assert.ok(!steps.some((d) => /USE TEMP B-TREE FOR ORDER BY/.test(d) && !/SUBQUERY|LIST SUBQUERY/.test(d)), 'in the index\'s order');
});

test('the row on Today reads the first pair that waits, with its homes and ads, and counts every one that waits', async () => {
  const { env, raw } = testDb();
  // 55 pairs that wait, two homes of one ad each, the oldest first: the row counts 55, as the pair page does ("1 of 55").
  const home = raw.prepare(`INSERT INTO properties (id, postcode, price, first_seen, last_seen) VALUES (?, '2800', 400000, 1000, 1000)`);
  const ad = raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
                          VALUES (?, ?, 'site-a', ?, 'https://x/', '{}', 'h', 'r', 1000, 1000)`);
  const pair = raw.prepare(`INSERT INTO match_candidates (a, b, reason, at, ads_a, ads_b) VALUES (?, ?, 'same place', ?, ?, ?)`);
  for (let i = 0; i < 55; i++) {
    const [a, b] = [`p_${String(i).padStart(2, '0')}a`, `p_${String(i).padStart(2, '0')}b`];
    for (const id of [a, b]) { home.run(id); ad.run(`site-a:${id}`, id, id); }
    pair.run(a, b, 1_000 + i, JSON.stringify([`site-a:${a}`]), JSON.stringify([`site-a:${b}`]));
  }
  const { world: w, waiting } = await waitingRow(env);
  assert.equal(waiting.ids.length, 55, 'every one that waits');
  assert.equal(waiting.screens.length, 55, 'each a screen of its own: no two at one address');
  assert.deepEqual(waiting.ids, (raw.prepare(`SELECT id FROM match_candidates ORDER BY at, id`).all() as Array<{ id: number }>).map((r) => r.id), 'the oldest first');
  assert.deepEqual(w.pairs.map((p) => p.id), [waiting.ids[0]], 'the first, with its sides');
  assert.deepEqual([...w.homes.keys()].sort(), ['p_00a', 'p_00b']);
  assert.deepEqual(w.ads.map((x) => x.property_id).sort(), ['p_00a', 'p_00b']);
});
