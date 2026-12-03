// Contract 2's writes: every verdict and proposal
// names its hunt, a hunt the site holds and the key may write; a run says each hunt's versions once,
// in run.hunts, and never at its top; a final call stands only on its own hunt's assessment; another
// hunt's final is current there and never pushed; a skipped row keeps the facts it was skipped for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { get, INPUT, ntfyInbox, postAsIs, seedHunt, seedPerson, T0, taught, testDb, verdict } from './lib/testdb.ts';
import { CONTRACT, HELD_BACK, ingest, Refused, runHuntStatement, UPKEEP_STEPS } from './store.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

ntfyInbox(() => false);   // ntfy refuses: a claimed push stays due, for the tests to see
const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
const HOUR = 3_600_000;
const JV = 'a1b2c3d4e5f6';
const SV = '0f1e2d3c4b5a';
type Env = ReturnType<typeof testDb>['env'];
const ALL = { hunts: 'all' as const };
/** A search as a suggestion sends it: the whole search, as JSON. */
const SEARCH = JSON.stringify({ types: ['house'], postcodes: ['2800'], price_min: null, price_max: null, bedrooms_min: null });

const home = (id: string) => ({ id, postcode: '2800', price: 400000, bedrooms: 2, living_m2: 90, status: 'for_sale' });
const rows = (raw: DatabaseSync, sql: string) => raw.prepare(sql).all().map((r) => ({ ...(r as object) }));
/** Run `n`, finished: it holds no lease, so the next can follow it. */
const RUN = (n: number, over: Record<string, unknown> = {}) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000, ...over });
/** A batch exactly as given, contract 2 unless it says another. */
const send = (env: Env, body: Record<string, unknown>) => postAsIs(env, '/api/ingest', { contract: CONTRACT, ...body });
const error = async (res: Response) => ((await res.json()) as { error: string }).error;

/** Mom's hunt beside the owner's, the owner helping in it; her search and guidance at versions 7 and 8. */
async function seeded() {
  const made = testDb();
  const { env, raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [OWNER, false, 2]] });
  raw.prepare(`INSERT INTO scopes (version, at, author, json, hunt_id, person_id) VALUES (7, 1, 'him', ?, ?, ?)`)
    .run(SEARCH, MOMS, MOM);
  raw.prepare(`INSERT INTO preferences (version, at, author, text, hunt_id, person_id) VALUES (8, 1, 'him', 'A garden.', ?, ?)`).run(MOMS, MOM);
  assert.equal((await send(env, { run: RUN(0), properties: [home('p_1'), home('p_2')], inputs: [INPUT] })).status, 200);
  return made;
}

test('another contract is refused whole', async () => {
  const { env, raw } = await seeded();
  for (const [path, body] of [
    ['/api/ingest', { contract: 1, run: RUN(1), properties: [home('p_9')] }],
    ['/api/run/start', { ...RUN(2), contract: 1 }],
    ['/api/run/start', { ...RUN(3) }],
  ] as Array<[string, Record<string, unknown>]>) {
    const res = await postAsIs(env, path, body);
    assert.equal(res.status, 400, `${path} ${JSON.stringify(body.contract)}`);
    assert.match(await error(res), /^this site speaks contract 2/);
  }
  assert.deepEqual(rows(raw, `SELECT id FROM runs ORDER BY id`), [{ id: 'r_0' }], 'nothing stored');
  assert.deepEqual(rows(raw, `SELECT id FROM properties WHERE id = 'p_9'`), []);
});

test('a verdict needs a hunt the site holds and the key may write', async () => {
  const { env, raw } = await seeded();
  const batch = (hunt: unknown) => ({ contract: CONTRACT, run: RUN(1), properties: [home('p_7')], inputs: [INPUT],
    verdicts: [verdict({ property_id: 'p_1', stage: 'assess', tier: 'maybe', hunt })] });
  const none = await postAsIs(env, '/api/ingest', batch(undefined));
  assert.equal(none.status, 400);
  assert.equal(await error(none), 'verdict for p_1: "hunt" is required, the hunt it judged for');
  for (const [key, hunt] of [[ALL, 'h_nope0000000'], [ALL, 'h_nope000000'], [{ hunts: [OWNER_HUNT] }, MOMS], [ALL, OWNER_HUNT.toUpperCase()]] as const) {
    await assert.rejects(ingest(env, key, batch(hunt), Date.now()),
      (e: unknown) => e instanceof Refused && e.status === 400 && e.message === `verdict for p_1: no hunt ${hunt}`, `${hunt}`);
  }
  assert.deepEqual(rows(raw, `SELECT id FROM verdicts`), [], 'nothing of the batch is stored');
  assert.deepEqual(rows(raw, `SELECT id FROM properties WHERE id = 'p_7'`), []);
  assert.deepEqual(rows(raw, `SELECT id FROM runs WHERE id = 'r_1'`), []);
});

test('two hunts\' verdicts on one home in one run are two verdicts', async () => {
  const { env, raw } = await seeded();
  const hers = verdict({ property_id: 'p_1', stage: 'assess', tier: 'opportunity', score: 80, hunt: MOMS });
  const res = await send(env, { run: RUN(1), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_1', stage: 'assess', tier: 'maybe', score: 50 }), hers] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(rows(raw, `SELECT id, hunt_id, current FROM verdicts ORDER BY id`), [
    { id: `p_1:r_1:assess:${MOMS}`, hunt_id: MOMS, current: 1 },
    { id: `p_1:r_1:assess:${OWNER_HUNT}`, hunt_id: OWNER_HUNT, current: 1 },
  ]);
  const again = await send(env, { run: RUN(1), inputs: [INPUT], verdicts: [{ ...hers, score: 81 }] });
  assert.equal(again.status, 409);
  assert.match(await error(again), new RegExp(`^verdict p_1:r_1:assess:${MOMS}: already stored with other content`));
  assert.equal((await send(env, { run: RUN(1), inputs: [INPUT], verdicts: [hers] })).status, 200, 'the same again lands where it landed');
});

test('a verdict replaces only its own hunt\'s current one', async () => {
  const { env, raw } = await seeded();
  await send(env, { run: RUN(1), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_1', stage: 'assess', tier: 'maybe' }),
    verdict({ property_id: 'p_1', stage: 'assess', tier: 'maybe', hunt: MOMS })] });
  const res = await send(env, { run: RUN(2), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_1', stage: 'assess', tier: 'no', score: 10, hunt: MOMS })] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(rows(raw, `SELECT id FROM verdicts WHERE current = 1 ORDER BY id`), [{ id: `p_1:r_1:assess:${OWNER_HUNT}` }, { id: `p_1:r_2:assess:${MOMS}` }]);
});

test('a final stands on its own hunt\'s assessment, even on one shared input', async () => {
  const { env, raw } = await seeded();
  const ownersOpportunity = verdict({ property_id: 'p_1', stage: 'assess', tier: 'opportunity', score: 80 });
  const momsMaybe = verdict({ property_id: 'p_1', stage: 'assess', tier: 'maybe', score: 55, hunt: MOMS });
  const momsFinal = verdict({ property_id: 'p_1', stage: 'final', tier: 'opportunity', score: 85, hunt: MOMS });
  for (const order of [[ownersOpportunity, momsMaybe, momsFinal], [momsFinal, momsMaybe, ownersOpportunity]]) {
    const res = await send(env, { run: RUN(1), inputs: [INPUT], verdicts: order });
    assert.equal(res.status, 400);
    assert.match(await error(res), new RegExp(`^verdict for p_1 in hunt ${MOMS}: a final call stands only on the assessor's opportunity`));
  }
  assert.deepEqual(rows(raw, `SELECT id FROM verdicts`), []);
  const momsOpportunity = { ...momsMaybe, tier: 'opportunity', score: 75 };
  for (const [n, order] of [[2, [momsOpportunity, momsFinal]], [3, [momsFinal, momsOpportunity]]] as const) {
    const res = await send(env, { run: RUN(n), inputs: [INPUT], verdicts: [...order] });
    assert.equal(res.status, 200, await res.clone().text());
  }
  assert.deepEqual(rows(raw, `SELECT id FROM verdicts WHERE stage = 'final' ORDER BY id`), [{ id: `p_1:r_2:final:${MOMS}` }, { id: `p_1:r_3:final:${MOMS}` }]);
  // On an assessment stored before, of its own hunt: the owner's final in a later batch stands on his.
  assert.equal((await send(env, { run: RUN(4), inputs: [INPUT], verdicts: [ownersOpportunity] })).status, 200);
  const his = await send(env, { run: RUN(4), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_2', stage: 'final', tier: 'maybe', score: 60 })] });
  assert.equal(his.status, 400, 'p_2 has no assessment of his');
  assert.equal((await send(env, { run: RUN(4), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_1', stage: 'final', tier: 'maybe', score: 60 })] })).status, 200);
});

test('another hunt\'s final is current and never pushed', async () => {
  const { env, raw } = await seeded();
  await taught(env, T0);   // by hand: his hunt has judged nothing yet
  const res = await send(env, { run: RUN(1), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_1', stage: 'assess', tier: 'opportunity', score: 80, hunt: MOMS }),
    verdict({ property_id: 'p_1', stage: 'final', tier: 'opportunity', score: 90, hunt: MOMS })] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(rows(raw, `SELECT id, current FROM verdicts WHERE stage = 'final'`), [{ id: `p_1:r_1:final:${MOMS}`, current: 1 }]);
  assert.deepEqual(rows(raw, `SELECT key FROM pushes WHERE kind = 'opportunity'`), [], 'no push for her hunt, whose taste is not taught');
  // The owner's own final, the same way, is claimed.
  await send(env, { run: RUN(2), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_2', stage: 'assess', tier: 'opportunity', score: 80 }),
    verdict({ property_id: 'p_2', stage: 'final', tier: 'opportunity', score: 90 })] });
  assert.deepEqual(rows(raw, `SELECT hunt_id, key FROM pushes WHERE kind = 'opportunity'`), [{ hunt_id: OWNER_HUNT, key: 'p_2' }]);
});

test('each hunt\'s versions are said once a run', async () => {
  const { env, raw } = await seeded();
  const said = (hunts: unknown, n = 1) => send(env, { run: RUN(n, { hunts }) });
  const first = await said([{ hunt: OWNER_HUNT, judge_version: JV, screen_version: SV, scope_version: 1 }, { hunt: MOMS, judge_version: SV, scope_version: 7 }]);
  assert.equal(first.status, 200, await first.clone().text());
  const RH = `SELECT run_id, hunt_id, judge_version, screen_version, scope_version FROM run_hunts ORDER BY run_id, hunt_id`;
  const stored = [
    { run_id: 'r_1', hunt_id: MOMS, judge_version: SV, screen_version: null, scope_version: 7 },
    { run_id: 'r_1', hunt_id: OWNER_HUNT, judge_version: JV, screen_version: SV, scope_version: 1 },
  ];
  assert.deepEqual(rows(raw, RH), stored);
  assert.equal((await runHuntStatement(env.DB, 'r_1', { hunt: MOMS, judge_version: SV, scope_version: 7 }).run()).meta.changes, 0, 'the same again writes nothing');
  assert.equal((await said([{ hunt: MOMS, judge_version: SV }])).status, 200, 'saying less says the same');
  assert.equal((await said([{ hunt: MOMS, screen_version: JV }])).status, 200, 'a version not said yet is added');
  const other = await said([{ hunt: MOMS, judge_version: 'ffffffffffff' }]);
  assert.equal(other.status, 409);
  assert.equal(await error(other), `run.hunts: ${MOMS}'s judge_version is said once a run, and this run said ${SV}`);
  for (const [hunts, words] of [
    [[{ hunt: 'h_nope0000000', judge_version: JV }], 'run.hunts: no hunt h_nope0000000'],
    [[{ hunt: 'h_nope000000', judge_version: JV }], 'run.hunts: no hunt h_nope000000'],   // well made, and not held
    [[{ hunt: MOMS, judge_version: 'abc' }], `run.hunts: ${MOMS}'s judge_version must be 12 hex characters`],
    [[{ hunt: MOMS, screen_version: 'A1B2C3D4E5F6' }], `run.hunts: ${MOMS}'s screen_version must be 12 hex characters`],
    [[{ hunt: OWNER_HUNT, scope_version: 7 }], `run.hunts: scope_version 7 is not a version of ${OWNER_HUNT}'s search`],
    [[{ hunt: MOMS, scope_version: 1.5 }], `run.hunts: ${MOMS}'s scope_version must be a whole number, a version of its search`],
    [[{ hunt: MOMS }, { hunt: MOMS }], `run.hunts: ${MOMS} is named twice`],
    [[{ hunt: MOMS, judge: JV }], 'run.hunts: "judge" is not part of a hunt\'s versions'],
    [{ hunt: MOMS }, 'run.hunts must be a list, a hunt\'s versions each'],
  ] as Array<[unknown, string]>) {
    const res = await said(hunts, 2);
    assert.equal(res.status, 400, words);
    assert.equal(await error(res), words);
  }
  assert.deepEqual(rows(raw, RH), [{ ...stored[0]!, screen_version: JV }, stored[1]!], 'nothing changed but the version said later');
  assert.deepEqual(rows(raw, `SELECT id FROM runs WHERE id = 'r_2'`), [], 'nothing of a refused batch is stored');

  // The run's start says them too, the same way.
  const start = await postAsIs(env, '/api/run/start', { id: 'r_9', kind: 'normal', started: Date.now() - 60_000, sha: 'abc', contract: CONTRACT,
    hunts: [{ hunt: OWNER_HUNT, judge_version: JV, scope_version: 1 }] });
  assert.equal(start.status, 200, await start.clone().text());
  assert.deepEqual(rows(raw, `SELECT hunt_id, judge_version FROM run_hunts WHERE run_id = 'r_9'`), [{ hunt_id: OWNER_HUNT, judge_version: JV }]);
  const unknown = await postAsIs(env, '/api/run/start', { id: 'r_10', kind: 'normal', started: Date.now() - 60_000, contract: CONTRACT, hunts: [{ hunt: 'h_nope000000' }] });
  assert.deepEqual([unknown.status, await error(unknown)], [400, 'run.hunts: no hunt h_nope000000']);
});

test('a run is told the steps to take, without those held back, whose reports are taken all the same', async () => {
  // A run leaves out a step its site does not name (house/run.py ASKED_FOR), so the site alone can hold one back that has not passed its test; a pass by hand reports it.
  const { env, raw } = await seeded();
  const start = await postAsIs(env, '/api/run/start', { id: 'r_9', kind: 'normal', started: Date.now() - 60_000, contract: CONTRACT });
  const { steps } = await start.json() as { steps: string[] };
  assert.deepEqual(steps, UPKEEP_STEPS.filter((s) => !HELD_BACK.includes(s)));
  assert.ok(steps.includes('readings'), 'the photos of new homes are read by the runs');
  for (const step of [...HELD_BACK, 'readings']) {
    assert.ok(UPKEEP_STEPS.includes(step), step);
    const said = await postAsIs(env, '/api/run/start', { id: 'r_9', kind: 'normal', started: Date.now() - 60_000, contract: CONTRACT, steps: { [step]: { outcome: 'ok', done: 1, asked: 1, left: 0, pairs: 0, line: 'x' } } });
    assert.equal(said.status, 200, await said.clone().text());
  }
  assert.ok(rows(raw, `SELECT steps FROM runs WHERE id = 'r_9'`)[0]!.steps);
});

test('contract 2 says the versions per hunt, never at the top of a run', async () => {
  const { env, raw } = await seeded();
  for (const extra of [{ judge_version: JV }, { scope_version: 1 }, { judge_version: null }, { scope_version: null }, { screen_version: SV }]) {
    const started = await postAsIs(env, '/api/run/start', { id: 'r_5', kind: 'normal', started: Date.now() - 60_000, contract: CONTRACT, ...extra });
    assert.deepEqual([started.status, await error(started)], [400, 'contract 2 names them per hunt, in run.hunts'], JSON.stringify(extra));
    const batch = await send(env, { run: RUN(6, extra) });
    assert.deepEqual([batch.status, await error(batch)], [400, 'contract 2 names them per hunt, in run.hunts'], JSON.stringify(extra));
  }
  assert.deepEqual(rows(raw, `SELECT id FROM runs WHERE id IN ('r_5', 'r_6')`), []);
});

test('a proposal names its hunt, and is written against one of that hunt\'s versions', async () => {
  const { env, raw } = await seeded();
  const P = { id: 'pr_1', kind: 'preferences', base_version: 1, text: 'A garage.', diff: '+ A garage', rationale: 'thumbs' };
  for (const [p, words] of [
    [P, 'proposal pr_1: "hunt" is required, the hunt it suggests for'],
    [{ ...P, hunt: 'h_nope0000000' }, 'proposal pr_1: no hunt h_nope0000000'],
    [{ ...P, hunt: 'h_nope000000' }, 'proposal pr_1: no hunt h_nope000000'],
    [{ ...P, hunt: MOMS }, `proposal pr_1: base_version 1 is not a version of ${MOMS}'s guidance`],
    [{ ...P, hunt: OWNER_HUNT, base_version: 8 }, `proposal pr_1: base_version 8 is not a version of ${OWNER_HUNT}'s guidance`],
    [{ ...P, kind: 'scope', text: SEARCH, hunt: OWNER_HUNT, base_version: 7 }, `proposal pr_1: base_version 7 is not a version of ${OWNER_HUNT}'s search`],
  ] as Array<[Record<string, unknown>, string]>) {
    const res = await send(env, { run: RUN(1), proposals: [p] });
    assert.deepEqual([res.status, await error(res)], [400, words]);
  }
  assert.deepEqual(rows(raw, `SELECT id FROM proposals`), []);
  const res = await send(env, { run: RUN(1), proposals: [{ ...P, hunt: OWNER_HUNT }, { ...P, id: 'pr_2', hunt: MOMS, base_version: 8 }] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(rows(raw, `SELECT id, hunt_id, base_version FROM proposals ORDER BY id`),
    [{ id: 'pr_1', hunt_id: OWNER_HUNT, base_version: 1 }, { id: 'pr_2', hunt_id: MOMS, base_version: 8 }]);
});

test('a skipped row keeps its facts', async () => {
  const { env, raw } = await seeded();
  const facts = { postcode: '1000', type: 'house', price: 950000, bedrooms: 5 };
  assert.equal((await send(env, { run: RUN(1), skipped: [{ key: 'site-e:9', row_hash: 'r9', facts }] })).status, 200);
  const skipped = async () => ((await (await get(env, '/api/state?kind=skipped')).json()) as { rows: unknown[] }).rows;
  assert.deepEqual(await skipped(), [{ key: 'site-e:9', row_hash: 'r9', facts }]);
  const thinner = { postcode: '1000', type: null, price: 900000, bedrooms: null };
  assert.equal((await send(env, { run: RUN(2), skipped: [{ key: 'site-e:9', row_hash: 'r9b', facts: thinner }] })).status, 200);
  assert.deepEqual(await skipped(), [{ key: 'site-e:9', row_hash: 'r9b', facts: thinner }], 'sent again, its facts are replaced');
  raw.exec(`INSERT INTO out_of_scope (key, row_hash, last_seen) VALUES ('site-e:0', 'r0', 1)`);
  assert.deepEqual((await skipped())[0], { key: 'site-e:0', row_hash: 'r0', facts: null }, 'a row from before facts were kept');
  for (const [row, words] of [
    [{ key: 'site-e:8', row_hash: 'r8', facts: { ...facts, garden: true } }, 'skipped site-e:8: "garden" is not one of its facts'],
    [{ key: 'site-e:8', row_hash: 'r8', facts: { ...facts, price: '950k' } }, 'skipped site-e:8: "price" must be a number or null'],
    [{ key: 'site-e:8', row_hash: 'r8', facts: [] }, 'skipped site-e:8: "facts" must be postcode, type, price and bedrooms, as read, or null'],
  ] as Array<[Record<string, unknown>, string]>) {
    const res = await send(env, { run: RUN(3), skipped: [row] });
    assert.deepEqual([res.status, await error(res)], [400, words]);
  }
});

test('a skipped row sent without its facts lands with none, and its batch with it', async () => {
  // An older collect, loaded by hand, or a path that lost the facts: the row is kept as one from before
  // facts were kept is (read again once), and the health and mail of the same batch still land.
  const { env, raw } = await seeded();
  const res = await send(env, { run: RUN(1), skipped: [{ key: 'site-e:7', row_hash: 'r7' }, { key: 'site-e:6', row_hash: 'r6', facts: null }],
    health: [{ source: 'site-a', requests: 1, results: 1, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' }],
    mail: [{ id: '1794812400000123', source: 'site-e', outcome: 'ok', listings: 4 }] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(rows(raw, `SELECT key, facts FROM out_of_scope ORDER BY key`), [{ key: 'site-e:6', facts: null }, { key: 'site-e:7', facts: null }]);
  assert.deepEqual(rows(raw, `SELECT source, outcome FROM source_health`), [{ source: 'site-a', outcome: 'ok' }]);
  assert.equal(rows(raw, `SELECT id FROM mail_seen`).length, 1);
});

test('the lease checks read through runs_running', () => {
  const { raw } = testDb();
  const plan = (sql: string) => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all('r_1', 1) as Array<{ detail: string }>).map((r) => r.detail).join(' | ');
  assert.match(plan(`SELECT id, started, lease_until FROM runs WHERE id <> ? AND status = 'running' AND lease_until > ? ORDER BY lease_until DESC LIMIT 1`), /USING INDEX runs_running/);
  assert.match(plan(`SELECT NULL FROM runs WHERE id <> ? AND status = 'running' AND lease_until > ? LIMIT 1`), /USING INDEX runs_running/);
});

test('a run\'s head names its catch-up\'s hunt', async () => {
  const { env, raw } = await seeded();
  assert.equal((await send(env, { run: RUN(1, { only: MOMS }) })).status, 200);
  assert.deepEqual(rows(raw, `SELECT only FROM runs WHERE id = 'r_1'`), [{ only: MOMS }]);
  assert.equal((await send(env, { run: RUN(1) })).status, 200, 'a later message that names none');
  assert.deepEqual(rows(raw, `SELECT only FROM runs WHERE id = 'r_1'`), [{ only: MOMS }], 'keeps the hunt the run named');
  assert.deepEqual(rows(raw, `SELECT only FROM runs WHERE id = 'r_0'`), [{ only: null }], 'a run of every hunt names none');
  for (const [only, message] of [['h_nope0000000', 'run.only: no hunt h_nope0000000'], [7, 'run.only: no hunt 7']] as const) {
    const res = await send(env, { run: RUN(2, { only }) });
    assert.equal(res.status, 400, String(only));
    assert.equal(await error(res), message);
  }
  const start = await postAsIs(env, '/api/run/start', { contract: CONTRACT, ...RUN(3, { finished: null }), only: OWNER_HUNT });
  assert.equal(start.status, 200, await start.clone().text());
  assert.deepEqual(rows(raw, `SELECT only FROM runs WHERE id = 'r_3'`), [{ only: OWNER_HUNT }], 'a run\'s start says it too');
});

test('a verdict keeps what it read of the places, by ids of the right shape, and sending it again is no change', async () => {
  const { env, raw } = await seeded();
  const read = [{ id: 'pl_aschool', km: 1.8 }, { id: 'pl_ourtrain', km: null }, { id: 'pl_removedx', km: 0 }];   // a Save meanwhile may remove an id the run still sends
  const v = verdict({ property_id: 'p_1', stage: 'assess', tier: 'maybe', places: read });
  assert.equal((await send(env, { run: RUN(1), inputs: [INPUT], verdicts: [v] })).status, 200);
  const stored = () => rows(raw, `SELECT places FROM verdicts WHERE property_id = 'p_1'`).map((r) => (r as { places: string | null }).places);
  assert.deepEqual(stored().map((p) => JSON.parse(p!)), [read]);
  const again = await send(env, { run: RUN(1), inputs: [INPUT], verdicts: [{ ...v, places: [{ id: 'pl_aschool', km: 2.0 }] }] });
  assert.equal(again.status, 200, 'what a verdict read is not part of what it said');
  assert.deepEqual(stored().map((p) => JSON.parse(p!)), [read], 'kept as it came first');
  assert.equal((await send(env, { run: RUN(2), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_2', stage: 'assess', tier: 'maybe' })] })).status, 200);
  assert.deepEqual(rows(raw, `SELECT places FROM verdicts WHERE property_id = 'p_2'`), [{ places: null }], 'a verdict that read no places');
  for (const [places, message] of [
    ['School', 'verdict for p_2: "places" must be a list of at most 8 places, each its id and km'],
    [Array.from({ length: 9 }, () => ({ id: 'pl_aschool', km: 1 })), 'verdict for p_2: "places" must be a list of at most 8 places, each its id and km'],
    [[{ id: 'Pl_X', km: 1 }], 'verdict for p_2: places: an id is pl_ and 6 to 8 lowercase letters'],
    [[{ id: 'pl_aschool', km: -0.1 }], 'verdict for p_2: places: pl_aschool\'s km must be 0 or more, or null'],
    [[{ id: 'pl_aschool', km: 1, name: 'School' }], 'verdict for p_2: places: "name" is not part of a place it read'],
  ] as Array<[unknown, string]>) {
    const res = await send(env, { run: RUN(3), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_2', stage: 'assess', tier: 'maybe', places })] });
    assert.equal(res.status, 400, message);
    assert.equal(await error(res), message);
  }
});
