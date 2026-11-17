// The answer panel: what the screen calls a home is the home a tap is stored on; his text is kept
// exactly; a suggestion never replaces newer words; the search page says what is true.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, post, seedVerdicts, session, stepNow, T0, testDb } from '../lib/testdb.ts';
import { currentPreferences, currentScope, preferenceVersions } from '../store.ts';
import { OWNER_HUNT } from '../people.ts';

type Env = Parameters<typeof browse>[0];
const tap = (n: number) => `r-${String(n).padStart(8, '0')}`;
async function send(env: Env, path: string, fields: Array<[string, string]> | Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Array.isArray(fields) ? fields : Object.entries(fields)) body.append(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const html = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/, '');
const rows = (raw: any) => raw.prepare('SELECT kind, property_id, data FROM actions ORDER BY id').all().map((r: any) => [r.kind, r.property_id, JSON.parse(r.data)]);

// ---------------------------------------------------------------- 1. the home a tap is stored on

test('1. every section a tap redraws names its home, and every live form says which home its page was drawn for', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  const page = strip(await html(env, '/p/p_a'));
  assert.match(page, /<section class="v" id="decide-p_a" data-part data-home="p_a"/);
  assert.match(page, /<div id="history-p_a" data-part data-home="p_a"/);
  assert.match(page, /<div id="compare-p_a" data-part data-home="p_a"/);
  assert.ok(!/id="decide"/.test(page), 'no id shared by every home');
  const forms = page.match(/<form[^>]+data-live[^>]*>[\s\S]*?<\/form>/g)!;
  assert.ok(forms.length > 8);
  for (const f of forms) assert.match(f, /<input type="hidden" name="home" value="p_a">/, f.slice(0, 80));
  const res = await send(env, '/p/p_a/react', { thumb: '1' });
  assert.match(await res.text(), /^<section class="v" id="decide-p_a" data-part data-home="p_a"/, 'the reply names its home');
});

test('1. a post whose form was drawn for another home is refused and stores nothing', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  for (const [path, fields] of [['/p/p_a/react', { thumb: '-1', home: 'p_b' }], ['/p/p_a/mark/light', { value: '1', home: 'p_b' }],
    ['/p/p_a/note', { body: 'x', home: 'p_b' }], ['/p/p_a/status', { user_status: 'visiting', home: 'p_b' }], ['/p/p_a/undo', { at: '1', home: 'p_b' }]] as const) {
    assert.equal((await send(env, path, fields)).status, 409, path);
    assert.equal((await send(env, path, fields, false)).status, 409, `${path} without script`);
  }
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM actions').get()!.n, 0);
  assert.equal((await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);
});

test('1. the page script matches a reply to its home, drops one for a home not on screen, and forgets them when another home opens', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(await html(env, '/p/p_a'))![1]!;
  assert.match(js, /dataset\.home/);
  assert.match(js, /dataset\.was/, 'a reply for the home a merged one became replaces that one');
  assert.match(js, /function forget\(\)/);
  assert.match(js, /forget\(\);cur\.replaceWith\(d\)/, 'opening another home in place drops the replies held for the last one');
});

// ---------------------------------------------------------------- 3. a stale tab

test('3. taking an answer back names it; from a stale tab nothing is undone and the page shows what is true', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/react', { thumb: '1', tap: tap(1) });             // tab A: yes
  const yesAt = String(raw.prepare('SELECT at FROM reactions').get()!.at);
  await new Promise((r) => setTimeout(r, 5));
  await send(env, '/p/p_a/react', { thumb: '-1', tap: tap(2) });            // tab B: no
  // Tab A takes its yes back: its form names the yes it showed (`was`; `at` before).
  const part = await (await send(env, '/p/p_a/react', { thumb: '0', was: yesAt, tap: tap(3) })).text();
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions WHERE undone_at IS NULL AND thumb = -1').get()!.n, 1, 'the no stands');
  assert.match(part, /aria-pressed="true"[^>]*>Not for me</, 'and the page says so');
  assert.equal(rows(raw).filter((r: any) => r[0] === 'undo').length, 1, 'only the switch to No took the Yes back');
  assert.equal((await send(env, '/p/p_a/react', { thumb: '0', was: '', tap: tap(4) })).status, 200, 'naming none takes none back');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions WHERE undone_at IS NULL').get()!.n, 1);
  // The lit answer carries the time of the answer it takes back.
  const noAt = raw.prepare('SELECT at FROM reactions WHERE undone_at IS NULL').get()!.at;
  assert.match(part, new RegExp(`<form class="ans"[^>]*>[\\s\\S]*?<input type="hidden" name="was" value="${noAt}">`));
});

// ---------------------------------------------------------------- 4. a suggestion against older words

const RUN = { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 1 };

test('4. a suggestion names the version it was written against; the run must send it', async () => {
  const { env, raw } = testDb();
  const bad = await post(env, '/api/ingest', { run: RUN, proposals: [{ id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, text: 'x', diff: '+ x' }] });
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as any).error, /base_version/);
  for (const base of [0, 1.5, '1']) assert.equal((await post(env, '/api/ingest', { run: RUN, proposals: [{ id: 'pr_1', kind: 'scope', hunt: OWNER_HUNT, base_version: base,
    text: JSON.stringify((await currentScope(env, OWNER_HUNT)).scope), diff: '+ x' }] })).status, 400, String(base));
  assert.equal((await post(env, '/api/ingest', { run: RUN, proposals: [{ id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, base_version: 1, text: 'x', diff: '+ x' }] })).status, 200);
  assert.equal(raw.prepare('SELECT base_version FROM proposals').get()!.base_version, 1);
});

test('4. a suggestion written for words he has changed since offers no Use this, and cannot be accepted whatever is sent', async () => {
  const { env, raw } = testDb();
  await send(env, '/guidance', [['text', 'My version two']], false);
  // Ingested after he saved, but written against version 2.
  await post(env, '/api/ingest', { run: RUN, proposals: [{ id: 'pr_old', kind: 'preferences', hunt: OWNER_HUNT, base_version: 2, text: 'The model, from v2', diff: '+ x' }] });
  const s = strip(await html(env, '/guidance/s/pr_old'));
  assert.match(s, /Written for version 2 of your words; you have saved version 3 since\./);
  assert.ok(!/value="accepted"/.test(s), 'no Use this');
  assert.match(s, /Keep mine/);
  assert.equal((await send(env, '/guidance/s/pr_old', [['decision', 'accepted']], false)).status, 409);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).text, 'My version two');
  // Edit it first starts from his current words, not the model's.
  assert.match(strip(await html(env, '/guidance?from=pr_old')), /<textarea[^>]*>\nMy version two<\/textarea>/);
  // A suggestion written for the version in force is offered as before.
  await post(env, '/api/ingest', { run: { ...RUN, id: 'r_2' }, proposals: [{ id: 'pr_new', kind: 'preferences', hunt: OWNER_HUNT, base_version: 3, text: 'Better', diff: '+ x' }] });
  assert.match(strip(await html(env, '/guidance/s/pr_new')), /value="accepted"[^>]*>Use this/);
  // The same for the search.
  await send(env, '/search', [['type', 'house'], ['postcode', '2800']], false);
  await post(env, '/api/ingest', { run: { ...RUN, id: 'r_3' }, proposals: [{ id: 'pr_s', kind: 'scope', hunt: OWNER_HUNT, base_version: 1,
    text: JSON.stringify({ types: ['apartment'], postcodes: ['2800'], price_min: null, price_max: null, bedrooms_min: null }), diff: '+ x' }] });
  assert.ok(!/value="accepted"/.test(strip(await html(env, '/search/s/pr_s'))));
  assert.equal((await send(env, '/search/s/pr_s', [['decision', 'accepted']], false)).status, 409);
  assert.equal(raw.prepare(`SELECT decision FROM proposals WHERE id = 'pr_s'`).get()!.decision, null);
});

// ---------------------------------------------------------------- 5. the search page says what is true

test('5. the page says the watcher collects by his search only once a finished run states the version it collected with', async () => {
  const { env, raw } = testDb();
  const said = async (path: string) => strip(await html(env, path));
  const NOT_YET = /Not used yet: the runs still search as they were set up\./;
  let page = await said('/search');
  assert.ok(!/next run/.test(page), 'no promise that is not kept');
  assert.match(page, NOT_YET);
  await send(env, '/search', [['type', 'house'], ['postcode', '2800']], false);
  assert.match(await said('/search?saved=2'), NOT_YET);
  assert.match(await said('/settings'), /The search<small>[^<]*<\/small><small>Near [^<]*<\/small><small>Not used yet/);

  // Looking is not using: the run, or anything else that holds its token, may read the search as
  // often as it likes, and the page claims nothing.
  for (let i = 0; i < 2; i++) assert.equal((await get(env, '/api/state?kind=hunts')).status, 200);   // the hunts, each with its search (contract 2)
  assert.match(await said('/search'), NOT_YET);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM settings WHERE key LIKE 'scope%'`).get()!.n, 0, 'reading it writes nothing');

  // A run that states a version and has not finished has collected nothing by it yet; one that failed neither.
  const run = { id: 'r_scope', kind: 'normal', started: T0 };
  assert.equal((await post(env, '/api/ingest', { run: { ...run, hunts: [{ hunt: OWNER_HUNT, scope_version: 2 }] } })).status, 200);
  assert.match(await said('/search'), NOT_YET);
  assert.equal((await post(env, '/api/ingest', { run: { ...run, status: 'failed', finished: T0 + 60_000 } })).status, 200);
  assert.match(await said('/search'), NOT_YET);

  // A finished run that collected and stated it: the page says which version, and when that run ended.
  const health = [{ source: 'site-a', requests: 3, results: 9, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' }];
  assert.equal((await post(env, '/api/ingest', { run: { id: 'r_scope2', kind: 'normal', started: T0 + 120_000, finished: T0 + 180_000, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] }, health })).status, 200);
  assert.match(await said('/search'), /Used from the next run: the portals were last searched on 14 Nov, before your last change\./);
  assert.match(await said('/settings'), /Used from the next run: the portals were last searched on 14 Nov, before your last change\./);
  assert.equal(raw.prepare(`SELECT scope_version FROM run_hunts WHERE run_id = 'r_scope2' AND hunt_id = '${OWNER_HUNT}'`).get()!.scope_version, 1, 'on the run itself, so it can be traced');
  // A later message about the same run that does not repeat the version does not take it away.
  await post(env, '/api/ingest', { run: { id: 'r_scope2', kind: 'normal', started: T0 + 120_000, finished: T0 + 180_000, summary: 'done' } });
  assert.match(await said('/search'), /the portals were last searched on 14 Nov/);

  // A version that is not one of his is refused, and nothing of that run is stored.
  for (const bad of [9, 0, 1.5, '2', -1]) {
    const res = await post(env, '/api/ingest', { run: { id: 'r_bad', kind: 'normal', started: T0 + 240_000, finished: T0 + 250_000, hunts: [{ hunt: OWNER_HUNT, scope_version: bad }] } });
    assert.equal(res.status, 400, String(bad));
    assert.match(((await res.json()) as { error: string }).error, /scope_version/);
  }
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM runs WHERE id = 'r_bad'`).get()!.n, 0);
  assert.equal((await post(env, '/api/run/start', { id: 'r_bad2', kind: 'normal', started: T0 + 300_000, hunts: [{ hunt: OWNER_HUNT, scope_version: 9 }] })).status, 400, 'nor may a run start under one');
});

// ---------------------------------------------------------------- 7. a home merged into another

test('7. a tap on the page of a home that became another is stored on the home it became, and the reply shows that home', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  raw.exec(`UPDATE properties SET merged_into = 'p_b' WHERE id = 'p_a'`);
  const part = await (await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', tap: tap(1) })).text();
  assert.match(part, /^<section class="v" id="decide-p_b" data-part data-home="p_b" data-was="p_a"/);
  await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', tap: tap(2) });
  assert.deepEqual(rows(raw).map((r: any) => [r[0], r[1]]), [['mark', 'p_b'], ['react', 'p_b'], ['status', 'p_b']]);
  assert.equal((await send(env, '/p/p_a/note', { body: 'x', home: 'p_a' }, false)).headers.get('location'), '/p/p_b#decide-p_b');
  assert.match(strip(await html(env, '/p/p_b')), /aria-label="Light: good" aria-pressed="true"/);
});

// ---------------------------------------------------------------- 8. the draft

test('8. a draft is kept under what it is a draft of, and a restored one can say so and be dropped', async () => {
  const { env, raw } = testDb();
  let page = strip(await html(env, '/guidance'));
  assert.match(page, /data-draft="guidance:v2"/);
  assert.match(page, /<p class="draftnote" hidden>Unsaved text from earlier, restored\. <button type="button" class="link" data-discard>Discard<\/button><\/p>/);
  await send(env, '/guidance', [['text', 'mine']], false);
  assert.match(strip(await html(env, '/guidance')), /data-draft="guidance:v3"/, 'a draft of version 2 is not offered over version 3');
  raw.prepare(`INSERT INTO proposals (id, at, diff, kind, text, base_version) VALUES ('pr_1', 1, '+', 'preferences', 'theirs', 3)`).run();
  page = strip(await html(env, '/guidance?from=pr_1'));
  assert.match(page, /data-draft="guidance:s:pr_1:v3"/, 'editing a suggestion is a draft of its own');
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(await html(env, '/guidance'))![1]!;
  assert.match(js, /data-discard/);
  assert.match(js, /\.draftnote/);
});

// ---------------------------------------------------------------- 9. his text, exactly

test('9. a leading newline survives the field; a note is kept as typed, CR LF as LF, and an empty one refused', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/guidance', [['text', '\nstarts with a blank line']], false);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).text, '\nstarts with a blank line');
  const page = strip(await html(env, '/guidance'));
  assert.match(page, /<textarea[^>]*>\n\nstarts with a blank line<\/textarea>/, 'the newline after the tag is the browser\'s; the next is his');
  assert.match(strip(await html(env, '/p/p_a')), /<textarea[^>]*>\n<\/textarea>/);
  await send(env, '/p/p_a/note', { body: '  indented\r\n\r\nkept  ' });
  assert.equal(raw.prepare('SELECT body FROM notes').get()!.body, '  indented\n\nkept  ');
  assert.equal(rows(raw).find((r: any) => r[0] === 'note')[2].body, '  indented\n\nkept  ');
  assert.equal((await send(env, '/p/p_a/note', { body: ' \r\n\t ' })).status, 400);
  assert.equal((await send(env, '/p/p_a/note', { body: 'x'.repeat(2001) })).status, 400, 'too long is refused, never cut');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM notes').get()!.n, 1);
});

// ---------------------------------------------------------------- 10. the smaller ones

test('10a. taking back a No that replaced a Yes leaves the home as it was before either', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/react', { thumb: '1', tap: tap(1) });
  await new Promise((r) => setTimeout(r, 5));   // two taps, not one millisecond
  await send(env, '/p/p_a/react', { thumb: '-1', tap: tap(2) });
  await new Promise((r) => setTimeout(r, 5));
  const noAt = String(raw.prepare('SELECT at FROM reactions WHERE undone_at IS NULL').get()!.at);
  await send(env, '/p/p_a/react', { thumb: '0', at: noAt, tap: tap(3) });
  assert.equal(stepNow(raw, 'p_a'), null, 'not on his list, as before the Yes');
  assert.deepEqual(rows(raw).at(-1), ['status', 'p_a', { from: 'passed', to: null, cause: 'undo' }]);
});

test('10c. a guidance retry that races its first send is answered as saved, not as an error', async () => {
  const { env, raw } = testDb();
  // The first send lands between the retry's check and its write: the retry's write then fails on the tap id.
  const batch = env.DB.batch.bind(env.DB);
  let raced = false;
  (env.DB as any).batch = async (list: unknown[]) => {
    if (!raced) { raced = true; raw.prepare(`INSERT INTO taps (id, at) VALUES ('r-00000009', 1)`).run(); throw new Error('D1_ERROR: UNIQUE constraint failed: taps.id'); }
    return batch(list as any);
  };
  const res = await send(env, '/guidance', [['text', 'words'], ['tap', tap(9)]]);
  assert.equal(res.status, 200, 'a tap already kept is a success');
  assert.equal(res.headers.get('x-live'), '1');
});

test('10e. using an old version again keeps saying who wrote it', async () => {
  const { env, raw } = testDb();
  raw.prepare(`INSERT INTO proposals (id, at, diff, rationale, kind, text, base_version) VALUES ('pr_1', 1000, '+ x', 'twice', 'preferences', 'A cellar would be welcome.', 2)`).run();
  await send(env, '/guidance/s/pr_1', [['decision', 'accepted']], false);
  await send(env, '/guidance', [['text', 'mine']], false);
  await send(env, '/guidance/v/3', [], false);
  const now = await currentPreferences(env, OWNER_HUNT);
  assert.deepEqual([now.version, now.author, now.text], [5, 'accepted', 'A cellar would be welcome.']);
  assert.match(strip(await html(env, '/guidance')), /Version 5<span class="now">In use<\/span><\/span><span class="who">Suggestion you accepted/);
  assert.equal((await preferenceVersions(env, OWNER_HUNT)).length, 5);
});

// A save given up on after three server errors, or a reply held back while he types, would lose
// or freeze what he did: neither may happen (review4.test.ts too).
test('10b, 10d. the page script sets aside a save the server could not take without giving it up, says a lapsed login is one, and keeps each page load\'s taps apart', async () => {
  const { env } = testDb();
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(await html(env, '/settings'))![1]!;
  assert.match(js, /opaqueredirect/);
  assert.match(js, /Log in again/);
  assert.match(js, /function aside\(it\)\{[^}]*later\.push/, 'a save the server could not take waits, kept, and the taps of other sections go on');
  assert.ok(!/tries/.test(js), 'and is never dropped after a number of tries');
  assert.match(js, /'q:'\+tab/, 'each page load keeps its own queue');
});

test('2. the page script redraws a section around the field he is typing in, which stays the same element, and leaving a field saves nothing', async () => {
  const { env } = testDb();
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(await html(env, '/settings'))![1]!;
  assert.ok(!/busyTyping/.test(js));
  assert.match(js, /graft\(old,nu,t,t2\)/);
  assert.ok(!/'focusout'/.test(js));
});
