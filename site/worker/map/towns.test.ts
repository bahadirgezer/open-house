// Where the towns stand (map/towns.ts), made again from the site's postcode areas and compared: the table changes only
// with the shapes or with the towns the watcher can search.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTowns } from './towns-build.ts';
import { TOWN_AT } from './towns.ts';
import { PLACES } from '../lib/places.ts';
import { COVERS } from './cover.ts';
import { placeKit, type Town } from './place-kit.ts';

const TOPO = JSON.parse(readFileSync(new URL('../../postcodes/belgium-postcodes.topo.json', import.meta.url), 'utf8'));
const KIT = placeKit(COVERS);

test('the towns are the ones the postcode areas make, one for each town the watcher can search', () => {
  const built = buildTowns(TOPO, PLACES.map(([pc]) => pc));
  assert.deepEqual(Object.keys(built).sort(), PLACES.map(([pc]) => pc).sort(), 'every searchable postcode has its area');
  for (const [pc, t] of Object.entries(built)) assert.deepEqual(TOWN_AT[pc], t, `map/towns.ts ${pc} is not what the postcodes make: ${JSON.stringify(t)}`);
  assert.equal(Object.keys(TOWN_AT).length, Object.keys(built).length);
});

// Two postcodes lie wholly inside another, whose outline here is its outer edge alone.
const INSIDE: Record<string, string> = { '3742': '3740', '9451': '9450' };

test('each town\'s name stands inside its own outline, and nowhere else but in the one round it', () => {
  const town = (pc: string): Town => [pc, pc, TOWN_AT[pc]!.at[0], TOWN_AT[pc]!.at[1], 'm', TOWN_AT[pc]!.ring];
  const all = Object.keys(TOWN_AT).map(town);
  for (const t of all) {
    // A view far in, on the town's name: the town whose outline holds the middle of the map is that town alone.
    const v = { lat: t[2], lon: t[3], z: 18 };
    const here = KIT.townsHere(all, v, { x0: -100, y0: -100, x1: 100, y1: 100 });
    assert.deepEqual(here.map((h) => h[0]), [INSIDE[t[0]], t[0]].filter(Boolean), `${t[0]}: ${here.map((h) => h[0]).join(', ')}`);
  }
});
