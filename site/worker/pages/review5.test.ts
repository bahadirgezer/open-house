// The answer panel, what the server answers for, pinned on real SQL: a tap that is stored is
// never called "not applied"; a refused tap can be put right from the panel as it stands; a tap
// never lands on a home that has just been merged away; two saves at once never show an error for
// words that were saved; a step never outlives the yes it hung on. And a test for each rule that
// could be broken without one failing. What the page's script does with this is measured in a
// browser; how two requests fall at every one of their calls is tried in races.test.ts.
//
// Nothing here reads the clock on the wall: every request gets the next second of its own clock.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, drawn, post, seedVerdicts, session, setStep, stepNow, testDb } from '../lib/testdb.ts';
import { currentPreferences, currentScope } from '../store.ts';
import { joinStatements } from '../joins.ts';
import { changed } from '../lib/cache.ts';
import { OWNER_HUNT } from '../people.ts';

let clock = 1_800_000_000_000;
Date.now = () => (clock += 1000);
drawn.fill = false;      // every post in this file says itself what it names, as his page would

type Env = Parameters<typeof browse>[0];
type Fields = Array<[string, string]> | Record<string, string>;
const tap = (n: number) => `w-${String(n).padStart(8, '0')}`;
async function send(env: Env, path: string, fields: Fields, live = true) {
  const body = new FormData();
  for (const [k, v] of Array.isArray(fields) ? fields : Object.entries(fields)) body.append(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const see = async (env: Env, path: string, extra: Record<string, string> = {}) => browse(env, path, { redirect: 'manual', headers: { cookie: await session(env), ...extra } });
const html = async (env: Env, path: string) => (await see(env, path)).text();
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/, '');
const script = (page: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
const rows = (raw: any) => raw.prepare('SELECT kind, property_id, data FROM actions ORDER BY id').all().map((r: any) => [r.kind, r.property_id, JSON.parse(r.data)]);
const kinds = (raw: any) => rows(raw).map((r: any) => r[0]);
const standing = (raw: any, id = 'p_a') => raw.prepare('SELECT thumb FROM reactions WHERE property_id = ? AND undone_at IS NULL').all(id).map((r: any) => r.thumb);
const status = (raw: any, id = 'p_a') => stepNow(raw, id);
const marks = (raw: any, id = 'p_a') => Object.fromEntries(raw.prepare('SELECT category, value FROM marks WHERE property_id = ?').all(id).map((r: any) => [r.category, r.value]));
const count = (raw: any, sql: string, ...args: unknown[]) => Number((raw.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get(...args) as any).n);
function wasOf(page: string, action: string): string {
  const form = new RegExp(`<form[^>]*action="${action.replace(/[/]/g, '\\/')}"[^>]*>[\\s\\S]*?</form>`).exec(page);
  assert.ok(form, `no form posts to ${action}`);
  const was = /<input type="hidden" name="was" value="(\d*)">/.exec(form[0]);
  assert.ok(was, `the form that posts to ${action} names nothing: ${form[0].slice(0, 200)}`);
  return was[1]!;
}
const stale = (res: Response) => res.headers.get('x-stale') === '1';

/** The same database with `before` run ahead of every call to it. */
function watched(env: Env, before: (sql: string[]) => Promise<void> | void): Env {
  const db = env.DB as any;
  const st = (s: any): any => ({ sql: s.sql, args: s.args, bind: (...a: unknown[]) => st(s.bind(...a)),
    first: async (c?: string) => { await before([s.sql]); return s.first(c); }, all: async () => { await before([s.sql]); return s.all(); },
    run: async () => { await before([s.sql]); return s.run(); } });
  return { ...env, DB: { prepare: (sql: string) => st(db.prepare(sql)), batch: async (list: any[]) => { await before(list.map((s) => s.sql)); return db.batch(list); } } } as unknown as Env;
}
/** A request's database on which `what` happens once, just ahead of its first call that matches:
 *  what another request did in between. */
function justBefore(env: Env, match: RegExp, what: () => Promise<unknown>): Env {
  let done = false;
  return watched(env, async (sql) => { if (!done && sql.some((s) => match.test(s))) { done = true; await what(); } });
}
const LOOK = / AS at$/;                    // a tap's look at what stands (store.ts stillStands)
const WRITE = /INSERT INTO actions/;       // and its write
/** The matcher finds that one home is another. */
const merge = (env: Env, from = 'p_a', into = 'p_b') =>
  post(env, '/api/ingest', { run: { id: 'r_m', kind: 'mac', started: Date.now(), finished: Date.now() }, merges: [{ from, into }] });
// What he did stays under the id he did it on, so the run never merges
// away a home he has acted on: only his own Same home, on another screen, can take away a home
// with something of his on it. `join` is that, as his answer writes it (joins.ts), with what
// changed said in the same batch (same.ts write).
const join = (env: Env, from = 'p_a', into = 'p_b') =>
  (env.DB as any).batch([...joinStatements(env.DB as any, { from, into, at: Date.now(), who: 'him' }), changed(env.DB, 'data')]);
const FRESH = ['an answer', 'a mark', 'a note'];      // the taps on a home with nothing of his on it yet
/** Everything of his on a home: what the database holds for it. */
const mine = (raw: any, id: string) => ['actions', 'reactions', 'notes', 'marks'].map((t) =>
  raw.prepare(`SELECT * FROM ${t} WHERE property_id = ? ORDER BY rowid`).all(id).map((r: any) => ({ ...r })));
const mergedInto = (raw: any, id: string) => raw.prepare('SELECT merged_into FROM properties WHERE id = ?').get(id).merged_into;
const two = async () => {
  const made = testDb();
  await seedVerdicts(made.env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  return made;
};

/** A tap of each kind on p_a, as his page would send it after what leads up to it. */
const TAPS: Record<string, (env: Env, raw: any) => Promise<[string, Record<string, string>]>> = {
  'an answer': async () => ['/p/p_a/react', { thumb: '1', home: 'p_a', was: '' }],
  'a take-back': async (env) => {
    const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(90) })).text();
    return ['/p/p_a/react', { thumb: '0', home: 'p_a', was: wasOf(page, '/p/p_a/react') }];
  },
  'a mark': async () => ['/p/p_a/mark/light', { value: '1', home: 'p_a', was: '' }],
  'a step': async (env) => {
    const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(90) })).text();
    return ['/p/p_a/status', { user_status: 'visiting', home: 'p_a', was: wasOf(page, '/p/p_a/status') }];
  },
  'Undo': async (env) => {
    const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(90) })).text();
    return ['/p/p_a/undo', { at: wasOf(page, '/p/p_a/react'), home: 'p_a' }];
  },
  'a note': async () => ['/p/p_a/note', { body: 'ask about the roof', home: 'p_a' }],
  'a note removed': async (env, raw) => {
    await send(env, '/p/p_a/note', { body: 'ask about the roof', home: 'p_a', tap: tap(90) });
    return ['/p/p_a/unnote', { note_at: String(raw.prepare('SELECT at FROM notes').get().at), home: 'p_a' }];
  },
};
const SETS = ['an answer', 'a take-back', 'a mark', 'a step'];      // the taps that look at what stands before they write
/** What one such tap leaves in the log, sent once and alone. */
async function alone(what: string): Promise<string[]> {
  const { env, raw } = await two();
  const [path, fields] = await TAPS[what]!(env, raw);
  await send(env, path, { ...fields, tap: tap(1) });
  return kinds(raw);
}

// ---------------------------------------------------------------- 1. a tap that is stored is never called "not applied"

test('1. the same tap sent twice at the same moment is stored once, and neither reply says it was not applied', async () => {
  for (const what of Object.keys(TAPS)) {
    for (const [moment, match] of [['before its look', LOOK], ['between its look and its write', WRITE]] as Array<[string, RegExp]>) {
      if (match === LOOK && !SETS.includes(what)) continue;
      const { env, raw } = await two();
      const [path, fields] = await TAPS[what]!(env, raw);
      const sent = { ...fields, tap: tap(1) };
      let twin: Response | undefined;
      const first = await send(justBefore(env, match, async () => { twin = await send(env, path, sent); }), path, sent);
      assert.ok(twin, `${what}: the other send never came ${moment}`);
      assert.deepEqual([first.status, twin.status], [200, 200], `${what}, the other send landing ${moment}`);
      assert.ok(!stale(twin), `${what}: the send that landed says stored`);
      assert.ok(!stale(first), `${what}, the other send landing ${moment}: the tap is stored, so this reply may not say "not applied"`);
      assert.equal(count(raw, 'taps WHERE id = ?', tap(1)), 1, `${what}: kept once`);
      assert.deepEqual(kinds(raw), await alone(what), `${what}: written once`);
    }
  }
});

test('1. a guidance save sent twice at the same moment is one version, and neither reply says another was saved since', async () => {
  for (const [moment, match] of [['before its look', /AS top FROM preferences/], ['between its look and its write', /INSERT INTO preferences/]] as Array<[string, RegExp]>) {
    const { env, raw } = testDb();
    const sent = { text: 'Ground floor or a lift.', base: '2', tap: tap(1) };
    let twin: Response | undefined;
    const first = await send(justBefore(env, match, async () => { twin = await send(env, '/guidance', sent); }), '/guidance', sent);
    assert.ok(twin, moment);
    assert.deepEqual([first.status, twin.status, stale(first), stale(twin)], [200, 200, false, false], `the other send landing ${moment}`);
    assert.match(await first.text(), /Saved as version 3\./);
    assert.equal(count(raw, 'preferences'), 3, 'one new version');
    assert.deepEqual(kinds(raw), ['prefer']);
  }
});

test('1. the same for a save of the search', async () => {
  for (const match of [/AS top FROM scopes/, /INSERT INTO scopes/]) {
    const { env, raw } = testDb();
    const sent: Fields = [['type', 'house'], ['postcode', '2800'], ['base', '1'], ['tap', tap(1)]];
    let twin: Response | undefined;
    const first = await send(justBefore(env, match, async () => { twin = await send(env, '/search', sent, false); }), '/search', sent, false);
    assert.deepEqual([first.status, twin!.status], [303, 303], String(match));
    assert.equal(first.headers.get('location'), '/search?saved=2');
    assert.equal(count(raw, 'scopes'), 2, 'one new version');
  }
});

// ---------------------------------------------------------------- 2. a refused tap puts the control back to the truth

test('2. the panel of a home as it stands can be fetched alone, for his page to put in place after a refusal', async () => {
  const { env, raw } = await two();
  await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(1) });
  const res = await see(env, '/p/p_a?back=%2Fall%3Fp%3Dp_a', { 'x-live': '1' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-live'), '1');
  assert.equal(res.headers.get('x-stale'), null);
  const parts = await res.text();
  assert.match(parts, /^<section class="v" id="decide-p_a" data-part data-home="p_a"/);
  assert.match(parts, /<div id="compare-p_a" data-part/);
  assert.match(parts, /<div id="history-p_a" data-part/);
  assert.match(parts, /aria-label="Light: good" aria-pressed="true"/, 'what the site holds');
  assert.match(parts, /<input type="hidden" name="back" value="\/all\?p=p_a">/, 'its forms go on returning to the list he is on');
  assert.ok(!(await (await see(env, '/p/p_a?back=https%3A%2F%2Felsewhere.example', { 'x-live': '1' })).text()).includes('elsewhere'), 'and to nowhere else');
  assert.match(await html(env, '/p/p_a'), /^<!doctype html>/, 'without the header it is the page, as before');
  // Of a home merged away: the home it became, saying whose page it answers.
  raw.exec(`UPDATE properties SET merged_into = 'p_b' WHERE id = 'p_a'`);
  assert.match(await (await see(env, '/p/p_a', { 'x-live': '1' })).text(), /^<section class="v" id="decide-p_b" data-part data-home="p_b" data-was="p_a"/);
  assert.equal((await see(env, '/p/p_nope', { 'x-live': '1' })).status, 404);
});

test('2. a mark that was never set cannot be "cleared": nothing is logged, whatever the page sent', async () => {
  const { env, raw } = await two();
  // After a refusal the old page left the button lit, and his next tap on it sent "take it back".
  const res = await send(env, '/p/p_a/mark/light', { value: '0', home: 'p_a', was: '', tap: tap(1) });
  assert.equal(res.status, 200);
  assert.ok(!stale(res), 'nothing stands there, which is what the tap asked for');
  assert.deepEqual(rows(raw), [], 'no "mark taken back" row for a mark he never set');
  assert.equal(count(raw, 'taps WHERE id = ?', tap(1)), 1, 'the tap is kept, so the tap after it can name it');
  assert.ok(!stale(await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', after: tap(1), tap: tap(2) })));
  assert.deepEqual(marks(raw), { light: 1 });
  // A mark that is set is cleared as before, with its row.
  await send(env, '/p/p_a/mark/light', { value: '0', home: 'p_a', was: '', after: tap(2), tap: tap(3) });
  assert.deepEqual(rows(raw).map((r: any) => r[2]), [{ category: 'light', value: 1 }, { category: 'light', value: 0 }]);
});

test('2. the page script: a refusal fetches the panel as it stands', async () => {
  const { env } = await two();
  const js = script(await html(env, '/p/p_a'));
  assert.doesNotThrow(() => new Function(js), 'the script is one that runs');
  assert.match(js, /function fresh\(/);
  assert.match(js, /refused\(it,w\);return fresh\(it\)/, 'after every refusal');
});

test('6, 7. the page script: what was not applied out of his sight is kept until OK and names the home; a redraw leaves unsent text alone', async () => {
  const { env } = await two();
  const js = script(await html(env, '/p/p_a'));
  assert.match(js, /ls\(P\+'off',JSON\.stringify\(off\)\)/, 'kept on the device, for the person and the hunt');
  assert.match(js, /off=offs\(ls\(P\+'off'\)\)/, 'and read by every page');
  assert.match(js, /hasAttribute\('data-ok'\)\)\{off=\[\];ls\(P\+'off',null\)/, 'until he taps OK');
  assert.match(js, /querySelector\('h1'\)/, 'the home, as its page names it');
  assert.match(js, /' on '\+h/);
  assert.match(js, /' had changed while the page was open'/);
  // A redraw restores no draft at all: a draft on the device may be
  // another tab's, and an empty field filled with it was added twice. His own unsent text stays
  // in its field by being kept there (graft), not by a restore. The browser check holds both.
  assert.doesNotMatch(js, /restore\(cur/, 'a redraw restores nothing');
  assert.match(js, /function restore\(root\)\{/, 'only a page load or a home opened in place puts a draft back');
  assert.match(js, /\.filter\(e=>e&&typeof e==='object'&&\(e\.h==null\|\|typeof e\.h==='string'\)&&\(e\.w==null\|\|typeof e\.w==='string'\)\)/,
    'a kept line that is not words is left out');
});

// ---------------------------------------------------------------- 3. a tap never lands on a home that has just been merged away

for (const [moment, match, whats] of [
  ['between its look and its write', WRITE, Object.keys(TAPS)],
  ['just before its look', LOOK, SETS],
] as Array<[string, RegExp, string[]]>) {
  test(`3. a merge that lands ${moment}: the tap is stored on the home its home became, never on the old id`, async () => {
    for (const what of whats.filter((w) => FRESH.includes(w))) for (const live of [true, false]) {
      const { env, raw } = await two();
      const [path, fields] = await TAPS[what]!(env, raw);
      const before = rows(raw).length;
      let merged: Response | undefined;
      const res = await send(justBefore(env, match, async () => { merged = await merge(env); }), path, live ? { ...fields, tap: tap(1) } : fields, live);
      const said = `${what}${live ? '' : ', without script'}`;
      assert.equal(merged?.status, 200, `${said}: the merge never came ${moment}`);
      assert.equal(mergedInto(raw, 'p_a'), 'p_b', `${said}: merged ${moment}`);
      assert.equal(res.status, live ? 200 : 303, said);
      assert.ok(!stale(res), `${said}: applied`);
      for (const table of ['reactions', 'notes', 'marks']) assert.equal(count(raw, `${table} WHERE property_id = 'p_a'`), 0, `${said}: nothing of his is left on the old id (${table})`);
      const wrote = rows(raw).slice(before);
      assert.ok(wrote.length > 0, `${said}: it is stored`);
      assert.deepEqual([...new Set(wrote.map((r: any) => r[1]))], ['p_b'], `${said}: logged on the home it became`);
      if (live) {
        assert.equal(count(raw, 'taps WHERE id = ?', tap(1)), 1, said);
        assert.match(await res.text(), /^<section class="v" id="decide-p_b" data-part data-home="p_b" data-was="p_a"/, `${said}: the reply draws the home it became`);
      } else {
        assert.equal(res.headers.get('location'), '/p/p_b#decide-p_b', said);
      }
    }
  });
  test(`3. his own join elsewhere landing ${moment}: a tap that follows something he did on the old ad is not applied, and says so`, async () => {
    for (const what of whats.filter((w) => !FRESH.includes(w))) await afterHisJoin(what, (env) => justBefore(env, match, () => join(env)));
  });
}
test('3. the same when his join came before the tap was sent: a page of the old ad left open', async () => {
  for (const what of Object.keys(TAPS).filter((w) => !FRESH.includes(w))) await afterHisJoin(what, async (env) => { await join(env); return env; });
});
/** A tap that follows something he did on p_a (an answer it takes back or steps from, a note it
 *  removes), sent from p_a's page with his join of p_a into p_b landing as `landing` lets it: what
 *  it follows stays on the ad he did it on (History), so it is not applied, and his page says so. */
async function afterHisJoin(what: string, landing: (env: Env) => Env | Promise<Env>) {
  for (const live of [true, false]) {
    const { env, raw } = await two();
    const [path, fields] = await TAPS[what]!(env, raw);
    const [before, onA] = [rows(raw), mine(raw, 'p_a')];
    const res = await send(await landing(env), path, live ? { ...fields, tap: tap(1) } : fields, live);
    const said = `${what}${live ? '' : ', without script'}`;
    assert.equal(mergedInto(raw, 'p_a'), 'p_b', `${said}: joined`);
    if (live) {
      assert.equal(res.status, 200, said);
      assert.ok(stale(res), `${said}: not applied, and his page says so`);
      assert.match(await res.text(), /^<section class="v" id="decide-p_b" data-part data-home="p_b" data-was="p_a"/, `${said}: the reply draws the home it became`);
    } else {
      assert.match(res.headers.get('location')!, /^\/p\/p_b\?said=old(&want=[A-Za-z0-9%-]+)?#decide-p_b$/, said);   // with what it wanted
    }
    assert.deepEqual(rows(raw), before, `${said}: nothing stored`);
    assert.deepEqual(mine(raw, 'p_a'), onA, `${said}: what he did on that ad stays there, as it was`);
  }
}

test('3. what each tap ends as after such a merge is what it would have been on the home that stays', async () => {
  const cases: Array<[string, (raw: any) => void]> = [
    ['an answer', (raw) => { assert.deepEqual(standing(raw, 'p_b'), [1]); assert.equal(status(raw, 'p_b'), 'watching'); }],
    ['a mark', (raw) => assert.deepEqual(marks(raw, 'p_b'), { light: 1 })],
    ['a note', (raw) => assert.equal(count(raw, `notes WHERE property_id = 'p_b' AND removed_at IS NULL`), 1)],
  ];
  for (const [what, check] of cases) {
    const { env, raw } = await two();
    const [path, fields] = await TAPS[what]!(env, raw);
    await send(justBefore(env, WRITE, () => merge(env)), path, { ...fields, tap: tap(1) });
    assert.equal(mergedInto(raw, 'p_a'), 'p_b', what);
    check(raw);
  }
  // A tap that follows something of his: the run's merge is held, and the tap is what it would be
  // with no merge at all, on the home he made it on.
  for (const what of Object.keys(TAPS).filter((w) => !FRESH.includes(w))) {
    const { env, raw } = await two();
    const [path, fields] = await TAPS[what]!(env, raw);
    let held: any[] = [];
    const res = await send(justBefore(env, WRITE, async () => { held = (await (await merge(env)).json()).held; }), path, { ...fields, tap: tap(1) });
    assert.deepEqual(held.map((h) => [h.kind, h.from, h.into, h.his]), [['merge', 'p_a', 'p_b', 'acted']], `${what}: the merge is held`);
    assert.equal(mergedInto(raw, 'p_a'), null, what);
    assert.ok(!stale(res), what);
    assert.deepEqual(kinds(raw), await alone(what), `${what}: logged as when sent alone`);
  }
});

test('3. every batch that stores a tap on a home carries the guard that fails it when that home was merged away', async () => {
  for (const what of Object.keys(TAPS)) {
    const { env, raw } = await two();
    const [path, fields] = await TAPS[what]!(env, raw);
    const batches: string[][] = [];
    await send(watched(env, (sql) => { if (sql.some((s) => /^\s*INSERT INTO taps/.test(s))) batches.push(sql); }), path, { ...fields, tap: tap(1) });
    assert.equal(batches.length, 1, what);
    assert.match(batches[0]![0]!, /^INSERT INTO stood_guard \(changed_since_he_tapped\) SELECT NULL FROM properties WHERE id = \? AND merged_into IS NOT NULL$/, `${what}: first in its batch`);
  }
  // And the tap that only says "nothing to take back": a take-back, an Undo, a mark cleared, where nothing stands.
  for (const [path, fields] of [['/p/p_a/react', { thumb: '0', was: '' }], ['/p/p_a/undo', { at: '5' }], ['/p/p_a/mark/light', { value: '0', was: '' }]] as Array<[string, Record<string, string>]>) {
    const { env } = await two();
    const batches: string[][] = [];
    const res = await send(watched(env, (sql) => { if (sql.some((s) => /^\s*INSERT INTO taps/.test(s))) batches.push(sql); }), path, { ...fields, home: 'p_a', tap: tap(1) });
    assert.ok(!stale(res), path);
    assert.match(batches[0]?.[0] ?? '', /FROM properties WHERE id = \? AND merged_into IS NOT NULL$/, path);
  }
});

// ---------------------------------------------------------------- 8. two saves of his words at once

test('8. two saves of his guidance at the same moment, different words: one is the new version, the other is told so, and neither sees an error', async () => {
  for (const live of [true, false]) {
    const { env, raw } = testDb();
    let other: Response | undefined;
    const slow = justBefore(env, /INSERT INTO preferences/, async () => { other = await send(env, '/guidance', { text: 'From the laptop', base: '2', tap: tap(1) }); });
    const res = await send(slow, '/guidance', { text: 'From the phone', base: '2', ...(live ? { tap: tap(2) } : {}) }, live);
    assert.equal(other?.status, 200);
    assert.equal(res.status, live ? 200 : 409, 'not saved, and said so: never "something went wrong"');
    if (live) assert.ok(stale(res));
    const page = await res.text();
    assert.match(page, /Not saved: version 3 was saved since you wrote this\./);
    if (!live) assert.match(page, />\nFrom the phone<\/textarea>/, 'his words stay in the field');
    assert.equal((await currentPreferences(env, OWNER_HUNT)).text, 'From the laptop');
    assert.equal(count(raw, 'preferences'), 3);
    assert.equal(count(raw, 'taps WHERE id = ?', tap(2)), 0, 'nothing of the save that lost was kept');
  }
});

test('8. the same words saved twice at the same moment without script: both are told they are saved', async () => {
  for (const match of [/AS top FROM preferences/, /INSERT INTO preferences/]) {
    const { env, raw } = testDb();
    const sent = { text: 'Ground floor or a lift.', base: '2' };
    let twin: Response | undefined;
    const first = await send(justBefore(env, match, async () => { twin = await send(env, '/guidance', sent, false); }), '/guidance', sent, false);
    assert.deepEqual([first.status, twin!.status], [303, 303], String(match));
    assert.equal(first.headers.get('location'), '/guidance?saved=3');
    assert.equal(count(raw, 'preferences'), 3, 'one new version');
    assert.deepEqual(kinds(raw), ['prefer']);
  }
});

test('8. the words are compared before the version: words already in force are saved, whatever version the page named', async () => {
  const { env, raw } = testDb();
  await send(env, '/guidance', { text: 'No busy road.', base: '2', tap: tap(1) });
  const res = await send(env, '/guidance', { text: 'No busy road.', base: '2', tap: tap(2) });      // typed on another page, against the older version
  assert.equal(res.status, 200);
  assert.ok(!stale(res));
  assert.match(await res.text(), /Saved as version 3\./);
  assert.equal(count(raw, 'preferences'), 3, 'no new version for the same words');
  assert.equal((await send(env, '/guidance', { text: 'No busy road.', base: '2' }, false)).headers.get('location'), '/guidance?saved=3');
  // Other words against the older version are still not saved.
  assert.ok(stale(await send(env, '/guidance', { text: 'Other words.', base: '2', tap: tap(3) })));
  // The search the same.
  const search: Fields = [['type', 'house'], ['postcode', '2800'], ['base', '1']];
  assert.equal((await send(env, '/search', search, false)).headers.get('location'), '/search?saved=2');
  assert.equal((await send(env, '/search', search, false)).headers.get('location'), '/search?saved=2', 'the same search again, from a page drawn for version 1');
  assert.equal(count(raw, 'scopes'), 2);
  assert.equal((await send(env, '/search', [['type', 'apartment'], ['postcode', '2800'], ['base', '1']], false)).status, 409);
});

test('8. two saves of the search at the same moment: the one that lost is told a newer version was saved, with what he set kept', async () => {
  const { env, raw } = testDb();
  let other: Response | undefined;
  const slow = justBefore(env, /INSERT INTO scopes/, async () => { other = await send(env, '/search', [['type', 'house'], ['postcode', '2800'], ['base', '1']], false); });
  const res = await send(slow, '/search', [['type', 'apartment'], ['postcode', '2801'], ['base', '1']], false);
  assert.equal(other?.status, 303);
  assert.equal(res.status, 409);
  const page = strip(await res.text());
  assert.match(page, /Not saved: the search was changed since this page was opened\. What you set is kept: save again to save it\./);
  assert.match(page, /<input type="checkbox" name="type" value="apartment" checked>/, 'what he set is kept on the page');
  assert.deepEqual((await currentScope(env, OWNER_HUNT)).scope.types, ['house']);
  assert.equal(count(raw, 'scopes'), 2);
});

test('8. "Edit it first" saved twice at the same moment: the suggestion is decided once and both are told the words are saved', async () => {
  for (const match of [/AS top FROM preferences/, /INSERT INTO preferences/]) {
    const { env, raw } = testDb();
    raw.prepare(`INSERT INTO proposals (id, at, diff, kind, text, base_version) VALUES ('pr_1', 1, '+', 'preferences', 'theirs', 2)`).run();
    const sent = { text: 'theirs, and mine', base: '2', proposal: 'pr_1' };
    let twin: Response | undefined;
    const first = await send(justBefore(env, match, async () => { twin = await send(env, '/guidance', sent, false); }), '/guidance', sent, false);
    assert.deepEqual([first.status, twin!.status], [303, 303], String(match));
    assert.equal(count(raw, 'preferences'), 3);
    assert.deepEqual(kinds(raw), ['decide', 'prefer']);
    assert.equal(raw.prepare(`SELECT decision FROM proposals WHERE id = 'pr_1'`).get().decision, 'edited');
  }
});

// ---------------------------------------------------------------- 9. a step never outlives the yes it hung on

test('9. a step named from a page that showed the yes is not applied once the yes was taken back elsewhere', async () => {
  for (const how of ['the lit answer tapped again', 'Undo']) {
    const { env, raw } = await two();
    // A home that had a step before its yes: the yes changes no step, and the step keeps its old time.
    setStep(raw, 'p_a', 'watching', 5);
    const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).text();
    const [answer, step] = [wasOf(page, '/p/p_a/react'), wasOf(page, '/p/p_a/status')];
    assert.match(step, /^\d{13}$/, 'the step form names a time that moves when the answer does');
    // Elsewhere the yes is taken back.
    const back = how === 'Undo' ? await send(env, '/p/p_a/undo', { at: answer, home: 'p_a', tap: tap(2) })
      : await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: answer, tap: tap(2) });
    assert.ok(!stale(back), how);
    assert.ok(!/<form class="then"/.test(await back.text()), 'no yes, so no Then control');
    // The old page's "Visiting".
    const old = await send(env, '/p/p_a/status', { user_status: 'visiting', home: 'p_a', was: step, tap: tap(3) });
    assert.ok(stale(old), `${how}: the yes it hung on is gone`);
    assert.deepEqual(standing(raw), []);
    assert.equal(status(raw), null, `${how}: a home that ends with no answer has no step`);
    assert.equal(count(raw, 'taps WHERE id = ?', tap(3)), 0);
    assert.deepEqual(rows(raw).at(-1), ['status', 'p_a', { from: 'watching', to: null, cause: 'undo' }], 'and the log says the step went with the yes');
  }
});

test('9. a No in place of the yes moves the step\'s time too; the step hangs on the answer he saw', async () => {
  const { env, raw } = await two();
  const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).text();
  const [answer, step] = [wasOf(page, '/p/p_a/react'), wasOf(page, '/p/p_a/status')];
  // Elsewhere: taken back and given again. The same yes to the eye, another answer to the site.
  const again = await (await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: answer, tap: tap(2) })).text();
  await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: wasOf(again, '/p/p_a/react'), tap: tap(3) });
  assert.ok(stale(await send(env, '/p/p_a/status', { user_status: 'visiting', home: 'p_a', was: step, tap: tap(4) })));
  assert.equal(status(raw), 'watching');
});

test('9. a home whose step is older than its yes, or newer, draws its Then control and takes a step from it', async () => {
  for (const stepAt of [5, 1_900_000_000_000]) {
    const { env, raw } = await two();
    await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) });
    setStep(raw, 'p_a', 'visiting', stepAt);
    const page = strip(await html(env, '/p/p_a'));
    assert.match(page, /<form class="then"[^>]*>[\s\S]*?value="watching"[^>]*aria-pressed="true"[^>]*>.*?Visiting</, 'Visiting is lit');
    const step = wasOf(page, '/p/p_a/status');
    assert.match(step, /^\d{13}$/);
    const res = await send(env, '/p/p_a/status', { user_status: 'offer', home: 'p_a', was: step, tap: tap(2) });
    assert.ok(!stale(res), `step at ${stepAt}`);
    assert.equal(status(raw), 'offer');
    assert.match(strip(await html(env, '/')), /<h1>Today<\/h1>/, 'and the list it is on still draws');
  }
});

// ---------------------------------------------------------------- 10. smaller

test('10. a note cannot be replaced under its own id, whatever the wording of the insert', async () => {
  const { env, raw } = await two();
  await send(env, '/p/p_a/note', { body: 'as he wrote it', home: 'p_a', tap: tap(1) });
  const id = raw.prepare('SELECT id FROM notes').get().id;
  for (const sql of [`INSERT OR REPLACE INTO notes (id, property_id, at, body) VALUES (?, 'p_a', 1, 'reworded')`,
    `INSERT INTO notes (id, property_id, at, body) VALUES (?, 'p_a', 1, 'reworded') ON CONFLICT(id) DO UPDATE SET body = excluded.body`,
    `INSERT INTO notes (id, property_id, at, body) VALUES (?, 'p_a', 1, 'reworded')`]) {
    assert.throws(() => raw.prepare(sql).run(id), /a note is never replaced/, sql);
  }
  assert.deepEqual(raw.prepare('SELECT body, removed_at FROM notes').all().map((r: any) => [r.body, r.removed_at]), [['as he wrote it', null]]);
  await send(env, '/p/p_a/note', { body: 'a second note is still a new row', home: 'p_a', tap: tap(2) });
  assert.equal(count(raw, 'notes'), 2);
});

test('10. the tap a post names as the one before it must be a tap on the same home and the same thing', async () => {
  const { env, raw } = await two();
  await send(env, '/p/p_b/react', { thumb: '1', home: 'p_b', was: '', tap: tap(1) });           // another home's answer
  await send(env, '/p/p_a/note', { body: 'x', home: 'p_a', tap: tap(2) });                      // this home's note
  await send(env, '/p/p_a/mark/space', { value: '1', home: 'p_a', was: '', tap: tap(3) });      // this home's mark on another side
  await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(4) });      // and on this side
  const before = rows(raw);
  for (const [path, fields] of [
    ['/p/p_a/react', { thumb: '-1', after: tap(1) }], ['/p/p_a/react', { thumb: '1', after: tap(2) }], ['/p/p_a/react', { thumb: '1', after: tap(4) }],
    ['/p/p_a/mark/light', { value: '-1', after: tap(3) }], ['/p/p_a/mark/light', { value: '-1', after: tap(1) }],
    ['/p/p_a/status', { user_status: 'visiting', after: tap(4) }],
  ] as Array<[string, Record<string, string>]>) {
    const res = await send(env, path, { ...fields, home: 'p_a', tap: tap(9) });
    assert.equal(res.status, 400, `${path} after ${fields.after}: ${await res.clone().text()}`);
    assert.match(await res.text(), /^after: /);
  }
  assert.deepEqual(rows(raw), before, 'nothing stored');
  assert.equal(count(raw, 'taps WHERE id = ?', tap(9)), 0);
  // His own tap before it on the same thing is named as before; a tap the site never kept names nothing that stands.
  assert.ok(!stale(await send(env, '/p/p_a/mark/light', { value: '-1', home: 'p_a', was: '', after: tap(4), tap: tap(10) })));
  assert.deepEqual(marks(raw), { space: 1, light: -1 });
  assert.ok(stale(await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', after: tap(77), tap: tap(11) })));
  // Undo and the answer are one thing; and the tap is still his after its home became another.
  const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(12) })).text();
  await send(env, '/p/p_a/undo', { at: wasOf(page, '/p/p_a/react'), home: 'p_a', tap: tap(13) });
  assert.ok(!stale(await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: '', after: tap(13), tap: tap(14) })));
  await join(env);
  const res = await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: '', after: tap(14), tap: tap(15) });
  assert.equal(res.status, 200, 'a tap on the home that was joined in is still his tap on this thing: not refused as another home\'s');
  assert.ok(stale(res), 'but the No it takes back stays on the ad he gave it on: not applied, and he is told');
  assert.deepEqual([standing(raw, 'p_b'), standing(raw, 'p_a')], [[1], [-1]], 'the home that stays keeps its own answer, and his No stays where he gave it');
  assert.ok(stale(await send(env, '/p/p_a/mark/light', { value: '0', home: 'p_a', was: '', after: tap(10), tap: tap(16) })), 'the same for a mark named from its old page');
  assert.deepEqual([marks(raw, 'p_b'), marks(raw, 'p_a')], [{}, { space: 1, light: -1 }]);
});

// The line says who changed what, and what to tap again for what the tap wanted (`want`);
// the screen that teaches it his taste goes on to the next home, and keeps the fixed line.
const FIXED = 'Your last tap was not applied: the page it came from was out of date. This is how it stands now.';
const OLD = 'You answered while this page was open: “Worth a visit”. Nothing was changed.';
const OLD_WANTED = `${OLD} Tap again if you still want “Not for me”.`;
const WANT = '&want=answer%3A-1';

test('10. without script, a tap that was not applied says so on the page it returns to: a fixed line for a fixed code', async () => {
  const { env, raw } = await two();
  const phone = wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/react');
  await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) });
  const before = rows(raw);
  const res = await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone }, false);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/p/p_a?said=old${WANT}#decide-p_a`);
  assert.deepEqual(rows(raw), before, 'nothing stored');
  const page = strip(await html(env, `/p/p_a?said=old${WANT}`));
  assert.ok(page.split('id="history-p_a"')[0]!.includes(`<span class="no">${OLD_WANTED}</span>`), 'said in the panel, where the post returns to');
  assert.match(page, /aria-pressed="true"[^>]*>Worth a visit</, 'beside what is true');
  // From a list, and from the screen that teaches it his taste.
  assert.equal((await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone, back: '/all?p=p_a' }, false)).headers.get('location'), `/all?p=p_a&said=old${WANT}#decide-p_a`);
  assert.equal((await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone, back: '/?p=p_a' }, false)).headers.get('location'), `/?p=p_a&said=old${WANT}#decide-p_a`);
  assert.equal((await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone, back: '/taste' }, false)).headers.get('location'), `/taste?said=old${WANT}`);
  assert.equal((await send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: phone, back: '/taste?skip=p_b' }, false)).headers.get('location'), `/taste?skip=p_b&said=old${WANT}`);
  for (const path of ['/all?p=p_a&said=old', '/?p=p_a&said=old']) assert.ok(strip(await html(env, path)).includes(OLD), path);
  for (const path of [`/all?p=p_a&said=old${WANT}`, `/?p=p_a&said=old${WANT}`]) assert.ok(strip(await html(env, path)).includes(OLD_WANTED), path);
  for (const path of ['/taste?said=old', `/taste?said=old${WANT}`]) assert.ok(strip(await html(env, path)).includes(FIXED), path);
  // A page left open across the deploy names nothing: on something he has set, its tap is not applied, and that is said too.
  assert.equal((await send(env, '/p/p_a/react', { thumb: '-1' }, false)).headers.get('location'), `/p/p_a?said=old${WANT}#decide-p_a`);
  assert.equal((await send(env, '/p/p_a/status', { user_status: 'visiting' }, false)).headers.get('location'), '/p/p_a?said=old&want=step%3Avisiting#decide-p_a');
  // A tap that was applied says nothing; and nothing from the address is ever shown.
  assert.equal((await send(env, '/p/p_b/react', { thumb: '1', home: 'p_b', was: '' }, false)).headers.get('location'), '/p/p_b#decide-p_b');
  assert.ok(!strip(await html(env, '/p/p_a')).includes('Nothing was changed'));
  for (const code of ['new', 'OLD', 'constructor', 'toString', '%3Cb%3Eseen%3C%2Fb%3E', 'old%20and%20more']) {
    const shown = strip(await html(env, `/p/p_a?said=${code}`));
    assert.ok(!shown.includes('was not applied') && !shown.includes('seen') && !shown.includes('native code'), code);
  }
});

// ---------------------------------------------------------------- 11. the rules a break could pass

test('11. the page names the time a mark was taken back, so the mark can be set again from a fresh page', async () => {
  const { env, raw } = await two();
  await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(1) });
  const set = wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/mark/light');
  const cleared = await send(env, '/p/p_a/mark/light', { value: '0', home: 'p_a', was: set, tap: tap(2) });
  const at = String(raw.prepare(`SELECT MAX(at) AS at FROM actions WHERE kind = 'mark'`).get().at);
  assert.equal(wasOf(await cleared.text(), '/p/p_a/mark/light'), at, 'the reply names the time he took it back');
  assert.equal(wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/mark/light'), at, 'and so does the page drawn afresh');
  assert.equal(wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/mark/space'), '', 'a side he never touched names nothing');
  const again = await send(env, '/p/p_a/mark/light', { value: '-1', home: 'p_a', was: at, tap: tap(3) });
  assert.ok(!stale(again), 'set again from that page');
  assert.deepEqual(marks(raw), { light: -1 });
});

/** A phone's yes that is kept, then (as `elsewhere`) something from another device, then the
 *  phone's next tap on the same thing, which names its own tap before it. */
async function namedTap(elsewhere: 'before the look' | 'between the look and the write') {
  const { env, raw } = await two();
  await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) });      // the phone's yes, kept; its reply is slow
  const laptop = wasOf(strip(await html(env, '/p/p_a')), '/p/p_a/react');
  const no = () => send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: laptop, tap: tap(2) });
  let writes = 0;
  let request = watched(env, (sql) => { if (sql.some((s) => /^\s*(INSERT|UPDATE|DELETE)\b/.test(s))) writes++; });
  if (elsewhere === 'before the look') assert.ok(!stale(await no()));
  else request = justBefore(request, WRITE, no);
  const res = await send(request, '/p/p_a/react', { thumb: '0', home: 'p_a', was: '', after: tap(1), tap: tap(3) });
  return { raw, res, writes };
}

test('11. a tap that names his tap before it is not applied when the thing changed since that tap landed: the look', async () => {
  const { raw, res, writes } = await namedTap('before the look');
  assert.ok(stale(res), 'the laptop\'s No came after the tap it names');
  assert.deepEqual(standing(raw), [-1], 'and stands');
  assert.equal(count(raw, 'taps WHERE id = ?', tap(3)), 0);
  assert.equal(writes, 0, 'seen at the look: nothing was even sent to be written');
});

test('11. and when it changes between that look and the write, the write itself fails: the guard', async () => {
  const { raw, res } = await namedTap('between the look and the write');
  assert.ok(stale(res));
  assert.deepEqual(standing(raw), [-1], 'the laptop\'s No stands');
  assert.equal(count(raw, 'taps WHERE id = ?', tap(3)), 0, 'nothing of the tap is kept');
  assert.deepEqual(kinds(raw), ['react', 'status', 'undo', 'react', 'status']);
});

test('11. a mark he took back on a home joined into this one stays on that ad: this home names only its own', async () => {
  const { env, raw } = await two();
  await send(env, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(1) });
  await send(env, '/p/p_a/mark/light', { value: '0', home: 'p_a', was: '', after: tap(1), tap: tap(2) });
  const onA = mine(raw, 'p_a');
  await join(env);
  const page = strip(await html(env, '/p/p_b'));
  assert.equal(wasOf(page, '/p/p_b/mark/light'), '', 'the page of the home that stays names nothing on that side: what he did on the other ad is its History');
  // So a page of it drawn before the join is not out of date on that side.
  assert.ok(!stale(await send(env, '/p/p_b/mark/light', { value: '1', home: 'p_b', was: '', tap: tap(3) })));
  assert.deepEqual(marks(raw, 'p_b'), { light: 1 });
  assert.deepEqual(mine(raw, 'p_a'), onA, 'his mark and its taking back stay on the ad he made them on');
});

test('11. taking an answer back is guarded too: another answer landing between its look and its write leaves it not applied', async () => {
  const { env, raw } = await two();
  const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).text();
  const yes = wasOf(page, '/p/p_a/react');
  const slow = justBefore(env, WRITE, () => send(env, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: yes, tap: tap(2) }));
  const res = await send(slow, '/p/p_a/react', { thumb: '0', home: 'p_a', was: yes, tap: tap(3) });
  assert.ok(stale(res), 'the answer it names is no longer the one that stands');
  assert.deepEqual(standing(raw), [-1]);
  assert.equal(count(raw, 'taps WHERE id = ?', tap(3)), 0, 'and nothing of it is kept: sent again, it is not answered as stored');
  assert.ok(stale(await send(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: yes, tap: tap(3) })));
});

test('11. Undo moves the step\'s time to the moment of the Undo', async () => {
  const { env, raw } = await two();
  const page = await (await send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) })).text();
  const yes = wasOf(page, '/p/p_a/react');
  assert.equal(String(raw.prepare(`SELECT at FROM steps WHERE hunt_id = '${OWNER_HUNT}' AND property_id = 'p_a'`).get().at), yes, 'the yes set the step, at its own time');
  await send(env, '/p/p_a/undo', { at: yes, home: 'p_a', tap: tap(2) });
  const undone = raw.prepare(`SELECT undone_at AS at FROM reactions WHERE property_id = 'p_a'`).get().at;
  assert.ok(undone > Number(yes));
  assert.deepEqual({ ...raw.prepare(`SELECT step, at FROM steps WHERE hunt_id = '${OWNER_HUNT}' AND property_id = 'p_a'`).get() }, { step: null, at: undone }, 'the step went back, and that is his change at that moment');
});
