// People and their house hunts. The owner and
// the owner's hunt are made by the database's first file, under fixed ids.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedHunt, seedPerson, testDb } from './lib/testdb.ts';
import { mayWrite, OWNER, OWNER_HUNT, pageHunt, whoIs } from './people.ts';

test('whoIs lists hunts for them first, then by when they joined', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: 'h_lisa000000', name: 'Lisa', members: [['u_mom0000000', false, 1]] });
  seedHunt(raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [['u_mom0000000', true, 2]] });
  seedHunt(raw, { id: 'h_ann0000000', name: 'Ann', members: [['u_mom0000000', false, 0]] });
  const who = await whoIs(env, 'u_mom0000000');
  assert.deepEqual(who!.hunts.map((h) => h.hunt), ['h_mom0000000', 'h_ann0000000', 'h_lisa000000']);
  assert.deepEqual(who!.hunts[0], { hunt: 'h_mom0000000', name: 'Mom & Dad', forThem: true, pushes: true, joined: 2, renamed: null,
    places: [], placesVersion: 0, search: { version: 0, scope: { types: ['house', 'apartment'], postcodes: [], price_min: null, price_max: null, bedrooms_min: null } },
    knownPlaces: 0, untold: [], floor: 77, pushShare: 3, pool: null },
  'a new hunt has no places and no search yet, and nothing of its places to tell');
  assert.deepEqual(who!.person, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom', owner: false, signedOutBefore: 0, welcomedAt: null, lastHunt: null },
    'someone added since 0029 is not welcomed yet, and has chosen no hunt (0033)');
});

test('whoIs knows the owner as the owner, in the owner\'s hunt', async () => {
  const { env, raw } = testDb();
  const who = await whoIs(env, OWNER);
  assert.equal(who!.person.owner, true);
  assert.equal(who!.person.welcomedAt, (raw.prepare(`SELECT created FROM people WHERE id = ?`).get(OWNER) as { created: number }).created, 'here before 0029: welcomed as he came');
  assert.equal(who!.person.email, null);
  assert.deepEqual(who!.hunts.map((h) => [h.hunt, h.name, h.forThem]), [[OWNER_HUNT, 'Lena&Tom', true]]);
});

test('whoIs is null for a removed person, for one in no hunt, and for nobody', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom' });
  assert.equal(await whoIs(env, 'u_mom0000000'), null, 'in no hunt');
  seedHunt(raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [['u_mom0000000', true, 1]] });
  assert.ok(await whoIs(env, 'u_mom0000000'));
  raw.prepare(`UPDATE members SET removed_at = 5 WHERE person_id = 'u_mom0000000'`).run();
  assert.equal(await whoIs(env, 'u_mom0000000'), null, 'taken out of the only hunt');
  raw.prepare(`UPDATE members SET removed_at = NULL WHERE person_id = 'u_mom0000000'`).run();
  raw.prepare(`UPDATE people SET removed_at = 6 WHERE id = 'u_mom0000000'`).run();
  assert.equal(await whoIs(env, 'u_mom0000000'), null, 'removed');
  assert.equal(await whoIs(env, 'u_nobody0000'), null, 'nobody');
});

test('a page shows the first of the person\'s hunts, and a write may go only to one of theirs', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [['u_mom0000000', true, 1], [OWNER, false, 1]] });
  const mom = (await whoIs(env, 'u_mom0000000'))!;
  const owner = (await whoIs(env, OWNER))!;
  assert.equal(pageHunt(mom), 'h_mom0000000');
  assert.equal(pageHunt(owner), OWNER_HUNT, 'the owner\'s own hunt first: helping comes after');
  assert.equal(mayWrite(mom, 'h_mom0000000'), true);
  assert.equal(mayWrite(mom, OWNER_HUNT), false);
  assert.equal(mayWrite(owner, 'h_mom0000000'), true);
  assert.equal(mayWrite(owner, 'h_nobody0000'), false);
});

test('a person\'s id, a hunt\'s id and its name are held to their shapes', () => {
  const { raw } = testDb();
  assert.throws(() => seedPerson(raw, { id: 'mom', email: 'mom@example.com', name: 'Mom' }), /CHECK/);
  assert.throws(() => seedPerson(raw, { id: 'u_mom.000000', email: 'mom@example.com', name: 'Mom' }), /CHECK/, 'a dot would break the cookie');
  assert.throws(() => seedPerson(raw, { id: 'u_Mom0000000', email: 'mom@example.com', name: 'Mom' }), /CHECK/, 'lower case');
  assert.throws(() => seedHunt(raw, { id: 'h_mom 000000', name: 'Mom', members: [] }), /CHECK/);
  assert.throws(() => seedPerson(raw, { id: 'u_dad0000000', email: 'Dad@Example.com', name: 'Dad' }), /CHECK/, 'an address is kept in lower case');
  assert.throws(() => raw.prepare(`INSERT INTO people (id, email, name, created) VALUES ('u_dad0000000', NULL, 'Dad', 1)`).run(), /CHECK/,
    'only the owner may have no address');
  seedPerson(raw, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom' });
  assert.throws(() => seedPerson(raw, { id: 'u_mom0000001', email: 'mom@example.com', name: 'Mom 2' }), /UNIQUE/);
  assert.throws(() => seedHunt(raw, { id: 'h_long000000', name: 'Mom and Dad', members: [] }), /CHECK/, 'a name under 10 characters');
  assert.throws(() => seedHunt(raw, { id: 'h_none000000', name: '', members: [] }), /CHECK/);
});
