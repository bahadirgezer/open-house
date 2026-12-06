// Every form a hunt's page posts names that hunt in a hidden field the server draws, so a tap without script saves to its
// page's hunt; a write's redirect names the hunt it wrote to, for someone in two or more hunts; and
// every part a hunt's page redraws names its hunt, which the page's script matches before it takes a
// part from a reply or lights a queued tap.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, session, T0, type Made } from '../lib/testdb.ts';
import { add, MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { OWNER } from '../people.ts';
import { addNote, addReaction, savePreferences, saveScope, setMark, setUserStatus } from '../store.ts';

type Env = Made['env'];

/** The owner "for them" in Mom & Dad's too, joined before their own hunt: whoIs reads Mom & Dad's
 *  first (the order of the hunts), so every page of the owner's is drawn for it. A real state, two hunts
 *  for them; it needs no hint. */
function momsFirst(raw: DatabaseSync): void {
  raw.prepare(`UPDATE members SET for_them = 1 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, OWNER);
}

const page = async (env: Env, person: string, path: string): Promise<string> => {
  const res = await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person) } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
};
const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.lastIndexOf('</main>'));
const postForms = (html: string) => [...html.matchAll(/<form\b[^>]*\bmethod="post"[^>]*>[\s\S]*?<\/form>/g)].map((m) => m[0]);
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** A form's hidden fields, as a browser without script posts them. */
const fieldsOf = (form: string) => new URLSearchParams([...form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1]!, unesc(m[2]!)]));
const rows = (raw: DatabaseSync, sql: string) => raw.prepare(sql).all().map((r) => ({ ...(r as object) }));
const scriptOf = (html: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;

/** A plain post, as a form without script sends it, and where it comes back to. */
async function posted(env: Env, person: string, path: string, body: URLSearchParams): Promise<string> {
  const res = await browse(env, path, { method: 'POST', body, redirect: 'manual', headers: { cookie: await session(env, person) } });
  assert.equal(res.status, 303, `${path}: ${res.status} ${await res.clone().text()}`);
  return res.headers.get('location')!;
}

/** Everything a hunt's pages post from, in Mom & Dad's hunt: an answered, noted, stepped and marked
 *  home; two versions of their guidance and of their search; a suggestion for each. */
async function everything(made: Made): Promise<{ guidance: number; search: number }> {
  const { env, raw } = made;
  const here = { person: OWNER, hunt: MOMS };
  const at = Date.now() - 60_000;
  await addReaction(env, here, 'p_1', 1, null, null, at, null, '/p/p_1', { shortlist: true });
  await addNote(env, here, 'p_1', 'A note.', at + 1, '/p/p_1');
  await setUserStatus(env, here, 'p_1', 'visiting', at + 2, 'chosen', '/p/p_1');
  await setMark(env, here, 'p_1', 'light', 1, at + 3, '/p/p_1');
  for (const text of ['First words.', 'Second words.']) await savePreferences(env, here, text, at + 4);
  for (const max of [500000, 450000]) await saveScope(env, here, { types: ['house'], postcodes: ['2800'], price_min: null, price_max: max, bedrooms_min: null }, at + 5);
  add(raw, 'proposals', { id: 'pr_mg', at: T0, diff: '+ A garden', rationale: 'Their answers.', kind: 'preferences', text: 'A garden.', base_version: null, hunt_id: MOMS });
  add(raw, 'proposals', { id: 'pr_ms', at: T0, diff: '', rationale: 'Their answers.', kind: 'scope', hunt_id: MOMS, base_version: null,
    text: JSON.stringify({ types: ['house'], postcodes: ['2800', '2801'], price_min: null, price_max: 400000, bedrooms_min: null }) });
  const first = (table: string) => (raw.prepare(`SELECT MIN(version) AS v FROM ${table} WHERE hunt_id = ?`).get(MOMS) as { v: number }).v;
  return { guidance: first('preferences'), search: first('scopes') };
}

test('every form a hunt\'s page posts names that hunt', async () => {
  const made = await twoHunts();
  momsFirst(made.raw);
  const v = await everything(made);
  const paths = ['/', '/p/p_1', '/guidance', `/guidance/v/${v.guidance}`, '/guidance/s/pr_mg', '/search', `/search/v/${v.search}`, '/search/s/pr_ms', '/taste'];
  for (const path of paths) {
    const forms = postForms(mainOf(await page(made.env, OWNER, path))).filter((f) => !/action="\/switch"/.test(f));
    assert.ok(forms.length > 0, `${path} draws a form to post`);
    for (const f of forms) assert.match(f, /<input type="hidden" name="hunt" value="h_mom0000000">/, `${path}: ${f.slice(0, 160)}`);
  }
});

test('a tap without script, from someone in two hunts, saves to its page\'s hunt', async () => {
  const { env, raw } = await twoHunts();
  momsFirst(raw);
  // A home's page is drawn for the hunt its address names: Mom & Dad's has nothing of p_2, so a
  // bare link opens in the owner's own hunt, whose search has it.
  const form = postForms(await page(env, OWNER, '/p/p_2?c=h_mom0000000')).find((f) => /action="\/p\/p_2\/react"/.test(f))!;
  const body = fieldsOf(form);
  body.set('thumb', '-1');
  await posted(env, OWNER, '/p/p_2/react', body);
  assert.deepEqual(rows(raw, `SELECT hunt_id, person_id, thumb FROM reactions WHERE property_id = 'p_2'`), [{ hunt_id: MOMS, person_id: OWNER, thumb: -1 }]);
});

/** The plain posts of four kinds, each naming Mom & Dad's hunt. */
const POSTS = (version: number): Array<[string, string, Record<string, string>]> => [
  ['an answer', '/p/p_2/react', { thumb: '1', home: 'p_2', was: '' }],
  ['Mark all read', '/read-all', { through: String(Date.now()), back: '/' }],
  ['a guidance save', '/guidance', { text: 'Near a park.', base: String(version) }],
  ['Done', '/taste/finish', {}],
];

test('a write comes back to the hunt it wrote to', async () => {
  // The owner's pages are drawn for their own hunt; each post names Mom & Dad's, and comes back to it.
  const { env, raw } = await twoHunts();
  const version = (raw.prepare(`SELECT COALESCE(MAX(version), 0) AS v FROM preferences WHERE hunt_id = ?`).get(MOMS) as { v: number }).v;
  for (const [what, path, fields] of POSTS(version)) {
    const to = await posted(env, OWNER, path, new URLSearchParams({ ...fields, hunt: MOMS }));
    assert.equal(new URL(to, 'https://house.test').searchParams.getAll('c').join(), MOMS, `${what}: ${to}`);
  }
});

test('someone in one hunt comes back as before', async () => {
  const { env, raw } = await twoHunts();
  const version = (raw.prepare(`SELECT COALESCE(MAX(version), 0) AS v FROM preferences WHERE hunt_id = ?`).get(MOMS) as { v: number }).v;
  const back = [];
  for (const [, path, fields] of POSTS(version)) back.push((await posted(env, MOM, path, new URLSearchParams({ ...fields, hunt: MOMS }))).replace(/saved=\d+/, 'saved=N'));
  assert.deepEqual(back, ['/p/p_2#decide-p_2', '/', '/guidance?saved=N', '/taste']);
});

const partsOf = (html: string) => [...mainOf(html).matchAll(/<[a-z0-9]+\b[^>]*\bdata-part\b[^>]*>/g)].map((m) => m[0]);
/** Parts that are no hunt's: the rail's count and Same home?'s, and Same home?'s line and ads on a home,
 *  the market's, the same in every hunt. */
const NO_HUNTS = /id="(tab-unread|rail-same|sameline-[^"]*|ads-[^"]*)"/;

test('every part names its hunt, for someone in two', async () => {
  const made = await twoHunts();
  momsFirst(made.raw);
  await everything(made);
  const owners = partsOf(await page(made.env, OWNER, '/p/p_1')).filter((x) => !NO_HUNTS.test(x));
  assert.ok(owners.length >= 4, 'the panel, Side by side, the History and Mark as unread');
  for (const p of owners) assert.match(p, /\bdata-hunt="h_mom0000000"/, p);
  const toddays = partsOf(await page(made.env, OWNER, '/?p=p_1'));
  assert.ok(toddays.some((x) => /id="unread-head"/.test(x)) && toddays.some((x) => /id="rm-/.test(x)), 'Unread\'s heading and the rows\' dots');
  for (const p of toddays.filter((x) => !NO_HUNTS.test(x))) assert.match(p, /\bdata-hunt="h_mom0000000"/, `Today: ${p}`);
  for (const p of partsOf(await page(made.env, MOM, '/p/p_1'))) assert.doesNotMatch(p, /data-hunt=/, `Mom's: ${p}`);
});

/** The script's one test of whether a queued tap, or a part of a reply, is of a part's hunt. */
function huntRule(js: string): (x: { body: URLSearchParams }, p: { getAttribute: (n: string) => string | null } | null) => boolean {
  const src = /const ofHunt=(\(x,p\)=>[^;]+);/.exec(js);
  assert.ok(src, 'LIVE has its one rule, ofHunt');
  return new Function(`return ${src[1]}`)() as never;
}

test('the script takes a part, and paints a tap, only for its own hunt', async () => {
  const made = await twoHunts();
  momsFirst(made.raw);
  const js = scriptOf(await page(made.env, OWNER, '/p/p_1'));
  assert.doesNotThrow(() => new Function(js), 'the whole script parses');
  const ofHunt = huntRule(js);
  const part = (h: string | null) => ({ getAttribute: (n: string) => (n === 'data-hunt' ? h : null) });
  const tap = (h: string | null) => ({ body: new URLSearchParams(h === null ? {} : { hunt: h }) });
  assert.equal(ofHunt(tap(MOMS), part(MOMS)), true, 'a tap of the part\'s hunt is its');
  assert.equal(ofHunt(tap(OWNER), part(MOMS)), false, 'a tap of another hunt is not');
  assert.equal(ofHunt(tap(null), part(MOMS)), false, 'a tap that names no hunt is not, on a part that names one');
  assert.equal(ofHunt(tap(MOMS), part(null)), true, 'a part that names none (one hunt) takes any');
  // keep(): a reply's part is taken only when its hunt is the hunt of the part with its id here, or
  // neither names one; one passed over still counts as placed, or LIVE would reload the page.
  const keep = /function keep\(h\)\{[\s\S]*?\}\);return fit\}/.exec(js)?.[0] ?? '';
  assert.match(keep, /fit=1[\s\S]*data-hunt/, 'placed is counted before the hunts are compared');
  // The painting of waiting taps (those on their way and those held), and tellPage's taps not on
  // this page, go by the same rule.
  const paint = /function paint\(\)\{[\s\S]*?const mine=[^;]*;/.exec(js)?.[0] ?? '';
  assert.equal((paint.match(/ofHunt\(x,p\)/g) ?? []).length, 2, `paint: ${paint.slice(-200)}`);
  assert.match(/function tellPage\(\)\{const offp=(x=>.*?),w=later/.exec(js)?.[1] ?? '', /ofHunt\(x,on\(x\.part\)\)/, 'offp');
});

test('a chain of taps, and a note\'s draft, are each their own hunt\'s', async () => {
  // Two hunts' panels of one home share their parts' ids, so a tap's
  // chain (`after`, the tap before it on the same control) is keyed by its hunt too, and a note's draft
  // is kept under its own form's hunt, as a refused tap's words already are (Pof).
  const made = await twoHunts();
  momsFirst(made.raw);
  const js = scriptOf(await page(made.env, OWNER, '/p/p_1'));
  assert.match(js, /const sets=f\.dataset\.sets\?p\.id\+'\|'\+f\.dataset\.sets\+'\|'\+\(body\.get\('hunt'\)\|\|''\):'';/, 'the chain\'s key names the tap\'s hunt');
  assert.doesNotMatch(js, /\bP\+'draft:'/, 'no draft is kept under the page\'s hunt alone');
  const src = /const Pt=(t=>\{.*?\});$/m.exec(js);
  assert.ok(src, 'LIVE has its one rule for a field\'s drafts, Pt');
  const Pt = new Function('ME', 'M', `return ${src[1]}`)('u_me', { dataset: { hunt: 'h_main' } }) as (t: unknown) => string;
  const field = (hunt: string | null) => ({ closest: () => ({ querySelector: () => (hunt === null ? null : { value: hunt }) }) });
  assert.equal(Pt(field(MOMS)), `u_me:${MOMS}:`, 'a field of a form that names its hunt');
  assert.equal(Pt(field(null)), 'u_me:h_main:', 'a field of a form that names none: the page\'s');
});
