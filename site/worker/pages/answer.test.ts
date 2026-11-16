// Answering a home: one panel holds the whole
// act. Two equal answers; after a yes, how far he got; the judge's eight rows, each with his −
// and +; his notes for the judge. Every tap is one row in the log, in order, once; without
// script every control is a plain form post that comes back to the panel.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, byHand, seedVerdicts, session, stepNow, testDb } from '../lib/testdb.ts';

type Env = Parameters<typeof browse>[0];
const V = 'p_a:r_1:final';
const tap = (n: number) => `t-${String(n).padStart(8, '0')}`;
const FIT = {
  location: { score: 3, basis: 'facts', note: '2.4 km to Mechelen centre, a parking place listed' },
  space: { score: 3, basis: 'facts', note: '2 bedrooms, 102 m²' },
  light: { score: 3, basis: 'text', note: 'the text promises evening sun; no photo shows it' },
  energy: { score: null, basis: null, note: null },
  condition: { score: 3, basis: 'text', note: null },
  outdoor: { score: 3, basis: 'facts', note: 'terrace of 12 m²' },
  price: { score: 2, basis: 'facts', note: '4,250 €/m²' },
};

async function send(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const rows = (raw: any) => raw.prepare('SELECT kind, verdict_id, data FROM actions ORDER BY id').all().map((r: any) => [r.kind, JSON.parse(r.data)]);
const panel = (page: string) => page.split(/<section[^>]+id="decide-/)[1]!.split('</section>')[0]!;
const pressed = (part: string) => [...part.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*aria-pressed="true"/g)].map((m) => m[1]);

async function judged(fit: unknown = FIT) {
  const t = testDb();
  await seedVerdicts(t.env, [['p_a', 'opportunity', 75, 1000]]);
  t.raw.prepare(`UPDATE verdicts SET fit = ?`).run(JSON.stringify(fit));
  return t;
}

test('before an answer: two equal buttons, neither chosen; the eight sides untouched; notes for the judge', async () => {
  const { env } = await judged();
  const page = (await html(env, '/p/p_a')).replace(/<style>[\s\S]*?<\/style>/, '');
  const p = panel(page);
  const ans = /<form class="ans"[^>]*action="\/p\/p_a\/react"[^>]*>([\s\S]*?)<\/form>/.exec(p);
  assert.ok(ans, 'the answer is one form');
  assert.match(ans![0], /data-live/);
  const buttons = ans![1]!.match(/<button[^>]*>[^<]*<\/button>/g)!;
  assert.deepEqual(buttons.map((b) => />([^<]*)</.exec(b)![1]), ['Not for me', 'Worth a visit']);
  assert.equal(new Set(buttons.map((b) => /class="([^"]*)"/.exec(b)?.[1] ?? '')).size, 1, 'they look the same');
  assert.ok(buttons.every((b) => /aria-pressed="false"/.test(b)), 'neither is chosen');
  assert.ok(!/Then/.test(p), 'how far he got shows only after a yes');
  assert.match(p, /Against your taste/);
  assert.match(p, /\+ good, − bad, or leave it/);
  const sides = [...p.matchAll(/aria-label="([A-Za-z]+): bad"/g)].map((m) => m[1]);
  assert.deepEqual(sides, ['Place', 'Size', 'Light', 'Energy', 'State', 'Outside', 'Price', 'Parking']);
  assert.deepEqual(pressed(p), [], 'nothing marked');
  assert.match(p, /<form[^>]+action="\/p\/p_a\/mark\/light"[^>]+data-live/);
  assert.match(p, /<button[^>]*name="value" value="-1"[^>]*aria-label="Light: bad"/);
  assert.match(p, /<button[^>]*name="value" value="1"[^>]*aria-label="Light: good"/);
  assert.match(p, /the text promises evening sun; no photo shows it/, 'the judge\'s line beside his mark');
  assert.match(p, /<span class="k">Parking<\/span><svg[^>]*>(<circle[^>]*class="q"\/>){4}<\/svg><span class="vh">not known\. <\/span><span class="n q">Not in the ad&#39;s details<\/span>/,
    'Parking says what is known of it (pages/parking-row.test.ts): of this home, nothing');
  assert.match(p, /<label[^>]*>Notes for the judge<\/label>/);
  assert.match(p, /placeholder="What decided it\? The judge reads this\."/);
  assert.match(p, /<form[^>]+action="\/p\/p_a\/note"[^>]+data-live/);
  // What went: the one-reason chips, the second list, the notes section, "Your reactions".
  assert.ok(!/chipbtn|name="reason"/.test(page), 'no reasons');
  assert.ok(!/class="b-side"|<ul class="fitr">/.test(page), 'the judge\'s rows moved into the panel');
  assert.ok(!/id="notes"|Your reactions|Watching/.test(page));
});

test('a home not judged yet shows the eight sides without dots under "Each side"', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await byHand(env).prepare(`DELETE FROM verdicts`).run();
  const p = panel(await html(env, '/p/p_a'));
  assert.match(p, /Not judged yet/);
  assert.match(p, /The judge has not seen it\. Your answer counts all the same\./);
  assert.match(p, /Each side/);
  assert.ok(!/Against your taste/.test(p));
  assert.equal((p.match(/aria-label="[A-Za-z]+: good"/g) ?? []).length, 8);
  assert.ok(!/<circle/.test(p), 'no dots');
});

test('a mark: one tap sets it, the other button switches it, the lit one clears it; each tap one row, once', async () => {
  const { env, raw } = await judged();
  let res = await send(env, '/p/p_a/mark/light', { value: '1', verdict_id: V, tap: tap(1) });
  assert.equal(res.status, 200);
  let p = await res.text();
  assert.match(p, /^<section[^>]+id="decide-p_a"[^>]+data-part/);
  assert.deepEqual(pressed(p), ['Light: good']);
  assert.match(p, /<button[^>]*name="value" value="0"[^>]*aria-label="Light: good"[^>]*aria-pressed="true"/, 'lit: a tap clears it');
  p = await (await send(env, '/p/p_a/mark/light', { value: '-1', verdict_id: V, tap: tap(2) })).text();
  assert.deepEqual(pressed(p), ['Light: bad']);
  await send(env, '/p/p_a/mark/light', { value: '-1', verdict_id: V, tap: tap(2) });   // the same tap again
  p = await (await send(env, '/p/p_a/mark/light', { value: '0', verdict_id: V, tap: tap(3) })).text();
  assert.deepEqual(pressed(p), []);
  assert.deepEqual(rows(raw), [['mark', { category: 'light', value: 1 }], ['mark', { category: 'light', value: -1 }], ['mark', { category: 'light', value: 0 }]]);
  assert.ok(raw.prepare('SELECT verdict_id FROM actions').all().every((r: any) => r.verdict_id === V), 'each names the verdict on screen');
  assert.equal((await send(env, '/p/p_a/mark/vibes', { value: '1' })).status, 404);
  assert.equal((await send(env, '/p/p_a/mark/light', { value: '2' })).status, 400);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM actions').get()!.n, 3);
});

test('three sides marked quickly are all kept, in the order he tapped; marks need no answer, and Parking can be marked', async () => {
  const { env, raw } = await judged();
  for (const [i, [side, v]] of ([['space', '1'], ['parking', '1'], ['location', '-1']] as const).entries()) {
    await send(env, `/p/p_a/mark/${side}`, { value: v, tap: tap(10 + i) });
  }
  assert.deepEqual(rows(raw).map((r: any) => [r[1].category, r[1].value]), [['space', 1], ['parking', 1], ['location', -1]]);
  assert.deepEqual(pressed(panel(await html(env, '/p/p_a'))), ['Place: bad', 'Size: good', 'Parking: good']);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions').get()!.n, 0);
});

test('without script a mark is a plain post that comes back to the panel', async () => {
  const { env, raw } = await judged();
  const res = await send(env, '/p/p_a/mark/space', { value: '-1', back: '/?p=p_a' }, false);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/?p=p_a#decide-p_a');
  assert.equal((await send(env, '/p/p_a/note', { body: 'x' }, false)).headers.get('location'), '/p/p_a#decide-p_a');
  assert.equal(raw.prepare(`SELECT value FROM marks`).get()!.value, -1);
});

test('the answer: the chosen one filled; tapping it again clears it; the other one is a new answer', async () => {
  const { env, raw } = await judged();
  let p = await (await send(env, '/p/p_a/react', { thumb: '1', verdict_id: V, tap: tap(1) })).text();
  assert.match(p, /<button[^>]*name="thumb" value="0"[^>]*aria-pressed="true"[^>]*>Worth a visit</, 'lit, and a tap clears it');
  assert.match(p, /<button[^>]*name="thumb" value="-1"[^>]*aria-pressed="false"[^>]*>Not for me</);
  assert.match(p, /On your shortlist/);
  assert.match(p, /<form[^>]+action="\/p\/p_a\/undo"[^>]*>[\s\S]*?>Undo</, 'Undo while he is here');
  assert.match(p, /Then[\s\S]*Visiting[\s\S]*Offer made/);
  p = await (await send(env, '/p/p_a/react', { thumb: '-1', verdict_id: V, tap: tap(2) })).text();
  assert.match(p, /Off your list/);
  assert.ok(!/Offer made/.test(p), 'no steps after a no');
  assert.equal(stepNow(raw, 'p_a'), 'passed');
  const noAt = String(raw.prepare('SELECT at FROM reactions WHERE undone_at IS NULL').get()!.at);
  p = await (await send(env, '/p/p_a/react', { thumb: '0', at: noAt, tap: tap(3) })).text();
  assert.ok(!/aria-pressed="true"[^>]*>(Worth a visit|Not for me)</.test(p), 'cleared');
  const at = raw.prepare('SELECT at FROM reactions ORDER BY id').all().map((r: any) => r.at);
  assert.deepEqual(rows(raw), [
    ['react', { thumb: 1, because: null, reason: null }],
    ['status', { from: null, to: 'watching', cause: 'worth_a_visit' }],
    ['undo', { reaction_at: at[0], how: 'answer', restores: null }],
    ['react', { thumb: -1, because: null, reason: null }],
    ['status', { from: 'watching', to: 'passed', cause: 'not_for_me' }],
    ['undo', { reaction_at: at[1], how: 'take-back', restores: null }],
    ['status', { from: 'passed', to: null, cause: 'undo' }],   // as before the Yes the No replaced
  ]);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions WHERE undone_at IS NULL').get()!.n, 0, 'one live answer at most');
  assert.equal((await send(env, '/p/p_a/react', { thumb: '0', tap: tap(4) })).status, 200, 'clearing nothing is no error');
  assert.equal(rows(raw).length, 7, 'and leaves no row');
});

test('then: Visiting and Offer made light one after the other; the lit one steps back', async () => {
  const { env, raw } = await judged();
  await send(env, '/p/p_a/react', { thumb: '1', tap: tap(1) });
  let p = await (await send(env, '/p/p_a/status', { user_status: 'offer', tap: tap(2) })).text();
  const then = /<form class="then"[^>]*action="\/p\/p_a\/status"[^>]*>[\s\S]*?<\/form>/.exec(p)![0];
  assert.match(then, /<button[^>]*value="watching"[^>]*aria-pressed="true"[^>]*>.*Visiting</, 'an offer lights Visiting too, and a tap on it steps back to before the visit');
  assert.match(then, /<button[^>]*value="visiting"[^>]*aria-pressed="true"[^>]*>.*Offer made</, 'the lit offer steps back to visiting');
  p = await (await send(env, '/p/p_a/status', { user_status: 'watching', tap: tap(3) })).text();
  assert.ok(!/aria-pressed="true"/.test(/<form class="then"[\s\S]*?<\/form>/.exec(p)![0]), 'back to before the visit');
  assert.deepEqual(rows(raw).slice(2).map((r: any) => r[1].to), ['offer', 'watching']);
});

test('the status line: just answered, returning later, and judged again since', async () => {
  const { env, raw } = await judged();
  const old = Date.UTC(2026, 10, 16, 12);
  raw.prepare(`INSERT INTO reactions (property_id, verdict_id, at, thumb) VALUES ('p_a', 'p_a:r_0:final', ?, 1)`).run(old);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, current)
               SELECT 'p_a:r_0:final', 'p_a', 'r_1', 500, 'final', 'maybe', 66, 'older', input_hash, 'jv0', 'test', 0 FROM verdicts LIMIT 1`).run();
  const p = panel(await html(env, '/p/p_a'));
  assert.match(p, /Your answer: worth a visit, 16 Nov/);
  assert.match(p, /Judged again since your answer: was Maybe, 66/);
  assert.ok(!/>Undo</.test(p), 'Undo is for while he is on the page after answering');
});

test('notes for the judge are in the panel, escaped, and saved the same way', async () => {
  const { env, raw } = await judged();
  const res = await send(env, '/p/p_a/note', { body: 'But <b>its</b> higher & "ours"', tap: tap(1) });
  const p = await res.text();
  assert.match(p, /^<section[^>]+id="decide-p_a"/);
  assert.ok(p.includes('But &lt;b&gt;its&lt;/b&gt; higher &amp; &quot;ours&quot;') && !p.includes('<b>its'));
  await send(env, '/p/p_a/note', { body: 'again', tap: tap(1) });
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM notes').get()!.n, 1);
});

test('History holds his answers, steps and marks beside the price changes; an old reason still reads', async () => {
  const { env, raw } = await judged();
  raw.exec(`INSERT INTO actions (at, kind, property_id, data, asked) VALUES
    (100, 'react', 'p_a', '{"thumb":-1,"because":null,"reason":"no_garage"}', 1),
    (200, 'reason', 'p_a', '{"reason":"too_small","reaction_at":100}', 1)`);
  await send(env, '/p/p_a/mark/light', { value: '-1', tap: tap(1) });
  const hist = (await html(env, '/p/p_a')).split('<h2>History</h2>')[1]!.split('</ul>')[0]!;
  assert.match(hist, /You: light −/);
  assert.match(hist, /You: not for me, no garage/);
  assert.match(hist, /You: the main reason, too small/);
});

test('on the calibrate screen an answer moves on; marks and notes save in place', async () => {
  const { env } = await judged();
  const cal = await html(env, '/taste');
  assert.ok(/<form class="ans"[^>]+action="\/p\/p_a\/react"/.test(cal));
  assert.ok(!/<form class="ans"[^>]+data-live/.test(cal), 'the answer posts and the next home comes');
  assert.match(cal, /<form[^>]+action="\/p\/p_a\/mark\/light"[^>]+data-live/);
});

test('the page script: a toggle works out its value at the tap, the status line says saving, saved, not saved, and the queue survives a reload', async () => {
  const { env } = await judged();
  const page = await html(env, '/p/p_a');
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
  assert.match(js, /data-toggle/);
  assert.match(js, /data-chain/);
  assert.match(js, /dataset\.off\|\|'0'/, 'lit, a tap sends its way back (0 unless it says otherwise)');
  assert.match(js, /'Saving…'/);
  assert.match(js, />=1000/, 'nothing said for the first second');
  assert.match(js, /'Saved'/);
  assert.match(js, /not saved'\+\(stuck\?': no connection':' yet'\)/, 'no connection is said only when there is none');
  assert.match(js, /classList\.add\(stuck\?'unsent':'wait'\)/, 'a tap not saved stays lit, outlined');
  assert.match(js, /localStorage/);
  assert.match(js, /ls\('q:'\+tab/, 'the queue is kept on the phone');
  assert.ok(!/'focusout'/.test(js), 'a note is added by his act alone: leaving the field sends nothing');
  assert.match(js, /data-add/);
  assert.match(js, /data-draft/);
  assert.match(js, /data-dirty/);
  // Every toggle on the page carries what the script needs, and works without it.
  for (const b of panel(page).match(/<button name="(thumb|value|user_status)"[^>]*>/g)!) assert.match(b, /value="[^"]+" data-v="[^"]+"/);
  assert.match(panel(page), /<form class="ans"[^>]*data-toggle data-said/, 'the answer says itself what it did: no "Saved" over it');
});
