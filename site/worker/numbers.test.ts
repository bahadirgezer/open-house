// Each hunt's numbers. The run reads them per hunt; the owner sets them on House hunts and people.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, INPUT, seedHunt, seedPerson, session, setStep, T0, testDb } from './lib/testdb.ts';
import { add } from './lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT, placesOfHunt, whoIs } from './people.ts';
import { PAIR, SCHOOL, STATION, WORK } from './lib/places-fixture.ts';
import { rideStations } from './lib/places.ts';
import { currentScope, RIDE_LINE, Refused } from './store.ts';
import { cleanNumbers, cleanPlaces, doneBy, draftOf, huntNumbers, paceOf, saveNumbers, saveSearch, searchHomes, type DraftPlace, type DraftPoint, type Pace, type QueueNumbers } from './numbers.ts';

const MOM = 'h_mom0000000';

const form = (fields: Record<string, string> = {}) => new URLSearchParams({
  stations: 'Mechelen, 51.0175, 4.4836\nAntwerp-Central, 51.2172, 4.4211',
  ride_km: '5', price_centre: '320000', price_per_km: '20000', share: '100', ...fields,
});

/** The made-up hunt's own numbers (tests/fixtures/hunt.json). */
const OURS = { stations: [{ name: 'Mechelen', lat: 51.0175, lon: 4.4836 }, { name: 'Antwerp-Central', lat: 51.2172, lon: 4.4211 }, { name: 'Antwerp-Berchem', lat: 51.1992, lon: 4.4322 }],
  rideKm: 5, priceCentre: 320000, pricePerKm: 20000, share: 100, alertFloor: 77, pushShare: 3 };

test('a hunt\'s numbers are those of its row', async () => {
  const { env } = testDb();
  assert.deepEqual(await huntNumbers(env, OWNER_HUNT), OURS);
});

test('a new hunt starts with no stations and no share', async () => {
  const { env, raw } = testDb();
  seedHunt(raw, { id: MOM, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  assert.deepEqual(await huntNumbers(env, MOM), { stations: [], rideKm: 5, priceCentre: 350000, pricePerKm: 20000, share: 0, alertFloor: 77, pushShare: 3 });
});

test('a hunt the site does not hold is refused by name', async () => {
  const { env } = testDb();
  await assert.rejects(huntNumbers(env, 'h_nope0000000'),
    (e: unknown) => e instanceof Refused && e.status === 400 && e.message === 'no hunt h_nope0000000');
});

test('cleanNumbers takes a form it can read: the queue\'s numbers and the share; a form with no share leaves it', () => {
  assert.deepEqual(cleanNumbers(form({ stations: 'Paris-Nord, 48.8809, 2.3553', ride_km: 'far', price_centre: '€ 350.000', price_per_km: '30 000', share: '60%' })),
    { priceCentre: 350000, pricePerKm: 30000, share: 60 }, 'the stations and the ride limit are the places\' (legacyNumbers)');
  const bare = form(); bare.delete('share');
  assert.deepEqual(cleanNumbers(bare), { priceCentre: 320000, pricePerKm: 20000, share: null });
});

test('cleanNumbers reads numbers the way people write them, and never one way when they meant another', () => {
  const read = (fields: Record<string, string>) => cleanNumbers(form(fields));
  const ok = (fields: Record<string, string>) => read(fields) as Exclude<ReturnType<typeof cleanNumbers>, string>;
  assert.equal(ok({ price_centre: '350.000,00 €' }).priceCentre, 350000);
  assert.equal(ok({ price_centre: '€350,000.00' }).priceCentre, 350000);
  assert.equal(ok({ price_centre: '350 000' }).priceCentre, 350000, 'a narrow no-break space, as a French page writes it');
  // Two separators in one number may be thousands and a decimal: never read as one of them.
  assert.equal(read({ price_centre: '1.250,000' }), 'The queue\'s centre is €50,000 to €5,000,000.');
  assert.equal(read({ price_centre: '1,250.000' }), 'The queue\'s centre is €50,000 to €5,000,000.');
  assert.equal(read({ price_centre: '350.000,50' }), 'The queue\'s centre is €50,000 to €5,000,000.', 'cents are not whole euros');
  assert.equal(read({ share: '1%0' }), 'The share is 0 to 100%.');
  assert.equal(ok({ share: ' 40 % ' }).share, 40);
});

test('cleanNumbers refuses each rule with its words', () => {
  const cases: Array<[Record<string, string>, string]> = [
    [{ price_centre: '40000' }, 'The queue\'s centre is €50,000 to €5,000,000.'],
    [{ price_centre: '300000.5' }, 'The queue\'s centre is €50,000 to €5,000,000.'],
    [{ price_per_km: '500' }, 'A kilometre weighs €1,000 to €1,000,000.'],
    [{ share: '101' }, 'The share is 0 to 100%.'],
    [{ share: '12.5' }, 'The share is 0 to 100%.'],
  ];
  for (const [fields, words] of cases) assert.equal(cleanNumbers(form(fields)), words, JSON.stringify(fields));
});

test('a save changes the queue of the hunt it names, and only that hunt\'s', async () => {
  const { env, raw } = testDb();
  seedHunt(raw, { id: MOM, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  const n = cleanNumbers(form({ price_centre: '350000', share: '0' }));
  assert.equal(typeof n, 'object');
  assert.equal(await saveNumbers(env, MOM, n as QueueNumbers), 'saved');
  assert.deepEqual(await huntNumbers(env, MOM), { stations: [], rideKm: 5, priceCentre: 350000, pricePerKm: 20000, share: 0, alertFloor: 77, pushShare: 3 }, 'its stations and ride limit as they were');
  assert.deepEqual(await huntNumbers(env, OWNER_HUNT), OURS);
});

test('a share is saved with the owner\'s own hunt the rest, and never past 100', async () => {
  const { env, raw } = testDb();
  seedHunt(raw, { id: MOM, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  seedHunt(raw, { id: 'h_lisa000000', name: 'Lisa', members: [[OWNER, false, 1]] });
  const n = cleanNumbers(form({ share: '40' })) as QueueNumbers;
  assert.equal(await saveNumbers(env, MOM, n, OWNER_HUNT), 'saved');
  assert.deepEqual([(await huntNumbers(env, MOM)).share, (await huntNumbers(env, OWNER_HUNT)).share], [40, 60]);
  raw.prepare(`UPDATE hunts SET budget_share = 30 WHERE id = 'h_lisa000000'`).run();
  assert.equal(await saveNumbers(env, MOM, { ...n, priceCentre: 400000, share: 80 }, OWNER_HUNT), 'The hunts\' shares add up to 110%: at most 100.');
  assert.deepEqual([(await huntNumbers(env, MOM)).share, (await huntNumbers(env, MOM)).priceCentre, (await huntNumbers(env, OWNER_HUNT)).share], [40, 320000, 60],
    'nothing saved, its numbers neither');
  // With no hunt taking the rest, a hunt's own share, the others' as they are.
  assert.equal(await saveNumbers(env, OWNER_HUNT, { ...n, share: 31 }), 'The hunts\' shares add up to 101%: at most 100.');
  assert.equal(await saveNumbers(env, OWNER_HUNT, { ...n, share: 30 }), 'saved');
  assert.deepEqual([(await huntNumbers(env, OWNER_HUNT)).share, (await huntNumbers(env, MOM)).share], [30, 40]);
  // The queue alone, for the hunt that takes the rest: its share stays.
  assert.equal(await saveNumbers(env, OWNER_HUNT, { priceCentre: 350000, pricePerKm: 30000, share: null }), 'saved');
  assert.deepEqual([(await huntNumbers(env, OWNER_HUNT)).share, (await huntNumbers(env, OWNER_HUNT)).priceCentre], [30, 350000]);
});

test('the table refuses a share of 101, and stations that are not a list', () => {
  const { raw } = testDb();
  assert.throws(() => raw.prepare(`UPDATE hunts SET budget_share = 101 WHERE id = ?`).run(OWNER_HUNT));
  assert.throws(() => raw.prepare(`UPDATE hunts SET stations = '{}' WHERE id = ?`).run(OWNER_HUNT));
  assert.throws(() => raw.prepare(`UPDATE hunts SET ride_km = 0 WHERE id = ?`).run(OWNER_HUNT));
});

// ---------------------------------------------------------------- the homes The search counts, and the run's pace

const DAY = 86_400_000;
const DAY0 = Date.UTC(2026, 11, 7, 13);   // 7 Dec, 14:00 in Brussels
const days = (ms: number) => ms / DAY;

test('the dates come after the homes already waiting', () => {
  const pace = { judgedPerDay: 170, runPerDay: 170, newPerDay: [50, 40, 60], waiting: 379 } as Pace;
  const after = (p: Pace, share: number, homes: number) => { const at = doneBy(p, share, homes, DAY0); return at === null ? null : days(at - DAY0); };
  assert.equal(after(pace, 100, 2400), 24);
  assert.equal(after(pace, 70, 2400), 41, 'at 70%, 69 a day are left for them: about 6 weeks, not 3');
  // The run's day at the share is what counts, whatever this hunt judged at the share it had.
  assert.equal(after({ ...pace, judgedPerDay: 50 }, 100, 2400), 24, 'a queue run dry judged 50 a day: the run can still judge 170');
  // New homes take all of a share: no date at all, never one a year on.
  assert.equal(after(pace, 29, 10), null, 'at 29%: 49 a day, and 50 new');
  assert.equal(after(pace, 30, 10), 389, 'at 30%: 51 a day, one left: a year on, and the page says its year');
});

test('with no report yet, the pace is the one the site starts with', async () => {
  const { env } = testDb();
  assert.deepEqual((await paceOf(env, [OWNER_HUNT], DAY0)).get(OWNER_HUNT),
    { judgedPerDay: 170, runPerDay: 170, newPerDay: [50, 40, 60], waiting: 0, lastRun: null, known: false, catchUp: 'none' });
});

test('the pace reads 7 days, whole days only, and a catch-up is running while its run is, done after its report', async () => {
  const { env, raw } = testDb();
  const MOMS_HUNT = MOM;
  seedHunt(raw, { id: MOMS_HUNT, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  const report = (run: string, at: number, judged: number, fresh: number, waiting: number, hunt = OWNER_HUNT, only = 0) => {
    raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(run, at - 3_600_000, at);
    add(raw, 'run_reports', { run_id: run, hunt_id: hunt, judged, new: fresh, waiting, unchecked: 0, places_version: 1, only, at });
  };
  // 8:00 and 13:00 in Brussels (7:00 and 12:00 UTC), day by day in December before the 7th, and the 7th's 8:00.
  const at = (day: number, hour: number) => Date.UTC(2026, 11, day, hour);
  report('r_29', Date.UTC(2026, 10, 29, 12), 500, 400, 900);       // older than 7 days: not read
  report('r_30', Date.UTC(2026, 10, 30, 15), 75, 30, 600);         // 30 Nov at 16:00, in the 7 days, whose first day they cut: not a whole day
  for (const [day, judged, fresh] of [[1, 160, 50], [2, 170, 40], [3, 180, 60], [4, 170, 54], [5, 170, 46], [6, 170, 50]]) {
    report(`r_${day}a`, at(day, 7), judged / 2, fresh / 2, 400);
    report(`r_${day}b`, at(day, 12), judged / 2, fresh / 2, 390);
  }
  report('r_7a', at(7, 7), 20, 5, 379);                            // today's first run: not a whole day yet
  const pace = (await paceOf(env, [OWNER_HUNT, MOMS_HUNT], DAY0)).get(OWNER_HUNT)!;
  assert.deepEqual(pace, { judgedPerDay: 170, runPerDay: 170, newPerDay: [50, 40, 60], waiting: 379, lastRun: at(7, 7), known: true, catchUp: 'none' },
    'the six whole days, 1 to 6 Dec; the newest report\'s waiting');
  // Mom & Dad's catch-up: running while its run is, under its lease; done once a report of one read the places they have.
  const save = (version: number, at_: number) => {
    raw.prepare(`INSERT INTO place_changes (hunt_id, version, by, at, what, left_search, came_in) VALUES (?, ?, ?, ?, '[]', 0, 0)`).run(MOMS_HUNT, version, OWNER, at_);
    raw.prepare(`UPDATE hunts SET places_version = ? WHERE id = ?`).run(version, MOMS_HUNT);
  };
  save(1, at(6, 15));
  raw.prepare(`INSERT INTO runs (id, kind, started, status, lease_until, only) VALUES ('r_catch', 'normal', ?, 'running', ?, ?)`).run(at(7, 10), DAY0 + 600_000, MOMS_HUNT);
  assert.equal((await paceOf(env, [MOMS_HUNT], DAY0)).get(MOMS_HUNT)!.catchUp, 'running');
  assert.equal((await paceOf(env, [MOMS_HUNT], DAY0 + 700_000)).get(MOMS_HUNT)!.catchUp, 'none', 'its lease ran out: no run is under way');
  raw.prepare(`UPDATE runs SET status = 'done', finished = ? WHERE id = 'r_catch'`).run(at(7, 12));
  add(raw, 'run_reports', { run_id: 'r_catch', hunt_id: MOMS_HUNT, judged: 300, new: 0, waiting: 0, unchecked: 0, places_version: 1, only: 1, at: at(7, 12) });
  const theirs = (await paceOf(env, [MOMS_HUNT], DAY0)).get(MOMS_HUNT)!;
  assert.equal(theirs.catchUp, 'done');
  assert.equal(theirs.known, false, 'no whole day of reports yet: the pace is the one the site starts with');
  assert.deepEqual([theirs.waiting, theirs.lastRun], [0, at(7, 12)], 'and the newest report\'s waiting');
  save(2, at(7, 12) + 1);
  assert.equal((await paceOf(env, [MOMS_HUNT], DAY0)).get(MOMS_HUNT)!.catchUp, 'none', 'a Save after it: that catch-up was another change\'s');
  // One that started on version 2's places, while version 3 was saved: its report comes after the Save, and read 2.
  save(3, at(7, 12) + 2);
  const caught = (run: string, version: number, at_: number) => {
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status, only) VALUES (?, 'normal', ?, ?, 'done', ?)`).run(run, at_ - 1, at_, MOMS_HUNT);
    add(raw, 'run_reports', { run_id: run, hunt_id: MOMS_HUNT, judged: 300, new: 0, waiting: 0, unchecked: 0, places_version: version, only: 1, at: at_ });
  };
  caught('r_catch2', 2, at(7, 12) + 3);
  assert.equal((await paceOf(env, [MOMS_HUNT], DAY0)).get(MOMS_HUNT)!.catchUp, 'none', 'version 3\'s homes are not caught up');
  caught('r_catch3', 3, at(7, 12) + 4);
  assert.equal((await paceOf(env, [MOMS_HUNT], DAY0)).get(MOMS_HUNT)!.catchUp, 'done');
});

test('a catch-up that failed isn\'t done: its report says what it judged, and the run ended failed', async () => {
  // The run reports what it judged whether it ended done or failed: its own end says which.
  const { env, raw } = testDb();
  const at = Date.UTC(2026, 11, 7, 11);
  const version = (raw.prepare(`SELECT places_version FROM hunts WHERE id = ?`).get(OWNER_HUNT) as { places_version: number }).places_version;
  const ended = (run: string, status: string, when: number) => {
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status, only) VALUES (?, 'normal', ?, ?, ?, ?)`).run(run, when - 3_600_000, when, status, OWNER_HUNT);
    add(raw, 'run_reports', { run_id: run, hunt_id: OWNER_HUNT, judged: 40, new: 0, waiting: 2360, unchecked: 0, places_version: version, only: 1, at: when });
  };
  ended('r_failed', 'failed', at);
  const pace = (await paceOf(env, [OWNER_HUNT], DAY0)).get(OWNER_HUNT)!;
  assert.equal(pace.catchUp, 'none', 'a failed catch-up is not done: arm it again');
  assert.deepEqual([pace.waiting, pace.lastRun], [2360, at], 'its report still says what waits');
  ended('r_done', 'done', at + 1);
  assert.equal((await paceOf(env, [OWNER_HUNT], DAY0)).get(OWNER_HUNT)!.catchUp, 'done');
});

test('a catch-up\'s homes are not the pace: it judges past the share, once', async () => {
  const { env, raw } = testDb();
  const report = (run: string, at: number, judged: number, fresh: number, waiting: number, only = 0) => {
    raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(run, at - 3_600_000, at);
    add(raw, 'run_reports', { run_id: run, hunt_id: OWNER_HUNT, judged, new: fresh, waiting, unchecked: 0, places_version: 1, only, at });
  };
  const at = (day: number, hour: number) => Date.UTC(2026, 11, day, hour);
  for (const day of [1, 2, 3, 4, 5, 6]) {
    report(`r_${day}a`, at(day, 7), 85, 25, 400);
    if (day >= 2 && day <= 4) report(`r_${day}c`, at(day, 10), 400, 0, 0, 1);   // a catch-up in between, armed by hand
    report(`r_${day}b`, at(day, 12), 85, 25, 390);
  }
  report('r_7c', at(7, 2), 1400, 0, 0, 1);                                         // and one overnight, alone on its day
  const pace = (await paceOf(env, [OWNER_HUNT], DAY0)).get(OWNER_HUNT)!;
  assert.deepEqual([pace.judgedPerDay, pace.newPerDay], [170, [50, 50, 50]], 'the scheduled runs\' 170 a day, not 370');
  assert.deepEqual([pace.waiting, pace.lastRun, pace.catchUp], [0, at(7, 2), 'done'], 'while the newest report still says what waits');
});

/** A home as the run writes one, and the verdict of `hunt` on it. */
function home(raw: Parameters<typeof add>[0], id: string, o: { postcode?: string | null; price?: number; status?: string; merged?: string; lat?: number | null; lon?: number | null } = {}) {
  add(raw, 'properties', { id, postcode: o.postcode === undefined ? '2800' : o.postcode, price: o.price ?? 400_000, living_m2: 100, bedrooms: 3, type: 'house',
    lat: o.lat === undefined ? 51.0282123 : o.lat, lon: o.lon === undefined ? 4.4803345 : o.lon, status: o.status ?? 'for_sale', merged_into: o.merged ?? null, first_seen: T0, last_seen: T0 });
}
function judged(raw: Parameters<typeof add>[0], id: string, hunt: string, stage: string, tier: string, score: number, raw_: string | null = null, models = 't') {
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_n', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  add(raw, 'verdicts', { id: `${id}:r_n:${stage}:${hunt}`, hunt_id: hunt, property_id: id, run_id: 'r_n', at: T0, stage, tier, score, why: 'seeded',
    input_hash: INPUT.hash, judge_version: 'jv', models, raw: raw_ });
}

test('the run\'s day is every hunt\'s judging together, and never below the one the site starts with', async () => {
  // A hunt's own judging is its share of what the run did, at the share it had then, or
  // less when its queue ran dry. What the run can do is every hunt's together; a queue run dry is no measure of it.
  const { env, raw } = testDb();
  seedHunt(raw, { id: MOM, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  const at = (day: number, hour: number) => Date.UTC(2026, 11, day, hour);
  const report = (run: string, when: number, hunt: string, judged: number, only = 0) => {
    raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(run, when - 3_600_000, when);
    add(raw, 'run_reports', { run_id: run, hunt_id: hunt, judged, new: 25, waiting: 300, unchecked: 0, places_version: 1, only, at: when });
  };
  for (const day of [1, 2, 3, 4, 5, 6]) {
    for (const [run, hour] of [[`r_${day}a`, 7], [`r_${day}b`, 12]] as const) {
      report(run, at(day, hour), OWNER_HUNT, 70);
      report(run, at(day, hour), MOM, 30);
    }
  }
  report('r_c', at(5, 15), MOM, 400, 1);   // a catch-up: past the share, once, and not the pace
  const paces = await paceOf(env, [OWNER_HUNT], DAY0);
  assert.equal(paces.get(OWNER_HUNT)!.judgedPerDay, 140, 'the owner\'s own: 70 a run');
  assert.equal(paces.get(OWNER_HUNT)!.runPerDay, 200, 'both hunts\' together: 140 and 60, whichever hunts are asked for');
  // A week when every queue ran dry: the run judged 60 a day, and can still judge the 170 it starts with.
  raw.prepare(`UPDATE run_reports SET judged = 20 WHERE hunt_id = ?`).run(OWNER_HUNT);
  raw.prepare(`UPDATE run_reports SET judged = 10 WHERE hunt_id = ? AND only = 0`).run(MOM);
  assert.equal((await paceOf(env, [OWNER_HUNT], DAY0)).get(OWNER_HUNT)!.runPerDay, 170);
});

test('the kept list holds the homes the run could judge in the hunt\'s own area, each as an array', async () => {
  const { env, raw } = testDb();
  seedHunt(raw, { id: MOM, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  raw.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`)
    .run(T0, JSON.stringify({ types: [], postcodes: ['1000'], price_min: null, price_max: null, bedrooms_min: null }), MOM, OWNER);
  // The made-up hunt's search: 2000, 2800 and 2801, up to € 510.000. p_dear is above it; p_ride is 7 km from Mechelen's station, past 5.
  home(raw, 'p_his'); home(raw, 'p_hers', { postcode: '1000' }); home(raw, 'p_anywhere', { postcode: null, lat: null, lon: null });
  home(raw, 'p_gone', { status: 'gone' }); home(raw, 'p_option', { status: 'under_option' }); home(raw, 'p_merged', { merged: 'p_his' });
  home(raw, 'p_dear', { price: 600_000 }); home(raw, 'p_ride', { lat: 51.0175, lon: 4.5836 }); home(raw, 'p_new', { postcode: '2801' });
  judged(raw, 'p_his', OWNER_HUNT, 'final', 'opportunity', 82);
  judged(raw, 'p_his', MOM, 'assess', 'maybe', 64);
  judged(raw, 'p_dear', OWNER_HUNT, 'screen', 'no', 20);
  judged(raw, 'p_ride', OWNER_HUNT, 'screen', 'no', 10, JSON.stringify({ rule: RIDE_LINE }), 'rules');
  const his = await searchHomes(env, OWNER_HUNT, await currentScope(env, OWNER_HUNT));
  const by = new Map(his.map((h) => [h[0], h]));
  assert.deepEqual([...by.keys()].sort(), ['p_anywhere', 'p_dear', 'p_his', 'p_new', 'p_ride'], 'for sale, not merged, in 2800 or 2801 or with no postcode; whatever the price');
  assert.deepEqual(by.get('p_his'), ['p_his', 51.0282123, 4.4803345, 400_000, '2800', 3, 'house', 3, 3, 0], 'its own hunt\'s verdict');
  assert.deepEqual(by.get('p_dear')!.slice(3), [600_000, '2800', 3, 'house', 1, 1, 0]);
  assert.deepEqual(by.get('p_ride')!.slice(7), [1, 1, 1], 'the ride rule\'s No');
  assert.deepEqual(by.get('p_new')!.slice(7), [0, 0, 0], 'never judged');
  assert.deepEqual(by.get('p_anywhere')!.slice(1, 3), [null, null]);
  const hers = await searchHomes(env, MOM, await currentScope(env, MOM));
  assert.deepEqual(hers.map((h) => h[0]).sort(), ['p_anywhere', 'p_hers'], 'Mom & Dad\'s area: never his homes');
});

test('the kept list is every home at search version 0, stays under 300.000 characters at 3.000 homes, and is worked out once a change', async () => {
  const { env, raw, calls } = testDb();
  seedHunt(raw, { id: MOM, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  const hex = (i: number) => (i * 2_654_435_761 % 4_294_967_296).toString(16).padStart(10, '0');
  const at = (i: number, k: number) => Math.round((k + ((i * 7919) % 10_000) / 100_000) * 1e7) / 1e7;
  for (let i = 0; i < 3000; i++) {
    home(raw, `p_${hex(i)}`, { postcode: String(1000 + (i % 9) * 1000), price: 250_000 + i * 97, lat: at(i, 51), lon: at(i, 4.4) });
    judged(raw, `p_${hex(i)}`, MOM, i % 3 ? 'assess' : 'final', i % 9 ? 'maybe' : 'opportunity', 40 + (i % 60));
  }
  const search = await currentScope(env, MOM);
  assert.equal(search.version, 0, 'Mom & Dad\'s search, before anyone set one');
  calls();
  const list = await searchHomes(env, MOM, search);
  assert.equal(list.length, 3000, 'every home');
  assert.ok(JSON.stringify(list).length < 300_000, `${JSON.stringify(list).length} characters, of the 500.000 lib/cache.ts keeps`);
  calls();
  assert.deepEqual(await searchHomes(env, MOM, search), list);
  assert.equal(calls(), 1, 'kept: one read of what is kept');
  raw.prepare(`UPDATE properties SET price = 1 WHERE id = ?`).run(`p_${hex(0)}`);
  assert.equal((await searchHomes(env, MOM, search)).find((h) => h[0] === `p_${hex(0)}`)![3], 1, 'a price, and it is worked out again');
});

// ---------------------------------------------------------------- a Save of a hunt's places

// The points of the shared places (tests/fixtures/places.json), as a draft types them.
const SCHOOL_AT = { lat: '51.0146', lon: '4.4745' }, WORK_AT = { lat: '51.0172', lon: '4.4834' };

test('a Save of a new place gives it an id, its turn of adding, and moves the version', async () => {
  const { env, raw } = testDb();
  const { places: saved, version } = await placesOfHunt(env, OWNER_HUNT);
  assert.equal(version, 1);
  const clean = cleanPlaces([...saved.map(draftOf), { id: null, name: 'School', limit: '3', points: [SCHOOL_AT] }], saved, version);
  assert.ok('places' in clean, JSON.stringify(clean));
  const school = clean.places[2]!;
  assert.match(school.id, /^pl_[a-z]{8}$/);
  assert.deepEqual(school, { id: school.id, name: 'School', limitKm: 3, added: 3, points: [{ name: null, lat: 51.0146, lon: 4.4745 }] });
  assert.deepEqual(clean.places.slice(0, 2), saved, 'the others as they were');
  assert.deepEqual(clean.what, [{ kind: 'added', place: school.id }]);
  const done = await saveSearch(env, { person: OWNER, hunt: OWNER_HUNT }, { places: { list: clean.places, what: clean.what, version } }, {}, T0);
  assert.equal(done.placed, 2);
  assert.deepEqual(await placesOfHunt(env, OWNER_HUNT), { places: clean.places, version: 2 });
  assert.deepEqual(raw.prepare(`SELECT hunt_id, version, by, at, what, left_search, came_in FROM place_changes`).all().map((r) => ({ ...r })),
    [{ hunt_id: OWNER_HUNT, version: 2, by: OWNER, at: T0, what: JSON.stringify(clean.what), left_search: 0, came_in: 0 }]);
  // Two at once take the next two turns, in the draft's order.
  const two = cleanPlaces([...clean.places.map(draftOf), { id: null, name: 'Work', limit: '', points: [WORK_AT] }, { id: null, name: 'Gym', limit: '', points: [SCHOOL_AT] }], clean.places, 2);
  assert.ok('places' in two, JSON.stringify(two));
  assert.deepEqual(two.places.slice(3).map((p) => [p.name, p.added]), [['Work', 4], ['Gym', 5]]);
  assert.notEqual(two.places[3]!.id, two.places[4]!.id);
});

test('a limit is rounded to a whole tenth', () => {
  const [station, centre] = PAIR as [typeof STATION, typeof STATION];
  const limited = (limit: string) => cleanPlaces([{ ...draftOf(station), limit }, draftOf(centre)], PAIR, 1);
  for (const [typed, km] of [['6,25', 6.3], ['5 km', 5], ['6.5', 6.5], ['6,5 km', 6.5], [' 8 ', 8], ['0,5', 0.5], ['50', 50], ['', null], ['none', null]] as const) {
    const r = limited(typed);
    assert.ok('places' in r, `${typed}: ${JSON.stringify(r)}`);
    assert.equal(r.places[0]!.limitKm, km, typed);
  }
  assert.deepEqual((limited('5 km') as { what: unknown }).what, [], 'the limit in use changes nothing');
  assert.deepEqual((limited('6,25') as { what: unknown }).what, [{ kind: 'limit', place: 'pl_ourtrain' }]);
  for (const typed of ['0,4', '51', '0']) assert.deepEqual(limited(typed), { refused: 'The 1st place’s limit is 0,5 to 50 km.', at: 1 }, typed);
  for (const typed of ['far', '6,2,5', '-3', '6 miles', '1e1']) assert.deepEqual(limited(typed), { refused: 'The 1st place’s limit is not a distance.', at: 1 }, typed);
});

test('a refusal names the place by its position, never by its name', () => {
  const school = (o: Partial<DraftPlace> = {}): DraftPlace => ({ id: null, name: 'School', limit: '3', points: [SCHOOL_AT], ...o });
  const station = draftOf(STATION);
  const r = cleanPlaces([station, school({ points: [{ lat: '48.0', lon: '4.4745' }] })], [STATION], 1);
  assert.deepEqual(r, { refused: 'The 2nd place’s location is not in Belgium.', at: 2 });
  assert.doesNotMatch(JSON.stringify(r), /School|48/);
  const refused = (draft: DraftPlace[]) => {
    const x = cleanPlaces(draft, [STATION], 1);
    return 'refused' in x ? [x.refused, x.at] : x;
  };
  assert.deepEqual(refused([station, school({ name: '  ' })]), ['The 2nd place needs a name.', 2]);
  assert.deepEqual(refused([station, school({ name: 'S'.repeat(21) })]), ['The 2nd place’s name is longer than 20 characters.', 2]);
  assert.deepEqual(refused([station, school({ name: 'a<b' })]), ['Only letters, digits, spaces and & \' . , - may be in the 2nd place’s name.', 2]);
  assert.deepEqual(refused([station, school({ name: 'STATION' })]), ['Two places can’t share a name: the 1st and the 2nd.', 2]);
  assert.deepEqual(refused([school({ points: [] }), station]), ['The 1st place has no location yet.', 1]);
  assert.deepEqual(refused([station, school({ points: Array(9).fill(SCHOOL_AT) })]), ['The 2nd place has more than 8 locations.', 2]);
  assert.deepEqual(refused([station, school({ points: [{ key: 'nowhere' }] })]), ['The 2nd place’s location is not on the site’s list.', 2]);
  assert.deepEqual(refused([station, school({ points: [{ lat: 'north', lon: '4.7' }] })]), ['The 2nd place’s location is not a pair of coordinates.', 2]);
  assert.deepEqual(refused([station, school({ points: [{ ...SCHOOL_AT, name: 'a\nb' }] })]),
    ['The 2nd place’s location has a name longer than 40 characters, or a line break in it.', 2]);
  assert.deepEqual(refused([station, school(), school({ name: 'Work', limit: 'far' })]), ['The 3rd place’s limit is not a distance.', 3]);
  assert.deepEqual(refused(Array.from({ length: 9 }, (_, i) => school({ name: `Place ${i + 1}` }))), ['At most 8 places.', 9]);
});

test('a draft id that isn\'t one of the hunt\'s places is a new place', () => {
  // Another hunt's School by its id, Station's id a second time, and an id of no shape: each a new place, after the
  // largest turn of adding the hunt has had, Centre's too, though it goes.
  const r = cleanPlaces([draftOf(STATION), draftOf(SCHOOL), { ...draftOf(STATION), name: 'Trains' }, { ...draftOf(WORK), id: 'PL_WORK' }], PAIR, 1);
  assert.ok('places' in r, JSON.stringify(r));
  assert.equal(r.places[0]!.id, 'pl_ourtrain');
  for (const p of r.places.slice(1)) assert.ok(p.id !== SCHOOL.id && p.id !== 'pl_ourtrain' && /^pl_[a-z]{8}$/.test(p.id), p.id);
  assert.deepEqual(r.places.map((p) => p.added), [1, 3, 4, 5]);
  assert.deepEqual(r.what, [{ kind: 'removed', place: 'pl_ourtowns', name: 'Centre' }, ...r.places.slice(1).map((p) => ({ kind: 'added', place: p.id }))]);
});

test('a moved place keeps where the judges read it: a second move the first spot, a limit the move, a move back none', () => {
  const moved = cleanPlaces([{ ...draftOf(SCHOOL), points: [WORK_AT] }], [SCHOOL], 1);
  assert.ok('places' in moved, JSON.stringify(moved));
  assert.deepEqual(moved.places[0], { ...SCHOOL, points: [{ name: null, lat: 51.0172, lon: 4.4834 }], movedIn: 2, was: SCHOOL.points });
  assert.deepEqual(moved.what, [{ kind: 'moved', place: SCHOOL.id }]);
  const again = cleanPlaces([{ ...draftOf(SCHOOL), points: [{ lat: '51.03', lon: '4.49' }] }], moved.places, 2);
  assert.ok('places' in again, JSON.stringify(again));
  assert.deepEqual([again.places[0]!.movedIn, again.places[0]!.was], [3, SCHOOL.points], 'the spot the judges read, not the one between');
  const limit = cleanPlaces([{ ...draftOf(again.places[0]!), limit: '4' }], again.places, 3);
  assert.ok('places' in limit, JSON.stringify(limit));
  assert.deepEqual([limit.places[0]!.movedIn, limit.places[0]!.was], [3, SCHOOL.points], 'a limit leaves the move as it is');
  const back = cleanPlaces([{ ...draftOf(limit.places[0]!), points: [SCHOOL_AT] }], limit.places, 4);
  assert.ok('places' in back, JSON.stringify(back));
  assert.equal(back.places[0]!.was, undefined, 'back where the judges read it: nothing is left to put back');
  assert.deepEqual(back.what, [{ kind: 'moved', place: SCHOOL.id }]);
  // A place of several locations listed in another order has not moved.
  const [station] = PAIR as [typeof STATION];
  const turned = cleanPlaces([{ ...draftOf(station), points: [...draftOf(station).points].reverse() }], [station], 1);
  assert.ok('places' in turned && turned.what.length === 0 && turned.places[0]!.was === undefined, JSON.stringify(turned));
});

test('a pin keeps every decimal a map gives it, and its draft brings it back unchanged', () => {
  // A tap by School as a web map turns its pixel into degrees: 16 decimals, as about one tap in nine prints.
  const lon = 4.4745545486450204;
  assert.equal(String(lon).split('.')[1]!.length, 16);
  for (const point of [{ lat: 51.0146, lon }, { lat: '51.0146', lon: String(lon) }, { lat: '51,0146', lon: String(lon).replace('.', ',') }]) {
    const r = cleanPlaces([draftOf(STATION), { id: null, name: 'School', limit: '3', points: [point as unknown as DraftPoint] }], [STATION], 1);
    assert.ok('places' in r, `${JSON.stringify(point)}: ${JSON.stringify(r)}`);
    assert.equal(r.places[1]!.points[0]!.lon, lon);
  }
  // Any spot in Belgium's box comes back through its draft as it was, so a card's form changes only what it says.
  for (let i = 0; i < 3000; i++) {
    const school = { ...SCHOOL, points: [{ name: null, lat: 49.4 + Math.random() * 2.2, lon: 2.5 + Math.random() * 4 }] };
    const r = cleanPlaces([{ ...draftOf(school), limit: '4' }], [school], 1);
    assert.ok('places' in r, JSON.stringify(r));
    assert.deepEqual(r.what, [{ kind: 'limit', place: SCHOOL.id }], JSON.stringify(school.points));
  }
});
