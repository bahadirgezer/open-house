// Settings, his guidance and his search. His words are kept
// byte for byte and shown escaped; every version stays; a suggestion changes nothing until he
// taps Use this, and never overwrites words he wrote since. The old addresses keep working.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedVerdicts, session, testDb } from '../lib/testdb.ts';
import { currentPreferences, currentScope } from '../store.ts';
import { OWNER_HUNT } from '../people.ts';

type Env = Parameters<typeof browse>[0];
const tap = (n: number) => `g-${String(n).padStart(8, '0')}`;
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
function form(fields: Array<[string, string]>): FormData {
  const f = new FormData();
  for (const [k, v] of fields) f.append(k, v);
  return f;
}
const send = (env: Env, path: string, fields: Array<[string, string]>, live = false) =>
  as(env, path, { method: 'POST', body: form(fields), headers: live ? { 'x-live': '1' } : {} });
const log = (raw: any) => raw.prepare('SELECT kind, data FROM actions ORDER BY id').all().map((r: any) => [r.kind, JSON.parse(r.data)]);
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/, '');
const SCOPE = { types: ['house'], postcodes: ['2800', '2801', '1040'], price_min: null, price_max: 450000, bedrooms_min: 2 };

function propose(raw: any, id: string, kind: string, text: string, at = 1000, rationale = 'Your note says € 495.000 is over your budget.', base = kind === 'scope' ? 1 : 2) {
  raw.prepare(`INSERT INTO proposals (id, at, diff, rationale, kind, text, base_version) VALUES (?, ?, '+ x', ?, ?, ?, ?)`).run(id, at, rationale, kind, text, base);
}

test('Settings: what you want first (Guidance, The search, Teach it your taste), then Admin (Same home?, Health, House hunts and people), then the watcher (How the judges do), then your account, then Log out', async () => {
  const { env, raw } = testDb();
  let page = strip(await html(env, '/settings'));
  const order = [...page.split(/<main class="main"[^>]*>/)[1]!.matchAll(/<h2>([^<]+?)\s*(?:<\/h2>|<span)|<a class="item" href="([^"]+)"|action="\/logout"/g)].map((m) => m[1] ?? m[2] ?? 'logout');
  assert.deepEqual(order, ['What you want', '/guidance', '/search', '/taste', 'Admin', '/same/answers', '/health', '/hunts', 'The watcher', '/judges', 'Account', 'logout']);   // Same home?, Health and the house hunts: the owner's alone (pages/hunts.ts)
  assert.match(page, /Guidance<small>Your words, version 2, today</);
  assert.match(page, /The search<small>Antwerp, Mechelen and Heffen, up to € 510\.000<\/small><small>Near Station within 5 km, then Centre<\/small><small>Not used yet/);
  assert.match(page, /Teach it your taste<small>0 of about 15 done</);
  assert.ok(!/Preferences|Calibrate/.test(page), 'the old names are gone');
  propose(raw, 'pr_1', 'preferences', 'x');
  page = strip(await html(env, '/settings'));
  assert.match(page, /Guidance<small class="sug">1 suggestion waiting</);
  raw.prepare(`UPDATE proposals SET decision = 'rejected'`).run();
  await send(env, '/guidance', [['text', 'mine']]);
  assert.match(strip(await html(env, '/settings')), /Guidance<small>Your words, version 3, today</);
  // The rail on a desktop names the same, in the same words: the hunt's rows, then Admin's three under its label.
  const rail = page.split('<div class="foot">')[1]!.split('</div>')[0]!;
  assert.deepEqual([...rail.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)/g)].map((m) => [m[1], m[2]]),
    [['/guidance', 'Guidance'], ['/search', 'The search'], ['/taste', 'Teach it your taste'], ['/judges', 'How the judges do'], ['/same/answers', 'Same home?'], ['/health', 'Health'], ['/hunts', 'House hunts and people']]);
});

test('the old addresses keep working: Preferences is Guidance, Calibrate is Teach it your taste', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_1', 'maybe', 60, 1000]]);   // something judged to teach it on: no Finish before
  const taste = strip(await html(env, '/taste'));
  assert.match(taste, /<h1 class="title">Teach it your taste<\/h1>/);
  assert.match(taste, /action="\/taste\/finish"/);
  let res = await as(env, '/preferences');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/guidance');
  res = await as(env, '/calibrate?skip=p_1,p_2');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/taste?skip=p_1,p_2');
  assert.equal((await send(env, '/calibrate/finish', [])).status, 303, 'an old page\'s button still works');
  assert.notEqual(raw.prepare(`SELECT calibrated_at FROM hunts WHERE id = ?`).get(OWNER_HUNT)!.calibrated_at, null, 'his hunt\'s taste is taught');
  propose(raw, 'pr_1', 'preferences', 'from an old page');
  res = await send(env, '/preferences/pr_1', [['decision', 'rejected']]);
  assert.equal(res.status, 303);
  assert.equal(raw.prepare(`SELECT decision FROM proposals`).get()!.decision, 'rejected');
});

test('his words are stored byte for byte and shown escaped; the same words make no version; nothing written is refused', async () => {
  const { env, raw } = testDb();
  // Markup, quotes, a lone CR, tabs, accents, an emoji, a zero-width space, blank lines and
  // spaces at both ends: all of it kept. A browser sends a typed line break as CR LF; that pair
  // is his line break, kept as one LF, the way the starting lines have them.
  const clean = '  <script>alert(1)</script> & "quotes" \'apos\' no CR\n\ttabs, émigré 🏠, \u200b zero-width\n\n\n  ';
  let res = await send(env, '/guidance', [['text', clean.replace(/\n/g, '\r\n')], ['tap', tap(1)]]);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/guidance?saved=3');
  const now = await currentPreferences(env, OWNER_HUNT);
  assert.equal(Buffer.from(now.text).toString('hex'), Buffer.from(clean).toString('hex'), 'byte for byte');
  const page = strip(await html(env, '/guidance?saved=3'));
  assert.ok(!page.includes('<script>alert(1)'), 'escaped');
  assert.ok(page.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot; &#39;apos&#39;'));
  assert.match(page, /Saved as version 3\. The judge reads it from the next run\./);
  assert.match(page, /Version 3<\/b>, written by you, today/);
  await send(env, '/guidance', [['text', clean], ['tap', tap(2)]]);
  await send(env, '/guidance', [['text', clean], ['tap', tap(1)]]);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM preferences').get()!.n, 3, 'the same words, and the same tap, make nothing new');
  res = await send(env, '/guidance', [['text', ' \n\t ']]);
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Write something first: the judge always reads your guidance\./);
  assert.deepEqual(log(raw), [['prefer', { version: 3 }]]);
});

test('Guidance saves in the background: the section comes back, and a retry is one version', async () => {
  const { env, raw } = testDb();
  const res = await send(env, '/guidance', [['text', 'Ground floor or a lift.'], ['tap', tap(1)]], true);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-live'), '1');
  const part = await res.text();
  assert.match(part, /^<section[^>]+id="guide"[^>]+data-part/);
  assert.match(part, /Saved as version 3\./);
  await send(env, '/guidance', [['text', 'Ground floor or a lift.'], ['tap', tap(1)]], true);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM preferences').get()!.n, 3);
  const page = await html(env, '/guidance');
  assert.match(page, /<form[^>]+action="\/guidance"[^>]+data-live/);
});

test('every version is listed and can be opened and used again, still by whoever wrote it', async () => {
  const { env, raw } = testDb();
  const start = (await currentPreferences(env, OWNER_HUNT)).text;
  propose(raw, 'pr_1', 'preferences', 'A cellar would be welcome.');
  await send(env, '/guidance/s/pr_1', [['decision', 'accepted']]);
  await send(env, '/guidance', [['text', 'Version four.']]);
  const page = strip(await html(env, '/guidance'));
  assert.match(page, /href="\/guidance\/v\/4"[\s\S]*Version 4[\s\S]*In use[\s\S]*href="\/guidance\/v\/3"[\s\S]*Version 3[\s\S]*href="\/guidance\/v\/2"[\s\S]*Version 2/);
  assert.match(start, /Somewhere to leave the car, indoors or out\./);
  assert.match(strip(await html(env, '/guidance/v/2')), /Somewhere to leave the car, indoors or out\./);
  const one = strip(await html(env, '/guidance/v/3'));
  assert.match(one, /A cellar would be welcome\./);
  assert.ok(!/<textarea/.test(one), 'read-only');
  assert.match(one, /<form method="post" action="\/guidance\/v\/3"><input type="hidden" name="base" value="\d+"><button class="btn[^"]*">Use this version again</);
  assert.equal((await send(env, '/guidance/v/3', [])).headers.get('location'), '/guidance?saved=5');
  assert.deepEqual([(await currentPreferences(env, OWNER_HUNT)).text, (await currentPreferences(env, OWNER_HUNT)).author], ['A cellar would be welcome.', 'accepted'], 'still said to be a suggestion');
  assert.ok(!/Use this version again/.test(strip(await html(env, '/guidance/v/5'))), 'the one in use is not offered again');
  assert.equal((await as(env, '/guidance/v/99')).status, 404);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM preferences').get()!.n, 5);
});

test('a suggestion waits, one at a time, and changes nothing until he taps Use this', async () => {
  const { env, raw } = testDb();
  const start = (await currentPreferences(env, OWNER_HUNT)).text;
  const proposed = `${start}\n\nBudget: up to about € 450.000.`;
  propose(raw, 'pr_1', 'preferences', proposed);
  propose(raw, 'pr_2', 'preferences', 'A second one', 2000);
  const page = strip(await html(env, '/guidance'));
  assert.match(page, /<a class="sugbar" href="\/guidance\/s\/pr_1">[\s\S]*A suggestion for your words/);
  assert.ok(!page.includes('/guidance/s/pr_2'), 'one at a time');
  const before = log(raw).length;
  const s = strip(await html(env, '/guidance/s/pr_1'));
  assert.equal(log(raw).length, before, 'opening it stores nothing');
  assert.match(s, /Your note says € 495\.000 is over your budget\./, 'why, verbatim');
  assert.match(s, /<ins>[^<]*Budget:[^<]*<\/ins>/, 'the change, marked');
  assert.ok(!/would change/.test(s), 'no list of homes: the suggestion carries none');
  assert.match(s, /value="rejected"[^>]*>Keep mine</);
  assert.match(s, /value="accepted"[^>]*>Use this</);
  assert.match(s, /href="\/guidance\?from=pr_1"[^>]*>Edit it first</);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 2, 'still his');
  const res = await send(env, '/guidance/s/pr_1', [['decision', 'accepted'], ['tap', tap(1)]]);
  assert.equal(res.headers.get('location'), '/guidance?saved=3');
  assert.deepEqual([(await currentPreferences(env, OWNER_HUNT)).author, (await currentPreferences(env, OWNER_HUNT)).text], ['accepted', proposed]);
  await send(env, '/guidance/s/pr_2', [['decision', 'rejected']]);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 3, 'Keep mine leaves his words alone');
  assert.deepEqual(log(raw).map((r: any) => [r[0], r[1].decision ?? r[1].version]), [['decide', 'accepted'], ['prefer', 3], ['decide', 'rejected']]);
});

test('Edit it first: the suggestion goes into his editor; saved, the words are his and the suggestion is edited', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_1', 'preferences', 'Suggested <words> & more');
  const page = strip(await html(env, '/guidance?from=pr_1'));
  assert.match(page, /<textarea[^>]*>\nSuggested &lt;words&gt; &amp; more<\/textarea>/);
  assert.match(page, /<input type="hidden" name="proposal" value="pr_1">/);
  await send(env, '/guidance', [['text', 'Suggested <words>, mine'], ['proposal', 'pr_1']]);
  const now = await currentPreferences(env, OWNER_HUNT);
  assert.deepEqual([now.author, now.text, now.proposal_id], ['him', 'Suggested <words>, mine', 'pr_1']);
  assert.equal(raw.prepare('SELECT decision FROM proposals').get()!.decision, 'edited');
  assert.deepEqual(log(raw), [['decide', { proposal_id: 'pr_1', decision: 'edited' }], ['prefer', { version: 3 }]]);
});

test('a suggestion written before words he saved since may not overwrite them', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_1', 'preferences', 'Old idea', 1000);
  await send(env, '/guidance', [['text', 'My newer words']]);
  const s = strip(await html(env, '/guidance/s/pr_1'));
  assert.match(s, /Written for version 2 of your words; you have saved version 3 since\./);
  assert.ok(!/value="accepted"/.test(s), 'no Use this');
  assert.match(s, /Keep mine/);
  assert.match(s, /Edit it first/);
  assert.equal((await send(env, '/guidance/s/pr_1', [['decision', 'accepted']])).status, 409);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).text, 'My newer words');
});

test('The search: a form in his words, saved as versions', async () => {
  const { env, raw } = testDb();
  let page = strip(await html(env, '/search'));
  assert.match(page, /<h1 class="title" tabindex="-1">The search<\/h1>/);
  assert.match(page, /<input type="checkbox" name="type" value="house" checked>/);
  assert.match(page, /<input type="checkbox" name="type" value="apartment" checked>/);
  assert.match(page, /<input[^>]+name="price_max"[^>]+value="510\.000"/);
  assert.match(page, /<input type="radio" name="beds" value="" checked>/);
  assert.match(page, /Version 1, set by you, /);
  assert.match(page, /Not used yet: the runs still search as they were set up\./);
  assert.match(strip(await html(env, '/search/where')), /<label class="pc"><input type="checkbox" name="postcode" value="2800" checked><span class="pl">Mechelen<\/span>/);
  let res = await send(env, '/search', [['type', 'house'], ['postcode', '2800'], ['postcode', '2801'], ['add', 'Etterbeek'],
    ['price_min', ''], ['price_max', '450.000'], ['beds', '2']]);
  assert.equal(res.headers.get('location'), '/search?saved=2');
  assert.deepEqual((await currentScope(env, OWNER_HUNT)).scope, { ...SCOPE, postcodes: ['1040', '2800', '2801'] });
  page = strip(await html(env, '/search?saved=2'));
  assert.match(page, /Saved\.<\/p><button class="link">Undo<\/button>/);
  assert.match(page, /<input type="radio" name="beds" value="2" checked>/, 'the bedrooms he asks for, read back');
  assert.doesNotMatch(page, /<input type="radio" name="beds" value="" checked>/, 'and not Any');
  assert.match(page, /Not used yet/);
  for (const [fields, words] of [
    [[['postcode', '2800'], ['beds', '']], 'Choose at least one type.'],
    [[['type', 'house'], ['beds', '']], 'Keep at least one postcode.'],
    [[['type', 'house'], ['postcode', '2800'], ['price_min', '410000'], ['price_max', '175000']], 'From must be below Up to.'],
    [[['type', 'house'], ['postcode', '2800'], ['add', 'Atlantis']], 'Nothing found for Atlantis. Try a postcode.'],
  ] as Array<[Array<[string, string]>, string]>) {
    res = await send(env, '/search', fields);
    assert.equal(res.status, 400, words);
    assert.ok((await res.text()).includes(words), words);
  }
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM scopes').get()!.n, 2);
  assert.deepEqual(log(raw), [['scope', { version: 2 }]]);
});

test('a suggestion for the search shows the places it adds and removes, and works like one for his words', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_s', 'scope', JSON.stringify({ types: ['house', 'apartment'], postcodes: ['1040', '1150', '2800'], price_min: null, price_max: 510000, bedrooms_min: null }),
    1000, 'Your guidance says around Mechelen or Brussels.');
  assert.match(strip(await html(env, '/search')), /<a class="sugbar" href="\/search\/s\/pr_s">/);
  const s = strip(await html(env, '/search/s/pr_s'));
  assert.match(s, /Where, with this/);
  assert.match(s, /1040<\/b> Etterbeek[\s\S]*Added/);
  assert.match(s, /2000<\/b> Antwerp[\s\S]*Removed[\s\S]*2801<\/b> Heffen[\s\S]*Removed/);
  assert.match(s, /Type, price and bedrooms stay as they are\./);
  assert.match(s, /href="\/search\?from=pr_s"[^>]*>Edit it first/);
  assert.match(strip(await html(env, '/search?from=pr_s')), /<input type="hidden" name="postcode" value="1150">/, 'its postcodes go with its form');
  await send(env, '/search/s/pr_s', [['decision', 'accepted']]);
  assert.deepEqual([(await currentScope(env, OWNER_HUNT)).author, (await currentScope(env, OWNER_HUNT)).scope.postcodes], ['accepted', ['1040', '1150', '2800']]);
});

test('the home screen announces a waiting suggestion in one quiet row', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_1', 'preferences', 'x');
  const page = strip(await html(env, '/'));
  assert.match(page, /<a class="task" href="\/guidance\/s\/pr_1"><span class="txt"><b>A suggestion for your guidance<\/b>/);
});
