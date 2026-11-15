import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, post, seedVerdicts, session, testDb } from '../lib/testdb.ts';

test('all lists every property, the rejected too, and filters', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'opportunity', 90, 1000], ['p_d', 'no', 10, 1000]]);
  const cookie = await session(env);
  const all = await (await browse(env, '/all', { headers: { cookie } })).text();
  assert.ok(all.includes('p=p_a"') && all.includes('p=p_d"'));
  const no = await (await browse(env, '/all?tier=no', { headers: { cookie } })).text();
  assert.ok(!no.includes('p=p_a"') && no.includes('p=p_d"'));
  assert.equal((await browse(env, '/all?tier=great', { headers: { cookie } })).status, 400);
});

test('Teach it your taste offers one unreacted property at a time, cycling top pick, borderline, confident reject', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_top', 'opportunity', 95, 1000], ['p_mid', 'maybe', 50, 1000], ['p_low', 'no', 5, 1000], ['p_no2', 'no', 40, 1000]]);
  const cookie = await session(env);
  const next = async () => /action="\/p\/(p_\w+)\/react"/.exec(await (await browse(env, '/taste', { headers: { cookie } })).text())?.[1];
  assert.equal(await next(), 'p_top');
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_top', 1, 1)`);
  assert.equal(await next(), 'p_mid');
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_mid', 2, 1)`);
  assert.equal(await next(), 'p_low', 'the most confident reject: the lowest score');
});

test('finishing calibration turns the flag the run reads', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_1', 'maybe', 60, 1000]]);   // something judged to teach it on: no Finish before
  const cookie = await session(env);
  assert.equal((await browse(env, '/taste/finish', { method: 'POST', headers: { cookie } })).status, 303);
  const meta = await (await get(env, '/api/state?kind=meta')).json() as any;
  assert.deepEqual([meta.calibrated, meta.last_run], [true, 1000], 'taught; the last run is the one seedVerdicts made');
});

test('a proposal is shown as a diff and decided once', async () => {
  const { env, raw } = testDb();
  raw.exec(`INSERT INTO proposals (id, at, diff, rationale, base_version) VALUES ('pr_1', 900, '+ A garage outweighs 500 m\n- <b>old</b>', 'three thumbs down on no-garage homes', 2)`);
  const cookie = await session(env);
  const html = await (await browse(env, '/guidance/s/pr_1', { headers: { cookie } })).text();
  assert.ok(html.includes('+ A garage outweighs 500 m') && html.includes('&lt;b&gt;old&lt;/b&gt;') && html.includes('three thumbs down'));
  const decide = (decision: string) => browse(env, '/guidance/s/pr_1', { method: 'POST', headers: { cookie }, body: new URLSearchParams({ decision }) });
  assert.equal((await decide('accepted')).status, 303);
  assert.equal(raw.prepare('SELECT decision FROM proposals').get().decision, 'accepted');
  assert.equal((await decide('rejected')).status, 409, 'already decided');
  assert.equal((await decide('maybe')).status, 400);
});

test('health shows each source of the last runs and marks a broken one', async () => {
  const { env } = testDb();
  await post(env, '/api/ingest', { run: { id: 'r_1', kind: 'normal', started: 1_700_000_000_000, finished: 1_700_000_100_000, summary: null },
    health: [{ source: 'site-a', requests: 12, results: 57, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' },
             { source: 'site-e', requests: 0, results: 0, parse_failures: 0, blocks: 0, outcome: 'no_alert_mail', detail: '' }] });
  const html = await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  assert.ok(html.includes('Site A') && html.includes('57') && html.includes('No alert mail'));
  assert.match(html, /<tr class="bad">\s*<td>Site E/);
});

test('Teach it your taste can skip a home without recording anything', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_top', 'opportunity', 95, 1000], ['p_top2', 'opportunity', 90, 1000]]);
  const cookie = await session(env);
  const first = await (await browse(env, '/taste', { headers: { cookie } })).text();
  assert.match(first, /href="\/taste\?skip=p_top"[^>]*>Skip</);
  const next = await (await browse(env, '/taste?skip=p_top', { headers: { cookie } })).text();
  assert.match(next, /action="\/p\/p_top2\/react"/);
  assert.match(next, /href="\/taste\?skip=p_top%2Cp_top2"/);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions').get().n, 0);
  assert.equal((await browse(env, '/taste?skip=<x>', { headers: { cookie } })).status, 400);
});

test('a note from Teach it your taste returns there, and finishing stands apart from the other buttons', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_top', 'opportunity', 95, 1000]]);
  const cookie = await session(env);
  const html = await (await browse(env, '/taste', { headers: { cookie } })).text();
  const note = html.split('action="/p/p_top/note"')[1]!.split('</form>')[0]!;
  assert.match(note, /name="back" value="\/taste"/);
  const res = await browse(env, '/p/p_top/note', { method: 'POST', headers: { cookie }, body: new URLSearchParams({ body: 'x', back: '/taste' }) });
  assert.equal(res.headers.get('location'), '/taste');
  // The finish form is the last form on the page and says what it does.
  const tail = html.split('action="/taste/finish"')[1]!;
  assert.ok(!tail.includes('<form'), 'nothing after it');
  assert.match(html, /pushes/);
});

test('the login form gives password managers a username', async () => {
  const { env } = testDb();
  const html = await (await browse(env, '/login/password')).text();
  assert.match(html, /<input[^>]+name="username"[^>]+autocomplete="username"/);
  assert.match(html, /<input[^>]+type="password"[^>]+autocomplete="current-password"/);
});
