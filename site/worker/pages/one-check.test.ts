// The one check: a tap on a home's page that this tab
// first loaded before its last switch, for the hunt it switched from, asks first, in place, once. The page
// still says, and every control names, the hunt the tap saves to; the question is for the
// one who switched and came Back. Pinned by the script's source (ASK_SWITCH); the server
// draws the words it needs (main's data-homes).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOM, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, session, type Made } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { ASK_SWITCH, TABS } from '../lib/html.ts';

type Env = Made['env'];
async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}

test('a tap on a page first loaded before this tab\'s switch, for the hunt it left, asks first', () => {
  assert.match(ASK_SWITCH, /sessionStorage\.getItem\('switched:'\+me\)/, 'this tab\'s switch');
  assert.match(ASK_SWITCH, /st\.t0<s\.at/, 'the history entry\'s first load, against the switch, both the device\'s clock');
  assert.match(ASK_SWITCH, /M\.dataset\.hunt===s\.from/, 'and the page is for the hunt it left');
  assert.match(ASK_SWITCH, /f\.matches\('form\[data-live\]'\)/);
  assert.match(ASK_SWITCH, /f\.closest\('section\.v'\)/, 'a tap in the panel: an answer, a step, a mark, a note, an Undo, a give-back');
  assert.match(ASK_SWITCH, /^\(\(\)=>\{const M=document\.querySelector\('main\[data-several\]\[data-homes\]'\)/, 'a home\'s page for two or more alone');
});

test('it catches the tap before LIVE', () => {
  assert.match(ASK_SWITCH, /document\.addEventListener\('submit',e=>\{[\s\S]*\},true\)\}\)\(\);$/, 'in the capture phase, before LIVE\'s listener');
  assert.match(ASK_SWITCH, /e\.preventDefault\(\);e\.stopImmediatePropagation\(\)/, 'LIVE never sees it, so it neither lights the button nor sends the tap');
});

test('the question names what was tapped', () => {
  assert.match(ASK_SWITCH, /lastIndexOf\(', for '\)/, 'its name without ", for …"');
  assert.match(ASK_SWITCH, /getAttribute\('aria-label'\)\|\|b\.textContent/, 'its name: its label, else its words');
  assert.match(ASK_SWITCH, /lit==='false'\?'Save “'\+n\+'” for '\+homes\+'\?'/, 'a toggle not lit');
  assert.match(ASK_SWITCH, /lit==='true'\?'Take back “'\+n\+'” for '\+homes\+'\?'/, 'a lit one, which the tap takes back');
  assert.match(ASK_SWITCH, /:n\+', for '\+homes\+'\?'/, 'any other control, its name');
  assert.match(ASK_SWITCH, /'You tapped “'\+s\.said\+'” after this page opened\. '/, 'the switch\'s own words (its data-said), never its button\'s, which hold its count');
  assert.match(ASK_SWITCH, /homes=M\.dataset\.homes/);
});

test('with three or more it names the hunt chosen', () => {
  assert.match(ASK_SWITCH, /two=!!document\.querySelector\('form\.switch\[action="\/switch"\]'\)/, 'two hunts: the rail\'s one button');
  assert.match(ASK_SWITCH, /'You switched to '\+\(s\.toFor==='you'\?'yours':s\.toName\|\|'another house hunt'\)\+' after this page opened\. '/, '"Lisa", or "yours"');
});

test('the question takes focus, and nothing goes into the live region', () => {
  assert.match(ASK_SWITCH, /q\.setAttribute\('role','group'\);q\.setAttribute\('aria-labelledby','switch-ask-q'\)/, 'one group, holding all of it, named by its question');
  assert.match(ASK_SWITCH, /p\.tabIndex=-1/);
  assert.match(ASK_SWITCH, /f\.after\(q\);p\.focus\(\)/, 'in place, under what was tapped; the question takes focus');
  assert.doesNotMatch(ASK_SWITCH, /aria-live|speak\(|role','status'|role','alert'/, 'the live region stays empty');
});

test('yes saves where the page says, puts focus back, and the page asks no more', () => {
  assert.match(ASK_SWITCH, /yes\.textContent='Yes, for '\+homes/);
  assert.match(ASK_SWITCH, /history\.replaceState\(Object\.assign\(\{\},history\.state,\{t0:Date\.now\(\)\}\),''\)/, 'the page counts as current, after a reload too');
  // A note sent from the keyboard has no submitter, and the form's first button is the draft's
  // Discard (type=button), which requestSubmit refuses; Safari before 16 has no requestSubmit at all.
  assert.match(ASK_SWITCH, /f\.querySelector\('button:not\(\[type=button\]\)'\)/, 'no submitter: the form\'s own send, never a button that sends nothing');
  assert.match(ASK_SWITCH, /if\(b&&b\.form===f\)b\.click\(\);else if\(f\.requestSubmit\)f\.requestSubmit\(\);else f\.submit\(\)/, 'the tap as it was, by its own button, in every browser');
  assert.doesNotMatch(ASK_SWITCH, /requestSubmit\(b\)/);
  assert.match(ASK_SWITCH, /if\(b\)b\.focus\(\{preventScroll:true\}\)/, 'focus back on the tapped control');
  assert.ok(ASK_SWITCH.indexOf('yes.className=\'btn\'') >= 0 && ASK_SWITCH.indexOf('two2.append(yes,go)') >= 0, 'first, and big');
});

test('see this home names the hunt chosen and moves focus there', () => {
  assert.match(ASK_SWITCH, /go\.textContent='See this home for '\+\(s\.toFor\|\|s\.toName\|\|'that house hunt'\)/, '"you", or "Mom & Dad", as the strip says it');
  assert.match(ASK_SWITCH, /const href=location\.pathname\+'\?c='\+encodeURIComponent\(s\.to\)/, 'the hunt chosen, in the address');
  assert.match(ASK_SWITCH, /sessionStorage\.setItem\('strip:focus',JSON\.stringify\(\{href,at:Date\.now\(\)\}\)\)/, 'focus on its panel\'s h2 there');
  assert.match(ASK_SWITCH, /location\.replace\(href\)/, 'this page only');
  assert.match(ASK_SWITCH, /ID\.test\(s\.to\|\|''\)/, 'a hunt\'s id, or nothing');
});

test('it never asks on a page first loaded after the switch', async () => {
  // Every page for two or more stamps its history entry's first load (TRAIL's t0), once, and keeps it: a page drawn
  // after the switch (a push, a link, the strip, a second tab's own) has a t0 later than it, and a second tab has no switched:.
  const { env } = await twoHunts();
  const page = await html(env, OWNER, '/p/p_1');
  assert.ok(page.includes('stamp=s=>sev&&!(s&&s.t0)?{t0:Date.now()}:{}'), 'TRAIL stamps t0 at the entry\'s first load, and never again');
  assert.match(ASK_SWITCH, /typeof st\.t0==='number'&&st\.t0<s\.at/, 'no t0, or a later one: no question');
});

test('a switch says whom it is toward, and the tab keeps it', async () => {
  // The words a question needs of the hunt chosen: its short name ("Yours", "Mom & Dad") and whom a page of it is
  // for ("you", "Mom & Dad"), on every switch form (the rail's for two hunts, the switch page's rows for more).
  const { env } = await twoHunts();
  assert.match(await html(env, OWNER, `/?c=${OWNER_HUNT}`), /<form method="post" action="\/switch" class="switch" data-said="Switch to Mom &amp; Dad" data-name="Mom &amp; Dad" data-for="Mom &amp; Dad">/);
  assert.match(await html(env, OWNER, '/?c=h_mom0000000'), /<form method="post" action="\/switch" class="switch" data-said="Switch to yours" data-name="Yours" data-for="you">/);
  assert.match(TABS, /toName:f\.dataset\.name\|\|'',toFor:f\.dataset\.for\|\|''/, 'kept with the switch');
});

test('the words are written as text, never as markup', () => {
  assert.doesNotMatch(ASK_SWITCH, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.match(ASK_SWITCH, /p\.textContent=said\+what/);
});

test('the server draws data-homes on a home\'s page for two or more, and not for one', async () => {
  const { env } = await twoHunts();
  assert.match(await html(env, OWNER, '/p/p_1'), /<main class="main"[^>]* data-homes="your homes"/);
  assert.match(await html(env, OWNER, '/p/p_1?c=h_mom0000000'), /<main class="main"[^>]* data-homes="Mom &amp; Dad’s homes"/);
  assert.doesNotMatch(await html(env, MOM, '/p/p_1'), /data-homes=/, 'someone in one hunt');
  assert.doesNotMatch(await html(env, OWNER, '/'), /<main[^>]* data-homes=/, 'a list redraws itself after a switch: no question there');
  assert.ok((await html(env, OWNER, '/p/p_1')).includes(ASK_SWITCH), 'the page runs it');
});
