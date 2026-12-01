// Same home?, one address: what his seams say, which pairs make one
// screen, and a Save, its steps and its Undo through the Worker, on real SQL. Each answer is his
// answer to one pair, as the pair's own page stores it; nothing is rewritten, and a Save that
// would make one flat of homes something keeps apart writes nothing at all.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildingOf, buildingStatements, plan, screenOf } from './building.ts';
import { many } from './lib/db.ts';
import { screensFrom, stackCount, type ScreenRow } from './lib/screens.ts';
import { browse, ntfyInbox, post, session, T0, testDb, GATE } from './lib/testdb.ts';

ntfyInbox();
const HOUR = 3_600_000;
type Env = Parameters<typeof post>[0];
type Raw = ReturnType<typeof testDb>['raw'];

// ---------------------------------------------------------------- what his seams say

// Quai du Dessin 17: three ads of 96 m² and 2 bedrooms, three of 78 m² and
// 1 bedroom, one of 79 m² and one of 74 m² without bedrooms. The columns in the order shown; the
// facts settle every 96 m² ad against every smaller one; the 13 pairs left wait.
const QUAI = (() => {
  const big = [0, 1, 2];
  const small = [3, 4, 5, 6, 7];
  const ties = Array.from({ length: 8 }, (_, x) => Array.from({ length: 8 }, (_, y) =>
    x === y ? '-' : big.includes(x) === big.includes(y) ? 'w' : 'f').join(''));
  const pairs: Array<[number, number]> = [];
  for (const g of [big, small]) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) pairs.push([g[i]!, g[j]!]);
  return { ties, pairs };
})();
const tally = (answers: Array<string | null>) => ({ same: answers.filter((a) => a === 'same').length, different: answers.filter((a) => a === 'different').length,
  waits: answers.filter((a) => a === null).length });

test('his seams: eight taps answer all 13 pairs at Quai du Dessin 17', () => {
  assert.equal(QUAI.pairs.length, 13);
  // = = (facts) = = ≠ ≠: the 96 m² ads one flat, the three 78 m² ads one flat, 79 m² its own, 74 m² its own.
  const r = plan(['eq', 'eq', '', 'eq', 'eq', 'ne', 'ne'], QUAI.ties, QUAI.pairs);
  assert.equal(r.broken, -1);
  assert.deepEqual(r.seams, ['eq', 'eq', 'ne', 'eq', 'eq', 'ne', 'ne'], 'the seam the facts hold is ≠ whatever was sent');
  assert.deepEqual(tally(r.answers), { same: 6, different: 7, waits: 0 });
  assert.deepEqual(r.runs, [[0, 2, true], [3, 5, true], [6, 6, true], [7, 7, true]]);
});

test('his seams: four taps link the equal ads and leave the rest waiting', () => {
  const r = plan(['eq', 'eq', '', 'eq', 'eq', '', ''], QUAI.ties, QUAI.pairs);
  assert.deepEqual(tally(r.answers), { same: 6, different: 0, waits: 7 });
  // The 78 m² flat is not closed off on its right: nothing is said of it against the 79 m² ad.
  assert.deepEqual(r.runs[1], [3, 5, false]);
});

test('his seams: two flats either side of one ≠, or two flats each closed off, are two homes; nothing else is', () => {
  const r = plan(['', '', '', 'ne', '', '', ''], QUAI.ties, QUAI.pairs);
  // Only 78 m² (col 4) against 78 m² (col 5) is said, by the ≠ between them.
  assert.deepEqual(tally(r.answers), { same: 0, different: 1, waits: 12 });
  const closed = plan(['ne', 'ne', '', 'ne', 'ne', 'ne', 'ne'], QUAI.ties, QUAI.pairs);
  assert.deepEqual(tally(closed.answers), { same: 0, different: 13, waits: 0 });
});

test('his seams: = never makes one flat of homes something keeps apart, or that no pair links', () => {
  // X, Y, Z: X and Y wait, Y and Z wait, the facts keep X and Z apart.
  const ties = ['-wf', 'w-w', 'fw-'];
  const pairs: Array<[number, number]> = [[0, 1], [1, 2]];
  assert.equal(plan(['eq', ''], ties, pairs).broken, -1);
  const r = plan(['eq', 'eq'], ties, pairs);
  assert.equal(r.broken, 0);
  assert.equal(r.why, 'f');
  for (const t of ['t', 'u']) assert.equal(plan(['eq', 'eq'], ['-w' + t, 'w-w', t + 'w-'], pairs).why, t);
  // Two homes no pair links: = is not one flat.
  const loose = plan(['eq'], ['--', '--'], []);
  assert.equal(loose.broken, 0);
  assert.equal(loose.why, '-');
});

test('his seams: the page runs this very function, with nothing from outside it', () => {
  const copy = new Function('__name', `return (${plan.toString()});`)((f: unknown) => f) as typeof plan;
  for (const seams of [['eq', 'eq', '', 'eq', 'eq', 'ne', 'ne'], ['eq', 'eq', '', 'eq', 'eq', '', ''], ['', 'ne', '', '', 'eq', '', 'ne']]) {
    assert.deepEqual(copy(seams, QUAI.ties, QUAI.pairs), plan(seams, QUAI.ties, QUAI.pairs));
  }
});

// ---------------------------------------------------------------- the screens of the stack

test('screens: two pairs or more at one address are one screen, where its first pair stands', () => {
  const row = (id: number, ba: string | null, ha: string, hb: string, na = 1, nb = 1, bb = ba): ScreenRow => ({ id, ba, bb, ha, na, hb, nb });
  const rows = [row(1, 'X', 'h1', 'h2'), row(2, null, 'h7', 'h8'), row(3, 'X', 'h2', 'h3'), row(4, 'X', 'h1', 'h3', 2), row(5, 'Y', 'h5', 'h6'),
    row(6, 'Z', 'h9', 'h10', 1, 1, 'W'), row(7, 'Z', 'h9', 'h11')];
  const screens = screensFrom([1, 2, 3, 4, 5, 6, 7], rows);
  // 4: a side in two homes; 5: alone at its address; 6: between two addresses; 7: then alone at Z.
  assert.deepEqual(screens, [{ pairs: [1, 3], at: 'X', homes: 3 }, { pairs: [2], at: null, homes: 2 }, { pairs: [4], at: null, homes: 2 },
    { pairs: [5], at: null, homes: 2 }, { pairs: [6], at: null, homes: 2 }, { pairs: [7], at: null, homes: 2 }]);
  assert.equal(stackCount(1, screens, { at: 'X' }), 6);
  assert.equal(stackCount(3, screens, { pair: 99 }), 9, 'a pair shown that does not wait is counted once');
});

// ---------------------------------------------------------------- through the Worker

const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const send = async (env: Env, body: unknown) => {
  const res = await post(env, '/api/ingest', body);
  assert.equal(res.status, 200, await res.clone().text());
};
const one = (raw: Raw, sql: string, ...args: unknown[]) => ({ ...(raw.prepare(sql).get(...(args as [])) as Record<string, unknown>) });
const all = (raw: Raw, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...(args as [])).map((r) => ({ ...(r as Record<string, unknown>) }));

interface Flat { id: string; price: number | null; m2: number; beds: number | null; source: string }
/** Homes at one street and number, one ad each, and every pair between them; the pairs `settled` by the facts. */
async function seedAt(env: Env, n: number, street: string, number: string, flats: Flat[], settled: Array<[string, string, string]> = []) {
  await send(env, { run: run(n), properties: flats.map((f, i) => ({ id: f.id, postcode: '2000', street, number, box: null, lat: 51.2183 + i / 100_000, lon: 4.4213,
      type: 'apartment', bedrooms: f.beds, living_m2: f.m2, price: f.price, status: 'for_sale', address_slot: i })),
    listings: flats.map((f) => ({ key: `${f.source}:${f.id}`, property_id: f.id, source: f.source, source_id: f.id, url: `https://www.${f.source}.test/${f.id}`,
      data: { price: f.price, photos: [`https://img.test/${f.id}/1.jpg`], epc_kwh: 20 }, hash: `h-${f.id}`, row_hash: 'r', price: f.price, status: 'for_sale', missed_runs: 0, gone: false })) });
  const candidates = flats.flatMap((a, i) => flats.slice(i + 1).map((b) => ({ a: a.id, b: b.id, reason: 'one of several homes at this address', evidence: null })));
  await send(env, { run: run(n + 1), candidates });
  if (settled.length) await send(env, { run: run(n + 2), settled: settled.map(([a, b, rule]) => ({ a, b, rule })) });
}

let taps = 0;
const tap = () => `tap-${String(++taps).padStart(8, '0')}`;
async function postForm(env: Env, path: string, body: URLSearchParams | Record<string, string | string[]>, live = true) {
  const form = new FormData();
  const entries = body instanceof URLSearchParams ? [...body.entries()] : Object.entries(body).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]));
  for (const [k, v] of entries) form.append(k!, v!);
  return browse(env, path, { method: 'POST', redirect: 'manual', body: form,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const page = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** The Save form of an address's screen as his page sends it: its hidden fields, and his seams. */
function saveForm(html: string, seams: string[], answer = 'save'): URLSearchParams {
  const form = /<form id="bsave"[^>]*>([\s\S]*?)<\/form>/.exec(html)?.[1];
  assert.ok(form, 'the screen has its Save form');
  const body = new URLSearchParams();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) body.append(m[1]!, unesc(m[2]!));
  const drawn = [...html.matchAll(/<(select|input type="hidden") name="seam" (?:value="ne" )?form="bsave"/g)].map((m) => (m[1] === 'select' ? 'select' : 'held'));
  assert.equal(drawn.length, seams.length, 'one seam between each two columns');
  drawn.forEach((d, i) => body.append('seam', d === 'held' ? 'ne' : seams[i]!));
  body.set('answer', answer);
  body.set('tap', tap());
  return body;
}
/** A form in a part: its hidden fields, and the answer its button sends. */
function formIn(html: string, marker: RegExp): URLSearchParams | null {
  const m = marker.exec(html);
  if (!m) return null;
  const body = new URLSearchParams();
  for (const f of m[1]!.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) body.append(f[1]!, unesc(f[2]!));
  body.set('answer', /<button[^>]* name="answer" value="([a-z]+)"/.exec(m[0])![1]!);
  body.set('tap', tap());
  return body;
}
const STEP = /<form method="post" action="\/same\/at\/[^"]*" data-live data-said data-step>([\s\S]*?)<\/form>/;
const UNDO = /<form method="post" action="\/same\/at\/[^"]*" data-live data-said data-once>((?:(?!<\/form>)[\s\S])*?value="undo"[\s\S]*?)<\/form>/;

const KAAI = '/same/at/2000/kaai/17';
// Kaai 17: two flats of 96 m² and 2 bedrooms, two of 78 m² and 1 bedroom; the facts settle the
// four pairs across, two pairs wait. And a pair at another address, raised later.
async function kaai(made: ReturnType<typeof testDb>) {
  await seedAt(made.env, 1, 'Kaai', '17', [
    { id: 'p_1', price: 412000, m2: 96, beds: 2, source: 'site-a' }, { id: 'p_2', price: 412000, m2: 96, beds: 2, source: 'site-c' },
    { id: 'p_3', price: 371000, m2: 78, beds: 1, source: 'site-a' }, { id: 'p_4', price: 371000, m2: 78, beds: 1, source: 'site-b' },
  ], [['p_1', 'p_3', 'other bedrooms'], ['p_1', 'p_4', 'other bedrooms'], ['p_2', 'p_3', 'other bedrooms'], ['p_2', 'p_4', 'other bedrooms']]);
  await seedAt(made.env, 10, 'Rue du Modèle', '3', [{ id: 'p_8', price: 300000, m2: 60, beds: 1, source: 'site-e' }, { id: 'p_9', price: 300000, m2: 60, beds: 1, source: 'site-a' }]);
  const id = (a: string, b: string) => Number(one(made.raw, `SELECT id FROM match_candidates WHERE a = ? AND b = ?`, a, b).id);
  return { p12: id('p_1', 'p_2'), p34: id('p_3', 'p_4'), p89: id('p_8', 'p_9') };
}

test('the stack: an address where two pairs wait is one screen, counted once, its homes side by side', async () => {
  const made = testDb();
  const { env } = made;
  await kaai(made);
  const html = await page(env, '/same');
  assert.match(html, /data-url="\/same\/at\/2000\/kaai\/17"/, 'the front of the stack is the address');
  assert.match(html, /<span class="cnt">1 of 2<\/span>/, 'two screens: the address and the pair elsewhere');
  assert.match(html, /<h2>Kaai 17<\/h2>/);
  assert.match(html, /4 ads give this address without a box\. Say which of them are one flat\./);
  // The order: the dearer flat's homes first; between 96 m² and 78 m² the facts' ≠, which says why.
  const cols = [...html.matchAll(/<input type="hidden" name="col" value="([^"]+)">/g)].map((m) => m[1]!.split('=')[0]);
  assert.deepEqual(cols, ['p_1', 'p_2', 'p_3', 'p_4']);
  assert.match(html, /class="bfixed" data-why="The facts keep these apart: other bedrooms\."/);
  assert.equal([...html.matchAll(/<select name="seam"/g)].length, 2);
  assert.match(html, /<span class="bfv span" style="grid-row:4;grid-column:1 \/ 4">€ 412\.000<\/span>/, 'a price two neighbours share is written once across them');
  // Nothing is suggested: no seam chosen, no answer marked.
  assert.doesNotMatch(html, /<option value="(eq|ne)" selected/);
  // The pair's own page still answers that pair alone.
  assert.match(await page(env, '/same/1'), /Are these two ads for the same home\?/);
});

test('every count of Same home? is of the screens, as the stack counts them: the rail, Settings, his answers, Today, and each redraw', async () => {
  const made = testDb();
  const { env } = made;
  const { p89 } = await kaai(made);
  await seedAt(env, 20, 'Markt', '7', [{ id: 'p_m1', price: 250000, m2: 55, beds: 1, source: 'site-a' },
    { id: 'p_m2', price: 250000, m2: 55, beds: 1, source: 'site-e' }, { id: 'p_m3', price: 250000, m2: 55, beds: 1, source: 'site-b' }]);
  // Six pairs wait: two at Kaai 17, one screen; the pair at Rue du Modèle 3; three at Markt 7, one screen. Three screens, never six.
  const rail = (html: string) => /<small class="sug" id="rail-same" data-part>([^<]*)<\/small>/.exec(html)?.[1];
  const stack = await page(env, '/same');
  assert.match(stack, /<span class="cnt">1 of 3<\/span>/);
  assert.equal(rail(stack), '3', 'the rail beside the stack');
  const settings = await page(env, '/settings');
  assert.match(settings, /Same home\?<small class="sug">3 questions to answer</, 'Settings');
  assert.equal(rail(settings), '3');
  const answers = await page(env, '/same/answers');
  assert.match(answers, /<b>3 questions to answer<\/b>/, 'his answers');
  assert.equal(rail(answers), '3');
  // Today names the first screen, the one its tap opens: the address, all its homes, and the screens after it.
  const today = await page(env, '/');
  assert.match(today, /<b>Same home\?<\/b><small>4 homes at Kaai 17, [^<,]+, and 2 more<\/small>/, 'the row on Today');
  assert.equal(rail(today), '3');
  assert.equal(rail(await page(env, '/p/p_8')), '3', 'a home\'s page');
  // An answer to the pair at Rue du Modèle, on its own page: its reply redraws the rail, one screen fewer.
  const reply = await (await postForm(env, `/same/${p89}`, { pair: String(p89), from: 'same', answer: 'different', tap: tap() })).text();
  assert.equal(rail(reply), '2', 'the reply of a pair');
  assert.match(await page(env, '/settings'), /2 questions to answer/);
  assert.match(await page(env, '/'), /<small>4 homes at Kaai 17, [^<,]+, and 1 more<\/small>/);
  // A Save of Kaai 17: its reply brings Markt 7 in place and redraws the rail, one screen of three pairs left.
  const saved = await (await postForm(env, KAAI, saveForm(await page(env, KAAI), ['eq', 'ne', 'eq']))).text();
  assert.match(saved, /<h2>Markt 7<\/h2>/);
  assert.equal(rail(saved), '1', 'the reply of a Save');
  assert.match(await page(env, '/settings'), /Same home\?<small class="sug">1 question to answer</);
  assert.match(await page(env, '/'), /<small>3 homes at Markt 7, [^<,]+<\/small>/, 'nothing after it');
});

test('Save: each pair his seams settle is answered as its own page answers it, with the screen kept; Undo takes it all back', async () => {
  const made = testDb();
  const { env, raw } = made;
  const { p12, p34, p89 } = await kaai(made);
  const html = await page(env, KAAI);
  const body = saveForm(html, ['eq', 'ne', 'eq']);
  made.calls();
  const res = await postForm(env, KAAI, body);
  assert.equal(res.status, 200);
  assert.ok(made.calls() <= 20, 'a Save of two pairs within his 20 calls');
  const reply = await res.text();
  // The next screen came in place, saying what the Save did, with its Undo.
  assert.match(reply, new RegExp(`data-pair="${p89}" data-n="2"`));
  assert.match(reply, /<b>Saved\.<\/b> 2 answers about Kaai 17\./);
  assert.match(reply, /<span class="cnt">2 of 2<\/span>/);
  // His answers: one Same home a pair, stored as the pair's page stores it, each with the screen.
  const pairs = all(raw, `SELECT id, decided, apart FROM match_candidates ORDER BY id`);
  assert.deepEqual(pairs.filter((p) => p.id === p12 || p.id === p34).map((p) => p.decided), ['same', 'same']);
  assert.equal(one(raw, `SELECT COUNT(DISTINCT property_id) AS n FROM listings WHERE key IN ('site-a:p_1', 'site-c:p_2')`).n, 1);
  assert.equal(one(raw, `SELECT COUNT(DISTINCT property_id) AS n FROM listings WHERE key IN ('site-a:p_3', 'site-b:p_4')`).n, 1);
  const clicks = all(raw, `SELECT screen, data FROM actions WHERE kind = 'same' ORDER BY id`).map((c) => ({ screen: c.screen, ...JSON.parse(String(c.data)) }));
  assert.equal(clicks.length, 2);
  for (const c of clicks) {
    assert.equal(c.screen, 'building');
    assert.equal(c.answer, 'same');
    assert.deepEqual(c.building, { key: '2000|kaai|17|', save: body.get('tap'), cols: [['site-a:p_1'], ['site-c:p_2'], ['site-a:p_3'], ['site-b:p_4']], seams: 'efe' });
  }
  // The pairs the facts settled are not answered, and stay settled.
  assert.equal(all(raw, `SELECT id FROM match_candidates WHERE settled IS NOT NULL AND decided IS NULL`).length, 4);

  // Undo, from the line on the next screen: both joins taken apart, both answers taken back.
  const undo = formIn(reply, UNDO);
  assert.ok(undo);
  const back = await postForm(env, KAAI, undo);
  assert.equal(back.status, 200);
  const again = await back.text();
  assert.match(again, /<b>Undone\.<\/b> Kaai 17 is back\./);
  assert.match(again, /data-url="\/same\/at\/2000\/kaai\/17"/);
  assert.equal(one(raw, `SELECT COUNT(DISTINCT property_id) AS n FROM listings WHERE key LIKE '%:p_%' AND key NOT LIKE '%p_8' AND key NOT LIKE '%p_9'`).n, 4);
  assert.deepEqual(all(raw, `SELECT decided FROM match_candidates WHERE id IN (?, ?)`, p12, p34).map((p) => p.decided), [null, null]);
  const log = all(raw, `SELECT json_extract(data, '$.answer') AS a FROM actions WHERE kind = 'same' ORDER BY id`).map((r) => r.a);
  assert.deepEqual(log, ['same', 'same', 'undo', 'undo'], 'nothing rewritten: the Undo is two clicks more');
  // Undo again: nothing of that Save stands, nothing more is written.
  const twice = await postForm(env, KAAI, { ...Object.fromEntries(undo), tap: tap() });
  assert.equal(twice.status, 200);
  assert.equal(all(raw, `SELECT id FROM actions WHERE kind = 'same'`).length, 4);
});

test('Save: one flat of homes the facts keep apart is refused whole, before anything is written', async () => {
  const made = testDb();
  const { env, raw } = made;
  // X, Y, Z by price: X and Y may be one, Y and Z may be one, the facts keep X and Z apart.
  await seedAt(env, 1, 'Lane', '7', [
    { id: 'p_x', price: 400000, m2: 80, beds: 2, source: 'site-a' }, { id: 'p_y', price: 390000, m2: 80, beds: null, source: 'site-e' },
    { id: 'p_z', price: 380000, m2: 80, beds: 1, source: 'site-b' },
  ], [['p_x', 'p_z', 'other bedrooms']]);
  const path = '/same/at/2000/lane/7';
  const html = await page(env, path);
  assert.equal([...html.matchAll(/<select name="seam"/g)].length, 2, 'both seams are his to say: the facts hold X and Z, which are not neighbours');
  const res = await postForm(env, path, saveForm(html, ['eq', 'eq']));
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<b>Not joined\.<\/b> The facts keep two of these ads apart; nothing was changed\./);
  assert.equal(all(raw, `SELECT id FROM actions WHERE kind = 'same'`).length, 0);
  assert.equal(all(raw, `SELECT id FROM joins`).length, 0);
  // A step sent by hand that would do the same is refused the same way.
  const ids = all(raw, `SELECT id, ads_a, ads_b FROM match_candidates WHERE settled IS NULL ORDER BY id`);
  const step = new URLSearchParams({ answer: 'step', save: 'save-000001', done: '0', of: '2', cols: 'site-a:p_x|site-e:p_y|site-b:p_z', seams: 'ee', tap: tap() });
  for (const p of ids) {
    step.append('pair', String(p.id));
    step.set(`ans_${p.id}`, 'same');
    step.set(`ads_${p.id}`, `${JSON.parse(String(p.ads_a)).join(',')}|${JSON.parse(String(p.ads_b)).join(',')}`);
  }
  const res2 = await postForm(env, path, step);
  assert.equal(res2.status, 200);
  assert.equal(all(raw, `SELECT id FROM actions WHERE kind = 'same'`).length, 0);
  // His own seams make one flat of X and Y, and say Z is another: that he may save.
  const ok = await postForm(env, path, saveForm(html, ['eq', 'ne']));
  assert.equal(ok.status, 200);
  assert.deepEqual(all(raw, `SELECT json_extract(data, '$.answer') AS a FROM actions WHERE kind = 'same' ORDER BY id`).map((r) => r.a), ['same', 'different']);
});

test('Save on a screen drawn before the run settled one of its pairs, while that run still works: refused whole, and the pair is asked no more', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seedAt(env, 1, 'Lane', '7', [
    { id: 'p_x', price: 400000, m2: 80, beds: 2, source: 'site-a' }, { id: 'p_y', price: 390000, m2: 80, beds: null, source: 'site-e' },
    { id: 'p_z', price: 380000, m2: 80, beds: 1, source: 'site-b' },
  ]);
  const path = '/same/at/2000/lane/7';
  const working = { id: 'r_9', kind: 'normal', started: Date.now(), status: 'running' };
  await send(env, { run: working, properties: [{ id: 'p_q', postcode: '2000', street: 'Lane', number: '9', type: 'apartment', price: 1, status: 'for_sale' }] });   // its first batch
  const drawn = await page(env, path);
  await send(env, { run: working, settled: [{ a: 'p_x', b: 'p_z', rule: 'other bedrooms' }] });
  const res = await postForm(env, path, saveForm(drawn, ['eq', 'eq']));
  assert.match(await res.text(), /<b>Not joined\.<\/b> The facts keep two of these ads apart; nothing was changed\./);
  assert.deepEqual([all(raw, `SELECT id FROM actions WHERE kind = 'same'`).length, all(raw, `SELECT id FROM joins`).length], [0, 0]);
});

test('a pair the facts settled is never asked on an address\'s screen, whatever list of pairs that wait it is drawn from', async () => {
  const { env, raw } = testDb();
  await seedAt(env, 1, 'Lane', '7', [
    { id: 'p_x', price: 400000, m2: 80, beds: 2, source: 'site-a' }, { id: 'p_y', price: 390000, m2: 80, beds: null, source: 'site-e' },
    { id: 'p_z', price: 380000, m2: 80, beds: 1, source: 'site-b' },
  ], [['p_x', 'p_z', 'other bedrooms']]);
  const every = all(raw, `SELECT id FROM match_candidates ORDER BY id`).map((r) => Number(r.id));   // read a moment before the run settled one
  const key = String(one(raw, `SELECT address_key AS k FROM properties WHERE id = 'p_x'`).k).replace(/[0-9a-z./-]*$/, '');
  const b = screenOf(buildingOf(key, await many(env.DB, buildingStatements(env.DB, key))), every);
  assert.ok(b, 'two pairs are left to ask');
  assert.deepEqual([b.pairs.length, b.ties[0]![2], b.ties[0]![1], b.ties[1]![2]], [2, 'f', 'w', 'w']);
});

test('Save: a screen drawn for other ads than stand there now stores nothing, and comes back as it is', async () => {
  const made = testDb();
  const { env, raw } = made;
  await kaai(made);
  const html = await page(env, KAAI);
  // Meanwhile the run sees one more home there.
  await send(env, { run: run(30), properties: [{ id: 'p_5', postcode: '2000', street: 'Kaai', number: '17', box: null, lat: 51.2183, lon: 4.4213, type: 'apartment', bedrooms: 1,
    living_m2: 78, price: 371000, status: 'for_sale', address_slot: 4 }], listings: [{ key: 'site-e:p_5', property_id: 'p_5', source: 'site-e', source_id: 'p_5', url: 'https://www.site-e.test/p_5',
    data: { price: 371000 }, hash: 'h5', row_hash: 'r', price: 371000, status: 'for_sale', missed_runs: 0, gone: false }] });
  await send(env, { run: run(31), candidates: [{ a: 'p_4', b: 'p_5', reason: 'one of several homes at this address', evidence: null }] });
  const res = await postForm(env, KAAI, saveForm(html, ['eq', 'ne', 'eq']));
  assert.equal(res.status, 200);
  const reply = await res.text();
  assert.match(reply, /These ads changed while you answered; this is how they stand now\./);
  assert.equal([...reply.matchAll(/name="col"/g)].length, 5, 'drawn again with the home that came');
  assert.equal(all(raw, `SELECT id FROM actions WHERE kind = 'same'`).length, 0);
});

test('Not sure, ask me later: every pair here set aside, the address leaves the stack', async () => {
  const made = testDb();
  const { env, raw } = made;
  const { p12, p34 } = await kaai(made);
  const res = await postForm(env, KAAI, saveForm(await page(env, KAAI), ['', 'ne', ''], 'later'));
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<b>Set aside\.<\/b> Kaai 17: asked again if an ad changes\./);
  assert.deepEqual(all(raw, `SELECT later_at IS NOT NULL AS l FROM match_candidates WHERE id IN (?, ?)`, p12, p34).map((r) => r.l), [1, 1]);
  assert.doesNotMatch(await page(env, '/same'), /\/same\/at\/2000\/kaai\/17/);
});

test('Save: nothing said, nothing saved', async () => {
  const made = testDb();
  const { env, raw } = made;
  await kaai(made);
  const res = await postForm(env, KAAI, saveForm(await page(env, KAAI), ['', 'ne', '']));
  assert.match(await res.text(), /<b>Nothing to save\.<\/b>/);
  assert.equal(all(raw, `SELECT id FROM actions WHERE kind = 'same'`).length, 0);
});

/** Six flats of one price and size at one address: 15 pairs, all waiting. */
async function six(made: ReturnType<typeof testDb>) {
  const sources = ['site-a', 'site-c', 'site-b', 'site-e', 'site-d', 'site-a'];
  await seedAt(made.env, 1, 'Toren', '9', sources.map((source, i) => ({ id: `p_${i + 1}`, price: 420000, m2: 95, beds: 2, source })));
  return '/same/at/2000/toren/9';
}

for (const live of [true, false]) {
  test(`Save in steps${live ? '' : ', without script'}: 15 answers four at a time, each step within his 20 calls; Undo the same`, async () => {
    const made = testDb();
    const { env, raw } = made;
    const path = await six(made);
    let html = await page(env, path);
    // One flat of the first three, one of the last three, ≠ between them: 6 Same home and 9 Two homes.
    let body: URLSearchParams | null = saveForm(html, ['eq', 'eq', 'ne', 'eq', 'eq']);
    let steps = 0;
    let costs: number[] = [];
    for (; body; steps++) {
      made.calls();
      const res = await postForm(env, path, body, live);
      assert.equal(res.status, live ? 200 : 303, (await res.clone().text()).slice(0, 300));
      costs.push(made.calls());
      html = live ? await res.text() : await page(env, res.headers.get('location')!);
      body = formIn(html, STEP);
    }
    assert.equal(steps, 4, 'four steps of at most four pairs');
    assert.ok(Math.max(...costs) <= 20, `steps cost ${costs.join(', ')} calls`);
    const answers = all(raw, `SELECT json_extract(data, '$.answer') AS a FROM actions WHERE kind = 'same'`).map((r) => r.a);
    assert.deepEqual({ same: answers.filter((a) => a === 'same').length, different: answers.filter((a) => a === 'different').length }, { same: 6, different: 9 });
    assert.equal(one(raw, `SELECT COUNT(DISTINCT property_id) AS n FROM listings`).n, 2, 'two flats of three ads');
    assert.equal(new Set(all(raw, `SELECT json_extract(data, '$.building.save') AS s FROM actions WHERE kind = 'same'`).map((r) => r.s)).size, 1, 'one Save');
    if (!live) return;
    // Undo from the line, in steps too.
    assert.match(html, /<b>Saved\.<\/b> 15 answers about Toren 9\./);
    body = formIn(html, UNDO);
    costs = [];
    for (steps = 0; body; steps++) {
      made.calls();
      const res = await postForm(env, path, body);
      assert.equal(res.status, 200);
      costs.push(made.calls());
      html = await res.text();
      body = formIn(html, STEP);
    }
    // His 20 for the step's own work, and the gate's call before it (who is signed in): taking a
    // join apart is the dearest step there is (UNDO_A_STEP).
    assert.ok(Math.max(...costs) <= 20 + GATE, `undo steps cost ${costs.join(', ')} calls`);
    assert.match(html, /<b>Undone\.<\/b> Toren 9 is back\./);
    assert.equal(one(raw, `SELECT COUNT(DISTINCT property_id) AS n FROM listings`).n, 6);
    assert.equal(all(raw, `SELECT id FROM match_candidates WHERE decided IS NOT NULL`).length, 0);
  });
}
