// A tap not applied says who changed what: the panel drawn again, its status line naming who changed the
// answer, the step or the mark while the page was open, that nothing was changed, and what to tap again for
// what the tap wanted. As data-say too, for the page's script to speak. And a page brought back after 30 minutes
// draws itself again before it takes a tap, pinned by the script's source.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER } from '../people.ts';
import { addReaction } from '../store.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
const HOUR = 3_600_000;
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** Mom and Dad in Mom & Dad's for themselves, the owner (Lena) helping; p_1, and Mom's answer on it when given. */
async function world(moms?: 1 | -1): Promise<Made & { momsAt: number }> {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'opportunity', 78, T0]]);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  const momsAt = Date.now() - HOUR;
  if (moms) assert.equal(await addReaction(made.env, { person: MOM, hunt: MOMS }, 'p_1', moms, null, null, momsAt, null, '/p/p_1', { shortlist: true }), true);
  return { ...made, momsAt };
}

const page = async (env: Env, person: string, path = '/p/p_1') => (await browse(env, path, { headers: { cookie: await session(env, person) } })).text();
/** A tap in Mom & Dad's: a plain form, or one from the page's script (`live`). */
async function tap(env: Env, person: string, action: string, fields: Record<string, string>, live = false): Promise<Response> {
  const headers: Record<string, string> = { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' };
  if (live) headers['x-live'] = '1';
  return browse(env, `/p/p_1/${action}`, { method: 'POST', redirect: 'manual', headers, body: new URLSearchParams({ home: 'p_1', hunt: MOMS, ...fields }) });
}
/** What a form of the panel names as standing (`was`), as `person`'s page draws it now. */
async function wasOn(env: Env, person: string, action: string): Promise<string> {
  const m = new RegExp(`action="/p/p_1/${action}"[^>]*><input type="hidden" name="home" value="p_1"><input type="hidden" name="was" value="(\\d*)">`).exec(await page(env, person));
  assert.ok(m, `${action}: the form names what stands`);
  return m![1]!;
}
/** The status line's told words and its data-say. */
const lineOf = (html: string) => {
  const m = /<div class="sv" data-say="([^"]*)"><span class="said"><span class="no">([^<]*)<\/span>/.exec(html);
  return m ? { say: m[1]!.replace(/&amp;/g, '&'), shown: m[2]!.replace(/&amp;/g, '&') } : null;
};
const scriptOf = (html: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;

/** One case of the table, both ways: from the page's script (x-stale, the panel drawn again with the
 *  line) and as a plain post (back to the page with said=old and want, which draws the line). */
async function both(setUp: () => Promise<{ env: Env; person: string; action: string; fields: Record<string, string>; want: string }>, words: string) {
  for (const live of [true, false]) {
    const { env, person, action, fields, want } = await setUp();
    const res = await tap(env, person, action, fields, live);
    if (live) {
      assert.equal(res.headers.get('x-stale'), '1', 'not applied');
      assert.deepEqual(lineOf(await res.text()), { say: words, shown: words }, 'live');
    } else {
      assert.equal(res.status, 303);
      const to = res.headers.get('location')!;
      assert.equal(to, `/p/p_1?said=old&want=${encodeURIComponent(want)}#decide-p_1`, 'the plain post says what the tap wanted');
      assert.deepEqual(lineOf(await page(env, person, to.split('#')[0])), { say: words, shown: words }, 'plain');
    }
  }
}

test('an answer now standing: who answered, and what the tap wanted', async () => {
  await both(async () => {
    const { env } = await world();
    const was = await wasOn(env, DAD, 'react');                                   // nothing stands on Dad's page
    await addReaction(env, { person: OWNER, hunt: MOMS }, 'p_1', 1, null, null, Date.now(), null, '/p/p_1', { shortlist: true });
    return { env, person: DAD, action: 'react', fields: { thumb: '-1', was }, want: 'answer:-1' };
  }, 'Lena answered while this page was open: “Worth a visit”. Nothing was changed. Tap again if you still want “Not for us”.');
});

test('an answer taken back: who took it back, and what the tap wanted', async () => {
  await both(async () => {
    const { env } = await world(-1);
    const was = await wasOn(env, DAD, 'react');                                   // Mom's "Not for us" on Dad's page
    assert.equal((await tap(env, MOM, 'react', { thumb: '0', was: await wasOn(env, MOM, 'react') })).status, 303);   // she takes hers back
    return { env, person: DAD, action: 'react', fields: { thumb: '1', was }, want: 'answer:1' };
  }, 'Mom took back “Not for us” while this page was open. Nothing was changed. Tap again if you still want “Worth a visit”.');
});

// "Tap again" is said only where tapping the same control again does what the tap wanted: a take-back only
// while your own answer stands, anything else only while it does not stand already. Otherwise tapping again would do the opposite: set "Not for us" over Lena's
// answer, or take a step or a mark back off.
test('a take-back wanted, the answer now someone else\'s: the line ends at "Nothing was changed."', async () => {
  await both(async () => {
    const { env } = await world();
    assert.equal((await tap(env, DAD, 'react', { thumb: '-1', was: await wasOn(env, DAD, 'react') })).status, 303);
    const was = await wasOn(env, DAD, 'react');                                   // Dad's own "Not for us", lit
    await addReaction(env, { person: OWNER, hunt: MOMS }, 'p_1', 1, null, null, Date.now(), null, '/p/p_1', { shortlist: true });
    return { env, person: DAD, action: 'react', fields: { thumb: '0', was }, want: 'answer:0' };
  }, 'Lena answered while this page was open: “Worth a visit”. Nothing was changed.');
});

test('a take-back wanted, your own answer standing again: tap again to take it back', async () => {
  await both(async () => {
    const { env } = await world();
    assert.equal((await tap(env, DAD, 'react', { thumb: '-1', was: await wasOn(env, DAD, 'react') })).status, 303);
    const was = await wasOn(env, DAD, 'react');                                   // Dad's own "Not for us", lit
    await new Promise((r) => setTimeout(r, 2));
    assert.equal((await tap(env, DAD, 'react', { thumb: '1', was })).status, 303);                                    // his other tab
    await new Promise((r) => setTimeout(r, 2));
    assert.equal((await tap(env, DAD, 'react', { thumb: '-1', was: await wasOn(env, DAD, 'react') })).status, 303);   // and back
    return { env, person: DAD, action: 'react', fields: { thumb: '0', was }, want: 'answer:0' };
  }, 'You answered while this page was open: “Not for us”. Nothing was changed. Tap again if you still want to take it back.');
});

test('an answer wanted that now stands, whoever\'s: no tap again', async () => {
  await both(async () => {
    const { env } = await world();
    const was = await wasOn(env, DAD, 'react');                                   // nothing stands on Dad's page
    await addReaction(env, { person: MOM, hunt: MOMS }, 'p_1', 1, null, null, Date.now(), null, '/p/p_1', { shortlist: true });
    return { env, person: DAD, action: 'react', fields: { thumb: '1', was }, want: 'answer:1' };
  }, 'Mom answered while this page was open: “Worth a visit”. Nothing was changed.');
});

test('a step wanted that now stands: no tap again', async () => {
  await both(async () => {
    const { env } = await world(1);                                               // Mom's "Worth a visit": Watching
    const was = await wasOn(env, MOM, 'status');
    assert.equal((await tap(env, DAD, 'status', { user_status: 'visiting', was: await wasOn(env, DAD, 'status') })).status, 303);
    return { env, person: MOM, action: 'status', fields: { user_status: 'visiting', was }, want: 'step:visiting' };
  }, 'Dad set “Visiting” while this page was open. Nothing was changed.');
});

test('a mark wanted that now stands: no tap again', async () => {
  await both(async () => {
    const { env } = await world();
    const was = await wasOn(env, MOM, 'mark/outdoor');
    assert.equal((await tap(env, DAD, 'mark/outdoor', { value: '1', was: await wasOn(env, DAD, 'mark/outdoor') })).status, 303);
    return { env, person: MOM, action: 'mark/outdoor', fields: { value: '1', was }, want: 'mark:outdoor:1' };
  }, 'Dad marked Outside as good while this page was open. Nothing was changed.');
});

test('a step: who set it, and the step the tap wanted', async () => {
  await both(async () => {
    const { env } = await world(1);                                               // Mom's "Worth a visit": Watching
    const was = await wasOn(env, MOM, 'status');
    assert.equal((await tap(env, DAD, 'status', { user_status: 'visiting', was: await wasOn(env, DAD, 'status') })).status, 303);
    return { env, person: MOM, action: 'status', fields: { user_status: 'offer', was }, want: 'step:offer' };
  }, 'Dad set “Visiting” while this page was open. Nothing was changed. Tap again if you still want “Offer made”.');
});

test('a mark: who marked which side how', async () => {
  await both(async () => {
    const { env } = await world();
    const was = await wasOn(env, MOM, 'mark/outdoor');
    assert.equal((await tap(env, DAD, 'mark/outdoor', { value: '1', was: await wasOn(env, DAD, 'mark/outdoor') })).status, 303);
    return { env, person: MOM, action: 'mark/outdoor', fields: { value: '-1', was }, want: 'mark:outdoor:-1' };
  }, 'Dad marked Outside as good while this page was open. Nothing was changed. Tap again if you still want it.');
});

test('you, in another tab, are "You"', async () => {
  const { env } = await world();
  const stale = await wasOn(env, DAD, 'react');
  assert.equal((await tap(env, DAD, 'react', { thumb: '1', was: await wasOn(env, DAD, 'react') })).status, 303);   // his other tab
  const res = await tap(env, DAD, 'react', { thumb: '-1', was: stale }, true);
  assert.equal(lineOf(await res.text())?.say, 'You answered while this page was open: “Worth a visit”. Nothing was changed. Tap again if you still want “Not for us”.');
});

test('a want outside the tap\'s own values is dropped: the line ends at "Nothing was changed."', async () => {
  const { env } = await world();
  await addReaction(env, { person: OWNER, hunt: MOMS }, 'p_1', 1, null, null, Date.now(), null, '/p/p_1', { shortlist: true });
  const answered = 'Lena answered while this page was open: “Worth a visit”. Nothing was changed.';
  for (const want of ['answer:7', 'answer:', 'answer']) assert.equal(lineOf(await page(env, DAD, `/p/p_1?said=old&want=${encodeURIComponent(want)}`))?.say, answered, want);
  // A side, a step or a kind the panel has none of says nothing it cannot know: what changed last, and no more.
  for (const want of ['mark:garden:1', 'step:moving', 'bid:1', '']) assert.equal(lineOf(await page(env, DAD, `/p/p_1?said=old&want=${encodeURIComponent(want)}`))?.say, answered, want);
  assert.equal(lineOf(await page(env, DAD, '/p/p_1?said=old'))?.say, answered, 'none');
});

test('the script speaks the stale line, adds no words of its own, and says a change off screen by its home', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD));
  // Spoken on the part only when it is of the tap's hunt (hp, ofHunt); else told for the page.
  assert.match(js, /if\(stale\)\{unnamed\(it\);if\(seen\(it\.part\)&&hp\)spoke\[it\.part\]='stale';else tell\(it,1\);/);
  assert.match(js, /speak\(sp==='stale'\?sv&&sv\.dataset\.say\|\|'Not saved: it had changed while the page was open\.':/);
  // Its home only for one's own tap: another's tap names no home.
  assert.match(js, /if\(stale\)speak\('A change'\+\(me&&it\.h\?' on '\+it\.h:''\)\+' was not saved: it had changed while the page was open\.'\)/);
});

test('the script redraws after 30 minutes away before it sends a tap', async () => {
  const { env } = await world();
  const html = await page(env, DAD);
  assert.match(html, /<main class="main" data-hunt="h_mom0000000" data-person="u_dad0000000" data-loaded="\d{13}">/);
  const js = scriptOf(html);
  assert.match(js, /function back\(\)\{if\(busy\|\|Date\.now\(\)-\(Number\(M&&M\.dataset\.loaded\)\|\|Date\.now\(\)\)<1800000\)return;/);
  assert.match(js, /busy=1;[^\n]*Promise\.all\(homes\.map\([^\n]*fresh\(/, 'the taps made meanwhile wait behind it');
  assert.match(js, /\.then\(\(\)=>\{busy=0;if\(!Q\.length&&!stuck\)swap\(\);pump\(\)\}\)/);
  assert.match(js, /addEventListener\('pageshow',e=>\{if\(e\.persisted\)back\(\)\}\)/);
  assert.match(js, /document\.addEventListener\('visibilitychange',\(\)=>\{if\(document\.visibilityState==='visible'\)back\(\)\}\)/);
});

test('the 30 minutes start again after a redraw', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD));
  assert.match(js, /function back\(\)\{[^\n]*if\(M\)M\.dataset\.loaded=String\(Date\.now\(\)\);/);
});
