// His taps on a home save in the background. With script, a form marked data-live posts with
// the header x-live and gets back the sections it changed, as HTML, to put in place; without
// script the same form posts and is sent back with a 303, as always. Every tap carries an id
// made on his device, and the server keeps a tap once: a retry after a lost answer is not a
// second click.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedVerdicts, session, stepNow, testDb } from '../lib/testdb.ts';

type Env = Parameters<typeof browse>[0];
const V = 'p_a:r_1:final';
const tap = (n: number) => `t-${String(n).padStart(8, '0')}`;

async function send(env: Env, path: string, fields: Record<string, string>, live = true, extra: Record<string, string> = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}), ...extra } });
}
const rows = (raw: any) => raw.prepare('SELECT kind, data FROM actions ORDER BY id').all().map((r: any) => [r.kind, JSON.parse(r.data)]);
const status = (raw: any, id = 'p_a') => stepNow(raw, id);
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();

test('with x-live, a tap is answered with the sections it changed, never a page and never kept', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const res = await send(env, '/p/p_a/react', { thumb: '1', verdict_id: V, back: '/?p=p_a', tap: tap(1) });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-live'), '1', 'says it is a fragment, so a login page is never taken for one');
  assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  const body = await res.text();
  assert.ok(!/<html|<script|<body/i.test(body), 'a fragment, not a page');
  assert.match(body, /^<section[^>]+id="decide-p_a"[^>]+data-part/);
  assert.match(body, /On your shortlist/);
  assert.match(body, /<form[^>]+action="\/p\/p_a\/status"[^>]+data-live/);
  assert.match(body, /<input type="hidden" name="back" value="\/\?p=p_a">/, 'the forms keep saying where he is');
  assert.match(body, /id="history-p_a"[^>]+data-part/, 'the History, which holds his answers, is redrawn too');
  assert.match(body, /Worth a visit/);

  const note = await send(env, '/p/p_a/note', { body: 'ask about the <roof>', tap: tap(2) });
  const notes = await note.text();
  assert.match(notes, /^<section[^>]+id="decide-p_a"[^>]+data-part/, 'his notes are in the panel');
  assert.ok(notes.includes('ask about the &lt;roof&gt;') && !notes.includes('<roof>'), 'escaped');
});

test('without x-live the same post is answered as always: a 303 back to where he was', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const res = await send(env, '/p/p_a/react', { thumb: '-1', verdict_id: V, back: '/?p=p_a' }, false);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/?p=p_a#decide-p_a');
  assert.equal((await send(env, '/p/p_a/note', { body: 'x' }, false)).headers.get('location'), '/p/p_a#decide-p_a');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM actions').get()!.n, 2);
});

test('a fragment passes the same doors as the page: his session and this site only', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const body = new FormData(); body.set('thumb', '1');
  const anon = await browse(env, '/p/p_a/react', { method: 'POST', redirect: 'manual', body, headers: { 'x-live': '1', 'sec-fetch-site': 'same-origin' } });
  assert.equal(anon.status, 303, 'no session: to the login, which his device does not take for a fragment');
  assert.equal(anon.headers.get('x-live'), null);
  const other = await send(env, '/p/p_a/react', { thumb: '1' }, true, { 'sec-fetch-site': 'same-site' });
  assert.equal(other.status, 403);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM actions').get()!.n, 0);
  assert.equal((await send(env, '/p/p_a/react', { thumb: '1', tap: 'not an id!' })).status, 400, 'a tap id is a plain token');
});

test('the same tap sent twice is stored once, for every kind of tap', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  for (let i = 0; i < 2; i++) {
    const res = await send(env, '/p/p_a/react', { thumb: '1', verdict_id: V, tap: tap(1) });
    assert.equal(res.status, 200, 'the retry is answered as a success, with the page as it stands');
    assert.match(await res.text(), /On your shortlist/);
  }
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions').get()!.n, 1);
  for (let i = 0; i < 2; i++) await send(env, '/p/p_a/reason', { reason: 'garden', tap: tap(2) });
  for (let i = 0; i < 2; i++) await send(env, '/p/p_a/status', { user_status: 'visiting', tap: tap(3) });
  for (let i = 0; i < 2; i++) await send(env, '/p/p_a/note', { body: 'once', tap: tap(4) });
  const at = String(raw.prepare('SELECT at FROM reactions').get()!.at);
  for (let i = 0; i < 2; i++) await send(env, '/p/p_a/undo', { at, tap: tap(5) });
  assert.deepEqual(rows(raw).map((r: any) => r[0]), ['react', 'status', 'reason', 'status', 'note', 'undo', 'status']);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM notes').get()!.n, 1);
  // A tap that landed while its first answer was lost, sent again later: still once.
  await send(env, '/p/p_a/react', { thumb: '-1', verdict_id: V, tap: tap(6) });
  await send(env, '/p/p_a/note', { body: 'between' , tap: tap(7) });
  await send(env, '/p/p_a/react', { thumb: '-1', verdict_id: V, tap: tap(6) });
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions WHERE thumb = -1').get()!.n, 1);
});

test('Worth a visit is one write: the answer and the Watching it sets land together', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  raw.exec(`CREATE TRIGGER no_step BEFORE INSERT ON steps BEGIN SELECT RAISE(ABORT, 'down'); END`);
  const res = await send(env, '/p/p_a/react', { thumb: '1', verdict_id: V, tap: tap(1) });
  assert.equal(res.status, 500);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions').get()!.n, 0, 'nothing half-saved');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM actions').get()!.n, 0);
  raw.exec('DROP TRIGGER no_step');
  assert.equal((await send(env, '/p/p_a/react', { thumb: '1', verdict_id: V, tap: tap(1) })).status, 200, 'the retry saves it');
  assert.equal(status(raw), 'watching');
});

test('quick taps are each kept, in the order he made them', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/react', { thumb: '1', verdict_id: V, tap: tap(1) });
  for (const [i, r] of ['location', 'garden', 'light'].entries()) await send(env, '/p/p_a/reason', { reason: r, tap: tap(10 + i) });
  assert.deepEqual(rows(raw).filter((r: any) => r[0] === 'reason').map((r: any) => r[1].reason), ['location', 'garden', 'light']);
});

test('Undo puts his status back as it was before the answer, whatever he chose since', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/react', { thumb: '1', verdict_id: V, tap: tap(1) });
  await send(env, '/p/p_a/status', { user_status: 'offer', tap: tap(2) });
  const offers = async () => (await html(env, '/all?mine=offer')).match(/<li class="row[\s\S]*?<\/li>/g)?.join('') ?? '';
  assert.ok((await offers()).includes('p=p_a'), 'on his shortlist, as an offer');
  const at = String(raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_a'`).get()!.at);
  const res = await send(env, '/p/p_a/undo', { at, tap: tap(3) });
  assert.equal(status(raw), null, 'off his shortlist');
  assert.match(await res.text(), /Worth a visit/, 'the buttons are back');
  assert.deepEqual(rows(raw), [
    ['react', { thumb: 1, because: null, reason: null }],
    ['status', { from: null, to: 'watching', cause: 'worth_a_visit' }],
    ['status', { from: 'watching', to: 'offer', cause: 'chosen' }],
    ['undo', { reaction_at: Number(at), how: 'undo', restores: null }],
    ['status', { from: 'offer', to: null, cause: 'undo' }],
  ]);
  assert.ok(!(await offers()).includes('p=p_a'), 'All homes filtered to Offer made does not list it any more');

  // A step from before any answer (no page of his sets one; a row from before may hold one): he
  // said Worth a visit, made an offer, and took the answer back. A step never outlives the yes
  // it hung on: with no answer left the home has no step, and the log says where it went.
  await send(env, '/p/p_b/status', { user_status: 'visiting', tap: tap(4) });
  await send(env, '/p/p_b/react', { thumb: '1', tap: tap(5) });
  await send(env, '/p/p_b/status', { user_status: 'offer', tap: tap(6) });
  const atB = String(raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_b'`).get()!.at);
  await send(env, '/p/p_b/undo', { at: atB, tap: tap(7) });
  assert.equal(status(raw, 'p_b'), null);
  assert.deepEqual(rows(raw).at(-1), ['status', { from: 'offer', to: null, cause: 'undo' }]);
  // Nothing changed since the answer, and what is there is no step: Undo leaves it alone and says nothing of it.
  await send(env, '/p/p_b/status', { user_status: 'passed', tap: tap(10) });
  await send(env, '/p/p_b/react', { thumb: '-1', tap: tap(8) });
  const n = raw.prepare('SELECT COUNT(*) AS n FROM actions').get()!.n;
  await send(env, '/p/p_b/undo', { at: String(raw.prepare(`SELECT MAX(at) AS at FROM reactions WHERE property_id = 'p_b'`).get()!.at), tap: tap(9) });
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM actions').get()!.n, n + 1, 'the undo only');
  assert.equal(status(raw, 'p_b'), 'passed');
});

test('the page marks what saves in the background: each form on the home, inside a section the server redraws', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const page = await html(env, '/p/p_a');
  for (const id of ['decide', 'history']) assert.match(page, new RegExp(`<[a-z]+[^>]+id="${id}-p_a"[^>]+data-part`), id);
  const forms = page.match(/<form[^>]+action="\/p\/p_a\/[a-z/]+"[^>]*>/g) ?? [];
  assert.ok(forms.length >= 2 && forms.every((f) => / data-live/.test(f)), forms.join('\n'));
  // The screen that teaches it his taste moves on to the next home after an answer: a page load, by design.
  raw.exec(`UPDATE verdicts SET tier = 'opportunity'`);
  const cal = await html(env, '/taste');
  assert.ok(cal.includes('action="/p/p_a/react"'));
  assert.ok(!/<form[^>]+action="\/p\/p_a\/react"[^>]+data-live/.test(cal), 'not live on the calibrate screen');
});

// ---------------------------------------------------------------- what his page does with it

import { CSS } from '../lib/style.ts';

const script = (page: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;

test('one script sends every data-live form in the background, in tap order, and says when a save did not land', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const page = await html(env, '/p/p_a');
  const js = script(page);
  assert.match(js, /addEventListener\('submit'/, 'one delegated submit listener');
  assert.match(js, /form\[data-live\]/);
  assert.match(js, /'x-live':'1'/);
  assert.match(js, /tap/, 'each tap carries its id');
  assert.match(js, /Not saved/);
  assert.match(js, /Try again/);
  assert.match(js, /'online'/, 'a lost save is tried again when the phone is back online');
  assert.ok(!/innerHTML\s*=\s*[^;]*(location|document\.cookie)/.test(js));
  assert.ok(!/\son[a-z]+="/.test(page.replace(/<script[\s\S]*?<\/script>/g, '')), 'no inline event handlers');
});

test('every kind of control shows it is pressed, and busy, in both themes; sheets keep their scroll to themselves', () => {
  for (const sel of ['.btn:active', '.ans button:active', '.then button:active', '.pm button:active', '.link:active', '.tabs a:active', '.row>a:active'])
    assert.ok(CSS.includes(sel), sel);
  assert.match(CSS, /\.wait\{/, 'a busy look for the control on its way');
  assert.match(CSS, /\[aria-busy=true\]/);
  assert.match(CSS, /p\.unsaved\{/);
  assert.match(CSS, /touch-action:manipulation/);
  assert.match(CSS, /\.panel\{[^}]*overscroll-behavior:contain/);
  assert.match(CSS, /\.viewer \.slides\{[^}]*overscroll-behavior:contain/);
  assert.ok(!/^\.unset:hover/m.test(CSS), 'hover only where there is one');
  assert.match(CSS, /@media \(hover:hover\)\{[^}]*\.unset:hover/);
  assert.match(CSS, /prefers-reduced-motion:reduce\)\{[^\n]*\.btn:active,\.ans button:active,\.then button:active,\.pm button:active\{transform:none\}/, 'nothing shrinks under reduced motion');
  assert.match(CSS, /\[data-part\] button\.unsent\{outline:2px dashed/, 'a tap not saved stays lit, outlined');
});

test('the first photo on screen is fetched first; the rest wait until they are near', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000]]);
  raw.exec(`UPDATE listings SET data = '{"photos":["https://img.example/1.jpg","https://img.example/2.jpg","https://img.example/3.jpg"]}'`);
  const page = await html(env, '/p/p_a');
  const imgs = page.match(/<img[^>]*>/g)!;
  assert.match(imgs[0]!, /src="https:\/\/img\.example\/1\.jpg"[^>]*loading="eager"[^>]*fetchpriority="high"/);
  assert.ok(imgs.slice(1).every((i) => /loading="lazy"/.test(i)), 'the others lazy');
  assert.ok(imgs.every((i) => /decoding="async"/.test(i)));
  // The phone's home screen carries a hidden home beside its list: its photos stay lazy.
  const home = await html(env, '/');
  const hidden = home.split('class="detail auto"')[1] ?? '';
  assert.ok(!/fetchpriority/.test(hidden), 'nothing hidden is fetched first');
});

// ---------------------------------------------------------------- a home opens in place

test('with x-live, a list with ?p= answers with the home alone, to open over the list in place', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000], ['p_b', 'maybe', 60, 1000]]);
  const cookie = await session(env);
  for (const path of ['/?p=p_b', '/all?p=p_b']) {
    const res = await browse(env, path, { headers: { cookie, 'x-live': '1' } });
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('x-live'), '1');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.text();
    assert.match(body, /^<section class="detail"[^>]* data-title="Teststraat 1"/, path);
    assert.ok(!/<html|<script|class="list"/.test(body), `${path}: the home only`);
    assert.match(body, /<form[^>]+action="\/p\/p_b\/react"[^>]+data-live/);
    assert.match(body, new RegExp(`name="back" value="${path.replace(/[?]/g, '\\?')}"`), 'its forms say which list he is on');
  }
  const page = await (await browse(env, '/?p=p_b', { headers: { cookie } })).text();
  assert.match(page, /^<!doctype html>/, 'without x-live, the page as before');
  const anon = await browse(env, '/?p=p_b', { redirect: 'manual', headers: { 'x-live': '1' } });
  assert.equal(anon.status, 303, 'his session first');
});

test('the page script opens a home from its row in place, and Back closes it', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const js = script(await html(env, '/'));
  assert.match(js, /\.row>a/);
  assert.match(js, /pushState/);
  assert.match(js, /replaceState/);
  assert.match(js, /'popstate'/);
  assert.match(js, /detail-open/);
});
