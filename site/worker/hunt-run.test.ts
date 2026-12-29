// The run and the pushes on the owner's hunt, beside another one. What the run writes for his hunt lands
// there by name, and every hunt is read apart. Another hunt's verdicts, answers, actions and claims are there
// in every test below, and none is mixed with his, dropped or sent to somebody outside it; a join moves every
// hunt's claim, hers with his (joins-hunts.test.ts). A device is its person's, and what
// is sent says to whom; the owner's pushes go to his devices.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, get, INPUT, ntfyInbox, OWNERS, post, postAsIs, seedHunt, seedPerson, session, T0, taught, testDb, verdict } from './lib/testdb.ts';
import { siteKey, testDevice } from './lib/testpush.ts';
import { claimPush, claimPushes, dropUnsentPushes, dueAndDevices, lastSends, MOST_DEVICES, settleFaults, subscriptions, waitingFor } from './store.ts';
import { ROOM, sendDue } from './push.ts';
import { OWNER, OWNER_HUNT, whoIs } from './people.ts';
import { ALARM } from './lib/site-address.ts';

ntfyInbox(() => false);   // ntfy refuses: what the run's batch claims stays due, for the tests to send
const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const LISA = 'u_lisa000000';
const MOMS = 'h_mom0000000';
const HOUR = 3_600_000;
const DAY = Date.UTC(2026, 10, 26, 13, 0);   // a Thursday, 14:00 in Brussels: pushes go out
type Made = ReturnType<typeof testDb>;

function add(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}
const rows = (raw: DatabaseSync, sql: string) => raw.prepare(sql).all().map((r) => ({ ...(r as object) }));
const home = (id: string) => ({ id, postcode: '2800', price: 400000, bedrooms: 2, living_m2: 90, status: 'for_sale' });
const PROPOSAL = { id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, base_version: 1, text: 'A garage.', diff: '+ A garage', rationale: 'thumbs' };

/** The owner, his taste taught; Mom in a hunt of her own, whose verdicts stand on p_1 (older than
 *  the run), p_2 (newer) and p_3 (judged in her hunt alone), with her claims on p_1 and p_3 still to
 *  send. Then the run's batch, for the owner's hunt. */
async function seeded(): Promise<Made> {
  const made = testDb();
  const { env, raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  await taught(env, T0 - HOUR);   // by hand: his hunt has judged nothing yet, and Finish waits for its first verdict
  add(raw, 'runs', { id: 'r_m', kind: 'normal', started: T0 - HOUR, finished: T0 - HOUR, status: 'done' });
  add(raw, 'inputs', { hash: INPUT.hash, json: INPUT.json, at: T0 - HOUR });
  for (const id of ['p_1', 'p_2', 'p_3']) add(raw, 'properties', { id, postcode: '2800', price: 400000, status: 'for_sale', first_seen: T0 - HOUR, last_seen: T0 - HOUR });
  const hers = (id: string, at: number, tier: string, score: number) => add(raw, 'verdicts', { id: `${id}:r_m:assess:moms`, hunt_id: MOMS,
    property_id: id, run_id: 'r_m', at, stage: 'assess', tier, score, why: 'MOMS', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  hers('p_1', T0 - HOUR, 'maybe', 50);
  hers('p_2', T0 + 10 * HOUR, 'maybe', 55);
  hers('p_3', T0 - HOUR, 'opportunity', 88);
  for (const key of ['p_1', 'p_3']) add(raw, 'pushes', { hunt_id: MOMS, kind: 'opportunity', key, at: T0 - HOUR, title: 'Opportunity: MOMS', message: 'hers', click: `/p/${key}` });
  const res = await post(env, '/api/ingest', { run: { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 60_000 }, properties: [home('p_1'), home('p_2')], inputs: [INPUT],
    verdicts: [verdict({ property_id: 'p_1', stage: 'final', tier: 'opportunity', score: 90 }), verdict({ property_id: 'p_2', stage: 'assess', tier: 'maybe', score: 60 })],
    proposals: [PROPOSAL] });
  assert.equal(res.status, 200, await res.clone().text());
  return made;
}

test('what the run sends lands on the owner\'s hunt, by name, and another hunt\'s current verdicts stay as they were', async () => {
  const { raw } = await seeded();
  assert.deepEqual(rows(raw, `SELECT DISTINCT hunt_id FROM verdicts WHERE run_id = 'r_1'`), [{ hunt_id: OWNER_HUNT }]);
  assert.deepEqual(rows(raw, `SELECT hunt_id FROM proposals`), [{ hunt_id: OWNER_HUNT }]);
  assert.deepEqual(rows(raw, `SELECT hunt_id, property_id, run_id FROM verdicts WHERE current = 1 ORDER BY hunt_id, property_id`), [
    { hunt_id: MOMS, property_id: 'p_1', run_id: 'r_m' }, { hunt_id: MOMS, property_id: 'p_2', run_id: 'r_m' }, { hunt_id: MOMS, property_id: 'p_3', run_id: 'r_m' },
    { hunt_id: OWNER_HUNT, property_id: 'p_1', run_id: 'r_1' }, { hunt_id: OWNER_HUNT, property_id: 'p_2', run_id: 'r_1' },
  ], 'the newest of each hunt\'s own, older or newer than the other\'s');
  assert.deepEqual(rows(raw, `SELECT hunt_id, key, sent_at FROM pushes WHERE kind = 'opportunity' ORDER BY hunt_id, key`), [
    { hunt_id: MOMS, key: 'p_1', sent_at: null }, { hunt_id: MOMS, key: 'p_3', sent_at: null }, { hunt_id: OWNER_HUNT, key: 'p_1', sent_at: null },
  ], 'his opportunity claimed, though another hunt claimed the home before him; hers as they were');
});

test('a final call stands on an assessor\'s opportunity of the owner\'s hunt, never of another', async () => {
  const { env, raw } = await seeded();
  const res = await postAsIs(env, '/api/ingest', { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR, finished: T0 + HOUR + 60_000 },
    properties: [home('p_3')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_3', stage: 'final', tier: 'opportunity', score: 90 })] });
  assert.equal(res.status, 400, 'the assessor\'s opportunity on p_3 is Mom\'s hunt\'s');
  assert.deepEqual(rows(raw, `SELECT id FROM verdicts WHERE run_id = 'r_2'`), []);
});

test('the run reads each hunt apart: a home\'s verdicts by hunt, a hunt\'s answers that stand, and the actions with their hunt', async () => {
  const { env, raw } = await seeded();
  add(raw, 'reactions', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', verdict_id: `p_1:r_1:final:${OWNER_HUNT}`, at: T0 + 2 * HOUR, thumb: -1 });
  add(raw, 'actions', { hunt_id: OWNER_HUNT, person_id: OWNER, at: T0 + 2 * HOUR, kind: 'react', property_id: 'p_1', verdict_id: `p_1:r_1:final:${OWNER_HUNT}`,
    data: '{"thumb":-1,"because":null,"reason":null}', asked: 2, screen: '/p/p_1' });
  // Stored on another hunt's verdict (as a tap could before the site kept only the hunt's own).
  add(raw, 'reactions', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_2', verdict_id: 'p_2:r_m:assess:moms', at: T0 + 2 * HOUR, thumb: 1 });
  for (const id of ['p_1', 'p_3']) {
    add(raw, 'reactions', { hunt_id: MOMS, person_id: MOM, property_id: id, verdict_id: `${id}:r_m:assess:moms`, at: T0 + 3 * HOUR, thumb: 1 });
    add(raw, 'actions', { hunt_id: MOMS, person_id: MOM, at: T0 + 3 * HOUR, kind: 'react', property_id: id, verdict_id: `${id}:r_m:assess:moms`,
      data: '{"thumb":1,"because":"MOMS-CLICK","reason":null}', asked: 2, screen: `/p/${id}` });
  }
  const read = async (path: string) => ((await (await get(env, path)).json()) as { rows: Array<Record<string, any>> }).rows;
  const homes = await read('/api/state?kind=properties');
  assert.deepEqual(homes.map((h) => [h.id, h.verdicts[OWNER_HUNT]?.score ?? null, h.verdicts[MOMS]?.score ?? null]), [['p_1', 90, 50], ['p_2', 60, 55], ['p_3', null, 88]],
    'each hunt\'s current verdict, by hunt; p_3 judged by Mom\'s hunt alone');
  const answers = await read(`/api/state?kind=answers&hunt=${OWNER_HUNT}`);
  assert.deepEqual(answers.map((a) => [a.property_id, a.answer.thumb, a.verdict?.id ?? null]), [['p_1', -1, `p_1:r_1:final:${OWNER_HUNT}`], ['p_2', 1, null]],
    'his answers alone, each on his hunt\'s verdict or on none');
  const hers = await read(`/api/state?kind=answers&hunt=${MOMS}`);
  assert.deepEqual(hers.map((a) => [a.property_id, a.answer.by, a.verdict?.id ?? null]), [['p_1', MOM, 'p_1:r_m:assess:moms'], ['p_3', MOM, 'p_3:r_m:assess:moms']],
    'hers, apart, each on her hunt\'s verdict');
  const actions = await read('/api/actions?after=0');
  assert.ok(actions.some((a) => a.hunt === OWNER_HUNT && a.person === OWNER), 'his own are there: his answer');
  assert.ok(actions.filter((a) => JSON.stringify(a).includes('MOMS')).every((a) => a.hunt === MOMS && a.person === MOM), 'hers name her hunt and her');
});

/** A device turned on in `made`, as its person's page sends it; the push services take everything. */
function services(t: TestContext): string[] {
  const reached: string[] = [];
  const before = globalThis.fetch;
  globalThis.fetch = (async (url: unknown) => { reached.push(String(url)); return new Response(null, { status: 201 }); }) as typeof fetch;
  t.after(() => { globalThis.fetch = before; });
  return reached;
}

test('each hunt\'s claims go to its own people, and another hunt\'s alarms are neither sent nor dropped', async () => {
  const { env, raw } = await seeded();
  (env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  // Mom & Dad's hunt: Mom, Dad and the owner helping. Lisa helps in the owner's hunt alone: outside theirs.
  for (const [id, name] of [[DAD, 'Dad'], [LISA, 'Lisa']]) add(raw, 'people', { id, email: `${name.toLowerCase()}@example.com`, name, owner: 0, created: 0 });
  add(raw, 'members', { hunt_id: MOMS, person_id: DAD, for_them: 1, added_by: OWNER, joined: 2 });
  add(raw, 'members', { hunt_id: MOMS, person_id: OWNER, for_them: 0, added_by: OWNER, joined: 3 });
  add(raw, 'members', { hunt_id: OWNER_HUNT, person_id: LISA, for_them: 0, added_by: OWNER, joined: 4 });
  const device = new Map<string, string>();
  for (const person of [OWNER, MOM, DAD, LISA]) {
    const d = await testDevice(`https://web.push.apple.com/${person}-device-token`);
    add(raw, 'subscriptions', { endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth, label: 'iPhone', at: DAY - HOUR, proven_at: DAY - HOUR, person_id: person });
    device.set(d.endpoint, person);
  }
  // Five alarms of Mom's hunt, older than his one: as many as a pass sends.
  for (const key of ['site-a', 'site-e', 'site-f', 'site-h', 'site-g']) {
    add(raw, 'pushes', { hunt_id: MOMS, kind: 'source', key, at: DAY - 3 * HOUR, title: `${ALARM}MOMS`, message: 'hers', click: '/health' });
  }
  assert.equal(await claimPush(env, { kind: 'source', key: 'site-a', title: `${ALARM}Site A needs a look`, message: 'his', click: '/health' }, DAY - 2 * HOUR), true,
    'his own claim, though another hunt claimed the same');
  assert.deepEqual((await waitingFor(env, (await whoIs(env, OWNER))!)).map((w) => [w.kind, w.n]).sort(), [['opportunity', 1], ['source', 1]], 'what waits for him is his');
  // A home Mom & Dad's hunt would tell of, claimed through claimPushes.
  add(raw, 'properties', { id: 'p_9', postcode: '2800', price: 400000, status: 'for_sale', first_seen: DAY - HOUR, last_seen: DAY - HOUR });
  add(raw, 'verdicts', { id: 'p_9:r_m:final:moms', hunt_id: MOMS, property_id: 'p_9', run_id: 'r_m', at: DAY - HOUR, stage: 'final', tier: 'opportunity', score: 85,
    why: 'MOMS', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  await claimPushes(env, [{ hunt: MOMS, kind: 'opportunity', key: 'p_9', title: 'Opportunity: MOMS', message: 'theirs', click: '/p/p_9' }], DAY - 30 * 60_000);
  const { readers } = await dueAndDevices(env, DAY);
  assert.deepEqual([...readers].map(([person, r]) => [person, r.devices.map((d) => device.get(d.endpoint))]).sort(),
    [[DAD, [DAD]], [MOM, [MOM]], [OWNER, [OWNER]]].sort(), 'each reader with their own devices; Lisa is no reader');
  const reached: string[] = [];
  await sendDue(env, DAY, ROOM, (async (url: unknown) => { reached.push(device.get(String(url)) ?? String(url)); return new Response(null, { status: 201 }); }) as typeof fetch);
  assert.deepEqual(reached.sort(), [DAD, MOM, OWNER, OWNER, OWNER].sort(), 'his alarm, his opportunity, and Mom & Dad\'s home to Mom, Dad and him; nobody outside their hunt');
  assert.deepEqual(rows(raw, `SELECT person_id, kind, items FROM sends ORDER BY person_id, kind`), [
    { person_id: DAD, kind: 'opportunity', items: 1 },
    { person_id: OWNER, kind: 'opportunity', items: 1 }, { person_id: OWNER, kind: 'opportunity', items: 1 }, { person_id: OWNER, kind: 'source', items: 1 },
    { person_id: MOM, kind: 'opportunity', items: 1 }], 'one home told to each, once');
  assert.deepEqual(rows(raw, `SELECT title FROM sends WHERE kind = 'source'`), [{ title: `${ALARM}Site A needs a look` }], 'his alarm, in its own words');
  await settleFaults(env, { claims: [], well: ['site-a'], unsure: [] }, 'https://house.test/health', DAY);
  await dropUnsentPushes(env, 'source', '%');
  assert.deepEqual(rows(raw, `SELECT hunt_id, kind, key, sent_at IS NOT NULL AS sent FROM pushes WHERE kind = 'opportunity' OR hunt_id = '${OWNER_HUNT}' ORDER BY hunt_id, kind, key`), [
    { hunt_id: MOMS, kind: 'opportunity', key: 'p_1', sent: 0 }, { hunt_id: MOMS, kind: 'opportunity', key: 'p_3', sent: 0 }, { hunt_id: MOMS, kind: 'opportunity', key: 'p_9', sent: 1 },
    { hunt_id: OWNER_HUNT, kind: 'opportunity', key: 'p_1', sent: 1 },
  ], 'his alarm dropped; their claims made by hand neither sent nor dropped, and the one they were told of sent');
  assert.equal(rows(raw, `SELECT 1 FROM pushes WHERE hunt_id = '${MOMS}' AND kind = 'source' AND sent_at IS NULL`).length, 5, 'her alarms, as they were');
});

test('a device turned on is its person\'s, within their own five, and only they turn it off', async (t) => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  (env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  for (let i = 0; i < MOST_DEVICES; i++) {
    const d = await testDevice(`https://web.push.apple.com/his-${i}-device-token`);
    add(raw, 'subscriptions', { endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth, label: 'iPhone', at: T0 + i, proven_at: T0 + i, person_id: OWNER });
  }
  services(t);
  const hers = await testDevice('https://web.push.apple.com/her-device-token');
  const as = async (path: string, body: unknown) => browse(env, path, { method: 'POST', body: JSON.stringify(body),
    headers: { cookie: await session(env, MOM), 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' } });
  const on = await as('/notifications/on', { endpoint: hers.endpoint, keys: { p256dh: hers.p256dh, auth: hers.auth } });
  assert.equal(on.status, 200, `his five are his: ${await on.clone().text()}`);
  assert.deepEqual(rows(raw, `SELECT person_id FROM subscriptions WHERE endpoint = '${hers.endpoint}'`), [{ person_id: MOM }]);
  assert.deepEqual(rows(raw, `SELECT person_id, kind FROM sends`), [{ person_id: MOM, kind: 'test' }], 'her test was sent to her');
  assert.deepEqual((await subscriptions(env, MOM)).map((s) => s.endpoint), [hers.endpoint], 'her page lists hers');
  assert.equal((await subscriptions(env, OWNER)).length, MOST_DEVICES, 'his, his');
  assert.deepEqual((await lastSends(env, OWNER, 10)).length, 0, 'her test is not among what was sent to him');
  const his0 = 'https://web.push.apple.com/his-0-device-token';
  assert.equal((await as('/notifications/off', { endpoint: his0 })).status, 200);
  assert.deepEqual(rows(raw, `SELECT person_id FROM subscriptions WHERE endpoint = '${his0}'`), [{ person_id: OWNER }], 'his device stays his, and on');
  assert.equal((await as('/notifications/test', { endpoint: his0 })).status, 404, 'she cannot test his device');
});

test('a join writes down and moves every hunt\'s push: hers goes with the home, still to send', async () => {
  const { env, raw } = await seeded();
  // p_3 into p_2: the owner's hunt has no push on p_3; Mom's hunt has a claim there, and none on p_2.
  const res = await postAsIs(env, '/api/ingest', { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR, finished: T0 + HOUR + 60_000 },
    merges: [{ from: 'p_3', into: 'p_2', rule: 'address' }] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(rows(raw, `SELECT merged_into FROM properties WHERE id = 'p_3'`), [{ merged_into: 'p_2' }]);
  assert.deepEqual(rows(raw, `SELECT json_extract(carried, '$.push.from') AS pushed FROM joins`), [{ pushed: JSON.stringify({ [MOMS]:
    { at: T0 - HOUR, sent_at: null, sending_until: null, title: 'Opportunity: MOMS', message: 'hers', click: '/p/p_3', line: null, held_below: null } }) }], 'hers, by her hunt; his had none');
  assert.deepEqual(rows(raw, `SELECT hunt_id, key FROM pushes WHERE kind = 'opportunity' ORDER BY hunt_id, key`), [
    { hunt_id: MOMS, key: 'p_1' }, { hunt_id: MOMS, key: 'p_2' }, { hunt_id: OWNER_HUNT, key: 'p_1' }], 'hers moved to the home that stays');
  assert.deepEqual(rows(raw, `SELECT sent_at FROM pushes WHERE hunt_id = '${MOMS}' AND key = 'p_2'`), [{ sent_at: null }], 'still hers to send');
});
