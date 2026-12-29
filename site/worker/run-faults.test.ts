// A run can finish with steps stuck, homes refused, judges idle or a whole area screened out.
// Check which faults reach the phone and which appear only on Health.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cron, runReport } from './push.ts';
import { ntfyInbox, post, seedHunt, testDb } from './lib/testdb.ts';
import { HELD_BACK, UPKEEP_STEPS } from './store.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { ALARM } from './lib/site-address.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 18, 6);
const at = (n: number) => T0 + n * 12 * HOUR;
const source = { source: 'site-a', requests: 60, results: 2400, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '', seen: 2400, read: 100, fill: { price: 1 }, cells: 50, covered: 50, missed: 2, checked: 2, gone: 2 };
const step = (outcome: string, left: number | null, line: string) => ({ outcome, done: 0, asked: 3, left, pairs: 0, line });
const stuck = { outcome: 'stopped', done: 0, asked: 10, left: 200, pairs: 0,
  line: '10 lookups: 0 complete, 10 incomplete; 200 still queued; stopped: test map timed out on 10 consecutive requests' };
const fine = step('ok', 0, '44 looked up: 44 complete');
const report = (judged: number, waiting: number, over: object = {}) => ({ hunt: OWNER_HUNT, judged, new: 3, waiting, unchecked: 0, places: 1, only: false, ...over });

function site() {
  const inbox = ntfyInbox();
  const { env, raw, between } = testDb();
  const run = async (n: number, over: { steps?: object; reports?: object[]; health?: object[]; only?: string; hours?: number } = {}) => {
    const { steps = { dedupe: fine }, reports = [report(80, 300)], health = [source], only, hours = 0 } = over;
    const started = at(n) + hours * HOUR;
    const res = await post(env, '/api/ingest', { run: { id: hours ? `r_${n}_${hours}` : `r_${n}`, kind: 'normal', started, finished: started + 70 * MIN, ...(Object.keys(steps).length ? { steps } : {}), ...(only ? { only } : {}) }, reports, health });
    assert.equal(res.status, 200, await res.text());
    await cron(env, started + 77 * MIN);
  };
  const said = () => inbox.map((m) => `${m.title}: ${m.message}`);
  return { env, raw, between, inbox, run, said };
}

// ---------------------------------------------------------------- a step that stays stuck

test('a step that stops early three runs running is said once, with how many homes wait and why', async () => {
  const s = site();
  await s.run(1, { steps: { place: stuck } });
  await s.run(2, { steps: { place: stuck } });
  assert.deepEqual(s.said(), []);
  await s.run(3, { steps: { place: stuck } });
  assert.deepEqual(s.said(), [`${ALARM}The look-up of places keeps stopping: Three runs running it stopped before its end. New homes still arrive and are judged; 200 homes wait for their noise and flood facts.`]);
  for (let n = 4; n <= 9; n++) await s.run(n, { steps: { place: stuck } });
  assert.equal(s.inbox.length, 1);
});

test('the hours of sun are a step like the others: three runs that stop early are said', async () => {
  const s = site();
  for (const n of [1, 2, 3]) await s.run(n, { steps: { place: fine, sun: { ...stuck, left: 4_097 } } });
  assert.deepEqual(s.said(), [`${ALARM}The hours of sun keep stopping: Three runs running it stopped before its end. New homes still arrive and are judged; 4097 homes wait for their hours of sun.`]);
});

/** The steps the site holds back, as a test wants them and until it ends, whichever they are in this version. */
function holding(t: { after: (then: () => void) => void }) {
  const was = [...HELD_BACK];
  const hold = (...steps: string[]) => { HELD_BACK.splice(0, HELD_BACK.length, ...steps); };
  t.after(() => hold(...was));
  return hold;
}

test('the reading of homes is a step like the others, but nothing rings for it while the site holds it back', async (t) => {
  const [s, hold] = [site(), holding(t)];
  const readings = { ...stuck, left: 111 };
  const words = `${ALARM}The reading of homes from their photos keeps stopping: Three runs running it stopped before its end. New homes still arrive and are judged; 111 homes wait for their rooms to be read.`;
  hold();
  for (const n of [1, 2, 3]) await s.run(n, { steps: { place: fine, readings } });
  assert.deepEqual(s.said(), [words]);
  hold('readings');                        // a pass by hand says the step, and so do the runs from before
  for (const n of [4, 5, 6]) await s.run(n, { steps: { place: fine, readings } });
  assert.equal(s.inbox.length, 1);
  assert.deepEqual((await runReport(s.env)).faults, []);
  hold();
  await s.run(7, { steps: { place: fine, readings } });
  assert.deepEqual(s.said(), [words, words], 'and it rings anew once runs are told to take it again');
});

test('every step a run may say has an alarm of its own', async (t) => {
  const s = site();
  holding(t)();
  for (const n of [1, 2, 3]) await s.run(n, { steps: Object.fromEntries(UPKEEP_STEPS.map((name) => [name, stuck])) });
  assert.deepEqual((await runReport(s.env)).faults.map((f) => f.key).sort(), UPKEEP_STEPS.map((name) => `step:${name}`).sort());
});

test('a step that did its work between two that stopped is not stuck; one that works now and then rings once', async () => {
  const s = site();
  for (const [n, place] of [[1, stuck], [2, stuck], [3, fine], [4, stuck], [5, stuck]] as const) await s.run(n, { steps: { place } });
  assert.deepEqual(s.said(), []);
  await s.run(6, { steps: { place: stuck } });
  assert.equal(s.inbox.length, 1);
  for (const [n, place] of [[7, fine], [8, stuck], [9, stuck], [10, stuck], [11, fine], [12, fine], [13, stuck], [14, stuck], [15, stuck]] as const) await s.run(n, { steps: { place } });
  assert.equal(s.inbox.length, 1, 'the maps that answer one run in four are the same fault still');
  for (const n of [16, 17, 18]) await s.run(n, { steps: { place: fine } });
  for (const n of [19, 20, 21]) await s.run(n, { steps: { place: stuck } });
  assert.equal(s.inbox.length, 2, 'three good runs make it well');
});

test('a run that does not say the step is no run in which it worked, nor one in which it did not', async () => {
  const s = site();
  await s.run(1, { steps: { place: stuck } });
  await s.run(2, { steps: { place: stuck } });
  await s.run(3, { steps: { dedupe: fine } });       // it stopped before its look-ups
  assert.deepEqual(s.said(), []);
  await s.run(4, { steps: { place: stuck } });
  assert.equal(s.inbox.length, 1);
});

test('only the last two days count: what a step did before them is another matter', async () => {
  const s = site();
  await s.run(1, { steps: { place: stuck } });
  await s.run(2, { steps: { place: stuck } });
  for (const n of [3, 4, 5]) await s.run(n, { steps: { dedupe: fine } });
  await s.run(6, { steps: { place: stuck } });
  assert.deepEqual(s.said(), []);
});

test('a new hunt\'s own catch-up is no run of the schedule', async () => {
  const s = site();
  await s.run(1);
  for (const n of [2, 3]) await s.run(n, { only: OWNER_HUNT, steps: { dedupe: fine, place: stuck }, reports: [report(0, 900, { only: true })] });
  await s.run(4, { steps: { place: stuck } });
  assert.deepEqual(s.said(), []);
});

test('three looks in one afternoon are not three runs running', async () => {
  const s = site();
  await s.run(1, { steps: { place: stuck } });
  for (const hours of [2, 4]) await s.run(1, { steps: { place: stuck }, hours });
  assert.deepEqual(s.said(), []);
  await s.run(2, { steps: { place: stuck } });
  assert.equal(s.inbox.length, 1);
});

test('each step is said by itself, and a skipped one is as stuck as a stopped one', async () => {
  const s = site();
  const skipped = step('skipped', null, "skipped: the site's homes could not be read: server_error");
  for (let n = 1; n <= 3; n++) await s.run(n, { steps: { place: stuck, addresses: skipped, dedupe: fine } });
  assert.deepEqual(s.said().sort(), [
    `${ALARM}The look-up of addresses keeps stopping: Three runs running it did not run. New homes still arrive and are judged.`,
    `${ALARM}The look-up of places keeps stopping: Three runs running it stopped before its end. New homes still arrive and are judged; 200 homes wait for their noise and flood facts.`,
  ]);
});

const refused = (homes: number) => step('stopped', homes, `190 listings read; stopped: the site refused ${homes}: home p_1: refused (HTTP 409): another home holds its address`);

test('a home or two the site will not store is for the Health page: true, and nothing to do about it on a phone', async () => {
  const s = site();
  for (let n = 1; n <= 6; n++) await s.run(n, { steps: { load: refused(2) } });
  assert.deepEqual(s.said(), []);
  const { faults } = await runReport(s.env);
  assert.deepEqual(faults.map((f) => [f.title, f.said, f.quiet]), [['Some homes are not updated', 'Three runs running the site refused 2 homes: their new prices and photos are not seen.', true]]);
  assert.match(faults[0]!.why!, /another home holds its address/);
});

test('ten homes or more refused, run after run, is a rule that broke, and is pushed', async () => {
  const s = site();
  for (let n = 1; n <= 3; n++) await s.run(n, { steps: { load: refused(14) } });
  assert.deepEqual(s.said(), [`${ALARM}Some homes are not updated: Three runs running the site refused 14 homes: their new prices and photos are not seen.`]);
});

test('a refusal of something other than a home says so, and counts no home', async () => {
  const s = site();
  for (let n = 1; n <= 3; n++) await s.run(n, { steps: { load: step('stopped', 0, '190 listings read; stopped: the site refused 1: health 3: refused (HTTP 400)') } });
  assert.deepEqual((await runReport(s.env)).faults.map((f) => f.said), ['Three runs running the site refused part of what was read.']);
  assert.deepEqual(s.said(), []);
});

// ---------------------------------------------------------------- judges that judge nothing

test('two runs that judge next to nothing while homes wait are said', async () => {
  const s = site();
  await s.run(1);
  await s.run(2, { reports: [report(0, 400)] });
  assert.deepEqual(s.said(), []);
  await s.run(3, { reports: [report(2, 480)] });
  assert.deepEqual(s.said(), [`${ALARM}The judges have nearly stopped: The last two runs judged 0 and 2 homes, and 480 wait.`]);
});

test('few homes judged because few are left is a quiet day, not a fault', async () => {
  const s = site();
  await s.run(1);
  for (let n = 2; n <= 5; n++) await s.run(n, { reports: [report(3, 0)] });
  assert.deepEqual(s.said(), []);
});

test('runs that report no hunt at all, where they used to, judged none', async () => {
  const s = site();   // its guidance or its search could not be read, so the hunt was passed over
  await s.run(1);
  await s.run(2, { reports: [] });
  await s.run(3, { reports: [] });
  assert.match(s.said()[0]!, /The judges have nearly stopped: The last two runs judged no home for any hunt/);
});

test('loads made by hand judge nothing, and are no run that failed to', async () => {
  const s = site();
  await s.run(1);
  await s.run(2, { steps: {}, reports: [] });   // `house load`: its sources' health, no step and no report
  await s.run(3, { steps: {}, reports: [] });
  assert.deepEqual(s.said(), []);
});

test('the first run that reports on a hunt is not set against runs that never did', async () => {
  const s = site();
  for (let n = 1; n <= 3; n++) await s.run(n, { reports: [] });
  await s.run(4, { reports: [report(0, 400)] });
  assert.deepEqual(s.said(), []);
});

test('a site whose runs never reported on a hunt says nothing of it', async () => {
  const s = site();
  for (let n = 1; n <= 4; n++) await s.run(n, { reports: [] });
  assert.deepEqual(s.said(), []);
});

// ---------------------------------------------------------------- an area screened out whole

/** `n` homes of `postcode` with a verdict of `stage` in run `run`. */
function judged(raw: any, run: number, postcode: string, stage: string, n: number, models = 'sonnet') {
  raw.exec(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES ('h', '{}', 1)`);
  for (let i = 0; i < n; i++) {
    const id = `p_${postcode}_${stage}_${run}_${i}`;
    raw.prepare(`INSERT INTO properties (id, postcode, first_seen, last_seen) VALUES (?, ?, ?, ?)`).run(id, postcode, at(run), at(run));
    raw.prepare(`INSERT INTO verdicts (id, property_id, stage, at, tier, score, why, run_id, hunt_id, models, input_hash, judge_version, current)
                 VALUES (?, ?, ?, ?, ?, ?, 'x', ?, '${OWNER_HUNT}', ?, 'h', 'j', 1)`).run(`v_${id}`, id, stage, at(run), stage === 'screen' ? 'no' : 'maybe', stage === 'screen' ? 0 : 60, `r_${run}`, models);
  }
}
const FEW = [report(80, 0)];

test('an area of which the screener let no home through, ever, is said once while it stands', async () => {
  const s = site();
  await s.run(1, { reports: FEW });
  judged(s.raw, 1, '2800', 'assess', 5);
  await s.run(2, { reports: FEW });
  judged(s.raw, 2, '2000', 'screen', 17);
  judged(s.raw, 2, '2050', 'screen', 3);
  await cron(s.env, at(2) + 137 * MIN);
  assert.deepEqual(s.said(), [`${ALARM}No home around Antwerp gets through: The screener left out all 20 homes it read there (2000, 2050), and none ever got through. Does the guidance name the area?`]);
  await s.run(3, { reports: FEW });
  judged(s.raw, 3, '2000', 'screen', 14);
  judged(s.raw, 3, '2200', 'screen', 21);
  await cron(s.env, at(3) + 137 * MIN);
  assert.equal(s.inbox.length, 1);
  assert.deepEqual((await runReport(s.env)).faults.map((f) => f.title), ['No home around Antwerp and 1 other area gets through'], 'and Health names the other too');
});

test('an area that stays shut is on Health for two days of runs, and its homes add up over them', async () => {
  const s = site();
  await s.run(1, { reports: FEW });
  judged(s.raw, 1, '2800', 'assess', 5);
  for (const n of [2, 3]) {
    await s.run(n, { reports: FEW });
    judged(s.raw, n, '2000', 'screen', 10);        // ten a run: neither says enough alone
    await cron(s.env, at(n) + 137 * MIN);
  }
  assert.match(s.said()[0]!, /left out all 20 homes it read there \(2000\)/);
  await s.run(4, { reports: FEW });
  assert.deepEqual((await runReport(s.env)).faults.map((f) => f.title), ['No home around Antwerp gets through'], 'the run after it left none out there, and it is still to read');
});

test('a dozen homes of a new town left out may be a dozen homes to leave out', async () => {
  const s = site();
  await s.run(1, { reports: FEW });
  judged(s.raw, 1, '2000', 'assess', 42);
  judged(s.raw, 1, '2200', 'screen', 13);
  judged(s.raw, 1, '2300', 'screen', 11);
  await cron(s.env, at(1) + 137 * MIN);
  assert.deepEqual(s.said(), []);
});

test('an area another hunt has homes in is still shut in this one', async () => {
  const s = site();
  seedHunt(s.raw, { id: 'h_mommommomm', name: 'Mom & Dad', members: [[OWNER, true, 1]] });
  await s.run(1, { reports: FEW });
  judged(s.raw, 1, '2300', 'screen', 22);
  s.raw.exec(`INSERT INTO verdicts (id, property_id, stage, at, tier, score, why, run_id, hunt_id, models, input_hash, judge_version, current)
              SELECT 'm_' || id, property_id, 'assess', at, 'maybe', 60, 'x', run_id, 'h_mommommomm', 'sonnet', 'h', 'j', 1 FROM verdicts`);
  await cron(s.env, at(1) + 137 * MIN);
  assert.equal(s.inbox.length, 1);
});

test('a pass from the Mac is no run of the screener', async () => {
  const s = site();
  await s.run(1, { reports: FEW });
  judged(s.raw, 1, '2000', 'screen', 22);
  s.raw.exec(`UPDATE runs SET kind = 'mac' WHERE id = 'r_1'`);
  await cron(s.env, at(1) + 137 * MIN);
  assert.deepEqual(s.said().filter((m) => /gets through/.test(m)), []);
});

test('with more than one hunt, a push of a shut area says whose', async () => {
  const s = site();
  seedHunt(s.raw, { id: 'h_mommommomm', name: 'Mom & Dad', members: [[OWNER, true, 1]] });
  await s.run(1, { reports: FEW });
  judged(s.raw, 1, '2300', 'screen', 22);
  await cron(s.env, at(1) + 137 * MIN);
  assert.ok(s.said()[0]!.startsWith(ALARM));
  assert.match(s.said()[0]!.slice(ALARM.length), /^No home around Turnhout gets through: \S.*: The screener left out all 22/);
});

test('the look for a home that got through reads the area\'s homes, not every verdict of the hunt', async () => {
  const s = site();
  for (let n = 1; n <= 2; n++) await s.run(n, { reports: FEW });
  judged(s.raw, 2, '2000', 'screen', 22);
  const sql: string[] = [];
  s.between((text) => { if (/WITH lately/.test(text)) sql.push(text); return false; }, async () => {});
  await runReport(s.env);
  const plan = s.raw.prepare(`EXPLAIN QUERY PLAN ${sql[0]}`).all().map((r: any) => r.detail).join('\n');
  assert.match(plan, /SEARCH q USING (COVERING )?INDEX properties_postcode \(postcode>\? AND postcode<\?\)/, plan);
  assert.match(plan, /SEARCH w USING INDEX verdicts_property|SEARCH w USING INDEX \w+ \((hunt_id=\? AND )?property_id=\?/, plan);
});

test('many homes left out where others got through is the screener doing its work', async () => {
  const s = site();   // most of the homes of Mechelen left out, where one got through before
  await s.run(1, { reports: FEW });
  judged(s.raw, 1, '2800', 'assess', 1);
  await s.run(2, { reports: FEW });
  judged(s.raw, 2, '2800', 'screen', 39);
  judged(s.raw, 2, '2000', 'screen', 4);               // too few to say
  judged(s.raw, 2, '4000', 'screen', 30, 'rules');     // the hunt's own lines, in code
  await cron(s.env, at(2) + 137 * MIN);
  assert.deepEqual(s.said(), []);
});
