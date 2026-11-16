// The search: where, near what, and what kind of home, on one map, with one Save for all
// of it. Three screens, each a page of its own: the search (/search), its postcodes (/search/where) and one of its places
// (/search/place/<id>, or /new). map/search-kit.ts draws them, here and in the page's script (map/client.ts), which moves
// between them in place and keeps one draft across them; without script each page is a form with a Save of its own.
//
// What is saved: the search, as versions, like his guidance, and read by the next run; and the hunt's places, which only the
// site's owner sets (pages/search-save.ts). Filters on All homes only change what he sees.
//
// A place of one's own is private: a page for anyone but the owner holds no point of any place, in a ring, a coordinate or
// a draft, and the homes it counts come without theirs.

import type { Env } from '../env.ts';
import { backTo, hereOf, hinted, OWNER, pageHunt, placesOfHunt, tagOf, type Who } from '../people.ts';
import { CHEVRON_LEFT, dayMonth, esc, euro, huntField, json, noSuchPage, notFound, page, seeOther, sinceDay, text, TYPE_LABEL } from '../lib/html.ts';
import { cityAround, mentions, MOST_PLACES, MOST_POINTS, outlineOf, searchable, spotWords, townOf, unsearchable, type Place } from '../lib/places.ts';
import { countedAs, currentScope, MAX_POSTCODES, Newer, Refused, saveScope, scopeUsed, scopeVersions, suggestion, versionsOf, waitingSuggestions, type Scope, type ScopeUsed, type ScopeVersion } from '../store.ts';
import { AGAIN_NEWER, author, baseOf, decided, saidAt, sugbar, sugButtons, versionsList } from './guidance.ts';
import { railState } from './settings.ts';
import { huntLine, huntName } from './switch.ts';
import { crewOf, possessive } from '../crew.ts';
import { countsFor, nothingJudged, type SearchHome } from '../lib/counts.ts';
import { paceOf, searchHomes } from '../numbers.ts';
import { MAP_CSS, MAP_SCRIPT } from '../map/client.ts';
import { fieldChanges, mapShell } from '../map/markup.ts';
import { itemsOf } from './told.ts';
import { shapesPath } from '../map/shapes.ts';
import { searchKit, type Draft, type Known } from '../map/search-kit.ts';

/** The kit as the Worker draws with it: the towns from the site's own tables. */
export const KIT = searchKit({ town: (pc) => townOf(pc) ?? '', city: cityAround, ring: outlineOf, spot: spotWords, searched: searchable });

/** Whether the runs search with his search yet, and when they last did, in his words: the version
 *  a finished run last said it collected with (`read`), set against the one in force (`current`). */
export function readLine(read: ScopeUsed | null, current: number): string {
  if (!read) return 'Not used yet: the runs still search as they were set up.';
  return read.version === current ? `In use: the portals were last searched with it on ${dayMonth(read.at)}.`
    : `Used from the next run: the portals were last searched on ${dayMonth(read.at)}, before your last change.`;
}

/** The version in force, as the hunt counts it (`nums`, store.ts versionsOf). */
function versionLine(v: ScopeVersion, now: number, nums: Map<number, number>): string {
  if (v.author === 'start') return `Version ${countedAs(nums, v.version)}, the starting search, ${dayMonth(v.at)}.`;
  const who = v.author === 'accepted' ? 'a suggestion you accepted' : v.proposal_id ? 'set by you from a suggestion' : 'set by you';
  return `Version ${countedAs(nums, v.version)}, ${who}, ${saidAt(v.at, now)}.`;
}

/** The hunt a search page is for: the page's (its hint's), or, for the owner, any the site holds (`?hunt=`), one they are not
 *  in too, whose places nobody else can set. `tag`: what its links carry. */
export interface At { hunt: string; away: string | null; tag: string }
export async function atOf(env: Env, who: Who, named: string | null): Promise<At | null> {
  const hunt = named ?? pageHunt(who);
  if (named === null || who.hunts.some((m) => m.hunt === named)) return { hunt, away: null, tag: hinted(tagOf(who, hunt)) };
  const name = who.person.owner ? await env.DB.prepare('SELECT name FROM hunts WHERE id = ?').bind(named).first<string>('name') : null;
  return name === null ? null : { hunt: named, away: name, tag: `?hunt=${encodeURIComponent(named)}` };
}

/** The hunt's own row and what stands beside it, in one call: its places, its share of a run, its guidance's words, and the
 *  Saves of its places the judges may still be reading for, by the date the Save gave: until a run that read them has
 *  nothing left to read. */
async function besideOf(env: Env, hunt: string, now: number): Promise<{ share: number; guidance: string; saves: { what: string; until: number }[] }> {
  const [row, prefs, saves] = await env.DB.batch([
    env.DB.prepare('SELECT budget_share FROM hunts WHERE id = ?').bind(hunt),
    env.DB.prepare('SELECT text FROM preferences WHERE hunt_id = ? ORDER BY version DESC LIMIT 1').bind(hunt),
    env.DB.prepare(`SELECT what, until FROM place_changes c WHERE hunt_id = ?1 AND until > ?2 AND again > 0
      AND NOT EXISTS (SELECT 1 FROM run_reports r WHERE r.hunt_id = ?1 AND r.at > c.at AND r.places_version >= c.version AND r.waiting + r.unchecked = 0)`).bind(hunt, now),
  ]) as [D1Result<{ budget_share: number }>, D1Result<{ text: string }>, D1Result<{ what: string; until: number }>];
  return { share: row.results[0]?.budget_share ?? 0, guidance: prefs.results[0]?.text ?? '', saves: saves.results };
}

/** Everything the screens are drawn from: the search as saved, and what the kit knows beside it. */
export interface SearchPage { at: At; v: ScopeVersion; versions: ScopeVersion[]; placed: number; saved: Draft; known: Known; homes: SearchHome[] }
export async function readSearch(env: Env, who: Who, at: At, now: number): Promise<SearchPage> {
  const owner = who.person.owner, { hunt } = at;
  const [versions, held, beside, paces, crew] = await Promise.all([scopeVersions(env, hunt), placesOfHunt(env, hunt), besideOf(env, hunt, now),
    owner ? paceOf(env, [hunt], now) : null, owner ? null : crewOf(env, hunt)]);
  const v = versions[0] ?? (await currentScope(env, hunt));
  // A hunt with no search yet has every home for the runs and the lists, and none in a search.
  const homes = v.version ? homesFor(owner, await searchHomes(env, hunt, v, now), held.places) : [];
  const pace = paces?.get(hunt);
  const reading: Record<string, number> = {};
  for (const s of owner ? beside.saves : []) for (const w of itemsOf(s.what)) reading[w.place] = Math.max(reading[w.place] ?? 0, s.until);
  const known: Known = {
    owner, setter: crew?.mates.find((m) => m.id === OWNER && !m.removed)?.name ?? 'The site’s owner', tag: at.tag,
    hidden: `${huntField(hunt)}<input type="hidden" name="base" value="${v.version}">${owner ? `<input type="hidden" name="placed" value="${held.version}">` : ''}`,
    quiet: nothingJudged(homes), spare: pace ? Math.max(0, (pace.runPerDay * beside.share) / 100 - pace.newPerDay[0]) : 0, waiting: pace?.waiting ?? 0, reading,
    unsaid: owner && !at.away ? held.places.filter((p) => !mentions(beside.guidance, p.name)).map((p) => p.id) : [],
    most: MAX_POSTCODES, mostPlaces: MOST_PLACES, mostPoints: MOST_POINTS,
  };
  return { at, v, versions, placed: held.version, saved: { ...v.scope, places: seenBy(who, held.places) }, known, homes };
}
/** A place as anyone but the owner has it: its name and its limit, and nothing of where it is. */
const pointless = (p: Place): Place => ({ id: p.id, name: p.name, limitKm: p.limitKm, added: p.added, points: [] });
/** A hunt's places as the reader may have them. */
export const seenBy = (who: Who, places: Place[]): Place[] => (who.person.owner ? places : places.map(pointless));

/** The homes the page counts, here and in its script: the owner's as they are, each by its place in the list; anyone else's only
 *  those within the hunt's `places`' limits, and in place of a home's coordinates whether it has any. So their counts are
 *  right, and nothing says where a limit runs. */
export function homesFor(owner: boolean, homes: SearchHome[], places: Place[]): SearchHome[] {
  if (owner) return homes.map((h, i) => [i, ...h.slice(1)] as unknown as SearchHome);
  const { moves } = countsFor(homes, { search: null, places }, { search: null, places: [] });
  return homes.filter((_, i) => moves[i] === 1).map((h, i) => [i, h[1] === null ? null : 0, h[2] === null ? null : 0, ...h.slice(3)] as unknown as SearchHome);
}

/** GET /search/homes: those, as the page's script fetches them beside the map's shapes. Never kept (index.ts). */
export async function searchHomesFile(env: Env, who: Who, url: URL): Promise<Response> {
  const at = await atOf(env, who, url.searchParams.get('hunt'));
  if (!at) return noSuchPage();
  const [v, held] = await Promise.all([currentScope(env, at.hunt), placesOfHunt(env, at.hunt)]);
  return json({ base: v.version, placed: held.version, homes: v.version ? homesFor(who.person.owner, await searchHomes(env, at.hunt, v), held.places) : [] });
}

/** The foot of The search: which version is in force and whether a run has read it, and every version kept. */
export async function footOf(env: Env, who: Who, p: SearchPage, now: number): Promise<string> {
  if (p.at.away) return '';
  const [nums, read] = await Promise.all([versionsOf(env, p.at.hunt, 'scopes'), scopeUsed(env, p.at.hunt)]);
  return `<p class="hint">${esc(`${versionLine(p.v, now, nums)} ${readLine(read, p.v.version)}`)}</p>${versionsList('/search', p.versions, now, nums, tagOf(who, p.at.hunt))}`;
}
/** What the page's script starts from, and starts again from after a Save: the search as saved, with its versions; and for
 *  the owner the outlines of its postcodes and the words for each spot of their own, so the script says of them what this
 *  page did (kit tooFar, pointName). */
export function scriptData(p: SearchPage, foot: string): Record<string, unknown> {
  const mine = p.saved.places.flatMap((x) => x.points).filter((q) => !q.from);
  return { saved: p.saved, known: p.known, base: p.v.version, placed: p.placed, foot,
    rings: p.known.owner ? Object.fromEntries(p.v.scope.postcodes.map((pc) => [pc, outlineOf(pc).flat()])) : {}, spots: Object.fromEntries(mine.map((q) => [`${q.lat},${q.lon}`, spotWords(q.lat, q.lon)])) };
}
/** The search as it is now, as a Save's script is answered. */
export async function pageNow(env: Env, who: Who, at: At, now: number): Promise<Record<string, unknown>> {
  const p = await readSearch(env, who, at, now);
  return scriptData(p, await footOf(env, who, p, now));
}

/** Which screen a page draws: one of the three, a place by its id, or `new`. */
export type Screen = { name: 'rest' } | { name: 'where' } | { name: 'place'; id: string };
/** What a page says and holds beyond what is saved: `draft`, what was typed and not saved, or a suggestion to edit
 *  (`from`); `errors`; and after a Save without script, what it made, for its Undo. */
export interface Drawn { draft?: Draft; from?: string; errors?: string[]; did?: { scope: number | null; placed: number | null }; status?: number }

/** A new place, before it has a name, a point or an id. */
export const NEW_PLACE = (places: Place[]): Place => ({ id: 'new:1', name: '', limitKm: null, added: 1 + places.reduce((n, p) => Math.max(n, p.added), 0), points: [] });

export async function drawSearch(env: Env, who: Who, now: number, at: At, screen: Screen, o: Drawn = {}): Promise<Response> {
  const own = { ...who, page: at.away ? who.page : at.hunt };
  const [p, waiting, rail, shapes] = await Promise.all([readSearch(env, who, at, now), waitingSuggestions(env, at.hunt, 'scope'), railState(env, own, now), shapesPath()]);
  const foot = await footOf(env, who, p, now);
  const { saved, known } = p;
  const draft = o.draft ?? saved;
  const c = countsFor(p.homes, { search: saved, places: KIT.counted(saved) }, { search: draft, places: KIT.counted(draft) });
  // A refused Save of a place another Save removed: there is no page of it to say so on.
  const asked = screen.name === 'place' && screen.id !== 'new' ? screen.id : null;
  if (asked !== null && o.errors?.length && !draft.places.some((x) => x.id === asked)) screen = { name: 'rest' };
  let place = screen.name !== 'place' ? null : screen.id === 'new' ? draft.places.find(KIT.fresh) ?? NEW_PLACE(draft.places) : draft.places.find((x) => x.id === screen.id) ?? null;
  if (screen.name === 'place' && (!who.person.owner || !place)) return noSuchPage();
  if (screen.name === 'place' && screen.id === 'new' && draft.places.length >= MOST_PLACES) place = null;
  const whose = at.away ? `<span class="vh">,</span> <span class="whose">${esc(possessive(at.away))} homes</span>` : huntLine(who, at.hunt);
  const back = screen.name === 'rest' ? `<a class="back phone" href="${at.away ? '/hunts' : '/settings'}">${CHEVRON_LEFT}${at.away ? 'House hunts and people' : 'Settings'}</a>` : `<a class="back" data-to="rest" href="/search${at.tag}">${CHEVRON_LEFT}The search</a>`;
  const title = screen.name === 'rest' ? `The search${whose}` : screen.name === 'where' ? 'Where' : place && place.name.trim() ? esc(place.name) : 'New place';
  const first = at.away ? undefined : waiting[0];   // its suggestions are for its own people
  const bar = screen.name === 'rest' && first && !o.from ? sugbar(esc(backTo(who, `/search/s/${first.id}`, at.hunt)), 'A suggestion for your search', first, now) : '';
  const errs = o.errors?.length ? `<div class="errs" role="alert">${o.errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : '';
  const undo = !(o.did?.scope && p.versions.length < 2);   // a hunt's first search has nothing before it
  const did = o.did ? `<form class="didit plain" method="post" action="/search/undo">${huntField(at.hunt)}${o.did.scope === null ? '' : `<input type="hidden" name="scope" value="${o.did.scope}">`}${
    o.did.placed === null ? '' : `<input type="hidden" name="placed" value="${o.did.placed}">`}<p tabindex="-1" autofocus>Saved.</p>${undo ? '<button class="link">Undo</button>' : ''}</form>` : '';
  const from = o.from ? `<input type="hidden" name="proposal" value="${esc(o.from)}">${screen.name === 'rest' ? `<input type="hidden" name="part" value="where">${draft.postcodes.map((pc) => `<input type="hidden" name="postcode" value="${esc(pc)}">`).join('')}` : ''}` : '';
  const k = { ...known, hidden: known.hidden + from };
  const body = screen.name === 'rest' ? KIT.rest(saved, draft, c, k, now) : screen.name === 'where' ? KIT.where(saved, draft, k, [])
    : place ? KIT.place(saved, draft, place, c, k, false) : `<p class="lead2">${MOST_PLACES} places at most: remove one to add another.</p>`;
  const data = { ...scriptData(p, ''), screen: screen.name, id: screen.name === 'place' ? place?.id ?? null : null, title: `The search${whose}`, back: at.away ? '/hunts' : '/settings', ...(o.did ? { did: { ...o.did, undo } } : {}), ...(o.from ? { from: o.from, draft: { ...draft, places: saved.places } } : {}) };
  const html = `<div class="srch" id="srch" data-screen="${screen.name}" data-page="${esc(JSON.stringify(data))}"><div class="sh" id="sh">${back}<h1 class="title" tabindex="-1">${title}</h1>${bar}${errs}${did}</div>
${mapShell(shapes, at.tag)}<div class="sb" id="sb">${body}</div>${foot ? `<div class="sfoot">${foot}</div>` : ''}${SBAR}</div>`;
  // No place is named in a title: a browser keeps it.
  const called = screen.name === 'rest' ? '' : screen.name === 'where' ? 'Where · ' : screen.id === 'new' ? 'New place · ' : 'A place · ';
  return page(`${called}The search`, html, o.status ?? 200, true, { active: at.away ? 'hunts' : 'search', rail, script: MAP_SCRIPT, css: MAP_CSS, hunt: at.hunt, huntName: at.away ?? huntName(who, at.hunt), bodyClass: 'srchp' });
}
/** The bar a draft is said in, with its Save, and after it Undo: the script's, hidden until something changed. */
const SBAR = '<div class="sbar" id="sbar" role="group" aria-label="Your changes" hidden><p class="bt" id="bt" tabindex="-1"></p><p class="bad" id="bad" hidden></p><button type="button" class="link" id="bq">Discard</button><button type="button" class="btn" id="bs">Save</button></div>';

const SCREENS = /^\/search(?:\/(where)|\/place\/(new|pl_[a-z]{6,8}))?$/;
/** The screen an address of The search names, or null. */
export const screenOf = (path: string): Screen | null => {
  const m = SCREENS.exec(path);
  return !m ? null : m[1] ? { name: 'where' } : m[2] ? { name: 'place', id: m[2] } : { name: 'rest' };
};

export async function renderSearch(env: Env, who: Who, now: number, url: URL, screen: Screen): Promise<Response> {
  const q = url.searchParams, whole = (key: string) => (/^\d{1,9}$/.test(q.get(key) ?? '') ? Number(q.get(key)) : null);
  const at = await atOf(env, who, q.get('hunt'));
  if (!at) return noSuchPage();
  const fromId = at.away ? null : q.get('from');   // a suggestion is for the hunt's own people
  if (fromId) {
    const s = await suggestion(env, at.hunt, fromId);
    if (!s || s.kind !== 'scope') return notFound();
    if (s.decision) return seeOther(`/search${at.tag}`);   // decided since, by a Save whose answer was lost, say: the search as it is
    // Written for an older search, it is edited from his search as it stands, never from its own.
    const start = s.stale ? await currentScope(env, at.hunt) : { scope: JSON.parse(s.text ?? '{}') as Scope };
    const held = await placesOfHunt(env, at.hunt);
    return drawSearch(env, who, now, at, screen, { from: s.id, draft: { ...start.scope, places: seenBy(who, held.places) } });
  }
  const scope = whole('saved'), placed = whole('placed');
  return drawSearch(env, who, now, at, screen, { did: scope !== null || placed !== null ? { scope, placed } : undefined });
}

const and = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** A search in a few lines, as on a version's page. */
function described(s: Scope): string {
  const price = s.price_min !== null && s.price_max !== null ? `${euro(s.price_min)} to ${euro(s.price_max)}`
    : s.price_max !== null ? `Up to ${euro(s.price_max)}` : s.price_min !== null ? `From ${euro(s.price_min)}` : 'Any price';
  return `<ul class="chg"><li>${esc(s.types.map((x) => TYPE_LABEL[x]).join(' and '))}</li><li>${esc(s.postcodes.map((pc) => `${pc} ${townOf(pc) ?? ''}`.trim()).join(', '))}</li>
<li>${esc(price)}</li><li>${s.bedrooms_min ? `${s.bedrooms_min}+ bedrooms` : 'Any number of bedrooms'}</li></ul>`;
}

export async function renderSearchVersion(env: Env, who: Who, now: number, n: number, newer = false, refused = ''): Promise<Response> {
  const [versions, rail, nums] = await Promise.all([scopeVersions(env, pageHunt(who)), railState(env, who, now), versionsOf(env, pageHunt(who), 'scopes')]);
  const v = versions.find((x) => x.version === n);
  if (!v) return notFound();
  const inUse = versions[0]!.version;
  const not = unsearchable(v.scope.postcodes, versions[0]!.scope.postcodes);
  const again = v.version === inUse ? '<p class="cap2">This is the version in use.</p>'
    : not.length ? `<p class="cap2">It holds ${esc(and(not))}, which the watcher cannot search yet, so it cannot be used again as it is.</p>`
    : `<form method="post" action="${esc(backTo(who, `/search/v/${v.version}`, pageHunt(who)))}"><input type="hidden" name="base" value="${inUse}"><button class="btn again">Use this version again</button>${huntField(pageHunt(who))}</form>`;
  const said = newer ? `<p class="not">${esc(AGAIN_NEWER(countedAs(nums, inUse)))}</p>` : refused ? `<p class="not">${esc(refused)}</p>` : '';
  const body = `<div class="page"><a class="back" href="${esc(backTo(who, '/search#versions', pageHunt(who)))}">${CHEVRON_LEFT}The search</a><h1 class="title">Version ${countedAs(nums, v.version)}${huntLine(who, pageHunt(who))}</h1>
<p class="lead2">${esc(author(v))}, ${esc(v.author === 'start' ? dayMonth(v.at) : saidAt(v.at, now))}.</p>${described(v.scope)}${said}${again}</div>`;
  return page(`The search, version ${countedAs(nums, v.version)}`, body, newer ? 409 : refused ? 400 : 200, true, { active: 'search', rail, huntName: huntName(who, pageHunt(who)) });
}

export async function useSearchVersion(request: Request, env: Env, who: Who, now: number, n: number): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  const v = (await scopeVersions(env, here.hunt)).find((x) => x.version === n);
  if (!v) return notFound();
  try {
    return seeOther(backTo(who, `/search?saved=${await saveScope(env, here, v.scope, now, '/search', { as: { author: v.author, proposal_id: v.proposal_id }, base: baseOf(form) })}`, here.hunt));
  } catch (err) {
    if (err instanceof Newer) return renderSearchVersion(env, { ...who, page: here.hunt }, now, n, true);
    if (err instanceof Refused && err.status === 400) return renderSearchVersion(env, { ...who, page: here.hunt }, now, n, false, err.message);
    throw err;
  }
}

/** One suggestion for the search: why, the places as they would be, what else changes. */
export async function renderSearchSuggestion(env: Env, who: Who, now: number, id: string): Promise<Response> {
  const hunt = pageHunt(who);
  const [s, current, versions, rail, nums] = await Promise.all([suggestion(env, hunt, id), currentScope(env, hunt), scopeVersions(env, hunt), railState(env, who, now), versionsOf(env, hunt, 'scopes')]);
  if (!s || s.kind !== 'scope') return notFound();
  // Its changes are shown against the search it was written for.
  const v = (s.base_version ? versions.find((x) => x.version === s.base_version) : null) ?? current;
  const next = JSON.parse(s.text ?? '{}') as Scope;
  const all = [...new Set([...v.scope.postcodes, ...next.postcodes])].sort();
  const where = all.map((pc) => {
    const added = !v.scope.postcodes.includes(pc), removed = !next.postcodes.includes(pc);
    return `<li${added ? ' class="new"' : removed ? ' class="old"' : ''}><span class="pl"><b>${esc(pc)}</b> ${esc(townOf(pc) ?? '')}</span>${
      added ? '<span class="tw">Added</span>' : removed ? '<span class="tw">Removed</span>' : ''}</li>`;
  }).join('');
  const rest = fieldChanges(v.scope, next);
  const not = s.decision ? [] : unsearchable(next.postcodes, current.scope.postcodes);
  const blocked = not.length ? `<p class="not">It adds ${esc(and(not))}, which the watcher cannot search yet: edit it first, or keep yours.</p>` : '';
  const stale = !s.stale || s.decision ? '' : s.base_version
    ? `<p class="not">Written for version ${countedAs(nums, s.base_version)} of your search; you have saved version ${countedAs(nums, current.version)} since.</p>`
    : '<p class="not">Written before the version of your search in force now.</p>';
  const body = `<div class="page"><a class="back" href="${esc(backTo(who, '/search', hunt))}">${CHEVRON_LEFT}The search</a><span class="kind">Suggested ${esc(sinceDay(s.at, now))}</span>
<h1 class="title">A suggestion for your search${huntLine(who, hunt)}</h1>${s.rationale ? `<p class="why2">${esc(s.rationale)}</p>` : ''}${stale}${blocked}
<h2 class="sec">Where, with this</h2><ul class="pcs">${where}</ul>
${rest.length ? `<ul class="chg">${rest.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '<p class="cap2">Type, price and bedrooms stay as they are.</p>'}
${sugButtons(esc(backTo(who, `/search/s/${s.id}`, hunt)), esc(backTo(who, `/search?from=${s.id}`, hunt)), s, !not.length, hunt)}</div>`;
  return page('A suggestion', body, 200, true, { active: 'search', rail, huntName: huntName(who, hunt) });
}

export async function postSearchSuggestion(request: Request, env: Env, who: Who, now: number, id: string): Promise<Response> {
  const done = await decided(env, request, who, 'scope', id, now, '/search');
  if (done instanceof Response) return done;
  return seeOther(backTo(who, done.decision === 'accepted' ? `/search?saved=${(await currentScope(env, done.here.hunt)).version}` : '/search', done.here.hunt));
}
