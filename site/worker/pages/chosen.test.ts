// Four things the site is built on, pinned: the home screen as today's find (what he has not read
// first, in its own section: Unread), deciding under the verdict, three tabs with Settings, one
// Filters sheet.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, setStep, stepNow, testDb } from '../lib/testdb.ts';
import { OWNER_HUNT } from '../people.ts';

const NOW = Date.now();
const H = 3_600_000;

type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const send = (env: Env, path: string, fields: Record<string, string>) => as(env, path, { method: 'POST', body: new URLSearchParams(fields) });
/** The ids in a screen's first list. */
const listed = (page: string) => [...new Set([...(page.split('<ol class="rows"')[1]?.split('</ol>')[0] ?? '').matchAll(/p=(p_\w+)"/g)].map((m) => m[1]!))];
/** The ids under one of Today's headings, its count or not. */
const under = (page: string, head: string) => [...new Set([...(page.split(new RegExp(`<h2>${head}(?:<span class="cnt">\\d+</span>)?</h2>`))[1]?.split('</ol>')[0] ?? '')
  .matchAll(/p=(p_\w+)"/g)].map((m) => m[1]!))];

function run(raw: DatabaseSync, id: string, at: number, health: Array<[string, string]>) {
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(id, at, at + 60_000);
  for (const [source, outcome] of health)
    raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome, seen, read) VALUES (?, ?, 1, 5, 0, 0, ?, 5, 1)`).run(id, source, outcome);
}

function home(raw: DatabaseSync, id: string, o: { tier?: string; score?: number; seen?: number; photos?: string[]; status?: string | null } = {}) {
  const at = o.seen ?? NOW - 10 * 24 * H;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, price, main_photo, first_seen, last_seen) VALUES (?, '2800', 'Teststraat', ?, 400000, ?, ?, ?)`)
    .run(id, id.slice(2), o.photos?.[0] ?? null, at, at);
  if (o.status) setStep(raw, id, o.status);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, ?, ?, 'h', 'r', 400000, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, JSON.stringify({ photos: o.photos ?? [] }), at, at);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models) VALUES (?, ?, 'r_0', ?, 'final', ?, ?, ?, ?, 'jv', 't')`)
    .run(`${id}:r_0:final`, id, at, o.tier ?? 'opportunity', o.score ?? 70, `why ${id}`, INPUT.hash);
}
const isNew = (raw: DatabaseSync, id: string, at = NOW - H) =>
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new) VALUES (?, '', ?, 'new', '400000')`).run(id, at);
/** Its opportunity push, claimed at `at`, with the link to it. */
const pushed = (raw: DatabaseSync, id: string, at = NOW - H) => raw.prepare(
  `INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', ?, ?, ?, 'Opportunity', 'pushed', ?)`).run(id, at, at, `https://house.test/p/${id}?via=push`);
const lookedTwoDaysAgo = (raw: DatabaseSync) => raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 48 * H));
const allFine: Array<[string, string]> = [['site-a', 'ok'], ['site-b', 'ok'], ['site-e', 'ok']];

// ---------------------------------------------------------------- the home screen

test('new opportunities get the top of the home screen, the newest first, each with its photo; a new ad alone is not news', async () => {
  const { env, raw } = testDb();
  run(raw, 'r_1', NOW - 41 * 60_000, allFine);
  home(raw, 'p_a', { score: 90, seen: NOW - 2 * H, photos: ['https://img.example/a.jpg'] });
  home(raw, 'p_b', { score: 80, seen: NOW - H });
  home(raw, 'p_c', { tier: 'maybe', seen: NOW - H });
  pushed(raw, 'p_a', NOW - 2 * H); pushed(raw, 'p_b', NOW - H); isNew(raw, 'p_c');
  lookedTwoDaysAgo(raw);
  const page = await html(env, '/');
  assert.deepEqual(under(page, 'Unread'), ['p_b', 'p_a']);
  assert.match(page, /Checked 41 minutes ago\. All 3 sources fine\./, 'when the run read them: its start');
  assert.deepEqual(under(page, 'Also on your list'), ['p_c'], 'the rest below, a new one not twice');
  assert.match(page, /<img src="https:\/\/img\.example\/a\.jpg" referrerpolicy="no-referrer" loading="lazy"/);
});

test('a quiet day says all is read, and that every source answered', async () => {
  const { env, raw } = testDb();
  run(raw, 'r_1', NOW - 2 * H, allFine);
  home(raw, 'p_a', { seen: NOW - 3 * 24 * H });
  lookedTwoDaysAgo(raw);
  const page = await html(env, '/');
  assert.match(page, /<h1>Today<\/h1><\/header><p class="quiet">Checked 2 hours ago\. All 3 sources fine\.<\/p>/);
  assert.match(page, /<section class="calm"><p>All read\.<\/p>/);
  assert.deepEqual(under(page, 'On your list'), ['p_a']);
});

test('a source that is not answering is named at the top, in one quiet line, with the way to Health', async () => {
  const { env, raw } = testDb();
  run(raw, 'r_1', NOW - 30 * H, allFine);
  run(raw, 'r_2', NOW - 6 * H, [['site-a', 'ok'], ['site-b', 'ok'], ['site-e', 'blocked']]);
  run(raw, 'r_3', NOW - H, [['site-a', 'ok'], ['site-b', 'ok'], ['site-e', 'blocked']]);
  home(raw, 'p_a');
  const page = await html(env, '/');
  assert.ok(!page.includes('class="calm bad"'), 'no red headline: the day keeps its own sentence');
  assert.match(page.split('<section class="calm">')[1]!, /^<p>All read\./);
  assert.match(page, /<h1>Today<\/h1><\/header><p class="quiet"><i class="warn" aria-hidden="true"><\/i>Site E hasn’t worked since (yesterday|[A-Z][a-z]+)\. Checked [^.<]+ ago\. <a class="hit" href="\/health">Details<\/a><\/p>/);
});

test('the home screen asks him to teach it his taste until he has, and shows a suggestion while one waits', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  raw.prepare(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_a', 1, 1)`).run();
  let page = await html(env, '/');
  assert.match(page, /<a class="task" href="\/taste">.*Teach it your taste.*1 of about 15 done/s);
  assert.ok(!page.includes('A suggestion'));
  raw.exec(`UPDATE hunts SET calibrated_at = 1 WHERE id = '${OWNER_HUNT}';   -- his hunt's taste taught
            INSERT INTO proposals (id, at, diff, rationale) VALUES ('pr_1', 900, '  context\n+ A garage outweighs 500 m² of garden\n- old', 'thumbs down')`);
  page = await html(env, '/');
  assert.ok(!page.includes('<a class="task" href="/taste"'));
  assert.match(page, /<a class="task" href="\/guidance\/s\/pr_1">.*A suggestion for your guidance.*thumbs down/s);
});

// ---------------------------------------------------------------- deciding under the verdict

test('Not for me takes the home off the home screen, says so under the verdict, and Undo brings it back', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b');
  const res = await send(env, '/p/p_a/react', { thumb: '-1', verdict_id: 'p_a:r_0:final', back: '/?p=p_a' });
  assert.equal(res.headers.get('location'), '/?p=p_a#decide-p_a', 'back where he decided');
  assert.deepEqual(listed(await html(env, '/')), ['p_b']);
  assert.ok(listed(await html(env, '/all')).includes('p_a'), 'All homes still has it');
  const page = await html(env, '/p/p_a');
  const decide = page.split(/id="decide-p_\w+"/)[1]!.split('</section>')[0]!;
  assert.match(decide, /Off your list/, 'off his list on Today, said plainly');
  const at = raw.prepare(`SELECT at FROM reactions`).get()!.at;
  assert.match(decide, new RegExp(`<form[^>]+action="/p/p_a/undo"[^>]*>(<input type="hidden"[^>]*>)*?<input type="hidden" name="at" value="${at}">`));
  assert.ok(!decide.includes('name="reason"'), 'no reasons: his marks on the eight sides say why');
  assert.match(decide, /aria-label="Parking: bad"/);
  assert.equal((await send(env, '/p/p_a/undo', { at: String(at) })).status, 303);
  assert.deepEqual(listed(await html(env, '/')).sort(), ['p_a', 'p_b']);
});

test('Undo removes only his latest reaction, and only once', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_a', 100, 1), ('p_a', 200, -1)`);
  const count = () => raw.prepare(`SELECT COUNT(*) AS n FROM reactions WHERE undone_at IS NULL`).get()!.n;   // an undone answer is kept, and counts nowhere
  await send(env, '/p/p_a/undo', { at: '100' });
  assert.equal(count(), 2, 'not the latest: nothing');
  await send(env, '/p/p_a/undo', { at: '200' });
  assert.equal(count(), 1);
  await send(env, '/p/p_a/undo', { at: '200' });
  assert.equal(count(), 1, 'a second tap removes nothing more');
  assert.equal((await send(env, '/p/p_a/undo', { at: 'x' })).status, 400);
});

test('a one-tap reason from a page opened before marks still lands on his latest reaction, and History says it', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  await send(env, '/p/p_a/react', { thumb: '-1' });
  assert.equal((await send(env, '/p/p_a/reason', { reason: 'no_garage', back: '/all?p=p_a' })).headers.get('location'), '/all?p=p_a#decide-p_a');
  assert.equal(raw.prepare(`SELECT reason FROM reactions`).get()!.reason, 'no_garage');
  assert.equal((await send(env, '/p/p_a/reason', { reason: 'ugly' })).status, 400);
  assert.match(await html(env, '/p/p_a'), /You: the main reason, no garage/);
});

test('Worth a visit shortlists, sets Watching when he had no status, and Undo puts it back as it was', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_v', { status: 'visiting' });
  await send(env, '/p/p_a/react', { thumb: '1' });
  const status = (id: string) => stepNow(raw, id);
  assert.equal(status('p_a'), 'watching');
  const decide = (await html(env, '/p/p_a')).split(/id="decide-p_\w+"/)[1]!.split('</section>')[0]!;
  assert.match(decide, /On your shortlist/);
  assert.match(decide, /<form[^>]+action="\/p\/p_a\/status"/);
  for (const s of ['visiting', 'offer']) assert.match(decide, new RegExp(`name="user_status" value="${s}"`));
  assert.ok(!/aria-pressed="true"[^>]*>[^<]*<i/.test(decide), 'neither step lit yet');
  assert.ok(!/Watching/.test(decide), 'not a word he sees');
  const at = String(raw.prepare(`SELECT at FROM reactions`).get()!.at);
  await send(env, '/p/p_a/undo', { at });
  assert.equal(status('p_a'), null);
  await send(env, '/p/p_v/react', { thumb: '1' });
  assert.equal(status('p_v'), 'visiting', 'a status he set is his');
  // A step never outlives the yes it hung on: with no answer left, the home has no step.
  await send(env, '/p/p_v/undo', { at: String(raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_v'`).get()!.at) });
  assert.equal(status('p_v'), null);
});

test('the home page leads with a photo and its count, and every photo opens without script', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { photos: ['https://img.example/1.jpg', 'https://img.example/2.jpg', 'https://img.example/3.jpg'] });
  const page = await html(env, '/p/p_a');
  assert.match(page, /<div class="hero"[^>]*>.*<span class="count">1 \/ 3<\/span>/s);
  const viewer = page.split('<div class="viewer" id="photos"')[1]!.split('</div></div>')[0]!;
  assert.equal([...viewer.matchAll(/<img src="https:\/\/img\.example\/\d\.jpg" referrerpolicy="no-referrer" loading="lazy"/g)].length, 3);
  assert.match(page, /<a [^>]*href="#ph-2"/, 'a photo opens the viewer at itself');
  assert.match(viewer, /href="#top"[^>]*>Done</);
});

// ---------------------------------------------------------------- three tabs and Settings

test('four tabs: Opportunities, All homes, Map, Settings; Settings lists the rest, each with its state', async () => {
  const { env, raw } = testDb();
  run(raw, 'r_1', NOW - 2 * H, allFine);
  raw.exec(`INSERT INTO proposals (id, at, diff) VALUES ('pr_1', 900, '+ x')`);
  const tabs = (await html(env, '/')).split('<nav class="tabs"')[1]!.split('</nav>')[0]!;
  assert.deepEqual([...tabs.matchAll(/<a href="([^"]+)"[^>]*><svg/g)].map((m) => m[1]), ['/', '/all?last=1', '/all/map?last=1', '/settings']);
  const settings = await html(env, '/settings');
  assert.match(settings, /href="\/health".*All 3 sources fine, checked 2 hours ago/s);
  assert.match(settings, /href="\/guidance".*1 suggestion waiting/s);
  assert.match(settings, /href="\/taste".*0 of about 15 done/s);
  assert.match(settings, /<form[^>]+action="\/logout"/);
  assert.equal((await browse(env, '/settings')).status, 303, 'behind the session');
  assert.match(await html(env, '/health'), /class="back[^"]*" href="\/settings"/);
});

// ---------------------------------------------------------------- one Filters sheet

test('All homes has one Filters sheet on the phone, with price presets, single-tap bedrooms and a count', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b');
  raw.exec(`UPDATE properties SET bedrooms = 4 WHERE id = 'p_a'; UPDATE properties SET bedrooms = 1 WHERE id = 'p_b'`);
  const page = await html(env, '/all?max_price=485000');
  const sheet = page.split('<form class="panel sheet"')[1]!.split('</form>')[0]!;
  assert.match(sheet, /<input type="radio" name="max_price" value="485000" checked>/);
  assert.match(sheet, /<input type="radio" name="beds" value="3">/);
  // Energy use in place of the letters (more-filters.test.ts).
  for (const name of ['tier', 'type', 'postcode', 'near.pl_ourtrain', 'kwh', 'area', 'parking', 'status', 'mine', 'source']) assert.match(sheet, new RegExp(`name="${name}"`), name);
  assert.match(sheet, /data-count="\/all\/count"/, 'the button can count');
  assert.match(sheet, /<button class="btn"[^>]*>Show homes</, 'and says something without script');
  assert.match(page, /<details class="dd fsheet set"><summary>.*Filters <span class="n">1<\/span><\/summary>/);
  // A typed price is the same filter, on the short URL.
  assert.equal((await as(env, '/all?max_typed=420000&min_price=')).headers.get('location'), '/all?max_price=420000');
  assert.equal(((await (await as(env, '/all/count?beds=2')).json()) as { n: number }).n, 1, 'with the words under the pills beside it (more-filters.test.ts)');
  assert.equal((await browse(env, '/all/count?beds=2')).status, 303, 'behind the session');
});
