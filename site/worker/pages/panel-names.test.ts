// The panel for someone in two or more hunts:
// its header says whose and who answers there, every control's name ends with its hunt, the floating bar
// says it and gives way as text grows, and a receipt names both sides when the home is in both hunts.
//
// twoHunts: the owner in their own hunt and helping in Mom & Dad's. p_1 to p_3 are inside the owner's
// search; Mom & Dad's has none.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, session, type Made } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { addNote, addReaction } from '../store.ts';
import { BAR, LIVE } from '../lib/html.ts';

type Env = Made['env'];

async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
/** A tap as the page's script sends it, and its reply. */
async function tap(env: Env, person: string, path: string, fields: Record<string, string>): Promise<string> {
  const res = await browse(env, path, { method: 'POST', body: new URLSearchParams(fields), headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  assert.equal(res.status, 200, `${path}: ${res.status}`);
  return res.text();
}

/** The panel, the floating bar and the read bar of a home's page. */
const panelOf = (page: string, id = 'p_1') => /<section class="v"[\s\S]*?<\/section>/.exec(page.slice(page.indexOf(`id="decide-${id}"`) - 40))?.[0] ?? '';
const barOf = (page: string) => /<div class="ansbar"[\s\S]*?<\/div><\/div>/.exec(page)?.[0] ?? '';
const readOf = (page: string, id = 'p_1') => new RegExp(`<span class="acts" id="rd-${id}"[\\s\\S]*?</span>`).exec(page)?.[0] ?? '';
const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, '\'');
/** Each button's and each a.btn's accessible name: its aria-label, else its words. */
const namesOf = (part: string) => [...part.matchAll(/<(button|a)\b([^>]*)>([\s\S]*?)<\/\1>/g)]
  .filter((m) => m[1] === 'button' || /class="btn/.test(m[2]!))
  .map((m) => unesc(/aria-label="([^"]*)"/.exec(m[2]!)?.[1] ?? m[3]!.replace(/<[^>]+>/g, '').trim()));

/** The owner's answer on p_1 in their own hunt, just now; Mom's in Mom & Dad's, and the owner's note there. */
async function answered(made: Made): Promise<void> {
  const at = Date.now() - 60_000;
  await addReaction(made.env, { person: OWNER, hunt: OWNER_HUNT }, 'p_1', 1, null, null, at, null, '/p/p_1', { shortlist: true });
  await addReaction(made.env, { person: MOM, hunt: MOMS }, 'p_1', 1, null, null, at, null, '/p/p_1', { shortlist: true });
  await addNote(made.env, { person: OWNER, hunt: MOMS }, 'p_1', 'Ask about the roof.', at + 1, '/p/p_1');
}

test('the panel\'s header says whose, and who answers there', async () => {
  const { env } = await twoHunts();
  const own = await html(env, OWNER, '/p/p_1');
  assert.match(own, /<section class="v" [^>]*aria-labelledby="for-p_1"[^>]*>\s*<h2 class="for" id="for-p_1" tabindex="-1">For you<\/h2><p class="crew">Just you<\/p>/,
    'the h2 first, a direct child of the panel, and who answers there');
  assert.doesNotMatch(panelOf(own), /aria-label="Your answer"/, 'labelled by its h2');
  const theirs = await html(env, OWNER, '/p/p_1?c=h_mom0000000');
  assert.match(theirs, /<h2 class="for" id="for-p_1" tabindex="-1">For Mom &amp; Dad<\/h2><p class="crew">Mom, Dad and you<\/p>/);
});

test('every control in the panel and the bar ends with its hunt', async () => {
  const made = await twoHunts();
  await answered(made);
  for (const [path, hunt] of [['/p/p_1', 'you'], ['/p/p_1?c=h_mom0000000', 'Mom & Dad']] as const) {
    const page = await html(made.env, OWNER, path);
    const names = [...namesOf(panelOf(page)), ...namesOf(barOf(page)), ...namesOf(readOf(page))];
    assert.ok(names.length >= 20, `${path}: ${names.length} controls`);
    const wrong = names.filter((n) => !n.endsWith(`for ${hunt}`));
    assert.deepEqual(wrong, [], `${path}: every name ends with "for ${hunt}"`);
    for (const n of hunt === 'you' ? ['Not for me, for you', 'Worth a visit, for you', 'Undo, for you', 'Visiting, for you', 'Place: good, for you', 'Add note, for you']
      : ['Not for us, for Mom & Dad', 'Worth a visit, for Mom & Dad', 'Offer made, for Mom & Dad', 'Place: good, for Mom & Dad', 'Remove your note, for Mom & Dad',
        'Keep Mom’s answer, for Mom & Dad', 'Take back Mom’s answer, for Mom & Dad', 'Answer for Mom & Dad']) {
      assert.ok(names.includes(n), `${path}: "${n}" among ${JSON.stringify(names)}`);
    }
    assert.ok(names.some((n) => /^Mark as (un)?read, for /.test(n)), `${path}: Mark as unread names its hunt`);
  }
});

test('the note keeps its label, and says whose', async () => {
  const { env } = await twoHunts();
  const page = await html(env, OWNER, '/p/p_1?c=h_mom0000000');
  assert.match(page, /<label for="note-p_1">Notes[\s\S]*?<span class="vh"> For Mom &amp; Dad\.<\/span><\/label>/);
  assert.doesNotMatch(/<textarea[^>]*>/.exec(page)![0], /aria-label/);
});

test('only a lit answer has a description', async () => {
  const made = await twoHunts();
  await answered(made);
  const page = await html(made.env, OWNER, '/p/p_1?c=h_mom0000000');
  const described = [...`${panelOf(page)}${barOf(page)}${readOf(page)}`.matchAll(/<[a-z]+\b[^>]*aria-describedby="([^"]*)"[^>]*>/g)];
  assert.ok(described.length >= 1, 'Mom\'s lit answer says who gave it');
  for (const d of described) {
    assert.equal(d[1], 'by-p_1');
    assert.match(d[0], /aria-pressed="true"/, 'on the lit answer alone');
  }
});

test('a receipt names both sides', async () => {
  // The owner's "Not for me" on their own panel, the home on Mom & Dad's shortlist.
  const made = await twoHunts();
  const { env } = made;
  await addReaction(env, { person: MOM, hunt: MOMS }, 'p_1', 1, null, null, Date.now() - 60_000, null, '/p/p_1', { shortlist: true });
  const off = await tap(env, OWNER, '/p/p_1/react', { thumb: '-1', home: 'p_1', hunt: OWNER_HUNT, was: '' });
  assert.match(off, /<span class="said"><span>Off your list<\/span><span>Still on Mom &amp; Dad’s shortlist\.<\/span>/, 'in the status line');
  assert.match(off, /data-say="Off your list\. Still on Mom &amp; Dad’s shortlist\."/, 'and in what the page\'s script says');
  // Worth a visit on Mom & Dad's panel; the owner's own hunt has the home, not on its shortlist.
  const on = await tap(env, OWNER, '/p/p_2/react', { thumb: '1', home: 'p_2', hunt: MOMS, was: '' });
  assert.match(on, /<span class="said"><span>On Mom &amp; Dad’s shortlist<\/span><span>Nothing changed on yours\.<\/span>/);
  assert.match(on, /data-say="On Mom &amp; Dad’s shortlist\. Nothing changed on yours\./);
});

test('a home opened over Today and over All homes has the header too', async () => {
  const { env } = await twoHunts();
  for (const path of ['/?p=p_1', '/all?p=p_1']) {
    assert.match(await html(env, OWNER, path), /<h2 class="for" id="for-p_1" tabindex="-1">For you<\/h2><p class="crew">Just you<\/p>/, path);
  }
});

test('the bar gives way in three stages, and only steps down', async () => {
  const { env } = await twoHunts();
  const bar = barOf(await html(env, OWNER, '/p/p_1?c=h_mom0000000'));
  assert.match(bar, /^<div class="ansbar" role="group" aria-label="Your answer, for Mom &amp; Dad" hidden>/);
  assert.match(bar, /<p class="bfor" aria-hidden="true">For Mom &amp; Dad<\/p>/, 'the bar\'s words, which the group and its buttons already say');
  assert.match(bar, /<button type="button" class="one" data-one>Answer for Mom &amp; Dad<\/button>/, 'its one button, for the first stage');
  // How BAR chooses, pinned by its source: the stages in their order, judged against a quarter of a
  // 100svh probe, watched as text grows; the stages only added; focus to the inline twin; scroll-padding.
  const stages = /const STAGES=\['bar-one','no-stick','no-bar'\]/.exec(BAR);
  assert.ok(stages, 'the three classes, in order');
  assert.match(BAR, /height:100svh/, 'a probe of the small viewport, which Safari\'s toolbars do not move');
  assert.match(BAR, /new ResizeObserver\([^)]*\)/);
  for (const watched of ['form.ans', 'h2.for', 'nav.tabs']) assert.ok(BAR.includes(`'${watched}'`), `the ResizeObserver watches ${watched}`);
  assert.doesNotMatch(BAR, /classList\.(remove|toggle)\(STAGES|classList\.remove\('(bar-one|no-stick|no-bar)'/, 'a stage is never taken back before the next load');
  assert.match(BAR, /scrollPaddingTop/);
  assert.match(BAR, /scrollPaddingBottom/);
  assert.match(BAR, /twin\(form\(a\),a\)/, 'a control a stage hides gives focus to its inline twin');
});

test('a redraw focuses the h2', async () => {
  assert.match(LIVE, /querySelector\(':scope>h2\.for'\)/, 'LIVE\'s swap, where it focused the panel');
  assert.match(BAR, /querySelector\(':scope>h2\.for'\)/, 'BAR\'s show, where it focused the panel');
});

test('someone in one hunt: the panel names no hunt', async () => {
  const made = await twoHunts();
  const page = await html(made.env, MOM, '/p/p_1');
  assert.doesNotMatch(page, /<h2 class="for"/);
  assert.match(page, /<section class="v" [^>]*aria-label="Your answer"/);
  const names = [...namesOf(panelOf(page)), ...namesOf(barOf(page))];
  assert.ok(names.includes('Not for us') && names.includes('Worth a visit') && names.includes('Place: good'), JSON.stringify(names));
  assert.ok(names.every((n) => !/, for /.test(n)), 'no control names a hunt');
  assert.match(barOf(page), /^<div class="ansbar" role="group" aria-label="Your answer" hidden><div class="ans">/, 'nor does the bar');
  const reply = await tap(made.env, MOM, '/p/p_1/react', { thumb: '1', home: 'p_1', hunt: MOMS, was: '' });
  assert.match(reply, /<span class="said"><span>On your shortlist<\/span><span>Dad and Lena see your answer\.<\/span>/, 'nor the receipt');
  assert.doesNotMatch(reply, /Nothing changed|Still on/);
  // BAR's stages are for two or more: their code returns at once without main[data-several].
  assert.match(BAR, /\(\(\)=>\{if\(!document\.querySelector\('main\[data-several\]'\)\|\|!window\.ResizeObserver\)return;const STAGES=/);
});
