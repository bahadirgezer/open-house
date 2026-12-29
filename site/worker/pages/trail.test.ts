// The page of how a home was worked out (pages/trail.ts), over real SQL and through the site's own door.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADA, NOW, roomsHome, wordsOf } from './home-fixture.ts';
import { pointsOf } from './trail.ts';
import { HOME } from '../lib/sun-fixture.ts';
import { browse, session } from '../lib/testdb.ts';
import { OWNER_HUNT } from '../people.ts';

const PATH = '/p/p_a/trail';
type Home = Awaited<ReturnType<typeof roomsHome>>;
const words = async (m: Home, path = PATH) => { const html = await m.html(path); return { html, text: wordsOf(html.slice(html.indexOf('<div class="page trail"'))) }; };
const step = (html: string, id: string) => wordsOf(new RegExp(`<li id="s-${id}"[\\s\\S]*?(?=<li id="s-|</ol></section>)`).exec(html)![0]);
let n = 0;
function verdict(m: Home, v: Record<string, unknown>) {
  const row = { id: `v_${++n}`, property_id: 'p_a', run_id: 'r_1', at: NOW - 1000 + n, stage: 'assess', tier: 'maybe', score: 60, why: 'Two bedrooms', tradeoffs: '[]', unknowns: '[]', red_flags: '[]', energy: '', input_hash: 'a'.repeat(32), judge_version: 'j1', models: 'claude-sonnet-5-6', raw: '{}', fit: null, current: 0, hunt_id: OWNER_HUNT, ...v };
  m.raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, '{"home":{"price":285000,"living_m2":{"site-a:1":73,"site-a:9":83}},"v":2}', ?)`).run(row.input_hash as string, NOW);
  m.raw.prepare(`INSERT INTO verdicts (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row) as string[]);
}

test('a home that was read: eleven steps in order, those not reached said so', async () => {
  const m = await roomsHome(), { html, text } = await words(m);
  assert.deepEqual([...html.matchAll(/<li id="s-([a-z]+)"/g)].map((q) => q[1]), ['ads', 'one', 'doc', 'screen', 'rooms', 'sides', 'sun', 'judge', 'second', 'phone', 'you']);
  assert.match(text, /How it was worked out/);
  assert.match(step(html, 'ads'), /Site A since/);
  assert.match(step(html, 'rooms'), /6 photos in \d+ rooms/);
  assert.match(step(html, 'sun'), /in December/);
  for (const id of ['doc', 'screen', 'judge', 'second']) assert.match(step(html, id), /Not yet\./, id);
  assert.match(step(html, 'you'), /No answer yet/);
});

test('the document says whether its judge saw the photos or what was written down of them', async () => {
  const m = await roomsHome();
  verdict(m, { current: 1 });
  assert.match(step((await words(m)).html, 'doc'), /This is what the judge reads, with the photos\. Where ads differ/);
  m.raw.prepare(`UPDATE inputs SET json = '{"home":{"price":285000},"reading":{"rooms":[]},"v":4}'`).run();
  assert.match(step((await words(m)).html, 'doc'), /It opens no photo: what they show was written down before\. Where ads differ/);
});

test('a home nobody has read yet, and one the maps could not place, open too', async () => {
  const m = await roomsHome({ sun: null, read: null });
  const { html } = await words(m);
  assert.match(step(html, 'rooms'), /Not yet\./);
  for (const id of ['sides', 'sun']) assert.match(step(html, id), /not worked out yet/i, id);
});

test('what does not agree stands first, those still open before those settled, each with a link to its step and back', async () => {
  const m = await roomsHome({ ad: { bedrooms: 1, epc_label: 'E', epc_kwh: 45, description: 'Twee slaapkamers van 15 en 12 m². EPC: 450 kWh/m².' } });
  const { html, text } = await words(m), said = [...html.matchAll(/<li class="cl( open)?" id="c-([a-z-]+)"/g)].map((q) => `${q[2]}${q[1] ?? ''}`);
  assert.deepEqual(said, ['bedrooms open', 'energy']);
  assert.match(text, /What does not agree 2, 1 open/);
  assert.match(text, /Settled\. Its label, E, goes with 450\./);
  for (const [, id] of html.matchAll(/href="#([a-z-]+)"/g)) assert.ok(html.includes(`id="${id}"`), `#${id} leads somewhere`);
});

test('an ad’s words are shown as words: nothing of them is run', async () => {
  const bad = '<script>alert(1)</script><img src=x onerror=alert(2)> 2 slaapkamers', m = await roomsHome({ ad: { bedrooms: 1, description: bad } });
  verdict(m, { current: 1, why: bad, red_flags: JSON.stringify([bad]) });
  const { html } = await words(m);
  assert.ok(!html.includes('<script>alert(1)') && !html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;alert(1)'));
});

test('every verdict of this hunt, why it was judged again, and none of another hunt', async () => {
  const m = await roomsHome();
  verdict(m, { score: 61 });
  verdict(m, { score: 62, judge_version: 'j2' });
  verdict(m, { score: 63, judge_version: 'j2' });
  verdict(m, { score: 78, tier: 'opportunity', judge_version: 'j2', input_hash: 'b'.repeat(32) });
  verdict(m, { score: 66, stage: 'final', judge_version: 'j2', input_hash: 'b'.repeat(32), models: 'claude-opus-5-6', current: 1 });
  m.raw.exec(`INSERT INTO hunts (id, name, made_by, made_at) SELECT 'h_other00000', 'Other', made_by, 1 FROM hunts LIMIT 1`);
  verdict(m, { score: 11, why: 'Not theirs to see', hunt_id: 'h_other00000', current: 1 });
  const { html, text } = await words(m), judge = step(html, 'judge');
  assert.match(step(html, 'doc'), /285\.000.*73 \(Site A\) or 83 \(an old ad\)/);
  assert.match(judge, /Sonnet 5\.6.*Opportunity, 78/);
  assert.match(judge, /Judged 3 times before.*Maybe, 61 the first time.*Maybe, 62 the same facts, new instructions.*Maybe, 63 the same facts, the same instructions/);
  assert.match(step(html, 'second'), /Opus 5\.6.*Maybe, 66/);
  assert.match(text, /The verdict Step 9 The first judge Opportunity, 78 The second judge Maybe, 66 \(this one stands\)/);
  assert.ok(!text.includes('Not theirs'));
});

test('the second judge can check an opportunity from before an upgrade', async () => {
  const m = await roomsHome();
  verdict(m, { score: 78, tier: 'opportunity', why: 'Space for a desk' });
  verdict(m, { stage: 'final', score: 66, judge_version: 'j2', why: 'No window', raw: '{"second":{"tier":"maybe"}}', current: 1 });
  const { html, text } = await words(m);
  assert.match(step(html, 'judge'), /Opportunity, 78 Space for a desk/);
  assert.match(step(html, 'second'), /Maybe, 66 No window/);
  assert.match(text, /The first judge Opportunity, 78 The second judge Maybe, 66/);
});

test('an answer, by whom, and a judge who thought otherwise', async () => {
  const m = await roomsHome();
  verdict(m, { current: 1 });
  m.raw.prepare(`INSERT INTO reactions (property_id, verdict_id, at, thumb, because, hunt_id, person_id) VALUES ('p_a', NULL, ?, 1, 'the garden', ?, ?)`).run(NOW, OWNER_HUNT, ADA);
  const { html, text } = await words(m);
  assert.match(step(html, 'you'), /Ada.*Worth a visit.*the garden/);
  assert.match(text, /Worth a visit\? Step 11 The judge Maybe, 60 Ada Worth a visit \(this one stands\) Settled\. Ada’s answer stands\./);
});

test('a home that became another leads to the trail of that one, which has its verdicts too', async () => {
  const m = await roomsHome();
  m.raw.prepare(`INSERT INTO properties (id, postcode, type, status, merged_into, first_seen, last_seen) VALUES ('p_old', '2800', 'apartment', 'for_sale', 'p_a', 1, 1)`).run();
  verdict(m, { property_id: 'p_old', score: 48 });
  verdict(m, { score: 66, current: 1 });
  const r = await browse(m.env, '/p/p_old/trail', { headers: { cookie: await session(m.env) }, redirect: 'manual' });
  assert.deepEqual([r.status, r.headers.get('location')], [303, PATH]);
  assert.match(step((await words(m)).html, 'judge'), /48 as another home, before they were one/);
});

test('only to be read, only signed in, and only of a home there is', async () => {
  const m = await roomsHome(), cookie = await session(m.env);
  assert.equal((await browse(m.env, PATH, { method: 'POST', headers: { cookie } })).status, 405);
  assert.equal((await browse(m.env, '/p/p_none/trail', { headers: { cookie } })).status, 404);
  assert.notEqual((await browse(m.env, PATH, { redirect: 'manual' })).status, 200);
});

test('the home’s own page leads to it', async () => {
  const m = await roomsHome();
  assert.ok((await m.html('/p/p_a')).includes(`href="${PATH}"`));
});

test('the first reader is sure to stand only where the third settled the point and moved no photo of it', () => {
  const trace = (moved: unknown) => ({ points: [{ point: 1, alarm: 'checker', photos: [3, 4], X: 'theirs', Y: 'its own', ours: 'Y' }, { point: 2, alarm: 'unsure', photos: [5], X: 'a doubt', ours: 'unsure 0' }], examiner: { points: [{ point: 1, settled: true, sure: 90, why: 'So.' }] }, ...(moved ? { moved } : {}) });
  assert.deepEqual(pointsOf(trace(null)), [{ alarm: 'checker', one: 'its own', other: 'theirs', settled: true, sure: 90, why: 'So.', stands: true }]);
  assert.equal(pointsOf(trace([[4, 'Kitchen', 'Living room']]))[0]!.stands, false);
  assert.equal(pointsOf(trace([[9, 'Kitchen', 'Living room']]))[0]!.stands, true);
  assert.equal(pointsOf({ ...trace(null), points: [{ ...trace(null).points[0], alarm: 'bedrooms' }] })[0]!.stands, false, 'of bedrooms the third may say that the ad is right');
  assert.deepEqual(pointsOf({}), []);
  assert.deepEqual(pointsOf({ points: 'nonsense', examiner: 3 }), []);
});

test('two remarks on one photo are both kept', async () => {
  const m = await roomsHome({ read: { ...HOME, flags: [{ photo: 4, what: 'damp patch by the window' }, { photo: 4, what: 'crack in the ceiling' }] } });
  assert.match(step((await words(m)).html, 'rooms'), /What it noticed Damp patch by the window; crack in the ceiling \(photo 4\)/);
});

test('a settled bedroom count has one explanation even without a match in the page’s own rules', async () => {
  const m = await roomsHome({ ad: { bedrooms: 3, description: 'Two-bedroom flat.' } });
  verdict(m, { current: 1 });
  m.raw.prepare('UPDATE inputs SET json = ?').run(JSON.stringify({ home: { bedrooms: 2 }, settled: ['bedrooms: 2, in the text; the form says 3.'] }));
  const { html, text } = await words(m);
  assert.equal(html.match(/id="c-bedrooms"/g)?.length, 1);
  assert.match(text, /Bedrooms Step 2 Settled\. 2, in the text; the form says 3\./);
});
