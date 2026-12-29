// Two homes that turn out to be one were judged as two. The better founded verdict is the home's from the join
// on, in each hunt, wherever it was given, and taking the join apart gives each its own (joins.ts STANDS). Everything
// goes through the Worker, on real SQL.

import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { get, INPUT, over } from './lib/testdb.ts';
import { OWNER_HUNT } from './people.ts';
import { opportunitiesToPush } from './store.ts';
import { A, advert, apart, B, costs, count, current, F, idOf, join, MOMS, send, world, run, type Made, type V } from './joined-homes-common.ts';

test('a home no judge has read takes the verdict of the one it takes in, and gives it back', async () => {
  const made = await world([B]);
  await join(made, 20, 'b', 'a');
  assert.deepEqual(current(made), { p_a: idOf(B) });
  await join(made, 20, 'b', 'a');                     // the same batch again
  assert.deepEqual(current(made), { p_a: idOf(B) });
  await apart(made, 'b', 'a');
  assert.deepEqual(current(made), { p_b: idOf(B) });
  assert.equal(count(made), 1);
});

const pairs: Array<[string, V, V, 'a' | 'b']> = [
  ['the later of one judge\'s', A, B, 'b'],
  ['the one that stays has the later', { on: 'a', at: 9 }, { on: 'b', at: 5 }, 'a'],
  ['a final call, being two readings, over a later assessment of the same judge', { on: 'a', at: 9 }, { on: 'b', at: 5, stage: 'final', tier: 'opportunity' }, 'b'],
  ['the newer judge\'s over an older one\'s final call', { on: 'a', at: 9, judge: 'j2' }, { on: 'b', at: 5, stage: 'final' }, 'a'],
  ['one who saw the photos over a later screen, which reads words', { on: 'a', at: 5 }, { on: 'b', at: 9, stage: 'screen', tier: 'no', judge: 's1' }, 'a'],
];
for (const [what, a, b, stands] of pairs) {
  test(`of two verdicts on one home stands ${what}`, async () => {
    const made = await world([a, b]);
    await join(made, 20, 'b', 'a');
    assert.deepEqual(current(made), { p_a: idOf(stands === 'a' ? a : b) });
    assert.equal(count(made), 2, 'the other is kept');
    await apart(made, 'b', 'a');
    assert.deepEqual(current(made), { p_a: idOf(a), p_b: idOf(b) }, 'and each has its own again');
  });
}

test('each hunt has its own verdict on the home', async () => {
  const mine = { ...B, hunt: MOMS };
  const made = await world([A, mine]);
  await join(made, 20, 'b', 'a');
  assert.deepEqual([current(made), current(made, MOMS)], [{ p_a: idOf(A) }, { p_a: idOf(mine) }]);
});

test('a verdict given since the join is the home\'s, and stays its own when the join is taken apart', async () => {
  const made = await world([A, B]);
  await join(made, 20, 'b', 'a');
  await send(made, 30, { inputs: [INPUT], verdicts: [{ property_id: 'p_a', hunt: OWNER_HUNT, stage: 'assess', tier: 'maybe', score: 66, why: 'both ads', tradeoffs: [], unknowns: [], red_flags: [], energy: null, input_hash: INPUT.hash, judge_version: 'j1', models: 't' }] });
  const since = `p_a:r_30:assess:${OWNER_HUNT}`;
  assert.deepEqual(current(made), { p_a: since });
  await apart(made, 'b', 'a');
  assert.deepEqual(current(made), { p_a: since, p_b: idOf(B) });
});

test('a home joined into one that is joined into a third: its verdict goes with it, and back with it', async () => {
  const C: V = { on: 'c', at: 3 };
  const made = await world([{ ...A, at: 12 }, B, C]);
  await join(made, 20, 'a', 'b');
  await join(made, 21, 'b', 'c');
  assert.deepEqual(current(made), { p_c: idOf({ ...A, at: 12 }) });
  await apart(made, 'b', 'c');
  assert.deepEqual(current(made), { p_b: idOf({ ...A, at: 12 }), p_c: idOf(C) }, 'p_b holds the ad of p_a still, and its verdict');
});

test('an opportunity that moves is no news: what was told about it moves with it', async () => {
  const made = await world([A, { ...B, stage: 'final', tier: 'opportunity', score: 90 }]);
  made.raw.prepare(`UPDATE hunts SET calibrated_at = 1`).run();
  assert.deepEqual((await opportunitiesToPush(made.env, 9)).map((f) => f.id), ['p_b']);
  made.raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message) VALUES (?, 'opportunity', 'p_b', 1, 1, 't', '')`).run(OWNER_HUNT);
  await join(made, 20, 'b', 'a');
  assert.equal(current(made).p_a, idOf({ ...B, stage: 'final' }));
  assert.deepEqual(await opportunitiesToPush(made.env, 9), []);
});

test('the run is told what each home a home is made of was judged on', async () => {
  const made = await world([A, B, { on: 'b', at: 7, current: 0 }]);
  const read = async () => (await (await get(made.env, `/api/state?kind=home&id=p_a&hunt=${OWNER_HUNT}`)).json()) as any;
  assert.deepEqual([(await read()).verdict.id, (await read()).judged], [idOf(A), []]);
  await join(made, 20, 'b', 'a');
  const home = await read();
  assert.equal(home.verdict.id, idOf(B));
  assert.ok(!('its' in home.verdict));
  assert.deepEqual(home.judged, [{ stage: 'assess', tier: 'maybe', score: 60, input_hash: INPUT.hash, judge_version: 'j1' }], 'p_a\'s own, once: not p_b\'s of before');
});

// ---------------------------------------------------------------- what a home of several ads costs


test('a compulsory garage follows its ad through a join, a split and a change of wording', async () => {
  const made = await world([]);
  const sums = () => made.raw.prepare('SELECT price + extra AS total FROM properties WHERE merged_into IS NULL ORDER BY id').all().map((r) => r.total);
  const ad = advert('b', 'p_b', 312000);
  await send(made, 10, { listings: [{ ...ad, data: { on_top: [{ what: 'place', kind: 'closed', price: 26000, must: true }] } }] });
  assert.deepEqual(sums(), [300000, 338000, 300000]);
  await join(made, 20, 'b', 'a');
  assert.deepEqual(sums(), [326000, 300000]);
  await apart(made, 'b', 'a');
  assert.deepEqual(sums(), [300000, 338000, 300000]);
  await send(made, 1000, { listings: [{ ...ad, hash: 'changed', data: { on_top: null } }] });
  assert.deepEqual(sums(), [300000, 312000, 300000]);
});

test('a price box with a typing error is not what a home asks (house/price.py slips says the same to the judge)', async () => {
  const told = (i: string, price: number, description: string, more: object = {}) => ({ ...advert(i, 'p_a', price), data: { description, ...more } });
  const asks = async (...ads: ReturnType<typeof told>[]) => { const made = await world([]); await send(made, 10, { listings: ads }); return costs(made).p_a; };
  assert.equal(await asks(told('a', 248000, 'Ruime flat.'), told('b', 342000, 'Vraagprijs: € 342.000.')), 342000, 'more than a fifth less, and only the other amount stands in a text');
  assert.equal(await asks(told('a', 31200, 'Ruime flat.'), told('b', 338000, "Prix: 338\u202f000 €, l'appartement 312'000 €.")), 338000, 'a zero too few, however the thousands are parted');
  assert.equal(await asks(told('a', 248000, 'Nu voor 248 000 euro!'), told('b', 342000, 'Vraagprijs: € 342.000.')), 248000, 'a text stands by it');
  assert.equal(await asks(told('a', 248000, 'Ruime flat.'), told('b', 342000, 'Ruime flat.')), 248000, 'no text says which');
  assert.equal(await asks(told('a', 289000, 'Ruime flat.'), told('b', 342000, 'Vraagprijs: € 342.000.')), 289000, 'a cut, and an ad that was not brought up to date');
  assert.equal(await asks(told('a', 248000, 'Ruime flat.'), told('b', 342000, 'Vraagprijs: € 342.000.', { detail: 'mail' })), 248000, 'an alert mail settles nothing');
});

test('a home asks what its ads on their sites ask, at a join and each time one of them is read', async () => {
  const made = await world([]);
  await send(made, 10, { listings: [advert('a', 'p_a', 315000, true), advert('b', 'p_b', 285000)] });
  assert.deepEqual(costs(made), { p_a: 300000, p_b: 285000, p_c: 300000 }, 'a home with no ad left keeps its price');
  await join(made, 20, 'b', 'a');
  assert.equal(costs(made).p_a, 285000, 'the home said 315,000, and both its ads 285,000');
  await join(made, 21, 'c', 'a');
  assert.equal(costs(made).p_a, 285000, 'of two prices the lowest: what it is offered for');
  await send(made, 30, { listings: [advert('b', 'p_a', 279000), advert('c', 'p_a', 279000)] });
  assert.equal(costs(made).p_a, 279000, 'cut on both, with no row for the home');
  await send(made, 40, { missed: [{ key: 'site-a:c', property_id: 'p_a', missed_runs: 1 }], listings: [advert('b', 'p_a', 270000)] });
  assert.equal(costs(made).p_a, 270000, 'cut on one of the two');
  await apart(made, 'c', 'a');
  assert.deepEqual(costs(made), { p_a: 270000, p_c: 279000 }, 'each its own ad\'s');
});

test('a home that borrowed an address, and the register\'s point with it, gives both back', async () => {
  const made = await world([]);
  await send(made, 5, { readdressed: [{ property_id: 'p_a', postcode: '2801', street: null, number: null, box: null, address_slot: 0, lat: 50.9965, lon: 4.4486 }] });
  await join(made, 20, 'b', 'a');
  const at = (id: string) => { const p = made.raw.prepare(`SELECT address_key, lat, lon, placed_key, register_checked FROM properties WHERE id = ?`).get(id) as any; return [p.address_key, p.lat, p.lon, p.placed_key, p.register_checked]; };
  await send(made, 21, { register_ids: [{ property_id: 'p_a', address_id: 'be-vl:11', lat: 51.0120, lon: 4.4341 }] });
  assert.deepEqual(at('p_a'), ['2801|voorbeeldstraat|11|', 51.0120, 4.4341, '2801|voorbeeldstraat|11|', '2801|voorbeeldstraat|11|']);
  await apart(made, 'b', 'a');
  assert.deepEqual(at('p_a'), [null, 50.9965, 4.4486, null, null]);
});

// ---------------------------------------------------------------- what is easily broken

const taught = (made: Made) => made.raw.prepare(`UPDATE hunts SET calibrated_at = 1`).run();
const told = (made: Made, on: string, held: number | null = null) => made.raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, held_below) VALUES (?, 'opportunity', ?, 1, 1, 't', '', ?)`).run(OWNER_HUNT, `p_${on}`, held);
const due = async (made: Made) => (await opportunitiesToPush(made.env, 9)).map((f) => f.id);

test('a second draw that is no news on its own home is none on the home it moves to', async () => {
  const made = await world([A, { ...F, at: 5, score: 75, judge: 'j1', current: 0 }, F]);
  taught(made);
  assert.deepEqual(await due(made), []);
  await join(made, 20, 'b', 'a');
  assert.equal(current(made).p_a, idOf(F));
  assert.deepEqual(await due(made), []);
});

test('a home held under a lowered floor that takes in one he was told about was told', async () => {
  const made = await world([{ ...F, on: 'a', score: 78, at: 8 }, { ...F, score: 85 }]);
  taught(made); told(made, 'a', 80); told(made, 'b');
  await join(made, 20, 'b', 'a');
  assert.deepEqual([current(made).p_a, await due(made)], [idOf(F), []]);
  const held = await world([{ ...F, on: 'a', score: 78, at: 8 }, { ...F, score: 79 }]);
  taught(held); told(held, 'a', 79); told(held, 'b', 80);
  await join(held, 20, 'b', 'a');
  assert.deepEqual([(held.raw.prepare(`SELECT held_below AS h FROM pushes WHERE key = 'p_a'`).get() as any).h, await due(held)], [80, []], 'the higher floor holds');
});

test('a chain: a verdict that did not stand is given back from where it was left', async () => {
  const D: V = { on: 'c', at: 30 };
  const made = await world([A, B, D]);
  await join(made, 40, 'a', 'b');                    // p_b's stands
  await join(made, 41, 'b', 'c');                    // p_c's stands
  assert.deepEqual(current(made), { p_c: idOf(D) });
  await apart(made, 'a', 'c');
  assert.deepEqual(current(made), { p_a: idOf(A), p_c: idOf(D) });
  await apart(made, 'b', 'c');
  assert.deepEqual(current(made), { p_a: idOf(A), p_b: idOf(B), p_c: idOf(D) });
});

test('the home that stays has the best of what is in it still, not its own of before nor none', async () => {
  const C: V = { on: 'c', at: 4, score: 66 }, screen: V = { on: 'a', at: 2, stage: 'screen', tier: 'no', judge: 's1' };
  for (const own of [[], [screen]]) {
    const made = await world([...own, B, C]);
    await join(made, 20, 'b', 'a');
    await join(made, 21, 'c', 'a');
    assert.deepEqual(current(made), { p_a: idOf(B) });
    await apart(made, 'b', 'a');
    assert.deepEqual(current(made), { p_a: idOf(C), p_b: idOf(B) });
    await apart(made, 'c', 'a');
    assert.deepEqual(current(made), { ...(own.length ? { p_a: idOf(screen) } : {}), p_b: idOf(B), p_c: idOf(C) });
  }
});

test('an opportunity a join hid while the floor was lowered is no news when it comes back; one of its own later is', async () => {
  const made = await world([{ ...F, on: 'a', at: 5, score: 75, judge: 'j1' }, { ...B, judge: 'j2' }]);
  taught(made);
  await join(made, 20, 'b', 'a');
  made.raw.prepare(`UPDATE hunts SET alert_floor = 74`).run();
  await apart(made, 'b', 'a');
  assert.deepEqual([current(made).p_a, await due(made)], [idOf({ ...F, on: 'a', at: 5 }), []]);
  const quiet = await world([A, B]);
  taught(quiet);
  await join(quiet, 20, 'b', 'a');
  await apart(quiet, 'b', 'a');
  assert.equal((quiet.raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE key = 'p_a'`).get() as any).n, 0, 'nothing silences the home that stays');
});

test('a verdict of an older run that arrives late leaves the current one current', async () => {
  const final = { ...F, at: 5, judge: 'j1' };                // of one judge the final call stands, though the assessment is later
  const made = await world([{ ...A, at: 9 }, final]);
  await join(made, 20, 'b', 'a');
  const now = current(made);
  assert.deepEqual(now, { p_a: idOf(final) });
  await send(made, 7, { inputs: [INPUT], verdicts: [{ property_id: 'p_a', hunt: OWNER_HUNT, stage: 'assess', tier: 'maybe', score: 50, why: 'late', tradeoffs: [], unknowns: [], red_flags: [], energy: null, input_hash: INPUT.hash, judge_version: 'j1', models: 't' }] });
  assert.deepEqual(current(made), now);
});


test('an update corrects old asking prices without touching a verdict', async () => {
  const made = await world([A]);
  const { raw } = made;
  raw.exec(`UPDATE listings SET property_id = 'p_a';
    UPDATE listings SET price = 280000 WHERE key = 'site-a:b';
    UPDATE listings SET price = 260000, data = '{"detail":"mail"}' WHERE key = 'site-a:c';`);
  const update = readFileSync(new URL('../migrations/0053_asking_price.sql', import.meta.url), 'utf8');
  raw.exec(update);
  assert.equal(costs(made).p_a, 280000);
  assert.deepEqual(current(made), { p_a: idOf(A) });
  raw.exec("UPDATE listings SET gone = 1, missed_runs = 3 WHERE key = 'site-a:b'");
  raw.exec(update);
  assert.equal(costs(made).p_a, 300000);
});
