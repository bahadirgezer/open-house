// Where those who speak of a home cannot all be right (trail.ts): each case of a kind that ads have, on made-up homes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './lib/sources-fixture.ts';
import { euro } from './lib/html.ts';
import { clashesOf, letterOf, SCALES, type Ad, type Facts, type Room, type Verdict } from './trail.ts';

let n = 0;
const ad = (source: string, data: Record<string, unknown>, gone = false): Ad => ({ key: `${source}:${++n}`, source, gone, first_seen: n, data: { photos: [], ...data } });
const verdict = (stage: string, tier: string, score: number, more: Partial<Verdict> = {}): Verdict => ({ id: `v${++n}`, home: 'p_1', stage, tier, score, at: n, models: 'a-model', judge: 'j1', input: 'i1', current: false, why: '', fit: {}, facts: null, ...more });
const facts = (f: Partial<Facts>): Facts => ({ region: 'flanders', house: false, ads: [], verdicts: [], answer: null, rooms: [], photos: [], points: [], ...f });
const only = (f: Partial<Facts>, id: string) => { const c = clashesOf(facts(f)).filter((q) => q.id === id); assert.equal(c.length, 1, `one ${id}`); return c[0]!; };
const ids = (f: Partial<Facts>) => clashesOf(facts(f)).map((c) => c.id);
const said = (c: { says: Array<{ who: string; says: string }> }) => c.says.map((s) => `${s.who}: ${s.says}`);

test('the bands of the energy label are the judges’ own (house/judge.py ENERGY_SCALES)', () => {
  const py = readFileSync(new URL('../../house/judge.py', import.meta.url), 'utf8');
  for (const [region, { bands, last }] of Object.entries(SCALES)) {
    const line = new RegExp(`"${region}": \\(.*`).exec(py)![0];
    assert.deepEqual([...line.matchAll(/\("([A-G]\+?)", (\d+)\)/g)].map((m) => [m[1], Number(m[2])]), bands);
    assert.equal(/\), "([A-G])"\),?$/.exec(line)![1], last);
  }
  assert.deepEqual([letterOf('flanders', 212), letterOf('brussels', 97), letterOf('flanders', 450), letterOf('brussels', 487), letterOf('flanders', -3)], ['C', 'C', 'E', 'G', 'A+']);
});

test('two labels for one energy use: the number says which is right, in its own region', () => {
  const c = only({ region: 'brussels', ads: [ad('site-a', { epc_label: 'A+', epc_kwh: 104 }), ad('site-c', { epc_label: 'C', epc_kwh: 104 })] }, 'label');
  assert.deepEqual(said(c), ['Site A’s form: A+', 'Site C’s form: C']);
  assert.deepEqual([c.open, c.so], [false, '104 kWh/m² is a C in Brussels.']);
  assert.deepEqual(c.says.map((s) => s.right), [undefined, true]);
});

test('a label that does not go with its own number, though only one ad gives it; and one beside a limit that does', () => {
  assert.equal(only({ region: 'brussels', ads: [ad('site-a', { epc_label: 'F', epc_kwh: 251 })] }, 'label').so, '251 kWh/m² is an E in Brussels.');
  assert.deepEqual(ids({ region: 'brussels', ads: [ad('site-a', { epc_label: 'B', epc_kwh: 45 })] }), [], 'an ad rounds its number');
  assert.deepEqual(ids({ region: null, ads: [ad('site-a', { epc_label: 'F', epc_kwh: 251 })] }), [], 'no region, no scale');
  assert.deepEqual(ids({ ads: [ad('site-a', { epc_label: 'A+', epc_kwh: 92 })] }), ['label'], 'A+ is for a home that uses nothing');
});

test('another number in the words than in the box: the label says which', () => {
  const c = only({ ads: [ad('site-a', { epc_label: 'E', epc_kwh: 45, description: 'EPC: 450 kWh/m² per jaar.' })] }, 'energy');
  assert.deepEqual(said(c), ['Site A’s form: 45 kWh/m²', 'Site A’s words: 450 kWh/m²']);
  assert.deepEqual([c.open, c.so], [false, 'Its label, E, goes with 450.']);
  assert.deepEqual(ids({ ads: [ad('site-a', { epc_label: 'E', epc_kwh: 45, description: 'EPC: 450 kWh/m² per jaar.' })] }), ['energy'], 'and the label is not told as a second fault');
});

test('two numbers that each go with their own label may be two certificates: nothing chooses', () => {
  const c = only({ ads: [ad('site-a', { epc_label: 'B', epc_kwh: 171, description: 'EPC: 283 kWh/m², label C.' })] }, 'energy');
  assert.equal(c.open, true);
  assert.match(c.so!, /B and C/);
});

test('more bedrooms in the words or the photos than in the box, and what the readers of the photos made of it', () => {
  const box = ad('site-a', { bedrooms: 1, description: 'Een inkom, twee slaapkamers van 15 en 12 m² en een badkamer.' });
  const c = only({ ads: [box], rooms: [], points: [{ alarm: 'bedrooms', one: '2 bedrooms; Bedroom 1: photos 7; Bedroom 2: photos 5', other: '1 bedroom, by the facts of the ad', stands: false, settled: true, sure: 97, why: 'Two rooms: the window is in another corner.' }] }, 'bedrooms');
  assert.deepEqual(said(c), ['Site A’s form: 1', 'Site A’s words: 2', 'The photos: 2']);
  assert.deepEqual([c.open, c.so], [false, 'Two rooms: the window is in another corner.']);
  assert.equal(only({ ads: [box] }, 'bedrooms').open, true, 'with nobody who looked, it is open');
  assert.deepEqual(ids({ ads: [ad('site-a', { bedrooms: 3, description: 'De eerste verdieping telt twee ruime slaapkamers.' })] }), [], 'the words count one floor');
});

test('an old ad that gave another size, another number of rooms; not the price, which has a history of its own', () => {
  const f = { ads: [ad('site-a', { living_m2: 84, bedrooms: 2, price: 372500 }, true), ad('site-c', { living_m2: 84, bedrooms: 2, price: 372500 }, true), ad('site-a', { living_m2: 74, bedrooms: 2, price: 359000 }), ad('site-c', { living_m2: 74, bedrooms: 2, price: 359000 })] };
  assert.deepEqual(ids(f), ['size']);
  assert.deepEqual(said(only(f, 'size')), ['Site A and Site C: 74 m²', 'Older ads on Site A and Site C: 84 m²']);
  assert.deepEqual(ids({ ads: [ad('site-a', { living_m2: 90 }), ad('site-c', { living_m2: 89 })] }), [], 'a square metre is no disagreement');
  assert.deepEqual(ids({ ads: [ad('site-a', { price: 349000 }), ad('site-c', { price: 355000 })] }), ['price']);
});

test('parking: a box that says there is one, words that sell it apart, and an old ad that made it compulsory', () => {
  const now = ad('site-b', { description: 'Mogelijkheid om er een garagebox bij te kopen (€ 27.500).' }), form = ad('site-a', { garage_box: 1, description: 'A garage box completes this apartment.' });
  const c = only({ ads: [form, now] }, 'parking');
  assert.deepEqual(said(c), ['Site A’s form: one', `Site B’s words: extra, ${euro(27500)}`]);
  assert.deepEqual([c.open, c.so], [false, `Not in the price: ${euro(27500)} more.`]);
  const old = ad('site-b', { description: 'De garagebox (€ 27.500) dient verplicht samen met de flat gekocht te worden.' }, true);
  const was = only({ ads: [form, now, old] }, 'parking');
  assert.deepEqual(said(was).at(-1), `An older ad on Site B: must be bought, ${euro(27500)}`);
  assert.deepEqual([was.open, was.so], [true, 'An older ad made it compulsory. Only the agent can say whether it still is.']);
  assert.deepEqual(ids({ ads: [ad('site-a', { garage_box: 1, description: 'Garage inbegrepen.' })] }), []);
  assert.deepEqual(ids({ ads: [ad('site-b', { description: 'Garage verplicht mee aan te kopen (€ 25.000).' })] }), [], 'one ad that says it plainly contradicts nobody');
});

test('parking: the run’s reading of an ad decides between in the price, extra and none', () => {
  const tax = 'U betaalt 2% registratierechten op het geheel, garage inbegrepen, samen € 7.100.', read = (parking_said: unknown) => ({ ads: [ad('site-a', { garage_box: 1, description: tax, parking_said })] });
  assert.equal(only(read(undefined), 'parking').so, 'Not in the price: € 7.100 more.', 'the pattern alone takes the tax for the price of the garage');
  assert.ok(!ids(read({ kind: 'closed', how: 'included', price: null })).includes('parking'), 'the run read a garage in the price');
  assert.equal(only(read({ kind: 'closed', how: 'extra', price: 24000 }), 'parking').so, 'Not in the price: € 7.100 more.', 'both say extra: the pattern’s own amount');
  const none = { ads: [ad('site-a', { description: 'Garage inbegrepen in de prijs.', parking_said: { how: 'none' } }), ad('site-b', { description: 'Garage inbegrepen in de prijs.' })] };
  assert.deepEqual(said(only(none, 'parking')), ['Site A’s words: none', 'Site B’s words: in the price']);
});

test('parking: the judge’s reading of the words counts where the pattern finds none', () => {
  const c = only({ ads: [ad('site-a', { parking_indoor: 1, description: 'Zie website.' })], verdicts: [verdict('final', 'opportunity', 78, { current: true, facts: { parking: 'extra', parking_price: 26000 } })] }, 'parking');
  assert.deepEqual(said(c), ['Site A’s form: one', `The judge, from its words: extra, ${euro(26000)}`]);
});

test('a tenant one ad has and the other has not, and one whose end only an old ad gives', () => {
  const two = only({ ads: [ad('site-a', { description: 'The studio is leased for the current academic year.' }), ad('site-c', { description: 'De studio is vrij bij akte.' })] }, 'tenant');
  assert.deepEqual([said(two), two.open], [['Site A’s words: let', 'Site C’s words: free'], true]);
  const old = only({ ads: [ad('site-b', { description: 'Het appartement is momenteel verhuurd.' }), ad('site-b', { description: 'Het huurcontract loopt tot 31 augustus 2028.' }, true)] }, 'tenant');
  assert.equal(old.so, 'Only an older ad says until when.');
  assert.deepEqual(ids({ ads: [ad('site-b', { description: 'Verhuurd tot 31 mei 2029.' })] }), []);
});

const room = (r: Partial<Room>): Room => ({ name: 'Living room', kind: 'living', sides: [], ad: [], differs: false, guess: false, why: '', year: null, hours: null, evening: null, trees: false, ...r });
const DARK = Array.from({ length: 12 }, () => 0), SUMMER = DARK.map((_, m) => (m > 3 && m < 8 ? 4 : 0));

test('a side the ad gives and the photos do not', () => {
  const c = only({ rooms: [room({ name: 'Front terrace', kind: 'terrace', ad: ['south-west'], sides: ['east'], differs: true, why: 'Photo 12 shows it on the street front.' })] }, 'side:Front terrace');
  assert.deepEqual([said(c), c.open], [['The ad: south-west', 'The photos: east'], true]);
});

test('sun that is promised where the sums find none in December', () => {
  const words = ad('site-a', { description: 'Bright apartment with a sunny terrace.' });
  const c = only({ ads: [words], rooms: [room({ kind: 'terrace', name: 'Terrace', hours: SUMMER, year: 'No sun in December, up to 4 hours a day in June', evening: 'No evening sun' })] }, 'sun:outside');
  assert.deepEqual(said(c), ['Site A’s words: sunny', 'The sums, for the terrace: No sun in December, up to 4 hours a day in June. No evening sun']);
  assert.deepEqual(ids({ ads: [words], rooms: [room({ hours: SUMMER, year: 'x' })] }), ['sun:inside']);
  assert.deepEqual(ids({ ads: [words], rooms: [room({ hours: SUMMER.map((h) => h + 2), year: 'x' })] }), []);
  assert.deepEqual(ids({ ads: [words], rooms: [room({ hours: null })] }), [], 'no sums, nothing to set beside it');
});

test('a judge that saw the sun in a photo where the sums have none all year: a tree may be ours', () => {
  const seen = verdict('final', 'opportunity', 80, { current: true, fit: { light: { score: 4, note: 'Direct sun in the living room' } } });
  const c = only({ verdicts: [seen], rooms: [room({ hours: DARK, year: 'No sun in December or June', trees: true })] }, 'sun:judge');
  assert.match(c.so!, /tree/);
  assert.deepEqual(ids({ verdicts: [{ ...seen, fit: { light: { score: 1, note: 'No direct sun in the living room' } } }], rooms: [room({ hours: DARK, year: 'x' })] }), []);
});

test('photos of another home, and two readers of the photos who differ', () => {
  const shots = Array.from({ length: 15 }, (_, i) => ({ n: i + 1, of: i ? 'another' : 'this', real: 'photo' }));
  const c = only({ ads: [ad('site-a', { description: 'De foto’s tonen een identiek appartement, twee deuren verder.' })], photos: shots }, 'elsewhere');
  assert.deepEqual([said(c), c.so], [['Site A’s words: of another home', 'The photos: 14 of 15 are'], 'The ad says so itself: those photos say nothing of this home.']);
  const two = only({ points: [{ alarm: 'checker', one: 'bedroom: 13, 14', other: 'bedroom: 13; another bedroom: 14', stands: false, settled: true, sure: 90, why: 'The wall unit is another.' }] }, 'readers:1');
  assert.deepEqual([said(two), two.says.map((s) => !!s.right), two.so, two.open], [['First reader: bedroom in photos 13 and 14', 'Second reader: bedroom in photo 13; another bedroom in photo 14'], [false, false], 'The wall unit is another.', false]);
});

test('damage in a photo as it was taken, and photos of the same room that a computer furnished', () => {
  const p = (n: number, real: string, flag: string | null = null, room = 'Living room') => ({ n, of: 'this', real, flag, room });
  const c = only({ photos: [p(2, 'furnished'), p(4, 'photo', 'Damp stain beside the window'), p(5, 'furnished'), p(7, 'photo', null, 'Bedroom')] }, 'staged:Living room');
  assert.deepEqual([said(c), c.so, c.open], [['Photo 4, as it was taken: Damp stain beside the window', 'Photos 2 and 5: furnished by computer'], 'Go by photo 4.', false]);
  assert.deepEqual(ids({ photos: [p(4, 'photo', 'Damp stain'), p(7, 'furnished', null, 'Bedroom')] }), [], 'another room');
  assert.deepEqual(ids({ photos: [p(4, 'photo', 'Damp stain'), p(5, 'photo')] }), [], 'nothing was worked on');
});

test('the photos alone disagree with nobody', () => {
  const box = (bedrooms: number | null) => ({ ads: [ad('one:1', bedrooms ? { bedrooms } : {})], points: [{ alarm: 'bedrooms', one: '3 bedrooms; Bedroom 1: photos 7', other: 'none, by the facts of the ad', stands: false, settled: false, sure: null, why: '' }] });
  assert.deepEqual(ids(box(null)), []);
  assert.deepEqual(ids(box(2)), ['bedrooms']);
});

test('two judges, and a person who thinks otherwise', () => {
  const pair = [verdict('assess', 'opportunity', 80, { input: 'i2', at: 5 }), verdict('final', 'maybe', 64, { input: 'i2', at: 5, current: true })];
  assert.deepEqual(said(only({ verdicts: pair }, 'judges')), ['The first judge: Opportunity, 80', 'The second judge: Maybe, 64']);
  assert.deepEqual(ids({ verdicts: [verdict('assess', 'opportunity', 76, { at: 5 }), verdict('final', 'opportunity', 77, { at: 5, current: true })] }), [], 'a point is no disagreement');
  assert.deepEqual(said(only({ verdicts: pair, answer: { thumb: 1, who: 'You' } }, 'person')), ['The judge: Maybe, 64', 'You: Worth a visit']);
  assert.deepEqual(ids({ verdicts: pair.slice(1), answer: { thumb: -1, who: 'You' } }), [], 'a maybe and a no are one side of the line');
});

test('a home nobody contradicts', () => {
  assert.deepEqual(ids({ region: 'flanders', ads: [ad('site-a', { bedrooms: 2, living_m2: 91, epc_label: 'B', epc_kwh: 142, garage_box: 1,
    description: 'Appartement van 91 m² met twee slaapkamers. EPC 142 kWh/m² (label B). De garagebox is in de prijs inbegrepen. Vrij bij akte.' })] }), []);
});

test('what one ad changed in its own words: a place that was extra must now be bought, for an ad still up and for one that is gone', () => {
  const OPTION = 'Een staanplaats kan in optie bijgekocht worden (€ 19.000).', DUTY = 'De aankoop van een staanplaats is verplicht (€ 19.000).', until = Date.UTC(2026, 10, 12, 12);
  const its = (description: string, before: string, gone = false): Ad => ({ ...ad('site-a', { description }, gone), before: [{ until, text: before }] });
  const c = only({ ads: [its(DUTY, OPTION)] }, 'parking');
  assert.deepEqual(said(c), ['Site A’s words: must be bought, € 19.000', 'Site A’s words until 12 Nov: extra, € 19.000']);
  assert.deepEqual([c.open, c.so, c.says[1]!.quote], [false, 'It was extra. Now it must be bought, for € 19.000 more.', OPTION.slice(0, -1)]);
  assert.deepEqual(said(only({ ads: [ad('site-a', { description: DUTY }), its(DUTY, OPTION, true)] }, 'parking')), [said(c)[0], 'An older ad on Site A, until 12 Nov: extra, € 19.000'], 'an older ad that changed its own words tells it too');
  assert.equal(only({ ads: [ad('site-a', { description: DUTY }), ad('site-a', { description: OPTION }, true)] }, 'parking').so, c.so, 'and so does an older ad that never said it');
  assert.deepEqual(ids({ ads: [its(DUTY, DUTY)] }), []);
  assert.equal(only({ ads: [its(OPTION, DUTY)] }, 'parking').so, 'An earlier text made it compulsory. Only the agent can say whether it still is.');
});

test('what an ad said before two rewrites stands until the last of them', () => {
  const [first, last] = [Date.UTC(2026, 10, 1, 12), Date.UTC(2026, 11, 20, 12)], its = (now: string, before: string): Ad => ({ ...ad('site-a', { description: now }), before: [{ until: first, text: before }, { until: last, text: `${before} Zeer rustig gelegen.` }] });
  assert.deepEqual(said(only({ ads: [its('Een staanplaats kan in optie bijgekocht worden (€ 19.000).', 'De aankoop van een staanplaats is verplicht (€ 19.000).')] }, 'parking')),
    ['Site A’s words: extra, € 19.000', 'Site A’s words until 20 Dec: must be bought, € 19.000']);
  assert.deepEqual(said(only({ ads: [its('Het appartement is verhuurd.', 'Het appartement is verhuurd tot 30 september 2027.')] }, 'tenant')), ['Site A’s words: let', 'Site A’s words until 20 Dec: let until 30 september 2027']);
});

test('the judge’s input replaces a local decision, adds missing facts and keeps open questions', () => {
  const ads = [ad('site-a', { bedrooms: 1, epc_label: 'B', epc_kwh: 145, description: 'EPC: 260 kWh/m², label C.' }),
    ad('site-b', { bedrooms: 2, epc_label: 'C', epc_kwh: 145 })];
  const counted = { home: { bedrooms: { 'site-a': 1, 'site-b': 2 }, epc_label: 'C', epc_kwh: 260, build_year: null }, settled: [
    'energy label: C, in the text.', 'energy use: 260 kWh/m², in the text.', 'building year: not known. The form gives the renovation year.',
    'price: €280,000, the lowest asking price.', 'price: €280,000, in the price box. The text names €300,000.',
  ] };
  const cards = clashesOf(facts({ ads, counted }));
  assert.deepEqual(cards.filter((c) => c.open).map((c) => c.id), ['bedrooms']);
  assert.equal(cards.length, 5);
  assert.equal(only({ ads, counted }, 'label').so, 'C, in the text.');
  assert.equal(only({ ads, counted }, 'energy').so, '260 kWh/m², in the text.');
  assert.ok(!cards.some((c) => c.says.some((q) => q.right && q.says === 'B')));
  assert.match(only({ ads, counted }, 'built').so!, /not known/);
  assert.match(only({ ads, counted }, 'price').so!, /lowest.*text names € 300.000/);
});

test('a live ad settles what only a withdrawn ad disputes, without a second card for old ads', () => {
  const ads = [ad('site-a', { living_m2: 90, bedrooms: 2 }), ad('site-b', { living_m2: 81, bedrooms: 3 }, true)];
  const counted = { home: { living_m2: 90, bedrooms: 2 }, settled: ['old ads: one was taken off its site.'] };
  const cards = clashesOf(facts({ ads, counted }));
  assert.deepEqual(cards.map((c) => c.id), ['size', 'bedrooms']);
  assert.ok(cards.every((c) => !c.open && c.so?.includes('live ad')));
  assert.match(cards[0]!.so!, /90 m²/);
});

test('the description of another flat in a project does not reopen the bedroom count', () => {
  const ads = [ad('site-a', { bedrooms: 1, description: 'Twee slaapkamers van 13 en 14 m².' })];
  const counted = { home: { bedrooms: 1 }, settled: ['several homes: this ad sells more than one.'] };
  assert.deepEqual(ids({ ads, counted }), ['several']);
});
