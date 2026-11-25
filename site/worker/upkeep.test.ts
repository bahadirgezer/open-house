// The scheduled run's upkeep, as the site keeps it: what each step
// did, on its run (`steps`), drawn on Health; and an address the register was asked about and gave
// nothing to store for, kept on the home (`register_checked`), so no run asks about it again until
// the address changes. Everything goes through the Worker, on real SQL.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, post, session, T0, testDb } from './lib/testdb.ts';

const HOUR = 3_600_000;
const send = async (env: any, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return JSON.parse(text);
};
/** The scheduled run, as each of its batches names it. */
const run = (over: object = {}) => ({ id: 'r_up', kind: 'normal', started: T0, ...over });
const step = (over: object = {}) => ({ outcome: 'ok', done: 1, asked: 2, left: 0, pairs: 0, line: 'asked 2: 1 stored, 1 not in the register, 0 unanswered', ...over });
const DEDUPE = step({ done: 0, asked: 1670, line: '1670 homes: none stored twice' });
const PLACE = step({ outcome: 'stopped', done: 0, asked: 3, left: 147, line: '3 looked up: 0 complete, 3 with something not read; 147 wait for the next run; stopped: a map service did not answer for 3 homes in a row' });
const houseAt = (id: string, number: string, over: object = {}) => ({ id, postcode: '2800', street: 'Kladstraat', number, status: 'for_sale', ...over });
const stepsOf = (raw: any) => JSON.parse((raw.prepare(`SELECT steps FROM runs WHERE id = 'r_up'`).get() as any).steps ?? 'null');
const health = async (env: any) => (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();

// ---------------------------------------------------------------- what each step did, on its run

test('a run says what its upkeep did, a step at a time, and Health draws each step with its own line', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(), properties: [houseAt('p_1', '42')] });
  await send(env, { run: run({ steps: { dedupe: DEDUPE } }) });
  await send(env, { run: run({ steps: { dedupe: DEDUPE, addresses: step(), place: PLACE } }) });
  await send(env, { run: run({ finished: T0 + HOUR, summary: 'collected; judged 1' }) });       // its end says no steps: they stay

  assert.deepEqual(stepsOf(raw), { dedupe: DEDUPE, addresses: step(), place: PLACE });
  const html = await health(env);
  for (const words of ['Homes stored twice', '1670 homes: none stored twice', 'Register addresses', 'asked 2: 1 stored, 1 not in the register',
    'Places', 'Stopped', 'did not answer for 3 homes in a row']) assert.ok(html.includes(words), words);
  assert.ok(html.indexOf('Homes stored twice') < html.indexOf('Register addresses') && html.indexOf('Register addresses') < html.indexOf('Places'),
    'in the order the run takes them');
});

test('a message of the run that arrives late takes no step away', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run({ steps: { dedupe: DEDUPE, addresses: step() } }) });
  await send(env, { run: run({ steps: { dedupe: DEDUPE } }) });          // sent before the other, arriving after it

  assert.deepEqual(Object.keys(stepsOf(raw)).sort(), ['addresses', 'dedupe']);
});

test('a step in another shape is refused, naming what, and nothing of the batch is stored', async () => {
  const { env, raw } = testDb();
  const refused = async (steps: unknown, said: RegExp) => assert.match((await send(env, { run: run({ steps }), properties: [houseAt('p_1', '42')] }, 400)).error, said);
  await refused([DEDUPE], /"steps" must be an object/);
  await refused({ judge: step() }, /"judge" is not a step of the run's upkeep/);
  await refused({ place: 'stopped' }, /step place must be an object/);
  await refused({ place: step({ outcome: 'great' }) }, /outcome/);
  await refused({ place: step({ done: -1 }) }, /"done" must be a whole number/);
  await refused({ place: step({ asked: 1.5 }) }, /"asked" must be a whole number/);
  await refused({ place: step({ pairs: '2' }) }, /"pairs" must be a whole number/);
  await refused({ place: step({ left: -2 }) }, /"left" must be a whole number, or null/);
  await refused({ place: step({ line: 'x'.repeat(301) }) }, /"line" must be text of at most 300 characters/);
  await refused({ place: step({ seen: 3 }) }, /"seen" is not part of it/);
  assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM properties`).get() as any).n, 0);

  await send(env, { run: run({ steps: { place: step({ left: null, line: 'é'.repeat(300) }) } }) });
  assert.equal(stepsOf(raw).place.left, null, 'not known is said as null');
});

// ---------------------------------------------------------------- an address the register does not have

test('an address the register gave nothing for is kept on the home, with the key it had, and the run reads it back', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(), properties: [houseAt('p_1', '42'), houseAt('p_2', '44')] });
  const key = (raw.prepare(`SELECT address_key FROM properties WHERE id = 'p_1'`).get() as any).address_key;

  const res = await send(env, { run: run(), register_ids: [{ property_id: 'p_2', address_id: 'be-vl:700102', lat: 51.02, lon: 4.48 }],
    register_checked: [{ property_id: 'p_1', address_key: key }] });

  assert.equal(res.counts.register_checked, 1);
  const rows = (await (await get(env, '/api/state?kind=properties')).json() as any).rows;
  assert.deepEqual(rows.map((p: any) => [p.id, p.address_id, p.register_checked]), [['p_1', null, key], ['p_2', 'be-vl:700102', '2800|kladstraat|44|']]);

  await send(env, { run: run(), properties: [houseAt('p_3', '46')] });
  await send(env, { run: run(), register_checked: [{ property_id: 'p_3', address_key: (raw.prepare(`SELECT address_key FROM properties WHERE id = 'p_3'`).get() as any).address_key }] });
  assert.ok((raw.prepare(`SELECT register_checked FROM properties WHERE id = 'p_3'`).get() as any).register_checked, 'sent by itself too');
});

test('a check of an address the home no longer has is not kept', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(), properties: [houseAt('p_1', '42'), houseAt('p_2', '44')] });
  await send(env, { run: run(), register_ids: [{ property_id: 'p_2', address_id: 'be-vl:700102' }] });
  const keyOf = (id: string) => (raw.prepare(`SELECT address_key FROM properties WHERE id = ?`).get(id) as any).address_key;

  await send(env, { run: run(), register_checked: [{ property_id: 'p_1', address_key: '2800|kladstraat|40|' }, { property_id: 'p_2', address_key: keyOf('p_2') }] });

  const checked = raw.prepare(`SELECT id, register_checked FROM properties ORDER BY id`).all().map((r: any) => [r.id, r.register_checked]);
  assert.deepEqual(checked, [['p_1', null], ['p_2', keyOf('p_2')]], 'the register was asked about another address than p_1 has');
});

test('a check for a home that is unknown, was merged away, or in another shape is refused by name', async () => {
  const { env } = testDb();
  await send(env, { run: run(), properties: [houseAt('p_1', '42'), houseAt('p_2', '44')] });
  const refused = async (rows: object[], said: RegExp) => assert.match((await send(env, { run: run(), register_checked: rows }, 400)).error, said);
  await refused([{ property_id: 'p_nobody', address_key: '2800|kladstraat|1|' }], /^register check for p_nobody: unknown property p_nobody/);
  await refused([{ property_id: 'p_1' }], /register check for p_1: "address_key" must be the home's address key/);
  await refused([{ property_id: 'p_1', address_key: 42 }], /"address_key" must be the home's address key/);
  await refused([{ property_id: 'p_1', address_key: '2800|kladstraat|42|', at: 1 }], /"at" is not part of it/);
  await send(env, { run: run({ started: T0 + HOUR }), merges: [{ from: 'p_2', into: 'p_1' }] });
  await refused([{ property_id: 'p_2', address_key: '2800|kladstraat|44|' }], /^register check for p_2: p_2 was merged into p_1; use that id/);
});
