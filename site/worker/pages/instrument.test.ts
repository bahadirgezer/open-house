// The instrument: every number drawn, and drawn only from what is known:
// a fit with an unknown dimension draws it as unknown, a home without a figure's data draws no
// figure, and every figure says in words what it shows.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, setStep, testDb } from '../lib/testdb.ts';

const NOW = Date.now();
const H = 3_600_000;
type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const send = (env: Env, path: string, fields: Record<string, string>) => as(env, path, { method: 'POST', body: new URLSearchParams(fields) });

const known = (score: number, basis: string, note: string | null = null) => ({ score, basis, note });
const UNKNOWN = { score: null, basis: null, note: null };
const FULL = {
  location: known(3, 'facts', '0.9 km from the Grote Markt'), space: known(3, 'facts', '125 m², three bedrooms'), light: known(4, 'photos', 'Glass across the back'),
  energy: known(3, 'facts', 'B, 120 kWh/m²'), condition: known(4, 'photos', 'Renovated in 2020'), outdoor: known(3, 'text'), price: known(3, 'facts'),
};

interface Home {
  tier?: string | null; score?: number; fit?: unknown; postcode?: string; price?: number | null; living?: number | null; lat?: number | null; lon?: number | null;
  epc?: string | null; kwh?: number | null; photos?: string[]; status?: string | null; seen?: number; tradeoffs?: string[]; unknowns?: string[]; red_flags?: string[];
}
function home(raw: DatabaseSync, id: string, o: Home = {}) {
  const at = o.seen ?? NOW - 10 * 24 * H;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, price, living_m2, lat, lon, main_photo, first_seen, last_seen)
               VALUES (?, ?, 'Teststraat', ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, o.postcode ?? '2800', id.slice(2), o.price === undefined ? 400000 : o.price, o.living === undefined ? 100 : o.living,
      o.lat ?? null, o.lon ?? null, o.photos?.[0] ?? null, at, at);
  if (o.status) setStep(raw, id, o.status);
  const data: Record<string, unknown> = { photos: o.photos ?? [] };
  if (o.epc) data.epc_label = o.epc;
  if (o.kwh !== undefined && o.kwh !== null) data.epc_kwh = o.kwh;
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, ?, ?, 'h', 'r', 400000, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, JSON.stringify(data), at, at);
  if (o.tier === null) return;
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, tradeoffs, unknowns, red_flags, input_hash, judge_version, models, fit)
               VALUES (?, ?, 'r_0', ?, 'final', ?, ?, ?, ?, ?, ?, ?, 'jv', 't', ?)`)
    .run(`${id}:r_0:final`, id, at, o.tier ?? 'opportunity', o.score ?? 70, `why ${id}`, JSON.stringify(o.tradeoffs ?? []), JSON.stringify(o.unknowns ?? []),
      JSON.stringify(o.red_flags ?? []), INPUT.hash, o.fit === undefined ? null : JSON.stringify(o.fit));
}
const drop = (raw: DatabaseSync, id: string, from: number, to: number, at: number) =>
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES (?, '', ?, 'price', ?, ?)`).run(id, at, String(from), String(to));

// ---------------------------------------------------------------- fit

test('fit is said in a row while the judges give no standout, and drawn on the page', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { fit: FULL, score: 88 });
  home(raw, 'p_b', { tier: 'maybe', score: 60, fit: FULL });
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new) VALUES ('p_a', '', ?, 'new', '400000')`).run(NOW - H);
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 48 * H));
  const homeScreen = await html(env, '/');
  const rows = homeScreen.split('<ol class="rows"')[1]!.split('</ol>')[0]!;
  assert.ok(!rows.includes('class="spark"'), 'no bars in a row: three marks and one line');
  // The strongest and the weakest of light, state, outside and size, in the judge's own notes:
  // light 4 and state 4, the first of the strongest and the last of the weakest with a note. Size's
  // note, "125 m², three bedrooms", says what the row shows, and is left out.
  assert.match(rows, /<span class="stand">Glass across the back; Renovated in 2020<\/span>/, 'the fit notes stand in for the standout');
  assert.ok(!rows.includes('three bedrooms'), 'never the bedrooms or the m² the row shows');
  const page = await html(env, '/p/p_a');
  assert.match(page, /<ul class="mkr">/, 'the judge\'s rows, in the panel where he marks them');
  assert.match(page, /<span class="k">Light<\/span><svg[^>]*>.*?<\/svg><span class="vh">4 of 4\. <\/span><span class="n">Glass across the back<\/span>/);
  assert.match(page, /<span class="k">Outside<\/span>.*?<span class="n">From the text<\/span>/, 'no note: where the score comes from');
});

test('an unknown dimension is drawn as unknown and said as such, never as a low score', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { fit: { ...FULL, light: UNKNOWN, energy: UNKNOWN } });
  const page = await html(env, '/p/p_a');
  const light = page.split('<span class="k">Light</span>')[1]!.split('</li>')[0]!;
  assert.match(light, /class="q"/, 'dashed');
  assert.ok(!/class="(on|off)"/.test(light), 'no filled or empty step: not a zero');
  assert.match(light, /<span class="vh">not known\. <\/span><span class="n q">Not in the ad<\/span>/);
});

test('a verdict without fit, or no verdict at all: no figure and not a word about fit', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { fit: undefined });
  home(raw, 'p_b', { tier: null });
  for (const id of ['p_a', 'p_b']) {
    const page = await html(env, `/p/${id}`);
    assert.ok(!/<li class="r[^"]*"><span class="k">[^<]*<\/span><svg/.test(page) && !page.includes('class="spark"') && !page.includes('Fit to your taste') && !page.includes('Against your taste'), id);
    assert.match(page, /Each side/, `${id}: the eight sides to mark, without the judge's dots`);
  }
  const unjudged = await html(env, '/p/p_b');
  assert.match(unjudged, /not judged yet/i);
  assert.ok(!unjudged.includes('class="score'), 'no score line without a score');
  assert.match(unjudged, /<button name="thumb" value="-1" data-v="-1" aria-pressed="false">Not for me<\/button>/, 'he can still answer');
  const all = await html(env, '/all');
  assert.ok(!all.includes('class="spark"'));
});

test('the score is placed among his other homes, the ones he turned down left out', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { score: 88 });
  home(raw, 'p_b', { tier: 'maybe', score: 64 });
  home(raw, 'p_c', { tier: 'maybe', score: 58 });
  home(raw, 'p_d', { tier: 'no', score: 10 });
  raw.prepare(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_c', ?, -1)`).run(NOW);
  const page = await html(env, '/p/p_a');
  assert.match(page, /<p class="tierline">.*?<span>88 of 100 from your judge, /);
  assert.match(page, /<p class="cap rank">Higher than 1 of your 1 other home\.<\/p>/, 'said where it is drawn, for every eye');
});

// ---------------------------------------------------------------- the numbers

test('energy sits on the A to G scale; without a label the scale is an outline that says so', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { epc: 'B', kwh: 120 });
  home(raw, 'p_b', { epc: null, kwh: 336 });
  home(raw, 'p_c', { epc: 'A+' });
  assert.match(await html(env, '/p/p_a'), /class="epc"[^>]*aria-label="EPC B, 120 kWh per m² a year\."/);
  assert.match(await html(env, '/p/p_b'), /class="epc"[^>]*aria-label="No EPC label on file; the listing gives 336 kWh per m² a year\."/);
  assert.match(await html(env, '/p/p_c'), /aria-label="EPC A\."/, 'A+ counts as A');
});

test('price per m² is compared within the postcode, then the town, then everything, and says which', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { postcode: '2801', price: 300000, living: 100 });
  for (const [i, pc] of ['2801', '2801', '2800', '2800', '2811'].entries()) home(raw, `p_t${i}`, { postcode: pc, price: 250000 + i * 10000, living: 100 });
  assert.match(await html(env, '/p/p_a'), /€ 3\.000 per m², against € 2\.500 to € 2\.900 for 5 homes in Mechelen\./, 'two in 2801 are too few: Mechelen');
  for (const i of [5, 6, 7]) home(raw, `p_t${i}`, { postcode: '2801', price: 200000 + i * 10000, living: 100 });
  assert.match(await html(env, '/p/p_a'), /for 5 homes in 2801 Heffen\./);
  const { env: env2, raw: raw2 } = testDb();
  home(raw2, 'p_a', { postcode: '1000', price: 300000, living: 100 });
  home(raw2, 'p_b', { postcode: '2800', price: 200000, living: 100 });
  assert.match(await html(env2, '/p/p_a'), /for 1 home among all homes seen\./);
  home(raw2, 'p_c', { living: null });
  assert.ok(!(await html(env2, '/p/p_c')).includes('per m², against'), 'no living area: no price per m²');
});

test('the asking price is a step line after a change, and only the price when there was none', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { price: 470000 });
  drop(raw, 'p_a', 485000, 470000, NOW - 24 * H);
  const page = await html(env, '/p/p_a');
  assert.match(page, /<path d="M[^"]+" class="line"\/>/);
  assert.match(page, /aria-label="Listed at € 485\.000 on [^"]+, € 470\.000 from [^"]+\. Now € 470\.000\."/);
  assert.match(page, /−15\.000/);
  home(raw, 'p_b');
  assert.ok(!(await html(env, '/p/p_b')).includes('class="line"'), 'one price: no line');
});

test('distance to the centre and the station is drawn from the coordinates, in a straight line, and not without them', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { lat: 51.04, lon: 4.47 });
  home(raw, 'p_b', { postcode: '2000', lat: 51.2061, lon: 4.412 });
  home(raw, 'p_c');
  // The place figure (pages/place.ts) says it: the distance at its head, a numbered line to each place on the map, and
  // How far each km.
  assert.match(await html(env, '/p/p_a'), /<b><span aria-hidden="true">2,7 km from Mechelen station<\/span><span class="vh">2\.7 km from Mechelen station<\/span><\/b>.*class="nt">1<\/text>.*class="nt">2<\/text>.*Lines to 1, Station, and 2, Centre\..*distances in a straight line\./s);
  const bxl = await html(env, '/p/p_b');
  assert.match(bxl, /<b><span aria-hidden="true">1,4 km from Antwerp-Central<\/span><span class="vh">1\.4 km from Antwerp-Central<\/span><\/b>/, 'the nearest major station');
  assert.match(bxl, /<span class="lw" aria-hidden="true">Antwerp-Central, within its 5 km/, 'and How far names it, above the figure');
  const none = await html(env, '/p/p_c');
  assert.ok(!none.includes('km from') && none.includes('Its exact place is not known, so no distances.'));
});

test('what he gives up, what to ask and red flags are tags, each marked by a sign as well as a colour', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { tradeoffs: ['No garage'], unknowns: ['Roof insulated since 2021?'], red_flags: ['Asbestos <roof>'] });
  const page = await html(env, '/p/p_a');
  assert.match(page, /<h3>You give up<\/h3><ul class="tags"><li class="tag m"><i aria-hidden="true">−<\/i>No garage<\/li>/);
  assert.match(page, /<h3>Ask the agent<\/h3><ul class="tags"><li class="tag q"><i aria-hidden="true">\?<\/i>Roof insulated since 2021\?<\/li>/);
  // The red flags sit under the judges' sentence, their heading said to a screen reader.
  assert.match(page, /<h3 class="vh">Watch out<\/h3><ul class="tags"><li class="tag r"><i aria-hidden="true">!<\/i>Asbestos &lt;roof&gt;<\/li>/);
});

test('whatever the data says, what is drawn is escaped, inside the SVG too', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { fit: { ...FULL, light: known(2, 'photos', '"/><script>alert(1)</script>') } });
  const page = await html(env, '/p/p_a');
  assert.ok(!page.includes('<script>alert(1)'));
  assert.match(page, /&quot;\/&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

// ---------------------------------------------------------------- side by side

test('a shortlisted home links to each other shortlisted home side by side, and only then', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { status: 'watching' });
  home(raw, 'p_b');
  assert.ok(!(await html(env, '/p/p_a')).includes('/compare?'), 'alone on the shortlist: nothing to compare');
  setStep(raw, 'p_b', 'visiting');
  assert.match(await html(env, '/p/p_a'), /href="\/compare\?a=p_a&amp;b=p_b"/);
  raw.prepare(`DELETE FROM steps WHERE property_id = 'p_a'`).run();
  assert.ok(!(await html(env, '/p/p_a')).includes('/compare?'), 'not shortlisted itself: no link');
});

test('the side-by-side page draws both homes on shared axes and says it in words', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { fit: FULL, price: 400000, living: 125, lat: 51.04, lon: 4.47, kwh: 120, epc: 'B', status: 'watching' });
  home(raw, 'p_b', { fit: { ...FULL, light: UNKNOWN }, price: 400000, living: 80, lat: 51.0247, lon: 4.479, kwh: 70, epc: 'A', status: 'watching' });
  const res = await as(env, '/compare?a=p_a&b=p_b');
  assert.equal(res.status, 200);
  const page = await res.text();
  assert.match(page, /<ul class="bfly">/);
  assert.match(page, /Light<span class="vh">: Teststraat a 4 of 4, Teststraat b not known<\/span>/);
  assert.match(page, /aria-label="125 m² against 80 m²"/);
  assert.match(page, /aria-label="€ 3\.200 against € 5\.000 per m²"/);
  assert.match(page, /aria-label="2\.7 km against 0\.9 km to Station, in a straight line"/, 'said the English way');
});

test('the side-by-side page is his only, and refuses ids that are not two different homes', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b');
  const out = await browse(env, '/compare?a=p_a&b=p_b');
  assert.equal(out.status, 303, 'no session: to the login');
  assert.equal((await as(env, '/compare?a=p_a')).status, 400);
  assert.equal((await as(env, '/compare?a=p_a&b=p_a')).status, 400);
  assert.equal((await as(env, '/compare?a=p_a&b=bad%20id')).status, 400);
  assert.equal((await as(env, '/compare?a=p_a&b=p_zz')).status, 404);
  assert.equal((await as(env, '/compare?a=p_a&b=p_b', { method: 'POST' })).status, 405);
});

// ---------------------------------------------------------------- his clicks still work

test('the answer, a mark and Undo still post where they did, from inside the drawn verdict', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { fit: FULL });
  let page = await html(env, '/p/p_a');
  assert.match(page, /<form class="ans" method="post" action="\/p\/p_a\/react"( data-live)?/);
  assert.equal((await send(env, '/p/p_a/react', { thumb: '-1', verdict_id: 'p_a:r_0:final' })).status, 303);
  page = await html(env, '/p/p_a');
  assert.match(page, /action="\/p\/p_a\/mark\/parking"/);
  assert.equal((await send(env, '/p/p_a/mark/parking', { value: '-1' })).status, 303);
  const at = /name="at" value="(\d+)"/.exec(await html(env, '/p/p_a'))![1]!;
  assert.equal((await send(env, '/p/p_a/undo', { at })).status, 303);
  assert.ok(!/aria-pressed="true"[^>]*>Not for me/.test(await html(env, '/p/p_a')), 'the question is open again');
  const kinds = raw.prepare(`SELECT kind FROM actions ORDER BY id`).all().map((r: any) => r.kind);
  assert.deepEqual(kinds, ['react', 'mark', 'undo']);
});

// ---------------------------------------------------------------- a quiet day

test('a quiet day draws the week of runs under its sentence, a failed run marked; a day with something unread does not', async () => {
  const { env, raw } = testDb();
  for (const [id, at, status] of [['r_1', NOW - 30 * H, 'done'], ['r_2', NOW - 6 * H, 'failed'], ['r_3', NOW - H, 'done']] as const)
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, ?)`).run(id, at, at + 60_000, status);
  home(raw, 'p_a');
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 48 * H));
  let page = await html(env, '/');
  assert.match(page, /<section class="calm"><p>[^<]+<\/p><svg class="week"[^>]*aria-label="3 runs in the last seven days: 2 finished, 1 failed\."/);
  assert.match(page, /<path [^>]*class="bad"\/>/);
  raw.prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', 'p_a', ?, ?, 'Opportunity', 'pushed', '/p/p_a?via=push')`).run(NOW - H, NOW - H);
  page = await html(env, '/');
  assert.match(page, /<h2>Unread<span class="cnt">1<\/span><\/h2>/);
  assert.ok(!page.includes('class="week"'), 'what he has not read takes its place');
});
