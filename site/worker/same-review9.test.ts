// The same-home question: his Undo beside a fresh answer takes the tap back and
// puts back what it replaced. What stands for the answer is then the
// time of that Undo, his last change to it, so the page's promises about taps hold through it:
// a tap that sat unsent elsewhere cannot override it, and a double tap on Undo is one Undo.
// Made-up homes; the push service is stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntfyInbox, stepNow } from './lib/testdb.ts';
import { answersThatCount, huntSql, notTurnedAway } from './store.ts';
import { ad, click, finish, H, ok, page, RUN, testDb } from './same-home-common.ts';
import { OWNER_HUNT } from './people.ts';

/** The owner's rule for a home still on their lists (store.ts notTurnedAway). */
const NOT_TURNED_AWAY = notTurnedAway(huntSql(OWNER_HUNT));

ntfyInbox();
const counted = async (env: any, id: string) => (await answersThatCount(env, OWNER_HUNT, id)).map((r) => `${r.id}:${r.thumb}`).sort().join(' ');
const off = (raw: any, id: string) => raw.prepare(`SELECT COUNT(*) AS n FROM properties p WHERE p.id = ? AND ${NOT_TURNED_AWAY}`).get(id)!.n === 0;
const live = (raw: any, id: string) => (raw.prepare(`SELECT thumb FROM reactions WHERE property_id = ? AND undone_at IS NULL ORDER BY at`).all(id) as any[]).map((r) => (r.thumb === 1 ? 'yes' : 'no')).join(',') || 'none';
const latestAt = (raw: any, id: string) => String(raw.prepare(`SELECT at FROM reactions WHERE property_id = ? AND undone_at IS NULL ORDER BY at DESC, id DESC LIMIT 1`).get(id)?.at ?? '');
const step = (raw: any, id: string) => stepNow(raw, id);
const lastTap = (raw: any) => String(raw.prepare(`SELECT id FROM taps ORDER BY at DESC, id DESC LIMIT 1`).get()!.id);
const formWas = (html: string, id: string, what: string) => new RegExp(`action="/p/${id}/${what}"[^>]*>[\\s\\S]*?name="was" value="(\\d*)"`).exec(html)?.[1] ?? '';
const undoAt = (html: string, id: string) => new RegExp(`action="/p/${id}/undo"[^>]*>[\\s\\S]*?name="at" value="(\\d+)"`).exec(html)?.[1] ?? null;

async function home() {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1')], listings: [ad('site-a:1', 'p_a')] });
  await ok(env, { run: RUN(2), properties: [H('p_b', '2')], listings: [ad('site-e:2', 'p_b')] });
  await finish(env);
  for (const id of ['p_a', 'p_b']) assert.equal((await click(env, `/p/${id}/note`, { body: 'seen', home: id })).status, 200);
  const say = async (t: '1' | '-1' | '0', id = 'p_a', extra: Record<string, string> = {}) => click(env, `/p/${id}/react`, { thumb: t, home: id, was: formWas(await page(env, id), id, 'react'), ...extra });
  const undo = async (at: string, id = 'p_a', extra: Record<string, string> = {}) => click(env, `/p/${id}/undo`, { at, home: id, ...extra });
  const setStep = async (s: string, id = 'p_a') => assert.equal((await click(env, `/p/${id}/status`, { user_status: s, home: id, was: formWas(await page(env, id), id, 'status') })).status, 200);
  return { env, raw, say, undo, setStep };
}

test('a tap left unsent in one tab does not override an Undo made since in another, which put an answer back', async () => {
  const { raw, say, undo, setStep } = await home();
  await say('1'); await setStep('visiting'); await setStep('offer');      // Worth a visit, then Offer made
  assert.equal((await say('-1')).status, 200);                            // tab 1: Not for me (tap X); a take-back queued after X, not sent
  const x = lastTap(raw);
  assert.equal((await undo(latestAt(raw, 'p_a'))).status, 200);          // tab 2: Undo beside the No: Worth a visit and Offer made back
  assert.deepEqual([live(raw, 'p_a'), step(raw, 'p_a')], ['yes', 'offer']);
  const y = await say('0', 'p_a', { was: '', after: x });                 // tab 1 back online: its take-back, named after X
  assert.equal(y.headers.get('x-stale'), '1', 'he changed this since: not applied, and he is told');
  assert.deepEqual([live(raw, 'p_a'), step(raw, 'p_a')], ['yes', 'offer']);
  // With a No put back: the stale take-back would bring the home back to his lists.
  const b = await home();
  await b.say('-1');
  assert.equal((await b.say('1')).status, 200);
  const x2 = lastTap(b.raw);
  assert.equal((await b.undo(latestAt(b.raw, 'p_a'))).status, 200);
  assert.ok(off(b.raw, 'p_a'));
  assert.equal((await b.say('0', 'p_a', { was: '', after: x2 })).headers.get('x-stale'), '1');
  assert.ok(off(b.raw, 'p_a'), 'his No, put back by his Undo, still keeps it off his lists');
});

test('a double tap on Undo is one Undo: the second touch, sent before the reply, has nothing to say', async () => {
  const { raw, say, undo } = await home();
  await say('1'); await say('-1');
  const at = latestAt(raw, 'p_a');
  assert.equal((await undo(at)).status, 200);
  const second = await undo(at, 'p_a', { after: lastTap(raw) });
  assert.equal(second.headers.get('x-stale'), null, 'what it asked for is so');
  assert.equal(live(raw, 'p_a'), 'yes', 'and the answer it put back stands');
  // A new answer since: the same Undo, sent late, names an answer that is not what stands. He is told.
  await say('-1');
  assert.equal((await undo(at, 'p_a')).headers.get('x-stale'), '1');
});

test('Undo goes back one tap: beside the answer it put back no Undo is drawn, so a second touch takes back nothing more', async () => {
  const { env, raw, say, undo } = await home();
  await say('-1'); await say('1'); await say('-1');                       // No, Yes in its place, No in its place
  const reply = await undo(latestAt(raw, 'p_a'));
  assert.equal(reply.status, 200);
  assert.deepEqual([live(raw, 'p_a'), step(raw, 'p_a')], ['yes', 'watching'], 'one Undo: his Yes and its step stand again');
  const drawn = await reply.text();
  assert.match(drawn, /class="sv"/, 'the reply is the panel his page draws in place');
  assert.equal(undoAt(drawn, 'p_a'), null, 'the panel his Undo is answered with has no Undo where the first one was');
  const html = await page(env, 'p_a');
  assert.equal(undoAt(html, 'p_a'), null, 'no Undo beside an answer an Undo put back');
  assert.match(html, /Your answer: worth a visit, /);
  // A fresh answer still has its Undo beside it.
  await say('-1');
  assert.equal(undoAt(await page(env, 'p_a'), 'p_a'), latestAt(raw, 'p_a'));
});

test('an answer on the ad that his Undo took back while the ad was out of its home was never said: the home\'s later No speaks for it', async () => {
  const { env, raw, say, undo } = await home();
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  const pair = Number(raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id);
  assert.equal((await click(env, `/same/${pair}`, { answer: 'same' })).status, 200);                       // the Site E ad into A
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:2', home: 'p_a' })).status, 200);   // Not this home: out again
  await say('1', 'p_b');                                                   // Yes on the Site E ad
  await say('-1', 'p_a');                                                  // No on A, after it
  await say('-1', 'p_b');                                                  // No on the ad in place of its Yes, by mistake...
  assert.equal((await undo(latestAt(raw, 'p_b'), 'p_b')).status, 200);    // ...undone: his Yes on the ad stands, as said then
  const last = String(raw.prepare(`SELECT MAX(id) AS id FROM actions WHERE kind = 'same'`).get()!.id);
  assert.equal((await click(env, `/same/${pair}`, { answer: 'undo', undoes: last })).status, 200);          // Undo of Not this home
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a');
  assert.equal(await counted(env, 'p_a'), 'p_a:-1', 'his No on A is newer than his last word on the ad: it speaks for it');
});
