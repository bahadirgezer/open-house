// A page change can leave the reader stuck on the first page of every search while the source
// still reports "ok". Compare coverage and row counts with earlier healthy runs to catch the loss.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cron, sourceReport } from './push.ts';
import { ntfyInbox, post, testDb } from './lib/testdb.ts';
import { OWNER_HUNT } from './people.ts';
import { ALARM } from './lib/site-address.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 18, 6);   // after the first search the tests' database holds
const at = (n: number) => T0 + n * 12 * HOUR;   // two runs a day, as the routine

/** A healthy run reads every part of the search to the end. */
const well = (over: object = {}) => ({ source: 'site-c', requests: 60, results: 350, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '',
  seen: 400, read: 5, fill: { price: 1 }, cells: 50, covered: 50, missed: 2, checked: 2, gone: 2, ...over });

/** A site, its phone, and its runs: `run(n, rows)` is the n-th, half a day after the one before, then the hourly check. */
function site() {
  const inbox = ntfyInbox();
  const { env, raw } = testDb();
  const run = async (n: number, rows: object[], over: object = {}) => {
    const res = await post(env, '/api/ingest', { run: { id: `r_${n}`, kind: 'normal', started: at(n), finished: at(n) + 40 * MIN, ...over }, health: rows });
    assert.equal(res.status, 200, await res.text());
    await cron(env, at(n) + 77 * MIN);
  };
  /** A run at any hour, by hand: `hours` after run `n`. */
  const byHand = async (n: number, hours: number, rows: object[]) => run(n, rows, { id: `r_${n}_${hours}`, started: at(n) + hours * HOUR, finished: at(n) + (hours + 0.5) * HOUR });
  /** Runs `from` to `to`, all alike. */
  const runs = async (from: number, to: number, rows: object[]) => { for (let n = from; n <= to; n++) await run(n, rows); };
  const said = () => inbox.map((m) => `${m.title}: ${m.message}`);
  /** His search changed just before run `n`: another version of it, as the Search page saves one. */
  const search = (n: number) => raw.exec(`INSERT INTO scopes (hunt_id, version, at, author, json) SELECT hunt_id, version + 1, ${at(n) - HOUR}, author, json FROM scopes ORDER BY version DESC LIMIT 1`);
  const problem = async (n: number) => (await sourceReport(env, at(n) + 2 * HOUR)).sources[0]!.problem;
  return { env, raw, inbox, run, runs, byHand, search, said, problem };
}

// ---------------------------------------------------------------- searches not read to the end

test('searches that stop being read to the end are said the second run, though the source ends ok', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.run(7, [well({ seen: 400, covered: 0 })]);
  assert.deepEqual(s.said(), [], 'one odd run is no alarm');
  await s.run(8, [well({ seen: 400, covered: 0 })]);
  assert.deepEqual(s.said(), [`${ALARM}Site C misses homes: It read 0 of the 50 parts of your search to the end, usually 50.`]);
  assert.match((await s.problem(8))!, /0 of the 50 parts/, 'and the screens say the same');
});

test('a part of the searches lost is said as well as all of them', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 8, [well({ covered: 30 })]);
  assert.match(s.said()[0]!, /30 of the 50 parts of your search to the end, usually 50/);
});

test('a wider search is measured by its share, and a small shortfall is not a fall', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 9, [well({ cells: 100, covered: 95, seen: 900 })]);
  assert.deepEqual(s.said(), []);
});

test('a source that never counts its results is not short of anything', async () => {
  const s = site();
  const siteD = { ...well({ covered: 0, seen: 24, results: 5, read: 0, fill: {}, checked: 0, gone: 0 }), source: 'site-d' };
  await s.runs(1, 8, [siteD]);
  assert.deepEqual(s.said(), []);
});

test('a lasting loss is never learned as usual and is reported only once', async () => {
  const s = site();
  await s.runs(1, 14, [well()]);
  await s.runs(15, 40, [well({ covered: 0, seen: 200 })]);
  assert.equal(s.inbox.filter((m) => /misses homes/.test(m.title)).length, 1);
  assert.match((await s.problem(40))!, /0 of the 50 parts/);
});

// ---------------------------------------------------------------- the same part, run after run

const unread = (...parts: string[]) => well({ covered: 50 - parts.length, detail: `left out 3 new-build projects; not read to the end: ${parts.join(', ')}` });

test('one town a source never reads to the end is said after four runs, by its name', async () => {
  const s = site();
  await s.runs(1, 3, [unread('2050 house', '2050 apartment')]);
  assert.deepEqual(s.said(), []);
  await s.run(4, [unread('2050 house', '2050 apartment')]);
  assert.deepEqual(s.said(), [`${ALARM}Site C cannot read 1 town: It has not read these parts of your search to the end in 4 runs: 2050 house, 2050 apartment.`]);
});

test('another part short each run is the portal moving under the reader, not a town it cannot read', async () => {
  const s = site();
  for (let n = 1; n <= 8; n++) await s.run(n, [unread(`23${n}0 house`)]);
  assert.deepEqual(s.said(), []);
});

// ---------------------------------------------------------------- rows

test('far fewer rows than usual is said the second run', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.run(7, [well({ seen: 200 })]);
  assert.deepEqual(s.said(), []);
  await s.run(8, [well({ seen: 200 })]);
  assert.deepEqual(s.said(), [`${ALARM}Site C misses homes: Its searches returned 200 rows, usually 400.`]);
});

test('a search made narrower returns fewer rows, and that is no fault', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  s.search(7);
  await s.runs(7, 12, [well({ cells: 16, covered: 16, seen: 120, results: 110 })]);
  assert.deepEqual(s.said(), []);
});

test('a hunt taken out of the runs leaves a smaller search, though no search was changed', async () => {
  const s = site();   // its share set to 0: the run stops reading its towns (house/run.py)
  await s.runs(1, 6, [well({ seen: 2500, results: 2300 })]);
  await s.runs(7, 12, [well({ cells: 18, covered: 18, seen: 900, results: 860 })]);
  assert.deepEqual(s.said(), []);
});

test('a search saved while a source misses homes does not call it well', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 8, [well({ seen: 200 })]);
  assert.equal(s.inbox.length, 1);
  s.search(9);
  await s.runs(9, 11, [well({ seen: 200 })]);   // too few runs of this search to say what is usual
  assert.equal(s.raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE key = 'site-c:misses'`).get().n, 1, 'its alarm stands');
});

test('a new hunt\'s own catch-up between two runs is no run of a source\'s past', async () => {
  const s = site();
  await s.runs(1, 4, [unread('2050 house')]);
  assert.equal(s.inbox.length, 1);
  await s.run(5, [well({ cells: 12, covered: 12, seen: 60, results: 50 })], { only: OWNER_HUNT });
  await s.runs(6, 11, [unread('2050 house')]);
  assert.equal(s.inbox.length, 1, 'said once');
  await s.runs(12, 15, [well()]);
  for (const n of [16, 17]) await s.run(n, [well({ cells: 12, covered: 3, seen: 60, results: 50 })], { only: OWNER_HUNT });
  assert.equal(s.inbox.length, 1, 'nor is what it could not read of another hunt\'s towns');
  await s.run(18, [well()]);
  await s.run(19, [{ ...well(), source: 'site-a' }], { only: OWNER_HUNT });
  await cron(s.env, at(19) + 3 * HOUR);
  assert.equal(s.inbox.length, 1, 'and Site C is not missing from a run that was another hunt\'s');
});

test('after a wider search, a fall is measured against the wider search', async () => {
  const s = site();
  await s.runs(1, 12, [well()]);
  s.search(13);
  await s.runs(13, 16, [well({ cells: 100, covered: 100, seen: 900 })]);
  await s.runs(17, 18, [well({ cells: 100, covered: 100, seen: 450 })]);
  assert.match(s.said()[0]!, /450 rows, usually 900/, 'more than it ever returned for the old search, and half of what the new one holds');
});

test('a source of a few homes goes up and down by itself: only nothing at all is said', async () => {
  const s = site();
  const siteD = (seen: number) => ({ ...well({ covered: 0, seen, results: 5, read: 0, fill: {}, checked: 0, gone: 0 }), source: 'site-d' });
  await s.runs(1, 5, [siteD(25)]);
  await s.runs(6, 7, [siteD(11)]);   // fewer, and nothing is wrong
  await s.runs(8, 9, [siteD(4)]);    // the same
  assert.deepEqual(s.said(), []);
  await s.runs(10, 11, [siteD(0)]);
  assert.match(s.said()[0]!, /Site D misses homes: Its searches returned 0 rows, usually \d+/);
});

test('rows that come and that our own filter then drops are missed homes too', async () => {
  const s = site();   // a postcode sent as a number in place of a word: every row is "outside your search"
  await s.runs(1, 6, [well()]);
  await s.runs(7, 8, [well({ results: 0 })]);
  assert.deepEqual(s.said(), [`${ALARM}Site C misses homes: Of what its searches returned, your search takes 0 rows, usually 350.`]);
});

// ---------------------------------------------------------------- ads that are still there

test('ads its search lost and whose own pages still show them are said: the search misses live homes', async () => {
  const s = site();
  await s.runs(1, 6, [well({ missed: 20, checked: 6, gone: 6 })]);
  await s.run(7, [well({ missed: 60, checked: 30, gone: 3 })]);
  assert.deepEqual(s.said(), [`${ALARM}Site C misses homes: Of the last 30 ads its searches no longer returned, 3 were gone by their own pages. The others are for sale, or could not be read.`]);
});

test('ads that left the search because they were sold are no fault, and a handful proves nothing', async () => {
  const s = site();
  await s.runs(1, 6, [well({ missed: 40, checked: 27, gone: 26 })]);
  await s.runs(7, 8, [well({ missed: 4, checked: 3, gone: 0 })]);
  assert.deepEqual(s.said(), []);
});

// ---------------------------------------------------------------- one alarm a cause

test('a page that changed is said though an alarm that the portal was down still stands', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 9, [well({ outcome: 'http_error', detail: 'HTTP 502', seen: 0, covered: 0, read: 0, fill: {} })]);
  assert.deepEqual(s.said().map((m) => m.split(':')[1]), [' Site C needs a look']);
  await s.runs(10, 11, [well({ outcome: 'parse_error', detail: "none of its 50 searches was read to the end by the portal's own count", covered: 0, seen: 200 })]);
  assert.equal(s.inbox.length, 2);
  assert.match(s.said()[1]!, /Site C's pages changed: .*none of its 50 searches/);
});

test('a missed town neither hides a wider loss nor rings beside it', async () => {
  const s = site();
  await s.runs(1, 6, [unread('2050 house')]);                       // a small fault, said and left as it is
  assert.equal(s.inbox.length, 1);
  await s.runs(7, 8, [unread('2050 house', ...Array.from({ length: 29 }, (_, i) => `19${10 + i} house`))]);
  assert.equal(s.inbox.length, 2);
  assert.match(s.said()[1]!, /Site C misses homes: It read 20 of the 50 parts/);
  await s.runs(9, 12, [unread('2050 house')]);                      // most of it put right: the small one stands, and was said
  assert.equal(s.inbox.length, 2);
});

test('of two faults that start together the big one is said, and the small one once the big one is put right', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 11, [unread('2050 house', ...Array.from({ length: 29 }, (_, i) => `19${10 + i} house`))]);
  assert.deepEqual(s.said().map((m) => /It (read|has not read)/.exec(m)![1]), ['read']);
  await s.runs(12, 13, [unread('2050 house')]);
  assert.deepEqual(s.said().map((m) => /It (read|has not read)/.exec(m)![1]), ['read', 'has not read']);
});

test('a source well again rings again at its next breakage, whatever the cause', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 8, [well({ covered: 0 })]);
  await s.runs(9, 12, [well()]);
  assert.equal(s.raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE kind = 'source'`).get().n, 0, 'nothing stands');
  await s.runs(13, 14, [well({ covered: 0 })]);
  assert.equal(s.inbox.length, 2);
});

// ---------------------------------------------------------------- a silence is one thing, not five

test('while no run comes, a mail source is not blamed for the mails nobody looked for', async () => {
  const s = site();   // no run for days: that says nothing of Site E's mails
  const siteE = { ...well({ requests: 0, seen: 12, results: 12, read: 0, fill: {}, cells: null, covered: null, missed: null, checked: null, gone: null }), source: 'site-e' };
  await s.runs(1, 4, [siteE]);
  for (let h = 0; h < 5 * 24; h++) await cron(s.env, at(4) + (3 + h) * HOUR);
  assert.deepEqual(s.inbox.filter((m) => /Site E/.test(m.title)), []);
});

test('after days without a run, one bad answer in the first run back is one odd run, not three days of them', async () => {
  const s = site();   // the runs are on again after five days
  await s.runs(1, 6, [well()]);
  await s.run(16, [well({ outcome: 'http_error', detail: 'HTTP 502', seen: 0, covered: 0 })]);
  assert.deepEqual(s.inbox.filter((m) => /Site C/.test(m.title)), []);
  await s.run(17, [well({ outcome: 'http_error', detail: 'HTTP 502', seen: 0, covered: 0 })]);
  assert.equal(s.inbox.filter((m) => /Site C needs a look/.test(m.title)).length, 1);
});

test('a push says what went wrong with a page, not every town it cost', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  const towns = Array.from({ length: 30 }, (_, i) => `${2000 + i} house`).join(', ');
  await s.runs(7, 8, [well({ outcome: 'parse_error', detail: `none of the 400 rows of its searches states its price; not read to the end: ${towns} and 12 more` })]);
  assert.deepEqual(s.said(), [`${ALARM}Site C's pages changed: Its pages could not be read two runs running: none of the 400 rows of its searches states its price.`]);
});

// ---------------------------------------------------------------- what a healthy week looks like

const down = () => well({ outcome: 'http_error', detail: 'HTTP 502', seen: 0, covered: 0, read: 0, fill: {} });

test('a portal down for an afternoon, looked at three times by hand, is one odd look', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  for (const hours of [2, 3, 4]) await s.byHand(6, hours, [down()]);
  assert.deepEqual(s.said(), []);
  await s.run(7, [down()]);
  assert.match(s.said()[0]!, /Site C needs a look/, 'and still down that evening it is not');
});

test('half its homes in two looks of one afternoon is not said, nor called well', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  for (const hours of [2, 3]) await s.byHand(6, hours, [well({ seen: 200, covered: 0 })]);
  assert.deepEqual(s.said(), []);
  await s.run(7, [well({ seen: 200, covered: 0 })]);
  assert.equal(s.inbox.length, 1);
});

test('a town read once between runs that miss it does not make its alarm ring again', async () => {
  const s = site();
  await s.runs(1, 4, [unread('2050 house')]);
  assert.equal(s.inbox.length, 1);
  await s.run(5, [well()]);
  await s.runs(6, 10, [unread('2050 house')]);
  assert.equal(s.inbox.length, 1);
  await s.runs(11, 14, [well()]);
  await s.runs(15, 18, [unread('2050 house')]);
  assert.equal(s.inbox.length, 2, 'read four runs running it was well, and may ring again');
});

test('eight new flats with no map pin are a building, not a page that changed', async () => {
  const s = site();
  await s.runs(1, 8, [well({ read: 5, fill: { price: 1, lat: 0.75 } })]);
  await s.run(9, [well({ read: 8, fill: { price: 1, lat: 0 } })]);
  assert.deepEqual(s.said(), []);
  await s.runs(10, 11, [well({ read: 8, fill: { price: 1, lat: 0 } })]);
  assert.deepEqual(s.said(), [`${ALARM}Site C needs a look: Of its last 21 ads 18% state a map pin, usually 75%.`]);
});

test('a source no longer read at all leaves the page after three days', async () => {
  const s = site();
  const siteA = { ...well(), source: 'site-a' };
  await s.runs(1, 6, [well(), siteA]);
  await s.runs(7, 12, [siteA]);
  assert.match(s.said()[0]!, /Site C needs a look: It did not report in the last run/);
  assert.equal(s.inbox.length, 1);
  await s.run(13, [siteA]);
  assert.deepEqual((await sourceReport(s.env, at(13) + 2 * HOUR)).sources.map((x) => x.source), ['site-a']);
});

// ---------------------------------------------------------------- nothing new, and other cases the rules must catch

const ONCE = (n: number) => well({ read: [3, 1, 5, 2, 4, 0][n % 6], fill: {} });

test('a source that shows an old copy of its search brings nothing new, and that is said', async () => {
  const s = site();
  const siteA = (read: number) => ({ ...well({ read, fill: {} }), source: 'site-a' });
  await s.runs(1, 8, [siteA(150)]);
  await s.runs(9, 16, [siteA(0)]);
  assert.deepEqual(s.said(), [], 'three days and a half');
  await s.run(17, [siteA(0)]);
  assert.deepEqual(s.said(), [`${ALARM}Site A misses homes: None of its ads was new or changed in the last 9 runs, usually 150 a run.`]);
  await s.run(18, [siteA(40)]);
  await s.run(19, [siteA(150)]);
  assert.equal(await s.problem(19), null);
});

test('a small source is given longer: Christmas is four days with nothing new', async () => {
  const s = site();
  for (let n = 1; n <= 12; n++) await s.run(n, [ONCE(n)]);     // usually 2 or 3 a run
  for (let n = 13; n <= 21; n++) await s.run(n, [well({ read: 0, fill: {} })]);
  assert.deepEqual(s.said(), []);
  for (let n = 22; n <= 25; n++) await s.run(n, [well({ read: 0, fill: {} })]);
  assert.match(s.said()[0]!, /None of its ads was new or changed in the last 1\d runs, usually 3 a run/);
});

test('a search cut to one town and a low price brings little, and is not set against the wide one', async () => {
  const s = site();
  await s.runs(1, 8, [well({ read: 110, fill: {} })]);
  s.search(9);
  await s.runs(9, 24, [well({ cells: 2, covered: 2, seen: 60, results: 0, read: 0, fill: {}, checked: 0, gone: 0 })]);
  assert.deepEqual(s.said(), []);
});

test('a small site\'s handful of homes counts too, when our filter drops them all', async () => {
  const s = site();   // a zip sent with its town behind it: five homes a run became none
  const siteD = (results: number) => ({ ...well({ covered: 0, seen: 24, results, read: 0, fill: {}, checked: 0, gone: 0 }), source: 'site-d' });
  await s.runs(1, 6, [siteD(5)]);
  await s.run(7, [siteD(0)]);
  assert.deepEqual(s.said(), [], 'none, once');
  await s.run(8, [siteD(0)]);
  assert.match(s.said()[0]!, /Site D misses homes: Of what its searches returned, your search takes 0 rows, usually 5\./);
});

test('70% of the usual rows is a thin month, not a fault', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 12, [well({ seen: 280, results: 250 })]);
  assert.deepEqual(s.said(), []);
});

test('a few absent ads still for sale are no fault, and do not make a standing one well', async () => {
  const s = site();
  await s.runs(1, 6, [well({ checked: 2, gone: 2 })]);
  await s.run(7, [well({ checked: 12, gone: 1 })]);
  assert.equal(s.inbox.length, 1);
  await s.runs(8, 11, [well({ checked: 2, gone: 0 })]);            // the same few, asked again
  await s.run(12, [well({ checked: 12, gone: 1 })]);
  assert.equal(s.inbox.length, 1, 'one loss, one push');
});

test('a loss that is mended is well two days later, though its bad days are still in its past', async () => {
  const s = site();
  await s.runs(1, 6, [well({ checked: 2, gone: 2 })]);
  await s.runs(7, 8, [well({ checked: 30, gone: 2 })]);
  await s.runs(9, 13, [well({ checked: 0, gone: 0 })]);
  assert.equal(await s.problem(13), null);
  assert.equal(s.raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE kind = 'source'`).get().n, 0);
});

test('bad, bad, good, bad: one breakage, one push', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.runs(7, 8, [well({ covered: 0 })]);
  await s.run(9, [well()]);
  await s.runs(10, 11, [well({ covered: 0 })]);
  assert.equal(s.inbox.length, 1);
});

test('Site E\'s mails that keep their links and lose their prices are said', async () => {
  const s = site();
  const siteE = (price: number) => ({ ...well({ requests: 0, seen: 12, results: 12, read: 12, fill: { price }, cells: null, covered: null, missed: null, checked: null, gone: null }), source: 'site-e' });
  await s.runs(1, 6, [siteE(1)]);
  await s.runs(7, 8, [siteE(0)]);
  assert.deepEqual(s.said(), [`${ALARM}Site E needs a look: Of its last 24 ads 0% state a price, usually 100%.`]);
});

test('ads that stop being what their rows said are said once twenty came, however few a run', async () => {
  const s = site();   // a price read in cents: each new home is filed as too dear, and no run holds enough of them to say so
  const siteC = (as_listed: number) => well({ read: 5, fill: { price: 1, as_listed } });
  await s.runs(1, 6, [siteC(1)]);
  await s.runs(7, 10, [siteC(0)]);
  assert.deepEqual(s.said(), [`${ALARM}Site C needs a look: Of its last 20 ads 25% state the same as their row in its search, usually 100%.`]);
});

test('eight or nine homes its search lost ring once, sold ones among them or not', async () => {
  const s = site();
  await s.runs(1, 6, [well({ checked: 2, gone: 2 })]);
  await s.run(7, [well({ checked: 10, gone: 1 })]);
  assert.equal(s.inbox.length, 1);
  await s.runs(8, 11, [well({ checked: 4, gone: 2 })]);            // asked again, beside as many that were sold
  await s.run(12, [well({ checked: 10, gone: 1 })]);
  assert.equal(s.inbox.length, 1);
});

test('an old copy that lasts longer than the runs looked back on is not called well for that', async () => {
  const s = site();
  s.raw.exec(`DELETE FROM pushes`);
  const n0 = 30;   // quiet runs; the DELETE below stands for the older ones, out of the forty that are read
  await s.runs(1, 4, [well({ read: 100, fill: {} })]);
  await s.runs(5, 5 + n0 - 1, [well({ read: 0, fill: {} })]);
  assert.equal(s.inbox.length, 1);
  s.raw.exec(`DELETE FROM source_health WHERE read > 0`);
  await cron(s.env, at(5 + n0 - 1) + 3 * HOUR);
  assert.equal(s.raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE key = 'site-c:misses'`).get().n, 1, 'its alarm stands');
});

test('bad, good and bad again within an afternoon is not two bad looks', async () => {
  const s = site();
  await s.runs(1, 6, [well()]);
  await s.byHand(6, 1, [down()]);
  await s.byHand(6, 3, [well()]);
  await s.byHand(6, 6, [down()]);
  assert.deepEqual(s.said(), []);
});

// ---------------------------------------------------------------- what one portal never gave, beside the others

const portal = (source: string, fill: Record<string, number>, over: object = {}) => ({ ...well({ read: 50, fill, ...over }), source });
/** What Health says of each portal beside the others, after run `n`. */
const beside = async (s: ReturnType<typeof site>, n: number) =>
  Object.fromEntries((await sourceReport(s.env, at(n) + 2 * HOUR)).sources.filter((x) => x.behind).map((x) => [x.source, x.behind]));

test('a fact one portal states 20 points less often than another is on Health from its first hundred ads on, and rings no phone', async () => {
  const s = site();
  const rows = (text: number, floor: number) => [portal('site-a', { price: 1, description: text, floor: 0.64 }), portal('site-b', { price: 1, description: 1, floor }), portal('site-c', { price: 1, description: 0.99, floor: 0.5 })];
  await s.run(1, rows(0.7, 0));
  assert.deepEqual(await beside(s, 1), {}, 'fifty ads of each: too few');
  await s.run(2, rows(0.7, 0));
  assert.deepEqual(await beside(s, 2), {
    'site-a': 'Of 100 of its newest ads 70 give a text (Site B: 100): look at five of them.',
    'site-b': 'Of 100 of its newest ads 0 give the floor (Site A: 64): look at five of them.' });
  await s.runs(3, 8, rows(0.7, 0));
  assert.deepEqual(s.said(), []);
  assert.equal((await sourceReport(s.env, at(8) + 2 * HOUR)).sources.every((x) => x.problem === null), true, 'the portal is well: it is our reader that is looked at');
  await s.runs(9, 10, rows(0.81, 0.45));
  assert.deepEqual(await beside(s, 10), {}, 'a hundred ads later, 19 points under');
});

test('several such facts are one sentence, and a new one is counted over the runs that count it', async () => {
  const s = site();
  await s.runs(1, 4, [portal('site-a', { price: 1 }), portal('site-b', { price: 1 })]);
  const rows = [portal('site-a', { price: 1, build_year: 0.7, condition: 0.84 }), portal('site-b', { price: 1, build_year: 0, condition: 0 })];
  await s.run(5, rows);
  assert.deepEqual(await beside(s, 5), {});
  await s.run(6, rows);
  assert.deepEqual(await beside(s, 6), {
    'site-b': 'Of 100 of its newest ads 0 give the year it was built (Site A: 70), 0 the condition of the home (Site A: 84): look at five of them.' });
});

test('what a portal\'s pages were found not to say is not said again, nor what a mail leaves out, nor how a page bears out its row', async () => {
  const s = site();
  const all = { price: 1, lat: 1, floor: 1, build_year: 1, condition: 1, epc_label: 1, as_listed: 1 };
  await s.runs(1, 3, [portal('site-a', { ...all, lat: 0.7, build_year: 0.7, as_listed: 0.7 }), portal('site-b', { ...all, lat: 0.7 }), portal('site-c', { ...all, condition: 0.44, floor: 0.7 }),
    portal('site-e', { price: 1, epc_label: 0 }, { cells: null, covered: null, missed: null, checked: null, gone: null })]);
  assert.deepEqual(await beside(s, 3), {});
  await s.runs(4, 5, [portal('site-a', all), portal('site-b', { ...all, lat: 0.7, condition: 0.9 }), portal('site-c', { ...all, condition: 0.3, floor: 0.7 })]);
  assert.deepEqual(await beside(s, 5), { 'site-c': 'Of 100 of its newest ads 30 give the condition of the home (Site A: 100): look at five of them.' }, 'a loss on top of it is');
});

test('a year or a condition that twenty ads in a row do not give is no loss that rings: many pages have none', async () => {
  const s = site();
  await s.runs(1, 6, [well({ fill: { price: 1, build_year: 0.7, condition: 0.53 } })]);
  await s.runs(7, 11, [well({ fill: { price: 1, build_year: 0.2, condition: 0.2 } })]);
  assert.deepEqual(s.said(), []);
});

test('a run that failed says nothing of what a portal\'s ads state', async () => {
  const s = site();
  await s.runs(1, 2, [portal('site-a', { price: 1, epc_label: 0.95 }), portal('site-b', { price: 1, epc_label: 0.93 })]);
  await s.run(3, [portal('site-a', { price: 1, epc_label: 0.1 }, { outcome: 'parse_error', detail: 'three pages failed', read: 200 }), portal('site-b', { price: 1, epc_label: 0.93 })]);
  assert.deepEqual(await beside(s, 3), {});
});
