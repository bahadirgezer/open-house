// Check that the filter and the home's page agree about parking.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestPlace, factOf, listedOf, listedWords, PARKED, PARKED_ADS, parkedOf, parkingLine, parkingSaid, SAID, saidOf, type CarPlace, type ParkingAd, type Said } from './parking.ts';
import { testDb } from './testdb.ts';

const raw = (facts: unknown) => JSON.stringify({ tier: 'opportunity', score: 80, facts });
const fact = (parking: string, parking_price: number | null = null, parking_kind?: string) => factOf(raw({ parking, parking_price, ...(parking_kind ? { parking_kind } : {}), tenancy: 'unknown', let_until: null }));
const ad = (data: Record<string, unknown> = {}, said: Said = null, gone = false): ParkingAd => ({ gone, data, said });
const place = (kind: CarPlace['kind'], how: CarPlace['how'], price: number | null = null): CarPlace => ({ kind, how, price });
const said = (f: ReturnType<typeof factOf>, ads: ParkingAd[]) => parkingSaid(f, ads);

test('a place on top that the words leave open and a photo shows inside is a garage', () => {
  const flat = [ad({}, place('closed', 'extra', 25000)), ad()];
  assert.deepEqual(parkedOf(fact('extra', 25000), flat), { place: place('closed', 'extra', 25000), none: false, by: 'words' });
  assert.deepEqual(said(fact('extra', 25000), flat), { word: '+ € 25.000', note: 'A garage or a place inside, on top of the price' });
  assert.equal(parkingLine(fact('extra', 25000), flat), 'A garage or a place inside, for € 25.000 more');
});

test('who says it, the first that does: a judge who was asked, the words, a judge who was not, the form', () => {
  const kind = (f: ReturnType<typeof factOf>, ...ads: ParkingAd[]) => { const p = parkedOf(f, ads); return [p.place?.kind ?? (p.none ? 'none' : null), p.by]; };
  assert.deepEqual(kind(fact('included', null, 'open'), ad({ garage_box: 1 }, place('closed', 'included'))), ['open', 'judges'], 'a judge who was asked read the ad and saw its photos');
  assert.deepEqual(kind(fact('extra', 19000), ad({ garage_box: 1 }, place('open', 'extra', 19000))), ['open', 'words'], 'the words beat the form');
  assert.deepEqual(kind(fact('extra', 19000), ad({ parking_indoor: 1 })), ['closed', 'judges'], 'where the words’ reader found nothing the form says which');
  assert.deepEqual(kind(fact('included'), ad({ parking_outdoor: 1 })), ['open', 'judges']);
  assert.deepEqual(kind(fact('included'), ad()), ['unsaid', 'judges']);
  assert.deepEqual(kind(fact('unknown'), ad({}, place('unsaid', 'extra'))), ['unsaid', 'words'], 'a judge who found nothing hides no place the words name');
  assert.deepEqual(kind(null, ad({ garage_box: 1 }, 'none')), ['none', 'words'], '“No garage.” beats a form that counts one');
  assert.deepEqual(kind(null, ad({ garage_box: 1 }, place('open', 'included'))), ['closed', 'form'], 'a driveway the words name is no word against the garage the form counts');
  assert.deepEqual(kind(null, ad({ parking_indoor: 1 }, place('unsaid', 'extra', 19000))), ['closed', 'words'], 'of a place the words leave open the form says which');
  assert.deepEqual(parkedOf(null, [ad({ parking_outdoor: 1 }, place('unsaid', 'extra', 30000))]), { place: place('unsaid', 'extra', 30000), none: false, by: 'words', outside: true }, 'that it is outside is not believed of the form alone');
  assert.deepEqual(said(null, [ad({ parking_outdoor: 1 }, place('unsaid', 'extra', 30000))]), { word: '+ € 30.000', note: 'A parking place, on top of the price, outside by the ad’s form' });
  assert.deepEqual(kind(fact('none'), ad({ garage_box: 1 })), ['none', 'judges']);
  assert.deepEqual(kind(null, ad({ parking_indoor: 1 })), ['closed', 'form']);
  assert.deepEqual(kind(null, ad({ garage_box: 0, parking_outdoor: 0 })), ['none', 'form']);
  assert.deepEqual(kind(fact('unknown'), ad()), [null, null]);
  assert.deepEqual(kind(null), [null, null]);
});

test('an ad on its site beats one that was taken off it, which speaks only where that one says nothing', () => {
  const old = ad({ garage_box: 1 }, place('closed', 'included'), true);
  assert.deepEqual(parkedOf(null, [old, ad({}, 'none')]), { place: null, none: true, by: 'words' });
  assert.deepEqual(parkedOf(null, [old, ad({}, place('open', 'included'))]).place, place('open', 'included'));
  assert.deepEqual(parkedOf(null, [old, ad({ parking_outdoor: 1 })]).place, place('open', 'unsaid'));
  assert.deepEqual(parkedOf(null, [old, ad()]), { place: place('closed', 'included'), none: false, by: 'older' });
  assert.deepEqual(said(null, [old, ad()]), { word: 'Included', note: '1 garage, by an ad no longer on its site' });
  assert.equal(parkingLine(null, [ad({}, place('closed', 'extra', 35000), true), ad()]), 'A garage or a place inside, for € 35.000 more, by an ad no longer on its site');
  assert.deepEqual(parkedOf(fact('included'), [old, ad()]).place, place('closed', 'included'), 'a judge who says there is one: the older ad says which');
  assert.deepEqual(parkedOf(null, [old]), { place: place('closed', 'included'), none: false, by: 'words' }, 'once no ad is on its site, the last ones speak');
});

test('a place that costs money on top is never said to be in the price: one ad names it, another or the judge sells it', () => {
  // "A garage (41.000 €)" in one ad, a garage without a word on its price in the other.
  const two = [ad({}, place('closed', 'included')), ad({}, place('closed', 'extra', 41000))];
  assert.deepEqual(parkedOf(null, two).place, place('closed', 'extra', 41000));
  assert.deepEqual(parkedOf(fact('extra', 41000), [ad({}, place('closed', 'included'))]).place, place('closed', 'extra', 41000));
  assert.deepEqual(parkedOf(fact('extra'), [ad({}, place('closed', 'extra', 35000))]).place, place('closed', 'extra', 35000));
  assert.deepEqual(parkedOf(null, [ad({}, place('closed', 'included')), ad({}, place('closed', 'extra'))]).place, place('closed', 'included'), 'no price: one ad says it is in, and stands');
});

test('a judge who was asked and found none is believed over the words', () => {
  const none = factOf(raw({ parking: 'none', parking_price: null, parking_kind: null, tenancy: 'unknown', let_until: null }));
  assert.deepEqual(parkedOf(none, [ad({}, place('unsaid', 'included'))]), { place: null, none: true, by: 'judges' });
  assert.deepEqual(parkedOf(fact('none'), [ad({}, place('unsaid', 'included'))]).place, place('unsaid', 'included'), 'one who was not asked is not');
});

test('of several places the one inside, then the one that asks least of the buyer, then the cheapest', () => {
  assert.equal(bestPlace([]), null);
  assert.deepEqual(bestPlace([place('open', 'included'), place('closed', 'extra', 35000), place('unsaid', 'included')]), place('closed', 'extra', 35000));
  assert.deepEqual(bestPlace([place('closed', 'extra', 35000), place('closed', 'unsaid'), place('closed', 'included')]), place('closed', 'included'));
  assert.deepEqual(bestPlace([place('closed', 'extra'), place('closed', 'extra', 40000), place('closed', 'extra', 35000)]), place('closed', 'extra', 35000));
});

test('where the words name a building’s places and not whose they are, the judge who read the whole ad says it', () => {
  assert.deepEqual(parkedOf(fact('included'), [ad({}, place('closed', 'unsaid'))]).place, place('closed', 'included'));
  assert.deepEqual(parkedOf(fact('extra', 19000), [ad({}, place('closed', 'unsaid'))]).place, place('closed', 'extra', 19000));
  assert.deepEqual(parkedOf(fact('unknown'), [ad({}, place('closed', 'unsaid'))]).place, place('closed', 'unsaid'));
});

test('the Parking row: included, extra with or without its price, none, and what to ask', () => {
  // Three ads, the one garage box listed as a box in one and an indoor place in another.
  assert.deepEqual(said(fact('included'), [ad(), ad({ garage_box: 1 }), ad({ parking_indoor: 1 })]), { word: 'Included', note: '1 garage' });
  assert.deepEqual(said(fact('included'), [ad()]), { word: 'Included', note: 'A parking place, inside or outside is not said' });
  // A garage in two ads, at a price on top.
  assert.deepEqual(said(fact('extra', 30000), [ad({ parking_indoor: 1 }), ad({ garage_box: 1 })]), { word: '+ € 30.000', note: '1 garage, on top of the price' });
  assert.deepEqual(said(fact('extra'), [ad({}, place('open', 'extra'))]), { word: 'Extra', note: 'A place outside, on top of the price' });
  assert.deepEqual(said(null, [ad({}, place('closed', 'unsaid'))]), { word: 'Ask', note: 'The building has a garage or places inside. The ad does not say whether one comes with the home' });
  assert.deepEqual(said(fact('none'), [ad()]), { word: 'None of its own', note: 'By the ad’s words, no garage and no place comes with it' });
  assert.deepEqual(said(null, [ad({ garage_box: 1 }, 'none')]), { word: 'None of its own', note: 'By the ad’s words, no garage and no place comes with it' });
});

test('only the details list a place: what they list, never "Included"', () => {
  assert.deepEqual(said(null, [ad({ parking_indoor: 1 })]), { word: 'Yes', note: '1 indoor place, in the ad\'s details' });
  // The judges found nothing, two of five ads list an outdoor place.
  assert.deepEqual(said(fact('unknown'), [ad({ parking_outdoor: 1 }), ad(), ad(), ad({ parking_outdoor: 1 }), ad()]), { word: 'Yes', note: '1 outdoor place, in the ad\'s details' });
  assert.deepEqual(said(null, [ad({ garage_box: 0, parking_indoor: 0, parking_outdoor: 0 })]), { word: 'None of its own', note: 'The ad\'s details list none' });
  // A form that counts an outdoor place beside a garage the words name: the row does not call the garage by the form's other place.
  assert.deepEqual(said(null, [ad({ parking_outdoor: 1 }, place('closed', 'extra', 35000))]), { word: '+ € 35.000', note: 'A garage or a place inside, on top of the price' });
});

test('nothing says: "Not in the ad" only where the judges read the ad for parking', () => {
  assert.deepEqual(said(fact('unknown'), [ad()]), { word: null, note: 'Not in the ad' });
  assert.deepEqual(said(null, [ad()]), { word: null, note: 'Not in the ad\'s details' });
  assert.deepEqual(said(null, []), { word: null, note: 'Not in the ad\'s details' });
});

test('Details: the same place in words of its own', () => {
  assert.equal(parkingLine(fact('included'), [ad({ garage_box: 1 })]), '1 garage, in the price');
  assert.equal(parkingLine(fact('extra'), [ad({ garage_box: 1 })]), '1 garage, at extra cost');
  assert.equal(parkingLine(null, [ad({ garage_box: 1, parking_outdoor: 2 })]), '1 garage, 2 outdoor places');
  assert.equal(parkingLine(null, [ad({}, place('closed', 'unsaid'))]), 'The building has a garage or places inside');
  assert.equal(parkingLine(null, [ad({}, 'none')]), 'None of its own, by the ad’s words');
  assert.equal(parkingLine(null, [ad({ garage_box: 0 })]), 'None of its own');
  assert.equal(parkingLine(null, [ad()]), '');
});

test('the judges\' facts: only a verdict that fits the contract counts', () => {
  assert.deepEqual(fact('extra', 30000), { parking: 'extra', price: 30000, kind: null, asked: false });
  assert.deepEqual(fact('extra', 30000, 'closed'), { parking: 'extra', price: 30000, kind: 'closed', asked: true });
  assert.deepEqual(fact('included', 5000), { parking: 'included', price: null, kind: null, asked: false }, 'a price only with extra');
  assert.deepEqual(fact('unknown', null, 'closed'), { parking: 'unknown', price: null, kind: null, asked: true }, 'a kind only of a place');
  assert.deepEqual(fact('included', null, 'cellar'), { parking: 'included', price: null, kind: null, asked: true });
  assert.equal(fact('maybe'), null);
  assert.deepEqual(fact('extra', -5)?.price, null);
  assert.deepEqual(fact('extra', 2.5)?.price, null);
  assert.deepEqual(fact('extra', 10_000_000)?.price, null);
  for (const r of [null, undefined, '', 'not json', '[]', '{"facts": null}', '{"facts": "included"}', JSON.stringify({ tier: 'no' })]) assert.equal(factOf(r), null, String(r));
});

test('what an ad’s words say, as it is stored: a place, none, or nothing', () => {
  assert.deepEqual(saidOf('{"kind":"closed","how":"extra","price":19000}'), place('closed', 'extra', 19000));
  assert.deepEqual(saidOf('{"kind":"closed","how":"included","price":19000}'), place('closed', 'included'), 'a price only of a place on top');
  assert.equal(saidOf('{"kind":null,"how":"none","price":null}'), 'none');
  for (const r of [null, undefined, '', 'x', '[]', '{}', '{"kind":null,"how":null,"price":null}', '{"kind":"cellar","how":"extra"}', '{"kind":"open","how":"soon"}', 3]) assert.equal(saidOf(r), null, String(r));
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

test('the filter’s SQL and the page’s function say the same of every home there can be', () => {
  const { raw: db } = testDb();
  const facts = [null, { parking: 'unknown' }, { parking: 'none' }, { parking: 'included' }, { parking: 'extra', parking_price: 19000 }, { parking: 'included', parking_kind: 'open' }, { parking: 'extra', parking_kind: 'closed' }, { parking: 'none', parking_kind: null }, { parking: 'none', parking_kind: 'closed' }];
  const words: Array<[string, Record<string, unknown>, [string | null, string | null, number | null] | null]> = [
    ['nothing', {}, null], ['asked: inside', {}, ['closed', 'extra', 19000]], ['asked: not said', {}, ['unsaid', 'unsaid', null]], ['asked: outside', {}, ['open', 'included', null]], ['asked: outside, sold', {}, ['open', 'extra', 12000]], ['asked: outside, the building\'s', {}, ['open', 'unsaid', null]], ['asked: none', {}, [null, 'none', null]],
    ['asked: nothing, over the words', { parking_said: { kind: 'closed', how: 'included', price: null } }, [null, null, null]],
    ['read: inside', { parking_said: { kind: 'closed', how: 'included', price: null } }, null], ['read: none', { parking_said: { kind: null, how: 'none', price: null } }, null],
    ['before: yes', { garage_said: 'yes' }, null], ['before: extra', { garage_said: 'extra' }, null], ['before: no', { garage_said: 'no' }, null]];
  const forms: Record<string, unknown>[] = [{}, { garage_box: 0 }, { garage_box: 1 }, { parking_indoor: 1, parking_outdoor: 2 }, { parking_outdoor: 1 }];
  const home = db.prepare(`INSERT INTO properties (id, status, first_seen, last_seen) VALUES (?, 'for_sale', 1, 1)`);
  const listing = db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen, gone, missed_runs) VALUES (?, ?, 'site-a', ?, 'https://x', ?, 'h', 'r', 1, 1, ?, ?)`);
  const asked = db.prepare(`INSERT INTO ad_parking (key, kind, how, price, quote, chars, edition, at) VALUES (?, ?, ?, ?, NULL, ?, 1, 1)`);
  let n = 0;
  const homes: Array<{ id: string; fact: unknown }> = [];
  const one = (f: unknown, ads: Array<[typeof words[number], Record<string, unknown>, boolean]>) => {
    const id = `p_${++n}`;
    home.run(id);
    homes.push({ id, fact: f });
    ads.forEach(([w, form, gone], k) => {
      const key = `site-a:${n}-${k}`, description = 'De tekst van één advertentie, met een € en een 🚗.';
      listing.run(key, id, `${n}-${k}`, JSON.stringify({ description, ...w[1], ...form }), gone ? 1 : 0, gone ? 3 : 0);
      if (w[2]) asked.run(key, ...w[2], [...description].length);
    });
  };
  db.exec('BEGIN');
  for (const f of facts) for (const w of words) for (const form of forms) {
    one(f, [[w, form, false]]);
    one(f, [[w, form, true]]);
    one(f, [[w, form, true], [words[(words.indexOf(w) + 3) % words.length]!, forms[(forms.indexOf(form) + 2) % forms.length]!, false]]);
    one(f, [[w, form, false], [words[(words.indexOf(w) + 5) % words.length]!, forms[(forms.indexOf(form) + 1) % forms.length]!, false]]);
  }
  db.exec('COMMIT');
  db.exec('CREATE TEMP TABLE judged (id TEXT PRIMARY KEY, raw TEXT)');
  for (const h of homes) db.prepare('INSERT INTO judged VALUES (?, ?)').run(h.id, h.fact === null ? null : raw(h.fact));
  const sql = new Map((db.prepare(`SELECT p.id, ${PARKED('v.raw', 'l')} AS has FROM properties p LEFT JOIN judged v ON v.id = p.id
    LEFT JOIN ${PARKED_ADS} l ON l.property_id = p.id`).all() as Array<{ id: string; has: string | null }>).map((r) => [r.id, r.has]));
  const read = db.prepare(`SELECT x.gone, x.data, ${SAID('x', 'y')} AS said FROM listings x LEFT JOIN ad_parking y ON y.key = x.key WHERE x.property_id = ?`);
  for (const h of homes) {
    const p = parkedOf(factOf(h.fact === null ? null : raw(h.fact)), (read.all(h.id) as Array<{ gone: number; data: string; said: string | null }>).map((a) => ({ gone: a.gone, data: JSON.parse(a.data), said: saidOf(a.said) })));
    assert.equal(sql.get(h.id), p.place?.kind ?? (p.none ? 'none' : null), `${h.id}: ${JSON.stringify(h.fact)}, ${JSON.stringify(read.all(h.id))}`);
  }
  assert.ok(homes.length > 1500);
});

test('an answer to the question counts while the ad’s text stands as it was read, and no longer', () => {
  const { raw: db } = testDb();
  db.exec(`INSERT INTO properties (id, status, first_seen, last_seen) VALUES ('p_1', 'for_sale', 1, 1)`);
  db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen) VALUES ('site-a:1', 'p_1', 'site-a', '1', 'https://x', ?, 'h', 'r', 1, 1)`)
    .run(JSON.stringify({ description: 'Garage te koop.', parking_said: { kind: 'open', how: 'included', price: null } }));
  db.exec(`INSERT INTO ad_parking (key, kind, how, price, quote, chars, edition, at) VALUES ('site-a:1', 'closed', 'extra', NULL, 'Garage te koop', 15, 1, 1)`);
  const now = () => saidOf((db.prepare(`SELECT ${SAID('l', 'a')} AS said FROM listings l LEFT JOIN ad_parking a ON a.key = l.key`).get() as { said: string }).said);
  assert.deepEqual(now(), place('closed', 'extra'));
  db.exec(`UPDATE listings SET data = json_set(data, '$.description', 'Garage niet meer te koop.')`);
  assert.deepEqual(now(), place('open', 'included'), 'the run read the new text');
});
