// Your house hunts in Settings: for someone in two or more hunts, a row per hunt, and each hunt's own settings: its name, and whether it is for you or you
// help. A rename is told once to every other member in two or more hunts, with an OK, as the welcome is.
//
// twoHunts: the owner in their own hunt ("Lena&Tom", for them) and helping in Mom & Dad's (Mom and Dad,
// each in that one hunt alone). threeHunts adds Lisa's (Lisa for them, the owner helping) and Lisa helping
// in Mom & Dad's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, DAD, LISA, LISAS, MOM, MOMS, threeHunts, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, seedPerson, session, T0, type Made } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { cleanHuntName } from '../names.ts';
import { renameHunt } from './hunt-settings.ts';

type Env = Made['env'];
const PW = 'pw';   // the tests' SITE_PASSWORD (lib/testdb.ts)

async function page(env: Env, person: string, path: string): Promise<{ status: number; html: string }> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  return { status: res.status, html: await res.text() };
}
async function html(env: Env, person: string, path: string): Promise<string> {
  const r = await page(env, person, path);
  assert.equal(r.status, 200, `${path}, as ${person}`);
  return r.html;
}
async function send(env: Env, person: string, path: string, fields: Record<string, string>, live = false): Promise<Response> {
  return browse(env, path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields),
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const nameOf = (made: Made, hunt: string) => (made.raw.prepare(`SELECT name FROM hunts WHERE id = ?`).get(hunt) as { name: string }).name;
const knew = (made: Made, hunt: string, person: string) => (made.raw.prepare(`SELECT known_name AS k FROM members WHERE hunt_id = ? AND person_id = ?`).get(hunt, person) as { k: string | null }).k;
/** The rename's card on a page, its words. */
const cardOf = (h: string) => /<div class="hello"><p>([^<]*renamed[^<]*)<\/p>/.exec(h)?.[1]?.replace(/&amp;/g, '&') ?? null;

test('two hunts: Settings lists them, in one order, with whose they are', async () => {
  const { env } = await twoHunts();
  const settings = await html(env, OWNER, '/settings');
  const group = /<section id="your-hunts" class="group"><h2>Your house hunts<\/h2>[\s\S]*?<\/section>/.exec(settings)?.[0] ?? '';
  const rows = [...group.matchAll(/<a class="item" href="([^"]+)"><span class="txt">([^<]+)<small>([^<]+)<\/small><\/span>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(rows, [[`/settings/hunt/${OWNER_HUNT}`, 'Yours', 'For you. Just you.'], ['/settings/hunt/h_mom0000000', 'Mom &amp; Dad', 'You help. Mom, Dad and you.']]);
  const at = (s: string) => settings.indexOf(s);
  assert.ok(at('<h2>What you want</h2>') < at('<section id="your-hunts"') && at('<section id="your-hunts"') < at('<h2>The watcher</h2>'), 'after the hunt\'s own group, before The watcher');
});

test('one hunt: Settings lists no hunts', async () => {
  const { env } = await twoHunts();
  const settings = await html(env, MOM, '/settings');
  assert.doesNotMatch(settings, /your-hunts|Your house hunts|\/settings\/hunt\//);
});

test('a member renames the hunt', async () => {
  const made = await twoHunts();
  const { env } = made;
  const path = '/settings/hunt/h_mom0000000';
  const own = await html(env, OWNER, path);
  assert.match(own, /<h1[^>]*>Mom &amp; Dad<\/h1><p class="whose">You help\. Mom, Dad and you\.<\/p>/);
  assert.match(own, /<label for="hunt-name">Name, under 10 characters<\/label><input id="hunt-name" name="name" type="text"[^>]* value="Mom &amp; Dad"/);
  for (const [name, words] of [['', 'Give it a name.'], ['Mom and Dad', 'At most 9 characters.'], ['Lena&Tom', 'You are already in a house hunt called Lena&amp;Tom.'], [' lena&tom ', 'You are already in a house hunt called Lena&amp;Tom.']]) {
    const res = await send(env, OWNER, path, { do: 'name', name, hunt: MOMS });
    assert.equal(res.status, 400, name);
    const body = await res.text();
    assert.match(body, new RegExp(`<p class="bad" role="alert" id="hunt-name-said">${words.replace(/\./g, '\\.')}</p>`), name);
    assert.match(body, /<input id="hunt-name"[^>]* aria-describedby="hunt-name-said"/, `${name}: tied to its field`);
    assert.equal(nameOf(made, MOMS), 'Mom & Dad');
  }
  const res = await send(env, OWNER, path, { do: 'name', name: '  M  &  D ', hunt: MOMS });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `${path}?said=saved`);
  assert.equal(nameOf(made, MOMS), 'M & D');
  assert.equal(knew(made, MOMS, OWNER), 'M & D', 'whoever renames it knows its name');
  assert.match(await html(env, OWNER, `${path}?said=saved`), /<h1[^>]*>M &amp; D<\/h1><p class="whose">[^<]*<\/p><p class="saved">Saved\.<\/p>/, '#said is the page\'s only live region (ask-in-place.test.ts)');
  assert.match(await html(env, OWNER, '/settings'), /<a class="item" href="\/settings\/hunt\/h_mom0000000"><span class="txt">M &amp; D<small>/, 'the row');
});

test('a name can\'t pass for yours, or hold a full stop', async () => {
  const yours = '“Yours” is how the site says the house hunt that is for you. Choose another name.';
  for (const name of ['Yours', 'YOURS', 'ｙｏｕｒｓ', 'you', 'your', ' Your ']) assert.deepEqual(cleanHuntName(name), { refused: yours }, name);
  assert.deepEqual(cleanHuntName('x.io'), { refused: 'A name can’t have a full stop in it.' });
  assert.deepEqual(cleanHuntName('Youri'), { name: 'Youri' }, 'a name that only starts so');
  assert.deepEqual(cleanHuntName('Mom & Dad'), { name: 'Mom & Dad' });
  const made = await twoHunts();
  const res = await send(made.env, OWNER, '/settings/hunt/h_mom0000000', { do: 'name', name: 'Yours', hunt: MOMS });
  assert.equal(res.status, 400);
  assert.ok((await res.text()).includes(yours.replace(/“/g, '“')), 'here');
  const make = await send(made.env, OWNER, '/hunts', { do: 'make', name: 'x.io', role: 'help', password: PW });
  assert.equal(make.status, 400);
  assert.ok((await make.text()).includes('A name can’t have a full stop in it.'), 'and on the owner\'s /hunts');
});

test('the address names the hunt, and the form must agree', async () => {
  const made = await twoHunts();
  const res = await send(made.env, OWNER, '/settings/hunt/h_mom0000000', { do: 'name', name: 'Elsewhere', hunt: OWNER_HUNT });
  assert.equal(res.status, 403);
  assert.equal(nameOf(made, MOMS), 'Mom & Dad');
  assert.equal(nameOf(made, OWNER_HUNT), 'Lena&Tom');
  const none = await send(made.env, OWNER, '/settings/hunt/h_mom0000000', { do: 'for', for: 'me' });
  assert.equal(none.status, 403, 'a form that names no hunt either');
});

test('the two saves are told apart', async () => {
  const { env } = await twoHunts();
  const h = await html(env, OWNER, '/settings/hunt/h_mom0000000');
  assert.match(h, /<button class="btn">Save the name<\/button>/);
  assert.match(h, /<fieldset class="choices" aria-describedby="hunt-for-note"><legend>Is this house hunt for you, or are you helping\?<\/legend>/);
  assert.match(h, /<input type="radio" name="for" value="me"[^>]*>For me<\/label>[\s\S]*<input type="radio" name="for" value="help"[^>]* checked>I’m helping<\/label>/);
  assert.match(h, /<p class="note" id="hunt-for-note">With two house hunts for you, neither is “Yours” any more\.<\/p>\s*<button class="btn line">Save<\/button>/, 'the note before Save');
});

test('the others in two or more hunts are told once, with an OK', async () => {
  const made = await threeHunts();
  const { env } = made;
  assert.equal(await renameHunt(env, MOMS, DAD, 'M & D'), true);
  const words = 'Dad renamed this house hunt “M & D”. It was “Mom & Dad”.';
  const today = await html(env, OWNER, '/?c=h_mom0000000');
  assert.equal(cardOf(today), words);
  const head = /<header class="head hunted">[\s\S]*?<\/header>/.exec(today)?.[0] ?? '';
  assert.match(head, /<\/h1><div class="hello"><p>Dad renamed/, 'right after the h1');
  assert.ok(head.indexOf('<div class="hello"><p>Dad renamed') < head.indexOf('class="switch"'), 'before the switch (with three hunts, a link to the switch page)');
  assert.equal(cardOf(await html(env, OWNER, '/settings?c=h_mom0000000')), words, 'and on its Settings');
  assert.equal(cardOf(await html(env, LISA, '/?c=h_mom0000000')), words, 'Lisa, in two hunts');
  assert.equal(cardOf(await html(env, OWNER, `/?c=${OWNER_HUNT}`)), null, 'never on another hunt\'s pages');
  assert.equal(cardOf(await html(env, OWNER, '/all?c=h_mom0000000')), null, 'Today and Settings alone');
  for (const one of [DAD, MOM]) assert.equal(cardOf(await html(env, one, '/')), null, `${one}, in one hunt`);
  assert.match(today, /<form method="post" action="\/settings\/hunt\/h_mom0000000\/renamed" data-seen><input type="hidden" name="name" value="M &amp; D">/, 'OK names the name it showed');
});

test('OK puts it away on every device', async () => {
  const made = await threeHunts();
  const { env } = made;
  await renameHunt(env, MOMS, DAD, 'M & D');
  const live = await send(env, OWNER, '/settings/hunt/h_mom0000000/renamed', { name: 'M & D', back: '/', hunt: MOMS }, true);
  assert.equal(live.status, 204);
  assert.equal(cardOf(await html(env, OWNER, '/?c=h_mom0000000')), null);
  assert.equal(cardOf(await html(env, OWNER, '/settings?c=h_mom0000000')), null);
  const plain = await send(env, LISA, '/settings/hunt/h_mom0000000/renamed', { name: 'M & D', back: '/settings', hunt: MOMS });
  assert.equal(plain.status, 303);
  assert.equal(plain.headers.get('location'), '/settings?c=h_mom0000000', 'back to the page it was on, on its hunt');
  assert.equal(cardOf(await html(env, LISA, '/?c=h_mom0000000')), null);
  const odd = await send(env, LISA, '/settings/hunt/h_mom0000000/renamed', { name: 'M & D', back: 'https://elsewhere.example/', hunt: MOMS });
  assert.equal(odd.headers.get('location'), '/?c=h_mom0000000', 'a back that is no page of this site goes to Today');
});

test('a second rename before OK shows one card for the newest name', async () => {
  const made = await threeHunts();
  const { env } = made;
  await renameHunt(env, MOMS, DAD, 'M & D');
  await renameHunt(env, MOMS, MOM, 'MD');
  const today = await html(env, OWNER, '/?c=h_mom0000000');
  assert.equal(cardOf(today), 'Mom renamed this house hunt “MD”. It was “Mom & Dad”.');
  assert.equal(today.match(/<div class="hello"><p>[^<]*renamed/g)?.length, 1, 'one card');
  const stale = await send(env, OWNER, '/settings/hunt/h_mom0000000/renamed', { name: 'M & D', back: '/', hunt: MOMS }, true);
  assert.equal(stale.status, 204);
  assert.equal(knew(made, MOMS, OWNER), 'Mom & Dad', 'an OK for a name no longer its own writes nothing');
  assert.equal(cardOf(await html(env, OWNER, '/?c=h_mom0000000')), 'Mom renamed this house hunt “MD”. It was “Mom & Dad”.');
});

test('whoever renamed it, once out of the hunt, is not named', async () => {
  const made = await threeHunts();
  await renameHunt(made.env, MOMS, DAD, 'M & D');
  made.raw.prepare(`UPDATE members SET removed_at = ? WHERE hunt_id = ? AND person_id = ?`).run(T0, MOMS, DAD);
  assert.equal(cardOf(await html(made.env, OWNER, '/?c=h_mom0000000')), 'This house hunt was renamed “M & D”. It was “Mom & Dad”.');
});

test('someone added or welcomed after a rename is not told of it', async () => {
  const made = await twoHunts();
  const { env, raw } = made;
  await renameHunt(env, MOMS, DAD, 'M & D');
  // 0035's trigger: a member added later knows the hunt's name then.
  seedPerson(raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  add(raw, 'hunts', { id: LISAS, name: 'Lisa', made_by: OWNER, made_at: T0 });
  add(raw, 'members', { hunt_id: LISAS, person_id: LISA, for_them: 1, added_by: OWNER, joined: 10 });
  add(raw, 'members', { hunt_id: MOMS, person_id: LISA, for_them: 0, added_by: OWNER, joined: 11 });
  assert.equal(knew(made, MOMS, LISA), 'M & D');
  assert.equal(cardOf(await html(env, LISA, '/?c=h_mom0000000')), null);
  // The welcome's OK: whatever name they last knew, each of their hunts' names is known from then on.
  raw.prepare(`UPDATE members SET known_name = 'Old' WHERE hunt_id = ? AND person_id = ?`).run(MOMS, LISA);
  raw.prepare(`UPDATE people SET welcomed_at = NULL WHERE id = ?`).run(LISA);
  assert.equal((await send(env, LISA, '/welcome', { back: '/', hunt: MOMS }, true)).status, 204);
  assert.equal(knew(made, MOMS, LISA), 'M & D');
  assert.equal(cardOf(await html(env, LISA, '/?c=h_mom0000000')), null);
});

test('OK from a page drawn for someone else writes nothing, and for someone in one hunt it is 404', async () => {
  const made = await threeHunts();
  const { env } = made;
  await renameHunt(env, MOMS, DAD, 'M & D');
  const other = await send(env, OWNER, '/settings/hunt/h_mom0000000/renamed', { name: 'M & D', back: '/', hunt: MOMS, person: LISA }, true);
  assert.equal(other.status, 204);
  assert.equal(knew(made, MOMS, OWNER), 'Mom & Dad');
  assert.equal((await send(env, MOM, '/settings/hunt/h_mom0000000/renamed', { name: 'M & D', back: '/', hunt: MOMS }, true)).status, 404);
});

test('a member is for it or helps', async () => {
  const made = await threeHunts();
  const { env } = made;
  // Lisa helps in Mom & Dad's; not yet welcomed, Lisa reads the welcome there.
  made.raw.prepare(`UPDATE people SET welcomed_at = NULL WHERE id = ?`).run(LISA);
  assert.match(await html(env, LISA, '/?c=h_mom0000000'), /The homes here are found for Mom and Dad\./);
  const res = await send(env, LISA, '/settings/hunt/h_mom0000000', { do: 'for', for: 'me', hunt: MOMS });
  assert.equal(res.status, 303);
  assert.match(await html(env, LISA, '/?c=h_mom0000000'), /The homes here are found for you, Mom and Dad\./, 'the welcome\'s line follows');
  // Two hunts for Lisa now: neither is "Yours".
  const rows = [...(await html(env, LISA, '/settings')).matchAll(/href="\/settings\/hunt\/[^"]+"><span class="txt">([^<]+)<small>([^<]+)</g)].map((m) => `${m[1]}: ${m[2]}`);
  assert.deepEqual(rows, ['Lisa: For you. Lena and you.', 'Mom &amp; Dad: For you. Mom, Dad, Lena and you.']);
  await send(env, LISA, '/settings/hunt/h_mom0000000', { do: 'for', for: 'help', hunt: MOMS });
  assert.match(await html(env, LISA, '/settings'), /<span class="txt">Yours<small>For you\. Lena and you\.<\/small>/, 'one for them again: "Yours"');
});

test('anyone not in the hunt, and anyone in one hunt, gets no such page', async () => {
  const made = await threeHunts();
  const { env } = made;
  for (const [person, hunt] of [[LISA, OWNER_HUNT], [MOM, MOMS], [DAD, MOMS]] as const) {
    assert.equal((await page(env, person, `/settings/hunt/${hunt}`)).status, 404, `${person} GET ${hunt}`);
    assert.equal((await send(env, person, `/settings/hunt/${hunt}`, { do: 'name', name: 'Taken', hunt })).status, 404, `${person} POST ${hunt}`);
    assert.equal((await send(env, person, `/settings/hunt/${hunt}/renamed`, { name: 'Taken', hunt })).status, 404, `${person} OK ${hunt}`);
  }
  assert.equal(nameOf(made, OWNER_HUNT), 'Lena&Tom');
  assert.equal(nameOf(made, MOMS), 'Mom & Dad');
  assert.equal((await page(env, OWNER, '/settings/hunt/h_nobody0000')).status, 404, 'no such hunt');
});

test('the forms name their hunt', async () => {
  const { env } = await twoHunts();
  const h = await html(env, OWNER, '/settings/hunt/h_mom0000000');
  const forms = [...h.matchAll(/<form [^>]*action="(\/settings\/hunt\/[^"]+)"[^>]*>([\s\S]*?)<\/form>/g)];
  assert.equal(forms.length, 2);
  for (const f of forms) {
    assert.equal(f[1], '/settings/hunt/h_mom0000000');
    assert.match(f[2]!, /<input type="hidden" name="hunt" value="h_mom0000000">/);
  }
});

test('a save from a page drawn for someone else writes nothing', async () => {
  // A device two people share, signed in as the other since (`person`; people.ts hereOf): refused as a tap is.
  const made = await twoHunts();
  for (const fields of [{ do: 'name', name: 'Taken' }, { do: 'for', for: 'me' }]) {
    const res = await send(made.env, OWNER, '/settings/hunt/h_mom0000000', { ...fields, hunt: MOMS, person: MOM });
    assert.equal(res.status, 409, fields.do);
    assert.match(await res.text(), /<p class="bad" role="alert">Mom tapped this before you signed in\. Nothing was saved\.<\/p>/, fields.do);
  }
  assert.equal(nameOf(made, MOMS), 'Mom & Dad');
  assert.equal((made.raw.prepare(`SELECT for_them FROM members WHERE hunt_id = ? AND person_id = ?`).get(MOMS, OWNER) as { for_them: number }).for_them, 0);
});

test('a save\'s result is where the reader is', async () => {
  // At large text "Saved." sat under the tab bar and a refusal below the first screen, and
  // VoiceOver begins at the top of the page. Once loaded, the page takes focus to what it says; a refused field says so.
  const { env } = await twoHunts();
  const path = '/settings/hunt/h_mom0000000';
  const focus = /addEventListener\('load',\(\)=>\{const m=document\.querySelector\('main \[role=alert\],main p\.saved'\);if\(m\)\{m\.tabIndex=-1;m\.focus\(\)\}\}\);/;
  assert.doesNotMatch(await html(env, OWNER, path), focus, 'with nothing to say, focus stays where the browser puts it');
  assert.match(await html(env, OWNER, `${path}?said=saved`), focus);
  const res = await send(env, OWNER, path, { do: 'name', name: '', hunt: MOMS });
  const body = await res.text();
  assert.match(body, focus);
  assert.match(body, /<input id="hunt-name"[^>]* aria-invalid="true" aria-describedby="hunt-name-said">/);
});
