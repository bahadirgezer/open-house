// What a page view reads, as D1 counts it: the rows each statement visits (`meta.rows_read`),
// which the free plan allows five million of a day. budget.test.ts counts the calls a request
// makes; this counts the rows, on workerd's own D1 (the SQLite D1 runs, through wrangler's local
// platform). The fixture holds enough homes, ads, verdicts, pairs and alerts to test the row limits.
//
// The ceilings: a home's page at most 1,500 rows, Today at most 2,500, the next
// Same home? pair at most 500, each as a page is viewed again before anything changes; what is
// kept once per change (lib/cache.ts) is worked out on the first view after a change, and that
// view is counted too, against its own ceiling. How the judges do has its own: 1,000,
// about twice what it reads with the fixture's alerts. The run's routes and the hourly job read no more
// than they did before (RUN, measured on this same database before the change). Every view of a
// home is his open of it (pages/read.ts), which what he has read is kept again without; his
// marks are each a change it is worked out again after, held to a home's page's ceiling, with
// every one of the alerts unread.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { getPlatformProxy } from 'wrangler';
import { noteKey } from './alarm.ts';
import worker from './index.ts';
import { COOKIE } from './auth.ts';
import { keep, marksKey } from './lib/cache.ts';
import { signPersonSession } from './lib/session.ts';
import { OWNER, OWNER_HUNT, whoIs } from './people.ts';
import { crewsOf } from './crew.ts';
import { railState } from './pages/settings.ts';
import { INPUT, newDatabase, ntfyInbox, over, postAsIs, seedHunt, seedPerson, setSteps, T0, testDb, verdict } from './lib/testdb.ts';
import { answeredCount, endGuards, homeWorld, keepApart, refreshPrints, waitingState, wordStatements } from './same.ts';
import { CONTRACT, currentScope, healthHistory, HOLDERS, huntsMarks, identityReport, lastSends, NEWEST, opportunitiesToPush, scoresOnHisList, scopeUsed, STAYS, subscriptions, tidyAddresses, tidyPushes, UNREAD, unreadMarks, waitingFor } from './store.ts';
import { MOST_HOMES, ROOM, sendDue } from './push.ts';
import { paceOf, searchHomes } from './numbers.ts';
import { moveLines } from './push-line.ts';
import { EPC, LISTING_STATUS, MINE, SOURCES, TIER_KEYS, TYPES } from './lib/filters.ts';
import { km, placesIn, PUBLIC, WHERE_GROUPS } from './lib/places.ts';
import { EDITION, FX, HOME, homeRead, sidesRead, STREET } from './lib/sun-fixture.ts';
import { keyOf } from './lib/sun.ts';

ntfyInbox();

// Teach it your taste reads a home's page and the pick of the next home across the range
// of verdicts: 2,755 rows; held near that.
// Health, held at Today's: it must not count a run's
// verdicts by reading every verdict, once for each source of the run (store.ts healthRows).
// Measured with each kept number read at three rows, its hunt's counters among them: Today 1,050; a home's page 267 to 999 (the home in nine pairs); the next pair 243; How the
// judges do 454; Teach it your taste 293; Health 638.
const PAGES = { home: 1_500, today: 2_500, pair: 500, judges: 1_000, taste: 3_000, health: 2_500 };
/** A member's views: what Same home?, the sources and the week of runs cost is the
 *  owner's alone. Hers is held near what the owner's reads (1,050), and a home's page under 300. Measured:
 *  her Today 725, her page of a home 78. */
const MEMBER = { today: 1_044, home: 300 };
/** The search, a view, kept, its rail with it: what it reads of the hunt, its places, the
 *  pace of the run's last 7 days and its kept list of the hunt's homes; and that list alone, as its script fetches it.
 *  Measured: 409, 139 of them the line of when the portals were last searched with it, at its most (scopeUsed). */
const SEARCH = { page: 430, homes: 30 };
/** The rooms of a home, its rail with it, 276 measured: the rail's line of how the sources
 *  did looks from the newest run on, two rows a run, and not one of the 60 runs here has read a source; and a touch on a wall, 54, with what was read of its rooms. */
const PANE = { page: 290, touch: 60 };
/** The sun map, measured: its dots, asked for again; one home of it, of whose rooms somebody said something (31); and what the page reads more than the
 *  homes' side of the same map. Its dots made anew, once after a run, read each home that has one. */
const SUNMAP = { dots: 16, one: 36, more: 40 };
/** What 8 places of 8 locations add to a home's page, all moved since its verdict read them:
 *  the move's row, by key. Measured: 3. */
const PLACES_PAGE = 20;
/** The owner in a second hunt: Today reads that hunt's marks too, kept (lib/cache.ts,
 *  four rows), and its row of the hunts it is in. Held at Today in one hunt and this much. */
const TWO_HUNTS = 10;
/** And what each of the two hunts holds of the home drawn beside Today (pages/strip.ts
 *  huntsOfHome), which its receipt names both sides from: 26 rows measured, about 13 a hunt. */
const HOLDS_OF_TWO = 30;
/** A month of news on homes at the rate of a site in use: 30 a day, each day 24 ads gone, three
 *  statuses, two prices (one down) and one back on the market. */
const NEWS_A_DAY = 30;
/** The alerts of Mom & Dad's hunt: about 20. */
const MOMS_ALERTS = 20;
/** The owner's Settings, its rail included, measured: 567, and its versions for its guidance line, held 40 above.
 *  And its search's line at its most (store.ts scopeUsed), as here, where no run of
 *  the last twenty that collected names the owner's search: 139 rows more, 570 to 709. Where the
 *  newest run that collected names it, the line reads 4 rows. */
const SETTINGS = 607 + 145;
/** The first view after a change, which works out what is kept: Today's is the dearest. */
const AFTER_A_CHANGE = 60_000;
/** The homes alerted to his phone, an opportunity push each (built below). */
const ALERTED = 150;
/** What the run's statements on the pushes read of them: three whole reads, two to find what is
 *  due to send and one to drop stale claims (store.ts duePushes and dropStaleClaims). RUN does not count the alerts; with them the
 *  routes that send (a note, a batch of verdicts or of final calls, the hourly job) read this
 *  much more. A pass reads the claims not sent alone (PUSHES_READ), and these
 *  routes read far under their numbers: the hourly job 517, a note 22. */
const ALERTS_READ = 3 * ALERTED;
/** What the hourly job reads to say whether old ads stay (store.ts runHistory): the ads a search missed by their own
 *  index, each one's home and that home's ads. About 290 here, for the some 60 missed ones this database holds. */
const OLD_ADS_READ = 350;
/** What a pass of the sender reads with nothing due, and the hourly tidy with nothing to tidy,
 *  on this database with its 150 alerts all sent: the claims not sent (pushes_unsent), the deliveries, and the
 *  owner as whoIs reads them, with their devices; not every claim. Measured: the pass 17, the tidy
 *  33 (most of it one day's claims, which its step 4 reads by pushes_hunt_at). */
const PUSHES_READ = { pass: 60, tidy: 40 };
/** What writing down a message sent reads (`sends`): its key, checked
 *  as the row goes in. The note is the one route whose number had nothing to spare. */
const SENT_READ = 1;
/** The run's routes and the hourly job, on this database, the most each may read: none
 *  reads more than before anything was kept once per change.
 *  The routes the identity pass is in are held lower, below. */
const RUN: Record<string, number> = {
  'state meta': 229, 'state listings': 501, 'state skipped': 1, 'state mail': 2, 'state places': 501,
  // The log the run reads (actions): 1 with nothing logged; 2 here, Dad's answer and its step: held at 3.
  'state candidates': 6_986, 'state home': 9, 'actions': 3, 'notify': 7 + ALERTS_READ + SENT_READ, 'run start': 577,
  // Contract 2, with one hunt, on this database with 200 notes,
  // Mom's answers and 400 rows outside the search (built below):
  // - a page of homes: 501 homes and the verdict of each by verdicts_one_current,
  //   and the one row that says which hunts there are (its sort is not SQL's: store.ts oldestFirst);
  // - one home: 8; the hunt it names, 1 (store.ts knownHunt); its three notes by notes_hunt, 7;
  // - the hunts: 9, held at 10 a hunt: 13 with the two hunts here;
  // - a hunt's answers: 20, and the hunt it names;
  // - the rows outside the search: 401, with 400 of them.
  'state properties': 1_004, 'state hunts': 20, 'state answers': 21,   // the one row a hunt that says which hunts there are: two here
  ...{ 'state home': 21, 'state skipped': 401 },   // the home with what each home joined into it was judged on
  // A batch of nothing but the run's head: the lease checks every batch makes read the
  // running runs alone by runs_running, and the newest run by runs_started. 10 measured,
  // held at 12, however many runs.
  'ingest: an empty batch': 12,
  // The identity pass reads only the homes that wait for a key, 1,800 rows
  // less a pass here: a batch of homes makes two (7,359 and
  // 7,181), the hourly job one (920). Held a little above.
  'ingest: homes seen again, two with a new price': 7_700, 'ingest: new homes and a pair': 7_500, 'ingest: verdicts': 487 + ALERTS_READ, 'ingest: the end': 353,
  'the hourly job': 550 + ALERTS_READ + OLD_ADS_READ,
  // The site's own rule for final calls (verdict_guard): 257 measured, held under a batch of verdicts' number.
  'ingest: final calls': 487 + ALERTS_READ,
  // The photos of 25 ads, 40 each, every one printed: 3,075 measured.
  'state photos': 3_400,
  // The homes whose sun is to be worked out, the best first, once a run and once for each 500 of the backlog.
  // It reads every home, and its verdicts and ads: 20,008 measured with none worked out, and 21,086 with the year each home's ads give.
  'state sun': 22_100,
  // The homes worth opening whose photos are to be read for their rooms, five a call, twenty a run: every
  // verdict that stands, and the ads of each home worth opening: 7,497 measured with none read. And those whose rooms are to be put on the
  // sides of their building: 9,295 measured with every home worked out and read, and none looked at; the homes whose last look failed one in four.
  'state readings': 7_900,
  'state rooms': 9_700,
  // The gone rule, as measured: 48 counts of ads absent, which refresh none of his
  // pairs; 24 ads gone with their events, which take most of their homes along and refresh their pairs.
  // A gone event is news to read marks: each moves their counter. Ads gone make the identity pass once: 3,014.
  'ingest: counts of ads absent': 577, 'ingest: ads gone, with their events': 3_200,
};
/** What the gone rule's batches write, in D1's own count (`meta.rows_written`), against the free
 *  plan's 100,000 a day (measured): a count is its ad's row, with the run's own row and the
 *  counter the pages' kept numbers stand under once a batch; an ad
 *  gone is its row, its event and the event's index entries, and its home's row when it was the
 *  last ad, and the counter the pages' kept numbers stand under; and, as news to read marks,
 *  their counter and their index of the news: 166. */
// A batch of a run that holds the lease also rewrites the run's entry
// in runs_running as it renews the lease: one row more each, 51 and 167.
// Each ad missed for the first time is one row more: its place in the index of the missed.
const WRITES: Record<string, number> = { 'ingest: counts of ads absent': 51 + 48, 'ingest: ads gone, with their events': 167 };

/** What the identity pass reads with every home keyed (store.ts waiting): the homes that
 *  wait for a key, here none. Before it had an index for that it read every home, 1,800 here. */
const IDENTITY_PASS = 10;

/** A batch of each kind the scheduled run's upkeep sends, at the
 *  size it sends it: what it reads and writes, measured on this database and held a
 *  little above. Every batch but the run's head, the register checks, the prints and the settled
 *  pairs runs the identity pass (store.ts NO_IDENTITY), which reads only the homes that wait for a key:
 *  without its index it read every home, 1,800 rows a pass here. */
const UPKEEP: Record<string, { read: number; written: number }> = {
  'a step said': { read: 300, written: 2 },               // measured 240 and 1: the run's head alone
  'merges, 4': { read: 6_600, written: 70 },             // 5,994 and 56 (9,596 without the index)
  'pairs, 40': { read: 3_700, written: 180 },            // 3,367 and 162 (5,168 without)
  'register ids, 25': { read: 500, written: 60 },        // 442 and 52 (2,243 without)
  'register checks, 25': { read: 400, written: 30 },     // 315 and 26: no identity pass
  'addresses anew, 20': { read: 3_000, written: 115 },   // 2,730 and 103, the first run after a new reading of addresses; later runs send few or none
  'places, 10': { read: 320, written: 15 },              // 281 and 11 (2,082 without)
  // The sun: ten homes worked out, each a long row and its two entries, and its ads for their floor, 116 and 20; then the
  // scores looked over with none to make anew, 1,857 and 0: the homes that are gone are looked for once a call.
  'sun, 10': { read: 130, written: 25 },
  'sun, the scores looked over': { read: 2_000, written: 5 },
  // The rooms of a home: five homes read for their rooms, held against the photos of their ads, each a row and its score
  // made anew: 103 and 16. Then where those rooms are, the same: 86 and 21.
  'readings, 5': { read: 120, written: 20 },
  'rooms, 5': { read: 100, written: 25 },
  'prints, 50': { read: 300, written: 120 },             // 240 and 101: no identity pass
  'settled pairs, 50': { read: 400, written: 60 },      // 361 and 53, a pair by its two homes and any joined into them: no identity pass
};

// ---------------------------------------------------------------- enough rows for a full scan to exceed the page limits

const HOMES = 1_800, JUDGED = 1_000, PAIRS = 560;
const POSTCODES = ['2800', '2801', '2811', '2812', '2820', '2830', '2840', '2850', '2860', '2861', '2870', '2880', '2890', '1980', '1981', '1982', '2220', '2221', '2222', '2223'];
const id = (i: number) => `p_${String(i).padStart(4, '0')}`;
const tierOf = (i: number) => (i % 9 === 0 ? 'opportunity' : i % 17 === 1 ? 'no' : 'maybe');
const adsOf = (i: number) => (i % 50 === 7 ? 4 : i % 10 === 3 ? 2 : 1);
const MANY_ADS = id(7);          // four ads
const MANY_PAIRS = id(18);       // in nine pairs
const TOP = id(0);               // an opportunity, scored highest
const MOM = 'u_mom0000000';   // helping in his hunt
const DAD = 'u_dad0000000';   // in Mom & Dad's own hunt, for himself
const DADS = 'h_mom0000000';
/** What whoIs reads more while a rename is to tell: its renamer's people row and members row, by key. */
const RENAMER = 2;
/** What whoIs reads more while a change of places is to tell: the Save, by its index, and
 *  its saver's people row and members row, by key: at most 5, as a rename's card. Nothing while
 *  there is nothing to tell, since whoIs looks only below the hunt's newest Save that moved homes. */
const TOLD = 5;
/** What whoIs reads more for each of the reader's hunts that has a search: the search's
 *  newest version, by the index scopes_hunt. */
const SEARCH_ROWS = 1;
const home = (i: number) => ({ id: id(i), postcode: POSTCODES[i % POSTCODES.length], street: `Straat ${1 + (i % 97)}`, number: String(1 + Math.floor(i / 97)), box: null,
  lat: 50.9365 + (i % 61) / 500, lon: 4.3686 + (i % 53) / 500, type: i % 3 ? 'apartment' : 'house', bedrooms: 1 + (i % 4), living_m2: 60 + (i * 7) % 190, plot_m2: null,
  price: 250_000 + (i * 7_919) % 450_000, status: 'for_sale', main_photo: `https://img.test/${i}.jpg` });
const ads = (i: number) => Array.from({ length: adsOf(i) }, (_, k) => ({ key: `site-a:${i}x${k}`, property_id: id(i), source: 'site-a', source_id: `${i}x${k}`,
  url: `https://www.site-a.test/${i}x${k}`, data: { photos: [`https://img.test/${i}.jpg`], epc: 'C' }, hash: `h${i}x${k}`, row_hash: `r${i}x${k}`,
  price: 250_000 + (i * 7_919) % 450_000, status: 'for_sale', missed_runs: 0, gone: false }));

/** The database built the way the run builds it, through its own routes: in node's SQLite, then
 *  copied into workerd's D1, schema, rows and all. */
async function built(): Promise<DatabaseSync> {
  const raw = newDatabase();
  const { env } = over(raw, false);
  let n = 0;
  /** A batch of a run of its own, or with `again` of the same run as the batch before, as it is. */
  const send = async (body: Record<string, unknown>, again = false) => {
    if (!again) n += 1;
    const res = await postAsIs(env, '/api/ingest', { run: { id: `r_s${n}`, kind: 'normal', started: T0 + n * 60_000, finished: T0 + n * 60_000 + 1_000 }, ...body });
    assert.equal(res.status, 200, await res.clone().text());
  };
  for (let from = 0; from < HOMES;) {        // as many homes with their ads as a batch takes
    const part: number[] = [];
    let rows = 0;
    while (from < HOMES && rows + 1 + adsOf(from) <= 50) { part.push(from); rows += 1 + adsOf(from); from += 1; }
    await send({ properties: part.map(home), listings: part.flatMap(ads) });
  }
  // A run's judging, 49 homes at a time: the assessor's opportunities, then the final calls on them.
  for (let from = 0; from < JUDGED; from += 49) {
    const judged = Array.from({ length: Math.min(49, JUDGED - from) }, (_, k) => from + k);
    await send({ inputs: [INPUT], verdicts: judged.map((i) => verdict({ property_id: id(i), stage: 'assess', tier: 'opportunity', score: 70, why: 'assessed' })) });
    await send({ verdicts: judged.map((i) => verdict({ property_id: id(i), tier: tierOf(i), score: i === 0 ? 99 : 40 + (i * 37) % 59, why: `the judges on ${id(i)}` })) }, true);
  }
  // The pairs the matcher could not settle: neighbours in the list, and one home in nine.
  const pairs: Array<[number, number]> = [];
  for (let i = 1; i <= 8; i++) pairs.push([18, 1_000 + i]);
  for (let i = 100; pairs.length < PAIRS; i += 3) pairs.push([i, i + 1]);
  for (let k = 0; k < pairs.length; k += 50) {
    await send({ candidates: pairs.slice(k, k + 50).map(([a, b]) => ({ a: id(a), b: id(b), reason: 'same place', evidence: { distance_m: 10 } })) });
  }
  // His answers on a few homes, his shortlist, and the ads he took for one home.
  const at = T0 + n * 60_000;
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('${id(9)}', ${at}, 1), ('${id(27)}', ${at}, -1), ('${id(45)}', ${at}, 1), ('${id(2)}', ${at}, -1)`);
  setSteps(raw, `id IN ('${id(9)}', '${id(45)}', '${id(63)}')`, 'watching', at);
  // Mom, helping in his hunt, and her answers; 200
  // notes, three on the home the run reads in full (one of them taken back) and one on a home joined
  // into another below; and 400 rows read once and found outside the search.
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  raw.exec(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES ('${OWNER_HUNT}', '${MOM}', 0, '${OWNER}', ${at})`);
  raw.exec(`INSERT INTO reactions (property_id, at, thumb, hunt_id, person_id) VALUES ${[9, 18, 36, 54, 72, 90].map((i) => `('${id(i)}', ${at + 1}, ${i % 2 ? 1 : -1}, '${OWNER_HUNT}', '${MOM}')`).join(', ')}`);
  raw.exec(`INSERT INTO notes (property_id, at, body, hunt_id, person_id, removed_at) VALUES ${Array.from({ length: 200 }, (_, k) =>
    `('${k < 3 ? TOP : k === 3 ? id(1_701) : id(5 + k * 7)}', ${at + k}, 'A note, ${k}.', '${OWNER_HUNT}', '${k % 2 ? MOM : OWNER}', ${k === 2 ? at + 500 : 'NULL'})`).join(', ')}`);
  // A second hunt, Mom & Dad's, Dad in it for himself, with its own answers and opens.
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: DADS, name: 'Mom & Dad', members: [[DAD, true, at]] });
  raw.exec(`INSERT INTO reactions (property_id, at, thumb, hunt_id, person_id) VALUES ${[3, 12, 21].map((i) => `('${id(i)}', ${at + 2}, 1, '${DADS}', '${DAD}')`).join(', ')}`);
  raw.exec(`INSERT INTO opens (at, property_id, screen, hunt_id, person_id) VALUES ${[3, 12, 21, 30].map((i) => `(${at + 3}, '${id(i)}', 'page', '${DADS}', '${DAD}')`).join(', ')}`);
  raw.exec(`INSERT INTO out_of_scope (key, row_hash, last_seen) VALUES ${Array.from({ length: 400 }, (_, k) => `('site-e:out${k}', 'o${k}', ${at})`).join(', ')}`);
  await send({ merges: [{ from: id(1_701), into: id(1_700), rule: 'address' }, { from: id(1_703), into: id(1_702), rule: 'address' }] });
  // What reached his phone, which How the judges do reads on every view, on Today too (judges.ts
  // alerts): 150 homes alerted, most of them in the last seven days, three
  // homes an alert as a catch-up sends them. Here an alert for every opportunity and for some homes
  // judged again since as a maybe, three a send, a send every three hours of the last week.
  const judged = Array.from({ length: JUDGED }, (_, i) => i);
  const opportunities = judged.filter((i) => tierOf(i) === 'opportunity');
  const alerted = [...opportunities, ...judged.filter((i) => tierOf(i) === 'maybe' && i % 9 === 4).slice(0, ALERTED - opportunities.length)];
  assert.equal(alerted.length, ALERTED);
  const sent = (k: number) => Date.now() - 60_000 - Math.floor(k / 3) * 3 * 3_600_000;
  raw.exec(`INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ${alerted.map((i, k) =>
    `('opportunity', '${id(i)}', ${sent(k) - 60_000}, ${sent(k)}, 'Opportunity', 'A garage, and EPC B', '/p/${id(i)}')`).join(', ')}`);
  // His search and his places' limits, which his lists hold: they leave out about one home in
  // twenty. Here every postcode of the homes, € 690.000 at most, and
  // Station within 10 km of these homes west of Mechelen: 137 of the 1,800 left out; counted
  // here, since with every home outside, or every one inside, the lists are read as nobody's are.
  raw.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`).run(at, JSON.stringify({ types: ['house', 'apartment'],
    postcodes: POSTCODES, price_min: null, price_max: 690_000, bedrooms_min: null }), OWNER_HUNT, OWNER);
  raw.prepare(`UPDATE hunts SET places = json_set(places, '$[0].limitKm', 10) WHERE id = ?`).run(OWNER_HUNT);
  const station = placesIn((raw.prepare(`SELECT places FROM hunts WHERE id = ?`).get(OWNER_HUNT) as { places: string }).places)[0]!;
  const out = (raw.prepare(`SELECT lat, lon, price FROM properties WHERE merged_into IS NULL`).all() as Array<{ lat: number; lon: number; price: number }>)
    .filter((h) => h.price > 690_000 || Math.min(...station.points.map((p) => km([p.lat, p.lon], [h.lat, h.lon]))) > 10);
  assert.equal(out.length, 137, 'the homes his search leaves out');
  raw.exec(`DELETE FROM cached`);
  return raw;
}

/** The homes on which Mom, helping in his hunt, put her "Not for us" in place of his
 *  "Worth a visit" in the last 30 days, ten of them this week, which took them off his shortlist: on
 *  his list, none of them alerted to his phone. And the homes of his own answers, each undone or taken
 *  back by him, 300 in the 30 days, which no news reads (their index holds overrules alone). */
const OVERRULED = Array.from({ length: 60 }, (_, k) => 600 + k).filter((i) => i % 9 !== 0 && i % 9 !== 4).slice(0, 20);
const OWN_UNDOS = 300;
/** What UNREAD reads more for each overrule in the hunt, for someone it did not overrule: its entry in
 *  the overrules' index, and the undo to see whose answer it took (Mom's, measured: about 1). */
const OVERRULE_READ = 4;
/** What UNREAD reads more for each overrule of the person it is worked out for: a home more unread,
 *  with its news (the undo by its index, its home, the answer it replaced and the one in its place,
 *  about 6), when they last looked at it (about 6) and its row's card (about 5): 17 measured; 18 with `known` kept once (store.ts UNREAD:
 *  one row more for each news, for a quarter fewer steps). */
const OVERRULED_HOME = 19;
/** His marks, which work Unread out anew, are held to a home's page's ceiling with every alert unread
 *  (above); with 20 homes more unread, each overruled, to what they read before and this much for each:
 *  the 17 of UNREAD, and what is kept again. A change to how a mark
 *  works, applied to what is kept in place as an open is (store.ts lookedAt), would hold them at 1,500. */
const MARK_PER_OVERRULE = 20;

/** Writes the overrules and his own undos as the site writes them (store.ts addReaction,
 *  undoReaction): the answers, the log, the steps, and the counters their kept numbers stand under. */
async function overruled(d1: D1Database, now: number): Promise<void> {
  const day = 86_400_000;
  const reactions: unknown[] = [];
  const log: unknown[] = [];
  const steps: unknown[] = [];
  const yes = { thumb: 1, because: null, reason: null };
  OVERRULED.forEach((i, k) => {
    const at = now - (k < 10 ? (k + 1) * 12 * 3_600_000 : (8 + k) * day);
    reactions.push([id(i), at, 1, OWNER, at + 1_000, 'answer'], [id(i), at + 1_000, -1, MOM, null, null]);
    log.push([at, 'react', id(i), yes, OWNER], [at, 'status', id(i), { from: null, to: 'watching', cause: 'worth_a_visit' }, OWNER],
      [at + 1_000, 'undo', id(i), { reaction_at: at, how: 'answer', restores: null, over: OWNER }, MOM],
      [at + 1_000, 'react', id(i), { thumb: -1, because: null, reason: null }, MOM],
      [at + 1_000, 'status', id(i), { from: 'watching', to: 'passed', cause: 'not_for_me' }, MOM]);
    steps.push([id(i), 'passed', MOM, at + 1_000]);
  });
  for (let k = 0; k < OWN_UNDOS; k++) {
    const at = now - 3_600_000 - k * Math.floor((29 * day) / OWN_UNDOS);
    const how = k % 2 ? 'undo' : 'take-back';
    reactions.push([id(1_100 + k), at, 1, OWNER, at + 1_000, how]);
    log.push([at, 'react', id(1_100 + k), yes, OWNER], [at, 'status', id(1_100 + k), { from: null, to: 'watching', cause: 'worth_a_visit' }, OWNER],
      [at + 1_000, 'undo', id(1_100 + k), { reaction_at: at, how, restores: null }, OWNER],
      [at + 1_000, 'status', id(1_100 + k), { from: 'watching', to: null, cause: 'undo' }, OWNER]);
    steps.push([id(1_100 + k), null, OWNER, at + 1_000]);
  }
  const each = (n: number) => Array.from({ length: n }, (_, k) => `json_extract(value, '$[${k}]')`).join(', ');
  await d1.batch([
    d1.prepare(`INSERT INTO reactions (property_id, at, thumb, person_id, undone_at, undone_by, hunt_id) SELECT ${each(6)}, ?2 FROM json_each(?1)`)
      .bind(JSON.stringify(reactions), OWNER_HUNT),
    d1.prepare(`INSERT INTO actions (at, kind, property_id, data, person_id, asked, screen, hunt_id) SELECT ${each(5)}, 2, '/', ?2 FROM json_each(?1)`)
      .bind(JSON.stringify(log), OWNER_HUNT),
    d1.prepare(`INSERT INTO steps (property_id, step, person_id, at, hunt_id) SELECT ${each(4)}, ?2 FROM json_each(?1)`).bind(JSON.stringify(steps), OWNER_HUNT),
    d1.prepare(`UPDATE hunt_versions SET answers = answers + 1 WHERE hunt_id = ?`).bind(OWNER_HUNT),
  ]);
}

/** Every table, index and trigger of `raw`, and every row, into `d1`: the triggers after the rows, so
 *  a row copied fires none of them (a hunt copied would make its counters' row twice). */
async function copied(raw: DatabaseSync, d1: D1Database): Promise<void> {
  const objects = raw.prepare(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
    ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, rowid`).all() as Array<{ type: string; name: string; sql: string }>;
  await d1.batch(objects.filter((o) => o.type !== 'trigger').map((o) => d1.prepare(o.sql)));
  const rows: D1PreparedStatement[] = [d1.prepare('PRAGMA defer_foreign_keys = on')];
  for (const { name } of objects.filter((o) => o.type === 'table')) {
    const cols = (raw.prepare(`SELECT name FROM pragma_table_info(?)`).all(name) as Array<{ name: string }>).map((c) => c.name);
    const all = raw.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>;
    for (let k = 0; k < all.length; k += 400) {
      const json = JSON.stringify(all.slice(k, k + 400).map((r) => cols.map((c) => r[c])));
      rows.push(d1.prepare(`INSERT INTO "${name}" (${cols.map((c) => `"${c}"`).join(', ')}) SELECT ${cols.map((_, i) => `json_extract(value, '$[${i}]')`).join(', ')} FROM json_each(?1)`).bind(json));
    }
  }
  await d1.batch(rows);
  await d1.batch(objects.filter((o) => o.type === 'trigger').map((o) => d1.prepare(o.sql)));
}

/** A month of news on homes at the rate of a site in use (NEWS_A_DAY), and Mom & Dad's alerts, written as the run
 *  writes them: the counters each moves with them. */
async function aMonthOfNews(d1: D1Database, now: number): Promise<void> {
  const day = 86_400_000;
  const events: unknown[] = [];
  for (let d = 0; d < 30; d++) {
    for (let k = 0; k < NEWS_A_DAY; k++) {
      const i = ((d * NEWS_A_DAY + k) * 37) % HOMES, at = now - d * day - (k + 1) * 40 * 60_000;
      const [kind, old, nu] = k < 24 ? ['gone', null, 'missing'] : k < 27 ? ['status', 'for_sale', 'under_option']
        : k === 27 ? ['price', '400000', '390000'] : k === 28 ? ['price', '390000', '400000'] : ['relisted', null, null];
      events.push([id(i), `site-a:${i}x0`, at, kind, old, nu, at]);
    }
  }
  const alerts = Array.from({ length: MOMS_ALERTS }, (_, k) => [id(400 + 9 * k), now - (k + 1) * 30 * 3_600_000]);
  const each = (n: number) => Array.from({ length: n }, (_, k) => `json_extract(value, '$[${k}]')`).join(', ');
  await d1.batch([
    d1.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) SELECT ${each(7)} FROM json_each(?1)`).bind(JSON.stringify(events)),
    d1.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click)
      SELECT ?2, 'opportunity', json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[1]'), 'Opportunity', 'Theirs', '/p/' || json_extract(value, '$[0]') FROM json_each(?1)`)
      .bind(JSON.stringify(alerts), DADS),
  ]);
}

/** D1, counting the rows each statement reads, and writes, and the calls that read them (a batch is
 *  one): the Worker's statements go through this. */
function counting(d1: D1Database) {
  let rows = 0;
  let wrote = 0;
  let calls = 0;
  let said: string[] = [];
  const track = (meta: { rows_read?: number; rows_written?: number } | undefined, call = true) => {
    rows += Number(meta?.rows_read ?? 0); wrote += Number(meta?.rows_written ?? 0); if (call) calls += 1;
  };
  type Wrapped = D1PreparedStatement & { inner: D1PreparedStatement; sql: string };
  const wrap = (st: D1PreparedStatement, sql: string): Wrapped => ({
    inner: st,
    sql,
    bind: (...v: unknown[]) => wrap(st.bind(...v), sql),
    first: async (col?: string) => { said.push(sql); const r = await st.all(); track(r.meta); const row = (r.results[0] ?? null) as Record<string, unknown> | null; return row === null ? null : col === undefined ? row : row[col]; },
    all: async () => { said.push(sql); const r = await st.all(); track(r.meta); return r; },
    run: async () => { said.push(sql); const r = await st.run(); track(r.meta); return r; },
    raw: async (o?: { columnNames?: boolean }) => { said.push(sql); const r = await st.all(); track(r.meta); return st.raw(o as never); },
  } as unknown as Wrapped);
  const db = {
    prepare: (sql: string) => wrap(d1.prepare(sql), sql),
    batch: async (list: Wrapped[]) => { said.push(...list.map((s) => s.sql)); const r = await d1.batch(list.map((s) => s.inner ?? s)); calls += 1; for (const x of r) track(x.meta, false); return r; },
    exec: (sql: string) => d1.exec(sql),
  } as unknown as D1Database;
  return { db, rows: () => { const n = rows; rows = 0; return n; }, written: () => { const n = wrote; wrote = 0; return n; }, calls: () => { const n = calls; calls = 0; return n; },
    /** The statements run since this was last asked. */
    statements: () => { const s = said; said = []; return s; } };
}

test('what each page reads, in D1\'s own count, against its row limit', { timeout: 120_000 }, async (t) => {
  const raw = await built();
  // Nothing leaves this machine: a config of its own (no .dev.vars, no .env, no remote binding),
  // and Request.cf from Miniflare's stand-in instead of fetched from Cloudflare.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const dir = mkdtempSync(join(tmpdir(), 'house-rows-'));
  writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({ name: 'rows', compatibility_date: '2026-09-01',
    d1_databases: [{ binding: 'DB', database_name: 'rows', database_id: 'rows' }] }));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: join(dir, 'wrangler.json'), persist: false, envFiles: [], remoteBindings: false });
  try {
    await copied(raw, proxy.env.DB);
    const { db, rows, written, calls, statements } = counting(proxy.env.DB);
    const env = { DB: db, SITE_PASSWORD: 'pw', SESSION_SECRET: 'sess', INGEST_TOKEN: 'tok', NTFY_TOPIC: 'topic', QUIET_NIGHT: 'off' } as never;
    const cookieOf = async (person: string) => `${COOKIE}=${await signPersonSession('sess', { person, signedInAt: Date.now(), renewedAt: Date.now() })}`;
    const cookies: Record<string, string> = { [OWNER]: await cookieOf(OWNER), [MOM]: await cookieOf(MOM), [DAD]: await cookieOf(DAD) };
    const read = async (path: string, init: { form?: Record<string, string>; live?: boolean; list?: boolean; person?: string } = {}) => {
      rows();
      const body = init.form ? new URLSearchParams(init.form) : undefined;
      const res = await worker.fetch(new Request(`https://house.test${path}`, { method: body ? 'POST' : 'GET', body, redirect: 'manual',
        headers: { cookie: cookies[init.person ?? OWNER]!, ...(body ? { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' } : {}), ...(init.live ? { 'x-live': '1' } : {}), ...(init.list ? { 'x-live': 'list' } : {}) } }), env, {} as never);
      assert.equal(res.status, 200, `${path}: ${res.status}`);
      await res.text();
      return rows();
    };
    /** A tap as a form sends it, answered with the page to go to. */
    const tap = async (path: string, form: Record<string, string>, person: string) => {
      const res = await worker.fetch(new Request(`https://house.test${path}`, { method: 'POST', body: new URLSearchParams(form), redirect: 'manual',
        headers: { cookie: cookies[person]!, 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' } }), env, {} as never);
      assert.equal(res.status, 303, `${path}: ${res.status} ${await res.clone().text()}`);
      await res.text();
    };
    const spent: Record<string, number> = {};
    spent['Today, the first view after a change'] = await read('/');
    spent['Today'] = await read('/');
    // Today in a hunt that has judged nothing yet and has no step, Mom & Dad's before its first sweep,
    // its first view: its lists can only hold homes it has judged or has a step on, and work nothing out (store.ts listsOf).
    spent['Today in a hunt with nothing judged, the first view'] = await read('/', { person: DAD });
    // Dad answers in Mom & Dad's hunt: every number the owner's Today keeps is his hunt's, and
    // stands. 1,055 rows after it, 1,050 before: what is not kept and reads actions of every hunt (the
    // History of the home beside the list, store.ts homeHistory, and Same home?'s pairs just taken
    // apart, same.ts homeWorld) reads Dad's two actions and their tap too.
    await tap(`/p/${id(30)}/react`, { thumb: '1', hunt: DADS, was: '', home: id(30) }, DAD);
    spent['Today, after an answer in another hunt'] = await read('/');
    for (const [what, home] of [['the top opportunity', TOP], ['a home in nine pairs', MANY_PAIRS], ['a home with four ads', MANY_ADS], ['a maybe', id(10)], ['a home not judged', id(1_500)]]) {
      await read(`/p/${home}`);
      spent[`a home's page: ${what}`] = await read(`/p/${home}`);
    }
    // Mom, helping in his hunt: her Today and a home's page, steady.
    await read('/', { person: MOM });
    spent['Today, a member\'s'] = await read('/', { person: MOM });
    // A Save of his places that moved homes, told on her Today, read by its index with its
    // saver's name, by key (pages/told.ts); then OK, and nothing more is read. The Save is taken back after, for the
    // measures below that write their own.
    await proxy.env.DB.batch([
      proxy.env.DB.prepare(`INSERT INTO place_changes (hunt_id, version, by, at, what, left_search, came_in) VALUES (?, 2, ?, ?, ?, 9, 12)`)
        .bind(OWNER_HUNT, OWNER, Date.now(), JSON.stringify([{ kind: 'moved', place: 'pl_ourtrain' }])),
      proxy.env.DB.prepare(`UPDATE hunts SET places_version = 2, places_moved = 2 WHERE id = ?`).bind(OWNER_HUNT),
    ]);
    await read('/', { person: MOM });
    spent['Today, a member\'s, a change of places to tell'] = await read('/', { person: MOM });
    rows();
    await tap('/told', { hunt: OWNER_HUNT, version: '2' }, MOM);
    spent['OK on a change of places'] = rows();
    await read('/', { person: MOM });
    spent['Today, a member\'s, told'] = await read('/', { person: MOM });
    await proxy.env.DB.batch([
      proxy.env.DB.prepare(`DELETE FROM place_changes WHERE hunt_id = ?`).bind(OWNER_HUNT),
      proxy.env.DB.prepare(`UPDATE hunts SET places_version = 1, places_moved = 0 WHERE id = ?`).bind(OWNER_HUNT),
    ]);
    await read(`/p/${TOP}`, { person: MOM });
    spent['a member\'s page of a home'] = await read(`/p/${TOP}`, { person: MOM });
    // A home's link opened by someone not signed in: its preview, the network's count
    // and one statement of properties, before the gate.
    rows(); calls();
    const previewed = await worker.fetch(new Request(`https://house.test/p/${TOP}`, { headers: { 'cf-connecting-ip': '198.51.100.7' } }), env, {} as never);
    assert.equal(previewed.status, 200);
    assert.match(await previewed.text(), /<meta property="og:title"/);
    const preview = { rows: rows(), calls: calls() };
    await read('/same');
    spent['Same home?: the next pair'] = await read('/same');
    await read('/judges');
    spent['How the judges do'] = await read('/judges');
    // All homes with the filters and sorts (pages/more-filters.test.ts), and the sheet's
    // count as he taps: each the first view after a change, and again.
    for (const path of ['/all?sort=per_m2', '/all?sort=longest', '/all?sort=station', '/all?sort=best', '/all?sort=sun', '/all?min_sun=60',
      '/all?where=around_mechelen&station=3&kwh=250&condition=ready', '/all/count?where=mechelen&kwh=200&station=4']) {
      await proxy.env.DB.prepare(`UPDATE data_version SET data = data + 1 WHERE one = 1`).run();
      spent[`${path}, the first view after a change`] = await read(path);
      spent[path] = await read(path);
    }
    // All homes as he uses it: the list, and a sort and the next hundred chosen in place
    // beside an open home, which his page asks for as the list alone (x-live: list, pages/list.ts);
    // and the next home to teach it. Each the first view after a change, and again.
    for (const [what, path, list] of [['All homes', '/all', false], ['All homes, a home open', `/all?p=${TOP}`, false],
      ['All homes, a sort chosen beside an open home', `/all?sort=price_asc&p=${TOP}`, true], ['All homes, the next hundred beside an open home', `/all?page=2&p=${TOP}`, true],
      ['Teach it your taste', '/taste', false],
      // The map tab (pages/map.ts): every home its filters show, read once a change like a list; and a filter chosen in place.
      ['The Map tab', '/all/map', false], ['The Map tab, a filter chosen in place', '/all/map?tier=opportunity&zoom=13&at=51.02,4.47', true]] as Array<[string, string, boolean]>) {
      await proxy.env.DB.prepare(`UPDATE data_version SET data = data + 1 WHERE one = 1`).run();
      spent[`${what}, the first view after a change`] = await read(path, { list });
      spent[what] = await read(path, { list });
    }
    // His answer moves the counter his answers' numbers are kept under, his hunt's (lib/cache.ts):
    // the next view works out again how his answers agree, and what else is kept under it.
    await proxy.env.DB.prepare(`UPDATE hunt_versions SET answers = answers + 1 WHERE hunt_id = ?`).bind(OWNER_HUNT).run();
    spent['How the judges do, the first view after an answer'] = await read('/judges');

    // The identity pass (store.ts waiting), which every batch that writes homes, ads, pairs or
    // merges makes after it, and the hourly job: with every home keyed it reads none of them.
    rows();
    assert.equal((await tidyAddresses(env)).filled, 0, 'every home of the database is keyed');
    const pass = rows();

    // The run's routes, as a run uses them, and the hourly job.
    const api = async (path: string, body?: unknown) => {
      rows();
      const res = await worker.fetch(new Request(`https://house.test${path}`, body === undefined ? { headers: { authorization: 'Bearer tok' } }
        : { method: 'POST', headers: { authorization: 'Bearer tok', 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, {} as never);
      assert.equal(res.status, 200, `${path}: ${res.status} ${await res.clone().text()}`);
      await res.text();
      return rows();
    };
    const ran: Record<string, number> = {};
    for (const kind of ['meta', 'hunts', 'listings', 'properties', 'skipped', 'mail', 'places', 'candidates']) ran[`state ${kind}`] = await api(`/api/state?kind=${kind}`);
    ran['state home'] = await api(`/api/state?kind=home&id=${TOP}&hunt=${OWNER_HUNT}`);
    ran['state answers'] = await api(`/api/state?kind=answers&hunt=${OWNER_HUNT}`);
    ran['actions'] = await api('/api/actions?after=0');
    ran['notify'] = await api('/api/notify', { kind: 'weekly', key: noteKey('weekly', Date.now()) });
    const run = { id: 'r_rows', kind: 'normal', started: Date.now() - 60_000 };
    ran['run start'] = await api('/api/run/start', { ...run, contract: CONTRACT });
    // A batch of nothing but the run's head: what every batch reads to check the lease (runs_running).
    ran['ingest: an empty batch'] = await api('/api/ingest', { run });
    const runsHeld = (await proxy.env.DB.prepare(`SELECT COUNT(*) AS n FROM runs`).first<{ n: number }>())!.n;
    assert.ok(runsHeld > 5 * RUN['ingest: an empty batch']!, `${runsHeld} runs: the lease checks would read more than they do if they read every run`);
    const again = [11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23];
    ran['ingest: homes seen again, two with a new price'] = await api('/api/ingest', { run,
      properties: again.map((i, k) => (k < 2 ? { ...home(i), price: home(i).price - 5_000 } : home(i))), listings: again.flatMap(ads) });
    ran['ingest: new homes and a pair'] = await api('/api/ingest', { run, properties: [home(HOMES), home(HOMES + 1)], listings: [...ads(HOMES), ...ads(HOMES + 1)],
      candidates: [{ a: id(11), b: id(HOMES), reason: 'same place', evidence: { distance_m: 12 } }] });
    // The run's verdicts step: its assessments, each checked against what is stored under its id (verdict_guard).
    ran['ingest: verdicts'] = await api('/api/ingest', { run, inputs: [INPUT],
      verdicts: [...again, HOMES, HOMES + 1].map((i) => verdict({ property_id: id(i), stage: 'assess', tier: tierOf(i), score: 50, why: 'again' })) });
    // Its final calls, each on the opportunity just stored: the dearer guard, a look at the home's verdicts.
    ran['ingest: final calls'] = await api('/api/ingest', { run,
      verdicts: [...again, HOMES, HOMES + 1].filter((i) => tierOf(i) === 'opportunity').map((i) => verdict({ property_id: id(i), stage: 'final', tier: 'opportunity', score: 50, why: 'again' })) });
    // The gone rule's batches: a run's counts of ads absent from their search, 48 a batch,
    // and ads their page said are gone, each with its event; the last ad of a home takes it along.
    const wrote: Record<string, number> = {};
    written();
    ran['ingest: counts of ads absent'] = await api('/api/ingest', { run,
      missed: Array.from({ length: 48 }, (_, k) => ({ key: `site-a:${100 + k}x0`, property_id: id(100 + k), missed_runs: 1 })) });
    wrote['ingest: counts of ads absent'] = written();
    const going = Array.from({ length: 24 }, (_, k) => 200 + k);
    ran['ingest: ads gone, with their events'] = await api('/api/ingest', { run,
      missed: going.map((i) => ({ key: `site-a:${i}x0`, property_id: id(i), missed_runs: 3, gone: 'missing' })),
      events: going.map((i) => ({ property_id: id(i), listing_key: `site-a:${i}x0`, at: run.started, kind: 'gone', old: null, new: 'missing' })) });
    wrote['ingest: ads gone, with their events'] = written();
    // The scheduled run's upkeep: a batch of each kind it
    // sends, at the size it sends them, read and written. Each has its own ceiling (UPKEEP).
    const sent = async (body: Record<string, unknown>, to = '/api/ingest') => {
      rows();
      written();
      const res = await worker.fetch(new Request(`https://house.test${to}`, { method: 'POST',
        headers: { authorization: 'Bearer tok', 'content-type': 'application/json' }, body: JSON.stringify({ run, ...body }) }), env, {} as never);
      assert.equal(res.status, 200, `${to}: ${await res.clone().text()}`);
      await res.text();
      return { read: rows(), written: written() };
    };
    const step = { outcome: 'ok', done: 3, asked: 40, left: 0, pairs: 1, line: 'asked 40: 3 stored, 36 not in the register, 1 unanswered; 1 pair for you to decide' };
    const keys = new Map(((await proxy.env.DB.prepare(`SELECT id, address_key FROM properties WHERE id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(Array.from({ length: 25 }, (_, k) => id(1_740 + k)))).all<{ id: string; address_key: string }>()).results).map((r) => [r.id, r.address_key]));
    const upkept: Record<string, { read: number; written: number }> = {};
    upkept['a step said'] = await sent({ run: { ...run, steps: { dedupe: step } } });
    upkept['merges, 4'] = await sent({ merges: Array.from({ length: 4 }, (_, k) => ({ from: id(1_771 + 2 * k), into: id(1_770 + 2 * k), rule: 'address' })) });
    upkept['pairs, 40'] = await sent({ candidates: Array.from({ length: 40 }, (_, k) => ({ a: id(1_302 + 3 * k), b: id(1_303 + 3 * k), reason: 'same register address' })) });
    upkept['register ids, 25'] = await sent({ register_ids: Array.from({ length: 25 }, (_, k) => ({ property_id: id(1_710 + k), address_id: `be-vl:${9_000_000 + k}` })) });
    upkept['register checks, 25'] = await sent({ register_checked: Array.from({ length: 25 }, (_, k) => ({ property_id: id(1_740 + k), address_key: keys.get(id(1_740 + k)) })) });
    // Homes whose address is written anew from their own ads: 20 a batch, each at a number of its own.
    upkept['addresses anew, 20'] = await sent({ readdressed: Array.from({ length: 20 }, (_, k) => ({ property_id: id(1_676 + k), postcode: '2800', street: 'Teststraat', number: String(1 + k), box: null, address_slot: 0 })) });
    // The pairs the run's rules now settle as two homes: a batch of
    // 50 of the questions above, then asked again, so the pages after read the stack as it was.
    const settling = (rule: string | null) => ({ settled: Array.from({ length: 50 }, (_, k) => ({ a: id(100 + 3 * k), b: id(101 + 3 * k), rule })) });
    upkept['settled pairs, 50'] = await sent(settling('energy use'));
    await sent(settling(null));
    // The prints of photos: a batch of 50, then the read of the
    // photos of 25 ads with 40 photos each, every one of them printed.
    upkept['prints, 50'] = await sent({ prints: Array.from({ length: 50 }, (_, k) => ({ url: `https://img.test/p/${k}.jpg`, print: k.toString(16).padStart(32, '0') })) });
    const printed = Array.from({ length: 25 }, (_, k) => `site-a:${1_500 + k}x0`);
    await proxy.env.DB.prepare(`UPDATE listings SET data = json_set(data, '$.photos', json(?1)) WHERE key IN (SELECT value FROM json_each(?2))`)
      .bind(JSON.stringify(Array.from({ length: 40 }, (_, n) => `https://img.test/p/${n}.jpg`)), JSON.stringify(printed)).run();
    ran['state photos'] = await api(`/api/state?kind=photos&${printed.map((k) => `key=${encodeURIComponent(k)}`).join('&')}`);
    upkept['places, 10'] = await sent({ places: Array.from({ length: 10 }, (_, k) => ({ property_id: id(1_600 + k), looked_up_at: Date.now() - 1_000,
      read_lat: home(1_600 + k).lat, read_lon: home(1_600 + k).lon, region: 'be-vl', precision: 'exact', noise_front: 'Lden6064',
      noise_source: 'Departement Omgeving, strategische geluidsbelastingskaart 2021, wegverkeer agglomeraties, Lden', flood_near: 0,
      flood_source: 'VMM, overstromingsgevoelige gebieden pluviaal 2023', error: null })) });
    ran['state sun'] = await api('/api/state?kind=sun&version=1');
    const sunny = (await proxy.env.DB.prepare(`SELECT id, address_key FROM properties WHERE address_key IS NOT NULL AND merged_into IS NULL AND id >= ? ORDER BY id LIMIT 10`)
      .bind(id(1_620)).all<{ id: string; address_key: string }>()).results;
    upkept['sun, 10'] = await sent({ contract: CONTRACT, run: run.id, rows: sunny.map((h) => ({ property_id: h.id, looked_up_at: Date.now() - 1_000, address_key: h.address_key, asked: null, ...FX.row, plan: FX.plan })) }, '/api/sun');
    upkept['sun, the scores looked over'] = await sent({ contract: CONTRACT, run: run.id, rows: [], rescore: true }, '/api/sun');
    // Every home with its sides and six photos, as after the backlog: those worth opening are handed to the reader of their rooms, and to the one of their sides, five a call.
    const its = `property_id, looked_up_at, version, address_key, asked, building, top, back, guessed, x, y, lat, lon, sides, plan`;
    await proxy.env.DB.prepare(`INSERT OR IGNORE INTO sun (${its}) SELECT p.id, ${its.slice(13).replace('address_key', 'p.address_key').replace(/(?<=, )(\w+)(?=,|$)/g, 's.$1')} FROM properties p JOIN sun s ON s.property_id = ?1 WHERE p.merged_into IS NULL AND p.address_key IS NOT NULL`).bind(sunny[0]!.id).run();
    await proxy.env.DB.prepare(`UPDATE listings SET data = json_set(data, '$.photos', json(?)) WHERE json_array_length(data, '$.photos') < 2`).bind(JSON.stringify(HOME.photos.map((p) => p.url))).run();
    rows();
    ran['state readings'] = await api(`/api/state?kind=readings&reader=${EDITION}&most=5`);
    const of = Date.now() - 2_000, looked = sunny.slice(0, 5).map((h) => h.id);
    upkept['readings, 5'] = await sent({ contract: CONTRACT, run: run.id, rows: looked.map((property_id) => homeRead(of, { property_id })) }, '/api/readings');
    await proxy.env.DB.prepare(`INSERT OR IGNORE INTO home_reads (property_id, read_at, reader, ads, at, reading) SELECT id, ?1, ?2, '{}', ?1, ?3 FROM properties WHERE merged_into IS NULL`).bind(of, EDITION, JSON.stringify(HOME)).run();
    rows();
    ran['state rooms'] = await api('/api/state?kind=rooms&version=1&reader=30c849b6b4f9&most=5');
    upkept['rooms, 5'] = await sent({ contract: CONTRACT, run: run.id, rows: looked.map((property_id) => sidesRead(Date.now() - 1_000, of, { property_id })) }, '/api/rooms');
    assert.ok(upkept['readings, 5']!.written >= 5 && upkept['rooms, 5']!.written >= 5, 'both were stored');
    await proxy.env.DB.prepare(`DELETE FROM sun WHERE property_id NOT IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(sunny.map((h) => h.id))).run();
    rows();
    ran['ingest: the end'] = await api('/api/ingest', { run: { ...run, finished: Date.now() } });
    rows();
    await worker.scheduled({ cron: '17 * * * *', scheduledTime: Date.now() } as never, env, {} as never);
    ran['the hourly job'] = rows();
    // Everything due went with the hourly job: a pass now has nothing to send, and the tidy nothing to tidy.
    await sendDue(env, Date.now(), ROOM);
    const passRead = rows();
    await tidyPushes(env, Date.now());
    const tidyRead = rows();
    if (process.env.SHOW_BUDGET) console.log(`${String(passRead).padStart(6)}  a pass with nothing due\n${String(tidyRead).padStart(6)}  the tidy with nothing to tidy`);
    assert.ok(passRead <= PUSHES_READ.pass, `a pass with nothing due read ${passRead} rows`);
    assert.ok(tidyRead <= PUSHES_READ.tidy, `the tidy with nothing to tidy read ${tidyRead} rows`);
    spent['Today, after the run'] = await read('/');
    // What he has read: a home opened over Today, from a push's own link, and his marks, after
    // the run, whose reads of his clicks they would add to.
    spent['a home\'s page: opened over Today'] = await read(`/?p=${TOP}`, { live: true });
    spent['a home\'s page: from a push\'s own link'] = await read(`/p/${id(18)}?via=push`);
    // Its rooms: the page, and a touch on a wall, whose answer is the home as it stands.
    spent['a home\'s page: its rooms'] = await read(`/p/${sunny[0]!.id}/rooms`);
    spent['a home\'s page: a wall touched'] = await read(`/p/${sunny[0]!.id}/rooms`, { form: { do: 'sides', of: `${sunny[0]!.id}@${of}`, at: String(Date.now()), room: 'r1', sides: keyOf(FX.row.sides[STREET]!) }, live: true });
    spent['a home\'s page: with its sun'] = await read(`/p/${sunny[0]!.id}`);
    // And the map of them, with a dot for every home of the database.
    await proxy.env.DB.prepare(`INSERT INTO sun (property_id, looked_up_at, version, building, x, y, lat, lon, sides, dots) SELECT id, 1, 1, 'b', 1, 1, 51.0365, 4.4686, '[]', ? FROM properties
      WHERE merged_into IS NULL AND id NOT IN (SELECT property_id FROM sun)`).bind('8'.repeat(45)).run();
    const dotted = (await proxy.env.DB.prepare(`SELECT COUNT(*) AS n FROM sun WHERE dots IS NOT NULL`).first<{ n: number }>())!.n;
    await proxy.env.DB.prepare(`UPDATE data_version SET sun = sun + 1 WHERE one = 1`).run();
    spent['The sun map: its dots made anew'] = await read('/all/map/sun');
    spent['The sun map: its dots'] = await read('/all/map/sun');
    spent['The sun map: one home'] = await read(`/all/map/sun?id=${sunny[0]!.id}`);
    spent['The sun map: the page, on the homes'] = await read('/all/map?zoom=13&at=51.02,4.47');
    spent['The sun map: the page'] = await read('/all/map?zoom=13&at=51.02,4.47&sun=now');
    spent['The sun map: the page, a home picked'] = await read(`/all/map?zoom=18&at=51.02,4.47&sun=now&tap=${sunny[0]!.id}`);
    // And the lists by it, with a score for every home: worked out anew once the run wrote hours of sun, then kept.
    await proxy.env.DB.batch([proxy.env.DB.prepare(`UPDATE sun SET score = abs(random()) % 101`), proxy.env.DB.prepare(`UPDATE data_version SET sun = sun + 1 WHERE one = 1`)]);
    for (const path of ['/all?sort=sun', '/all?min_sun=60&sort=sun', '/all/map?min_sun=60&sun=now']) {
      spent[`${path}, every home scored, the first view after a change`] = await read(path);
      spent[`${path}, every home scored`] = await read(path);
    }
    // What the next look at it costs after each room set by hand: its order and one page, not the counts beside it.
    const sorted = spent['/all?sort=sun, every home scored, the first view after a change']!;
    assert.ok(sorted <= 3.5 * dotted, `the sunniest of ${dotted} homes, worked out anew, read ${sorted} rows`);
    assert.ok(dotted > 1_500 && spent['The sun map: its dots made anew']! <= 2 * dotted + 25, `the dots of ${dotted} homes read ${spent['The sun map: its dots made anew']} rows`);
    assert.ok(spent['The sun map: its dots']! <= SUNMAP.dots, `the dots, asked for again, read ${spent['The sun map: its dots']} rows`);
    assert.ok(spent['The sun map: one home']! <= SUNMAP.one, `one home of the sun map read ${spent['The sun map: one home']} rows`);
    for (const what of ['The sun map: the page', 'The sun map: the page, a home picked']) {
      assert.ok(spent[what]! <= spent['The sun map: the page, on the homes']! + SUNMAP.more, `${what} read ${spent[what]} rows, ${spent['The sun map: the page, on the homes']} on the homes`);
    }
    assert.ok(spent['a home\'s page: its rooms']! <= PANE.page, `the page of rooms read ${spent['a home\'s page: its rooms']} rows`);
    assert.ok(spent['a home\'s page: a wall touched']! <= PANE.touch, `a touch on a wall read ${spent['a home\'s page: a wall touched']} rows`);
    spent['a home\'s page: Mark as unread, and its answer'] = await read(`/p/${TOP}/read`, { form: { to: 'unread', back: `/?p=${TOP}`, home: TOP }, live: true });
    spent['a home\'s page: Mark as read, and its answer'] = await read(`/p/${TOP}/read`, { form: { to: 'read', back: '/', home: TOP }, live: true });
    spent['Today, after his marks'] = await read('/');
    // Health: the last 14 runs, a row for each source a run read, as his scheduled runs
    // send them, five sources a run. Last of all, so that its runs move no number above.
    for (let k = 0; k < 13; k++) {
      const at = Date.now() - (13 - k) * 3_600_000;
      await api('/api/ingest', { run: { id: `r_health${k}`, kind: 'normal', started: at, finished: at + 60_000 },
        health: ['site-a', 'site-b', 'site-c', 'site-d', 'site-e'].map((source) => ({ source, requests: 4, results: 40, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' })) });
    }
    await proxy.env.DB.prepare(`UPDATE data_version SET data = data + 1 WHERE one = 1`).run();
    spent['Health, the first view after a change'] = await read('/health');
    spent['Health'] = await read('/health');
    // The owner's page of house hunts and people, with as many hunts as the site
    // takes: six more, someone in each for them, beside his and Mom & Dad's.
    for (let k = 1; k <= 6; k++) {
      await proxy.env.DB.batch([
        proxy.env.DB.prepare(`INSERT INTO people (id, email, name, owner, created) VALUES (?, ?, ?, 0, 1)`).bind(`u_p${k}00000000`, `p${k}@example.com`, `P${k}`),
        proxy.env.DB.prepare(`INSERT INTO hunts (id, name, made_by, made_at) VALUES (?, ?, ?, ?)`).bind(`h_h${k}00000000`, `Hunt ${k}`, OWNER, Date.now() + k),
        proxy.env.DB.prepare(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES (?, ?, 1, ?, 1)`).bind(`h_h${k}00000000`, `u_p${k}00000000`, OWNER),
      ]);
    }
    await read('/hunts');
    calls();
    spent['House hunts and people, 8 hunts'] = await read('/hunts');
    const huntsCalls = calls();
    // Its own statements, held at 150 rows over what The search reads, which draws the same rail (Health's line, his taste,
    // the guidance waiting, the pairs and Unread: about 220 of its rows) with reads of a few rows of its own.
    await read('/search');
    spent['The search'] = await read('/search');
    spent['The homes The search counts'] = await read('/search/homes');
    assert.ok(spent['The search']! <= SEARCH.page, `The search read ${spent['The search']} rows`);
    assert.ok(spent['The homes The search counts']! <= SEARCH.homes, `its homes read ${spent['The homes The search counts']} rows, kept`);
    // The owner's Settings: its guidance line says the hunt's own number for a
    // version (store.ts versionsOf), read with the rest.
    await read('/settings');
    spent['Settings'] = await read('/settings');
    // Last, so that what is measured above is measured on the database it was set
    // on: Mom overrules him on 20 homes, and he undoes 300 answers of his own (overruled, above).
    // UNREAD on its own, before and after, for him and for Mom, whom nobody overruled: what it
    // reads more for her is the overrules' index alone. Then his Today, and his marks again, which work
    // Unread out anew with 170 homes unread: his 150 alerts and the 20 homes Mom changed.
    const unreadAlone = async (person: string) => {
      rows();
      const now = Date.now();
      await db.prepare(UNREAD).bind(Math.floor((now - 30 * 86_400_000) / 86_400_000) * 86_400_000, now - STAYS, person, OWNER_HUNT).all();
      return rows();
    };
    const unreadBefore = { his: await unreadAlone(OWNER), hers: await unreadAlone(MOM) };
    await overruled(proxy.env.DB, Date.now());
    const unreadAfter = { his: await unreadAlone(OWNER), hers: await unreadAlone(MOM) };
    spent['Today, after he was overruled, the first view'] = await read('/');
    spent['Today, after he was overruled'] = await read('/');
    const marked: Record<string, number> = {};
    marked['Mark as unread, and its answer'] = await read(`/p/${TOP}/read`, { form: { to: 'unread', back: `/?p=${TOP}`, home: TOP }, live: true });
    marked['Mark as read, and its answer'] = await read(`/p/${TOP}/read`, { form: { to: 'read', back: '/', home: TOP }, live: true });
    // His Mark all read, last of all: what is above it reads Unread with his alerts, and Mom's changes, unread.
    spent['a home\'s page: Mark all read, and its answer'] = await read('/read-all', { form: { through: String(Date.now()), back: '/' }, live: true });
    // After all of that, on the database it was set on: a month of news at the rate of a site in use
    // and Mom & Dad's alerts, so a recompute costs here what it costs live; then the owner helping in
    // Mom & Dad's too. Every page of theirs reads both hunts' marks (store.ts huntsMarks), each kept.
    await aMonthOfNews(proxy.env.DB, Date.now());
    const two: Record<string, number> = {};
    await read('/');
    two['Today, in one hunt'] = await read('/');
    // A home's page, in one hunt, against which the page in two is held.
    await read(`/p/${id(10)}`);
    two['a home\'s page, in one hunt'] = await read(`/p/${id(10)}`);
    // A tap's reply, its panel naming both sides, in one hunt and then in two.
    two['a tap\'s reply, in one hunt'] = await read(`/p/${id(41)}/react`, { form: { thumb: '1', home: id(41), hunt: OWNER_HUNT, was: '' }, live: true });
    await proxy.env.DB.prepare(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES (?, ?, 0, ?, ?)`).bind(DADS, OWNER, OWNER, Date.now()).run();
    await read('/');
    two['Today, in two hunts'] = await read('/');
    // The switch: who he is, and the hunt last chosen, written; then back to his own.
    rows();
    await tap('/switch', { hunt: DADS, back: '/', where: 'tab' }, OWNER);
    two['the switch'] = rows();
    await tap('/switch', { hunt: OWNER_HUNT, back: '/', where: 'tab' }, OWNER);
    await read(`/p/${id(10)}`);
    statements();
    two['a home\'s page, in two hunts'] = await read(`/p/${id(10)}`);
    const unreadRan = statements().filter((sql) => /\bnews AS \(/.test(sql)).length;
    two['a home\'s page, in two hunts, its c on it'] = await read(`/p/${id(10)}?c=${OWNER_HUNT}`);
    // Mom & Dad's panel, the owner's hunt shown.
    two['a home\'s page, in two hunts, the other hunt\'s c'] = await read(`/p/${id(10)}?c=${DADS}`);
    // Dad answers in Mom & Dad's: the owner's marks there are worked out again on their next page, and
    // only there. What that costs on its own is measured first, as the site works them out for one hunt
    // (store.ts unreadMarks): the read of what is kept, UNREAD and NEWEST, and keeping what they say.
    // Then they are kept under a version no read matches, so the page after works them out as it would.
    await tap(`/p/${id(39)}/react`, { thumb: '1', hunt: DADS, was: '', home: id(39) }, DAD);
    rows();
    await unreadMarks(env, { person: OWNER, hunt: DADS }, Date.now());
    two['Mom & Dad\'s UNREAD and NEWEST, on their own'] = rows();
    await keep(proxy.env.DB, marksKey(DADS, OWNER), 'measured alone', { rows: [], latest: null }, Date.now());
    statements();
    two['Today, in two hunts, after an answer in the other'] = await read('/');
    // When Mom & Dad's newest news came is drawn by their own Today alone.
    const newestThere = statements().filter((sql) => sql === NEWEST).length;
    // The owner in five hunts, three more of one person each. Each new hunt's marks are
    // worked out on the first page and kept; then Today carries the rail's five rows, read with their
    // crews (crew.ts crewsOf), and the switch page lists them.
    const five: Record<string, number> = {};
    two['Today, in two hunts, steady'] = await read('/');
    // With a home open beside the list, Today and All homes read the crews once, every
    // hunt's in one statement (crew.ts crewsOf), which the list's crew, the strip and the panel take theirs from.
    const crewReads = () => statements().filter((sql) => /FROM json_each\(\?1\) j JOIN hunts h|FROM hunts h LEFT JOIN members m/.test(sql)).length;
    const crewsOnce: Record<string, number> = {};
    for (const at of [`/?p=${id(10)}`, `/all?p=${id(10)}`]) {
      await read(at);
      statements();
      two[`${at}, in two hunts`] = await read(at);
      crewsOnce[at] = crewReads();
    }
    // A home's page, the first view after a change in Mom & Dad's hunt. Its strip says their news this
    // visit read, from their marks as huntsMarks works them out again, and reads nothing of its own for it.
    await tap(`/p/${id(38)}/react`, { thumb: '1', hunt: DADS, was: '', home: id(38) }, DAD);
    two['a home\'s page, in two hunts, after an answer in the other'] = await read(`/p/${id(10)}`);
    // A tap's reply in two hunts, after Today's measures: it moves the owner's own hunt, whose marks the
    // first page below works out again.
    two['a tap\'s reply, in two hunts'] = await read(`/p/${id(43)}/react`, { form: { thumb: '1', home: id(43), hunt: OWNER_HUNT, was: '' }, live: true });
    // Mom & Dad's own settings and a save there; then Dad renames it, which moves no version
    // (a rename has no trigger on hunts), and the owner reads the card on its Today and Settings, then OK.
    await read(`/settings/hunt/${DADS}`);
    two['a hunt\'s own settings'] = await read(`/settings/hunt/${DADS}`);
    // Its rail, the owner's own hunt shown, as railState reads it alone: Health, Same home?, the taste count, the marks.
    const owner2 = (await whoIs(env, OWNER))!;
    rows();
    await railState(env, owner2, Date.now());
    two['the rail alone, the owner\'s hunt shown'] = rows();
    rows();
    await tap(`/settings/hunt/${DADS}`, { do: 'for', for: 'help', hunt: DADS }, OWNER);
    two['a hunt\'s own settings, a save'] = rows();
    for (const at of ['/', '/settings']) {
      await read(`${at}?c=${DADS}`);
      two[`${at}, Mom & Dad's, nothing to tell`] = await read(`${at}?c=${DADS}`);
    }
    await proxy.env.DB.prepare(`UPDATE hunts SET name = 'M & D', renamed_by = ?1 WHERE id = ?2`).bind(DAD, DADS).run();
    for (const at of ['/', '/settings']) two[`${at}, Mom & Dad's, a rename to tell`] = await read(`${at}?c=${DADS}`);
    rows();
    await tap(`/settings/hunt/${DADS}/renamed`, { name: 'M & D', back: '/', hunt: DADS }, OWNER);
    two['OK on a rename'] = rows();
    // A switch of Pushes in Settings, off and then on again: whoIs and setPushes alone.
    rows(); calls();
    await tap('/settings/pushes', { hunt: DADS, on: '0' }, OWNER);
    two['a pushes switch'] = rows();
    const switchCalls = calls();
    await tap('/settings/pushes', { hunt: DADS, on: '1' }, OWNER);
    rows(); calls();
    for (const k of [1, 2, 3]) {
      const [person, hunt, at] = [`u_more00000${k}`, `h_more00000${k}`, Date.now()];
      await proxy.env.DB.batch([
        proxy.env.DB.prepare(`INSERT INTO people (id, email, name, owner, created) VALUES (?, ?, ?, 0, ?)`).bind(person, `more${k}@example.com`, `More ${k}`, at),
        proxy.env.DB.prepare(`INSERT INTO hunts (id, name, made_by, made_at) VALUES (?, ?, ?, ?)`).bind(hunt, `More ${k}`, OWNER, at),
        proxy.env.DB.prepare(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES (?1, ?2, 1, ?3, ?4), (?1, ?3, 0, ?3, ?4 + 1)`).bind(hunt, person, OWNER, at),
      ]);
    }
    await read('/');
    five['Today, in five hunts'] = await read('/');
    five['the switch page, in five hunts'] = await read('/switch?back=%2F');
    // The rail alone, as every page of the owner's draws it beside its own (Health, the taste count, Same
    // home?'s pairs), with the hunts' marks and crews given: what the switch page reads besides is its own.
    const who = (await whoIs(env, OWNER))!;
    const known = { marks: await huntsMarks(env, who, Date.now()), crews: crewsOf(env, who.hunts.map((m) => m.hunt)) };
    await known.crews;
    rows();
    await railState(env, who, Date.now(), known);
    five['the rail alone'] = rows();
    // A home's extras ask its hunt's search with their other reads, in the same call (store.ts
    // currentScope, pages/property.ts extrasFor), so a page of a home reads what the search reads on its own more,
    // and no call more (budget.test.ts). Asked with a dozen versions behind the one in force.
    for (let k = 0; k < 12; k++) {
      await proxy.env.DB.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`)
        .bind(Date.now() + k, JSON.stringify({ types: ['house'], postcodes: ['2800'], price_min: null, price_max: 400_000 + k, bedrooms_min: null }), OWNER_HUNT, OWNER).run();
    }
    rows();
    await currentScope(env, OWNER_HUNT);
    five['the search, on its own'] = rows();
    // The search's line (store.ts scopeUsed) reads the runs newest first, and each one's row of
    // run_hunts by its key, to the first that names the hunt's search; nothing for a hunt with no search. Twenty-five
    // runs that collected, the owner's search named by the oldest three alone: the most it reads, the last twenty, and
    // the runs this test's own calls began, which collected nothing (163 rows).
    for (let k = 0; k < 25; k++) {
      const run = `r_line${String(k).padStart(2, '0')}`;
      await proxy.env.DB.batch([
        proxy.env.DB.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).bind(run, 1_000 + k * 3_600_000, 61_000 + k * 3_600_000),
        proxy.env.DB.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome) VALUES (?, 'site-a', 3, 9, 0, 0, 'ok')`).bind(run),
        proxy.env.DB.prepare(`INSERT INTO run_hunts (run_id, hunt_id, scope_version) VALUES (?, ?, ?)`).bind(run, OWNER_HUNT, k < 3 ? 1 : null),
      ]);
    }
    rows();
    assert.equal(await scopeUsed(env, OWNER_HUNT), null, 'named by none of the last twenty');
    five['the search line, the last twenty runs'] = rows();
    assert.equal(await scopeUsed(env, DADS), null);
    five['the search line, a hunt with no search'] = rows();
    // The homes The search counts, worked out on the first view after a change (one row a home in the hunt's area and one
    // a verdict), then kept; and the run's reports of two runs a day, a fortnight of them, of which the pace reads the last
    // 7 days by its index.
    for (let k = 0; k < 28; k++) {
      const run = `r_pace${String(k).padStart(2, '0')}`, at = Date.now() - (k + 0.5) * 43_200_000;
      await proxy.env.DB.batch([
        proxy.env.DB.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).bind(run, at - 3_600_000, at),
        proxy.env.DB.prepare(`INSERT INTO run_reports (run_id, hunt_id, judged, new, waiting, unchecked, places_version, only, at) VALUES (?1, ?2, 80, 20, 300, 0, 1, 0, ?3), (?1, ?4, 20, 5, 40, 0, 1, 0, ?3)`)
          .bind(run, OWNER_HUNT, at, DADS),
      ]);
    }
    const hisSearch = (await whoIs(env, OWNER))!.hunts.find((m) => m.hunt === OWNER_HUNT)!.search;
    await proxy.env.DB.prepare(`UPDATE data_version SET data = data + 1 WHERE one = 1`).run();
    rows();
    await searchHomes(env, OWNER_HUNT, hisSearch);
    spent['The search\'s homes, the first view after a change'] = rows();
    await searchHomes(env, OWNER_HUNT, hisSearch);
    spent['The search\'s homes'] = rows();
    await paceOf(env, [OWNER_HUNT, DADS], Date.now());
    spent['The search\'s pace'] = rows();
    // Last as it changes his hunt's places: Mom's page of a home with 8 places of 8 locations
    // each, all moved since its verdict read them, in one Save, and the home within every limit: How far's eight rows,
    // its eight lines, and the move's row, read by key in the page's one call. Against her page read just before
    // it: by now his hunt is untaught again (calibrated_at), so the page counts its answers, as Today does (store.ts
    // tasteFacts), which her page measured above, taught, did not.
    await read(`/p/${TOP}`, { person: MOM });
    spent['a member\'s page of a home, before 8 places of 8'] = await read(`/p/${TOP}`, { person: MOM });
    const eight = Array.from({ length: 8 }, (_, k) => ({ id: `pl_place${String.fromCharCode(97 + k)}`, name: `Place ${k + 1}`, limitKm: 40 + k, added: k + 1,
      movedIn: 2, points: Array.from({ length: 8 }, (_, j) => PUBLIC[(k + j) % PUBLIC.length]!) }));
    await proxy.env.DB.batch([
      proxy.env.DB.prepare(`UPDATE hunts SET places = ?, places_version = 2 WHERE id = ?`).bind(JSON.stringify(eight), OWNER_HUNT),
      proxy.env.DB.prepare(`INSERT INTO place_changes (hunt_id, version, by, at, what, left_search, came_in) VALUES (?, 2, ?, ?, ?, 0, 0)`)
        .bind(OWNER_HUNT, OWNER, Date.now(), JSON.stringify(eight.map((p) => ({ kind: 'moved', place: p.id })))),
      proxy.env.DB.prepare(`UPDATE verdicts SET places = ? WHERE hunt_id = ? AND property_id = ? AND current = 1`)
        .bind(JSON.stringify(eight.map((p) => ({ id: p.id, km: 0 }))), OWNER_HUNT, TOP),
    ]);
    await read(`/p/${TOP}`, { person: MOM });
    spent['a member\'s page of a home, 8 places of 8'] = await read(`/p/${TOP}`, { person: MOM });
    const eightPage = await (await worker.fetch(new Request(`https://house.test/p/${TOP}`, { headers: { cookie: cookies[MOM]! } }), env, {} as never)).text();
    assert.equal((eightPage.match(/<p class="moved">/g) ?? []).length, 1, 'its lines, drawn: the home is within every limit, so its verdict stands');
    assert.equal((/<section class="hf"[^]*?<\/section>/.exec(eightPage)?.[0].match(/<li/g) ?? []).length, 8, 'How far\'s eight rows, drawn');
    t.diagnostic(JSON.stringify({ spent, ran, wrote, upkept, pass, huntsCalls, unreadBefore, unreadAfter, marked, preview, two, five }));
    // Three hunts more: their crews (crew.ts crewsOf, about 9 rows a hunt as D1 counts a key's index row and
    // its table row both: 44 for five), their kept marks (4 rows each) and whoIs's two rows a hunt; and
    // what each hunt holds of the home drawn beside Today (pages/strip.ts huntsOfHome, about 6
    // rows a hunt: its receipt names both sides), 18 for three.
    assert.ok(five['Today, in five hunts']! <= two['Today, in two hunts, steady']! + 90,
      `Today with the rail's five rows read ${five['Today, in five hunts']} rows, ${two['Today, in two hunts, steady']} with two hunts' button`);
    assert.ok(five['the search, on its own']! <= 5, `a hunt's search, asked with a home's extras, read ${five['the search, on its own']} rows`);
    assert.ok(five['the search line, the last twenty runs']! <= 200, `the search's line read ${five['the search line, the last twenty runs']} rows`);
    assert.equal(five['the search line, a hunt with no search'], 0, 'a hunt with no search reads nothing');
    assert.ok(five['the switch page, in five hunts']! <= five['the rail alone']! + 200,
      `the switch page read ${five['the switch page, in five hunts']} rows, its rail alone ${five['the rail alone']}`);
    assert.ok(two['Today, in two hunts']! <= two['Today, in one hunt']! + TWO_HUNTS + HOLDS_OF_TWO,
      `Today in two hunts read ${two['Today, in two hunts']} rows, ${two['Today, in one hunt']} in one: the other hunt's marks were not kept`);
    assert.equal(unreadRan, 0, 'a home\'s page with nothing changed works no Unread out');
    assert.ok(two['the switch']! <= 10, `the switch read ${two['the switch']} rows`);
    // The card is drawn from whoIs's one statement, which reads the renamer's name, by key,
    // only while a rename is to tell: their people row and their members row.
    // The page's own reads, its crew and whoIs, at most 50 beside the rail every Settings page draws.
    assert.ok(two['a hunt\'s own settings']! <= two['the rail alone, the owner\'s hunt shown']! + 50,
      `a hunt's own settings read ${two['a hunt\'s own settings']} rows, its rail alone ${two['the rail alone, the owner\'s hunt shown']}`);
    assert.ok(two['a hunt\'s own settings, a save']! <= 20, `a save there read ${two['a hunt\'s own settings, a save']} rows`);
    assert.ok(two['OK on a rename']! <= 10 + RENAMER + 2 * SEARCH_ROWS, `OK on a rename read ${two['OK on a rename']} rows`);   // the owner, in two hunts
    // The ceiling for a switch: 10 rows in 2 calls (whoIs, then the switch's one batch), and, as for OK on a rename,
    // the search row whoIs reads for each hunt (11 measured, the owner in two hunts). Settings reads
    // no row more for its group: pages/pushes.ts pushesGroup draws from whoIs and the devices Settings has read.
    assert.ok(two['a pushes switch']! <= 10 + 2 * SEARCH_ROWS, `a pushes switch read ${two['a pushes switch']} rows`);
    assert.ok(switchCalls <= 2, `a pushes switch made ${switchCalls} calls`);
    for (const at of ['/', '/settings']) {
      assert.ok(two[`${at}, Mom & Dad's, a rename to tell`]! <= two[`${at}, Mom & Dad's, nothing to tell`]! + RENAMER,
        `${at} with a rename to tell read ${two[`${at}, Mom & Dad's, a rename to tell`]} rows, ${two[`${at}, Mom & Dad's, nothing to tell`]} without`);
    }
    assert.ok(two['a home\'s page, in two hunts']! <= PAGES.home, `a home's page in two hunts read ${two['a home\'s page, in two hunts']} rows`);
    // In two hunts, what each holds of the home (pages/strip.ts huntsOfHome) and the other
    // hunt's marks, kept, cost at most 40 rows over the page in one, a bare link or with its c.
    // That, and the strip's 10 more: every hunt's crew, in one statement.
    for (const what of ['a home\'s page, in two hunts', 'a home\'s page, in two hunts, its c on it', 'a home\'s page, in two hunts, the other hunt\'s c']) {
      assert.ok(two[what]! <= two['a home\'s page, in one hunt']! + 50, `${what} read ${two[what]} rows, ${two['a home\'s page, in one hunt']} in one hunt`);
    }
    // The first view after a change in Mom & Dad's: that, and their UNREAD and NEWEST, measured alone.
    const after = two['a home\'s page, in two hunts, after an answer in the other']!, alone = two['Mom & Dad\'s UNREAD and NEWEST, on their own']!;
    assert.ok(after <= two['a home\'s page, in one hunt']! + 50 + alone, `a home's page after an answer in Mom & Dad's read ${after} rows; ${two['a home\'s page, in one hunt']} in one hunt, ${alone} theirs alone`);
    assert.ok(two['a tap\'s reply, in two hunts']! <= two['a tap\'s reply, in one hunt']! + 40,
      `a tap's reply in two hunts read ${two['a tap\'s reply, in two hunts']} rows, ${two['a tap\'s reply, in one hunt']} in one hunt`);
    assert.equal(newestThere, 0, 'his own hunt\'s Today works Mom & Dad\'s marks out without when their newest came');
    assert.deepEqual(crewsOnce, { [`/?p=${id(10)}`]: 1, [`/all?p=${id(10)}`]: 1 }, 'the crews, read once with a home open');
    assert.ok(two['Today, in two hunts, after an answer in the other']! <= two['Today, in two hunts']! + two['Mom & Dad\'s UNREAD and NEWEST, on their own']!,
      `Today in two hunts after an answer in the other read ${two['Today, in two hunts, after an answer in the other']} rows: ${two['Today, in two hunts']} steady, and ${
        two['Mom & Dad\'s UNREAD and NEWEST, on their own']} for Mom & Dad's UNREAD and NEWEST on their own`);
    assert.ok(preview.rows <= 6 && preview.calls <= 2, `a home's preview read ${preview.rows} rows in ${preview.calls} calls`);
    assert.ok(unreadAfter.hers <= unreadBefore.hers + OVERRULE_READ * OVERRULED.length,
      `UNREAD for Mom read ${unreadAfter.hers} rows with ${OVERRULED.length} overrules of his and ${OWN_UNDOS} undos of his own, ${unreadBefore.hers} before them`);
    assert.ok(unreadAfter.his <= unreadBefore.his + OVERRULED_HOME * OVERRULED.length,
      `UNREAD for him read ${unreadAfter.his} rows with ${OVERRULED.length} overrules of his, ${unreadBefore.his} before them`);
    for (const [what, n] of Object.entries(marked)) {
      const before = spent[`a home's page: ${what}`]!;
      assert.ok(n <= before + MARK_PER_OVERRULE * OVERRULED.length, `${what}, after he was overruled ${OVERRULED.length} times, read ${n} rows, ${before} before`);
    }
    assert.ok(spent['Today, after he was overruled']! <= PAGES.today, `Today, after he was overruled, read ${spent['Today, after he was overruled']} rows`);
    assert.ok(spent['Today, after he was overruled, the first view']! <= AFTER_A_CHANGE,
      `Today, the first view after he was overruled, read ${spent['Today, after he was overruled, the first view']} rows`);
    assert.ok(spent['The search\'s homes']! + spent['The search\'s pace']! <= SEARCH.page,
      `the search's homes, kept, read ${spent['The search\'s homes']} rows, and its pace ${spent['The search\'s pace']}`);
    assert.ok(spent['The search\'s homes, the first view after a change']! <= HOMES + JUDGED + 100,
      `the search's homes, worked out, read ${spent['The search\'s homes, the first view after a change']} rows: ${HOMES} homes, ${JUDGED} verdicts`);
    const own = spent['House hunts and people, 8 hunts']! - spent['The search']!;
    assert.ok(spent['Settings']! <= SETTINGS, `Settings read ${spent['Settings']} rows`);
    assert.ok(own <= 150 && huntsCalls <= 4, `House hunts and people read ${spent['House hunts and people, 8 hunts']} rows (${own} more than The search) in ${huntsCalls} calls`);
    assert.ok(pass <= IDENTITY_PASS, `the identity pass read ${pass} rows, with no home waiting`);
    for (const [what, n] of Object.entries(upkept)) {
      assert.ok(n.read <= UPKEEP[what]!.read && n.written <= UPKEEP[what]!.written, `upkeep: ${what} read ${n.read} rows and wrote ${n.written}`);
    }
    assert.deepEqual(Object.keys(upkept).filter((k) => UPKEEP[k] === undefined), [], 'every batch of the upkeep has its ceiling');
    assert.ok(spent['Today']! <= PAGES.today, `Today read ${spent['Today']} rows`);
    assert.ok(spent['Today in a hunt with nothing judged, the first view']! <= 500,
      `Today in a hunt with nothing judged, its first view, read ${spent['Today in a hunt with nothing judged, the first view']} rows`);
    assert.ok(spent['Today, after an answer in another hunt']! <= spent['Today']! + 5,
      `Today after an answer in another hunt read ${spent['Today, after an answer in another hunt']} rows, ${spent['Today']} steady: what he keeps was worked out again`);
    assert.ok(spent['Today, a member\'s']! <= MEMBER.today, `a member's Today read ${spent['Today, a member\'s']} rows`);
    // The card reads the Save by its index, and its saver's name by key, as a rename's card
    // does; OK writes her own row alone.
    assert.ok(spent['Today, a member\'s, a change of places to tell']! <= spent['Today, a member\'s']! + TOLD,
      `a member's Today with a change of places to tell read ${spent['Today, a member\'s, a change of places to tell']} rows, ${spent['Today, a member\'s']} without`);
    assert.ok(spent['OK on a change of places']! <= 8 + TOLD, `OK on a change of places read ${spent['OK on a change of places']} rows`);
    // Told, her Today reads what it read before, and the Save's row, which the home beside the list reads for its line
    // (property.ts placeChanged: "Not in your search since …").
    assert.ok(spent['Today, a member\'s, told']! <= spent['Today, a member\'s']! + 1, `a member's Today, told, read ${spent['Today, a member\'s, told']} rows`);
    assert.ok(spent['a member\'s page of a home']! <= MEMBER.home, `a member's page of a home read ${spent['a member\'s page of a home']} rows`);
    const places8 = spent['a member\'s page of a home, 8 places of 8']! - spent['a member\'s page of a home, before 8 places of 8']!;
    assert.ok(places8 <= PLACES_PAGE && spent['a member\'s page of a home']! + places8 <= MEMBER.home,
      `a member's page of a home read ${places8} rows more with 8 places of 8, ${spent['a member\'s page of a home']} without`);
    assert.ok(spent['Today, after his marks']! <= PAGES.today, `Today after his marks read ${spent['Today, after his marks']} rows`);
    for (const [what, n] of Object.entries(spent)) if (what.startsWith('a home\'s page')) assert.ok(n <= PAGES.home, `${what} read ${n} rows`);
    assert.ok(spent['Same home?: the next pair']! <= PAGES.pair, `the next pair read ${spent['Same home?: the next pair']} rows`);
    assert.ok(spent['How the judges do']! <= PAGES.judges, `How the judges do read ${spent['How the judges do']} rows`);
    assert.ok(spent['Health']! <= PAGES.health, `Health read ${spent['Health']} rows`);
    assert.ok(spent['Health, the first view after a change']! <= AFTER_A_CHANGE, `Health, the first view after a change, read ${spent['Health, the first view after a change']} rows`);
    for (const [what, n] of Object.entries(spent)) {
      if (!what.startsWith('/all')) continue;
      assert.ok(n <= (what.endsWith('after a change') ? AFTER_A_CHANGE : PAGES.today), `${what} read ${n} rows`);
    }
    for (const what of ['All homes', 'All homes, a home open', 'All homes, a sort chosen beside an open home', 'All homes, the next hundred beside an open home', 'Teach it your taste',
      'The Map tab', 'The Map tab, a filter chosen in place']) {
      assert.ok(spent[what]! <= (what === 'Teach it your taste' ? PAGES.taste : PAGES.today), `${what} read ${spent[what]} rows`);
      assert.ok(spent[`${what}, the first view after a change`]! <= AFTER_A_CHANGE, `${what}, the first view after a change, read ${spent[`${what}, the first view after a change`]} rows`);
    }
    assert.ok(spent['How the judges do, the first view after an answer']! <= AFTER_A_CHANGE, `How the judges do after an answer read ${spent['How the judges do, the first view after an answer']} rows`);
    assert.ok(spent['Today, the first view after a change']! <= AFTER_A_CHANGE, `the first view of Today after a change read ${spent['Today, the first view after a change']} rows`);
    assert.ok(spent['Today, after the run']! <= AFTER_A_CHANGE, `Today after the run read ${spent['Today, after the run']} rows`);
    if (process.env.SHOW_BUDGET) console.log(Object.entries(ran).map(([what, n]) => `${String(n).padStart(6)}  ${what}`).join("\n"));
    for (const [what, n] of Object.entries(ran)) if (RUN[what] !== undefined) assert.ok(n <= RUN[what]!, `${what} read ${n} rows, ${RUN[what]} before`);
    assert.deepEqual(Object.keys(ran).filter((k) => RUN[k] === undefined), [], 'every route of the run has its number from before');
    for (const [what, n] of Object.entries(wrote)) assert.ok(n <= WRITES[what]!, `${what} wrote ${n} rows, ${WRITES[what]} measured`);
    assert.deepEqual(Object.keys(wrote).sort(), Object.keys(WRITES).sort());
  } finally {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Unread reads its hunt\'s own pushes, in D1\'s own count', { timeout: 60_000 }, async () => {
  // Mom & Dad's Unread reads its own two alerts by pushes_hunt_at,
  // not the 150 of the owner's hunt beside them.
  const raw = newDatabase();
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: DADS, name: 'Mom & Dad', members: [[DAD, true, 1], [OWNER, false, 2]] });
  const now = Date.now();
  raw.exec(`INSERT INTO properties (id, postcode, price, status, first_seen, last_seen) VALUES ${Array.from({ length: ALERTED + 2 }, (_, i) => `('${id(i)}', '2800', 300000, 'for_sale', ${now - 86_400_000}, ${now})`).join(', ')}`);
  const pushed = (hunt: string, i: number) => `('${hunt}', 'opportunity', '${id(i)}', ${now - (i + 1) * 3_600_000}, ${now - (i + 1) * 3_600_000}, 'Opportunity', 'pushed', '/p/${id(i)}')`;
  raw.exec(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click) VALUES ${[
    ...Array.from({ length: ALERTED }, (_, i) => pushed(OWNER_HUNT, i)), pushed(DADS, ALERTED), pushed(DADS, ALERTED + 1)].join(', ')}`);
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const dir = mkdtempSync(join(tmpdir(), 'house-rows-'));
  writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({ name: 'rows', compatibility_date: '2026-09-01',
    d1_databases: [{ binding: 'DB', database_name: 'rows', database_id: 'rows' }] }));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: join(dir, 'wrangler.json'), persist: false, envFiles: [], remoteBindings: false });
  try {
    await copied(raw, proxy.env.DB);
    const { db, rows } = counting(proxy.env.DB);
    const unread = async (hunt: string) => {
      rows();
      const back = Math.floor((now - 30 * 86_400_000) / 86_400_000) * 86_400_000;
      const res = await db.prepare(UNREAD).bind(back, now - STAYS, OWNER, hunt).all<{ id: string }>();
      return { rows: rows(), homes: res.results.length };
    };
    const theirs = await unread(DADS);
    const his = await unread(OWNER_HUNT);
    assert.equal(theirs.homes, 2, 'Mom & Dad\'s two alerts, unread');
    assert.equal(his.homes, ALERTED, 'and the owner\'s, in the owner\'s hunt');
    assert.ok(theirs.rows < 40, `Mom & Dad's UNREAD read ${theirs.rows} rows beside ${ALERTED} alerts of another hunt`);
  } finally {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the claim read reads every taught hunt at its own floor, no more than each alone, in D1\'s own count', { timeout: 60_000 }, async () => {
  // One statement for every hunt whose taste is taught, each hunt's homes read by its verdicts' index
  // from its own floor up. With two taught it reads no more than the two read each alone, and 5 more: the hunts.
  // 1,800 homes judged in each hunt, a final call on every ninth, scores spread over the top of the scale
  // (70 to 87 for the opportunities), and half of what each hunt would tell already claimed.
  const raw = newDatabase();
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: DADS, name: 'Mom & Dad', members: [[DAD, true, 1], [OWNER, false, 2]] });
  const now = Date.now();
  const N = 1_800;
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', ${now - 86_400_000}, ${now - 86_400_000}, 'done')`);
  raw.prepare(`INSERT INTO inputs (hash, json, at) VALUES (?, ?, ?)`).run(INPUT.hash, INPUT.json, now);
  raw.exec(`INSERT INTO properties (id, postcode, price, status, first_seen, last_seen) VALUES ${Array.from({ length: N }, (_, i) => `('${id(i)}', '2800', 300000, 'for_sale', ${now - 86_400_000}, ${now})`).join(', ')}`);
  for (const [hunt, shift] of [[OWNER_HUNT, 0], [DADS, 4]] as const) {
    const scored = (i: number) => (i % 9 === 0 ? 70 + ((i / 9 + shift) % 18) : 50 + (i % 20));
    raw.exec(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models) VALUES ${Array.from({ length: N }, (_, i) =>
      `('${id(i)}:${hunt}', '${hunt}', '${id(i)}', 'r_1', ${now - 3_600_000}, '${i % 9 === 0 ? 'final' : 'assess'}', '${i % 9 === 0 ? 'opportunity' : 'maybe'}', ${scored(i)}, 'w', '${INPUT.hash}', 'jv', 'test')`).join(', ')}`);
    raw.exec(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click) VALUES ${Array.from({ length: N / 18 }, (_, k) => k * 18).map((i) =>
      `('${hunt}', 'opportunity', '${id(i)}', ${now - 7_200_000}, ${now - 7_200_000}, 'Opportunity', 'pushed', '/p/${id(i)}')`).join(', ')}`);
  }
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const dir = mkdtempSync(join(tmpdir(), 'house-rows-'));
  writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({ name: 'rows', compatibility_date: '2026-09-01',
    d1_databases: [{ binding: 'DB', database_name: 'rows', database_id: 'rows' }] }));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: join(dir, 'wrangler.json'), persist: false, envFiles: [], remoteBindings: false });
  try {
    await copied(raw, proxy.env.DB);
    const { db, rows } = counting(proxy.env.DB);
    const env = { DB: db } as never;
    const taught = async (...hunts: string[]) => {
      await proxy.env.DB.prepare(`UPDATE hunts SET calibrated_at = CASE WHEN id IN (SELECT value FROM json_each(?1)) THEN 1 END`).bind(JSON.stringify(hunts)).run();
      rows();
      const finds = await opportunitiesToPush(env, MOST_HOMES);
      return { rows: rows(), finds: finds.length };
    };
    const his = await taught(OWNER_HUNT);
    const theirs = await taught(DADS);
    const both = await taught(OWNER_HUNT, DADS);
    const none = await taught();
    if (process.env.SHOW_BUDGET) console.log(`claim read: his ${his.rows} (${his.finds} homes), theirs ${theirs.rows} (${theirs.finds}), both ${both.rows} (${both.finds}), none ${none.rows}`);
    assert.ok(his.finds > 0 && theirs.finds > 0, 'each hunt has homes to tell');
    assert.ok(both.rows <= his.rows + theirs.rows + 5, `both read ${both.rows} rows, each alone ${his.rows} and ${theirs.rows}`);
    assert.ok(none.rows <= 5, `with none taught it reads ${none.rows} rows`);
    // The push line before it (push-line.ts): every pass reads the opportunities, three rows a home; the first after the run
    // wrote reads every home for sale as well, to count the pool.
    await taught(OWNER_HUNT);
    rows();
    await moveLines(env, now);
    const counted = rows();
    await moveLines(env, now + 7_200_000);
    const kept = rows(), opportunities = Math.ceil(N / 9);
    if (process.env.SHOW_BUDGET) console.log(`push line: ${counted} the pass that counts ${N} homes, ${kept} after it (${opportunities} opportunities)`);
    assert.ok(kept <= 3 * opportunities + 60, `a pass with the pool kept reads ${kept} rows for ${opportunities} opportunities`);
    assert.ok(counted <= kept + 2 * N + 20, `one that counts it reads ${counted} for ${N} homes`);
    await proxy.env.DB.prepare(`UPDATE hunts SET alert_floor = 85 WHERE id = ?`).bind(DADS).run();
    const higher = await taught(DADS);
    assert.ok(higher.rows < theirs.rows && higher.finds < theirs.finds, `at 85 their read is ${higher.rows} rows for ${higher.finds} homes, at 77 ${theirs.rows} for ${theirs.finds}`);
  } finally {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('8 places of 8 locations and 60 postcodes: every list binds fewer than 100 parameters, on workerd\'s D1', { timeout: 60_000 }, async () => {
  // A hunt's search goes into each list as two parameters, its postcodes and its places
  // (store.ts searchWhere), whatever their size. Here at their most, with every filter at its most beside them.
  const raw = newDatabase();
  // Eight places of eight of the site's public locations each, every one with a limit.
  const places = Array.from({ length: 8 }, (_, k) => ({ id: `pl_place${String.fromCharCode(97 + k)}`, name: `Place ${k + 1}`, limitKm: 5 + k, added: k + 1,
    points: Array.from({ length: 8 }, (_, j) => PUBLIC[(k + j) % PUBLIC.length]!) }));
  raw.prepare(`UPDATE hunts SET places = ?, places_version = 1 WHERE id = ?`).run(JSON.stringify(places), OWNER_HUNT);
  const sixty = Array.from({ length: 60 }, (_, i) => String(2800 + i));
  raw.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`)
    .run(T0, JSON.stringify({ types: ['house'], postcodes: sixty, price_min: 100_000, price_max: 600_000, bedrooms_min: 2 }), OWNER_HUNT, OWNER);
  raw.exec(`INSERT INTO properties (id, postcode, price, bedrooms, type, status, lat, lon, first_seen, last_seen) VALUES ${Array.from({ length: 30 }, (_, i) =>
    `('${id(i)}', '${sixty[i]}', ${200_000 + i * 1_000}, 3, 'house', 'for_sale', ${50.9865 + i / 1_000}, ${4.4486 + i / 1_000}, ${T0}, ${T0})`).join(', ')}`);
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const dir = mkdtempSync(join(tmpdir(), 'house-rows-'));
  writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({ name: 'rows', compatibility_date: '2026-09-01',
    d1_databases: [{ binding: 'DB', database_name: 'rows', database_id: 'rows' }] }));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: join(dir, 'wrangler.json'), persist: false, envFiles: [], remoteBindings: false });
  try {
    await copied(raw, proxy.env.DB);
    const { db, statements } = counting(proxy.env.DB);
    const env = { DB: db, SITE_PASSWORD: 'pw', SESSION_SECRET: 'sess', INGEST_TOKEN: 'tok', NTFY_TOPIC: 'topic', QUIET_NIGHT: 'off' } as never;
    const cookie = `${COOKIE}=${await signPersonSession('sess', { person: OWNER, signedInAt: Date.now(), renewedAt: Date.now() })}`;
    // Every filter at its most: 40 postcodes (lib/filters.ts refuses a 41st), every value of every list, every bound.
    const most = new URLSearchParams([
      ...TIER_KEYS.map((t) => ['tier', t]), ...TYPES.map((t) => ['type', t]), ...sixty.slice(0, 40).map((pc) => ['postcode', pc]), ...EPC.map((e) => ['epc', e]),
      ...LISTING_STATUS.map((s) => ['status', s]), ...MINE.map((m) => ['mine', m]), ...SOURCES.map((s) => ['source', s]), ...WHERE_GROUPS.map((w) => ['where', w.key]),
      ['min_price', '150000'], ['max_price', '500000'], ['beds', '2'], ['area', '80'], ['kwh', '300'], ['parking', 'any'], ['condition', 'ready'],
      // How far from each of the eight places, and a "Nearest to" sort, by their one parameter.
      ...places.map((p) => [`near.${p.id}`, '9']), ['sort', `near.${places[7]!.id}`],
    ]).toString();
    for (const path of ['/', '/all', '/all/map', '/all/count', `/all?sort=near.${places[0]!.id}`, `/?${most}`, `/all?${most}`, `/all/map?${most}`, `/all/count?${most}`]) {
      statements();
      const res = await worker.fetch(new Request(`https://house.test${path}`, { headers: { cookie }, redirect: 'manual' }), env, {} as never);
      assert.equal(res.status, 200, `${path.slice(0, 40)}: ${res.status} ${(await res.clone().text()).slice(0, 200)}`);
      await res.text();
      // The largest parameter number of each statement, as SQLite numbers them: a bare '?' one past the largest so far.
      const tops = statements().map((sql) => {
        let top = 0;
        for (const m of sql.replace(/'(?:[^']|'')*'/g, ' ').matchAll(/\?(\d*)/g)) top = m[1] ? Math.max(top, Number(m[1])) : top + 1;
        return top;
      });
      assert.ok(Math.max(...tops) < 100, `${path.slice(0, 40)}: a statement binds ${Math.max(...tops)}`);
    }
  } finally {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the notifications page reads its reader\'s own pushes, sends and devices, in D1\'s own count', { timeout: 60_000 }, async () => {
  // What waits for the reader is read by their deliveries (whose key leads with the person) and by the alarms
  // not sent (pushes_unsent); their last sends by sends_person. Read by every claim and send there was, the waiting list took 314 rows and the
  // sends 148. The owner, with 150 sends and 150 claims sent in each of two hunts, and as many of Dad's beside them, reads
  // at most 40 rows for the three.
  const raw = newDatabase();
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: DADS, name: 'Mom & Dad', members: [[DAD, true, 1], [OWNER, false, 2]] });
  const now = Date.now();
  const N = 150;
  const HOUR = 3_600_000;
  const claim = (hunt: string, i: number, sent: boolean) =>
    `('${hunt}', 'opportunity', '${id(i)}', ${now - (i + 2) * HOUR}, ${sent ? now - (i + 2) * HOUR : 'NULL'}, '2 bed in Teststraat', 'w', '/p/${id(i)}')`;
  raw.exec(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click) VALUES ${[
    ...Array.from({ length: N }, (_, i) => claim(OWNER_HUNT, i, true)), ...Array.from({ length: N }, (_, i) => claim(DADS, i, true)),
    claim(OWNER_HUNT, N, false), claim(OWNER_HUNT, N + 1, false), claim(DADS, N + 2, false),
    `('${OWNER_HUNT}', 'source', 'site-e', ${now - 3 * HOUR}, NULL, 'Alarm: Site E needs a look', 'w', NULL)`].join(', ')}`);
  raw.exec(`INSERT INTO deliveries (person_id, hunt_id, key, at) VALUES ('${OWNER}', '${OWNER_HUNT}', '${id(N)}', ${now - HOUR}),
    ('${OWNER}', '${OWNER_HUNT}', '${id(N + 1)}', ${now - HOUR}), ('${OWNER}', '${DADS}', '${id(N + 2)}', ${now - 2 * HOUR}), ('${DAD}', '${DADS}', '${id(N + 2)}', ${now - 2 * HOUR})`);
  const send = (person: string, i: number) =>
    `('s_${person}_${i}', ${now - (i + 2) * HOUR}, 'opportunity', 'Opportunity', 'w', '/p/${id(i)}', 'app', ${now - (i + 2) * HOUR}, 1, NULL, NULL, '${person}')`;   // an endpoint is a test's alone
  raw.exec(`INSERT INTO sends (id, at, kind, title, message, click, via, found, items, endpoint, seen_at, person_id) VALUES ${
    [OWNER, DAD].flatMap((person) => Array.from({ length: N }, (_, i) => send(person, i))).join(', ')}`);
  raw.exec(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at, proven_at, person_id) VALUES
    ('https://web.push.apple.com/${OWNER}', 'k', 'a', 'iPhone', ${now - 200 * HOUR}, ${now - 200 * HOUR}, '${OWNER}'),
    ('https://fcm.googleapis.com/fcm/send/${OWNER}', 'k', 'a', 'a browser', ${now - 190 * HOUR}, NULL, '${OWNER}'),
    ('https://web.push.apple.com/${DAD}', 'k', 'a', 'iPhone', ${now - 200 * HOUR}, ${now - 200 * HOUR}, '${DAD}')`);
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const dir = mkdtempSync(join(tmpdir(), 'house-rows-'));
  writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({ name: 'rows', compatibility_date: '2026-09-01',
    d1_databases: [{ binding: 'DB', database_name: 'rows', database_id: 'rows' }] }));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: join(dir, 'wrangler.json'), persist: false, envFiles: [], remoteBindings: false });
  try {
    await copied(raw, proxy.env.DB);
    const { db, rows, statements } = counting(proxy.env.DB);
    const env = { DB: db } as never;
    const who = (await whoIs(env, OWNER))!;
    rows(); statements();
    const waiting = await waitingFor(env, who);
    const [waitingSql] = statements();
    const sends = await lastSends(env, OWNER, 10);   // the page lists 10 (notifications.ts SHOWN)
    const [sendsSql] = statements();
    const devices = await subscriptions(env, OWNER);
    const read = rows();
    if (process.env.SHOW_BUDGET) console.log(`notifications: ${read} rows for what waits, the last sends and the devices`);
    assert.deepEqual(waiting.map((w) => [w.hunt, w.n, w.title]), [[null, 1, 'Alarm: Site E needs a look'], [DADS, 1, '2 bed in Teststraat'], [OWNER_HUNT, 2, '2 new opportunities']],
      'the alarm, Mom & Dad\'s home, then the owner\'s two, oldest first');
    assert.deepEqual([sends.length, sends.every((x) => x.id.startsWith(`s_${OWNER}_`)), devices.length], [10, true, 2], 'the owner\'s own');
    assert.ok(read <= 40, `what waits, the last sends and the devices read ${read} rows`);
    const plan = (sql: string, ...args: unknown[]) => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail);
    const waits = plan(waitingSql!, OWNER, 1, OWNER_HUNT);
    assert.ok(waits.some((d) => /^SEARCH d USING PRIMARY KEY \(person_id=\?\)/.test(d)), `the reader's deliveries lead: ${waits.join(' | ')}`);
    assert.ok(waits.some((d) => /^SEARCH pushes USING INDEX pushes_unsent \(hunt_id=\?/.test(d)), `the alarms by pushes_unsent: ${waits.join(' | ')}`);
    assert.ok(!waits.some((d) => /^SCAN (d|x|pushes)\b/.test(d)), `nothing scanned: ${waits.join(' | ')}`);
    const last = plan(sendsSql!, OWNER, 10);
    assert.ok(last.some((d) => /^SEARCH sends USING INDEX sends_person \(person_id=\?\)/.test(d)), `sends_person leads: ${last.join(' | ')}`);
  } finally {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Pairs between homes `from` and on, each of two homes with one ad: `said(k)` is what he has said about the k-th, as the
 *  table allows it: nothing, one home, two homes, not sure, or an answer taken back, kept apart or not. */
type Said = 'nothing' | 'same' | 'different' | 'later' | 'later, apart' | 'taken back' | 'taken back, apart';
function pairsFrom(raw: DatabaseSync, from: number, n: number, said: (k: number) => Said, together: (k: number) => boolean = () => false): void {
  const homes: string[] = [], ads: string[] = [], pairs: string[] = [];
  for (let k = 0; k < n; k++) {
    const [a, b] = [`q_${String(from + 2 * k).padStart(6, '0')}`, `q_${String(from + 2 * k + 1).padStart(6, '0')}`];
    const what = said(k), his = what !== 'nothing';
    for (const h of [a, b]) homes.push(`('${h}', '2800', '2800|${h}', 'be-vl:${h.slice(2)}', 'for_sale', 1, 1)`);
    for (const h of [a, b]) {      // an answer that they are one home holds only while one home has both ads (endGuards)
      ads.push(`('site-a:${h}', '${what === 'same' || together(k) ? a : h}', 'site-a', '${h}', 'https://x.test/${h}', '{"photos":[]}', 'h', 'r', 1, 1)`);
    }
    pairs.push(`('${a}', '${b}', 'x', ${from + k}, '["site-a:${a}"]', '["site-a:${b}"]', ${what === 'same' || what === 'different' ? `'${what}', 5` : 'NULL, NULL'},
      ${his ? 5 : 'NULL'}, ${what.startsWith('later') ? "6, 'old', 'old'" : 'NULL, NULL, NULL'}, ${what === 'different' || what.endsWith('apart') ? 1 : 0})`);
  }
  for (let k = 0; k < homes.length; k += 400) {
    raw.exec(`INSERT INTO properties (id, postcode, address_key, address_id, status, first_seen, last_seen) VALUES ${homes.slice(k, k + 400).join(', ')}`);
    raw.exec(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen) VALUES ${ads.slice(k, k + 400).join(', ')}`);
  }
  for (let k = 0; k < pairs.length; k += 400) {
    raw.exec(`INSERT INTO match_candidates (a, b, reason, at, ads_a, ads_b, decided, decided_at, his_at, later_at, later_facts, facts, apart) VALUES ${pairs.slice(k, k + 400).join(', ')}`);
  }
}

/** A database of D1's own holding what `raw` holds, for `go`. */
async function onD1(raw: DatabaseSync, go: (d1: D1Database) => Promise<void>): Promise<void> {
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const dir = mkdtempSync(join(tmpdir(), 'house-rows-'));
  writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({ name: 'rows', compatibility_date: '2026-09-01',
    d1_databases: [{ binding: 'DB', database_name: 'rows', database_id: 'rows' }] }));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: join(dir, 'wrangler.json'), persist: false, envFiles: [], remoteBindings: false });
  try {
    await copied(raw, proxy.env.DB);
    await go(proxy.env.DB);
  } finally {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What a write that moves an ad reads about his pairs, and the look for who holds an address: the rows of each. */
async function pairReads(d1: D1Database): Promise<Record<string, number>> {
  const { db, rows } = counting(d1);
  const of: Record<string, number> = {};
  const take = async (what: string, go: () => Promise<unknown>) => { rows(); await go(); of[what] = rows(); };
  const [apartInOne, sameInTwo] = endGuards(db);
  const [his, theirAds] = wordStatements(db);
  await take('keeps apart what he set aside', () => keepApart(db).run());
  await take('the guard of pairs kept apart', () => apartInOne!.run());
  await take('the guard of pairs he called one home', () => sameInTwo!.run());
  await take('his word', () => his!.all());
  await take('the ads of his word', () => theirAds!.all());
  await take('the prints of the pairs he was not sure of', () => refreshPrints({ DB: db } as never, ['q_000000', 'q_000007']));
  await take('who holds an address', () => db.prepare(HOLDERS).bind(JSON.stringify(['2800|q_000002', '2800|q_000009', '2800|nobody']), JSON.stringify(['be-vl:000004', 'be-vl:0'])).all());
  return of;
}

test('his word on pairs, and who holds an address, are read by themselves: pairs and homes he never touched cost nothing, in D1\'s own count', { timeout: 120_000 }, async () => {
  // Read through every pair or every home, these alone can take half of the free plan's rows of a day, for the few pairs
  // he has answered: a batch of the run that stores homes makes them all.
  const SAID: Said[] = ['same', 'different', 'later', 'later, apart', 'taken back', 'taken back, apart'];
  const raw = testDb().raw;
  pairsFrom(raw, 0, 60, (k) => SAID[k % SAID.length]!);
  pairsFrom(raw, 1_000, 300, () => 'nothing');
  let few: Record<string, number> = {}, many: Record<string, number> = {};
  await onD1(raw, async (d1) => { few = await pairReads(d1); });
  pairsFrom(raw, 10_000, 2_600, () => 'nothing');
  await onD1(raw, async (d1) => { many = await pairReads(d1); });
  if (process.env.SHOW_BUDGET) console.log('his pairs, with 300 and 2,900 pairs he never touched:', few, many);
  assert.deepEqual(many, few, 'not one row more with 2,600 pairs and 5,200 homes more');
  for (const [what, n] of Object.entries(many)) assert.ok(n <= 60 * 12, `${what}: ${n} rows for 60 pairs he has said something about`);
  assert.ok(many['who holds an address']! <= 20, `who holds an address read ${many['who holds an address']} rows for three homes`);
});

test('read by their indexes, his pairs and the holders of an address are the ones the whole tables give', { timeout: 120_000 }, async () => {
  const SAID: Said[] = ['nothing', 'same', 'different', 'later', 'later, apart', 'taken back', 'taken back, apart'];
  const raw = testDb().raw;
  // Each kind of word, its ads in two homes and in one: broken words too, which the guards must still find. The ads of one pair he
  // called one home are in two.
  pairsFrom(raw, 0, 280, (k) => SAID[k % 7]!, (k) => Math.floor(k / 7) % 4 === 1);
  raw.exec(`UPDATE listings SET property_id = 'q_000003' WHERE key = 'site-a:q_000003'`);
  // Homes merged away, with no key, with no id, and one found by both.
  raw.exec(`UPDATE properties SET merged_into = 'q_000000', address_key = CASE WHEN id < 'q_000300' THEN address_key END WHERE id > 'q_000001' AND CAST(substr(id, 3) AS INTEGER) % 11 = 0`);
  raw.exec(`UPDATE properties SET address_key = NULL WHERE CAST(substr(id, 3) AS INTEGER) % 13 = 0`);
  raw.exec(`UPDATE properties SET address_id = NULL WHERE CAST(substr(id, 3) AS INTEGER) % 17 = 0`);
  const every = Array.from({ length: 560 }, (_, k) => String(k).padStart(6, '0'));
  const WHOLE = `SELECT id, postcode, street, number, box, address_key, address_slot, address_id FROM properties
     WHERE merged_into IS NULL AND (address_key IN (SELECT value FROM json_each(?)) OR address_id IN (SELECT value FROM json_each(?)))`;
  await onD1(raw, async (d1) => {
    const all = async (st: D1PreparedStatement) => (await st.all()).results;
    const words = async () => Promise.all(wordStatements(d1).map(all));
    /** Each guard's rule as a question: does it find a broken word? And which pairs would `keepApart` keep apart. */
    const trips = async () => Promise.all(endGuards(d1).map((g) => g.run().then(() => 'holds', (e: Error) => /NOT NULL/.test(String(e)) ? 'trips' : String(e))));
    const kept = async () => {
      const were = await all(d1.prepare('SELECT id, apart FROM match_candidates ORDER BY id'));
      await keepApart(d1).run();
      const are = await all(d1.prepare('SELECT id, apart FROM match_candidates ORDER BY id'));
      await d1.prepare(`UPDATE match_candidates SET apart = (SELECT json_extract(value, '$.apart') FROM json_each(?1) WHERE json_extract(value, '$.id') = match_candidates.id)`).bind(JSON.stringify(were)).run();
      return are.filter((r, i) => r.apart !== were[i]!.apart).map((r) => r.id);
    };
    const holders = async (sql: string) => {
      const out: unknown[] = [];
      for (let k = 0; k < every.length; k += 7) {
        const ids = every.slice(k, k + 7);
        const rows = await all(d1.prepare(sql).bind(JSON.stringify(ids.slice(0, 5).map((i) => `2800|q_${i}`)), JSON.stringify(ids.slice(3).map((i) => `be-vl:${i}`))));
        out.push(rows.sort((x, y) => String(x.id).localeCompare(String(y.id))));
      }
      return out;
    };
    /** The prints `refreshPrints` stores for the pairs he was not sure of, asked of every home. */
    const prints = async () => {
      await refreshPrints({ DB: d1 } as never, every.map((i) => `q_${i}`));
      const stored = await all(d1.prepare(`SELECT id, facts FROM match_candidates WHERE facts IS NOT 'old' AND facts IS NOT NULL ORDER BY id`));
      await d1.prepare(`UPDATE match_candidates SET facts = 'old' WHERE later_at IS NOT NULL`).run();
      return stored;
    };
    const byIndex = { words: await words(), trips: await trips(), kept: await kept(), prints: await prints(), holders: await holders(HOLDERS) };
    // The same statements with neither index of his words to read by, and the look for an address over the whole table.
    const mine = (await all(d1.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'match_candidates' ORDER BY name`)))
      .filter((r) => /WHERE .*\b(apart|his_at)\b/s.test(String(r.sql))).map((r) => String(r.name));
    assert.equal(mine.length, 2);
    for (const name of mine) await d1.prepare(`DROP INDEX ${name}`).run();
    const whole = { words: await words(), trips: await trips(), kept: await kept(), prints: await prints(), holders: await holders(WHOLE) };
    assert.deepEqual(byIndex, whole);
    assert.deepEqual(whole.trips, ['trips', 'trips'], 'both broken words are found: a pair kept apart in one home, and one home in two');
    assert.deepEqual([whole.words[0]!.length, whole.kept.length > 0, whole.prints.length], [160, true, 80], 'and there was something to find');
    assert.ok(whole.holders.flat().length > 300);
  });
});

// A page seen after a change reads tens of thousands of rows, and a run changes something every 45 seconds. What it read most was pairs: of
// a used database's pairs, most have a home that was joined into another since, and each was asked the whole rule (its ads, the homes they are in), then read
// again to tell which homes it is about. The database above holds 560 pairs that all wait, so it never showed.
test('pairs that no longer wait cost a look at their two homes, and a home\'s page reads no pair but its own, in D1\'s own count', { timeout: 120_000 }, async () => {
  const now = Date.now();
  const look = async (raw: DatabaseSync): Promise<Record<string, number>> => {
    const of: Record<string, number> = {};
    await onD1(raw, async (d1) => {
      const { db, rows } = counting(d1), env = { DB: db } as never;
      const take = async (what: string, go: () => Promise<unknown>) => { rows(); await go(); of[what] = rows(); };
      await take('which pairs wait', () => waitingState(env));
      await d1.prepare('DELETE FROM cached').run();
      const { world, waiting } = await homeWorld(env, 'q_000002', now, 60_000);
      assert.deepEqual([world.pairs.map((p) => p.id), waiting.ids.length], [[2], 195], 'the pair it is in, and all that wait');
      of['a home\'s page after a change, less which pairs wait'] = rows() - of['which pairs wait']!;
      await take('a home\'s page again', () => homeWorld(env, 'q_000002', now, 60_000));
      await d1.prepare('DELETE FROM cached').run();
      await take('how many he has answered', () => answeredCount(env));
    });
    return of;
  };
  const raw = testDb().raw;
  pairsFrom(raw, 0, 200, (k) => (k % 40 === 39 ? 'different' : 'nothing'));
  // One tap of his in the log: a join with an empty table reads nothing at all, and would hide what the others cost.
  raw.exec(`INSERT INTO actions (at, kind, asked, data, property_id, hunt_id, person_id) VALUES (1, 'react', 1, '{}', 'q_000004', '${OWNER_HUNT}', '${OWNER}')`);
  const few = await look(raw);
  // Of 2,000 pairs more, one home of each has gone, or into one of 300 others with its ad; and 2,000 joins were written down.
  pairsFrom(raw, 10_000, 2_000, () => 'nothing');
  const into = (id: string) => `printf('q_%06d', 100 + CAST(substr(${id}, 3) AS INTEGER) / 4 % 300)`;
  raw.exec(`UPDATE properties SET merged_into = ${into('id')} WHERE id >= 'q_010000' AND CAST(substr(id, 3) AS INTEGER) % 4 = 0;
    UPDATE listings SET property_id = ${into('property_id')} WHERE property_id >= 'q_010000' AND CAST(substr(property_id, 3) AS INTEGER) % 4 = 0;
    UPDATE properties SET status = 'gone' WHERE id >= 'q_010000' AND CAST(substr(id, 3) AS INTEGER) % 4 = 2;
    WITH RECURSIVE n(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < 2000)
    INSERT INTO joins (at, kind, kept, absorbed, who, rule, listings) SELECT k, 'join', 'q_far', 'q_away_' || k, 'rule', 'address', '[]' FROM n`);
  const many = await look(raw);
  if (process.env.SHOW_BUDGET) console.log('the pairs, 200 and 2,200 of them:', few, many);
  const each = (many['which pairs wait']! - few['which pairs wait']!) / 2_000;
  assert.ok(each <= 4, `a pair that no longer waits read ${each} rows: its entry, its row and its two homes are 4`);
  for (const what of ['a home\'s page after a change, less which pairs wait', 'a home\'s page again', 'how many he has answered']) {
    assert.equal(many[what], few[what], `${what}: not one row more with 2,000 pairs and 2,000 joins more`);
    assert.ok(many[what]! <= 150, `${what} read ${many[what]} rows: its one pair, its homes and ads are 122`);
  }
});

test('Health looks a pair up by its two homes, not through every pair for every two homes alike, and finds the same, in D1\'s own count', { timeout: 120_000 }, async () => {
  const raw = testDb().raw;
  pairsFrom(raw, 0, 600, () => 'nothing');
  // Four homes of each price, two pairs of the run's: of the six ways to take two of them, four are no pair. Some pairs were raised for a home that
  // has gone into another since, on either side of it: the pair is between the homes as they are now.
  raw.exec(`UPDATE properties SET price = 300000 + (CAST(substr(id, 3) AS INTEGER) / 2 % 300) * 1000, living_m2 = 80, bedrooms = 2;
    UPDATE listings SET data = '{"photos":[],"epc_kwh":150}';
    INSERT INTO properties (id, status, first_seen, last_seen, merged_into) SELECT 'a_' || id, 'gone', 1, 1, id FROM properties WHERE id < 'q_000100';
    INSERT INTO match_candidates (a, b, reason, at) SELECT 'a_' || id, printf('q_%06d', CAST(substr(id, 3) AS INTEGER) + 600), 'x', 1 FROM properties WHERE id < 'q_000050' AND id LIKE 'q_%';
    INSERT INTO match_candidates (a, b, reason, at) SELECT 'a_' || printf('q_%06d', CAST(substr(id, 3) AS INTEGER) + 1), printf('q_%06d', CAST(substr(id, 3) AS INTEGER) + 600), 'x', 1
      FROM properties WHERE id < 'q_000050' AND id LIKE 'q_%' AND CAST(substr(id, 3) AS INTEGER) % 2 = 0`);
  /** The two homes of every pair, as they are now: the smaller id first. */
  const held = new Set((raw.prepare(`SELECT COALESCE(x.merged_into, x.id) AS a, COALESCE(y.merged_into, y.id) AS b FROM match_candidates m
    JOIN properties x ON x.id = m.a JOIN properties y ON y.id = m.b`).all() as Array<{ a: string; b: string }>).map((r) => [r.a, r.b].sort().join(' ')));
  const alike = raw.prepare(`SELECT a.id AS a, b.id AS b FROM properties a JOIN properties b ON b.price = a.price AND a.id < b.id WHERE a.merged_into IS NULL AND b.merged_into IS NULL ORDER BY a.id, b.id`)
    .all() as Array<{ a: string; b: string }>;
  const wanted = alike.map((r) => `${r.a} ${r.b}`).filter((k) => !held.has(k));
  assert.ok(alike.length === 1_800 && wanted.length > 1_000 && wanted.length < 1_200, `${alike.length} alike, ${wanted.length} no pair`);
  await onD1(raw, async (d1) => {
    const { db, rows } = counting(d1);
    const { alike: found } = await identityReport({ DB: db } as never), read = rows();
    if (process.env.SHOW_BUDGET) console.log(`Health's look at which home is which: ${read} rows for 1,200 homes`);
    assert.deepEqual(found.map((f) => f.ids.join(' ')), wanted.slice(0, 200), 'the first two hundred that are no pair');
    assert.ok(read <= 60_000, `${read} rows: every pair read for every two homes alike would be over a million`);
  });
});

test('how the sources did is read from the newest runs, however many there are, in D1\'s own count', { timeout: 60_000 }, async () => {
  const raw = testDb().raw;
  const runs = (from: number, n: number) => raw.exec(`WITH RECURSIVE k(i) AS (SELECT ${from} UNION ALL SELECT i + 1 FROM k WHERE i < ${from + n - 1})
    INSERT INTO runs (id, kind, started, finished, status) SELECT printf('r_%05d', i), 'normal', i * 1000, i * 1000 + 1, 'done' FROM k;
    INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome)
      SELECT runs.id, s.value, 1, 100, 0, 0, 'ok' FROM runs, json_each('["site-a","site-c","site-b","site-e","site-f"]') s WHERE started >= ${from * 1000}`);
  const read = async () => {
    let n = 0;
    await onD1(raw, async (d1) => {
      const { db, rows } = counting(d1);
      const { rows: points } = await healthHistory({ DB: db } as never);
      assert.equal(points.length, 400);
      assert.ok(points.every((p, i) => i === 0 || p.started <= points[i - 1]!.started), 'newest first');
      n = rows();
    });
    return n;
  };
  runs(1, 100);
  const few = await read();
  runs(1_001, 1_000);   // a year and a half
  const many = await read();
  if (process.env.SHOW_BUDGET) console.log('how the sources did, 100 runs and 1,100:', few, many);
  assert.equal(many, few, 'not one row more');
  assert.ok(many <= 600, `${many} rows: every page of the owner's reads it`);
});

test('which answer stands is asked only of homes someone turned down: an ad joined into a home costs a list one row, in D1\'s own count', { timeout: 60_000 }, async () => {
  const raw = testDb().raw, n = 400;
  pairsFrom(raw, 0, n, () => 'nothing');
  // The second home of each pair was joined into the first, with its ad.
  const first = (id: string) => `printf('q_%06d', CAST(substr(${id}, 3) AS INTEGER) - 1)`, second = 'CAST(substr(id, 3) AS INTEGER) % 2 = 1';
  raw.exec(`INSERT INTO inputs (hash, json, at) VALUES ('h', '{}', 1); INSERT INTO runs (id, kind, started, finished, status) VALUES ('r', 'normal', 1, 2, 'done');
    INSERT INTO joins (at, kind, kept, absorbed, who, rule, listings) SELECT 2, 'join', ${first('id')}, id, 'rule', 'address', '[]' FROM properties WHERE ${second};
    UPDATE listings SET property_id = ${first('property_id')} WHERE ${second.replace('id', 'property_id')};
    UPDATE properties SET merged_into = ${first('id')} WHERE ${second};
    INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, current, hunt_id)
      SELECT 'v_' || id, id, 'r', 1, 'assess', 'maybe', 50, 'x', 'h', 'j', 'test', 1, '${OWNER_HUNT}' FROM properties WHERE merged_into IS NULL;
    INSERT INTO reactions (property_id, at, thumb, hunt_id, person_id) SELECT id, 1, -1, '${OWNER_HUNT}', '${OWNER}' FROM properties WHERE id IN ('q_000000', 'q_000002', 'q_000005', 'q_000007')`);
  await onD1(raw, async (d1) => {
    const { db, rows } = counting(d1);
    const list = await scoresOnHisList({ DB: db } as never, OWNER_HUNT), read = rows();
    if (process.env.SHOW_BUDGET) console.log(`his list of ${n} homes, an ad joined into each: ${read} rows, ${read / n} a home`);
    assert.equal(list.length, n - 4, 'two turned down, and two by an ad since joined into them');
    assert.ok(read <= 6 * n, `${read / n} rows a home: its verdict, the home and the ad joined into it are 5`);
  });
});
