// What The search saves (pages/search.ts): one Save for what it asks and for its places, whole or not at all, and one Undo
// (numbers.ts saveSearch, undoSearch).
//
// A form says which parts of the search it holds (`part`), so a page without script saves its own part and leaves the
// rest: `type`, `price`, `where`, `first` (the place the lists measure to) or `place` (one place, as typed). The page's
// script sends the parts its draft changed at once, the places whole (`places`), and is answered in JSON: 200 with the
// search as it is now; 400 with what is wrong; 409 with the search as saved meanwhile, for the draft to be laid on again.
//
// The places are the owner's: from anyone else they are refused, before anything of the Save is read.

import type { Env } from '../env.ts';
import { hereOf, placesOfHunt, type Here, type Who } from '../people.ts';
import { json, seeOther, text } from '../lib/html.ts';
import { asked, lookUp, type Found } from '../lib/addresses.ts';
import { NAME_MAX, NOT_SEARCHED, placesFor, pointTyped, searchable, type Place, type Point } from '../lib/places.ts';
import { cleanScope, currentScope, MAX_POSTCODES, Newer, Refused, tapSeen, type Scope } from '../store.ts';
import { cleanPlaces, draftOf, PlacesMoved, pointOf, saveSearch, undoSearch, type DraftPlace, type DraftPoint, type SearchSaved } from '../numbers.ts';
import { baseOf } from './guidance.ts';
import { atOf, drawSearch, KIT, NEW_PLACE, pageNow, seenBy, type At, type Screen } from './search.ts';

/** In an address's place while the rest of a form is looked at: no register is asked for a form that is refused anyway. */
const STAND_IN: Found = { found: [{ street: '', town: '', lat: 50.5, lon: 4.5 }] };
const TYPES = ['house', 'apartment'], PARTS = ['type', 'price', 'where', 'first', 'place', 'places'];

/** Where a Save goes: the hunt its page was drawn for, which the person is in, or, for the owner, any the site holds. */
async function saveAt(env: Env, who: Who, form: FormData): Promise<{ at: At; here: Here } | Response> {
  const here = await hereOf(env, who, form);
  if (!('status' in here)) return { at: (await atOf(env, who, here.hunt))!, here };
  const at = here.status === 403 && who.person.owner ? await atOf(env, who, String(form.get('hunt'))) : null;
  return at ? { at, here: { person: who.person.id, hunt: at.hunt } } : text(here.words, here.status);
}

/** The search with the parts a form holds in place of its own, and what is wrong with it, in words. A postcode in force
 *  stays addable whatever the site's table says; any other must be one the watcher can search. */
function scopeFrom(form: FormData, parts: Set<string>, was: Scope): { scope: Scope; errors: string[] } {
  const all = (key: string) => form.getAll(key).map(String), errors: string[] = [], scope: Scope = { ...was };
  if (parts.has('type')) {
    scope.types = TYPES.filter((x) => all('type').includes(x));
    if (!scope.types.length) errors.push('Choose at least one type.');
  }
  if (parts.has('where')) {
    const ok = (pc: string) => searchable(pc) || was.postcodes.includes(pc);
    const typed = String(form.get('add') ?? '').trim(), found = typed ? placesFor(typed) : [];
    if (typed && !found.length) errors.push(`Nothing found for ${typed}. Try a postcode.`);
    scope.postcodes = [...new Set([...all('postcode'), ...found])].sort();
    errors.push(...scope.postcodes.filter((pc) => !ok(pc)).map(NOT_SEARCHED));
    if (!scope.postcodes.length) errors.push('Keep at least one postcode.');
    if (scope.postcodes.length > MAX_POSTCODES) errors.push(`A search holds ${MAX_POSTCODES} postcodes at most: take out ${scope.postcodes.length - MAX_POSTCODES}.`);
  }
  if (parts.has('price')) {
    scope.price_min = KIT.euros(form.get('price_min'));
    scope.price_max = KIT.euros(form.get('price_max'));
    scope.bedrooms_min = form.get('beds') ? Number(form.get('beds')) : null;
    if (!parts.has('where') && !scope.postcodes.length) errors.push('Choose where to look first, under Where.');
    if (scope.price_min !== null && scope.price_max !== null && scope.price_min >= scope.price_max) errors.push('From must be below Up to.');
  }
  if (errors.length) return { scope, errors };
  try {
    return { scope: cleanScope(scope), errors };
  } catch (err) {
    if (err instanceof Refused) return { scope, errors: [err.message.replace(/^search: /, 'Not a search the watcher can run: ')] };
    throw err;
  }
}

/** What to try when no register has an address, or none answers: without script, or with it (map/editor.ts says the same). */
const NOT_FOUND = (f: Exclude<Found, { found: { street: string }[] }> | null) => (f && 'many' in f ? 'Many towns have that street. Add the town.'
  : f ? 'The address register doesn’t answer. Try again later, or type a town.' : 'Try a station, a town, or an address in Flanders or Brussels with its number and town.');

/** POST /search/address: where the address typed for a point is (lib/addresses.ts), for the page's script. The owner alone asks:
 *  nobody else sets a place. In the body, so that no log of the site's own requests holds it. */
export async function findAddress(request: Request, who: Who): Promise<Response> {
  if (!who.person.owner) return text('Only the site’s owner sets the places.', 403);
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const typed = String(form.get('q') ?? '').trim();
  if (!KIT.isAddress(typed)) return text('not an address', 400);
  return json(await lookUp(typed));
}

/** The hunt's places as a form leaves them, as a draft; or what is wrong with what was typed. Throws on one that is no draft.
 *  `found`: what the registers say of an address typed for a point, asked beforehand. */
function placesFrom(form: FormData, parts: Set<string>, saved: Place[], found: Found | null = null): { draft: DraftPlace[]; at: number } | string {
  if (parts.has('places')) return { draft: JSON.parse(String(form.get('places'))) as DraftPlace[], at: -1 };
  const draft = saved.map(draftOf);
  if (parts.has('first')) {
    const k = draft.findIndex((p) => p.id === form.get('first'));
    if (k > 0) draft.unshift(draft.splice(k, 1)[0]!);
  }
  if (!parts.has('place')) return { draft, at: -1 };
  const id = String(form.get('place') ?? ''), k = id === '' ? draft.length : draft.findIndex((p) => p.id === id);
  if (k < 0) throw new Error('no such place');
  if (form.get('remove') === '1') {
    draft.splice(k, 1);
    return { draft, at: -1 };
  }
  // Remove on a point removes it: what is still in the box is not for that press.
  const drop = form.get('drop'), typed = drop === null ? String(form.get('add') ?? '').trim() : '';
  const points = form.getAll('point').filter((_, i) => String(i) !== drop).map((raw): DraftPoint => {
    const pair = /^(-?[\d.]+),(-?[\d.]+)$/.exec(String(raw));
    if (!pair) return { key: String(raw) };
    // One of the place's own keeps the name it has.
    const was = saved[k]?.points.find((q) => !q.key && String(q.lat) === pair[1] && String(q.lon) === pair[2]);
    return { lat: pair[1]!, lon: pair[2]!, ...(was?.name ? { name: was.name } : {}) };
  });
  if (typed) {
    const at = found && 'found' in found ? found.found : [];
    // Nobody sees what is found before it is saved here: so two, or one that is not in the very postcode or the town typed, are asked about.
    const q = asked(typed), sure = found === STAND_IN || (q !== null && (q.postcode === null ? q.town !== '' : !!at[0]?.town.startsWith(`${q.postcode} `)));
    if (at.length > 1 || (at[0] && !sure)) return `Found ${at.map((a) => `${a.street}, ${a.town}`).join('; ')}. Type the one you mean.`;
    const point = found ? (at[0] ? { lat: String(at[0].lat), lon: String(at[0].lon) } : null) : pointTyped(typed);
    if (!point) return found && !('found' in found) ? NOT_FOUND(found) : `Nothing found for ${typed}. ${NOT_FOUND(null)}`;
    points.push(point);
  }
  draft[k] = { id: id || null, name: String(form.get('name') ?? ''), limit: String(form.get('limit') ?? ''), points };
  return { draft, at: k };
}

/** `places` with the one of a form as it was typed: its name and its limit as far as they can be read, and its points. */
function typedPlace(form: FormData, places: Place[]): Place[] {
  let from: ReturnType<typeof placesFrom>;
  form.delete('add');   // what was not found, or was one point more: the rest of the form stands
  try { from = placesFrom(form, new Set(['place']), places); } catch { return places; }
  if (typeof from === 'string' || from.at < 0) return places;
  const d = from.draft[from.at]!, was = places[from.at], limit = Number(d.limit.trim().replace(/\s*km$/i, '').replace(',', '.'));
  const as: Place = { ...(was ?? NEW_PLACE(places)), name: d.name.slice(0, NAME_MAX), points: d.points.map(pointOf).filter((q): q is Point => typeof q !== 'string'),
    limitKm: !d.limit.trim() ? null : limit > 0 && limit <= 50 ? Math.round(limit * 10) / 10 : was?.limitKm ?? null };
  return was ? places.map((p) => (p === was ? as : p)) : [...places, as];
}
/** The newest version of the hunt's search (`now`), and that and the places' where this person made it. */
async function lastOwn(env: Env, here: Here): Promise<{ now: number; scope: number | null; placed: number | null }> {
  const [s, p] = await env.DB.batch<{ v: number; mine: number }>([
    env.DB.prepare('SELECT version AS v, person_id = ?2 AS mine FROM scopes WHERE hunt_id = ?1 ORDER BY version DESC LIMIT 1').bind(here.hunt, here.person),
    env.DB.prepare('SELECT version AS v, by = ?2 AS mine FROM place_changes WHERE hunt_id = ?1 ORDER BY version DESC LIMIT 1').bind(here.hunt, here.person),
  ]);
  const own = (r: D1Result<{ v: number; mine: number }>) => (r.results[0]?.mine ? r.results[0].v : null);
  return { now: s!.results[0]?.v ?? 0, scope: own(s!), placed: own(p!) };
}

/** The screen a Save without script came from, drawn again or gone back to. */
const screenFor = (parts: Set<string>, form: FormData, id?: string): Screen =>
  (parts.has('place') ? (form.get('remove') === '1' ? { name: 'rest' } : { name: 'place', id: id ?? (String(form.get('place') ?? '') || 'new') }) : parts.has('where') && !parts.has('type') ? { name: 'where' } : { name: 'rest' });
const pathOf = (s: Screen): string => (s.name === 'place' ? `/search/place/${s.id}` : s.name === 'where' ? '/search/where' : '/search');
/** An address of the search with what a Save made, for its Undo. */
const after = (at: At, screen: Screen, did: { scope: number | null; placed: number | null }): string => {
  const q = new URLSearchParams(at.tag.slice(1));
  if (did.scope !== null) q.set('saved', String(did.scope));
  if (did.placed !== null) q.set('placed', String(did.placed));
  return `${pathOf(screen)}${q.size ? `?${q}` : ''}`;
};

export async function postSearch(request: Request, env: Env, who: Who, now: number): Promise<Response> {
  const live = request.headers.get('x-live') === '1';
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const to = await saveAt(env, who, form);
  if (to instanceof Response) return to;
  const { at, here } = to, tap = String(form.get('tap') ?? '') || null, proposal = String(form.get('proposal') ?? '') || null;
  if (tap !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(tap)) return text('tap must be a plain id', 400);
  // A page from before the places came to the search names no part: it holds all it asks.
  const named = form.getAll('part').map(String), parts = new Set(named.length ? named : ['type', 'where', 'price']);
  if ([...parts].some((x) => !PARTS.includes(x))) return text('not a part of the search', 400);
  const ofPlaces = parts.has('places') || parts.has('place') || parts.has('first');
  if (ofPlaces && !who.person.owner) return text('Only the site’s owner sets the places.', 403);
  const [v, held] = await Promise.all([currentScope(env, at.hunt), ofPlaces ? placesOfHunt(env, at.hunt) : null]);
  const asks = parts.has('type') || parts.has('where') || parts.has('price');
  const { scope, errors } = asks ? scopeFrom(form, parts, v.scope) : { scope: v.scope, errors: [] };
  /** What it made, and whether Undo can take it back: a hunt's first search has nothing before it. */
  const said = async (did: Pick<SearchSaved, 'scope' | 'made' | 'placed'>) => {
    // The very search in force makes no version: it is this page's own when this person made it since the page was drawn.
    if (asks && !did.made && did.scope > (baseOf(form) ?? v.version)) did = { ...did, made: (await lastOwn(env, here)).scope === did.scope };
    const made = { scope: did.made ? did.scope : null, placed: did.placed };
    if (live) return json({ saved: true, ...made, undo: v.version > 0 || !did.made, page: await pageNow(env, who, at, now) });
    const id = parts.has('place') && !form.get('place') && made.placed ? (await placesOfHunt(env, at.hunt)).places.at(-1)?.id : undefined;
    return seeOther(after(at, screenFor(parts, form, id), made));
  };
  /** The same Save, sent again: what the first one made, as far as it still stands and is this person's. */
  const again = async () => {
    const mine = await lastOwn(env, here);
    return said({ scope: mine.now, made: false, placed: held && mine.placed !== null && mine.placed > Number(form.get('placed')) ? mine.placed : null });
  };
  /** The places with the one a form of its own holds as typed, as far as it can be read, so nothing typed is lost to a refusal. */
  const typed = (places: Place[]): Place[] => (parts.has('place') && form.get('remove') !== '1' && who.person.owner ? typedPlace(form, places) : seenBy(who, places));
  // Without script, what a form asks for is kept on the page, over the search and the places as they are now.
  const laidOn = async () => {
    const [scope, { places }] = await Promise.all([currentScope(env, at.hunt), placesOfHunt(env, at.hunt)]);
    return { ...(asks ? scopeFrom(form, parts, scope.scope).scope : scope.scope), places: typed(places) };
  };
  const stale = async (words: string[] = []) => {
    if (live) return json({ stale: true, errors: words, page: await pageNow(env, who, at, now) }, 409);
    const draft = await laidOn(), place = parts.has('place') ? String(form.get('place') ?? '') : '';
    const kept = place && !draft.places.some((p) => p.id === place) ? 'The place is not in it any more'
      : asks || parts.has('place') ? 'What you set is kept: save again to save it' : 'It is here as it is now: change it again to save';
    return drawSearch(env, who, now, at, screenFor(parts, form), { status: 409, errors: words.length ? words : [`Not saved: the search was changed since this page was opened. ${kept}.`], draft });
  };
  const refuse = async (errors: string[], scope?: Scope) => (live ? json({ refused: errors.join(' ') }, 400)
    : drawSearch(env, who, now, at, screenFor(parts, form), { errors, status: 400, draft: { ...(scope ?? v.scope), places: typed((held ?? await placesOfHunt(env, at.hunt)).places) }, ...(proposal ? { from: proposal } : {}) }));
  if (tap && (await tapSeen(env, tap))) return again();
  // Asked after a Save whose answer was lost, by a page opened since: whether it landed, and nothing is saved by asking.
  if (form.get('known') === '1') return json({ unknown: true }, 404);
  if (errors.length) return refuse(errors, scope);
  let clean: Exclude<ReturnType<typeof cleanPlaces>, { refused: string }> | null = null;
  if (held) {
    if (Number(form.get('placed')) !== held.version) return stale();
    let from: ReturnType<typeof placesFrom>, got: ReturnType<typeof cleanPlaces>;
    try {
      const add = String(form.get('add') ?? '').trim(), address = parts.has('place') && form.get('remove') !== '1' && !form.has('drop') && KIT.isAddress(add);
      from = placesFrom(form, parts, held.places, address ? STAND_IN : null);
      if (typeof from === 'string') return refuse([from]);
      got = cleanPlaces(from.draft, held.places, held.version);
      if (address && !('refused' in got)) {
        from = placesFrom(form, parts, held.places, await lookUp(add));
        if (typeof from === 'string') return refuse([from]);
        got = cleanPlaces(from.draft, held.places, held.version);
      }
    } catch {
      return text('not a draft', 400);
    }
    // Said with the place's own name, which the Save alone knows: nothing kept or logged holds it.
    if ('refused' in got) {
      const name = String(from.draft[got.at - 1]?.name ?? '').trim();
      return refuse([name ? got.refused.replace(/(?:T|t)he \d+\w\w place(?=’| has)/, name) : got.refused.replace(/^The \d+\w\w place/, 'The place')]);
    }
    clean = got;
  }
  try {
    // The save names the version its page was drawn for; another saved since, and nothing is saved.
    const did = await saveSearch(env, here, { ...(asks ? { scope } : {}), ...(clean ? { places: { list: clean.places, what: clean.what, version: held!.version } } : {}) },
      { tap, proposal: asks ? proposal : null, base: baseOf(form) }, now);
    return said(did);
  } catch (err) {
    // The same save, sent again while the first was still on its way, may have landed meanwhile.
    if (tap && (await tapSeen(env, tap))) return again();
    if (err instanceof Newer || err instanceof PlacesMoved) return stale();
    if (err instanceof Refused && err.status === 409 && / is decided already$/.test(err.message)) return stale(['Not saved: the suggestion was decided since this page was opened. Save again to save it as your own.']);
    if (err instanceof Refused) return refuse([err.message]);
    throw err;
  }
}

/** POST /search/undo: the last Save taken back (numbers.ts undoSearch), `scope` and `placed` the versions it made. */
export async function postUndo(request: Request, env: Env, who: Who, now: number): Promise<Response> {
  const live = request.headers.get('x-live') === '1';
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const to = await saveAt(env, who, form);
  if (to instanceof Response) return to;
  const whole = (key: string) => (/^\d{1,9}$/.test(String(form.get(key) ?? '')) ? Number(form.get(key)) : null);
  const did = { scope: whole('scope'), placed: whole('placed') };
  if (did.scope === null && did.placed === null) return text('nothing to undo', 400);
  if (did.placed !== null && !who.person.owner) return text('Only the site’s owner sets the places.', 403);
  const tap = String(form.get('tap') ?? '') || null;
  if (tap !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(tap)) return text('tap must be a plain id', 400);
  // The same Undo sent again, its answer lost on the way: it is made.
  // Or sent twice at once: the other one made it.
  const landed = async () => tap !== null && tapSeen(env, tap);
  const undone = (await landed()) ? null : await undoSearch(env, to.here, did, now, tap).catch(async (err: unknown) => { if (await landed()) return null; throw err; });
  if (typeof undone === 'string' && !(await landed())) {
    const words = undone === 'since' ? 'Not undone: the search was changed since.' : `${undone === 'run' ? 'A run has started since' : 'It is too late to undo it'}, so it stays saved. Change it back and save.`;
    return live ? json({ refused: words, page: await pageNow(env, who, to.at, now) }, 409) : drawSearch(env, who, now, to.at, { name: 'rest' }, { errors: [words], status: 409 });
  }
  return live ? json({ saved: true, page: await pageNow(env, who, to.at, now) }) : seeOther(`/search${to.at.tag}`);
}
