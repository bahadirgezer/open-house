// Old and new ads on Health: whether what stands for sale is still in a search, and what waits to be opened. The
// site knows each one's count, so it says it where he looks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cron, runReport } from '../push.ts';
import { OLD_ADS_FROM, OLD_ADS_RUNS } from '../faults.ts';
import { browse, ntfyInbox, post, session, testDb } from '../lib/testdb.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 18, 6);
const source = { requests: 60, results: 350, parse_failures: 0, blocks: 0, outcome: 'ok', seen: 400, read: 5, fill: { price: 1 }, cells: 50, covered: 50, missed: 2, checked: 2, gone: 2 };

/** `n` homes of one ad each, the first `absent` of them missed by `runs` runs, after a run whose sources say `details`. */
async function site(n: number, absent: number, runs: number, details: string[] = [''], { outcome = 'ok', mailed = false } = {}) {
  const inbox = ntfyInbox();
  const { env, raw } = testDb();
  for (let i = 0; i < n; i++) {
    raw.prepare(`INSERT INTO properties (id, postcode, price, status, first_seen, last_seen) VALUES (?, '2800', 300000, 'for_sale', 1, 1)`).run(`p_${i}`);
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, status, missed_runs, gone, first_seen, last_seen)
      VALUES (?, ?, 'site-a', ?, 'https://x', '{}', 'h', 'r', 'for_sale', ?, 0, 1, 1)`).run(`site-a:${i}`, `p_${i}`, `${i}`, i < absent ? runs : 0);
  }
  const names = ['site-a', 'site-b', 'site-c'];
  if (mailed) raw.exec(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, status, missed_runs, gone, first_seen, last_seen)
    SELECT 'site-e:' || id, id, 'site-e', id, 'https://z', '{}', 'h', 'r', 'for_sale', 0, 0, 1, 1 FROM properties`);
  const res = await post(env, '/api/ingest', { run: { id: 'r_1', kind: 'normal', started: T0, finished: T0 + HOUR }, health: details.map((detail, i) => ({ ...source, source: names[i], detail, outcome: i ? 'ok' : outcome })) });
  assert.equal(res.status, 200, await res.text());
  await cron(env, T0 + 2 * HOUR);
  const page = await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  return { env, raw, inbox, ads: /<h2>Old and new ads<\/h2>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? '', page };
}

test('Health says how many homes for sale no search shows, and how many new ads nobody has opened', async () => {
  const { ads, env } = await site(30, 4, 1, ['177 deferred', 'left out 66 new-build projects; 1,020 deferred']);
  assert.match(ads, /<td>Homes for sale<\/td><td>30<small>4 are missing from the searches as of the last look: each goes once its own page says it is gone\.<\/small>/);
  assert.match(ads, /<td>New or changed ads<\/td><td>1\.197 not opened yet<small>The next runs open them\.<\/small>/);
  assert.deepEqual((await runReport(env)).faults, []);
});

test('and says so when every home is in a search and every ad is opened', async () => {
  const { ads } = await site(3, 0, 0);
  assert.match(ads, /<td>3<small>None is missing from the searches as of the last look\.<\/small>/);
  assert.match(ads, /<td>New or changed ads<\/td><td>All opened<\/td>/);
});

test('the alarm can ring again once most of them went, though a page or two still cannot say', async () => {
  const { env, raw, inbox } = await site(40, 30, OLD_ADS_RUNS);
  const at = async (stuck: number, day: number) => {
    raw.exec(`UPDATE listings SET missed_runs = CASE WHEN CAST(source_id AS INTEGER) < ${stuck} THEN ${OLD_ADS_RUNS} ELSE 0 END`);
    await cron(env, T0 + day * 24 * HOUR);
  };
  await at(1, 1); await at(30, 2);
  assert.equal(inbox.filter((m) => /^No search has shown 30 homes/.test(m.message)).length, 2);
});

test('a portal that was not read whole is named: how many ads wait is not known', async () => {
  const { ads } = await site(3, 0, 0, ['HTTP 429', ''], { outcome: 'http_error' });
  assert.match(ads, /<td>New or changed ads<\/td><td>Not known<small>Site A was not read whole\.<\/small>/);
  const some = await site(3, 0, 0, ['HTTP 429', '12 deferred'], { outcome: 'http_error' });
  assert.match(some.ads, /<td>12 not opened yet<small>The next runs open them\. Site A was not read whole: there may be more\.<\/small>/);
});

test('an ad known from a mail hides no old ad: no run ever counts one', async () => {
  const { ads } = await site(9, 4, 1, [''], { mailed: true });
  assert.match(ads, /<td>9<small>4 are missing from the searches/);
});

test('old ads that stay run after run are a fault, told on the phone and on Health', async () => {
  const { page, inbox, env } = await site(OLD_ADS_FROM + 5, OLD_ADS_FROM, OLD_ADS_RUNS);
  const said = `No search has shown ${OLD_ADS_FROM} homes for ${OLD_ADS_RUNS} runs or more, and they still stand for sale.`;
  assert.deepEqual((await runReport(env)).faults.map((f) => [f.key, f.said]), [['old-ads', said]]);
  assert.ok(page.includes(said) && inbox.some((m) => m.message === said));
  const few = await site(OLD_ADS_FROM + 5, OLD_ADS_FROM - 1, OLD_ADS_RUNS);
  assert.deepEqual((await runReport(few.env)).faults, [], 'a page here and there that cannot say is no fault');
  assert.deepEqual((await runReport((await site(40, 40, OLD_ADS_RUNS - 1)).env)).faults, [], 'nor many that wait for the third run (house/gone.py sudden)');
});
