// A hunt's places and their version, and whoIs, which reads them and its search in its one statement.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import type { Place } from './lib/places.ts';
import { PAIR, SCHOOL, STATION4 } from './lib/places-fixture.ts';
import { seedHunt, seedPlaces, testDb } from './lib/testdb.ts';
import { MOMS, twoHunts } from './lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT, placesOf, placesOfHunt, whoIs } from './people.ts';
import { currentScope } from './store.ts';

const huntRow = (raw: DatabaseSync, id: string) => ({ ...(raw.prepare(`SELECT places, places_version FROM hunts WHERE id = ?`).get(id) as { places: string; places_version: number }) });

test('whoIs reads each hunt\'s places and search in its one statement, with no `was`', async () => {
  const { env, raw, calls } = await twoHunts();
  const moved: Place = { ...SCHOOL, movedIn: 1, was: [{ name: null, lat: 51.0172, lon: 4.4834 }] };
  await seedPlaces(env, MOMS, [moved, STATION4]);
  const search = { types: ['house'], postcodes: ['2800', '2801'], price_min: null, price_max: 450000, bedrooms_min: 2 };
  raw.prepare(`INSERT INTO scopes (at, author, json, proposal_id, hunt_id, person_id) VALUES (1, 'him', ?, NULL, ?, ?)`).run(JSON.stringify(search), MOMS, OWNER);
  const saved = (raw.prepare(`SELECT max(version) AS v FROM scopes WHERE hunt_id = ?`).get(MOMS) as { v: number }).v;
  calls();
  const who = await whoIs(env, OWNER);
  assert.equal(calls(), 1, 'one statement');
  const moms = who!.hunts.find((m) => m.hunt === MOMS)!;
  assert.deepEqual(moms.places, [{ ...SCHOOL, movedIn: 1 }, STATION4]);
  assert.equal(moms.placesVersion, 1);
  assert.deepEqual(moms.search, { version: saved, scope: search });
  assert.deepEqual(placesOf(who!, MOMS), moms.places);
  assert.deepEqual(placesOf(who!, 'h_notmine000'), [], 'none for a hunt they are not in');
  const own = who!.hunts.find((m) => m.hunt === OWNER_HUNT)!;
  assert.deepEqual(own.places, PAIR);
  const kept = await placesOfHunt(env, MOMS);
  assert.deepEqual(kept.places[0].was, moved.was, 'the owner\'s pages read `was`');
  assert.equal(kept.version, 1);
});

test('a hunt whose search was never set reads version 0', async () => {
  const { env, raw } = testDb();
  seedHunt(raw, { id: 'h_new0000000', name: 'New', members: [[OWNER, false, 5]] });
  const who = await whoIs(env, OWNER);
  const fresh = who!.hunts.find((m) => m.hunt === 'h_new0000000')!;
  assert.deepEqual(fresh.search, { version: 0, scope: (await currentScope(env, 'h_new0000000')).scope });
  assert.deepEqual(fresh.places, []);
  assert.equal(fresh.placesVersion, 0);
});

test('a Save of places moves the hunt\'s answers counter, as every write the kept numbers read must', async () => {
  const { env, raw } = testDb();
  const before = (raw.prepare(`SELECT answers FROM hunt_versions WHERE hunt_id = ?`).get(OWNER_HUNT) as { answers: number }).answers;
  await seedPlaces(env, OWNER_HUNT, [{ ...PAIR[0], name: 'Trains' }, PAIR[1]]);
  const after = (raw.prepare(`SELECT answers FROM hunt_versions WHERE hunt_id = ?`).get(OWNER_HUNT) as { answers: number }).answers;
  assert.equal(after, before + 1);
  assert.equal(huntRow(raw, OWNER_HUNT).places_version, 2);
});
