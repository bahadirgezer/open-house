// The page script: one live region, #said, which speaks each message once; the question that opens in place; the
// person on every tap; and drafts kept for each person and hunt. What the script does in a browser
// is checked in a browser; here it is pinned by its source.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { browse, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER } from '../people.ts';
import { addReaction } from '../store.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
type Env = ReturnType<typeof testDb>['env'];

/** Mom and Dad in Mom & Dad's, the owner helping; Mom's "Worth a visit" on p_1, an hour ago. */
async function world() {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'opportunity', 78, T0], ['p_2', 'maybe', 60, T0]]);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  await addReaction(made.env, { person: MOM, hunt: MOMS }, 'p_1', 1, null, null, Date.now() - 3_600_000, null, '/p/p_1', { shortlist: true });
  return made;
}
const page = async (env: Env, person: string, path: string) => {
  const res = await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person) } });
  assert.equal(res.status, 200, `${person} ${path}`);
  return res.text();
};
const scriptOf = (html: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;

/** Signed-in pages, as Dad and as the owner (whose own pages are his alone). */
const PAGES: Array<[string, string]> = [
  [DAD, '/'], [DAD, '/p/p_1'], [DAD, '/all'], [DAD, '/all/map'], [DAD, '/taste'], [DAD, '/guidance'], [DAD, '/search'], [DAD, '/settings'],
  [DAD, '/notifications'], [DAD, '/judges'], [OWNER, '/'], [OWNER, '/hunts'], [OWNER, '/same'], [OWNER, '/health'], [OWNER, '/search'], [OWNER, '/search/where'], [OWNER, '/search/place/pl_ourtrain'], [OWNER, '/search/place/new'],
];
const SAID = '<p class="vh" role="status" id="said"></p>';

test('every signed-in page has one empty live region, first in main', async () => {
  const { env } = await world();
  for (const [person, path] of PAGES) {
    const html = await page(env, person, path);
    assert.match(html, /<main class="main"[^>]*><p class="vh" role="status" id="said"><\/p>/, `${path}, as ${person}`);
    assert.equal(html.split('id="said"').length - 1, 1, `${path}: one #said`);
  }
});

test('#said is the only live region', async () => {
  const { env } = await world();
  for (const [person, path] of PAGES) {
    const rest = (await page(env, person, path)).replace(SAID, '');
    assert.doesNotMatch(rest, /role="status"|role=status|aria-live/, `${path}, as ${person}`);
  }
  // Nor does any page's code make one: the markup, and the scripts that build elements.
  const LIVE = /role="status"|role=\\"status\\"|'role',\s*'status'|"role",\s*"status"|aria-live/g;
  const files = [
    ...readdirSync(new URL('./', import.meta.url)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => new URL(f, import.meta.url)),
    ...readdirSync(new URL('../map/', import.meta.url)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => new URL(`../map/${f}`, import.meta.url)),
    new URL('../lib/html.ts', import.meta.url),
  ];
  const found = files.flatMap((f) => [...readFileSync(f, 'utf8').replace(SAID, '').matchAll(LIVE)].map((m) => `${f.pathname.split('/worker/')[1]}: ${m[0]}`));
  assert.deepEqual(found, []);
});

test('the script opens the question for data-ask and sends nothing', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  // A tap on the lit answer of a form with data-ask opens its question, before anything is queued.
  const opens = js.indexOf(`if(f.dataset.ask&&b&&b.getAttribute('aria-pressed')==='true'){ask(f);return}`);
  assert.ok(opens > 0, 'the lit answer of a form with data-ask opens the question');
  assert.ok(opens < js.indexOf('Q.push(...back,'), 'and is never queued');
  // Opening it: shown, the live region emptied, focus on its sentence, and the question brought into
  // view clear of the tab bar (at the largest text it opened under the tab bar): as little as it takes,
  // or, taller than most of the screen (AX5), from its sentence down, so the sentence is seen first.
  assert.match(js, /function ask\(f\)\{const q=on\(f\.dataset\.ask\);if\(!q\)return;q\.hidden=false;keeps\(q\);speak\(''\);const s=q\.querySelector\('\[tabindex="-1"\]'\)\|\|q;s\.focus\(\{preventScroll:true\}\);seeq\(q\)\}/);
  assert.match(js, /function seeq\(q\)\{q\.scrollIntoView\(\{block:q\.offsetHeight>innerHeight\*\.75\?'start':'nearest'\}\)\}/);
  // Keep: a button to the reader (role), which hides it and puts focus back on the lit answer.
  assert.match(js, /function keeps\(r\)\{r\.querySelectorAll\('a\[data-keep\]'\)\.forEach\(a=>a\.setAttribute\('role','button'\)\)\}/);
  assert.match(js, /closest\('a\[data-keep\]'\);if\(!a\)return;e\.preventDefault\(\);const q=a\.closest\('\.ask'\);if\(!q\)return;q\.hidden=true;/);
  // A redraw while it is open opens it again, with focus on it.
  assert.match(js, /const asked=old\.querySelector\('\.ask:not\(\[hidden\]\)'\),aid=asked\?asked\.id:''/);
  assert.match(js, /if\(aid\)\{const q=on\(aid\);if\(q&&cur\.contains\(q\)\)\{q\.hidden=false;keeps\(q\);\(q\.querySelector\('\[tabindex="-1"\]'\)\|\|q\)\.focus\(\{preventScroll:true\}\);seeq\(q\)\}\}/);
  // From the floating bar: a tap on it is a tap on the panel's answer, and the question it opens
  // brings itself into view (not the answers, centred, which left it under the tab bar at large
  // text); and when the bar goes, focus goes to an answer, the lit one or the panel, never to <body>.
  assert.match(js, /\.ansbar button\[data-v\]'\),y=x&&twin\(form\(x\),x\);if\(!y\)return;e\.preventDefault\(\);y\.click\(\)\}\);/);
  assert.doesNotMatch(js, /scrollIntoView\(\{block:'center'\}\)/);
  assert.match(js, /const f=form\(b\),y=twin\(f,document\.activeElement\)\|\|\(f&&f\.querySelector\('button\[aria-pressed="true"\]'\)\)\|\|head\(f\);if\(y\)y\.focus\(\{preventScroll:true\}\)/);
  // The panel, or its h2 for someone in two or more hunts.
  assert.match(js, /const head=f=>\{const v=f&&f\.closest\('section\.v'\);return v&&\(v\.querySelector\(':scope>h2\.for'\)\|\|v\)\};/);
  // The panel takes focus where a redraw has no control left of the tap.
  assert.match(await page(env, DAD, '/p/p_1'), /<section class="v" [^>]*tabindex="-1"/);
});

test('a take-back from the question leaves focus on the answer it took back', async () => {
  // After "Take back Dad’s answer" the question is gone and no answer is
  // lit, and focus went to the whole panel while #said spoke the receipt. It goes to the answer that
  // was taken back, as every other receipt leaves focus on the answer tapped.
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  assert.match(js, /const tq=a0&&a0\.closest&&a0\.closest\('\.ask'\)\?old\.querySelector\('form\.ans button\[aria-pressed="true"\]'\):null,tv=tq\?tq\.dataset\.v:'';/);
  assert.match(js, /const l=cur\.querySelector\('form\.ans button\[aria-pressed="true"\]'\)\|\|\(tv\?cur\.querySelector\('form\.ans button\[data-v="'\+tv\+'"\]'\):null\),v0=/);
});

test('a queued tap takes data-ask off its form', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  assert.match(js, /if\(f\.dataset\.ask\)f\.removeAttribute\('data-ask'\);const id=uid\(\);body\.set\('tap',id\)/);
});

test('the script speaks data-say for a data-said form alone, a refusal, and Saved, through #said', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  // One place speaks: #said, emptied, then set 150 ms later, so the same words twice are said twice.
  assert.match(js, /document\.addEventListener\('say',e=>\{const s=document\.getElementById\('said'\);if\(!s\|\|!s\.classList\.contains\('vh'\)\)return;clearTimeout\(t\);s\.textContent='';const w=String\(e\.detail\|\|''\);if\(w\)t=setTimeout\(\(\)=>\{s\.textContent=w\},150\)\}\)/);
  assert.match(js, /const speak=w=>document\.dispatchEvent\(new CustomEvent\('say',\{detail:w\}\)\)/);
  // A stored tap: its receipt from the redrawn status line when its form is data-said, else Saved.
  assert.match(js, /spoke\[it\.part\]=it\.said\?'say':'saved'/);
  assert.match(js, /const sp=spoke\[id\]\|\|spoke\[old\.id\];delete spoke\[id\];delete spoke\[old\.id\];if\(sp\)\{const sv=cur\.querySelector\('\.sv\[data-say\]'\);speak\(sp==='stale'\?[^:]*:[^:]*:sp==='say'&&sv\?sv\.dataset\.say:'Saved'\)\}/);
  // A refusal's words; no connection; logged out. Never "Saving…".
  assert.match(js, /function refused\(it,why\)\{[^\n]*speak\(w\)/);
  assert.match(js, /speak\(sv&&sv\.dataset\.unsaved\|\|'Not saved: no connection\.'\)/);
  assert.match(js, /if\(!expired&&!doors\[it\.part\]\)speak\('Not saved: you are logged out\.'\)/);
  assert.doesNotMatch(js, /speak\('Saving/);
  // Where the status line carries the server's words, the script sets no state over them.
  assert.match(js, /!sv\.dataset\.say\)say\(sv,'saving','Saving…'\)/);
  assert.match(js, /!sv\.dataset\.say\)say\(sv,'saved','Saved'\)/);
  // The pages' own scripts speak through it too: Same home?'s stack, the search's map, Notifications.
  const own = [scriptOf(await page(env, OWNER, '/same')), scriptOf(await page(env, DAD, '/search')), scriptOf(await page(env, DAD, '/notifications'))];
  for (const s of own) assert.match(s, /dispatchEvent\(new CustomEvent\('say', ?\{ ?detail: ?/);
});

test('the script sends person with every tap', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  assert.match(js, /if\(mh&&!body\.has\('hunt'\)\)body\.set\('hunt',mh\.dataset\.hunt\);if\(ME\)body\.set\('person',ME\);/);
  // A post the browser sends itself gets it as a hidden field, as it gets the hunt.
  assert.match(js, /put\('hunt',m\.dataset\.hunt\);put\('person',m\.dataset\.person\)/);
});

test('every key the script stores starts with the person and the hunt', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  assert.match(js, /const M=document\.querySelector\('main'\),ME=M&&M\.dataset\.person\|\|'',P=ME\?ME\+':'\+\(M\.dataset\.hunt\|\|''\)\+':':''/);
  assert.doesNotMatch(js, /ls\('(?:draft:|off)/, 'no draft or line kept under a bare key');
  assert.match(js, /ls\(P\+'off'/);
  assert.match(js, /e\.key===P\+'off'/);
  // A draft is kept under its own form's hunt, the page's
  // when its form names none: still the person and a hunt first.
  assert.match(js, /const Pt=t=>\{const f=t&&t\.closest&&t\.closest\('form'\),h=f&&f\.querySelector\('input\[name=hunt\]'\);return ME\?ME\+':'\+\(h&&h\.value\|\|M&&M\.dataset\.hunt\|\|''\)\+':':''\};/);
  assert.match(js, /ls\(Pt\(t\)\+'draft:'/);
  // The guidance draft of an older version is looked for under the same start alone.
  assert.match(js, /r=q\.indexOf\(PT\+'draft:'\+m\[1\]\)===0\?q\.slice\(PT\.length\+6\+m\[1\]\.length\):''/);
  // The search's draft names them after its own word, by which every page clears another person's (CLEAR_DRAFTS): it may
  // hold a spot of one's own.
  assert.match(scriptOf(await page(env, DAD, '/search')), /function store\(\) \{ return 'search-draft:' \+ \(MAIN\.dataset\.person \|\| ''\) \+ ':' \+ \(MAIN\.dataset\.hunt \|\| ''\)/);
});

test('a tap refused for another person puts back no text', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  assert.match(js, /function refused\(it,why\)\{const other=!!it\.body\.get\('person'\)&&it\.body\.get\('person'\)!==ME;/);
  assert.match(js, /if\(other\)return;const v=it\.add\?it\.body\.get\(it\.t\):null;/);
});

test('a tap queued before someone else signed in is drawn nowhere as theirs, and its refusal names no home', async () => {
  // On a tablet two people share, Mom's note, queued before she signed out, was drawn into Dad's notes as his own, waiting, until it was refused; and its refusal named
  // the street of her page among his notices. It is still sent, to be refused, and the page says that
  // a change was not saved and whose it was, and nothing else of it: not its words, not its home.
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  assert.match(js, /const own=x=>!x\.body\.get\('person'\)\|\|x\.body\.get\('person'\)===ME;/);
  // Each carries its hunt (ofHunt): a tap is of a part here only for the part's hunt.
  assert.match(js, /const mine=Q\.filter\(x=>x\.part===p\.id&&own\(x\)&&ofHunt\(x,p\)\),held=later\.filter\(x=>x\.part===p\.id&&own\(x\)&&ofHunt\(x,p\)\);/, 'neither its note nor its button is drawn as waiting');
  assert.match(js, /function tellPage\(\)\{const offp=x=>own\(x\)&&!\(seen\(x\.part\)&&ofHunt\(x,on\(x\.part\)\)\),/, 'nor counted among the reader\'s changes not saved yet');
  assert.match(js, /function tell\(it,stale,why\)\{const me=own\(it\);if\(!me\|\|!seen\(it\.part\)\|\|!ofHunt\(it,on\(it\.part\)\)\)\{off\.push\(\{h:me\?it\.h\|\|'':'',/, 'its refusal is told for the page, and names no street');
});

test('the whole script still parses', async () => {
  const { env } = await world();
  for (const [person, path] of PAGES) {
    const js = scriptOf(await page(env, person, path));
    assert.doesNotThrow(() => new Function(js), `${path}, as ${person}`);
  }
});

test('a tapped control is found by its own form, among the forms of its part with the same address', async () => {
  // The question's Take back posts where the answers do (/p/<home>/react): what the script marks as
  // on its way, keeps in place and gives focus to is the control tapped, or none once it is gone.
  const { env } = await world();
  const js = scriptOf(await page(env, DAD, '/p/p_1'));
  assert.match(js, /const key=\(f,b\)=>\{const a=f\.getAttribute\('action'\),p=f\.closest\('\[data-part\]\[id\]'\)\|\|document;return \{a,j:Array\.prototype\.filter\.call\(p\.querySelectorAll\('form'\),g=>g\.getAttribute\('action'\)===a\)\.indexOf\(f\),/);
  assert.match(js, /if\(!k\.n\)return fs\[k\.j\|\|0\]\?pick\(fs\[k\.j\|\|0\]\):null;/, 'an unnamed control whose form is gone is none');
});

test('an Undo says its own receipt: beside your answer, and beside a take-back of someone else\'s', async () => {
  const { env } = await world();
  const tap = async (person: string, path: string, fields: Record<string, string>) => browse(env, path, { method: 'POST', redirect: 'manual',
    body: new URLSearchParams(fields), headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  await tap(DAD, '/p/p_2/react', { thumb: '1', home: 'p_2', hunt: MOMS });
  assert.match(await page(env, DAD, '/p/p_2'), /<form method="post" action="\/p\/p_2\/undo" data-live data-said data-sets="answer">/);
  await tap(DAD, '/p/p_1/react', { thumb: '0', over: MOM, home: 'p_1', hunt: MOMS });
  assert.match(await page(env, DAD, '/p/p_1'), /<form method="post" action="\/p\/p_1\/giveback" data-live data-said data-sets="answer">/);
});
