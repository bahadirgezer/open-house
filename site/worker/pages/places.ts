// A hunt's places, as a member reads them: who sets them and
// whom to ask, their order, the guidance's line about them, each place's limit and whether a map draws it, and who
// sees them. No map and no counts: the page reads nothing per home, and never a pinned place's spot. The owner sets
// them on The search, where this address sends them, and where a member's list of them opens this page.

import type { Env } from '../env.ts';
import { hinted, OWNER, pageHunt, tagOf, type Who } from '../people.ts';
import { CHEVRON_LEFT, esc, notFound, page, seeOther } from '../lib/html.ts';
import { ordinal, pointWords, type Place } from '../lib/places.ts';
import { limitWords } from '../lib/draw.ts';
import { crewOf, listed } from '../crew.ts';
import { currentPreferences } from '../store.ts';
import { railState } from './settings.ts';
import { huntLine, huntName } from './switch.ts';

/** "A or B", "A, B or C": a place's locations, any of which may be the nearest. */
const either = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
const pinned = (p: Place) => !p.points.every((q) => q.from);

/** A public place's locations: "Mechelen, Berchem or Brussels-Central station, whichever is nearest.", a list
 *  of stations saying "station" once; "Mechelen’s Grote Markt or Brussels’ Grand-Place, whichever is nearer."; one alone,
 *  "At Mechelen station.". Nothing for a pinned place: its spot is kept private. */
function whereWords(p: Place): string {
  if (pinned(p)) return '';
  const stations = p.points.every((q) => q.from === 'station');
  const names = stations ? `${either(p.points.map((q) => q.name ?? ''))} station` : either(p.points.map((q) => pointWords(q) ?? q.name ?? ''));
  return p.points.length === 1 ? `At ${names}.` : `${names}, whichever is ${p.points.length > 2 ? 'nearest' : 'nearer'}.`;
}

/** A place's limit: "Homes farther than 3 km from School are not in your search.", "… from them …" after a
 *  public place's locations, or "No limit.". */
const limitLine = (p: Place) => (p.limitKm === null ? 'No limit.'
  : `Homes farther than ${limitWords(p.limitKm)} from ${!pinned(p) && p.points.length > 1 ? 'them' : p.name} are not in your search.`);

/** Whether a home's map draws it: a pinned place never; a public one if it is one of the first two public
 *  places, which are all a map draws. */
function mapWords(p: Place, places: Place[]): string {
  if (pinned(p)) return 'Its spot is kept private: no map draws it.';
  return places.filter((x) => !pinned(x)).slice(0, 2).includes(p) ? 'A home’s map draws a line to it.'
    : 'A home’s map draws lines to two places at most, so none to it.';
}

/** The first sentence of the hunt's guidance that names one of its places, as a word and ignoring case, or
 *  null: the guidance weighs the places, where their order only sorts. */
export function guidanceAbout(text: string, places: Place[]): string | null {
  const named = places.map((p) => new RegExp(`(^|[^\\p{L}\\p{N}])${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu'));
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).find((s) => s && named.some((re) => re.test(s))) ?? null;
}

/** GET /places: the hunt the page is drawn for, or the one its `c` names; anyone outside it, a former member too, finds
 *  no such page, and the owner, who sets the places, is sent to The search. */
export async function renderPlaces(env: Env, who: Who, url: URL, now: number): Promise<Response> {
  const asked = url.searchParams.get('c');
  const hunt = asked === null ? pageHunt(who) : who.hunts.some((m) => m.hunt === asked) ? asked : null;
  if (hunt === null) return notFound();
  if (who.person.owner) return seeOther(`/search${hinted(tagOf(who, hunt))}`);
  // In their order of importance, as the lists, How far and a home's map put them; the order they were added is the
  // judges' alone.
  const places = who.hunts.find((m) => m.hunt === hunt)!.places;
  const [crew, guidance, rail] = await Promise.all([crewOf(env, hunt), places.length ? currentPreferences(env, hunt) : null, railState(env, { ...who, page: hunt }, now)]);
  // Who sets them: the hunt's mate who is the site's owner, by the name the hunt knows them by.
  const owner = crew.mates.find((m) => m.id === OWNER && !m.removed)?.name ?? '';
  const setter = owner || 'the site’s owner', them = owner || 'them';
  const Setter = `${setter.charAt(0).toUpperCase()}${setter.slice(1)}`;
  const back = `<a class="back" href="/search${esc(hinted(tagOf(who, hunt)))}">${CHEVRON_LEFT}The search</a><h1 class="title">Places${huntLine(who, hunt)}</h1>`;
  let body: string;
  if (!places.length) {
    // What places would give, and who adds them; the judge starts once there is one.
    body = `${back}<p class="who"><b>No places yet.</b> ${esc(`${Setter} sets them.`)}</p><p>${esc(`Places are what your homes are measured to, like a school or a station. Once ${setter} adds them, each home shows how far it is from them, and your judge starts.`)}</p>
<p>${esc(`Ask ${them} to add the places that matter to you.`)}</p>`;
  } else {
    const about = guidance ? guidanceAbout(guidance.text ?? '', places) : null;
    const others = crew.mates.filter((m) => m.id !== who.person.id && !m.removed).map((m) => m.name);
    const each = places.map((p, i) => {
      const n = i + 1, where = whereWords(p);
      return `<section class="pl" aria-labelledby="pl-${n}"><h2 id="pl-${n}"><span class="no" aria-hidden="true">${n}</span><span class="vh">${esc(ordinal(n))}, </span>${esc(p.name)}</h2>
<p>${esc(`${where ? `${where} ` : ''}${limitLine(p)}`)}</p><p>${esc(mapWords(p, places))}</p></section>`;
    }).join('\n');
    body = `${back}<p class="who"><b>${esc(`${Setter} sets these. To change one, ask ${them}.`)}</b></p>
${places.length > 1 ? `<p>${esc(`Your lists put ${places[0]!.name} first, ${places.slice(1).map((p) => `then ${p.name}`).join(', ')}.`)}</p>` : ''}${
  about ? `<p>${esc(`Your guidance says: “${about}”`)}</p>` : ''}
${each}
<p class="soft">Distances are in a straight line; by road it is farther.</p>
<p class="soft">${esc(`Only ${listed(['you', ...others])} see these places. The judges read their names and each home’s km to them.`)}</p>`;
  }
  return page('Places', `<div class="page places">${body}</div>`, 200, true, { active: 'search', rail, huntName: huntName(who, hunt) });
}
