// The names of the towns, and the postcodes of the cities a home is placed by.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from './cities.ts';
import { CITY_POSTCODES, TOWN_NAMES } from './town-names.ts';

test('the cities stand by name, the same ones as in lib/cities.ts, and no postcode is of two of them', () => {
  const names = Object.keys(CITY_POSTCODES), codes = Object.values(CITY_POSTCODES).flat();
  assert.deepEqual(names, [...names].sort());
  assert.deepEqual(names, CITIES.map((c) => c.name));
  assert.equal(new Set(codes).size, codes.length);
  for (const pc of codes) assert.ok(TOWN_NAMES[pc], `${pc} has a name`);
});
