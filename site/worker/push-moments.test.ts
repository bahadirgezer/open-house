// One push per moment, and a quiet night: no
// push goes out from 22:00 to 08:00 in Brussels; at the first send after it, what waited goes out
// as one push. In the day one home due is its own push, as before, and two or more due in the
// same pass (a run's, once its judges are done; one cron run) are one summary that opens Today.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { noteKey } from './alarm.ts';
import * as push from './push.ts';
import worker from './index.ts';
import { markAllRead, unreadMarks, unreadOf } from './store.ts';
import { INPUT, ntfyInbox, post, setStep, taught, testDb, verdict } from './lib/testdb.ts';
import { WRANGLER } from './lib/wrangler-fixture.ts';
import type { Env } from './env.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { SITE } from './push.ts';
import { ALARM } from './lib/site-address.ts';

/** The owner, in the owner's hunt: whose reads these are. */
const OWNERS = { person: OWNER, hunt: OWNER_HUNT };

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// His clock is Brussels': UTC+1 in winter, UTC+2 in summer.
const WINTER = {
  day: Date.UTC(2026, 10, 20, 13, 0),      // Friday 20 November, 14:00
  before: Date.UTC(2026, 10, 20, 20, 59),  // 21:59, the last minute of his day
  dusk: Date.UTC(2026, 10, 20, 21, 0),     // 22:00, his night begins
  burst: Date.UTC(2026, 10, 21, 0, 6),     // 01:06
  late: Date.UTC(2026, 10, 21, 6, 59),     // 07:59
  early: Date.UTC(2026, 10, 21, 6, 0),     // 07:00: the 06:00 UTC trigger, still night in winter
  dawn: Date.UTC(2026, 10, 21, 7, 0),      // 08:00: the 07:00 UTC trigger
};
const SUMMER = {
  before: Date.UTC(2027, 6, 15, 19, 59),   // 21:59 on 15 July
  dusk: Date.UTC(2027, 6, 15, 20, 0),      // 22:00
  burst: Date.UTC(2027, 6, 15, 23, 6),     // 01:06 on 16 July
  late: Date.UTC(2027, 6, 16, 5, 59),      // 07:59
  dawn: Date.UTC(2027, 6, 16, 6, 0),       // 08:00: the 06:00 UTC trigger
  after: Date.UTC(2027, 6, 16, 7, 0),      // 09:00: the 07:00 UTC trigger, already day in summer
};

let up = true;
const inbox = ntfyInbox(() => up);

/** A database where he has calibrated, and his night is his night: the tests elsewhere turn it
 *  off (lib/testdb.ts), since they run at any hour with times picked for other reasons. */
function fresh(): ReturnType<typeof testDb> {
  inbox.length = 0;
  up = true;
  const made = testDb();
  delete (made.env as { QUIET_NIGHT?: string }).QUIET_NIGHT;
  return made;
}

/** The site's clock reads `at` for the rest of this test: an ingest takes its time from it. */
function clock(t: TestContext, at: number): void {
  t.mock.method(Date, 'now', () => at);
}

const PLACES: Array<[string, string, number, number]> = [   // postcode, bedrooms, price, score: five homes,
  ['2801', '2', 379000, 89],   // Heffen, the best           // each at the floor or over (store.ts ALERT_FLOOR)
  ['2811', '3', 423000, 85],   // Hombeek
  ['2812', '3', 415000, 81],   // Muizen
  ['2570', '2', 331000, 79],   // Duffel
  ['2500', '3', 397000, 77],   // Lier
];

const home = (id: string, postcode: string, bedrooms: number, price: number) => ({
  id, postcode, street: 'Teststraat', number: id.replace(/\D/g, '') || '1', price, bedrooms, living_m2: 90, status: 'for_sale',
});

let runs = 0;
interface Run { id: string; kind: string; started: number; status?: string; finished?: number }
/** A run under way at `at`. */
const begun = (at: number): Run => ({ id: `r_${++runs}`, kind: 'normal', started: at - HOUR, status: 'running' });
/** What a run says of itself in a batch of its own, with nothing judged in it. */
async function says(env: Env, run: object): Promise<{ pushed: number }> {
  const res = await post(env, '/api/ingest', { run });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return JSON.parse(text);
}
/** The end of `run`. */
const ended = (env: Env, run: Run, at: number, status = 'done') => says(env, { ...run, status, finished: at, summary: 'judged 5' });
/** One batch as the run sends it: these homes, each judged a final opportunity, in a finished run or in `run`. */
async function judged(env: Env, at: number, homes: Array<{ id: string; postcode: string; bedrooms: number; price: number; score: number }>,
  run: Run = { id: `r_${++runs}`, kind: 'normal', started: at - MIN, finished: at }): Promise<{ pushed: number }> {
  const res = await post(env, '/api/ingest', {
    run, inputs: [INPUT], properties: homes.map((h) => home(h.id, h.postcode, h.bedrooms, h.price)),
    verdicts: homes.map((h) => verdict({ property_id: h.id, tier: 'opportunity', score: h.score, why: `why ${h.id}` })),
  });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return JSON.parse(text);
}

const five = (prefix = 'p_') => PLACES.map(([postcode, beds, price, score], i) => ({ id: `${prefix}${i + 1}`, postcode, bedrooms: Number(beds), price, score }));
// Each claim, and its delivery's hold: a home is held to be sent on its delivery.
const rows = (raw: any) => raw.prepare(`SELECT x.key, x.at, x.sent_at, d.sending_until FROM pushes x LEFT JOIN deliveries d ON d.hunt_id = x.hunt_id AND d.key = x.key
  WHERE x.kind = 'opportunity' ORDER BY x.key`).all() as Array<{ key: string; at: number; sent_at: number | null; sending_until: number | null }>;

// ---------------------------------------------------------------- the day

test('in the day, one home due is its own push, as before; by ntfy it opens Today', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  const res = await judged(env, WINTER.day, [five()[0]!]);
  assert.equal(res.pushed, 1);
  // By ntfy a home's push opens Today, never the home: a home's link opened with no session shows its street.
  assert.deepEqual(inbox, [{ title: 'Opportunity: 2 bed in Heffen', message: '€ 379.000, 2 bedrooms, 90 m². why p_1', click: `${SITE}/?via=push` }]);
  assert.deepEqual(rows(raw).map((r) => [r.key, r.at, r.sent_at]), [['p_1', WINTER.day, WINTER.day]]);
});

test('in the day, five due in one ingest are one push: the best by score, the others by place, and it opens Today', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  const res = await judged(env, WINTER.day, five());
  assert.equal(res.pushed, 1, 'one message');
  assert.deepEqual(inbox, [{
    title: '5 new opportunities',
    message: 'Best: 2 bed in Heffen, € 379.000. Also Hombeek, Muizen, Duffel and Lier.',
    click: `${SITE}/?via=push`,   // Today by its own address: / alone would take a launch back to the last screen
  }]);
  assert.ok(!inbox[0]!.message.includes('Teststraat'), 'no street');
  assert.deepEqual(rows(raw).map((r) => [r.key, r.sent_at]), five().map((h) => [h.id, WINTER.day]), 'every home it covers is marked sent');
});

test('in the day, five due in one cron run are one push too', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  up = false;   // claimed at the ingest, not taken by ntfy
  assert.equal((await judged(env, WINTER.day, five())).pushed, 0);
  assert.equal(rows(raw).filter((r) => r.sent_at === null).length, 5, 'all five wait');
  up = true;
  const res = await push.cron(env, WINTER.day + 17 * MIN);
  assert.deepEqual([res.sent, res.failed], [1, 0]);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0]!.title, '5 new opportunities');
  assert.equal(inbox[0]!.click, `${SITE}/?via=push`);
  assert.ok(rows(raw).every((r) => r.sent_at === WINTER.day + 17 * MIN));
});

test('a batch of eleven is claimed in its own pass, so one push tells of all eleven', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  const towns = ['2801', '2811', '2812', '2570', '2500', '2650', '2640', '2550', '2540', '2610', '2820'];
  await judged(env, WINTER.day, towns.map((postcode, i) => ({ id: `p_${i + 1}`, postcode, bedrooms: 2, price: 300000 + i * 1000, score: 90 - i })));
  assert.equal(rows(raw).length, 11, 'every one claimed at once, timed from this pass');
  assert.ok(rows(raw).every((r) => r.at === WINTER.day && r.sent_at === WINTER.day));
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0]!.title, '11 new opportunities');
  assert.equal(inbox[0]!.message, 'Best: 2 bed in Heffen, € 300.000. Also Hombeek, Muizen, Duffel, Lier, Edegem and 5 more.');
});

test('two homes in one place are said once, with how many', async (t) => {
  const { env } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  await judged(env, WINTER.day, [
    { id: 'p_1', postcode: '2801', bedrooms: 2, price: 379000, score: 81 },
    { id: 'p_2', postcode: '2811', bedrooms: 3, price: 423000, score: 79 },
    { id: 'p_3', postcode: '2811', bedrooms: 2, price: 300000, score: 78 },
    { id: 'p_4', postcode: '2570', bedrooms: 2, price: 331000, score: 77 },
  ]);
  assert.deepEqual(inbox.map((m) => [m.title, m.message]), [['4 new opportunities', 'Best: 2 bed in Heffen, € 379.000. Also 2 in Hombeek and 1 in Duffel.']]);
});

// ---------------------------------------------------------------- the run

// A run hands in its final calls five at a time: told of as they came, 38 homes would be nine pushes in six minutes.
test('the homes of one run are one push, sent with the batch that ends it', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  const run = begun(WINTER.day);
  for (const h of five()) assert.equal((await judged(env, WINTER.day, [h], run)).pushed, 0, `${h.id} waits for the end of the run`);
  assert.deepEqual(inbox, [], 'nothing while it runs');
  assert.deepEqual(rows(raw), [], 'and nothing claimed: looking for homes to tell of was 85% of the rows read while a run judged');
  const end = WINTER.day + 6 * MIN;
  clock(t, end);
  assert.equal((await ended(env, run, end)).pushed, 1, 'one message');
  assert.deepEqual(inbox.map((m) => [m.title, m.message]), [['5 new opportunities', 'Best: 2 bed in Heffen, € 379.000. Also Hombeek, Muizen, Duffel and Lier.']]);
  assert.deepEqual(rows(raw).map((r) => [r.key, r.at, r.sent_at]), five().map((h) => [h.id, end, end]), 'every home of the run, claimed and told of at its end, so none is late');
});

// A collecting run looks after its homes once its judges are done (addresses, places, sun, rooms), which can take over half
// an hour: no home waits for that.
test('a run says its judges are done, and its homes are told of then, not when it ends', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  const run = begun(WINTER.day);
  for (const h of five()) await judged(env, WINTER.day, [h], run);
  const done = WINTER.day + 6 * MIN;
  clock(t, done);
  assert.equal((await says(env, { ...run, judged: true })).pushed, 1, 'one message, with the run still under way');
  assert.deepEqual(inbox.map((m) => m.title), ['5 new opportunities']);
  assert.deepEqual(rows(raw).map((r) => [r.at, r.sent_at]), five().map(() => [done, done]));
  clock(t, done + 40 * MIN);
  assert.equal((await ended(env, run, done + 40 * MIN)).pushed, 0, 'and its end has nothing left to tell');
  assert.equal(inbox.length, 1);
});

test('a run that fails tells of the homes it judged all the same', async (t) => {
  const { env } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  const run = begun(WINTER.day);
  await judged(env, WINTER.day, five().slice(0, 3), run);
  assert.deepEqual(inbox, [], 'nothing while it runs');
  assert.equal((await ended(env, run, WINTER.day, 'failed')).pushed, 1);
  assert.deepEqual(inbox.map((m) => m.title), ['3 new opportunities']);
});

// A backlog's run judges for two hours, over two hourly checks: each told of what was judged so far.
test('while a run is under way the hourly check leaves its homes to it: one push, however long it takes', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  const run = begun(WINTER.day);
  await judged(env, WINTER.day, five().slice(0, 3), run);
  assert.equal((await push.cron(env, WINTER.day + 17 * MIN)).sent, 0, 'it still judges');
  assert.deepEqual(rows(raw), [], 'and nothing is claimed');
  const on = WINTER.day + 40 * MIN;
  clock(t, on);
  await judged(env, on, five().slice(3), run);
  assert.equal((await push.cron(env, WINTER.day + 77 * MIN)).sent, 0, 'nor an hour later');
  const end = WINTER.day + 80 * MIN;
  clock(t, end);
  assert.equal((await ended(env, run, end)).pushed, 1);
  assert.deepEqual(inbox.map((m) => m.title), ['5 new opportunities']);
});

test('what a run that dies leaves behind goes out with the hourly check, once its lease has run out', async (t) => {
  const { env } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  await judged(env, WINTER.day, five().slice(0, 3), begun(WINTER.day));
  assert.equal((await push.cron(env, WINTER.day + 17 * MIN)).sent, 0, 'it may still be judging: it holds the site for 45 minutes after its last word');
  assert.equal((await push.cron(env, WINTER.day + 77 * MIN)).sent, 1);
  assert.deepEqual(inbox.map((m) => m.title), ['3 new opportunities']);
});

test('what is due already goes out with the hourly check while a run is under way', async (t) => {
  const { env } = fresh();
  await taught(env, WINTER.day - HOUR);
  clock(t, WINTER.day);
  up = false;
  await judged(env, WINTER.day, five().slice(0, 2));   // a run that ended while ntfy was down
  inbox.length = 0;
  up = true;
  await judged(env, WINTER.day, five().slice(2), { ...begun(WINTER.day), started: WINTER.day });   // the next one, still judging
  assert.equal((await push.cron(env, WINTER.day + 17 * MIN)).sent, 1);
  assert.deepEqual(inbox.map((m) => m.title), ['2 new opportunities'], 'the first run\u2019s homes alone');
});

// ---------------------------------------------------------------- the night

test('three due at 01:06 are held, and go out at 08:00 as one push that opens Today', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day);
  clock(t, WINTER.burst);
  assert.equal((await judged(env, WINTER.burst, five().slice(0, 3))).pushed, 0);
  assert.equal(inbox.length, 0, 'nothing at 01:06');
  assert.deepEqual(rows(raw).map((r) => [r.key, r.at, r.sent_at]), [['p_1', WINTER.burst, null], ['p_2', WINTER.burst, null], ['p_3', WINTER.burst, null]],
    'claimed when they became opportunities, waiting');
  assert.equal((await push.cron(env, WINTER.burst + 11 * MIN)).sent, 0, 'the hourly check at 01:17 sends nothing either');
  assert.equal(inbox.length, 0);
  const res = await push.morning(env, WINTER.dawn);
  assert.deepEqual([res.sent, res.failed], [1, 0]);
  assert.deepEqual(inbox, [{
    title: '3 new opportunities',
    message: 'Best: 2 bed in Heffen, € 379.000. Also Hombeek and Muizen, all found at 01:06.',
    click: `${SITE}/?via=push`,   // Today by its own address: / alone would take a launch back to the last screen
  }]);
  assert.deepEqual(rows(raw).map((r) => [r.key, r.at, r.sent_at]), [['p_1', WINTER.burst, WINTER.dawn], ['p_2', WINTER.burst, WINTER.dawn], ['p_3', WINTER.burst, WINTER.dawn]]);
  await push.cron(env, WINTER.dawn + 17 * MIN);
  assert.equal(inbox.length, 1, 'the hourly check at 08:17 finds nothing left');
});

test('held homes found at different times say between when', async (t) => {
  const { env } = fresh();
  await taught(env, WINTER.day);
  const [a, b] = five();
  clock(t, WINTER.dusk + 30 * MIN);
  await judged(env, WINTER.dusk + 30 * MIN, [a!]);
  (Date.now as any).mock.mockImplementation(() => WINTER.burst);
  await judged(env, WINTER.burst, [b!]);
  assert.equal(inbox.length, 0);
  await push.morning(env, WINTER.dawn);
  assert.deepEqual(inbox.map((m) => m.message), ['Best: 2 bed in Heffen, € 379.000. Also Hombeek, both found between 22:30 and 01:06.']);
});

test('one home held for the night goes out at 08:00 as its own push', async (t) => {
  const { env } = fresh();
  await taught(env, WINTER.day);
  clock(t, WINTER.burst);
  await judged(env, WINTER.burst, [five()[1]!]);
  assert.equal(inbox.length, 0);
  await push.morning(env, WINTER.dawn);
  assert.deepEqual(inbox.map((m) => [m.title, m.click]), [['Opportunity: 3 bed in Hombeek', `${SITE}/?via=push`]]);
});

test('an alarm waits for the morning too, and goes out on its own', async () => {
  const { env, raw } = fresh();
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', ${WINTER.burst - 30 * HOUR}, ${WINTER.burst - 30 * HOUR}, 'done')`);
  assert.equal((await push.cron(env, WINTER.burst)).silence, 'alarmed', 'claimed at 01:06');
  assert.equal(inbox.length, 0, 'and not sent');
  await push.morning(env, WINTER.dawn);
  assert.deepEqual(inbox.map((m) => m.title), [`${ALARM}no run finished for 24 h`]);
});

test('a note from the run at night is held, and the answer is as before', async (t) => {
  const { env } = fresh();
  clock(t, WINTER.burst);
  const res = await post(env, '/api/notify', { kind: 'weekly', key: noteKey('weekly', WINTER.burst) });
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(await res.json() as object).sort(), ['claimed', 'ok', 'sent']);
  assert.equal(inbox.length, 0);
  await push.morning(env, WINTER.dawn);
  assert.deepEqual(inbox.map((m) => m.title), ["The week's note"]);
});

// ---------------------------------------------------------------- his clock, summer and winter

test('the night is 22:00 to 08:00 in Brussels, in winter and in summer', () => {
  const env = {} as Env;   // live: nothing set, so his night holds
  for (const [season, at, isNight] of [
    ['winter', WINTER.day, false], ['winter', WINTER.before, false], ['winter', WINTER.dusk, true], ['winter', WINTER.burst, true],
    ['winter', WINTER.early, true], ['winter', WINTER.late, true], ['winter', WINTER.dawn, false],
    ['summer', SUMMER.before, false], ['summer', SUMMER.dusk, true], ['summer', SUMMER.burst, true], ['summer', SUMMER.late, true],
    ['summer', SUMMER.dawn, false], ['summer', SUMMER.after, false],
    // the mornings the clocks change: 08:00 is 06:00 UTC on 28 March 2027 and 07:00 UTC on 25 October 2026
    ['spring forward', Date.UTC(2027, 2, 28, 5, 59), true], ['spring forward', Date.UTC(2027, 2, 28, 6, 0), false],
    ['fall back', Date.UTC(2026, 9, 25, 6, 59), true], ['fall back', Date.UTC(2026, 9, 25, 7, 0), false],
  ] as Array<[string, number, boolean]>) {
    assert.equal(push.night(env, at), isNight, `${season}, ${new Date(at).toISOString()}`);
  }
  assert.equal(push.night({ QUIET_NIGHT: 'off' } as Env, WINTER.burst), false, 'a test or a local Worker may turn it off');
});

test('in winter the 06:00 UTC trigger finds it night and sends nothing; the 07:00 one is 08:00 and sends', async (t) => {
  const { env } = fresh();
  await taught(env, WINTER.day);
  clock(t, WINTER.burst);
  await judged(env, WINTER.burst, five().slice(0, 3));
  assert.equal((await push.morning(env, WINTER.early)).sent, 0);
  assert.equal(inbox.length, 0, 'at 07:00 in Brussels it is still night');
  assert.equal((await push.morning(env, WINTER.dawn)).sent, 1);
  assert.equal(inbox.length, 1);
});

test('in summer the 06:00 UTC trigger is 08:00 and sends; the 07:00 one finds nothing to do', async (t) => {
  const { env, raw } = fresh();
  await taught(env, SUMMER.burst - DAY);
  clock(t, SUMMER.burst);
  await judged(env, SUMMER.burst, five().slice(0, 3));
  assert.equal(inbox.length, 0);
  assert.equal((await push.morning(env, SUMMER.dawn)).sent, 1);
  assert.deepEqual(inbox.map((m) => m.message), ['Best: 2 bed in Heffen, € 379.000. Also Hombeek and Muizen, all found at 01:06.']);
  assert.ok(rows(raw).every((r) => r.sent_at === SUMMER.dawn));
  assert.equal((await push.morning(env, SUMMER.after)).sent, 0);
  assert.equal(inbox.length, 1);
});

test('the scheduled event picks its job by its cron: the morning one only sends', async (t) => {
  const { env, raw, calls } = fresh();
  await taught(env, WINTER.day);
  clock(t, WINTER.burst);
  await judged(env, WINTER.burst, five().slice(0, 2));
  // A home that became an opportunity without a claim yet, a run long silent, a home with no
  // address key: what the hourly check would claim, alarm and tidy. The morning does none of it.
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_x', 'normal', ${WINTER.burst}, ${WINTER.burst}, 'done');
            INSERT INTO properties (id, postcode, price, status, first_seen, last_seen) VALUES ('p_9', '2800', 300000, 'for_sale', 1, 1);
            INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
              VALUES ('p_9:r_x:final', 'p_9', 'r_x', ${WINTER.burst}, 'final', 'opportunity', 80, 'unclaimed', '${INPUT.hash}', 'jv1', 'test');
            UPDATE runs SET started = ${WINTER.burst - 40 * HOUR}, finished = ${WINTER.burst - 40 * HOUR}`);
  (Date.now as any).mock.mockImplementation(() => WINTER.dawn);
  calls();
  await worker.scheduled({ cron: push.MORNING, scheduledTime: WINTER.dawn } as ScheduledController, env);
  const spent = calls();
  assert.deepEqual(inbox.map((m) => m.title), ['2 new opportunities']);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE key = 'p_9' OR kind <> 'opportunity'`).get()!.n, 0, 'no claim and no alarm');
  assert.ok(spent <= 4, `${spent} calls to the database: what is due, taken, sent`);
  await worker.scheduled({ cron: push.HOURLY, scheduledTime: WINTER.dawn + 17 * MIN } as ScheduledController, env);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE key = 'p_9'`).get()!.n, 1, 'the hourly check claims it');
});

test('the triggers in the site’s settings are the hourly check and the two mornings, 06:00 and 07:00 UTC', () => {
  for (const { name, text } of WRANGLER) {
    const crons = JSON.parse(/"crons":\s*(\[[^\]]*\])/.exec(text)![1]!) as string[];
    assert.deepEqual(crons, [push.HOURLY, push.MORNING], name);
  }
  assert.equal(push.MORNING, '0 6,7 * * *');
});

// ---------------------------------------------------------------- failure, and never twice

test('a summary ntfy refused keeps every home it covered due, and the next pass sends it once', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day);
  clock(t, WINTER.burst);
  await judged(env, WINTER.burst, five().slice(0, 3));
  up = false;
  const res = await push.morning(env, WINTER.dawn);
  assert.deepEqual([res.sent, res.failed], [0, 1]);
  assert.ok(rows(raw).every((r) => r.sent_at === null && r.sending_until === null), 'due again, and free to take');
  up = true;
  assert.equal((await push.cron(env, WINTER.dawn + 17 * MIN)).sent, 1);
  assert.deepEqual(inbox.map((m) => m.title), ['3 new opportunities']);
  assert.ok(rows(raw).every((r) => r.sent_at === WINTER.dawn + 17 * MIN));
  assert.equal((await push.cron(env, WINTER.dawn + 77 * MIN)).sent, 0);
  assert.equal(inbox.length, 1);
});

test('nothing is sent twice: two passes at the same moment send one summary, and a home a summary told of is never pushed again', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day);
  clock(t, WINTER.burst);
  await judged(env, WINTER.burst, five());
  const slow = (async (...a: Parameters<typeof fetch>) => { await new Promise((r) => setTimeout(r, 30)); return globalThis.fetch(...a); }) as typeof fetch;
  const both = await Promise.all([push.morning(env, WINTER.dawn, slow), push.sendDue(env, WINTER.dawn, push.ROOM, slow)]);
  assert.equal(both[0]!.sent + both[1]!.sent, 1);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0]!.title, '5 new opportunities');
  // Judged again, and another batch with one new home: only the new one is pushed.
  (Date.now as any).mock.mockImplementation(() => WINTER.dawn + HOUR);
  await judged(env, WINTER.dawn + HOUR, [...five().map((h) => ({ ...h, score: h.score + 1 })), { id: 'p_6', postcode: '2650', bedrooms: 2, price: 347000, score: 80 }]);
  await push.cron(env, WINTER.dawn + 77 * MIN);
  assert.deepEqual(inbox.map((m) => m.title), ['5 new opportunities', 'Opportunity: 2 bed in Edegem']);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE sent_at IS NULL`).get()!.n, 0);
});

test('a held home he passes on before the morning is left out of it', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day);
  clock(t, WINTER.burst);
  await judged(env, WINTER.burst, five().slice(0, 3));
  setStep(raw, 'p_1', 'passed');
  await push.morning(env, WINTER.dawn);
  assert.deepEqual(inbox.map((m) => [m.title, m.message]), [['2 new opportunities', 'Best: 3 bed in Hombeek, € 423.000. Also Muizen, both found at 01:06.']]);
});

// ---------------------------------------------------------------- Today: unread from when it became an opportunity

test('a held home, and one a summary told of, is unread from when it became an opportunity, not from the push', async (t) => {
  const { env, raw } = fresh();
  await taught(env, WINTER.day);
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(WINTER.before - HOUR));
  clock(t, WINTER.burst);
  await judged(env, WINTER.burst, five().slice(0, 3));          // held at 01:06
  // He opens Today before the morning push: the held homes are unread already.
  const told = async (at: number) => unreadOf(await unreadMarks(env, OWNERS, at), at).filter((u) => u.what === 'opportunity').map((u) => [u.id, u.at]).sort();
  assert.deepEqual(await told(WINTER.burst + 10 * MIN), [['p_1', WINTER.burst], ['p_2', WINTER.burst], ['p_3', WINTER.burst]]);
  await push.morning(env, WINTER.dawn);                           // one summary covers them
  assert.equal(inbox.length, 1);
  assert.deepEqual(await told(WINTER.dawn + 5 * MIN), [['p_1', WINTER.burst], ['p_2', WINTER.burst], ['p_3', WINTER.burst]],
    'at 08:05 the three are unread, timed 01:06, not 08:00');
  assert.equal((await unreadMarks(env, OWNERS, WINTER.dawn + 5 * MIN)).latest, WINTER.burst, 'the newest news: what All read says it came at');
  await markAllRead(env, OWNERS, WINTER.dawn + 5 * MIN, WINTER.dawn + 6 * MIN, '/');   // he reads them all at 08:05
  // A summary in the day: two more, told at 14:00; he looks at 14:10.
  (Date.now as any).mock.mockImplementation(() => WINTER.dawn + 6 * HOUR);
  await judged(env, WINTER.dawn + 6 * HOUR, five().slice(3));
  assert.deepEqual(inbox.map((m) => m.title), ['3 new opportunities', '2 new opportunities']);
  assert.deepEqual(await told(WINTER.dawn + 6 * HOUR + 10 * MIN), [['p_4', WINTER.dawn + 6 * HOUR], ['p_5', WINTER.dawn + 6 * HOUR]],
    'the two are unread; the three he read at 08:05 are not');
  assert.equal((await unreadMarks(env, OWNERS, WINTER.dawn + 6 * HOUR + 10 * MIN)).latest, WINTER.dawn + 6 * HOUR);
});
