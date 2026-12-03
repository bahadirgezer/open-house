// House hunts and people: the owner's page of every hunt,
// with its search, how the runs judge its homes and its people, the forms that make a hunt and add someone to one,
// and everyone on the site, with their address, a sign-out and a removal. The owner's alone: anyone else is
// answered as an address nothing lives at is (lib/html.ts noSuchPage). Plain forms, posted to
// /hunts, with no script of their own; each carries `do`, and the hunt and the person it is about
// as `hunt` and `member`, never `person`, which every tap carries for who tapped.

import type { Env } from '../env.ts';
import { addMember, huntsAndPeople, leaveHunt, makeHunt, passwordRefusal, removePerson, setEmail, type HuntRow, type PersonRow } from '../admin.ts';
import { logout, signOutEverywhere } from '../auth.ts';
import { CHEVRON_LEFT, count, dayMonth, esc, noSuchPage, page, seeOther, text } from '../lib/html.ts';
import { cleanNumbers, paceOf, placesWords, saveNumbers, type Pace } from '../numbers.ts';
import { cleanShare, saveShare, SHARES } from '../push-line.ts';
import { OWNER_HUNT, type Who } from '../people.ts';
import { isYours, possessive } from '../crew.ts';
import { railState } from './settings.ts';

const BACK = `<a class="back phone" href="/settings">${CHEVRON_LEFT}Settings</a>`;
const LEAD = 'Only you see this page. Adding someone sends nothing: send them a link to a home, and they sign in with a code from their email.';
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The choices of who the owner is in a hunt he makes, in the order the form offers them. */
const ROLES = [['help', 'Help with it'], ['for-me', 'It’s for you'], ['out', 'Not in it']] as const;
// Each choice is a label 2.75rem tall at any text size, in rem, and wraps.
/** A fieldset of choices, here and on a hunt's own settings (pages/hunt-settings.ts). */
export const CHOICES = `.choices{display:flex;flex-wrap:wrap;gap:0 1.125rem;border:0;margin:0;padding:0;min-width:0}
.choices legend{padding:0;margin:0 0 .25rem;width:100%}
.choices label,.entry .check{display:flex;align-items:center;gap:.5rem;min-height:2.75rem}
.choices input[type=radio]{flex:none;width:1.1em;height:1.1em;margin:0;accent-color:var(--blue)}`;
const CSS = `${CHOICES}
.group h2.part{font-size:1.0625rem;color:inherit;margin:.875rem 0 0}
.group h3{font-size:.9375rem;margin:0}
.entry a.link{display:inline-flex;align-items:center;justify-self:start;min-height:2.75rem}
.entry .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(9rem,100%),1fr));gap:.5rem .75rem}
.entry .two label{display:grid;gap:.25rem;font-size:.875rem;color:var(--soft)}
.entry .two input{color:var(--ink);font-size:1rem}
.entry details summary{min-height:2.75rem;display:flex;align-items:center;color:var(--blue);cursor:pointer}
.entry .cmd{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:.25rem 0 .75rem}
.entry .cmd code{flex:1 1 min(14rem,100%);min-width:0;padding:.625rem .75rem;border-radius:.625rem;background:var(--wash);font-size:.8125rem;overflow-wrap:anywhere}`;

/** A refused write: its words, above the form it came from (`at`, or the top of the page for a
 *  button), and what was typed there, which the form shows again. Never the password. */
interface Said { at: string; words: string; typed: Record<string, string> }

const hidden = (fields: Record<string, string>) =>
  Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('');
const radio = (name: string, value: string, label: string, on: boolean) =>
  `<label><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}>${esc(label)}</label>`;
const password = (id: string, label: string) =>
  `<label for="${id}">${esc(label)}</label><input id="${id}" name="password" type="password" autocomplete="current-password" required>`;

/** "With a second person in it…", for a hunt of one member that has answers. */
function againWords(answered: number | null): string {
  if (!answered) return '';
  const homes = answered === 1 ? 'its 1 answered home' : `its ${count(answered)} answered homes`;
  return `<p>With a second person in it, the judges read who gave each answer, so ${homes} will be judged again.</p>`;
}

/** A hunt's search in a line: its places, "Near Station within 6 km, then Centre", or that the runs skip it. */
const placesLine = (h: HuntRow) => (h.places.length ? `Near ${placesWords(h.places)}` : 'No places yet: the runs skip this hunt until its search has one');

/** The hunt that takes what the others leave of each run: the owner's own, while there is another. Every other hunt's share
 *  is set beside it. */
const restHunt = (who: Who, hunts: { id: string }[]): string | null => (hunts.length > 1 ? hunts.find((h) => isYours(who, h.id))?.id ?? null : null);

const command = (words: string) => `<div class="cmd"><code>${esc(words)}</code><button type="button" class="btn line" data-copy hidden>Copy</button></div>`;
const STATE: Record<Pace['catchUp'], string> = { none: '', running: ' One is running now.', done: ' The last one is done.' };

/** How the runs judge a hunt's homes: which ones first, its share of each run, and the one-off runs the owner arms in
 *  Claude, its first sweep while no home of it is judged, a catch-up after. A hunt with no place is judged by none. */
function runsPart(h: HuntRow, who: Who, rest: string | null, pace: Pace, said: (at: string) => string, typed: (at: string, key: string, fallback?: string) => string): string {
  const at = `numbers:${h.id}`, n = h.numbers, member = who.hunts.some((m) => m.hunt === h.id);
  const field = (key: string, label: string, value: string, unit = 'numeric') => `<label>${esc(label)}<input name="${key}" type="text" inputmode="${unit}" autocomplete="off" spellcheck="false" maxlength="24" value="${esc(typed(at, key, value))}"></label>`;
  const share = rest === h.id ? `<small>${n.share}% of each run: what the others leave.</small>` : '';
  // What a hunt the owner is in pushes is on Notifications, where their own pushes are.
  const chosen = typed(at, 'push_share', String(n.pushShare));
  const pushes = member ? '' : `<label>Pushes<select name="push_share">${SHARES.map((s) => `<option value="${s}"${String(s) === chosen ? ' selected' : ''}>${s === 100 ? 'Every opportunity' : `The best ${s}%`}</option>`).join('')}</select></label>`;
  const form = `<form class="entry" method="post" action="/hunts">${hidden({ do: 'numbers', hunt: h.id })}<h3>${esc(`How the runs judge ${possessive(h.name)} homes`)}</h3>${said(at)}
<div class="two">${field('price_centre', 'Middle price, €', count(n.priceCentre))}${field('price_per_km', '1 km counts as, €', count(n.pricePerKm))}${rest === h.id ? '' : field('share', 'Share of each run', `${n.share}%`)}${pushes}</div>
<small>${esc(h.places.length ? `New homes first, then those nearest ${h.places[0]!.name} and the middle price.` : 'New homes first, then those nearest the first place and the middle price.')}</small>${share}
<button class="btn line">Save</button></form>`;
  if (!h.places.length) return form;
  const judge = command(`house start --hunt ${h.id} --budget 300 --finals 60`);
  const runs = h.judged ? `<details><summary>A catch-up run</summary><small>Judges what waits at once, in place of the next runs. Arm it in Claude as a one-off.${STATE[pace.catchUp]}</small>${judge}</details>`
    : `<details open><summary>The first sweep</summary><small>None of ${esc(possessive(h.name))} homes is judged yet. Two one-off runs you arm in Claude. First collect the homes:${STATE[pace.catchUp]}</small>${
      command(`house start --collect --hunt ${h.id} --budget 0 --finals 0 --max-details 1000`)}<small>When it is done, judge them:</small>${judge}</details>`;
  return `${form}<div class="entry">${runs}</div>`;
}

function huntSection(h: HuntRow, who: Who, runs: string, said: (at: string) => string, typed: (at: string, key: string, fallback?: string) => string): string {
  const at = `add:${h.id}`;
  const people = h.members.map((m) => {
    // The owner never leaves his own hunt (admin.ts leaveHunt), so it offers him no button there.
    const leave = h.id === OWNER_HUNT && m.person === who.person.id ? ''
      : `<form method="post" action="/hunts">${hidden({ do: 'leave', hunt: h.id, member: m.person })}<button class="btn line">${esc(`Remove ${m.name} from ${h.name}`)}</button></form>`;
    return `<div class="entry"><span>${esc([m.name, m.email, m.forThem ? 'for them' : 'helping'].filter(Boolean).join(', '))}</span>${leave}</div>`;
  }).join('');
  // Whoever is added to a hunt made for others is most likely one of the people it is for;
  // whoever is added to a hunt for the owner, someone helping.
  const forOwner = h.members.some((m) => m.person === who.person.id && m.forThem);
  const role = typed(at, 'role', forOwner ? 'help' : 'them');
  const pushes = typed(at, 'pushes', 'on') === 'on';
  return `<section class="group" id="${esc(h.id)}"><h2>${esc(h.name)}</h2>
<div class="entry"><small>${esc(`Made ${dayMonth(h.madeAt)}. ${placesLine(h)}.`)}</small><a class="link" href="/search?hunt=${encodeURIComponent(h.id)}">Its search ›</a></div>
${people || '<div class="entry"><small>Nobody is in it yet.</small></div>'}
<form class="entry" method="post" action="/hunts">${hidden({ do: 'add', hunt: h.id })}<h3>${esc(`Add someone to ${h.name}`)}</h3>${said(at)}
<label for="email-${esc(h.id)}">Their email</label><input id="email-${esc(h.id)}" name="email" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="254" value="${esc(typed(at, 'email'))}" required>
<label for="name-${esc(h.id)}">The name the others see</label><input id="name-${esc(h.id)}" name="name" type="text" autocomplete="off" value="${esc(typed(at, 'name'))}" required><small>As they’re called at home: Mom</small>
<fieldset class="choices"><legend>Is this house hunt for them, or are they helping?</legend>${radio('role', 'them', 'For them', role === 'them')}${radio('role', 'help', 'Helping', role !== 'them')}</fieldset>
<label class="check"><input type="checkbox" name="pushes" value="on"${pushes ? ' checked' : ''}>Pushes for this house hunt</label>
${againWords(h.answered)}${password(`pw-add-${esc(h.id)}`, `Your password, to add someone to ${h.name}`)}
<button class="btn">Add</button></form>
${runs}</section>`;
}

function makeSection(said: (at: string) => string, typed: (at: string, key: string, fallback?: string) => string): string {
  const role = typed('make', 'role', 'help');
  return `<section class="group" id="make"><h2>Make a house hunt</h2>
<form class="entry" method="post" action="/hunts">${hidden({ do: 'make' })}${said('make')}
<label for="make-name">Its name, under 10 characters</label><input id="make-name" name="name" type="text" autocomplete="off" value="${esc(typed('make', 'name'))}" required><small>After its people: Mom &amp; Dad</small>
<fieldset class="choices"><legend>You</legend>${ROLES.map(([value, label]) => radio('role', value, label, role === value || (value === 'help' && !ROLES.some(([v]) => v === role)))).join('')}</fieldset>
${password('make-password', 'Your password, to make a house hunt')}
<button class="btn">Make it</button></form></section>`;
}

function personSection(p: PersonRow, said: (at: string) => string, typed: (at: string, key: string, fallback?: string) => string): string {
  const at = `email:${p.id}`;
  const signOut = p.removed ? ''
    : `<form method="post" action="/hunts">${hidden({ do: 'sign-out', member: p.id })}<button class="item out"><span class="txt">${esc(`Sign out ${p.name} everywhere`)}<small>Ends every sign-in of theirs, on every device.</small></span></button></form>`;
  const remove = p.owner || p.removed ? ''
    : `<form method="post" action="/hunts">${hidden({ do: 'remove', member: p.id })}<button class="item out"><span class="txt">${esc(`Remove ${p.name} from the site`)}<small>Out of every house hunt, and signed out. Their address stays theirs.</small></span></button></form>`;
  return `<section class="group person" id="${esc(p.id)}"><h2>${esc(p.name)}</h2>${p.removed ? '<div class="entry"><small>Removed from the site.</small></div>' : ''}
<form class="entry" method="post" action="/hunts">${hidden({ do: 'email', member: p.id })}${said(at)}
<label for="address-${esc(p.id)}">${esc(`${p.name}’s email`)}</label><input id="address-${esc(p.id)}" name="email" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="254" value="${esc(typed(at, 'email', p.email ?? ''))}" required>
${password(`pw-email-${esc(p.id)}`, `Your password, to change ${p.name}’s email`)}
<button class="btn line">${esc(`Save ${p.name}’s email`)}</button></form>${signOut}${remove}</section>`;
}

/** The page, with what a refused write left on it. */
async function draw(env: Env, who: Who, now: number, said: Said | null = null, status = 200): Promise<Response> {
  const [{ hunts, people }, rail] = await Promise.all([huntsAndPeople(env), railState(env, who, now)]);
  const paces = await paceOf(env, hunts.map((h) => h.id), now), rest = restHunt(who, hunts);
  const words = (at: string) => (said?.at === at ? `<p class="bad" role="alert">${esc(said.words)}</p>` : '');
  const typed = (at: string, key: string, fallback = '') => (said?.at === at ? said.typed[key] ?? '' : fallback);
  // A refusal whose form is not on the page (a button's, or a hunt or person the site does not hold) is said at the top.
  const drawn = new Set(['make', ...hunts.flatMap((h) => [`add:${h.id}`, `numbers:${h.id}`]), ...people.map((p) => `email:${p.id}`)]);
  const top = said && !drawn.has(said.at) ? `<p class="bad" role="alert">${esc(said.words)}</p>` : '';
  const body = `<div class="page">${BACK}<h1 class="title">House hunts and people</h1><p class="lead">${esc(LEAD)}</p>${top}</div>
${hunts.map((h) => huntSection(h, who, runsPart(h, who, rest, paces.get(h.id)!, words, typed), words, typed)).join('\n')}
${makeSection(words, typed)}
<div class="group"><h2 class="part">People</h2></div>
${people.map((p) => personSection(p, words, typed)).join('\n')}`;
  return page('House hunts and people', body, status, true, { active: 'hunts', rail, css: CSS });   // Admin's row in the rail; the Settings tab on a phone
}

/** What each write needs named: the hunt, the person, or both. */
const NAMES: Record<string, Array<'hunt' | 'member'>> = { make: [], add: ['hunt'], numbers: ['hunt'], leave: ['hunt', 'member'], email: ['member'], 'sign-out': ['member'], remove: ['member'] };

/** /hunts: the page (GET) and its writes (POST). A done write answers 303 to the hunt or person it was
 *  about; a refused one draws the page again with its words, keeps what was typed but the password,
 *  answers 400 and changes nothing. Making a hunt, adding someone and an address ask for the owner's
 *  password; a sign-out, taking someone out of a hunt and a removal do not. */
export async function huntsPage(request: Request, env: Env, who: Who, now: number): Promise<Response> {
  if (!who.person.owner) return noSuchPage();
  if (request.method === 'GET') return draw(env, who, now);
  if (request.method !== 'POST') return text('method not allowed', 405);
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const field = (key: string) => { const v = form.get(key); return typeof v === 'string' ? v : ''; };
  const what = field('do');
  const named = { hunt: field('hunt'), member: field('member') };
  const needs = Object.hasOwn(NAMES, what) ? NAMES[what] : undefined;   // never a name Object.prototype holds
  if (!needs || !needs.every((k) => ID.test(named[k]))) return text('unknown write, house hunt or person', 400);
  const { hunt, member } = named;
  const owner = who.person.id;
  const refused = (at: string, words: string, typed: Record<string, string> = {}) => draw(env, who, now, { at, words, typed }, 400);
  const unconfirmed = () => passwordRefusal(request, env, who, field('password'), now);

  if (what === 'make') {
    const typed = { name: field('name'), role: field('role') };
    const no = await unconfirmed();
    if (no) return refused('make', no, typed);
    const role = typed.role === 'for-me' || typed.role === 'out' ? typed.role : 'help';
    const made = await makeHunt(env, owner, typed.name, role, now);
    return typeof made === 'string' ? refused('make', made, typed) : seeOther(`/hunts#${made.hunt}`);
  }
  if (what === 'add') {
    const typed = { email: field('email'), name: field('name'), role: field('role'), pushes: field('pushes') };
    const no = await unconfirmed();
    if (no) return refused(`add:${hunt}`, no, typed);
    const added = await addMember(env, owner, hunt, { email: typed.email, name: typed.name, forThem: typed.role === 'them', pushes: typed.pushes === 'on' }, now);
    return added === 'added' ? seeOther(`/hunts#${hunt}`) : refused(`add:${hunt}`, added, typed);
  }
  if (what === 'numbers') {
    const at = `numbers:${hunt}`, typed = Object.fromEntries(['price_centre', 'price_per_km', 'share', 'push_share'].filter((k) => form.has(k)).map((k) => [k, field(k)]));
    const { hunts } = await huntsAndPeople(env);
    if (!hunts.some((h) => h.id === hunt)) return refused('top', `There is no house hunt ${hunt}.`);
    const rest = restHunt(who, hunts), n = cleanNumbers(form), pushes = form.has('push_share') ? cleanShare(form.get('push_share')) : null;
    if (typeof n === 'string') return refused(at, n, typed);
    // The share of a page drawn before a hunt came or went may be the rest's now, which no form sets.
    if (n.share !== null && rest === hunt) return refused(at, 'This hunt takes what the others leave now: open the page again.');
    const saved = await saveNumbers(env, hunt, n, rest);
    if (saved !== 'saved') return refused(at, saved, typed);
    if (pushes !== null) await saveShare(env, hunt, pushes, now);
    return seeOther(`/hunts#${hunt}`);
  }
  if (what === 'email') {
    const typed = { email: field('email') };
    const no = await unconfirmed();
    if (no) return refused(`email:${member}`, no, typed);
    const saved = await setEmail(env, member, typed.email, now);
    return saved === 'saved' ? seeOther(`/hunts#${member}`) : refused(`email:${member}`, saved, typed);
  }
  if (what === 'leave') {
    const left = await leaveHunt(env, hunt, member, now);
    return left === 'left' ? seeOther(`/hunts#${hunt}`) : refused('top', left);
  }
  if (what === 'remove') {
    const gone = await removePerson(env, owner, member, now);
    return gone === 'removed' ? seeOther(`/hunts#${member}`) : refused('top', gone);
  }
  // Sign out everywhere: his own ends this device's sign-in too, as Settings' does.
  await signOutEverywhere(env, member, now);
  return member === owner ? logout() : seeOther(`/hunts#${member}`);
}
