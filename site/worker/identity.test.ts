// One home, one row: the site makes an address's key itself and the database refuses a second
// live home under it. Everything goes through the Worker, on real SQL. The shapes are
// three in which portals write one flat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IDENTITY } from './lib/address.ts';
import { cron } from './push.ts';
import { certificate, identityReport, tidyAddresses } from './store.ts';
import { browse, get, INPUT, ntfyInbox, post, session, setStep, T0, testDb, verdict } from './lib/testdb.ts';
import { OWNER_HUNT } from './people.ts';

const inbox = ntfyInbox();
// The cases the run's Python reads too: here, what counts as an EPC certificate number.
const shared = JSON.parse(readFileSync(new URL('../../schema/address-cases.json', import.meta.url), 'utf8')) as {
  certificates: Array<{ ref: string | null; is: string | null }> };
const HOUR = 3_600_000;
const KEY = '2800|modelstraat|84|306';
/** A finished run, `hours` after T0. */
const run = (n: number, hours = n) => ({ id: `r_${n}`, kind: 'normal', started: T0 + hours * HOUR, finished: T0 + hours * HOUR + 60_000 });
// One flat, as three portals write it.
const siteA = (id: string, over: object = {}) => ({ id, postcode: '2800', street: 'Modelstraat', number: '84', box: '0306', status: 'for_sale', ...over });
const siteB = (id: string, over: object = {}) => ({ id, postcode: '2800', street: 'Modelstraat 84', number: '0306', status: 'for_sale', ...over });
const listing = (id: string, property_id: string, data: object = {}) => ({ key: `site-a:${id}`, property_id, source: 'site-a', source_id: id,
  url: `https://x/${id}`, data, hash: 'h', row_hash: 'r', price: 300000, status: 'for_sale', missed_runs: 0, gone: false });
const send = async (env: any, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return JSON.parse(text);
};
const home = (raw: any, id: string) => ({ ...(raw.prepare(
  `SELECT street, number, box, address_key, address_slot, address_id, identity_version, merged_into FROM properties WHERE id = ?`).get(id) as any) });
const n = (raw: any, sql: string) => (raw.prepare(sql).get() as any).n;
/** What is logged as an error from here to the end of the test: a failure made on purpose does not shout. */
const errors = (t: any): unknown[][] => {
  const logged: unknown[][] = [];
  t.mock.method(console, 'error', (...said: unknown[]) => { logged.push(said); });
  return logged;
};
const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A row as the database held it before this rule: no key, no version, the portal's own shape. */
const before = (raw: any, id: string, street: string | null, number: string | null, box: string | null, postcode: string | null = '2800') =>
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, postcode, street, number, box, T0, T0);

// ---------------------------------------------------------------- the database's own rule

/** What Health says of which home is which when nothing looks wrong. */
const NONE = { twice: [], certificates: [], misread: [], alike: [], mixed: [] };

test('the database itself refuses a second live home under one address', () => {
  const { raw } = testDb();
  const put = (id: string, key: string | null, slot = 0, merged: string | null = null) => raw.prepare(
    `INSERT INTO properties (id, address_key, address_slot, merged_into, first_seen, last_seen) VALUES (?, ?, ?, ?, 1, 1)`).run(id, key, slot, merged);
  put('p_1', KEY);
  assert.throws(() => put('p_2', KEY), /UNIQUE/, 'the same key and slot');
  put('p_3', KEY, 1);                                   // stated as another home at that address
  assert.throws(() => put('p_4', KEY, 1), /UNIQUE/);
  put('p_5', KEY, 0, 'p_1');                            // merged away: it holds nothing
  put('p_6', null);
  put('p_7', null);                                     // no address known: no rule
  assert.throws(() => raw.exec(`UPDATE properties SET merged_into = NULL WHERE id = 'p_5'`), /UNIQUE/, 'it cannot come back beside the home it became');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 5);
});

test('and a second live home under one id of the official address register', () => {
  const { raw } = testDb();
  const put = (id: string, register: string | null, slot = 0, merged: string | null = null) => raw.prepare(
    `INSERT INTO properties (id, address_id, address_slot, merged_into, first_seen, last_seen) VALUES (?, ?, ?, ?, 1, 1)`).run(id, register, slot, merged);
  put('p_1', 'be-vl:7000001');
  assert.throws(() => put('p_2', 'be-vl:7000001'), /UNIQUE/);
  put('p_3', 'be-vl:7000001', 1);
  put('p_4', 'be-vl:7000001', 0, 'p_1');
  put('p_5', null);
  put('p_6', null);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 5);
});

// ---------------------------------------------------------------- ingest

test('ingest stores an address as its parts and its key, whatever shape the portal wrote it in', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [siteB('p_1'), { id: 'p_2', postcode: '2800', street: 'Kladstraat 42' },
    { id: 'p_3', postcode: '2801', street: 'Voorbeeldsesteenweg', number: '317 bus 0202' }, { id: 'p_4', postcode: '2800' }] });
  assert.deepEqual(home(raw, 'p_1'), { street: 'Modelstraat', number: '84', box: '0306', address_key: KEY, address_slot: 0, address_id: null,
    identity_version: IDENTITY, merged_into: null });
  assert.deepEqual(home(raw, 'p_2'), { ...home(raw, 'p_2'), street: 'Kladstraat', number: '42', box: null, address_key: '2800|kladstraat|42|' });
  assert.deepEqual(home(raw, 'p_3'), { ...home(raw, 'p_3'), street: 'Voorbeeldsesteenweg', number: '317', box: '0202', address_key: '2801|voorbeeldsesteenweg|317|202' });
  assert.deepEqual(home(raw, 'p_4'), { ...home(raw, 'p_4'), street: null, address_key: null, identity_version: IDENTITY }, 'no address: no key, and never a guess');
});

test('a second home at an address a live home has is refused, and nothing of that batch is stored', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [siteA('p_old')] });
  const refused = await send(env, { run: run(2), properties: [{ id: 'p_else', postcode: '2800', street: 'Kladstraat', number: '42' }, siteB('p_new')],
    listings: [listing('9', 'p_new'), listing('8', 'p_else')] }, 400);
  assert.deepEqual([refused.property, refused.same_as, refused.address_key], ['p_new', 'p_old', KEY]);
  assert.match(refused.error, /^property p_new: p_old is already the home at Modelstraat 84 bus 0306, 2800 /, 'it names the home it collides with');
  assert.match(refused.error, /send its listing under p_old, merge the two, or state another home at that address with "address_slot"/);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 1, 'not the second home, and not the other home of that batch');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM listings`), 0);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM runs`), 1);
});

test('two homes in one batch at one address are refused', async () => {
  const { env, raw } = testDb();
  const refused = await send(env, { run: run(1), properties: [siteA('p_a'), siteB('p_b')] }, 400);
  assert.deepEqual([refused.property, refused.same_as, refused.address_key], ['p_b', 'p_a', KEY]);
  assert.match(refused.error, /p_a/);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 0);
});

test('the same home sent again under its own id is fine and changes nothing', async () => {
  const { env, raw } = testDb();
  const all = () => JSON.stringify(raw.prepare(`SELECT * FROM properties ORDER BY id`).all());
  const batch = { run: run(1), properties: [siteA('p_1', { price: 300000 })], listings: [listing('1', 'p_1')] };
  await send(env, batch);
  const was = all();
  await send(env, batch);
  assert.equal(all(), was);
  await send(env, { run: run(1), properties: [siteB('p_1', { price: 300000 })] });   // another portal's shape of the same address
  assert.equal(all(), was);
  await send(env, { run: run(1), properties: [siteA('p_1', { price: 300000 }), siteB('p_1', { price: 300000 })] });   // twice in one batch
  assert.equal(all(), was);
});

test('a thinner row keeps the address that was known, and its key', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [siteA('p_1', { address_slot: 1, address_id: 'be-vl:7000001' })] });
  const was = home(raw, 'p_1');
  assert.deepEqual([was.address_key, was.address_slot, was.address_id], [KEY, 1, 'be-vl:7000001']);
  await send(env, { run: run(2), properties: [{ id: 'p_1', postcode: '2800', street: 'Modelstraat 84', price: 310000 }] });   // no box, no slot, no id
  assert.deepEqual(home(raw, 'p_1'), was);
  await send(env, { run: run(3), properties: [{ id: 'p_1', price: 320000 }] });
  assert.deepEqual(home(raw, 'p_1'), was);
  assert.equal(n(raw, `SELECT price AS n FROM properties WHERE id = 'p_1'`), 320000);
});

test('with a slot a second home at that address is stored, and a third in the same slot is refused', async () => {
  const { env, raw } = testDb();
  const at = (id: string, over: object = {}) => ({ id, postcode: '2800', street: 'Modelstraat', number: '12', ...over });
  await send(env, { run: run(1), properties: [at('p_1')] });
  await send(env, { run: run(2), properties: [at('p_2')] }, 400);
  await send(env, { run: run(2), properties: [at('p_2', { address_slot: 1 })] });
  assert.deepEqual([home(raw, 'p_2').address_key, home(raw, 'p_2').address_slot], ['2800|modelstraat|12|', 1]);
  const refused = await send(env, { run: run(3), properties: [at('p_3', { street: 'Modelstraat 12', number: null, address_slot: 1 })] }, 400);
  assert.equal(refused.same_as, 'p_2');
  await send(env, { run: run(3), properties: [at('p_2')] });                 // sent again without its slot: it keeps it
  assert.equal(home(raw, 'p_2').address_slot, 1);
  await send(env, { run: run(4), properties: [at('p_3', { address_slot: 2 }), at('p_4', { address_slot: 2 })] }, 400);   // two in one batch, one slot
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 2);
});

test('a slot that is not 0 to 99, or a register id that is not one, is refused', async () => {
  const { env, raw } = testDb();
  for (const address_slot of [-1, 100, 1.5, '1', true, [1]]) {
    const refused = await send(env, { run: run(1), properties: [siteA('p_1', { address_slot })] }, 400);
    assert.match(refused.error, /property p_1: "address_slot"/, JSON.stringify(address_slot));
  }
  for (const address_id of ['7000001', 'be-wal:7000001', 'be-vl:', 'be-vl:70 01', 'BE-VL:7000001', `be-vl:${'9'.repeat(61)}`, 'be-vl:7000001\n', 7000001, {}]) {
    const refused = await send(env, { run: run(1), properties: [siteA('p_1', { address_id })] }, 400);
    assert.match(refused.error, /property p_1: "address_id"/, JSON.stringify(address_id));
  }
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 0);
  await send(env, { run: run(1), properties: [siteA('p_1', { address_slot: 99, address_id: 'be-vl:7000001' }),
    { id: 'p_2', address_slot: 0, address_id: 'be-bru:1234567/b-2.1' }, { id: 'p_3', address_slot: null, address_id: null }] });
  assert.deepEqual([home(raw, 'p_1').address_slot, home(raw, 'p_2').address_id, home(raw, 'p_3').address_slot, home(raw, 'p_3').address_id],
    [99, 'be-bru:1234567/b-2.1', 0, null]);
});

test('a second home under one register id is refused too, whatever the portals wrote as its address', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [{ id: 'p_old', postcode: '2800', street: 'Voorbeeldhof', number: '21', box: '1.1', address_id: 'be-vl:77' }] });
  const refused = await send(env, { run: run(2), properties: [{ id: 'p_new', postcode: '2800', street: 'Voorbeeldhof', number: '21', box: 'A', address_id: 'be-vl:77' }],
    listings: [listing('9', 'p_new')] }, 400);
  assert.deepEqual([refused.property, refused.same_as, refused.address_id], ['p_new', 'p_old', 'be-vl:77']);
  assert.match(refused.error, /^property p_new: p_old is already the home with the register's address be-vl:77/);
  await send(env, { run: run(2), properties: [{ id: 'p_a', address_id: 'be-vl:78' }, { id: 'p_b', address_id: 'be-vl:78' }] }, 400);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 1);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM listings`), 0);
  await send(env, { run: run(2), properties: [{ id: 'p_new', postcode: '2800', street: 'Voorbeeldhof', number: '21', box: 'A', address_id: 'be-vl:77', address_slot: 1 }] });
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 2);
});

test('a home merged away no longer holds its address; the home it became holds its own', async () => {
  const { env, raw } = testDb();
  const klad = (id: string) => ({ id, postcode: '2800', street: 'Kladstraat', number: '42' });
  await send(env, { run: run(1), properties: [siteA('p_old'), klad('p_stays')] });
  await send(env, { run: run(2), merges: [{ from: 'p_old', into: 'p_stays' }] });
  await send(env, { run: run(3), properties: [siteB('p_new')] });
  assert.equal(home(raw, 'p_new').address_key, KEY, 'the address is free again');
  const refused = await send(env, { run: run(4), properties: [klad('p_late')] }, 400);
  assert.equal(refused.same_as, 'p_stays');
  await send(env, { run: run(4), properties: [siteA('p_old')] });          // a row for the signpost: taken, and it holds nothing
  assert.deepEqual([home(raw, 'p_old').merged_into, home(raw, 'p_new').address_key], ['p_stays', KEY]);
});

test('a batch that adds a home at a held address and merges the holder away is refused: one thing a batch', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [siteA('p_old'), { id: 'p_stays', postcode: '2800' }] });
  const refused = await send(env, { run: run(2), properties: [siteB('p_new')], merges: [{ from: 'p_old', into: 'p_stays' }] }, 400);
  assert.equal(refused.same_as, 'p_old');
  assert.equal(home(raw, 'p_old').merged_into, null);
});

test('the home that stays takes the register id of the one merged away, when it has none', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [siteA('p_a', { address_id: 'be-vl:1' }), { id: 'p_b', postcode: '2800' },
    { id: 'p_c', postcode: '2800', address_id: 'be-vl:3' }, { id: 'p_d', postcode: '2800', address_id: 'be-vl:4' }] });
  const merges = { run: run(2), merges: [{ from: 'p_a', into: 'p_b' }, { from: 'p_c', into: 'p_d' }] };
  await send(env, merges);
  await send(env, merges);                                                   // sent again: as it was
  assert.deepEqual([home(raw, 'p_b').address_id, home(raw, 'p_d').address_id], ['be-vl:1', 'be-vl:4']);
  await send(env, { run: run(3), properties: [{ id: 'p_e', postcode: '2800', address_id: 'be-vl:1' }] }, 400);   // p_b holds it now
});

test('an older run arriving late changes neither the address nor its key', async () => {
  const { env, raw } = testDb();
  const klad = { postcode: '2800', street: 'Kladstraat', number: '42' };
  await send(env, { run: run(2), properties: [{ id: 'p_1', postcode: '2800', street: 'Modelstraat', number: '12' }] });
  const was = home(raw, 'p_1');
  assert.equal(was.address_key, '2800|modelstraat|12|');
  await send(env, { run: run(1), properties: [{ id: 'p_1', ...klad, address_slot: 3, address_id: 'be-vl:1' }] });
  assert.deepEqual(home(raw, 'p_1'), was);
  await send(env, { run: run(3), properties: [{ id: 'p_2', ...klad }] });
  await send(env, { run: run(1), properties: [{ id: 'p_1', ...klad }] });   // by now another home's address: still nothing to refuse, nothing changes
  assert.deepEqual(home(raw, 'p_1'), was);
  assert.equal(home(raw, 'p_2').address_key, '2800|kladstraat|42|');
  await send(env, { run: run(4), properties: [{ id: 'p_1', ...klad }] }, 400);   // a newer run saying the same is a second home there
});

test('a second home that slips in between the look and the write is refused, not an error', async () => {
  const made = testDb();
  const { env, raw } = made;
  made.between(/INSERT INTO properties/, async () => {            // another writer gets there first, between the look and the write
    raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, address_key, identity_version, first_seen, last_seen)
                 VALUES ('p_fast', '2800', 'Modelstraat', '84', '0306', ?, ?, 1, 1)`).run(KEY, IDENTITY);
  });
  const res = await post(env, '/api/ingest', { run: run(1), properties: [siteA('p_slow')], listings: [listing('1', 'p_slow')] });
  const body = await res.json() as any;
  assert.equal(res.status, 409, JSON.stringify(body));
  assert.match(body.error, /another home took an address in this batch/);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 1);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM listings`), 0);
  const again = await send(env, { run: run(1), properties: [siteA('p_slow')] }, 400);   // sent again, it is told which home
  assert.equal(again.same_as, 'p_fast');
});

// ---------------------------------------------------------------- the homes stored before the rule

test('tidy keys the homes stored before the rule, and leaves a home stored twice for the run to merge', async () => {
  const { env, raw } = testDb();
  before(raw, 'p_a', 'Modelstraat', '84', '0306');           // as Site A wrote it
  before(raw, 'p_b', 'Modelstraat 84', '0306', null);        // as Site B did
  before(raw, 'p_c', 'Modelstraat 84', '0306', null);        // and Site C
  before(raw, 'p_d', 'Kladstraat 42', null, null);           // another home
  before(raw, 'p_e', null, null, null);                       // a home with no address
  const untouched = { address_key: null, address_slot: 0, address_id: null, identity_version: null, merged_into: null };
  const twice = [{ address_key: KEY, ids: ['p_a', 'p_b', 'p_c'] }];

  assert.deepEqual(await tidyAddresses(env), { filled: 2, twice });
  assert.deepEqual(home(raw, 'p_d'), { ...untouched, street: 'Kladstraat', number: '42', box: null, address_key: '2800|kladstraat|42|', identity_version: IDENTITY });
  assert.deepEqual(home(raw, 'p_e'), { ...untouched, street: null, number: null, box: null, identity_version: IDENTITY }, 'no address: looked at, and no key');
  assert.deepEqual(home(raw, 'p_a'), { ...untouched, street: 'Modelstraat', number: '84', box: '0306' });
  assert.deepEqual(home(raw, 'p_b'), { ...untouched, street: 'Modelstraat 84', number: '0306', box: null }, 'never picked between');
  assert.deepEqual(home(raw, 'p_c'), { ...untouched, street: 'Modelstraat 84', number: '0306', box: null });
  assert.deepEqual(await tidyAddresses(env), { filled: 0, twice }, 'again: nothing changes');
  assert.deepEqual(await identityReport(env), { ...NONE, twice });

  await send(env, { run: run(1), merges: [{ from: 'p_a', into: 'p_b' }, { from: 'p_c', into: 'p_b' }] });   // the run says which stays
  assert.deepEqual(home(raw, 'p_b'), { ...untouched, street: 'Modelstraat', number: '84', box: '0306', address_key: KEY, identity_version: IDENTITY });
  assert.deepEqual(await identityReport(env), NONE);
  const refused = await send(env, { run: run(2), properties: [siteA('p_new')] }, 400);
  assert.equal(refused.same_as, 'p_b', 'and the home that stayed holds the address');
});

test('tidy leaves a home whose address a keyed home already has, and reports the two', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [siteA('p_a')] });
  before(raw, 'p_b', 'Modelstraat 84', '0306', null);
  before(raw, 'p_c', 'Modelstraat 84 bus 0306', null, null);
  raw.exec(`UPDATE properties SET address_slot = 1 WHERE id = 'p_c'`);       // stated as another home there: no clash
  assert.deepEqual(await tidyAddresses(env), { filled: 1, twice: [{ address_key: KEY, ids: ['p_a', 'p_b'] }] });
  assert.deepEqual([home(raw, 'p_b').address_key, home(raw, 'p_b').street], [null, 'Modelstraat 84']);
  assert.deepEqual([home(raw, 'p_c').address_key, home(raw, 'p_c').street, home(raw, 'p_c').box], [KEY, 'Modelstraat', '0306']);
});

test('tidy is safe to run again, takes a few at a time, and makes a key again when the rules are raised', async () => {
  const { env, raw } = testDb();
  const all = () => JSON.stringify(raw.prepare(`SELECT * FROM properties ORDER BY id`).all());
  await send(env, { run: run(1), properties: [siteA('p_1'), { id: 'p_2', postcode: '2800', street: 'Kladstraat', number: '42' }] });
  const was = all();
  assert.deepEqual(await tidyAddresses(env), { filled: 0, twice: [] });
  assert.equal(all(), was);
  raw.exec(`UPDATE properties SET identity_version = 0, address_key = '2800|made by|older|rules', street = 'Modelstraat 84', number = '0306', box = NULL WHERE id = 'p_1'`);
  assert.deepEqual(await tidyAddresses(env), { filled: 1, twice: [] });
  assert.equal(all(), was, 'the key and the parts are as the rules of today make them');
  for (const i of [1, 2, 3]) before(raw, `p_old${i}`, `Modelstraat ${i}`, null, null);
  assert.equal((await tidyAddresses(env, 2)).filled, 2);
  assert.equal((await tidyAddresses(env, 2)).filled, 1);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE identity_version = ${IDENTITY} AND address_key IS NOT NULL`), 5);
});

test('the hourly cron tidies by itself, and so does every batch that can change a home, before it looks', async () => {
  const { env, raw } = testDb();
  before(raw, 'p_d', 'Kladstraat 42', null, null);
  assert.equal((await cron(env, T0)).tidy, 'ok');
  assert.equal(home(raw, 'p_d').address_key, '2800|kladstraat|42|');
  before(raw, 'p_f', 'Modelstraat 12', null, null);
  await send(env, { run: run(1), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_d' })] });   // a verdict looks at no home
  await send(env, { run: run(1) });                                          // nor does a run's head, or its end
  assert.equal(home(raw, 'p_f').address_key, null, 'the home waits for its key');
  const refused = await send(env, { run: run(2), properties: [{ id: 'p_new', postcode: '2800', street: 'Modelstraat', number: '12' }] }, 400);
  assert.equal(refused.same_as, 'p_f', 'a batch with a home in it tidies first: the home that waited holds its address');
  assert.equal(home(raw, 'p_f').address_key, '2800|modelstraat|12|');
  before(raw, 'p_g', 'Modelstraat 14', null, null);
  await send(env, { run: run(3), listings: [listing('1', 'p_d')] });         // any batch that can change a home, even one with no home row in it
  assert.equal(home(raw, 'p_g').address_key, '2800|modelstraat|14|');
  before(raw, 'p_h', 'Modelstraat 16', null, null);
  await send(env, { run: run(4), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_d' })] });
  assert.equal((await cron(env, T0 + 5 * HOUR)).tidy, 'ok');
  assert.equal(home(raw, 'p_h').address_key, '2800|modelstraat|16|', 'and the hourly cron, whatever was sent');
});

// ---------------------------------------------------------------- what a batch pays for the pass

// The homes that wait are found by an index (store.ts `waiting`, identity-cost.test.ts). A pass that
// read every home before every batch would be most of what the judging reads: with 806 batches in a
// night, one a verdict, 1.35 million of the free day's 5 million rows. A
// batch of verdicts and their inputs alone has nothing to look at, so it leaves the pass to the
// next batch that has and to the hourly cron. Every other batch runs it first.

/** The query of the identity pass (store.ts `waiting`). */
const PASS = /FROM properties\s+WHERE merged_into IS NULL AND COALESCE\(identity_version, -1\) < \?/;
/** Whether the identity pass read the homes while `what` ran. */
async function passes(made: ReturnType<typeof testDb>, what: () => Promise<unknown>): Promise<boolean> {
  let read = false;
  made.between(PASS, async () => { read = true; });
  await what();
  return read;
}

test('a batch of verdicts and their inputs does not run the identity pass; a batch with a listing does', async () => {
  const made = testDb();
  const { env, raw } = made;
  await send(env, { run: run(1), properties: [{ id: 'p_1', postcode: '2800', street: 'Kladstraat', number: '42' }], listings: [listing('1', 'p_1')] });
  const judged = { run: run(2), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_1' })] };
  assert.equal(await passes(made, () => send(env, judged)), false, 'a verdict with its input');
  assert.equal(await passes(made, () => send(env, judged)), false, 'the same batch sent again');
  assert.equal(await passes(made, () => send(env, { run: run(3), verdicts: [verdict({ property_id: 'p_1', stage: 'assess' })] })), false,
    'a verdict on an input stored already');
  assert.equal(await passes(made, () => send(env, { run: run(3) })), false, "a run's end");
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM verdicts WHERE property_id = 'p_1'`), 3, 'the verdicts are stored all the same: the final call, the opportunity it stands on, and the later one');
  assert.equal(await passes(made, () => send(env, { run: run(4), listings: [listing('1', 'p_1')] })), true, 'a listing');
});

test('every part of a batch but verdicts, inputs, counts, register checks, prints, settled pairs and reports runs the identity pass first, as before', async () => {
  const at = T0 + 2 * HOUR;
  const parts: Record<string, Array<Record<string, unknown>>> = {
    properties: [{ id: 'p_3', postcode: '2800', street: 'Modelstraat', number: '12' }],
    listings: [listing('3', 'p_1')],
    events: [{ property_id: 'p_1', listing_key: 'site-a:1', at, kind: 'price', old: '300000', new: '290000' }],
    verdicts: [verdict({ property_id: 'p_1' })],
    health: [{ source: 'site-a', requests: 3, results: 9, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' }],
    proposals: [{ id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, base_version: 1, text: 'A garage outweighs 500 m.', diff: '+ A garage outweighs 500 m', rationale: 'three thumbs down' }],
    inputs: [INPUT],
    pages: [{ source: 'site-a', url: 'https://x/1', outcome: 'blocked', detail: 'HTTP 403', body: 'aGVsbG8=' }],
    merges: [{ from: 'p_2', into: 'p_1' }],
    candidates: [{ a: 'p_1', b: 'p_2', reason: 'same place' }],
    skipped: [{ key: 'site-a:99', row_hash: 'r', facts: { postcode: '1000', type: 'house', price: 950000, bedrooms: 5 } }],
    mail: [{ id: 'm_1', source: 'site-e', outcome: 'ok', listings: 1 }],
    places: [{ property_id: 'p_1', looked_up_at: at, read_lat: 51.04, read_lon: 4.47, region: 'be-vl', precision: 'exact', error: 'no answer' }],
    register_ids: [{ property_id: 'p_1', address_id: 'be-vl:7000001' }],
    missed: [{ key: 'site-a:1', property_id: 'p_1', missed_runs: 1 }],   // a count of runs absent: no home moves
    register_checked: [{ property_id: 'p_1', address_key: '2800|kladstraat|42|' }],   // only noted: which home is which does not change
    prints: [{ url: 'https://img.test/1/01.jpg', print: '0123456789abcdef0123456789abcdef' }],   // a photo's print: no home moves
    settled: [{ a: 'p_1', b: 'p_2', rule: 'energy use' }],   // a pair the run's rules settled as two homes: no home moves
    readdressed: [{ property_id: 'p_1', postcode: '2800', street: 'Kladstraat', number: '46', box: null, address_slot: 0 }],
    reports: [{ hunt: OWNER_HUNT, judged: 3, new: 1, waiting: 9, unchecked: 0, places: 1, only: false }],   // a run's report per hunt: no home moves
  };
  for (const [part, rows] of Object.entries(parts)) {
    const made = testDb();
    const { env } = made;
    const seeded = await send(env, { run: run(1), inputs: [INPUT], listings: [listing('1', 'p_1'), listing('2', 'p_2')],
      properties: [{ id: 'p_1', postcode: '2800', street: 'Kladstraat', number: '42' }, { id: 'p_2', postcode: '2800', street: 'Kladstraat', number: '44' }] });
    assert.deepEqual(Object.keys(seeded.counts).sort(), Object.keys(parts).sort(), 'every part the site counts is named here');
    assert.equal(await passes(made, () => send(env, { run: run(2), [part]: rows })), !['verdicts', 'inputs', 'missed', 'register_checked', 'prints', 'settled', 'reports'].includes(part), part);
  }
});

test('no home gets in at an address two homes stored before the rule share, and neither of the two is picked', async () => {
  const { env, raw } = testDb();
  before(raw, 'p_b', 'Modelstraat 84', '0306', null);
  before(raw, 'p_c', 'Modelstraat 84 bus 0306', null, null);
  const untouched = { address_key: null, address_slot: 0, address_id: null, identity_version: null, merged_into: null };
  const refused = await send(env, { run: run(1), properties: [siteA('p_new')], listings: [listing('1', 'p_new')] }, 400);
  assert.deepEqual([refused.property, refused.same_as, refused.address_key], ['p_new', 'p_b', KEY]);
  assert.match(refused.error, /^property p_new: p_b is already the home at Modelstraat 84 bus 0306, 2800 /);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 2, 'not a third');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM listings`), 0);

  const again = await send(env, { run: run(1), properties: [{ id: 'p_c', price: 300000 }] }, 400);   // one of the two, sent again
  assert.equal(again.same_as, 'p_b', 'it cannot take the key from the other: the two are merged first');
  assert.deepEqual(home(raw, 'p_b'), { ...untouched, street: 'Modelstraat 84', number: '0306', box: null });
  assert.deepEqual(home(raw, 'p_c'), { ...untouched, street: 'Modelstraat 84 bus 0306', number: null, box: null });
  await send(env, { run: run(1), listings: [listing('2', 'p_c')] });         // a listing of one of them is still taken
  await send(env, { run: run(1), properties: [siteA('p_other', { address_slot: 1 })] });   // another home there, stated on purpose

  await send(env, { run: run(2), merges: [{ from: 'p_c', into: 'p_b' }] });
  await send(env, { run: run(3), properties: [{ id: 'p_b', price: 310000 }] });
  assert.deepEqual(home(raw, 'p_b'), { ...untouched, street: 'Modelstraat', number: '84', box: '0306', address_key: KEY, identity_version: IDENTITY });

  // Each of the two holds the address in its own slot, like a home with a key does.
  const klad = { postcode: '2800', street: 'Kladstraat', number: '42' };
  before(raw, 'p_s', 'Kladstraat 42', null, null);
  before(raw, 'p_t', 'Kladstraat 42', null, null);
  raw.exec(`UPDATE properties SET address_slot = 1 WHERE id IN ('p_s', 'p_t')`);
  const second = await send(env, { run: run(4), properties: [{ id: 'p_u', ...klad, address_slot: 1 }] }, 400);
  assert.equal(second.same_as, 'p_s');
  await send(env, { run: run(4), properties: [{ id: 'p_u', ...klad }] });   // slot 0 there is nobody's
});

test('a batch is stored when the tidying fails, and the homes not yet tidied hold their addresses all the same', async (t) => {
  const { env, raw } = testDb();
  const logged = errors(t);
  before(raw, 'p_b', 'Modelstraat 84', '0306', null);
  const db = env.DB as any;
  const batch = db.batch;
  const failOnce = () => { db.batch = async () => { db.batch = batch; throw new Error('the database is away'); }; };   // tidy's write
  failOnce();
  const refused = await send(env, { run: run(1), properties: [siteA('p_new')] }, 400);
  assert.equal(refused.same_as, 'p_b', 'it has no key, and it is still the home at that address');
  failOnce();
  await send(env, { run: run(1), properties: [{ id: 'p_b', price: 300000 }] });   // sent again, without its address
  assert.equal(logged.length, 2, 'both failures are in the log');
  assert.deepEqual(home(raw, 'p_b'), { street: 'Modelstraat', number: '84', box: '0306', address_key: KEY, address_slot: 0, address_id: null,
    identity_version: IDENTITY, merged_into: null }, 'the key of its address, not of the shape it was stored in');
});

test('a corrected house number or street does not keep the old box', async () => {
  const { env, raw } = testDb();
  const now = () => { const h = home(raw, 'p_1'); return [h.street, h.number, h.box, h.address_key]; };
  const say = async (hours: number, row: object) => { await send(env, { run: run(hours), properties: [{ id: 'p_1', ...row }] }); return now(); };
  await send(env, { run: run(1), properties: [siteA('p_1', { price: 300000, bedrooms: 2 })] });
  assert.deepEqual(await say(2, { street: 'Modelstraat', number: '86' }), ['Modelstraat', '86', null, '2800|modelstraat|86|'],
    'number 84 was wrong: box 0306 was a box of 84');
  assert.deepEqual({ ...(raw.prepare(`SELECT postcode, price, bedrooms FROM properties WHERE id = 'p_1'`).get() as any) },
    { postcode: '2800', price: 300000, bedrooms: 2 }, 'everything else it did not say is kept');
  assert.deepEqual(await say(3, { street: 'Modelstraat', number: '86', box: 'bus 0102' }), ['Modelstraat', '86', '0102', '2800|modelstraat|86|102']);
  assert.deepEqual(await say(4, { street: 'MODELSTRAAT 86' }), ['MODELSTRAAT', '86', '0102', '2800|modelstraat|86|102'],
    'the same address written another way, without its box: a thinner row, and the box is kept');
  assert.deepEqual(await say(5, { price: 310000 }), ['MODELSTRAAT', '86', '0102', '2800|modelstraat|86|102'], 'no address at all: kept');
  assert.deepEqual(await say(6, { number: '88' }), ['MODELSTRAAT', '88', null, '2800|modelstraat|88|'], 'only the number, and another one');
  assert.deepEqual(await say(7, { street: 'Kladstraat', number: '42', box: '3' }), ['Kladstraat', '42', '3', '2800|kladstraat|42|3'], 'a new address with its own box');
  assert.deepEqual(await say(8, { street: 'Modelstraat' }), ['Modelstraat', null, null, null],
    'another street and no number: 42 was a number of Kladstraat, so there is no number and no key');

  // A row that names no street and no number keeps the box whatever is stored, even an address with no number yet.
  await send(env, { run: run(1), properties: [{ id: 'p_2', postcode: '2800', street: 'Modelvest', box: '03.02' }] });
  await send(env, { run: run(2), properties: [{ id: 'p_2', price: 250000 }] });
  assert.deepEqual([home(raw, 'p_2').street, home(raw, 'p_2').number, home(raw, 'p_2').box], ['Modelvest', null, '03.02']);
});

test('the register\'s id is the id of an address: a home whose address changes does not keep it', async () => {
  const { env, raw } = testDb();
  const id = () => home(raw, 'p_1').address_id;
  await send(env, { run: run(1), properties: [{ id: 'p_1', postcode: '2800', street: 'Kladstraat', number: '42', status: 'for_sale', address_id: 'be-vl:700101' }] });
  await send(env, { run: run(2), properties: [{ id: 'p_1', price: 350000 }] });
  assert.equal(id(), 'be-vl:700101', 'a row that says nothing of the address keeps it');
  await send(env, { run: run(3), properties: [{ id: 'p_1', street: 'KLADSTRAAT 42' }] });
  assert.equal(id(), 'be-vl:700101', 'the same address written another way keeps it');
  await send(env, { run: run(4), properties: [{ id: 'p_1', street: 'Kladstraat', number: '44' }] });
  assert.equal(id(), null, 'number 44 is another address: 700101 is not its id');
  await send(env, { run: run(5), properties: [{ id: 'p_1', street: 'Kladstraat', number: '46', address_id: 'be-vl:700103' }] });
  assert.equal(id(), 'be-vl:700103', 'and a new address may come with its own');
});

test('the hourly check does all its work when the tidying fails, and says that it did', async (t) => {
  const { env, raw } = testDb();
  const logged = errors(t);
  inbox.length = 0;
  await send(env, { run: run(0) });                                          // a run ended at T0, and then nothing
  before(raw, 'p_d', 'Kladstraat 42', null, null);
  const db = env.DB as any;
  const prepare = db.prepare;
  db.prepare = (sql: string) => {
    if (sql.includes('identity_version IS NULL')) throw new Error('the database is away');   // what tidy reads
    return prepare(sql);
  };
  const result = await cron(env, T0 + 30 * HOUR);
  assert.deepEqual([result.silence, result.sent, result.failed, result.tidy], ['alarmed', 1, 0, 'failed']);
  assert.equal(inbox.length, 1, 'the alarm went out');
  assert.equal(logged.length, 1, 'and why the tidying failed is in the log');
  db.prepare = prepare;
  assert.equal((await cron(env, T0 + 31 * HOUR)).tidy, 'ok');
  assert.equal(home(raw, 'p_d').address_key, '2800|kladstraat|42|');
});

// ---------------------------------------------------------------- what the run reads, and what he sees

test('the run reads each home\'s key, slot, register id and first day, and each listing\'s certificate number', async () => {
  const { env } = testDb();
  await send(env, { run: run(1), properties: [siteB('p_1', { address_slot: 1, address_id: 'be-vl:7000001' }), { id: 'p_2', postcode: '2800' }],
    listings: [listing('1', 'p_1', { epc_ref: '20230101-0001234567-RES-1' }), listing('2', 'p_2', { epc_ref: '' }), listing('3', 'p_2')] });
  const homes = (await (await get(env, '/api/state?kind=properties')).json() as any).rows;
  const fields = ({ id, street, number, box, address_key, address_slot, address_id, first_seen }: any) => ({ id, street, number, box, address_key, address_slot, address_id, first_seen });
  assert.deepEqual(homes.map(fields), [
    { id: 'p_1', street: 'Modelstraat', number: '84', box: '0306', address_key: KEY, address_slot: 1, address_id: 'be-vl:7000001', first_seen: T0 + HOUR },
    { id: 'p_2', street: null, number: null, box: null, address_key: null, address_slot: 0, address_id: null, first_seen: T0 + HOUR },
  ]);
  const listings = (await (await get(env, '/api/state?kind=listings')).json() as any).rows;
  assert.deepEqual(listings.map((l: any) => [l.key, l.epc_ref]), [['site-a:1', '20230101-0001234567-RES-1'], ['site-a:2', null], ['site-a:3', null]]);
});

test('two live homes whose listings name one EPC certificate are reported; an empty number never is', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: ['p_1', 'p_2', 'p_3', 'p_4', 'p_5', 'p_6'].map((id) => ({ id, postcode: '2800' })), listings: [
    listing('1', 'p_1', { epc_ref: '20230101-0001234567-RES-1' }), listing('2', 'p_1', { epc_ref: '20230101-0001234567-RES-1' }),
    listing('3', 'p_2', { epc_ref: ' 20230101 0001234567 res 1' }),          // the same number, as another portal wrote it
    listing('4', 'p_3', { epc_ref: '' }), listing('5', 'p_4', { epc_ref: '' }), listing('6', 'p_4'), listing('7', 'p_5', { epc_ref: null }),
    listing('8', 'p_3', { epc_ref: 'n/a' }), listing('9', 'p_4', { epc_ref: 'N/A' }),   // no certificate at all
    listing('10', 'p_5', { epc_ref: '20240202-0007654321-RES-1' }), listing('11', 'p_6', { epc_ref: '20230101-0001234567-RES-1' }),
  ] });
  raw.exec(`UPDATE properties SET merged_into = 'p_5' WHERE id = 'p_6'`);    // a signpost is not a home, whatever still points at it
  assert.deepEqual(await identityReport(env), { ...NONE, certificates: [{ epc_ref: '202301010001234567RES1', ids: ['p_1', 'p_2'] }] });
  await send(env, { run: run(2), merges: [{ from: 'p_2', into: 'p_1' }] });
  assert.deepEqual(await identityReport(env), NONE, 'merged: one home now');
});

test('only the Flemish certificate of one dwelling is a certificate: every shared case', () => {
  assert.ok(shared.certificates.length >= 10, 'the file holds the cases');
  for (const c of shared.certificates) assert.equal(certificate(c.ref), c.is, JSON.stringify(c.ref));
  assert.equal(certificate(20221011), null, 'what is not text is not one');
  // The edges of the pattern, which the shared cases do not reach: all of the text, a date and ten digits, RES, one or two digits.
  // A digit too many or too few is taken as it stands: every ad of one flat carries the same slip.
  for (const ref of ['202210-0001234567-RES-1', '2022101111-0001234567-RES-1', '20221011-0001234567-RES-123', '20221011-0001234567-RES',
    'EPC 20221011-0001234567-RES-1', '20221011-0001234567-RES-1 (2022)', '20221011-0001234567-RES-1 20221011-0001234567-RES-1']) {
    assert.equal(certificate(ref), null, ref);
  }
  assert.equal(certificate('20221011-0001234567-RES-12'), '202210110001234567RES12');
});

test('homes that say the same thing where a certificate number belongs do not share a certificate', async () => {
  const { env } = testDb();
  const said = ['In aanvraag', 'Niet beschikbaar', '12/03/2024', '20230101-0001234567-GD-1'];   // the last: the common parts of one building, on every flat in it
  const ids = said.flatMap((_, i) => [`p_${i}a`, `p_${i}b`]);
  await send(env, { run: run(1), properties: ids.map((id) => ({ id, postcode: '2800' })),
    listings: ids.map((id, i) => listing(String(i), id, { epc_ref: said[i >> 1] })) });
  assert.deepEqual(await identityReport(env), NONE);
  assert.match(await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text(), /No home is stored twice\./);
});

test('Health names the homes stored twice, each a link, and says so in one quiet line when none is', async () => {
  const { env, raw } = testDb();
  const health = async () => (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  assert.match(await health(), /No run yet\.[^]*No home is stored twice\./);
  await send(env, { run: run(1), properties: [siteA('p_a'), { id: 'p_x', postcode: '2800' }, { id: 'p_y', postcode: '2800' }],
    listings: [listing('1', 'p_x', { epc_ref: '20230101-0001234567-RES-1' }), listing('2', 'p_a')] });
  let html = await health();
  assert.match(html, /<p class="soft">No home is stored twice\.<\/p>/);
  assert.doesNotMatch(html, /Stored twice/);

  before(raw, 'p_b', 'Modelstraat 84', '0306', null);
  before(raw, 'p_<i>', 'Modelstraat 84', '0306', null);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
               VALUES ('site-a:3', 'p_y', 'site-a', '3', 'u', ?, 'h', 'r', 1, 1)`).run(JSON.stringify({ epc_ref: '20230101-0001234567-res-1' }));
  html = await health();
  assert.match(html, /<h2>Stored twice<\/h2>/);
  assert.doesNotMatch(html, /No home is stored twice/);
  assert.match(html, /Same address[^]*<a class="link" href="\/p\/p_a">p_a<\/a>, <a class="link" href="\/p\/p_b">p_b<\/a>/);
  assert.match(html, /Same EPC certificate[^]*<a class="link" href="\/p\/p_x">p_x<\/a>, <a class="link" href="\/p\/p_y">p_y<\/a>/);
  assert.ok(html.includes(esc(KEY)) && html.includes('202301010001234567RES1'), 'with the address and the number they share');
  assert.ok(html.includes('p_&lt;i&gt;') && !html.includes('p_<i>'), 'everything is escaped');
});

test('one address reads the same on its page, whichever portal wrote it', async () => {
  for (const shape of [siteA('p_1'), siteB('p_1'), { id: 'p_1', postcode: '2800', street: 'Modelstraat 84 bus 0306' }]) {
    const { env } = testDb();
    await send(env, { run: run(1), properties: [shape], listings: [listing('1', 'p_1')] });
    const html = await (await browse(env, '/p/p_1', { headers: { cookie: await session(env) } })).text();
    assert.match(html, /<h1 lang="nl">Modelstraat 84 bus 0306<\/h1>/, JSON.stringify(shape));
  }
});

// ---------------------------------------------------------------- the order of a deploy

// Nothing is built for this: a change of the database is applied before the Worker that needs it
// (`pnpm ship` does it in that order). These say what each order does.

test('the migration first: the Worker of before goes on storing homes, and they are keyed once the new one runs', async () => {
  const { env, raw } = testDb();
  // The statement the Worker ran before this change, as it was: it names none of the new columns.
  const old = raw.prepare(
    `INSERT INTO properties (id, postcode, street, number, box, lat, lon, type, bedrooms, living_m2, plot_m2,
                             price, status, main_photo, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET postcode = COALESCE(excluded.postcode, postcode), street = COALESCE(excluded.street, street),
       number = COALESCE(excluded.number, number), box = COALESCE(excluded.box, box), lat = COALESCE(excluded.lat, lat),
       lon = COALESCE(excluded.lon, lon), type = COALESCE(excluded.type, type), bedrooms = COALESCE(excluded.bedrooms, bedrooms),
       living_m2 = COALESCE(excluded.living_m2, living_m2), plot_m2 = COALESCE(excluded.plot_m2, plot_m2),
       price = COALESCE(excluded.price, price), status = excluded.status,
       main_photo = COALESCE(excluded.main_photo, main_photo), last_seen = excluded.last_seen
     WHERE excluded.last_seen >= properties.last_seen`);
  for (const price of [300000, 310000]) old.run('p_1', '2800', 'Modelstraat 84', '0306', null, null, null, null, null, null, null, price, 'for_sale', null, T0, T0);
  assert.deepEqual(home(raw, 'p_1'), { street: 'Modelstraat 84', number: '0306', box: null, address_key: null, address_slot: 0, address_id: null,
    identity_version: null, merged_into: null });
  await send(env, { run: run(1) });                                          // the new Worker's first batch: a run's end looks at no home
  assert.equal(home(raw, 'p_1').address_key, null);
  assert.equal((await cron(env, T0)).tidy, 'ok');                           // its first hour
  assert.deepEqual([home(raw, 'p_1').street, home(raw, 'p_1').address_key], ['Modelstraat', KEY]);
});

test('the Worker first, without the migration: a batch with a home is not stored, and the hourly check still runs', async (t) => {
  const { env, raw } = testDb();
  const logged = errors(t);
  inbox.length = 0;
  raw.exec(`DROP INDEX one_home_per_address; DROP INDEX one_home_per_register_id; DROP INDEX properties_waiting;
            ALTER TABLE properties DROP COLUMN address_key; ALTER TABLE properties DROP COLUMN address_slot;
            ALTER TABLE properties DROP COLUMN address_id; ALTER TABLE properties DROP COLUMN identity_version`);   // the database as it was before the keys
  await send(env, { run: run(0) });                                          // a batch with no home in it is stored
  const res = await post(env, '/api/ingest', { run: run(1), properties: [siteA('p_1')], listings: [listing('1', 'p_1')] });
  assert.equal(res.status, 500);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties`), 0);
  assert.equal((await get(env, '/api/state?kind=properties')).status, 500, 'the run cannot read the homes either');
  assert.equal((await browse(env, '/health', { headers: { cookie: await session(env) } })).status, 500);
  const result = await cron(env, T0 + 30 * HOUR);
  assert.deepEqual([result.silence, result.sent, result.tidy], ['alarmed', 1, 'failed'], 'the silence alarm is not lost with it');
  assert.ok(logged.length >= 4);
});

// ---------------------------------------------------------------- the register's id, set by itself

const houseAt = (id: string, number: string, over: object = {}) => ({ id, postcode: '2800', street: 'Kladstraat', number, status: 'for_sale', ...over });
const whole = (raw: any, id: string) => ({ ...(raw.prepare(`SELECT * FROM properties WHERE id = ?`).get(id) as any) });
const ids = (n: number, rows: object[], extra: object = {}) => ({ run: { id: `r_ids_${n}`, kind: 'mac', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 }, register_ids: rows, ...extra });

test('a register id is stored on its home and changes nothing else about it', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42', { status: 'gone', price: 350000 })] });
  setStep(raw, 'p_1', 'visiting', 5);
  const before = whole(raw, 'p_1');
  const res = await send(env, ids(9, [{ property_id: 'p_1', address_id: 'be-vl:700101' }]));
  assert.equal(res.counts.register_ids, 1);
  assert.deepEqual(whole(raw, 'p_1'), { ...before, address_id: 'be-vl:700101' },
    'not its status, not when it was last seen, not what he set: a home that went away is not brought back');
  await send(env, ids(9, [{ property_id: 'p_1', address_id: 'be-vl:700101' }]));          // the same batch again
  assert.equal(home(raw, 'p_1').address_id, 'be-vl:700101');
});

test('a batch of an older run that arrives later is still stored after a register id was set', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42')] });
  await send(env, ids(9, [{ property_id: 'p_1', address_id: 'be-vl:700101' }]));           // a pass that started at hour 9
  await send(env, { run: run(5), properties: [houseAt('p_1', '42', { status: 'gone', price: 340000 })] });   // started at hour 5, arrives now
  assert.deepEqual([whole(raw, 'p_1').status, whole(raw, 'p_1').price], ['gone', 340000], 'the register pass did not move the clock on the home');
});

test('a register id another home has is refused, naming that home, and nothing is stored', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42'), houseAt('p_2', '44'), houseAt('p_3', '46')] });
  await send(env, ids(2, [{ property_id: 'p_1', address_id: 'be-vl:700101' }]));
  const res = await send(env, ids(3, [{ property_id: 'p_3', address_id: 'be-vl:700103' }, { property_id: 'p_2', address_id: 'be-vl:700101' }]), 400);
  assert.deepEqual([res.property, res.same_as, res.address_id], ['p_2', 'p_1', 'be-vl:700101']);
  assert.equal(home(raw, 'p_3').address_id, null, 'the other row of the batch is not stored either');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM runs WHERE id = 'r_ids_3'`), 0);
  const twice = await send(env, ids(4, [{ property_id: 'p_2', address_id: 'be-vl:700109' }, { property_id: 'p_3', address_id: 'be-vl:700109' }]), 400);
  assert.deepEqual([twice.property, twice.same_as], ['p_3', 'p_2'], 'two homes in one batch');
  raw.exec(`UPDATE properties SET address_slot = 1 WHERE id = 'p_2'`);
  await send(env, ids(5, [{ property_id: 'p_2', address_id: 'be-vl:700101' }]));
  assert.equal(home(raw, 'p_2').address_id, 'be-vl:700101', 'a home stated to be another home at that address may share the id');
});

test('a register id is not sent for a home that has another, is unknown or was merged away, or in a bad shape', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42'), houseAt('p_2', '44')] });
  await send(env, ids(2, [{ property_id: 'p_1', address_id: 'be-vl:700101', lat: 51.02, lon: 4.48 }]));
  assert.match((await send(env, ids(3, [{ property_id: 'p_1', address_id: 'be-vl:777' }]), 400)).error, /p_1 has be-vl:700101/);
  await send(env, ids(3, [{ property_id: 'p_2', address_id: 'be-vl:900' }]));        // an id from before its point was asked for
  await send(env, ids(3, [{ property_id: 'p_2', address_id: 'be-vl:700102', lat: 51.021, lon: 4.48 }]));
  assert.equal(home(raw, 'p_2').address_id, 'be-vl:700102', 'the register, asked by the address as it is now, is right');
  assert.match((await send(env, ids(3, [{ property_id: 'p_nobody', address_id: 'be-vl:1' }]), 400)).error, /unknown property p_nobody/);
  assert.match((await send(env, ids(3, [{ property_id: 'p_2', address_id: '7000001' }]), 400)).error, /like be-vl:\d{7}$/);
  assert.match((await send(env, ids(3, [{ address_id: 'be-vl:1' }]), 400)).error, /property_id/);
  await send(env, { run: run(4), merges: [{ from: 'p_2', into: 'p_1' }] });
  assert.match((await send(env, ids(5, [{ property_id: 'p_2', address_id: 'be-vl:700102' }]), 400)).error, /merged into p_1/);
  assert.match((await send(env, ids(6, [{ property_id: 'p_1', address_id: 'be-vl:700101' }], { properties: [houseAt('p_9', '48')] }), 400)).error, /by themselves/);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE id = 'p_9'`), 0);
});

test('a home whose register id another home holds stands at the register\'s point too, and keeps it', async () => {
  const { env, raw } = testDb();
  const pin = { lat: 51.02831, lon: 4.48491 }, register = { lat: 51.02839, lon: 4.48501 };
  await send(env, { run: run(1), properties: [houseAt('p_1', '42', pin), houseAt('p_2', '44', pin)] });
  const key = () => whole(raw, 'p_2').address_key;
  await send(env, { run: run(2), register_checked: [{ property_id: 'p_2', address_key: key(), ...register }, { property_id: 'p_1', address_key: whole(raw, 'p_1').address_key }] });
  await send(env, { run: run(3), properties: [houseAt('p_2', '44', { ...pin, price: 280000 }), houseAt('p_1', '42', { lat: 51.05, lon: 4.47 })] });
  const at = (id: string) => [whole(raw, id).lat, whole(raw, id).lon, whole(raw, id).placed_key];
  assert.deepEqual(at('p_2'), [register.lat, register.lon, key()], 'no ad moves it');
  assert.deepEqual(at('p_1'), [51.05, 4.47, null], 'a home the register does not have has its ads\' pin');
  const said = (await (await get(env, '/api/state?kind=properties')).json() as any).rows;
  assert.deepEqual(said.map((p: any) => p.placed_key), [null, key()], 'and the run, and the sun, can tell the two');
});

test('a point goes with the address it was brought for: another address has another pin, or none', async () => {
  const { env, raw } = testDb();
  const point = { lat: 51.02, lon: 4.48 };
  await send(env, { run: run(1), properties: ['1', '2', '3'].map((n) => houseAt(`p_${n}`, `4${n}`, { lat: 51.05, lon: 4.47 })) });
  await send(env, ids(2, ['1', '2', '3'].map((n) => ({ property_id: `p_${n}`, address_id: `be-vl:70010${n}`, ...point }))));
  const row = (id: string, number: string, over = {}) => ({ property_id: id, postcode: '2800', street: 'Kladstraat', number, box: null, address_slot: 0, ...over });
  await send(env, { run: run(3), readdressed: [row('p_1', '51'), row('p_2', '52', { lat: 51.03, lon: 4.49 }), row('p_3', '43', { lat: 51.03, lon: 4.49, address_slot: 1 })] });
  const at = (id: string) => [whole(raw, id).lat, whole(raw, id).lon, whole(raw, id).address_id];
  assert.deepEqual(at('p_1'), [null, null, null], 'the old address\'s point is not this one\'s');
  assert.deepEqual(at('p_2'), [51.03, 4.49, null]);
  assert.deepEqual(at('p_3').slice(0, 2), [51.02, 4.48], 'the same address in another slot keeps its point');
});

test('an address that changes and changes back is asked about again', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42', { lat: 51.05, lon: 4.47 })] });
  await send(env, ids(2, [{ property_id: 'p_1', address_id: 'be-vl:700101', lat: 51.02, lon: 4.48 }]));
  for (const [n, number] of [[3, '44'], [4, '42']] as const) await send(env, { run: run(n), properties: [houseAt('p_1', number, { lat: 51.05, lon: 4.47 })] });
  const p = whole(raw, 'p_1');
  assert.deepEqual([p.address_key, p.address_id, p.register_checked, p.placed_key, p.lat], ['2800|kladstraat|42|', null, null, null, 51.05]);
  await send(env, ids(5, [{ property_id: 'p_1', address_id: 'be-vl:700101', lat: 51.02, lon: 4.48 }]));
  await send(env, { run: run(6), readdressed: [{ property_id: 'p_1', postcode: '2800', street: 'Kladstraat', number: '44', box: null, address_slot: 0 }] });
  assert.equal(whole(raw, 'p_1').register_checked, null);
});

test('an address that gains its box lets the register id of the building go', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42')] });
  await send(env, ids(2, [{ property_id: 'p_1', address_id: 'be-vl:700101', lat: 51.02, lon: 4.48 }]));
  await send(env, { run: run(3), properties: [houseAt('p_1', '42', { price: 300000 })] });
  assert.equal(whole(raw, 'p_1').address_id, 'be-vl:700101');
  await send(env, { run: run(4), properties: [houseAt('p_1', '42', { box: '3' })] });
  assert.equal(whole(raw, 'p_1').address_id, null, 'the box has an id of its own, and the run asks for it');
});

test('a join does not lend the register id of another address', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42'), houseAt('p_2', '42', { postcode: '2801' }), houseAt('p_3', '42', { address_slot: 1 })] });
  await send(env, ids(2, [{ property_id: 'p_2', address_id: 'be-vl:700101', lat: 51.02, lon: 4.48 }, { property_id: 'p_3', address_id: 'be-vl:700109', lat: 51.02, lon: 4.48 }]));
  await send(env, { run: run(3), merges: [{ from: 'p_2', into: 'p_1' }] });
  assert.equal(whole(raw, 'p_1').address_id, null, '2800 is not 2801: the register has the one, not the other');
  await send(env, { run: run(4), merges: [{ from: 'p_3', into: 'p_1' }] });
  assert.equal(whole(raw, 'p_1').address_id, 'be-vl:700109', 'the same address');
});

test('the register\'s point is a home\'s pin once the register knows its address, and no ad moves it until the address changes', async () => {
  const { env, raw } = testDb();
  const siteA = { lat: 51.02831, lon: 4.48491 }, register = { lat: 51.02839, lon: 4.48501 };   // one address, 11 m apart, on two buildings
  await send(env, { run: run(1), properties: [houseAt('p_1', '42'), houseAt('p_2', '44', siteA), houseAt('p_3', '46', siteA)] });
  const res = await send(env, ids(2, [{ property_id: 'p_1', address_id: 'be-vl:700101', lat: 51.02, lon: 4.48 }, { property_id: 'p_2', address_id: 'be-vl:700102', ...register },
    { property_id: 'p_3', address_id: 'be-vl:700103' }]));
  assert.equal(res.counts.register_ids, 3);
  const at = (id: string) => [whole(raw, id).lat, whole(raw, id).lon];
  assert.deepEqual(at('p_1'), [51.02, 4.48], 'a home from a mail alert is placed where the register puts its address');
  assert.deepEqual(at('p_2'), [register.lat, register.lon], 'and so is one with a pin of its own');
  assert.deepEqual(at('p_3'), [siteA.lat, siteA.lon], 'an id without a point leaves the pin');
  assert.equal(whole(raw, 'p_2').register_checked, whole(raw, 'p_2').address_key, 'and it is not asked again');
  await send(env, { run: run(3), properties: [houseAt('p_2', '44', { ...siteA, price: 280000 })] });
  assert.deepEqual([...at('p_2'), whole(raw, 'p_2').price], [register.lat, register.lon, 280000], 'its ad, read again, tells its price and does not move it');
  await send(env, { run: run(4), properties: [houseAt('p_2', '48', siteA)] });
  assert.deepEqual([...at('p_2'), whole(raw, 'p_2').address_id], [siteA.lat, siteA.lon, null], 'at another number it stands where its ad says until the register is asked');
});

test('a home that has its id from before is given its point under the same id, and a home whose id another holds gets its point too', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42', { lat: 50.1, lon: 4.1 }), houseAt('p_2', '44', { lat: 50.1, lon: 4.1 })] });
  await send(env, ids(2, [{ property_id: 'p_1', address_id: 'be-vl:700101' }]));
  await send(env, ids(3, [{ property_id: 'p_1', address_id: 'be-vl:700101', lat: 51.02, lon: 4.48 }]));
  await send(env, { run: run(4), register_checked: [{ property_id: 'p_2', address_key: '2800|kladstraat|44|', lat: 51.021, lon: 4.49 }] });
  assert.deepEqual(['p_1', 'p_2'].map((i) => [whole(raw, i).lat, whole(raw, i).lon]), [[51.02, 4.48], [51.021, 4.49]]);
  assert.match((await send(env, { run: run(5), register_checked: [{ property_id: 'p_2', address_key: '2800|kladstraat|44|', lat: 51.021 }] }, 400)).error, /both or neither/);
});

test('a register point is a latitude and a longitude in degrees, both or neither', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42')] });
  for (const bad of [{ lat: 51.1 }, { lon: 4.4 }, { lat: 91, lon: 4.4 }, { lat: '51.1', lon: '4.4' }, { lat: 0, lon: 0 }]) {
    assert.match((await send(env, ids(2, [{ property_id: 'p_1', address_id: 'be-vl:700101', ...bad }]), 400)).error,
      /register id for p_1: "lat" and "lon"/, JSON.stringify(bad));
  }
  assert.deepEqual([whole(raw, 'p_1').address_id, whole(raw, 'p_1').lat], [null, null], 'nothing of the batch is stored');
});

test('a property row that says nothing of its status keeps the status that is stored', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [houseAt('p_1', '42', { status: 'gone' }), { id: 'p_2', postcode: '2800', street: 'Kladstraat', number: '44' }] });
  assert.equal(whole(raw, 'p_2').status, 'for_sale', 'a new home with no status is for sale');
  await send(env, { run: run(2), properties: [{ id: 'p_1', price: 300000 }] });
  assert.deepEqual([whole(raw, 'p_1').status, whole(raw, 'p_1').price], ['gone', 300000], 'a price alone does not bring a home back');
  await send(env, { run: run(3), properties: [{ id: 'p_1', status: 'for_sale' }] });
  assert.equal(whole(raw, 'p_1').status, 'for_sale', 'saying so does');
});
