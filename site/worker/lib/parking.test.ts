// What the Parking row says (lib/parking.ts): no score; the judges' reading of the ad where there is
// one, else what an ad's details list, else that nothing says.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factOf, listedOf, listedWords, parkingSaid } from './parking.ts';

const raw = (facts: unknown) => JSON.stringify({ tier: 'opportunity', score: 80, facts });
const fact = (parking: string, parking_price: number | null = null) => factOf(raw({ parking, parking_price, tenancy: 'unknown', let_until: null }));
const said = (f: ReturnType<typeof factOf>, ads: Array<Record<string, unknown>>) => parkingSaid(f, listedOf(ads));

test('the judges read the ad: included, extra with or without its price, none', () => {
  // Three ads, the one garage box listed as a box in one and an indoor place in another.
  assert.deepEqual(said(fact('included'), [{}, { garage_box: 1 }, { parking_indoor: 1 }]), { word: 'Included', note: '1 garage' });
  assert.deepEqual(said(fact('included'), [{}]), { word: 'Included', note: 'The ad says one comes with it' });
  // A garage in two ads, its price on top.
  assert.deepEqual(said(fact('extra', 35000), [{ parking_indoor: 1 }, { garage_box: 1 }]), { word: '+ € 35.000', note: '1 garage, on top of the price' });
  // A price on top, nothing in the details.
  assert.deepEqual(said(fact('extra', 15000), [{}]), { word: '+ € 15.000', note: 'On top of the price' });
  assert.deepEqual(said(fact('extra'), [{}]), { word: 'Extra', note: 'On top of the price' });
  // The ad says none, and its details nothing, or zero.
  assert.deepEqual(said(fact('none'), [{}]), { word: 'None', note: 'The ad says there is none' });
  assert.deepEqual(said(fact('none'), [{ garage_box: 0 }]), { word: 'None', note: 'The ad says there is none' });
});

test('only the details list a place: what they list, never "Included"', () => {
  // An older verdict without the judges' facts, one indoor place in the details: the ad's text may
  // sell the place for more, so the details alone never say it is in the price.
  assert.deepEqual(said(null, [{ parking_indoor: 1 }]), { word: 'Yes', note: '1 indoor place, in the ad\'s details' });
  // The judges found nothing, two of five ads list an outdoor place.
  assert.deepEqual(said(fact('unknown'), [{ parking_outdoor: 1 }, {}, {}, { parking_outdoor: 1 }, {}]), { word: 'Yes', note: '1 outdoor place, in the ad\'s details' });
  // The details win over a "none" they contradict: the row says only what one ad lists.
  assert.deepEqual(said(fact('none'), [{ garage_box: 1 }]), { word: 'Yes', note: '1 garage, in the ad\'s details' });
  // Details that list zero of each.
  assert.deepEqual(said(null, [{ garage_box: 0, parking_indoor: 0, parking_outdoor: 0 }]), { word: 'None', note: 'The ad\'s details list none' });
  assert.deepEqual(said(fact('unknown'), [{ parking_outdoor: 0 }]), { word: 'None', note: 'The ad\'s details list none' });
});

test('nothing says: "Not in the ad" only where the judges read the ad for parking', () => {
  // The judges read the ad, it says nothing.
  assert.deepEqual(said(fact('unknown'), [{}]), { word: null, note: 'Not in the ad' });
  // An older verdict and empty details: the ad's text may still name a place.
  assert.deepEqual(said(null, [{}]), { word: null, note: 'Not in the ad\'s details' });
  assert.deepEqual(said(null, []), { word: null, note: 'Not in the ad\'s details' });
});

test('the judges\' facts: only a verdict that fits the contract counts', () => {
  assert.deepEqual(fact('extra', 30000), { parking: 'extra', price: 30000 });
  assert.deepEqual(fact('included', 5000), { parking: 'included', price: null }, 'a price only with extra');
  assert.equal(fact('maybe'), null);
  assert.deepEqual(fact('extra', -5), { parking: 'extra', price: null });
  assert.deepEqual(fact('extra', 2.5), { parking: 'extra', price: null });
  assert.deepEqual(fact('extra', 10_000_000), { parking: 'extra', price: null });
  for (const r of [null, undefined, '', 'not json', '[]', '{"facts": null}', '{"facts": "included"}', JSON.stringify({ tier: 'no' })]) {
    assert.equal(factOf(r), null, String(r));
  }
});

test('the details are read ad by ad: the ad that lists the most places, as it lists them', () => {
  assert.equal(listedOf([]), null);
  assert.equal(listedOf([{}, { garage_box: null, parking_indoor: 'None' }]), null, 'a source\'s "None" states nothing');
  assert.deepEqual(listedOf([{ garage_box: 1 }, { garage_box: 1, parking_outdoor: 1 }]), { garage: 1, indoor: 0, outdoor: 1 });
  // One place two ads name differently is called by its more covered name, whichever ad comes first.
  for (const ads of [[{ parking_indoor: 1 }, { garage_box: 1 }], [{ garage_box: 1 }, { parking_indoor: 1 }]]) {
    assert.deepEqual(listedOf(ads), { garage: 1, indoor: 0, outdoor: 0 }, 'a box before an indoor place');
  }
  for (const ads of [[{ parking_outdoor: 1 }, { parking_indoor: 1 }], [{ parking_indoor: 1 }, { parking_outdoor: 1 }]]) {
    assert.deepEqual(listedOf(ads), { garage: 0, indoor: 1, outdoor: 0 }, 'an indoor place before an outdoor one');
  }
  assert.deepEqual(listedOf([{ garage_box: 1 }, { parking_indoor: 1, parking_outdoor: 1 }]), { garage: 0, indoor: 1, outdoor: 1 }, 'more places first');
  assert.deepEqual(listedOf([{ garage_box: true }]), { garage: 1, indoor: 0, outdoor: 0 }, 'true is one');
  assert.deepEqual(listedOf([{ garage_box: '2' }]), { garage: 2, indoor: 0, outdoor: 0 });
  assert.equal(listedOf([{ garage_box: -1 }, { parking_indoor: 1.5 }, { parking_outdoor: false }]), null, 'no count a person would write');
  assert.equal(listedWords({ garage: 2, indoor: 1, outdoor: 3 }), '2 garages, 1 indoor place, 3 outdoor places');
  assert.equal(listedWords({ garage: 0, indoor: 0, outdoor: 0 }), '');
});
