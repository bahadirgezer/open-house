// Pushes in Settings, a switch per house hunt.
// For someone in two or more hunts, right after Your house hunts: a row per hunt, in their order, each the
// switch of that hunt's pushes for them. Off drops what waits for them there, and nobody else's; on again tells nothing
// claimed meanwhile, which waited on the hunt's Today. For someone in one hunt Settings has no such group.
//
// The homes here are p_6x: twoHunts' p_1 to p_3 carry claims of their own.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { claimOpportunities, ROOM, sendDue, SITE } from '../push.ts';
import { tidyPushes, unreadMarks, unreadOf } from '../store.ts';
import { CSS } from '../lib/style.ts';
import { PUSHES } from '../lib/html.ts';
import { browse, INPUT, seedHunt, session, T0 } from '../lib/testdb.ts';
import type { TestDevice } from '../lib/testpush.ts';
import { DAD, LISA, MOM, MOMS, pushHunts, threeHunts, twoHunts } from '../lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import type { Env } from '../env.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T = Date.UTC(2026, 10, 26, 12, 0);          // Thursday 26 November, 13:00 in Brussels
const LATE = Date.UTC(2026, 10, 25, 22, 0);       // 23:00 the night before
const MORNING = Date.UTC(2026, 10, 26, 7, 0);     // 08:00

type Row = Record<string, unknown>;
const rows = (raw: DatabaseSync, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...(args as never[])).map((r) => ({ ...(r as Row) }));
/** Who is owed what: person, hunt, home. */
const owed = (raw: DatabaseSync) => rows(raw, `SELECT person_id, hunt_id, key FROM deliveries ORDER BY person_id, hunt_id, key`).map((r) => [r.person_id, r.hunt_id, r.key]);
const pushesOn = (raw: DatabaseSync) => rows(raw, `SELECT hunt_id, person_id, pushes_on FROM members ORDER BY hunt_id, person_id`);

/** The hunt's current verdict on `id`: a final opportunity at `score`, judged at `at`. The home is for sale. */
function judged(raw: DatabaseSync, id: string, hunt: string, score: number, at: number): void {
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT OR IGNORE INTO properties (id, postcode, street, number, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2801', 'Proefstraat', '1', 2, 379000, 90, 'for_sale', ?, ?)`).run(id, at, at);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, 'r_0', ?, 'final', 'opportunity', ?, ?, ?, 'jv', 'test')`).run(`${id}:${hunt}:${at}`, hunt, id, at, score, `why ${id}`, INPUT.hash);
}

/** The push services, as the Worker reaches them: whose device each push went to. */
function wire(devices: Map<string, TestDevice>) {
  const app: string[] = [];
  const owner = new Map([...devices].map(([person, d]) => [d.endpoint, person]));
  const send = (async (url: unknown) => {
    const person = owner.get(String(url));
    if (person === undefined) throw new Error(`a test tried to reach ${String(url)}`);
    app.push(person);
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  return { send, app };
}

/** A switch's tap as a page without script sends it, or with it (`live`: x-live). */
async function post(env: Env, person: string, form: Record<string, string>, live = false): Promise<Response> {
  return browse(env, '/settings/pushes', {
    method: 'POST', redirect: 'manual', body: new URLSearchParams(form),
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) },
  });
}

async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}

/** Each switch of the group, as its form draws it: hunt, what a tap asks for, its state, its name, its words. */
const switchesOf = (page: string) => [...page.matchAll(/<form method="post" action="\/settings\/pushes"><input type="hidden" name="hunt" value="([^"]+)"><input type="hidden" name="on" value="([01])"><button class="item" role="switch" aria-checked="(true|false)" aria-label="([^"]+)"><span class="txt">([^<]+)<\/span><span class="switch" aria-hidden="true"><\/span><\/button><\/form>/g)]
  .map((m) => m.slice(1));

// ---------------------------------------------------------------- the group

test('two hunts: a Pushes group right after your house hunts', async () => {
  const { env, raw } = await pushHunts();
  const page = await html(env, OWNER, '/settings');
  const at = page.indexOf('<section id="pushes" class="group"><h2>Pushes</h2>');
  assert.ok(at > page.indexOf('<section id="your-hunts"'), 'after Your house hunts');
  assert.ok(at < page.indexOf('<h2>The watcher</h2>'), 'before The watcher');
  assert.deepEqual(switchesOf(page), [[OWNER_HUNT, '0', 'true', 'Pushes, Yours', 'Yours'], [MOMS, '0', 'true', 'Pushes, Mom &amp; Dad', 'Mom &amp; Dad']],
    'a switch per hunt, in the owner\'s order, each on, a tap asking for off');
  raw.prepare(`UPDATE members SET pushes_on = 0 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, OWNER);
  assert.deepEqual(switchesOf(await html(env, OWNER, '/settings'))[1], [MOMS, '1', 'false', 'Pushes, Mom &amp; Dad', 'Mom &amp; Dad'], 'off, a tap asking for on');
  assert.doesNotMatch(page, /No device of yours/, 'the owner has a device');
});

test('one hunt: Settings is as it was', async () => {
  // Mom's Settings, in Mom & Dad's hunt alone: its main as settings-one-hunt.html keeps it, but for its nonces and
  // the moment it was drawn.
  const { env } = await twoHunts();
  mock.timers.enable({ apis: ['Date'], now: T });
  try {
    const page = await html(env, MOM, '/settings');
    assert.doesNotMatch(page, /id="pushes"/);
    const main = /<main[^]*<\/main>/.exec(page)![0].replace(/ data-loaded="\d+"/g, '').replace(/ nonce="[^"]*"/g, '');
    assert.equal(main, readFileSync(new URL('./settings-one-hunt.html', import.meta.url), 'utf8'));
  } finally {
    mock.timers.reset();
  }
});

test('no device yet', async () => {
  // Dad, with no device proven, in a second hunt so that he has the group: it ends with a line and the link to set one up.
  const { env, raw } = await pushHunts({ dad: false });
  seedHunt(raw, { id: 'h_dad2000000', name: 'Dad', members: [[DAD, true, 20], [OWNER, false, 21]] });
  const page = await html(env, DAD, '/settings');
  assert.match(page, /<\/form><p class="gnote">No device of yours takes pushes yet\. <a href="\/notifications">Notifications<\/a><\/p><\/section>/);
  assert.doesNotMatch(await html(env, MOM, '/settings'), /id="pushes"/, 'Mom, in one hunt, has no group');
});

test('a device kept before a sign-out everywhere is no device of theirs', async () => {
  // The sender tells no device kept before its person's last sign-out everywhere (store.ts TOLD_BY_APP: s.at > signed_out_before),
  // so Settings counts none such: the group says no device takes pushes, and The watcher's row nothing on.
  const { env, raw } = await pushHunts();
  seedHunt(raw, { id: 'h_dad2000000', name: 'Dad', members: [[DAD, true, 20], [OWNER, false, 21]] });
  const none = /<\/form><p class="gnote">No device of yours takes pushes yet\./;
  const before = await html(env, DAD, '/settings');
  assert.doesNotMatch(before, none, 'Dad\'s iPhone, kept at T0, takes pushes');
  assert.match(before, /On for your iPhone/);
  for (const out of [T0 + HOUR, T0]) {   // an hour after it was kept, and at the very time: the sender's > reads both as before
    raw.prepare(`UPDATE people SET signed_out_before = ? WHERE id = ?`).run(out, DAD);
    const page = await html(env, DAD, '/settings');
    assert.match(page, none, `signed out everywhere ${(out - T0) / MIN} minutes after it was kept`);
    assert.doesNotMatch(page, /On for your iPhone/, 'The watcher\'s row says no device is on');
  }
});

// ---------------------------------------------------------------- off and on

test('off: that hunt\'s waiting pushes for you go, and nobody else\'s', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // the night, as live
  judged(raw, 'p_61', OWNER_HUNT, 85, LATE - HOUR);
  judged(raw, 'p_62', MOMS, 85, LATE - HOUR);
  await claimOpportunities(env, LATE);
  const waiting = owed(raw);
  assert.deepEqual(waiting, [[DAD, MOMS, 'p_62'], [MOM, MOMS, 'p_62'], [OWNER, OWNER_HUNT, 'p_61'], [OWNER, MOMS, 'p_62']].sort(), 'a home waits for the morning in each hunt');
  assert.equal((await post(env, OWNER, { hunt: MOMS, on: '0' })).status, 303);
  assert.deepEqual(owed(raw), waiting.filter(([p, h]) => !(p === OWNER && h === MOMS)), 'the owner\'s of Mom & Dad\'s goes; Mom\'s and Dad\'s stay');
  const w = wire(made.devices);
  await sendDue(env, MORNING, ROOM, w.send);
  assert.deepEqual(w.app.sort(), [DAD, MOM, OWNER].sort(), 'one push each');
  assert.deepEqual(rows(raw, `SELECT click FROM sends WHERE person_id = ? AND kind = 'opportunity'`, OWNER).map((r) => r.click),
    [`${SITE}/p/p_61?c=${OWNER_HUNT}&via=push`], 'the owner\'s is of the owner\'s own hunt alone');
});

test('on again: nothing from while it was off', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  assert.equal((await post(env, OWNER, { hunt: MOMS, on: '0' })).status, 303);
  judged(raw, 'p_63', MOMS, 85, T);
  await claimOpportunities(env, T + MIN);
  const w = wire(made.devices);
  await sendDue(env, T + MIN, ROOM, w.send);
  assert.deepEqual(w.app.sort(), [DAD, MOM], 'Mom and Dad are told of p_63; the owner is not');
  const unread = async (at: number) => unreadOf(await unreadMarks(env, { person: OWNER, hunt: MOMS }, at), at).filter((u) => u.what === 'opportunity').map((u) => u.id);
  assert.ok((await unread(T + 2 * MIN)).includes('p_63'), 'it waits on Mom & Dad\'s Today');
  assert.equal((await post(env, OWNER, { hunt: MOMS, on: '1' })).status, 303);
  const again = wire(made.devices);
  await claimOpportunities(env, T + HOUR);
  await tidyPushes(env, T + HOUR);
  await sendDue(env, T + HOUR, ROOM, again.send);
  assert.deepEqual(again.app, [], 'nothing from while it was off');
  assert.ok((await unread(T + HOUR)).includes('p_63'), 'in Mom & Dad\'s Unread all along');
});

test('off and on again in the owner\'s own hunt brings nothing back', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  const from = T;   // the deploy's migration, and the hourly job's first tidy an hour after it
  raw.prepare(`UPDATE settings SET value = ? WHERE key = 'deliveries_from'`).run(String(from));
  raw.prepare(`DELETE FROM settings WHERE key = 'deliveries_live'`).run();
  await tidyPushes(env, from + HOUR);
  assert.equal((await post(env, OWNER, { hunt: OWNER_HUNT, on: '0' })).status, 303);
  judged(raw, 'p_64', OWNER_HUNT, 85, from + 2 * HOUR);
  await claimOpportunities(env, from + 2 * HOUR + MIN);
  assert.deepEqual(owed(raw), [], 'off: the claim gives the owner no delivery');
  assert.equal((await post(env, OWNER, { hunt: OWNER_HUNT, on: '1' })).status, 303);
  await tidyPushes(env, from + 3 * HOUR);
  assert.deepEqual(owed(raw), [], 'the hourly tidy gives the owner none of it');
});

// ---------------------------------------------------------------- the post

test('the form names the hunt it switches', async () => {
  const { env, raw } = await threeHunts();
  const before = pushesOn(raw);
  const lisa = await post(env, LISA, { hunt: OWNER_HUNT, on: '0' });
  assert.deepEqual([lisa.status, await lisa.text()], [403, 'This house hunt isn\'t yours.'], 'Lisa names the owner\'s hunt');
  assert.equal((await post(env, OWNER, { hunt: MOMS, on: '0', person: LISA })).status, 409, 'a tap someone else made on this device');
  const two = await post(env, OWNER, { hunt: MOMS, on: '2' });
  assert.deepEqual([two.status, await two.text()], [400, 'Not saved: pushes are either on or off.']);
  assert.deepEqual(pushesOn(raw), before, 'nothing changes');
  // Mom, in one hunt, turns hers back on from the notifications page: her form names no hunt.
  raw.prepare(`UPDATE members SET pushes_on = 0 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, MOM);
  const back = await post(env, MOM, { on: '1', back: 'notifications' });
  assert.deepEqual([back.status, back.headers.get('location')], [303, '/notifications']);
  assert.deepEqual(pushesOn(raw), before, 'Mom\'s are on again');
});

test('with script, 204 and nothing drawn; without, back to the group', async () => {
  const { env, raw } = await pushHunts();
  const live = await post(env, OWNER, { hunt: MOMS, on: '0' }, true);
  assert.deepEqual([live.status, await live.text()], [204, '']);
  assert.equal(rows(raw, `SELECT pushes_on FROM members WHERE hunt_id = ? AND person_id = ?`, MOMS, OWNER)[0]!.pushes_on, 0);
  const plain = await post(env, OWNER, { hunt: MOMS, on: '1' });
  assert.deepEqual([plain.status, plain.headers.get('location')], [303, '/settings#pushes']);
  assert.equal(rows(raw, `SELECT pushes_on FROM members WHERE hunt_id = ? AND person_id = ?`, MOMS, OWNER)[0]!.pushes_on, 1);
});

// ---------------------------------------------------------------- the script and the styles

test('the switch\'s script part', async () => {
  assert.doesNotThrow(() => new Function(PUSHES), 'it parses alone');
  assert.match(PUSHES, /getElementById\('pushes'\)/, 'it runs where the group is');
  assert.match(PUSHES, /setAttribute\('aria-checked'/, 'a tap flips the switch at once');
  assert.match(PUSHES, /headers:\{'x-live':'1'\}/);
  assert.match(PUSHES, /if\(going\)return/, 'one post at a time, the rest queued in the order of the taps');
  assert.doesNotMatch(PUSHES, /aria-busy/, 'nothing around the switch is marked busy: its own new state is its only word, and a busy group may hold that back from a screen reader');
  assert.match(PUSHES, /new CustomEvent\('say'/, 'what it says goes through #said');
  assert.match(PUSHES, /'Not saved: no connection\.'/);
  assert.match(PUSHES, /setTimeout\(\(\)=>c\.abort\(\),20000\)/, 'it gives up after 20 seconds, as LIVE does');
  assert.match(PUSHES, /You are logged out\. Log in again, then try once more\./);
  assert.doesNotMatch(PUSHES, /disabled/, 'the switch is never disabled');
  const { env } = await pushHunts();
  const page = await html(env, OWNER, '/settings');
  const script = /<script nonce="[^"]*">([^]*)<\/script><\/body>/.exec(page)![1]!;
  assert.ok(script.includes(PUSHES), 'every page runs it');
  assert.doesNotThrow(() => new Function(script), 'the whole script still parses');
});

/** PUSHES in a small page of its own: its switches, what it posts, and what it says through #said. Each post
 *  waits for `answer`, which settles it as the site, or no network, would; one the page gives up on is aborted. */
type Answer = { status?: number; body?: string; offline?: boolean };
function scripted(names: string[], on: boolean[]) {
  const said: string[] = [];
  const sent: Array<{ hunt: string; on: string }> = [];
  const pending: Array<(a: Answer) => void> = [];
  const marks = new Map<string, string>();
  const submits: Array<(e: unknown) => void> = [];
  const group = { addEventListener: (_: string, fn: (e: unknown) => void) => submits.push(fn),
    setAttribute: (k: string, v: string) => marks.set(k, v), removeAttribute: (k: string) => marks.delete(k) };
  const forms = names.map((name, j) => {
    const b = { a: new Map([['aria-checked', String(on[j])]]), getAttribute(k: string) { return this.a.get(k) ?? null; },
      setAttribute(k: string, v: string) { this.a.set(k, v); }, querySelector: (q: string) => (q === '.txt' ? { textContent: name } : null), textContent: name };
    const i = { value: on[j] ? '0' : '1' };
    return { hunt: `h_${j}`, b, i, matches: (q: string) => q === 'form', getAttribute: () => '/settings/pushes',
      querySelector: (q: string) => (q === '[role=switch]' ? b : q === 'input[name=on]' ? i : null) };
  });
  const doc = { getElementById: (id: string) => (id === 'pushes' ? group : null),
    dispatchEvent: (e: CustomEvent) => { if (e.type === 'say') said.push(String(e.detail)); return true; } };
  class Form { on: string; hunt: string; constructor(f: { i: { value: string }; hunt: string }) { this.on = f.i.value; this.hunt = f.hunt; } }
  const fetch = (_: string, o: { body: Form; signal?: AbortSignal }) => {
    sent.push({ hunt: o.body.hunt, on: o.body.on });
    return new Promise((res, rej) => {
      const settle = (a: Answer) => {
        if (a.offline) return rej(new TypeError('Load failed'));
        const status = a.status ?? 204;
        res({ type: 'basic', status, ok: status >= 200 && status < 300, text: () => Promise.resolve(a.body ?? '') });
      };
      pending.push(settle);
      o.signal?.addEventListener('abort', () => { pending.splice(pending.indexOf(settle), 1); rej(new DOMException('The operation was aborted.', 'AbortError')); });
    });
  };
  new Function('document', 'fetch', 'FormData', PUSHES)(doc, fetch, Form);
  const flush = async () => { for (let k = 0; k < 30; k++) await Promise.resolve(); };
  return {
    sent, said, flush,
    tap: (j: number) => { const e = { target: forms[j], defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; submits.forEach((f) => f(e)); },
    answer: async (a: Answer) => { pending.shift()!(a); await flush(); },
    shows: () => forms.map((f) => `${f.b.getAttribute('aria-checked')}/${f.i.value}`),
    busy: () => marks.get('aria-busy') ?? null,
  };
}

test('the switch\'s script gives up on a post after 20 seconds: it flips back, says so, and the next tap goes', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const p = scripted(['Mom & Dad', 'Lisa'], [true, true]);
    p.tap(0); p.tap(1);
    await p.flush();
    assert.deepEqual(p.shows(), ['false/1', 'false/1'], 'each flips at once');
    assert.deepEqual(p.sent, [{ hunt: 'h_0', on: '0' }], 'one post at a time');
    mock.timers.tick(19_999); await p.flush();
    assert.deepEqual([p.sent.length, p.said, p.busy()], [1, [], null], 'still waiting at 19.999 seconds, and the group never marked busy');
    mock.timers.tick(1); await p.flush();
    assert.deepEqual(p.shows(), ['true/0', 'false/1'], 'Mom & Dad flips back to what the site holds');
    assert.deepEqual(p.said, ['Not saved: no connection. Pushes for Mom & Dad stay on.']);
    assert.deepEqual(p.sent, [{ hunt: 'h_0', on: '0' }, { hunt: 'h_1', on: '0' }], 'the tap behind it goes');
    await p.answer({ status: 204 });
    assert.deepEqual([p.shows(), p.busy()], [['true/0', 'false/1'], null], 'Lisa\'s is saved, and nothing waits');
  } finally {
    mock.timers.reset();
  }
});

test('the switch\'s script says the site\'s words for a refusal, and its own for a failure', async () => {
  // A 4xx but 408 and 429 is the site refusing, in its words (as LIVE takes them); anything else says only what stays.
  const p = scripted(['Mom & Dad'], [true]);
  const cases: Array<[Answer, string]> = [
    [{ status: 403, body: 'This house hunt isn\'t yours.' }, 'This house hunt isn\'t yours.'],
    [{ status: 500, body: 'something went wrong' }, 'Not saved. Pushes for Mom & Dad stay on.'],
    [{ status: 503, body: '<!DOCTYPE html><title>Worker exceeded resource limits | Cloudflare</title>' }, 'Not saved. Pushes for Mom & Dad stay on.'],
    [{ status: 429, body: 'Too many requests' }, 'Not saved. Pushes for Mom & Dad stay on.'],
    [{ status: 408, body: 'Request timeout' }, 'Not saved. Pushes for Mom & Dad stay on.'],
    [{ offline: true }, 'Not saved: no connection. Pushes for Mom & Dad stay on.'],
  ];
  for (const [a, words] of cases) {
    p.tap(0);
    await p.answer(a);
    assert.deepEqual([p.shows()[0], p.said.at(-1), p.busy()], ['true/0', words, null], JSON.stringify(a));
  }
});

/** The declarations of the rule whose selector is exactly `selector`, outside any @-block, or null (text-size.test.ts). */
function rule(selector: string, css = CSS): string | null {
  const flat = css.replace(/@(?:media|container|supports)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const at = new RegExp(`(?:^|[}\\n])${selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')}\\{([^}]*)\\}`).exec(flat);
  return at ? at[1]! : null;
}

test('the no-device line\'s link is underlined: its colour alone does not tell it from its sentence (WCAG 1.4.1)', () => {
  assert.match(rule('.group .gnote a')!, /text-decoration:underline/);
});

test('the switch is a row of 2.75rem or more, sized in rem, and wraps', () => {
  const row = rule('.group [role=switch]')!;
  assert.match(row, /flex-wrap:wrap/);
  assert.match(row, /row-gap:\.5rem/);
  assert.match(row, /padding:\.5rem 0/);
  const tall = /min-height:([\d.]+)rem/.exec(row);
  assert.ok(tall && Number(tall[1]) >= 2.75, `the whole row is the switch, 2.75rem tall or more: ${row}`);
  assert.match(rule('.group [role=switch] .txt')!, /flex:1 1 8rem;min-width:0;overflow-wrap:anywhere/, 'its name wraps, never pushing the switch sideways');
  const knob = rule('.group [role=switch] .switch')!;
  for (const size of ['width:3.1875rem', 'height:1.9375rem', 'margin-left:auto']) assert.ok(knob.includes(size), `${size} in ${knob}`);
  assert.match(rule('.group [aria-checked=false] .switch')!, /background:none;box-shadow:inset 0 0 0 \.125rem var\(--soft\)/, 'off, an outline that reads in both themes');
  for (const sel of ['.group [role=switch]', '.group [role=switch] .txt', '.group [role=switch] .switch', '.group [role=switch] .switch::after',
    '.group [aria-checked=false] .switch', '.group [aria-checked=false] .switch::after']) {
    assert.doesNotMatch(rule(sel) ?? `missing ${sel}`, /\d+px|missing/, `${sel} is sized in rem`);
  }
});
