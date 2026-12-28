// Five weeks of runs through the hourly check as the Worker runs it, hour by hour: what each rule of faults.ts would have
// said, and when. A noisy alarm is worse than none, so this is the whole list. A rule or a threshold that changes what is
// on it shows here, before it shows on somebody's phone.
//
// The weeks are made up: two runs a day, sources that find a few homes more or less each time, and what went wrong
// on the days said in WEEKS. The first run is on the hunt's first day, 2 Nov 2026, a Monday.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import './lib/sources-fixture.ts';
import { besideIn, HOUR, replay, type Health, type Run } from './lib/runs-fixture.ts';

const DAY = 24 * HOUR;
const FIRST = Date.UTC(2026, 10, 2);
/** 08:05 and 13:05 in Belgium, each an hour long: what the morning's run shows is said at 09:17, the afternoon's at 14:17. */
const MORNING = 7 * HOUR + 5 * 60_000, NOON = 12 * HOUR + 5 * 60_000;
/** The search is changed on 20 Nov, before the afternoon's run: from four postcodes to three, houses and apartments each. */
const SMALLER = Date.UTC(2026, 10, 20, 10);
const SEARCHES = [FIRST, SMALLER];

/** What each source returns on an ordinary day, before the search is smaller and after it; and never quite the same twice. */
const USUAL: Record<string, [number, number]> = { 'site-a': [400, 220], 'site-b': [300, 165], 'site-c': [200, 110] };
const SWAY = [0, 0.06, -0.04, 0.09, -0.07];
const FILL = { price: 1, postcode: 1, bedrooms: 1, living_m2: 0.98, epc_label: 0.95, lat: 1, photos: 1, description: 1 };

function ordinary(day: number, noon: boolean): Run {
  const started = FIRST + day * DAY + (noon ? NOON : MORNING);
  const smaller = started > SMALLER, parts = smaller ? 6 : 8;
  const health = Object.entries(USUAL).map(([source, seen]): Health => {
    const n = Math.round(seen[Number(smaller)]! * (1 + SWAY[(2 * day + Number(noon)) % 5]!));
    return { source, outcome: 'ok', detail: '', fill: FILL, requests: 40, results: n, seen: n, read: 12, parse_failures: 0, blocks: 0,
      cells: parts, covered: parts, missed: 5, checked: 5, gone: 5 };
  });
  // The one that is read from its mails: they come in the night, so the afternoon's run finds none.
  health.push({ source: 'site-e', outcome: 'ok', detail: '', fill: {}, requests: 0, results: noon ? 0 : 2, seen: noon ? 0 : 2, read: 0, parse_failures: 0, blocks: 0,
    cells: null, covered: null, missed: null, checked: null, gone: null });
  const ok = { outcome: 'ok', left: 0, line: 'done' };
  return { id: `r_${day}${noon ? 'b' : 'a'}`, kind: 'normal', status: 'done', started, finished: started + HOUR, health, steps: { load: ok, dedupe: ok, addresses: ok, place: ok },
    report: { judged: 20, new: 12, waiting: 0, unchecked: 0 }, read: [['2800', 'assess', 4], ['2000', 'assess', 2], ['2000', 'screen', 14]] };
}
const of = (r: Run, source: string) => r.health!.find((h) => h.source === source)!;
const change = (r: Run, source: string, to: (h: Health) => object) => void Object.assign(of(r, source), to(of(r, source)));

/** What went wrong: from the first run to the last; "9a" is the morning of 9 Nov, "9b" its afternoon. */
const WEEKS: Array<{ from: string; to: string; put: (r: Run) => void }> = [
  // Once is nothing: half of one source's homes on 5 Nov, and no answer from another on 25 Nov.
  { from: '5b', to: '5b', put: (r) => change(r, 'site-b', (h) => ({ seen: Number(h.seen) / 2, results: Number(h.results) / 2, covered: 4 })) },
  { from: '25b', to: '25b', put: (r) => change(r, 'site-a', () => ({ outcome: 'http_error', detail: 'HTTP 502', seen: 0, results: 0, read: 0, covered: 0 })) },
  // A source's ads cannot be read, two runs.
  { from: '9b', to: '10a', put: (r) => change(r, 'site-c', () => ({ outcome: 'parse_error', detail: 'no ad could be read on three pages in a row', seen: 40, results: 40, read: 0, covered: null })) },
  // One part of the search is larger than what a source shows of it, from 12 to 14 Nov.
  { from: '12a', to: '14b', put: (r) => change(r, 'site-b', () => ({ covered: 7, detail: 'not read to the end: 2000 apartment' })) },
  // The maps do not answer, three runs.
  { from: '16b', to: '17b', put: (r) => { r.steps = { ...r.steps, place: { outcome: 'stopped', left: 240, line: 'a map service did not answer' } }; } },
  // A source is down, and comes back with half its homes and pages that do not end; mended on 30 Nov.
  { from: '26b', to: '27a', put: (r) => change(r, 'site-c', () => ({ outcome: 'http_error', detail: 'HTTP 502', seen: 0, results: 0, read: 0, covered: 0 })) },
  { from: '27b', to: '29b', put: (r) => change(r, 'site-c', () => ({ seen: 55, results: 55, covered: 0 })) },
];
/** No run from the afternoon of 21 Nov to the 23rd. */
const ASLEEP = ['21b', '23b'];
const when = (run: string) => FIRST + (parseInt(run) - 2) * DAY + (run.endsWith('b') ? NOON : MORNING);

const runs: Run[] = [];
for (let day = 0; day < 35; day++) for (const noon of [false, true]) {
  const r = ordinary(day, noon);
  if (r.started >= when(ASLEEP[0]!) && r.started <= when(ASLEEP[1]!)) continue;
  for (const { from, to, put } of WEEKS) if (r.started >= when(from) && r.started <= when(to)) put(r);
  runs.push(r);
}
const END = FIRST + 35 * DAY;

test('five weeks of runs raise these alarms and no other', async () => {
  assert.deepEqual(await replay(runs, FIRST, END, SEARCHES), [
    "10 Nov, 09:17 Site C's pages changed: Its pages could not be read two runs running: no ad could be read on three pages in a row.",
    // Four runs, 12 Nov to the afternoon of the 13th: a day and more.
    '13 Nov, 14:17 Site B cannot read 1 town: It has not read these parts of your search to the end in 4 runs: 2000 apartment.',
    '17 Nov, 14:17 The look-up of places keeps stopping: Three runs running it stopped before its end. New homes still arrive and are judged; 240 homes wait for their noise and flood facts.',
    // 20 Nov: with one postcode fewer there are little more than half the homes, and that is no fault of any source.
    // The run of 21 Nov began at 08:05 and ended at 09:05: a day after its end, and a day and a half after its start.
    '22 Nov, 09:17 no run finished for 24 h: The last run to finish ended 2026-11-21 08:05 UTC. Nothing has been checked since.',
    '22 Nov, 20:17 nothing collected for 36 h: The last run that read a source started 2026-11-21 07:05 UTC. No run since then read one, so no new listing has been seen.',
    '27 Nov, 09:17 Site C needs a look: It ended "http_error" two runs running: HTTP 502.',
    // Usually 110: the middle one of its seven good runs since the search changed (102, 106, 106, 110, 117, 120, 120).
    '28 Nov, 09:17 Site C misses homes: It read 0 of the 6 parts of your search to the end, usually 6. Its searches returned 55 rows, usually 110.',
  ]);
});

test('in the five weeks no portal is set against another without a cause', () => {
  assert.deepEqual(besideIn(runs), []);
  const lost = structuredClone(runs);   // only Site A loses descriptions
  for (const r of lost) of(r, 'site-a').fill = { ...FILL, description: 0.7 };
  assert.deepEqual(besideIn(lost), ['6 Nov site-a: a text'], 'said once 100 ads of each are read, twelve a run: in the ninth run');
});

// ---------------------------------------------------------------- the same weeks with a fault put in them

const PLANTED = Date.UTC(2026, 11, 2, 3);   // from the first run of 2 Dec on, after two days in which every source was well
const LAST = PLANTED + 3 * DAY;
/** What is said within three days when every run from 2 Dec on is changed by `fault`. */
async function planted(fault: (r: Run, n: number) => void): Promise<string[]> {
  const list = structuredClone(runs).filter((r) => r.started < LAST);
  list.filter((r) => r.started > PLANTED).forEach(fault);
  return replay(list, PLANTED - 12 * HOUR, LAST, SEARCHES);
}

test('a third of a search gone, its own count agreeing, is said by the ads that are still for sale', async () => {
  const said = await planted((r, n) => change(r, 'site-a', () => (n < 2 ? {} : { checked: 30, gone: 5 })));
  assert.deepEqual(said, ['3 Dec, 09:17 Site A misses homes: Of the last 30 ads its searches no longer returned, 5 were gone by their own pages. The others are for sale, or could not be read.']);
});

test('a town whose name one portal stops knowing is said, by name, after two days', async () => {
  const said = await planted((r) => change(r, 'site-b', () => ({ covered: 5, detail: 'no search at 2801-heffen; not read to the end: 2801 house' })));
  assert.deepEqual(said, ['3 Dec, 14:17 Site B cannot read 1 town: It has not read these parts of your search to the end in 4 runs: 2801 house.']);
});

test('a page of thirty where there were sixty is said the second run', async () => {
  const said = await planted((r) => change(r, 'site-a', () => ({ covered: 0, seen: 110, results: 110, outcome: 'parse_error',
    detail: "none of its 6 searches was read to the end by the portal's own count" })));
  assert.deepEqual(said, ["2 Dec, 14:17 Site A's pages changed: Its pages could not be read two runs running: none of its 6 searches was read to the end by the portal's own count."]);
});

test('judges whose every answer is refused are said the second run', async () => {
  const said = await planted((r) => { r.report = { judged: 0, new: 20, waiting: 600, unchecked: 900 }; });
  assert.deepEqual(said, ['2 Dec, 14:17 The judges have nearly stopped: The last two runs judged 0 and 0 homes, and 1500 wait.']);
});

test('a new town the guidance does not name is said the hour its first homes are left out', async () => {
  const said = await planted((r, n) => { if (n === 1) r.read = [...(r.read ?? []), ['2300', 'screen', 31], ['2310', 'screen', 6]]; });
  assert.deepEqual(said, ['2 Dec, 14:17 No home around Turnhout gets through: The screener left out all 37 homes it read there (2300, 2310), and none ever got through. Does the guidance name the area?']);
});

test('with no fault put in, those days say nothing', async () => {
  assert.deepEqual(await planted(() => undefined), []);
});

test('half the homes of one source gone for one run alone is said to nobody', async () => {
  assert.deepEqual(await planted((r, n) => { if (n === 1) change(r, 'site-a', () => ({ covered: 3, seen: 110, results: 110 })); }), []);
});
