// What `house eval` reads: his answers that stand, each with the
// verdict he gave it on, and a judge's input by its hash. Both only read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, input, INPUT, post, seed, T0, testDb, verdict } from './lib/testdb.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

/** The owner's hunt's answers: contract 2 names the hunt of every read of answers. */
const ANSWERS = `/api/state?kind=answers&hunt=${OWNER_HUNT}`;

type Made = ReturnType<typeof testDb>;

/** Everything a read could change: every table's rows, and the counters the kept numbers follow. */
function everything(made: Made): string {
  const tables = made.raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all() as Array<{ name: string }>;
  return JSON.stringify(tables.map(({ name }) => [name, made.raw.prepare(`SELECT * FROM "${name}"`).all()]));
}

async function answered(made: Made): Promise<void> {
  const { env, raw } = made;
  await seed(env, 5);                                    // p_0..p_4; p_0's verdict is p_0:r_1:final, a maybe
  for (const [run, at, v] of [['r_2', T0 + 1000, { stage: 'assess', tier: 'opportunity', score: 81, judge_version: 'jv2' }],
    ['r_3', T0 + 2000, { stage: 'final', tier: 'maybe', score: 70, judge_version: 'jv2' }]] as const) {
    const res = await post(env, '/api/ingest', { run: { id: run, kind: 'normal', started: at, finished: at + 1 },
      verdicts: [verdict({ property_id: 'p_1', why: 'seeded', ...v })] });
    assert.equal(res.status, 200, await res.text());
  }
  raw.exec(`
    INSERT INTO reactions (property_id, verdict_id, at, thumb, reason, because, undone_at) VALUES
      ('p_0', 'p_0:r_1:final:${OWNER_HUNT}', 100, -1, 'price', NULL, 150),     -- taken back
      ('p_0', 'p_0:r_1:final:${OWNER_HUNT}', 200, -1, NULL, NULL, NULL),       -- the same moment as the next: the later row stands
      ('p_0', 'p_0:r_1:final:${OWNER_HUNT}', 200, 1, NULL, 'the garden', NULL),
      ('p_1', 'p_1:r_2:assess:${OWNER_HUNT}', 300, 1, NULL, NULL, NULL),       -- on the assessment, which is no longer the home's verdict
      ('p_1', 'p_1:r_3:final:${OWNER_HUNT}', 400, -1, NULL, NULL, 450),        -- later, and taken back
      ('p_2', NULL, 500, -1, NULL, NULL, NULL),                  -- no verdict was in front of him
      ('p_3', 'p_3:r_9:final:${OWNER_HUNT}', 600, 1, NULL, NULL, NULL),        -- a verdict that is not here
      ('p_4', 'p_0:r_1:final:${OWNER_HUNT}', 700, 1, NULL, NULL, 800);         -- his only answer, taken back
    UPDATE properties SET merged_into = 'p_3' WHERE id = 'p_2';`);
}

test('the run reads his answers that stand, each with the verdict he gave it on', async () => {
  const made = testDb();
  await answered(made);
  const before = everything(made);
  const res = await get(made.env, ANSWERS);
  assert.equal(res.status, 200);
  const page = await res.json() as { rows: any[]; next: string | null };
  assert.equal(page.next, null);
  assert.deepEqual(page.rows.map((r) => [r.property_id, r.answer.at, r.answer.thumb, r.answer.verdict_id, r.verdict?.id ?? null]), [
    ['p_0', 200, 1, `p_0:r_1:final:${OWNER_HUNT}`, `p_0:r_1:final:${OWNER_HUNT}`],
    ['p_1', 300, 1, `p_1:r_2:assess:${OWNER_HUNT}`, `p_1:r_2:assess:${OWNER_HUNT}`],
    ['p_2', 500, -1, null, null],                         // merged away since: his answer stays under the id he gave it on
    ['p_3', 600, 1, `p_3:r_9:final:${OWNER_HUNT}`, null],
  ], 'his latest answer that stands on each home; none on a home whose only answer he took back');
  const [p0, p1] = page.rows;
  assert.deepEqual(Object.keys(p0).sort(), ['answer', 'property_id', 'verdict']);
  assert.deepEqual(p0.answer, { id: p0.answer.id, at: 200, thumb: 1, reason: null, because: 'the garden', verdict_id: `p_0:r_1:final:${OWNER_HUNT}`, by: OWNER });
  assert.equal(typeof p0.answer.id, 'number');
  assert.deepEqual(p0.verdict, { id: `p_0:r_1:final:${OWNER_HUNT}`, stage: 'final', tier: 'maybe', score: 60, judge_version: 'jv1', input_hash: INPUT.hash });
  assert.deepEqual(p1.verdict, { id: `p_1:r_2:assess:${OWNER_HUNT}`, stage: 'assess', tier: 'opportunity', score: 81, judge_version: 'jv2', input_hash: INPUT.hash },
    'the verdict he answered on, not the one the home has now');
  assert.equal(everything(made), before, 'reading changes nothing');
});

test('his answers come 500 a page, by home', async () => {
  const made = testDb();
  const ins = made.raw.prepare(`INSERT INTO properties (id, first_seen, last_seen) VALUES (?, 1, 1)`);
  const react = made.raw.prepare(`INSERT INTO reactions (property_id, at, thumb) VALUES (?, 5, 1)`);
  for (let i = 0; i < 501; i++) {
    const id = `p_${String(i).padStart(4, '0')}`;
    ins.run(id);
    react.run(id);
  }
  const one = await (await get(made.env, ANSWERS)).json() as { rows: any[]; next: string | null };
  assert.equal(one.rows.length, 500);
  assert.equal(one.next, 'p_0499');
  const two = await (await get(made.env, `${ANSWERS}&after=${one.next}`)).json() as { rows: any[]; next: string | null };
  assert.deepEqual([two.rows.map((r) => r.property_id), two.next], [['p_0500'], null]);
});

test('the run reads a judge\'s input by its hash, exactly as it is stored', async () => {
  const made = testDb();
  const { env } = made;
  await seed(env, 1);
  const odd = input('{"description":"Ruime  woning, \\u00e9 \\n","price":495000,"é":"ü"}');
  assert.equal((await post(env, '/api/ingest', { run: { id: 'r_2', kind: 'normal', started: T0 + 1000, finished: T0 + 1001 }, inputs: [odd] })).status, 200);
  const before = everything(made);
  for (const i of [INPUT, odd]) {
    const res = await get(env, `/api/state?kind=input&hash=${i.hash}`);
    assert.equal(res.status, 200);
    const got = await res.json() as { hash: string; json: string; at: number };
    assert.deepEqual([got.hash, got.json, typeof got.at], [i.hash, i.json, 'number'], 'byte for byte');
  }
  const none = await get(env, `/api/state?kind=input&hash=${'0'.repeat(32)}`);
  assert.deepEqual([none.status, await none.json()], [404, { error: 'no such input' }]);
  for (const bad of ['', 'xyz', INPUT.hash.toUpperCase(), `${INPUT.hash}0`, INPUT.hash.slice(1), `${INPUT.hash.slice(0, 31)}g`]) {
    assert.equal((await get(env, `/api/state?kind=input&hash=${encodeURIComponent(bad)}`)).status, 400, bad);
  }
  assert.equal((await get(env, `/api/state?kind=input&hash=${INPUT.hash}`, '')).status, 401);
  assert.equal((await get(env, '/api/state?kind=answers', 'wrong')).status, 401);
  assert.equal(everything(made), before, 'reading changes nothing');
});

test('each of the two reads is one call to the database, and the answers one more for the hunt they name', async () => {
  const made = testDb();
  await answered(made);
  for (const [path, calls] of [[ANSWERS, 2], [`/api/state?kind=input&hash=${INPUT.hash}`, 1]] as const) {
    made.calls();
    assert.equal((await get(made.env, path)).status, 200);
    assert.equal(made.calls(), calls, path);
  }
});
