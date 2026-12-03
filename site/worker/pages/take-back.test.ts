// Someone else's answer: taken back only by answering the question; given back by the Undo beside that take-back, as theirs,
// at their time; Undo and a reason are only ever your own answer's; the other answer saves at once and
// says whose it replaced; every receipt names whose; and a tap made by someone else on this device is
// refused.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT, whoIs } from '../people.ts';
import { addReaction, latestReaction, propertyView } from '../store.ts';
import { extrasFor, propertyBody } from './property.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const LISA = 'u_lisa000000';
const MOMS = 'h_mom0000000';
const HOUR = 3_600_000;
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** p_1 and p_2; Mom and Dad in Mom & Dad's for themselves, the owner helping; Mom's "Worth a visit"
 *  on p_1 at `momsAt` (an hour ago unless said), with the step it set, Watching. */
async function world(momsAt = Date.now() - HOUR): Promise<Made & { momsAt: number }> {
  const made = testDb();
  const { env, raw } = made;
  await seedVerdicts(env, [['p_1', 'opportunity', 78, T0], ['p_2', 'maybe', 60, T0]]);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  assert.equal(await addReaction(env, { person: MOM, hunt: MOMS }, 'p_1', 1, null, null, momsAt, null, '/p/p_1', { shortlist: true }), true);
  return { ...made, momsAt };
}

/** A tap on a home by `person`: a plain form, or one from the page's script (`live`). */
async function tap(env: Env, person: string, action: string, fields: Record<string, string>, live = false, home = 'p_1'): Promise<Response> {
  const headers: Record<string, string> = { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' };
  if (live) headers['x-live'] = '1';
  return browse(env, `/p/${home}/${action}`, { method: 'POST', redirect: 'manual', headers, body: new URLSearchParams({ home, ...fields }) });
}
const page = async (env: Env, person: string, path = '/p/p_1') => (await browse(env, path, { headers: { cookie: await session(env, person) } })).text();
/** What the answer form names as standing (`was`): the site's time of the last change to the answer. */
async function wasOn(env: Env, person: string, home = 'p_1'): Promise<string> {
  const m = new RegExp(`<form class="ans" [^>]*><input type="hidden" name="home" value="${home}"><input type="hidden" name="was" value="(\\d*)">`).exec(await page(env, person, `/p/${home}`));
  assert.ok(m, 'the answer form names what stands');
  return m![1]!;
}
const reaction = (raw: DatabaseSync, at: number) => ({ ...raw.prepare(`SELECT person_id, thumb, undone_at, undone_by, restored_at FROM reactions
  WHERE hunt_id = ? AND property_id = 'p_1' AND at = ?`).get(MOMS, at) });
const undos = (raw: DatabaseSync) => raw.prepare(`SELECT person_id, data FROM actions WHERE hunt_id = ? AND kind = 'undo' ORDER BY id`).all(MOMS)
  .map((r) => ({ person: r.person_id, ...JSON.parse(String(r.data)) }));
const step = (raw: DatabaseSync) => (raw.prepare(`SELECT step FROM steps WHERE hunt_id = ? AND property_id = 'p_1'`).get(MOMS) as { step: string | null } | undefined)?.step ?? null;
const historyOf = (html: string) => html.split('<h2>History</h2>')[1]!.split('</ul>')[0]!;
/** Dad takes back Mom's answer, answering the question. */
const takeBackHers = async (env: Env) => tap(env, DAD, 'react', { thumb: '0', over: MOM, was: await wasOn(env, DAD), back: '/p/p_1' });

test('Dad\'s take-back without over saves nothing and asks', async () => {
  const { env, raw, momsAt } = await world();
  const was = await wasOn(env, DAD);
  assert.equal(was, String(momsAt));
  const plain = await tap(env, DAD, 'react', { thumb: '0', was, back: '/p/p_1' });
  assert.equal(plain.status, 303);
  assert.equal(plain.headers.get('location'), '/p/p_1?said=ask#ask-p_1');
  const asked = await page(env, DAD, '/p/p_1?said=ask');
  assert.match(asked, /<div class="ask" id="ask-p_1" role="group" aria-labelledby="ask-p_1-q">/, 'open');
  assert.match(asked, /<p id="ask-p_1-q" tabindex="-1">Mom said “Worth a visit” for both of you\.<\/p>/);
  assert.match(asked, /<a class="btn" href="\/p\/p_1#decide-p_1" data-keep>Keep Mom’s answer<\/a>/);
  assert.match(asked, /<form method="post" action="\/p\/p_1\/react" data-live data-said data-sets="answer"><input type="hidden" name="home" value="p_1"><input type="hidden" name="was" value="\d+">[^]*?<input type="hidden" name="thumb" value="0"><input type="hidden" name="over" value="u_mom0000000"><button class="btn line">Take back Mom’s answer<\/button><\/form><\/div>/);
  assert.match(asked, /<form class="ans" [^>]*data-ask="ask-p_1"/);
  assert.match(await page(env, DAD), /<div class="ask" id="ask-p_1" role="group" aria-labelledby="ask-p_1-q" hidden>/, 'drawn hidden until asked');
  const live = await tap(env, DAD, 'react', { thumb: '0', was }, true);
  assert.equal(live.status, 409);
  assert.equal(await live.text(), 'Mom gave that answer while this page was open. Tap it to choose.', 'the script redraws the panel with the question');
  assert.deepEqual(reaction(raw, momsAt), { person_id: MOM, thumb: 1, undone_at: null, undone_by: null, restored_at: null }, 'her answer stands');
  assert.doesNotMatch(await page(env, MOM), /class="ask"/, 'her own answer asks her nothing');
});

test('Dad\'s take-back with over saves, says so, and offers Undo', async () => {
  const { env, raw, momsAt } = await world();
  const res = await takeBackHers(env);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/p/p_1#decide-p_1');
  assert.equal(reaction(raw, momsAt).undone_by, 'take-back');
  const html = await page(env, DAD);
  assert.match(html, /<div class="sv" data-say="You took back Mom’s “Worth a visit”\."><span class="said"><span>Taken back<\/span><span>Mom had said “Worth a visit”\.<\/span><\/span>/);
  assert.match(html, new RegExp(`<form method="post" action="/p/p_1/giveback" data-live data-said data-sets="answer">[^]*?<input type="hidden" name="at" value="${momsAt}"><button class="link" aria-label="Undo, give Mom’s answer back">Undo</button></form>`));
  assert.equal(step(raw), null, 'no answer stands, so no step');
});

test('Dad\'s Undo gives Mom\'s answer back as hers', async () => {
  const { env, raw, momsAt } = await world();
  await takeBackHers(env);
  const res = await tap(env, DAD, 'giveback', { at: String(momsAt), back: '/p/p_1' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/p/p_1#decide-p_1');
  const r = reaction(raw, momsAt);
  assert.deepEqual([r.person_id, r.undone_at, r.undone_by], [MOM, null, null], 'hers, at her own time');
  assert.ok(Number(r.restored_at) > momsAt, 'and when it came back');
  assert.equal((await latestReaction(env, MOMS, 'p_1'))?.person, MOM);
  assert.equal(step(raw), 'watching', 'the step back to what the take-back found');
  assert.match(await page(env, DAD), /data-say="Mom’s answer is back\."><span class="said"><span>Mom’s answer is back<\/span>/);
  assert.deepEqual(undos(raw).map((u) => [u.person, u.how, u.over]), [[DAD, 'take-back', MOM], [DAD, 'give-back', MOM]]);
});

test('Undo gives nothing back once anything has changed since', async () => {
  const { env, raw, momsAt } = await world();
  await takeBackHers(env);
  assert.equal((await tap(env, DAD, 'react', { thumb: '-1', was: await wasOn(env, DAD) })).status, 303, 'then his own answer');
  const res = await tap(env, DAD, 'giveback', { at: String(momsAt), back: '/p/p_1' });
  assert.equal(res.headers.get('location'), '/p/p_1?said=old&want=answer#decide-p_1');
  assert.equal(reaction(raw, momsAt).undone_by, 'take-back', 'hers stays taken back');
  assert.equal((await latestReaction(env, MOMS, 'p_1'))?.person, DAD);
});

test('after a give-back, a tap named before it is stale', async () => {
  const { env, raw, momsAt } = await world();
  await takeBackHers(env);
  await tap(env, DAD, 'giveback', { at: String(momsAt) });
  // A page drawn while Mom's answer first stood names her time; what stands now is the give-back's.
  const res = await tap(env, DAD, 'react', { thumb: '-1', was: String(momsAt), back: '/p/p_1' });
  assert.equal(res.headers.get('location'), '/p/p_1?said=old&want=answer%3A-1#decide-p_1');
  assert.equal((await latestReaction(env, MOMS, 'p_1'))?.person, MOM);
  assert.equal(reaction(raw, momsAt).undone_at, null);
});

test('Dad\'s give-back of an answer Mom took back herself saves nothing', async () => {
  const { env, raw, momsAt } = await world();
  assert.equal((await tap(env, MOM, 'react', { thumb: '0', was: await wasOn(env, MOM) })).status, 303, 'her own: it toggles');
  const res = await tap(env, DAD, 'giveback', { at: String(momsAt), back: '/p/p_1' });
  assert.equal(res.headers.get('location'), '/p/p_1?said=old&want=answer#decide-p_1');
  assert.equal(reaction(raw, momsAt).undone_by, 'take-back');
  assert.equal(await latestReaction(env, MOMS, 'p_1'), null);
});

test('Dad sees no Undo and no reasons beside Mom\'s fresh answer', async () => {
  const { env } = await world(Date.now() - 60_000);
  const his = await page(env, DAD);
  assert.doesNotMatch(his, />Undo</);
  assert.doesNotMatch(his, /action="\/p\/p_1\/reason"/);
  assert.match(await page(env, MOM), />Undo<\/button>/, 'hers has it');
});

test('Dad\'s Undo or reason naming Mom\'s answer saves nothing', async () => {
  const { env, raw, momsAt } = await world(Date.now() - 60_000);
  const before = reaction(raw, momsAt);
  const plain = await tap(env, DAD, 'undo', { at: String(momsAt), back: '/p/p_1' });
  assert.equal(plain.headers.get('location'), '/p/p_1?said=old&want=answer#decide-p_1');
  const live = await tap(env, DAD, 'undo', { at: String(momsAt) }, true);
  assert.equal(live.status, 200);
  assert.equal(live.headers.get('x-stale'), '1');
  assert.equal((await tap(env, DAD, 'undo', { at: String(momsAt), tap: 'tapundo00001', after: 'tapbefore001' }, true)).headers.get('x-stale'), '1', 'queued');
  assert.equal((await tap(env, DAD, 'reason', { reason: 'garden', back: '/p/p_1' })).headers.get('location'), '/p/p_1?said=old&want=answer#decide-p_1');
  assert.equal((await tap(env, DAD, 'reason', { reason: 'garden', tap: 'tapreason001' }, true)).headers.get('x-stale'), '1');
  assert.deepEqual(reaction(raw, momsAt), before, 'her answer, untouched');
  assert.deepEqual(raw.prepare(`SELECT kind FROM actions WHERE person_id = ?`).all(DAD), [], 'nothing of his logged');
});

test('Dad\'s other answer saves at once, naming Mom\'s', async () => {
  const { env, raw, momsAt } = await world();
  const res = await tap(env, DAD, 'react', { thumb: '-1', was: await wasOn(env, DAD), back: '/p/p_1' });
  assert.equal(res.headers.get('location'), '/p/p_1#decide-p_1');
  assert.equal(reaction(raw, momsAt).undone_by, 'answer');
  assert.equal((await latestReaction(env, MOMS, 'p_1'))?.person, DAD);
  assert.match(await page(env, DAD), /<div class="sv" data-say="Off your list\. Mom had said “Worth a visit”\."><span class="said"><span>Off your list<\/span><span>Mom had said “Worth a visit”\.<\/span><\/span>/);
});

test('the undo\'s data names whose answer it was', async () => {
  const { env, raw } = await world();
  await tap(env, DAD, 'react', { thumb: '-1', was: await wasOn(env, DAD) });        // over Mom's
  await tap(env, DAD, 'react', { thumb: '0', was: await wasOn(env, DAD) });         // his own, taken back: hers is back, as an Undo puts it
  await tap(env, DAD, 'react', { thumb: '0', over: MOM, was: await wasOn(env, DAD) });   // hers, taken back
  await tap(env, DAD, 'react', { thumb: '1', was: await wasOn(env, DAD, 'p_2') }, false, 'p_2');   // his own first answer elsewhere,
  await tap(env, DAD, 'react', { thumb: '0', was: await wasOn(env, DAD, 'p_2') }, false, 'p_2');   // taken back: nobody else's
  assert.deepEqual(undos(raw).map((u) => [u.person, u.how, u.over]),
    [[DAD, 'answer', MOM], [DAD, 'undo', undefined], [DAD, 'take-back', MOM], [DAD, 'take-back', undefined]]);
});

test('History names a take-back and a give-back of someone else\'s answer', async () => {
  const { env, momsAt } = await world();
  await takeBackHers(env);
  await tap(env, DAD, 'giveback', { at: String(momsAt) });
  const his = historyOf(await page(env, DAD));
  assert.match(his, /<li>You: took back Mom’s answer </);
  assert.match(his, /<li>You: gave Mom’s answer back </);
  const hers = historyOf(await page(env, MOM));
  assert.match(hers, /<li>Dad: took back your answer </);
  assert.match(hers, /<li>Dad: gave your answer back </);
});

test('a first answer in a shared hunt says who sees it', async () => {
  const { env } = await world();
  const res = await tap(env, DAD, 'react', { thumb: '1', was: await wasOn(env, DAD, 'p_2'), back: '/p/p_2' }, false, 'p_2');
  assert.equal(res.status, 303);
  const html = await page(env, DAD, '/p/p_2');
  assert.match(html, /<div class="sv" data-say="On your shortlist\. Mom and Lena see your answer\."><span class="said"><span>On your shortlist<\/span><span>Mom and Lena see your answer\.<\/span><\/span>/);
  assert.match(html, /<button class="link" aria-label="Undo your answer">Undo<\/button>/);
});

test('a queued take-back of an answer that changed is stale, nothing saved', async () => {
  const { env, raw, momsAt } = await world();
  const was = await wasOn(env, DAD);
  await tap(env, MOM, 'react', { thumb: '-1', was: await wasOn(env, MOM) });   // she changed her mind meanwhile
  const res = await tap(env, DAD, 'react', { thumb: '0', over: MOM, was, tap: 'taptakeback1' }, true);
  assert.equal(res.headers.get('x-stale'), '1');
  const now = await latestReaction(env, MOMS, 'p_1');
  assert.deepEqual([now?.person, now?.thumb], [MOM, -1], 'her new answer stands');
  assert.equal(reaction(raw, momsAt).undone_by, 'answer');
});

test('a tap made by someone else on this device is refused, nothing saved', async () => {
  const { env, raw, momsAt } = await world();
  const before = reaction(raw, momsAt);
  for (const live of [false, true]) {
    const res = await tap(env, DAD, 'react', { thumb: '-1', was: String(momsAt), person: MOM, hunt: MOMS }, live);
    assert.equal(res.status, 409);
    assert.equal(await res.text(), 'Mom tapped this before you signed in. Nothing was saved.');
  }
  // One naming someone the hunt never held is said as "Someone".
  assert.equal(await (await tap(env, DAD, 'react', { thumb: '-1', was: String(momsAt), person: 'u_zz00000000' })).text(), 'Someone tapped this before you signed in. Nothing was saved.');
  assert.deepEqual(reaction(raw, momsAt), before);
  assert.equal((await latestReaction(env, MOMS, 'p_1'))?.person, MOM);
  // A tap from a page drawn before taps named their person is taken as before.
  assert.equal((await tap(env, DAD, 'react', { thumb: '-1', was: String(momsAt) })).headers.get('location'), '/p/p_1#decide-p_1');
});

test('each reader\'s "for both of you"', async () => {
  const question = (html: string) => /<p id="ask-p_1-q" tabindex="-1">([^<]*)<\/p>/.exec(html)?.[1];
  // One of the two the hunt is for.
  const two = await world();
  assert.equal(question(await page(two.env, DAD)), 'Mom said “Worth a visit” for both of you.');
  // One of three or more.
  const three = await world();
  seedPerson(three.raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  three.raw.exec(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES ('${MOMS}', '${LISA}', 1, '${OWNER}', 4)`);
  assert.equal(question(await page(three.env, DAD)), 'Mom said “Worth a visit” for all of you.');
  // A helper: the hunt's name. Drawn through extrasFor: the owner's pages show his own hunt first.
  const who = (await whoIs(two.env, OWNER))!;
  const now = Date.now();
  const view = (await propertyView(two.env, MOMS, 'p_1'))!;
  const helping = propertyBody(view, now, { extras: await extrasFor(two.env, who, MOMS, view, now), latest: await latestReaction(two.env, MOMS, 'p_1'), me: OWNER });
  assert.equal(question(helping), 'Mom said “Worth a visit” for Mom &amp; Dad.');
  // Its only person, the answer a helper's.
  const one = testDb();
  await seedVerdicts(one.env, [['p_1', 'opportunity', 78, T0]]);
  seedPerson(one.raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  seedHunt(one.raw, { id: 'h_lisa000000', name: 'Lisa', members: [[LISA, true, 1], [OWNER, false, 2]] });
  await addReaction(one.env, { person: OWNER, hunt: 'h_lisa000000' }, 'p_1', 1, null, null, Date.now() - HOUR, null, '/p/p_1', { shortlist: true });
  assert.equal(question(await page(one.env, LISA)), 'Lena said “Worth a visit” for you.');
});

test('every page names who is signed in on <main>, where the script adds it to each tap', async () => {
  const { env } = await world();
  assert.match(await page(env, DAD), /<main class="main" data-hunt="h_mom0000000" data-person="u_dad0000000" data-loaded="\d+">/);
  assert.match(await page(env, MOM, '/settings'), /<main class="main" data-hunt="h_mom0000000" data-person="u_mom0000000" data-loaded="\d+">/);
});

test('the question\'s two buttons are full width and tall enough, and it stays hidden until asked', async () => {
  const { env } = await world();
  const html = await page(env, DAD);
  assert.match(html, /\.ask\[hidden\]\{display:none\}/);
  assert.match(html, /\.ask \.btn\{[^}]*width:100%[^}]*min-height:2\.75rem/);
  assert.match(html, /\.ask form\{[^}]*width:100%/);
});

test('the panel says whose answer stands before what came since', async () => {
  const { env, raw, momsAt } = await world();
  // Mom answered under a verdict of her hunt's that the judge has since judged again.
  for (const [id, tier, score, current] of [['p_1:moms:old', 'maybe', 55, 0], ['p_1:moms:new', 'opportunity', 78, 1]] as const) {
    raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, current)
      SELECT ?, ?, property_id, run_id, at, stage, ?, ?, why, input_hash, judge_version, models, ? FROM verdicts WHERE id = 'p_1:r_1:final'`).run(id, MOMS, tier, score, current);
  }
  raw.prepare(`UPDATE reactions SET verdict_id = 'p_1:moms:old' WHERE hunt_id = ? AND at = ?`).run(MOMS, momsAt);
  const said = /<span class="said">([\s\S]*?)<\/span><\/div>/.exec(await page(env, DAD))?.[1];
  assert.match(said ?? '', /^<span class="by" id="by-p_1">Mom’s answer: “Worth a visit”, \d{1,2} [A-Z][a-z]{2}<\/span><span>Judged again since Mom’s answer: was Maybe, 55<\/span>$/);
});

test('an Undo of your own answer is said "Undone.", in a shared hunt and in a hunt of one', async () => {
  const { env } = await world();
  // Dad's own answer, then his Undo, in Mom & Dad's.
  await tap(env, DAD, 'react', { thumb: '-1', was: await wasOn(env, DAD, 'p_2') }, false, 'p_2');
  await tap(env, DAD, 'undo', { at: String((await latestReaction(env, MOMS, 'p_2'))!.at) }, false, 'p_2');
  assert.match(await page(env, DAD, '/p/p_2'), /<div class="sv" data-say="Undone\.">/);
  // The owner's own, in his hunt of one (he helps in Mom & Dad's too, so his taps name his hunt).
  await tap(env, OWNER, 'react', { thumb: '1', hunt: OWNER_HUNT, was: await wasOn(env, OWNER, 'p_2') }, false, 'p_2');
  await tap(env, OWNER, 'undo', { hunt: OWNER_HUNT, at: String((await latestReaction(env, OWNER_HUNT, 'p_2'))!.at) }, false, 'p_2');
  assert.match(await page(env, OWNER, '/p/p_2'), /<div class="sv" data-say="Undone\.">/);
});

test('taking back your own answer that took the place of someone else\'s gives theirs back, as Undo does', async () => {
  // Dad's "Not for us" over Mom's "Worth a visit", then his own lit
  // "Not for us" again (a double tap, or a change of mind). Taken back alone, it took hers with it,
  // unasked: no answer stood, and nothing offered it back.
  for (const queued of [false, true]) {
    const { env, raw, momsAt } = await world();
    const first = queued ? { tap: 'tapdadnot001', was: await wasOn(env, DAD) } : { was: await wasOn(env, DAD) };
    await tap(env, DAD, 'react', { thumb: '-1', ...first }, queued);
    const second = queued ? { tap: 'tapdadoff001', after: 'tapdadnot001' } : { was: await wasOn(env, DAD) };
    const res = await tap(env, DAD, 'react', { thumb: '0', ...second }, queued);
    assert.equal(res.headers.get('x-stale'), null, `${queued ? 'queued' : 'plain'}: applied`);
    const stands = await latestReaction(env, MOMS, 'p_1');
    assert.deepEqual([stands?.person, stands?.thumb, stands?.at], [MOM, 1, momsAt], `${queued ? 'queued' : 'plain'}: hers stands again, as hers, at its time`);
    assert.equal(step(raw), 'watching', 'with the step it set');
    assert.match(await page(env, DAD), /<div class="sv" data-say="Undone\.">/);
  }
});
