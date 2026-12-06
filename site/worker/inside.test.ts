// A home outside a hunt's search, and why: the run's own rule, by the fixture the
// run reads too (tests/test_outside.py), and the words that say it, from the reader's side.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outside, shortWhy, whyWords, type Facts, type Why } from './inside.ts';
import type { Scope } from './store.ts';
import { FIXTURE as PLACES_FIXTURE, PLACE, SCHOOL, STATION4, WORK } from './lib/places-fixture.ts';

const FIXTURE = JSON.parse(readFileSync(new URL('../../tests/fixtures/search.json', import.meta.url), 'utf8')) as {
  cases: Array<{ name: string; search: Scope; home: Partial<Facts>; outside: [string, number | null] | null }>;
};

/** A reason as the fixture writes it: its kind, and the bound it fails or null. */
const pair = (why: Why | null): [string, number | null] | null =>
  why === null ? null : [why.kind, why.kind === 'above' || why.kind === 'below' ? why.price : why.kind === 'bedrooms' ? why.min : null];

test('every case of the fixture', () => {
  assert.ok(FIXTURE.cases.length >= 25, 'every rule, its edges and their order');
  for (const c of FIXTURE.cases) {
    const h = c.home;
    const home = { postcode: h.postcode ?? null, price: h.price ?? null, bedrooms: h.bedrooms ?? null, type: h.type ?? null, lat: null, lon: null };
    assert.deepEqual(pair(outside(home, { version: 1, scope: c.search }, [])), c.outside, c.name);
  }
});

/** A home of the places fixture: its point, and facts no search leaves out. */
const at = (lat: number | null, lon: number | null): Facts & { lat: number | null; lon: number | null } => ({ postcode: '2800', price: 300_000, bedrooms: 3, type: 'house', lat, lon });
const ANY: Scope = { types: ['house', 'apartment'], postcodes: ['2800'], price_min: null, price_max: null, bedrooms_min: null };
const NO_SEARCH = { version: 0, scope: { ...ANY, postcodes: [] } };

test('a hunt whose search was never set asks none of the search\'s checks, and still its places\' limits', () => {
  const elsewhere = { ...at(51.0146, 4.4745), postcode: '1000', price: 9_000_000 };
  assert.equal(outside(elsewhere, NO_SEARCH, []), null, 'version 0: no area, no price');
  assert.equal(outside(elsewhere, { version: 1, scope: ANY }, [])?.kind, 'area', 'version 1: the area first');
  const far = { ...elsewhere, lat: 50.95 };
  assert.equal(outside(far, NO_SEARCH, [SCHOOL])?.kind, 'far', 'version 0 asks the limits all the same');
});

test('every home of the places fixture is past School\'s limit exactly when the fixture says so', () => {
  for (const h of PLACES_FIXTURE.homes) {
    const why = outside(at(h.lat, h.lon), NO_SEARCH, [PLACE[h.place]]);
    assert.equal(why?.kind === 'far', h.past, h.name);
    if (why?.kind === 'far') {
      assert.equal(why.place, 'School');
      assert.equal(why.limitKm, 3);
      assert.equal(Math.round(why.km * 10) / 10, h.km, `${h.name}: the judges' km`);
    }
  }
});

test('the search\'s checks come first, then each place with a limit in the order of importance; no limit and no pin leave nothing out', () => {
  const north = (km: number) => at(51.0146 + km / 111.19492664455873, 4.4745);   // School's meridian, km north of it
  const above = { ...north(5), price: 900_000 };
  assert.equal(outside(above, { version: 1, scope: { ...ANY, price_max: 410_000 } }, [SCHOOL])?.kind, 'above', 'the price before the limit');
  // 5 km north of School is 4,7 km from Mechelen station: past both School's 3 km and Station's 4 km. The first in the order names it.
  assert.equal((outside(north(5), NO_SEARCH, [SCHOOL, STATION4]) as { place: string }).place, 'School');
  assert.equal((outside(north(5), NO_SEARCH, [STATION4, SCHOOL]) as { place: string }).place, 'Station');
  assert.equal(outside(north(40), NO_SEARCH, [WORK]), null, 'Work has no limit');
  assert.equal(outside(at(null, null), NO_SEARCH, [SCHOOL, STATION4]), null, 'a home with no pin');
  assert.equal(outside(at(51.0146, null), NO_SEARCH, [SCHOOL]), null, 'half a pin is none');
});

test('the words, from each side', () => {
  const yours = { your: 'your', you: 'you' }, theirs = { your: 'their', you: 'they' };
  const moms = { your: 'Mom & Dad’s', you: 'Mom & Dad' }, lisas = { your: 'Lisa’s', you: 'Lisa' };
  assert.equal(whyWords({ kind: 'area' }, yours), 'outside your area');
  assert.equal(whyWords({ kind: 'area' }, theirs, ['Heffen', 'Duffel']), 'outside their area, Heffen and Duffel');
  assert.equal(whyWords({ kind: 'area' }, yours, ['Mechelen']), 'outside your area, Mechelen');
  assert.equal(whyWords({ kind: 'area' }, moms, ['Mechelen', 'Heffen', 'Duffel']), 'outside Mom & Dad’s area, Mechelen, Heffen and Duffel');
  assert.equal(whyWords({ kind: 'area' }, moms, ['Mechelen', 'Heffen', 'Duffel', 'Lier']), 'outside Mom & Dad’s area', 'four places or more: none named');
  assert.equal(whyWords({ kind: 'above', price: 350_000 }, yours), 'above your price, up to € 350.000');
  assert.equal(whyWords({ kind: 'above', price: 0 }, yours), 'above your price, up to € 0', 'a bound of 0 is said as one');
  assert.equal(whyWords({ kind: 'below', price: 200_000 }, moms), 'below Mom & Dad’s price, from € 200.000');
  assert.equal(whyWords({ kind: 'bedrooms', min: 3 }, yours), 'fewer bedrooms than your search, from 3');
  assert.equal(whyWords({ kind: 'type' }, yours), 'not a type you search');
  assert.equal(whyWords({ kind: 'type' }, theirs), 'not a type they search');
  assert.equal(whyWords({ kind: 'type' }, moms), 'not a type Mom & Dad search');
  assert.equal(whyWords({ kind: 'type' }, lisas), 'not a type Lisa searches', 'a name of one person takes "searches", as wantWords');
  assert.equal(shortWhy({ kind: 'area' }, theirs), 'outside their area');
  assert.equal(shortWhy({ kind: 'above', price: 350_000 }, yours), 'above your price');
  assert.equal(shortWhy({ kind: 'below', price: 1 }, moms), 'below Mom & Dad’s price');
  assert.equal(shortWhy({ kind: 'bedrooms', min: 3 }, yours), 'fewer bedrooms than your search');
  assert.equal(shortWhy({ kind: 'type' }, lisas), 'not a type Lisa searches');
});

test('far from a place, in the site\'s numbers: a decimal comma under 10 km, whole km from 10', () => {
  const yours = { your: 'your', you: 'you' };
  assert.equal(whyWords({ kind: 'far', place: 'School', km: 3.42, limitKm: 3 }, yours), '3,4 km from School, farther than its 3 km limit');
  assert.equal(whyWords({ kind: 'far', place: 'School', km: 61.7, limitKm: 3 }, yours), '62 km from School, farther than its 3 km limit');
  assert.equal(whyWords({ kind: 'far', place: 'Grandma’s', km: 2.68, limitKm: 2.5 }, { your: 'their', you: 'they' }), '2,7 km from Grandma’s, farther than its 2,5 km limit');
  assert.equal(shortWhy({ kind: 'far', place: 'School', km: 3.42, limitKm: 3 }, yours), 'farther than its 3 km limit');
});

test('a pin beyond 100 km of every city is past a limit, and no km is said of it', () => {
  // How far draws no km there, as lib/places.ts distances says none (a pin at 0, 0); the panel
  // says no km either, and the lists leave it out all the same (store.ts searchWhere measures it).
  const home = { postcode: '2800', price: null, bedrooms: null, type: null, lat: 0, lon: 0 };
  const why = outside(home, NO_SEARCH, [SCHOOL]);
  assert.deepEqual(why, { kind: 'far', place: 'School', km: null, limitKm: 3 });
  assert.equal(whyWords(why!, { your: 'your', you: 'you' }), 'far from Flanders and Brussels, farther than School’s 3 km limit');
  assert.equal(shortWhy(why!, { your: 'your', you: 'you' }), 'farther than its 3 km limit');
});
