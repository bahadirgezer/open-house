// Health says what the phone says: each source's faults, and the runs' own, which end "done" and are no source's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cron, runReport } from '../push.ts';
import { browse, ntfyInbox, post, session, testDb } from '../lib/testdb.ts';
import { OWNER_HUNT } from '../people.ts';
import { UPKEEP_STEPS } from '../store.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 10, 18, 6);
const at = (n: number) => T0 + n * 12 * HOUR;
const LINE = '10 lookups: 0 complete, 10 incomplete; 200 still queued; stopped: <test map> timed out on 10 consecutive requests';
const place = { outcome: 'stopped', done: 0, asked: 10, left: 200, pairs: 0, line: LINE };
const load = { outcome: 'ok', done: 190, asked: 190, left: 0, pairs: 0, line: '190 listings read' };
const source = { source: 'site-c', requests: 60, results: 350, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '', seen: 400, read: 5, fill: { price: 1 }, cells: 50, covered: 50, missed: 2, checked: 2, gone: 2 };

async function site(runs: number, over: (n: number) => { steps?: object; health?: object }) {
  const inbox = ntfyInbox();
  const { env } = testDb();
  for (let n = 1; n <= runs; n++) {
    const { steps = {}, health = {} } = over(n);
    const res = await post(env, '/api/ingest', { run: { id: `r_${n}`, kind: 'normal', started: at(n), finished: at(n) + HOUR, steps }, health: [{ ...source, ...health }] });
    assert.equal(res.status, 200, await res.text());
    await cron(env, at(n) + 2 * HOUR);
  }
  const page = await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  assert.match(page, /<h1 class="title">Health<\/h1>/);
  return { env, inbox, page };
}

test('a step stuck run after run stands on Health above the runs, in the words of its push and with the run\'s reason', async () => {
  const { env, inbox, page } = await site(3, () => ({ steps: { load, place } }));
  const [fault] = (await runReport(env)).faults;
  const table = /<h2>The runs<\/h2>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? '';
  assert.match(table, /The look-up of places keeps stopping/);
  assert.ok(table.includes(fault!.said), 'the words of the push');
  assert.equal(inbox.filter((m) => m.message === fault!.said).length, 1);
  assert.match(table, /stopped: &lt;test map&gt; timed out/, 'and why, as the run said it, escaped');
  assert.ok(inbox.every((m) => !m.message.includes('test map')), 'which no push repeats');
  assert.ok(page.indexOf('<h2>The runs</h2>') < page.indexOf('<h2>Scheduled run'));
  assert.match(page, /<td>Homes stored<\/td><td>OK<\/td>\s*<td class="num">190 stored<small>190 read<\/small>/, 'the load is a row of each run');
});

test('the hours of sun have a row in each run that took the step', async () => {
  const sun = { outcome: 'ok', done: 118, asked: 120, left: 3_980, pairs: 0, line: '120 worked out: 118 with their sides; 3980 wait for the next run' };
  const { page } = await site(1, () => ({ steps: { load, sun } }));
  assert.match(page, /<td>Hours of sun<\/td><td>OK<\/td>\s*<td class="num">118 worked out<small>120 looked at<\/small><\/td><td><small>120 worked out: 118 with their sides; 3980 wait/);
});

test('the reading of homes has a row too, and no step goes by its name in the code', async () => {
  const readings = { outcome: 'ok', done: 18, asked: 20, left: 93, pairs: 0, line: '18 homes read; 2 with no photo left to read; 93 wait for the next run' };
  const { page } = await site(1, () => ({ steps: { ...Object.fromEntries(UPKEEP_STEPS.map((name) => [name, load])), readings } }));
  assert.match(page, /<td>Homes read from their photos<\/td><td>OK<\/td>\s*<td class="num">18 read<small>20 looked at<\/small><\/td><td><small>18 homes read; 2 with no photo left/);
  for (const name of UPKEEP_STEPS) assert.ok(!page.includes(`<td>${name}</td>`), name);
});

test('while a push about the runs stands, no page says all is fine', async () => {
  const { env } = await site(3, () => ({ steps: { load, place } }));
  const cookie = await session(env);
  const settings = await (await browse(env, '/settings', { headers: { cookie } })).text();
  const today = await (await browse(env, '/', { headers: { cookie } })).text();
  assert.match(settings, /The sources are fine, the runs are not/);
  assert.match(today, /The sources are fine, the runs are not\./);
  for (const page of [settings, today]) assert.ok(!/All fine|All 1 source/.test(page));
});

test('nor while homes that are gone stay on the lists, or an area gets no home through; a hunt that is no more holds nothing', async () => {
  const { env, raw } = testDb();
  const res = await post(env, '/api/ingest', { run: { id: 'r_1', kind: 'normal', started: at(1), finished: at(1) + HOUR, steps: { load } }, health: [source] });
  assert.equal(res.status, 200, await res.text());
  const cookie = await session(env);
  const fine = async () => Promise.all(['/settings', '/'].map(async (path) => /All fine|All 1 source/.test(await (await browse(env, path, { headers: { cookie } })).text())));
  const stands = (key: string) => raw.exec(`INSERT INTO pushes (hunt_id, kind, key, at, title, message, click) VALUES ('${OWNER_HUNT}', 'source', '${key}', ${at(1)}, 't', 'm', 'c')`);
  assert.deepEqual(await fine(), [true, true], 'nothing stands');
  for (const key of ['old-ads', `closed:${OWNER_HUNT}`]) {
    stands(key);
    assert.deepEqual(await fine(), [false, false], key);
    raw.exec('DELETE FROM pushes');
  }
  stands('closed:h_longgone');
  assert.deepEqual(await fine(), [true, true], 'nobody could ever clear it');
});

test('nothing is said of the runs when nothing is wrong with them', async () => {
  const { page } = await site(3, () => ({ steps: { load } }));
  assert.ok(!page.includes('<h2>The runs</h2>'));
});

test('a source with two faults says both on its row', async () => {
  const { page } = await site(8, (n) => ({ health: n > 3 ? { covered: n > 6 ? 10 : 49, detail: 'not read to the end: 2812 house' } : {} }));
  const row = /<table><tr class="bad">([\s\S]*?)<\/tr>/.exec(page)![1]!;
  assert.match(row, /It read 10 of the 50 parts of your search to the end, usually 50\./);
  assert.match(row, /in 4 runs: 2812 house\./);
});

test('a portal that gives a fact less often than another is OK, and its row says what to look at', async () => {
  const { env } = testDb();
  const row = (name: string, description: number) => ({ ...source, source: name, read: 100, fill: { price: 1, description } });
  const res = await post(env, '/api/ingest', { run: { id: 'r_1', kind: 'normal', started: at(1), finished: at(1) + HOUR }, health: [row('site-a', 0.7), row('site-b', 1)] });
  assert.equal(res.status, 200, await res.text());
  const page = await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  assert.match(page, /<tr><td>Site A<\/td><td>OK<small>Of 100 of its newest ads 70 give a text \(Site B: 100\): look at five of them\. Last read /);
  assert.match(page, /<tr><td>Site B<\/td><td>OK<small>Last read /);
});
