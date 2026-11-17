// The answer panel, what the server answers for, on real SQL: a tap that sets something names what it
// replaces and is applied only while that still stands; a save of his guidance or his search
// names the version it was typed against; his own note can be removed and is never lost; the
// Search page cannot say more than a run that collected said; a suggestion names a version that
// exists.
//
// Nothing here reads the clock on the wall: every request in this file gets the next second of
// a clock of its own, so two taps are never one moment and no test depends on the time of day.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, drawn, get, post, seedVerdicts, session, stepNow, T0, testDb } from '../lib/testdb.ts';
import { currentPreferences, currentScope } from '../store.ts';
import { OWNER_HUNT } from '../people.ts';

let clock = 1_800_000_000_000;
Date.now = () => (clock += 1000);
drawn.fill = false;      // every post in this file says itself what it names, as his page would

type Env = Parameters<typeof browse>[0];
const tap = (n: number) => `v-${String(n).padStart(8, '0')}`;
async function send(env: Env, path: string, fields: Array<[string, string]> | Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Array.isArray(fields) ? fields : Object.entries(fields)) body.append(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const html = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/, '');
const script = (page: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
const rows = (raw: any) => raw.prepare('SELECT kind, property_id, data FROM actions ORDER BY id').all().map((r: any) => [r.kind, r.property_id, JSON.parse(r.data)]);
const kinds = (raw: any) => rows(raw).map((r: any) => r[0]);
const standing = (raw: any, id = 'p_a') => raw.prepare('SELECT thumb FROM reactions WHERE property_id = ? AND undone_at IS NULL').all(id).map((r: any) => r.thumb);
const status = (raw: any, id = 'p_a') => stepNow(raw, id);
const marks = (raw: any, id = 'p_a') => Object.fromEntries(raw.prepare('SELECT category, value FROM marks WHERE property_id = ?').all(id).map((r: any) => [r.category, r.value]));
/** What a form of the panel names as standing: the `was` the page drew into it. */
function wasOf(page: string, action: string): string {
  const form = new RegExp(`<form[^>]*action="${action.replace(/[/]/g, '\\/')}"[^>]*>[\\s\\S]*?</form>`).exec(page);
  assert.ok(form, `no form posts to ${action}`);
  const was = /<input type="hidden" name="was" value="(\d*)">/.exec(form[0]);
  assert.ok(was, `the form that posts to ${action} names nothing: ${form[0].slice(0, 200)}`);
  return was[1]!;
}
const stale = (res: Response) => res.headers.get('x-stale') === '1';

// ---------------------------------------------------------------- 2. a take-back before the answer's reply

test('2. every form that sets something names what stood when the panel was drawn', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  let page = strip(await html(env, '/p/p_a'));
  assert.equal(wasOf(page, '/p/p_a/react'), '', 'nothing stood');
  assert.equal(wasOf(page, '/p/p_a/mark/light'), '');
  assert.match(page, /<form class="ans"[^>]* data-sets="answer"/);
  assert.match(page, /<form class="pm"[^>]*action="\/p\/p_a\/mark\/light"[^>]* data-sets="mark:light"/);
  const yes = await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) });
  page = await yes.text();
  const at = /name="at" value="(\d+)"/.exec(page)![1]!;      // the Undo beside a fresh answer names it
  assert.equal(wasOf(page, '/p/p_a/react'), at, 'the answer that stands, by the time the site gave it');
  assert.equal(wasOf(page, '/p/p_a/status'), at, 'and the step it set');
  assert.match(page, /<form class="then"[^>]* data-sets="step"/);
  assert.match(page, /<form[^>]*action="\/p\/p_a\/undo"[^>]* data-sets="answer"/, 'Undo sets the same thing as the answer');
  await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(2) });
  page = strip(await html(env, '/p/p_a'));
  assert.match(wasOf(page, '/p/p_a/mark/light'), /^\d{13}$/);
  assert.equal(wasOf(page, '/p/p_a/mark/space'), '');
});

test('2. an answer taken back before its reply arrived is taken back: the take-back names the tap that made it', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  // Both taps left his page before any reply: the second can only name the first by its tap id.
  assert.equal((await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).status, 200);
  const back = await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: '', after: tap(1), tap: tap(2) });
  assert.equal(back.status, 200);
  assert.ok(!stale(back), 'applied');
  assert.deepEqual(standing(raw), [], 'no answer stands');
  assert.equal(status(raw), null, 'and it is off his shortlist');
  assert.deepEqual(kinds(raw), ['react', 'status', 'undo', 'status']);
  assert.ok(!/aria-pressed="true"[^>]*>Worth a visit</.test(await back.text()), 'the reply shows it dark');
});

test('2. an earlier No, then Yes, then the Yes taken back before any reply: nothing stands', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: '', tap: tap(1) });
  const no = wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/react');
  await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: no, tap: tap(2) });
  await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: no, after: tap(2), tap: tap(3) });
  assert.deepEqual(standing(raw), []);
  assert.equal(status(raw), null);
  // And on: a No after the take-back, still before any reply, names the take-back.
  const res = await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: no, after: tap(3), tap: tap(4) });
  assert.ok(!stale(res));
  assert.deepEqual(standing(raw), [-1]);
});

test('2. marks and steps tapped twice before a reply follow the taps, each naming the one before', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(1) });
  await send(env, '/p/p_a/mark/light', { value: '-1', home: 'p_a', was: '', after: tap(1), tap: tap(2) });
  assert.deepEqual(marks(raw), { light: -1 });
  await send(env, '/p/p_a/mark/light', { value: '0', home: 'p_a', was: '', after: tap(2), tap: tap(3) });
  assert.deepEqual(marks(raw), {});
  const again = await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', after: tap(3), tap: tap(4) });
  assert.ok(!stale(again), 'a mark after a mark taken back');
  assert.deepEqual(marks(raw), { light: 1 });
  const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(5) })).text();
  const step = wasOf(page, '/p/p_a/status');
  await send(env, '/p/p_a/status', { user_status: 'visiting', home: 'p_a', was: step, tap: tap(6) });
  await send(env, '/p/p_a/status', { user_status: 'offer', home: 'p_a', was: step, after: tap(6), tap: tap(7) });
  assert.equal(status(raw), 'offer');
  // A tap that names a tap the site never kept names nothing that stands.
  const lost = await send(env, '/p/p_a/status', { user_status: 'watching', home: 'p_a', was: step, after: tap(99), tap: tap(8) });
  assert.ok(stale(lost));
  assert.equal(status(raw), 'offer');
});

test('2. Undo and the lit answer are one thing: either after the other, before a reply, leaves no answer and says nothing is wrong', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).text();
  const at = wasOf(page, '/p/p_a/react');
  await send(env, '/p/p_a/undo', { at, home: 'p_a', tap: tap(2) });
  const res = await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: at, after: tap(2), tap: tap(3) });
  assert.ok(!stale(res), 'what he asked for is so');
  assert.deepEqual(standing(raw), []);
  assert.deepEqual(kinds(raw).filter((k: string) => k === 'undo').length, 1, 'taken back once');
  // And a tap after that one can name it.
  const yes = await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: at, after: tap(3), tap: tap(4) });
  assert.ok(!stale(yes));
  assert.deepEqual(standing(raw), [1]);
  // A second tap on an Undo already done changes nothing and says nothing; an Undo of an answer
  // another one has replaced says so.
  const twice = await send(env, '/p/p_a/undo', { at, home: 'p_a', tap: tap(5) });
  assert.ok(stale(twice), 'another answer stands now: this Undo was not applied');
  assert.deepEqual(standing(raw), [1]);
});

// ---------------------------------------------------------------- 3. a tap that waited on another device

test('3. a tap that waited unsent while he answered elsewhere is not applied: nothing stored, the true state, and the reply says so', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  // The phone drew the panel when nothing stood, and its "Not for me" never left.
  const phone = wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/react');
  // The laptop: Worth a visit, then Visiting.
  let page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).text();
  await send(env, '/p/p_a/status', { user_status: 'visiting', home: 'p_a', was: wasOf(page, '/p/p_a/status'), tap: tap(2) });
  const before = rows(raw);
  // Days later the phone sends it.
  const res = await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone, tap: tap(3) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-live'), '1');
  assert.ok(stale(res), 'the reply says it was not applied');
  page = await res.text();
  assert.match(page, /aria-pressed="true"[^>]*>Worth a visit</, 'and shows what is true');
  assert.deepEqual(standing(raw), [1]);
  assert.equal(status(raw), 'visiting');
  assert.deepEqual(rows(raw), before, 'nothing written to the log');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM taps WHERE id = ?').get(tap(3))!.n, 0, 'nor its tap id: it stored nothing');
  // Sent again, it is refused again.
  assert.ok(stale(await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone, tap: tap(3) })));
  // Without script the same post goes back to the page as it is, and stores nothing.
  const plain = await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone }, false);
  assert.equal(plain.status, 303);
  assert.deepEqual(rows(raw), before);
});

test('3. the same for a mark, a step, and a take-back; and a tap that names nothing replaces nothing that stands', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/mark/light', { value: '-1', home: 'p_a', was: '', tap: tap(1) });
  const old = await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(2) });
  assert.ok(stale(old));
  assert.deepEqual(marks(raw), { light: -1 });
  assert.equal(kinds(raw).filter((k: string) => k === 'mark').length, 1);
  // A step: the phone saw Visiting; the laptop has since taken the visit back.
  let page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(3) })).text();
  page = await (await send(env, '/p/p_a/status', { user_status: 'visiting', home: 'p_a', was: wasOf(page, '/p/p_a/status'), tap: tap(4) })).text();
  const seen = wasOf(page, '/p/p_a/status');
  await send(env, '/p/p_a/status', { user_status: 'watching', home: 'p_a', was: seen, tap: tap(5) });
  assert.ok(stale(await send(env, '/p/p_a/status', { user_status: 'offer', home: 'p_a', was: seen, tap: tap(6) })));
  assert.equal(status(raw), 'watching');
  // A take-back of an answer that is no longer the one standing.
  const yes = wasOf(page, '/p/p_a/react');
  await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: yes, tap: tap(7) });
  assert.ok(stale(await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: yes, tap: tap(8) })));
  assert.deepEqual(standing(raw), [-1]);
  // A post that names nothing at all (a page from before) is applied only where nothing stands.
  assert.ok(stale(await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', tap: tap(9) })));
  assert.deepEqual(standing(raw), [-1]);
  assert.ok(!stale(await send(env, '/p/p_a/mark/space', { value: '1', home: 'p_a', tap: tap(10) })));
  assert.deepEqual(marks(raw), { light: -1, space: 1 });
  for (const bad of [{ was: 'yesterday' }, { was: '-5' }, { after: 'not an id!' }]) {
    assert.equal((await send(env, '/p/p_a/mark/space', { value: '-1', home: 'p_a', ...bad, tap: tap(11) })).status, 400, JSON.stringify(bad));
  }
});

test('3. set and taken back elsewhere since: an old tap from when nothing stood is still not applied', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).text();
  await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: wasOf(page, '/p/p_a/react'), tap: tap(2) });
  assert.deepEqual(standing(raw), []);
  assert.ok(stale(await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: '', tap: tap(3) })), 'nothing stands, but he has said something since');
  assert.deepEqual(standing(raw), []);
  // The panel as it is drawn now names the take-back, and a tap from it is applied.
  const now = wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/react');
  assert.match(now, /^\d{13}$/);
  assert.ok(!stale(await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: now, tap: tap(4) })));
  assert.deepEqual(standing(raw), [-1]);
  // The same for a mark set and taken back.
  await send(env, '/p/p_a/mark/price', { value: '1', home: 'p_a', was: '', tap: tap(5) });
  await send(env, '/p/p_a/mark/price', { value: '0', home: 'p_a', was: wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/mark/price'), tap: tap(6) });
  assert.ok(stale(await send(env, '/p/p_a/mark/price', { value: '-1', home: 'p_a', was: '', tap: tap(7) })));
  assert.deepEqual(marks(raw), {});
});

test('3. a tap already kept is answered as saved when it is sent again, not as out of date', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) });
  const again = await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) });   // its first reply was lost
  assert.equal(again.status, 200);
  assert.ok(!stale(again));
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions').get()!.n, 1);
});

test('3. if what stands changes between the look and the write, the write itself fails and nothing of the tap is kept', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  // Another device's answer lands after this request has looked and before it writes.
  const batch = env.DB.batch.bind(env.DB);
  let raced = false;
  (env.DB as any).batch = async (list: any[]) => {
    if (!raced && list.some((s) => /INSERT INTO reactions/.test(s.sql))) {
      raced = true;
      raw.prepare(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_a', 1799999999999, 1)`).run();
    }
    return batch(list);
  };
  const res = await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: '', tap: tap(1) });
  assert.equal(res.status, 200);
  assert.ok(stale(res));
  assert.deepEqual(standing(raw), [1], 'the other device\'s answer stands');
  assert.deepEqual(rows(raw), []);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM taps').get()!.n, 0);
});

test('3. a guidance save names the version it was typed against; against an older one it is not made the version in force', async () => {
  const { env, raw } = testDb();
  const first = strip(await html(env, '/guidance'));
  assert.match(first, /<input type="hidden" name="base" value="2">/);
  // The laptop saves version 3. The phone's save, typed against version 2, arrives later.
  assert.equal((await send(env, '/guidance', [['text', 'From the laptop'], ['base', '2'], ['tap', tap(1)]])).status, 200);
  const res = await send(env, '/guidance', [['text', 'From the phone, days ago'], ['base', '2'], ['tap', tap(2)]]);
  assert.equal(res.status, 200);
  assert.ok(stale(res));
  const part = await res.text();
  assert.match(part, /Not saved: version 3 was saved since you wrote this\./);
  assert.match(part, /<input type="hidden" name="base" value="3">/, 'the form now names the version in force');
  const now = await currentPreferences(env, OWNER_HUNT);
  assert.deepEqual([now.version, now.text], [3, 'From the laptop']);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM preferences').get()!.n, 3);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM taps WHERE id = ?').get(tap(2))!.n, 0);
  // Without script: the page again, his text in the field, and the words that say why.
  const plain = await send(env, '/guidance', [['text', 'From the phone, days ago'], ['base', '2']], false);
  assert.equal(plain.status, 409);
  const page = strip(await plain.text());
  assert.match(page, /<textarea[^>]*>\nFrom the phone, days ago<\/textarea>/, 'his text is kept');
  assert.match(page, /Not saved: version 3 was saved since you wrote this\./);
  // Saved again from the page that told him, it is version 4.
  assert.equal((await send(env, '/guidance', [['text', 'From the phone, days ago'], ['base', '3']], false)).status, 303);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 4);
  // A save that names no version is not applied either.
  assert.equal((await send(env, '/guidance', [['text', 'no base']], false)).status, 409);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 4);
  // Using an old version again names the version in force too.
  assert.match(strip(await html(env, '/guidance/v/1')), /<form method="post" action="\/guidance\/v\/1"><input type="hidden" name="base" value="4">/);
  assert.equal((await send(env, '/guidance/v/1', [['base', '3']], false)).status, 409);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 4);
  assert.equal((await send(env, '/guidance/v/1', [['base', '4']], false)).status, 303);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 5);
});

test('3. the same for the search: a save against an older version keeps what he set on the page and saves nothing', async () => {
  const { env, raw } = testDb();
  assert.match(strip(await html(env, '/search')), /<input type="hidden" name="base" value="1">/);
  assert.equal((await send(env, '/search', [['type', 'house'], ['postcode', '2800'], ['base', '1']], false)).status, 303);
  const res = await send(env, '/search', [['type', 'apartment'], ['postcode', '2801'], ['price_max', '400000'], ['base', '1']], false);
  assert.equal(res.status, 409);
  const page = strip(await res.text());
  assert.match(page, /Not saved: the search was changed since this page was opened\. What you set is kept: save again to save it\./);
  assert.match(page, /name="type" value="apartment" checked/, 'what he set is still in the form');
  assert.match(page, /name="price_max" value="400\.000"/);
  assert.match(page, /<input type="hidden" name="base" value="2">/);
  assert.equal((await currentScope(env, OWNER_HUNT)).version, 2);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM scopes').get()!.n, 2);
  assert.equal((await send(env, '/search/v/1', [['base', '1']], false)).status, 409);
  assert.equal((await send(env, '/search/v/1', [['base', '2']], false)).status, 303);
  assert.equal((await currentScope(env, OWNER_HUNT)).version, 3);
});

// ---------------------------------------------------------------- 5, 6. a note is his act, and can be removed

test('5. a note is added by its button alone: the form no longer saves when he leaves the field', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const whole = await html(env, '/p/p_a');
  const page = strip(whole);
  const form = /<form[^>]*action="\/p\/p_a\/note"[^>]*>/.exec(page)![0];
  assert.ok(!/data-blur/.test(form), form);
  assert.match(form, / data-live data-add/);
  const js = script(whole);
  assert.ok(!/'focusout'/.test(js), 'nothing is sent because a field lost focus');
  assert.ok(!/data-blur/.test(js));
  assert.match(js, /e\.metaKey\|\|e\.ctrlKey/, 'Cmd or Ctrl with Enter adds it');
});

test('6. Remove on his own note: the row is kept, marked removed, gone from the panel, and History says so', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  await send(env, '/p/p_a/note', { body: 'too close to the ring', home: 'p_a', tap: tap(1) });
  const part = await (await send(env, '/p/p_a/note', { body: 'ask about the roof', home: 'p_a', tap: tap(2) })).text();
  const at = raw.prepare(`SELECT at FROM notes WHERE body = 'ask about the roof'`).get()!.at;
  assert.match(part, new RegExp(`<form method="post" action="/p/p_a/unnote" data-live>[\\s\\S]*?<button class="link" name="note_at" value="${at}">Remove</button></form>`));
  const res = await send(env, '/p/p_a/unnote', { note_at: String(at), home: 'p_a', tap: tap(3) });
  assert.equal(res.status, 200);
  const after = await res.text();
  assert.ok(!after.split('id="history-p_a"')[0]!.includes('ask about the roof'), 'no longer listed in the panel');
  assert.ok(after.includes('too close to the ring'), 'the other note stays');
  assert.match(after, /You: removed the note “ask about the roof”/);
  const kept = raw.prepare(`SELECT body, removed_at FROM notes WHERE at = ?`).get(at)!;
  assert.equal(kept.body, 'ask about the roof', 'the row is kept');
  assert.ok(Number(kept.removed_at) > Number(at), 'marked removed');
  assert.deepEqual(rows(raw).at(-1), ['unnote', 'p_a', { note_at: Number(at) }]);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM taps WHERE id = ?').get(tap(3))!.n, 1, 'logged like his other acts, with its tap id');
  // The same tap again, a second tap on it, a note that is not there, a note of another home: nothing more.
  const n = rows(raw).length;
  for (const fields of [{ note_at: String(at), tap: tap(3) }, { note_at: String(at), tap: tap(4) }, { note_at: '12345', tap: tap(5) }]) {
    assert.equal((await send(env, '/p/p_a/unnote', { home: 'p_a', ...fields })).status, 200);
  }
  assert.equal((await send(env, '/p/p_b/unnote', { note_at: String(raw.prepare(`SELECT at FROM notes WHERE removed_at IS NULL`).get()!.at), home: 'p_b', tap: tap(6) })).status, 200);
  assert.equal(rows(raw).length, n);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM notes WHERE removed_at IS NULL').get()!.n, 1);
  assert.equal((await send(env, '/p/p_a/unnote', { note_at: 'x', home: 'p_a' })).status, 400);
  assert.equal((await send(env, '/p/p_a/unnote', { note_at: String(at), home: 'p_b' })).status, 409, 'drawn for another home');
  // Without script it is a plain post back to the panel; and nothing can change or delete a note's words.
  await send(env, '/p/p_a/note', { body: 'third', home: 'p_a' });
  const third = String(raw.prepare(`SELECT at FROM notes WHERE body = 'third'`).get()!.at);
  const plain = await send(env, '/p/p_a/unnote', { note_at: third, home: 'p_a' }, false);
  assert.equal(plain.headers.get('location'), '/p/p_a#decide-p_a');
  assert.ok(!strip(await html(env, '/p/p_a')).split('id="history-p_a"')[0]!.includes('third'));
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM notes').get()!.n, 3, 'every note he wrote is still a row');
  // The table holds it too, whatever code comes later.
  assert.throws(() => raw.prepare(`UPDATE notes SET body = 'reworded' WHERE at = ?`).run(at), /a note is never changed/);
  assert.throws(() => raw.prepare(`UPDATE notes SET at = at + 1 WHERE at = ?`).run(at), /a note is never changed/);
  assert.throws(() => raw.prepare(`DELETE FROM notes WHERE at = ?`).run(at), /a note is never deleted/);
  assert.throws(() => raw.prepare(`UPDATE notes SET removed_at = NULL WHERE at = ?`).run(at), /a note is removed once/);
  assert.equal(raw.prepare(`SELECT body FROM notes WHERE at = ?`).get(at)!.body, 'ask about the roof');
});

// ---------------------------------------------------------------- 7. the Search page cannot overclaim

const NOT_YET = /Not used yet: the runs still search as they were set up\./;
const health = [{ source: 'site-a', requests: 3, results: 9, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' }];

test('7. only a finished run that collected says which version the watcher collected with', async () => {
  const { env } = testDb();
  const said = async () => strip(await html(env, '/search'));
  // A pass from the Mac, finished, naming a version: it is not the watcher collecting.
  assert.equal((await post(env, '/api/ingest', { run: { id: 'r_mac', kind: 'mac', started: T0, finished: T0 + 1000, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] }, health })).status, 200);
  assert.match(await said(), NOT_YET);
  // A run that reported on no source (it only judged) collected nothing.
  assert.equal((await post(env, '/api/ingest', { run: { id: 'r_judge', kind: 'normal', started: T0 + 2000, finished: T0 + 3000, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] } })).status, 200);
  assert.match(await said(), NOT_YET);
  // A run that read sources and finished, naming the version: now it is so.
  assert.equal((await post(env, '/api/ingest', { run: { id: 'r_collect', kind: 'normal', started: T0 + 4000, finished: T0 + 5000, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] }, health })).status, 200);
  assert.match(await said(), /In use: the portals were last searched with it on 14 Nov\./);
  assert.match(strip(await html(env, '/settings')), /In use: the portals were last searched with it on 14 Nov\./);
  // A newer finished run that collected and names no version of it, as another hunt's catch-up: the line stands on
  // the newest run that collected with it.
  assert.equal((await post(env, '/api/ingest', { run: { id: 'r_silent', kind: 'normal', started: T0 + 6000, finished: T0 + 7000 }, health })).status, 200);
  assert.match(await said(), /In use: the portals were last searched with it on 14 Nov\./);
  assert.match(strip(await html(env, '/settings')), /In use: the portals were last searched with it on 14 Nov\./);
});

test('7. a run that ended stays as it ended, and the version it named is written once', async () => {
  const { env, raw } = testDb();
  const run = (id: string) => raw.prepare(`SELECT r.status, r.finished, (SELECT h.scope_version FROM run_hunts h WHERE h.run_id = r.id AND h.hunt_id = '${OWNER_HUNT}') AS scope_version
    FROM runs r WHERE r.id = ?`).get(id)!;   // the owner's hunt's version, as contract 2 says it (run.hunts)
  await send(env, '/search', [['type', 'house'], ['postcode', '2800'], ['base', '1']], false);      // version 2 exists
  // A run that failed, mentioned again with its end and no status, is still a failed run.
  const failed = { id: 'r_failed', kind: 'normal', started: T0 };
  assert.equal((await post(env, '/api/ingest', { run: { ...failed, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] }, health })).status, 200);
  assert.equal((await post(env, '/api/ingest', { run: { ...failed, status: 'failed', finished: T0 + 1000 } })).status, 200);
  assert.equal((await post(env, '/api/ingest', { run: { ...failed, finished: T0 + 2000 } })).status, 200);
  assert.deepEqual({ ...run('r_failed') }, { status: 'failed', finished: T0 + 1000, scope_version: 1 });
  assert.equal((await post(env, '/api/ingest', { run: { ...failed, finished: T0 + 2000, status: 'done' } })).status, 200);
  assert.equal(run('r_failed').status, 'failed');
  assert.match(strip(await html(env, '/search')), NOT_YET);
  // A finished run is not made a failed one either.
  const done = { id: 'r_done', kind: 'normal', started: T0 + 3000 };
  assert.equal((await post(env, '/api/ingest', { run: { ...done, finished: T0 + 4000, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] }, health })).status, 200);
  assert.equal((await post(env, '/api/ingest', { run: { ...done, finished: T0 + 9000, status: 'failed' } })).status, 200);
  assert.deepEqual({ ...run('r_done') }, { status: 'done', finished: T0 + 4000, scope_version: 1 });
  // The version a run named cannot be named differently afterwards, on either path; the same again is fine.
  const other = await post(env, '/api/ingest', { run: { ...done, finished: T0 + 4000, hunts: [{ hunt: OWNER_HUNT, scope_version: 2 }] } });
  assert.equal(other.status, 409);
  assert.match(((await other.json()) as { error: string }).error, /scope_version/);
  assert.equal(run('r_done').scope_version, 1);
  assert.equal((await post(env, '/api/ingest', { run: { ...done, finished: T0 + 4000, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] } })).status, 200);
  const live = { id: 'r_live', kind: 'normal', started: T0 + 10_000 };
  assert.equal((await post(env, '/api/run/start', { ...live, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }] })).status, 200);
  assert.equal((await post(env, '/api/run/start', { ...live, hunts: [{ hunt: OWNER_HUNT, scope_version: 2 }] })).status, 409, 'nor when the run renews its lease');
  assert.equal((await post(env, '/api/ingest', { run: { ...live, hunts: [{ hunt: OWNER_HUNT, scope_version: 2 }] } })).status, 409);
  assert.equal(run('r_live').scope_version, 1);
  // A run that had not said yet may say it once.
  const late = { id: 'r_late', kind: 'normal', started: T0 + 20_000 };
  await post(env, '/api/ingest', { run: { ...live, status: 'failed', finished: T0 + 11_000 } });
  assert.equal((await post(env, '/api/run/start', late)).status, 200);
  assert.equal((await post(env, '/api/ingest', { run: { ...late, hunts: [{ hunt: OWNER_HUNT, scope_version: 2 }] }, health })).status, 200);
  assert.equal(run('r_late').scope_version, 2);
  assert.equal((await post(env, '/api/ingest', { run: { ...late, hunts: [{ hunt: OWNER_HUNT, scope_version: 1 }], finished: T0 + 21_000 } })).status, 409);
  assert.equal((await post(env, '/api/ingest', { run: { ...late, finished: T0 + 21_000 } })).status, 200);
  assert.match(strip(await html(env, '/search')), /In use: the portals were last searched with it on 14 Nov\./);
});

// ---------------------------------------------------------------- 8. a suggestion names a version that exists

const RUN = { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 1 };

test('8. a suggestion that names a version of his words, or of his search, that does not exist yet is refused', async () => {
  const { env, raw } = testDb();
  const ahead = await post(env, '/api/ingest', { run: RUN, proposals: [{ id: 'pr_ahead', kind: 'preferences', hunt: OWNER_HUNT, base_version: 3, text: 'From a version to come', diff: '+ x' }] });
  assert.equal(ahead.status, 400);
  assert.match(((await ahead.json()) as { error: string }).error, new RegExp(String.raw`base_version 3 is not a version of ${OWNER_HUNT}'s guidance`));
  const scope = JSON.stringify({ types: ['house'], postcodes: ['2800'], price_min: null, price_max: null, bedrooms_min: null });
  assert.equal((await post(env, '/api/ingest', { run: RUN, proposals: [{ id: 'pr_s', kind: 'scope', hunt: OWNER_HUNT, base_version: 2, text: scope, diff: '+ x' }] })).status, 400);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM proposals').get()!.n, 0);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM runs').get()!.n, 0, 'nothing of the batch is stored');
  // He saves version 3: nothing waits to be used in place of it.
  await send(env, '/guidance', [['text', 'My version two'], ['base', '2']], false);
  assert.ok(!/A suggestion for your words/.test(strip(await html(env, '/guidance'))));
  // The version in force, and an older one, are versions that exist.
  assert.equal((await post(env, '/api/ingest', { run: RUN, proposals: [
    { id: 'pr_now', kind: 'preferences', hunt: OWNER_HUNT, base_version: 3, text: 'x', diff: '+ x' }, { id: 'pr_old', kind: 'preferences', hunt: OWNER_HUNT, base_version: 2, text: 'y', diff: '+ y' },
    { id: 'pr_s1', kind: 'scope', hunt: OWNER_HUNT, base_version: 1, text: scope, diff: '+ x' }] })).status, 200);
});

// ---------------------------------------------------------------- 9. the smaller ones

test('9. the page says which home it shows, apart from the sections a reply redraws; a post drawn for a home merged into this one is taken', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000], ['p_c', 'maybe', 60, 1000]]);
  const whole = await html(env, '/p/p_a');
  assert.match(strip(whole), /<article class="d" data-shows="p_a">/);
  const live = await (await browse(env, '/all?p=p_a', { headers: { cookie: await session(env), 'x-live': '1' } })).text();
  assert.match(live, /<article class="d" data-shows="p_a">/, 'a home opened in place says so too');
  assert.match(script(whole), /closest\('\[data-shows\]'\)/, 'the script takes the home from the page at the moment of sending');
  // p_a became p_b. The page of p_a, still open, posts with the redrawn forms of p_b: taken.
  raw.exec(`UPDATE properties SET merged_into = 'p_b' WHERE id = 'p_a'`);
  assert.equal((await send(env, '/p/p_b/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(1) })).status, 200);
  assert.deepEqual(marks(raw, 'p_b'), { light: 1 });
  // A form of p_b on a page that shows p_c: refused, nothing stored.
  assert.equal((await send(env, '/p/p_b/mark/space', { value: '1', home: 'p_c', was: '', tap: tap(2) })).status, 409);
  assert.deepEqual(marks(raw, 'p_b'), { light: 1 });
});

test('9. a blank save while editing a suggestion keeps the suggestion it came from', async () => {
  const { env, raw } = testDb();
  raw.prepare(`INSERT INTO proposals (id, at, diff, kind, text, base_version) VALUES ('pr_1', 1, '+', 'preferences', 'theirs', 2)`).run();
  const res = await send(env, '/guidance', [['text', '  '], ['proposal', 'pr_1'], ['base', '2'], ['tap', tap(1)]]);
  assert.equal(res.status, 200);
  const part = await res.text();
  assert.match(part, /Write something first/);
  assert.match(part, /<input type="hidden" name="proposal" value="pr_1">/, 'the redrawn form still names it');
  assert.match(part, /data-draft="guidance:s:pr_1:v2"/);
  // So the save that follows decides the suggestion, as it would have.
  await send(env, '/guidance', [['text', 'theirs, edited'], ['proposal', 'pr_1'], ['base', '2'], ['tap', tap(2)]]);
  assert.equal(raw.prepare(`SELECT decision FROM proposals WHERE id = 'pr_1'`).get()!.decision, 'edited');
});

test('9. a version saved from "Edit it first" on a suggestion written for older words is his own, not "from a suggestion"', async () => {
  const { env, raw } = testDb();
  await send(env, '/guidance', [['text', 'My version two'], ['base', '2']], false);
  raw.prepare(`INSERT INTO proposals (id, at, diff, kind, text, base_version) VALUES ('pr_old', 1, '+', 'preferences', 'theirs, from v2', 2)`).run();
  raw.prepare(`INSERT INTO proposals (id, at, diff, kind, text, base_version) VALUES ('pr_new', 2, '+', 'preferences', 'theirs, from v3', 3)`).run();
  // The editor on the old one starts from his own words; what he saves is his.
  assert.match(strip(await html(env, '/guidance?from=pr_old')), /<textarea[^>]*>\nMy version two<\/textarea>/);
  await send(env, '/guidance', [['text', 'My version two, and a line more'], ['proposal', 'pr_old'], ['base', '3']], false);
  let now = await currentPreferences(env, OWNER_HUNT);
  assert.deepEqual([now.version, now.author, now.proposal_id], [4, 'him', null]);
  assert.match(strip(await html(env, '/guidance')), /Version 4<span class="now">In use<\/span><\/span><span class="who">You, /);
  assert.equal(raw.prepare(`SELECT decision FROM proposals WHERE id = 'pr_old'`).get()!.decision, 'edited', 'the suggestion is closed all the same');
  // One written for the words in force starts from its own text: that version names it.
  raw.prepare(`UPDATE proposals SET base_version = 4 WHERE id = 'pr_new'`).run();
  await send(env, '/guidance', [['text', 'theirs, from v3, edited'], ['proposal', 'pr_new'], ['base', '4']], false);
  now = await currentPreferences(env, OWNER_HUNT);
  assert.deepEqual([now.version, now.author, now.proposal_id], [5, 'him', 'pr_new']);
  assert.match(strip(await html(env, '/guidance')), /Version 5<span class="now">In use<\/span><\/span><span class="who">You, from a suggestion/);
  // The same for the search.
  await send(env, '/search', [['type', 'house'], ['postcode', '2800'], ['base', '1']], false);
  raw.prepare(`INSERT INTO proposals (id, at, diff, kind, text, base_version) VALUES ('pr_s', 3, '+', 'scope', ?, 1)`)
    .run(JSON.stringify({ types: ['apartment'], postcodes: ['2800'], price_min: null, price_max: null, bedrooms_min: null }));
  await send(env, '/search', [['type', 'house'], ['postcode', '2801'], ['proposal', 'pr_s'], ['base', '2']], false);
  const search = await currentScope(env, OWNER_HUNT);
  assert.deepEqual([search.version, search.author, search.proposal_id], [3, 'him', null]);
});

test('9. the page script: it parses, and holds what the panel needs of it', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const js = script(await html(env, '/p/p_a'));
  assert.doesNotThrow(() => new Function(js), 'the script is one that runs');
  assert.ok(!/busyTyping/.test(js), 'no reply is held back because he is typing');
  assert.ok(!/tries/.test(js), 'no tap is given up on after a number of tries');
  assert.match(js, /function graft\(/, 'a field he is typing in is carried into the redrawn section as the same element');
  assert.match(js, /body\.set\('after',/, 'a tap names his tap before it on the same thing');
  assert.match(js, /x-stale/);
  assert.match(js, /' had changed while the page was open'/);   // Who changed it is said in the panel; off screen, this
  assert.match(js, /not saved yet/);
  assert.match(js, /location\.reload\(\)/, 'a reply that cannot be placed reloads the page');
  assert.match(js, /sessionStorage/, 'once');
});
