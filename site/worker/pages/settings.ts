// Settings: what the hunt wants first (its guidance, the search with its places, teaching it its
// taste), because Guidance is opened far more often than Health. Then the owner's
// Admin: the whole site's pages, Same home?, Health and House hunts and
// people, the same whichever hunt Settings shows. For someone in two or more hunts, their hunts, and a switch of
// each one's pushes (pages/pushes.ts). Then the watcher (where your pushes go, how the
// judges do). Each has its own page; this lists them, each with its state in one line. On a desktop
// the rail shows the same rows at its foot (railState), so a waiting suggestion or a problem shows
// without a click. Last, the account: your email (the owner sets his own here), and Sign out everywhere.

import { ntfySet } from '../alarm.ts';
import { logout, signOutEverywhere } from '../auth.ts';
import type { Env } from '../env.ts';
import { ago, count, esc, euro, page, seeOther, sinceDay, SOURCE_LABEL, type Rail } from '../lib/html.ts';
import { agreement, alerts, floorFor } from '../judges.ts';
import { townOf } from '../lib/places.ts';
import { appKey, sourceReport } from '../push.ts';
import { readLine } from './search.ts';
import { countedAs, currentPreferences, currentScope, homeFacts, huntsMarks, Refused, scopeUsed, subscriptions, tasteFacts, unreadCount, versionsOf, waitingSuggestions, type HomeFacts, type Marks, type Preferences, type Scope, type Subscription } from '../store.ts';
import { answeredCount, waitingState } from '../same.ts';
import { hinted, huntsOf, pageHere, pageHunt, placesOf, shownOf, tagOf, type Who } from '../people.ts';
import { checkWords, screensWaiting, type Waiting } from '../lib/screens.ts';
import { placesWords } from '../numbers.ts';
import { countsOf, huntHead, huntName, railTop, wantWords, whoseOf } from './switch.ts';
import { crewsOf, shortName, whoseLine, type Crew } from '../crew.ts';
import { pushesGroup } from './pushes.ts';
import { renamedCard } from './hunt-settings.ts';
import { passwordRefusal, setEmail, siteCounts } from '../admin.ts';

/** Teaching it his taste asks for about this many answers before it is worth finishing. */
export const CALIBRATE_TARGET = 15;

const and = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const name = (source: string) => SOURCE_LABEL[source] ?? source;

export type Report = Awaited<ReturnType<typeof sourceReport>>;

/** Said where an alarm about the runs stands and none about a source (faults.ts runFaults). */
export const RUNS_NOT_FINE = 'The sources are fine, the runs are not';

/** "All 3 sources fine, checked 40 minutes ago", or the source that is not. The same report
 *  the hourly alarm reads, so the screen and the push can never disagree. */
export function healthWords(report: Report, now: number): { line: string; short: string; bad: boolean } {
  const troubled = report.sources.filter((s) => s.problem);
  const checked = report.checked === null ? 'no source read yet' : `checked ${ago(report.checked, now)}`;
  if (troubled.length) {
    const who = and(troubled.map((s) => name(s.source)));
    return { line: `${who} ${troubled.length === 1 ? 'needs' : 'need'} a look, ${checked}`, short: `${troubled.length === 1 ? who : `${troubled.length} sources`} not fine`, bad: true };
  }
  // The sources answer, and an alarm about the runs themselves stands: the Health page says which.
  if (report.runsFaulty) return { line: `${RUNS_NOT_FINE}, ${checked}`, short: 'Runs not fine', bad: true };
  const n = report.sources.length;
  const fine = n ? `All ${n} source${n === 1 ? '' : 's'} fine` : 'No source has reported';
  return { line: `${fine}, ${checked}`, short: n ? 'All fine' : 'No run yet', bad: false };
}

export function calibrateWords(facts: HomeFacts): string {
  return facts.calibrated ? 'Done' : `${facts.reacted} of about ${CALIBRATE_TARGET} done`;
}

const and2 = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** The search in one line: "Mechelen and Antwerp, up to € 500.000, 2+ bedrooms". */
export function searchWords(scope: Scope): string {
  const towns = [...new Set(scope.postcodes.map((pc) => townOf(pc) ?? pc))];
  const where = towns.length > 3 ? `${scope.postcodes.length} places` : and2(towns);
  const { price_min: lo, price_max: hi } = scope;
  const price = lo !== null && hi !== null ? `${euro(lo)} to ${euro(hi)}` : hi !== null ? `up to ${euro(hi)}` : lo !== null ? `from ${euro(lo)}` : '';
  const types = scope.types.length === 1 ? (scope.types[0] === 'house' ? 'houses only' : 'apartments only') : '';
  return [where, types, price, scope.bedrooms_min ? `${scope.bedrooms_min}+ bedrooms` : ''].filter(Boolean).join(', ');
}

/** His guidance in one line: a suggestion waiting, or whose words are in force, and their version as
 *  the hunt counts it (`nums`, store.ts versionsOf). */
export function guidanceWords(now: Preferences, waiting: number, at: number, nums: Map<number, number> = new Map()): { line: string; sug: boolean } {
  if (waiting) return { line: waiting === 1 ? '1 suggestion waiting' : `${waiting} suggestions waiting`, sug: true };
  if (now.author === 'start') return { line: 'Starting lines, not yours yet', sug: false };
  const who = now.author === 'accepted' ? 'A suggestion you accepted' : now.author === 'moved' ? "Moved from the judges' instructions" : 'Your words';
  return { line: `${who}, version ${countedAs(nums, now.version)}, ${sinceDay(now.at, at)}`, sug: false };
}

/** How the judges do in one line: his answers that agree with them, and the week's alerts. */
export function judgesWords(a: { answers: number; agree: number }, alerts: number): string {
  const said = a.answers ? `${count(a.agree)} of ${count(a.answers)} answer${a.answers === 1 ? '' : 's'} ${a.agree === 1 ? 'agrees' : 'agree'}` : 'No answers yet';
  return `${said}, ${alerts === 0 ? 'no alerts' : alerts === 1 ? '1 alert' : `${count(alerts)} alerts`} this week`;
}

/** Where his pushes go, in one line: to the devices proven, to one
 *  still waiting for its test, or through ntfy, for the owner of a site that has it (`ntfy`). A gone device is not counted. */
export function notifyWords(devices: Subscription[], ntfy = true): string {
  const live = devices.filter((d) => d.gone_at === null);
  const proven = live.filter((d) => d.proven_at !== null);
  if (proven.length > 1) return `On for ${proven.length} devices`;
  if (proven.length === 1) return proven[0]!.label === 'a browser' ? 'On for a browser' : `On for your ${proven[0]!.label}`;
  return live.length ? 'Waiting for the test' : ntfy ? 'Off. Through ntfy, sometimes late' : 'Off';   // ntfy is the owner's word alone
}

/** The state beside each settings item in the desktop rail, for who is signed in: how far the hunt
 *  the request shows them (people.ts shownOf) has come teaching it their taste, and its Unread. The
 *  rail is always the shown hunt's, also on a hunt's own page drawn for its hint,
 *  whose content, and main's data-hunt, are that page's (`hunt`: pageHunt). A page that worked out the
 *  taste of its own hunt passes it only when that hunt is the shown one; every hunt's marks it passes
 *  as it read them (store.ts huntsMarks), so no hunt's are read twice. */
export async function railState(
  env: Env, who: Who, now: number,
  known?: { report?: Report; facts?: Pick<HomeFacts, 'calibrated' | 'reacted'>; same?: Waiting; marks?: Map<string, Marks> | Promise<Map<string, Marks>>; crews?: Promise<Map<string, Crew>> },
): Promise<Rail> {
  // The pairs that wait are read here, with the rest, unless the page has read them itself. Of
  // the home screen's facts the rail says only how far teaching it his taste has come. How many
  // homes he has not read is Today's tab's count, on every page; a page that reads what he has
  // read itself (his open of a home among it) says how many.
  // Health and Same home? are the owner's alone (index.ts): for anyone else neither the sources nor
  // the pairs are read, and the rail names neither.
  const owner = who.person.owner;
  // With three hunts or more the rail lists them, each with its whose line: every hunt's crew, in one statement.
  const [report, facts, waiting, stack, everyHunt, key, crews] = await Promise.all([
    owner ? known?.report ?? sourceReport(env, now) : null, known?.facts ?? tasteFacts(env, shownOf(who)), waitingSuggestions(env, shownOf(who), 'preferences'), owner ? known?.same ?? waitingState(env) : null,
    Promise.resolve(known?.marks ?? huntsMarks(env, who, now)), appKey(env),
    who.hunts.length > 2 ? known?.crews ?? crewsOf(env, who.hunts.map((m) => m.hunt)) : undefined,
  ]);
  // Each hunt's unread: the shown hunt's on Today's tab, the other's on the switch at the rail's top.
  const counts = countsOf(everyHunt, now);
  const unread = counts.get(shownOf(who)) ?? 0;
  const health = report ? healthWords(report, now) : null;
  return {
    owner,   // the one gate for Admin's rows (lib/html.ts page()), set from who is signed in, never from a row's state
    health: health?.short ?? null, bad: health?.bad ?? false,
    guidance: waiting.length ? String(waiting.length) : '',
    search: '',
    taste: facts.calibrated ? '' : `${facts.reacted} of ${CALIBRATE_TARGET}`,
    same: stack ? (screensWaiting(stack) ? String(screensWaiting(stack)) : '') : null, waiting: stack ?? undefined, unread, notify: key !== null, hunt: pageHunt(who), person: who.person.id, many: who.hunts.length > 1,
    shown: tagOf(who, shownOf(who)), several: railTop(who, counts, crews),
    whose: whoseOf(who, shownOf(who)).whose,
  };
}

/** What the owner typed as his email when it was not saved, and why. */
interface Refusal { typed: string; words: string }

/** The account: your email, which the owner sets here for himself, with his password (an
 *  address lets someone in; anyone else's is set on /hunts), and Sign out everywhere. */
function accountGroup(who: Who, refused: Refusal | null): string {
  const email = who.person.owner
    ? `<form class="entry" method="post" action="/settings/email"><label for="email">Your email</label>
<input id="email" name="email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254" value="${
      esc(refused?.typed ?? who.person.email ?? '')}" required${refused === null ? '' : ' aria-describedby="email-said"'}>
<label for="email-password">Your password, to change your email</label>
<div class="row"><input id="email-password" name="password" type="password" autocomplete="current-password" required><button class="btn line">Save</button></div>${
      refused === null ? '' : `<p class="bad" role="alert" id="email-said">${esc(refused.words)}</p>`}</form>`
    : `<div class="item static"><span class="txt">Your email<small>${esc(who.person.email ?? '')}</small></span></div>`;
  return `<div class="group" id="account"><h2>Account</h2>${email}<form method="post" action="/settings/sign-out-everywhere"><button class="item out"><span class="txt">Sign out everywhere<small>Ends every sign-in of yours, on every device, this one included.</small></span></button></form></div>`;
}

/** Settings' own posts: the owner's email, and Sign out everywhere. */
export async function postSettings(request: Request, env: Env, who: Who, now: number, path: '/settings/email' | '/settings/sign-out-everywhere'): Promise<Response> {
  if (path === '/settings/sign-out-everywhere') {
    await signOutEverywhere(env, who.person.id, now);
    return logout();   // this device too, at once: the cookie goes with the answer
  }
  if (!who.person.owner) throw new Refused(403, 'only the owner can change their own email address here');
  let form = new FormData();
  try {
    form = await request.formData();
  } catch {
    // Not a form: nothing typed.
  }
  const typed = String(form.get('email') ?? '');
  // His password first (admin.ts passwordRefusal), then one statement: held by nobody else, or not
  // saved, whoever writes at the same moment (admin.ts setEmail).
  const words = await passwordRefusal(request, env, who, String(form.get('password') ?? ''), now) ?? await setEmail(env, who.person.id, typed, now);
  return words === 'saved' ? seeOther('/settings') : renderSettings(env, who, now, { typed, words }, 400);
}

/** "2 house hunts, 4 people": the site's hunts, and the people on it. */
const siteWords = (c: { hunts: number; people: number }) =>
  `${c.hunts === 1 ? '1 house hunt' : `${count(c.hunts)} house hunts`}, ${c.people === 1 ? '1 person' : `${count(c.people)} people`}`;

const CHEVRON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

export async function renderSettings(env: Env, who: Who, now: number, refused: Refusal | null = null, status = 200): Promise<Response> {
  const hunt = pageHunt(who);
  const owner = who.person.owner;
  // Every hunt's marks, for the switch's count and the rail's: asked with the rest.
  const everyHunt = huntsMarks(env, who, now);
  // Your house hunts: for someone in two or more, each hunt's crew, for whose
  // it is; asked with the page's first reads, and given to the rail, which lists them from three.
  const crews = who.hunts.length > 1 ? crewsOf(env, huntsOf(who)) : undefined;
  const key = await appKey(env);   // without it the site offers no notifications, and ntfy, where it is set, carries every push
  // Health, Same home? and the house hunts are the owner's alone (index.ts): for anyone else none of them is read.
  const [report, facts, words, scope, waiting, waitingScope, stack, answered, agreed, alerted, devices, site, nums] = await Promise.all([
    owner ? sourceReport(env, now) : null, homeFacts(env, hunt), currentPreferences(env, hunt), currentScope(env, hunt), waitingSuggestions(env, hunt, 'preferences'), waitingSuggestions(env, hunt, 'scope'),
    owner ? waitingState(env) : null, owner ? answeredCount(env) : 0, agreement(env, hunt, floorFor(who, hunt)), alerts(env, hunt, now), key ? subscriptions(env, who.person.id) : null,
    owner ? siteCounts(env) : null,   // and the house hunts and people (pages/hunts.ts)
    versionsOf(env, hunt, 'preferences'),   // its guidance's version, as the hunt counts it
  ]);
  // Their devices, one kept before their last sign-out everywhere as gone: the sender tells none such (store.ts TOLD_BY_APP).
  const mine = devices?.map((d) => (d.gone_at === null && d.at <= who.person.signedOutBefore ? { ...d, gone_at: d.at } : d)) ?? null;
  const same = !stack ? null : screensWaiting(stack) ? { line: checkWords(stack), sug: true }
    : { line: answered ? `Nothing to check, ${answered} answer${answered === 1 ? '' : 's'}` : 'Nothing to check', sug: false };
  const read = await scopeUsed(env, hunt);
  const search = waitingScope.length ? guidanceWords(words, waitingScope.length, now) : { line: searchWords(scope.scope), sug: false };
  const health = report ? healthWords(report, now) : null;   // Health is the owner's alone
  const guide = guidanceWords(words, waiting.length, now, nums);
  const item = (href: string, title: string, state: string, cls = '', ...more: string[]) =>
    `<a class="item" href="${href}"><span class="txt">${title}<small${cls ? ` class="${cls}"` : ''}>${esc(state)}</small>${more.map((x) => `<small>${esc(x)}</small>`).join('')}</span>${CHEVRON}</a>`;
  // The hunt's own words: "What Mom & Dad want", "Teach it Mom & Dad’s taste", for everyone. Each row to a
  // hunt's own page names the hunt Settings shows (`own`), so it opens that hunt's wherever the cookie points.
  const own = (path: string) => `${path}${esc(hinted(tagOf(who, hunt)))}`;
  const yours = crews ? await crews : null;
  const huntRows = yours ? `<section id="your-hunts" class="group"><h2>Your house hunts</h2>${
    who.hunts.map((m) => item(`/settings/hunt/${esc(m.hunt)}`, esc(shortName(who, m.hunt)), whoseLine(who, yours.get(m.hunt)!))).join('')}</section>\n` : '';
  // The search says its places too, in its second line: they are one question.
  const placed = placesOf(who, hunt).length ? `Near ${placesWords(placesOf(who, hunt))}` : 'Near no place yet';
  // Admin: the owner's alone, the whole site's, so its rows name no hunt; drawn only when it has rows.
  const adminRows = `${same ? item('/same/answers', 'Same home?', same.line, same.sug ? 'sug' : '') : ''}${health ? item('/health', 'Health', health.line, health.bad ? 'bad' : '') : ''}${
    site ? item('/hunts', 'House hunts and people', siteWords(site)) : ''}`;
  // "Admin, Only you": the comma a pause for a screen reader alone.
  const admin = adminRows ? `<section id="admin" class="group"><h2>Admin<span class="vh">,</span> <span class="only">Only you</span></h2>${adminRows}</section>\n` : '';
  const body = `${huntHead(who, 'Settings', countsOf(await everyHunt, now), hunt, renamedCard(who, hunt, '/settings'))}
<div class="group"><h2>${esc(wantWords(who, hunt))}</h2>${item(own('/guidance'), 'Guidance', guide.line, guide.sug ? 'sug' : '')}${item(own('/search'), 'The search', search.line, search.sug ? 'sug' : '', placed, readLine(read, scope.version))}${
    item(own('/taste'), `Teach it ${esc(whoseOf(who, hunt).whose)} taste`, calibrateWords(facts))}</div>
${admin}${huntRows}${pushesGroup(who, mine ? mine.some((d) => d.gone_at === null && d.proven_at !== null) : undefined)}<div class="group"><h2>The watcher</h2>${mine ? item(own('/notifications'), 'Notifications', notifyWords(mine, owner && ntfySet(env))) : ''}${item(own('/judges'), 'How the judges do', judgesWords(agreed, alerted.week.alerts))}</div>
${accountGroup(who, refused)}
<div class="group"><form method="post" action="/logout"><button class="item out">Log out</button></form></div>`;
  return page('Settings', body, status, true, { active: 'settings', rail: await railState(env, who, now, { report: report ?? undefined, facts, same: stack ?? undefined, marks: everyHunt, crews }), list: true,
    huntName: huntName(who, hunt) });
}
