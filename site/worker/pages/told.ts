// Told once.
//
// A Save of a hunt's places that moved homes out of a member's search or into it is told once, on Today, after its h1 as
// the welcome is, to each member but the one who saved it: "Ada changed where School is on the map, on 20 Dec: 9 homes
// left your search and 12 came in. Your answers stay." Every Save since the version they last knew is told, oldest first,
// one sentence each. OK, a form[data-seen] as the welcome's, puts it away on every device (POST /told).
//
// Nothing is read here: the card's Saves came with whoIs's one statement (people.ts Membership.untold).

import type { Env } from '../env.ts';
import { written } from '../admin.ts';
import { backTo, hereOf, type Membership, type Untold, type Who } from '../people.ts';
import { isYours, listed, possessive } from '../crew.ts';
import { spoken, type Place } from '../lib/places.ts';
import { limitWords } from '../lib/draw.ts';
import { count, dayMonth, esc, huntField, saidTwice, seeOther, text } from '../lib/html.ts';
import { yourOr } from './switch.ts';

/** The kinds of change that move homes out of a search or into it; a reorder or a rename moves none (numbers.ts Change). */
const MOVES = new Set(['added', 'removed', 'moved', 'limit']);
type Item = { kind: string; place: string; name?: unknown };
/** How a number is put, on the screen ("2.400", "2,5 km") and for a screen reader ("2,400", "2.5 km"). */
type Put = { n: (k: number) => string; km: (k: number) => string };
const SHOWN: Put = { n: count, km: limitWords };
const SAID: Put = { n: (k) => spoken(k, 'count'), km: (k) => spoken(k, 'km', true) };

/** A Save's `what`, parsed alone, in a try: its items that name a kind and a place. A row that isn't a list has none, and
 *  so tells nothing; nothing of it reaches an error. */
export function itemsOf(what: string): Item[] {
  let list: unknown;
  try {
    list = JSON.parse(what);
  } catch {
    return [];
  }
  return Array.isArray(list)
    ? list.filter((x): x is Item => typeof x === 'object' && x !== null && typeof (x as Item).kind === 'string' && typeof (x as Item).place === 'string')
    : [];
}

/** What one Save did, as the card says it: one change of a place that moves homes in its own words, or several as "changed
 *  the places". A place is named by the hunt's places, by its id; one removed since, by the name a removal kept. A limit
 *  says what it is now only from the hunt's latest Save (`latest`): after any other, a later Save may have changed it. */
function didWords(moving: Item[], places: Place[], named: Map<string, string>, latest: boolean, put: Put): string {
  const c = moving[0]!;
  const place = places.find((p) => p.id === c.place);
  const name = c.kind === 'removed' && typeof c.name === 'string' && c.name !== '' ? c.name : place?.name ?? named.get(c.place);
  if (moving.length > 1 || name === undefined) return 'changed the places';
  if (c.kind === 'added') return `added a place, ${name}`;
  if (c.kind === 'removed') return `removed ${name}`;
  if (c.kind === 'moved') return `changed where ${name} is on the map`;
  if (!latest || !place) return `changed ${possessive(name)} limit`;
  return place.limitKm === null ? `took away ${possessive(name)} limit` : `changed ${possessive(name)} limit to ${put.km(place.limitKm)}`;
}

/** The homes a Save moved, as said: "9 homes left your search and 12 came in", "1 home left your search", "12 homes came
 *  into your search". A side of none is left out. */
function movedWords(row: Untold, whose: string, put: Put): string {
  const homes = (k: number) => `${put.n(k)} ${k === 1 ? 'home' : 'homes'}`;
  if (row.left > 0 && row.came > 0) return `${homes(row.left)} left ${whose} search and ${put.n(row.came)} came in`;
  return row.left > 0 ? `${homes(row.left)} left ${whose} search` : `${homes(row.came)} came into ${whose} search`;
}

/** The card's sentences, one a Save that names a change that moves homes, oldest first; none for rows that name none. */
function toldWords(m: Membership, whose: string, put: Put): string[] {
  const rows = m.untold.map((row) => ({ row, items: itemsOf(row.what) }));
  const named = new Map(rows.flatMap(({ items }) => items.flatMap((c) => (c.kind === 'removed' && typeof c.name === 'string' && c.name !== '' ? [[c.place, c.name] as const] : []))));
  return rows.flatMap(({ row, items }) => {
    const moving = items.filter((c) => MOVES.has(c.kind));
    if (!moving.length || !(row.left > 0 || row.came > 0)) return [];
    const did = didWords(moving, m.places, named, row.version === m.placesVersion, put);
    return [`${row.by ?? 'Someone'} ${did}, on ${dayMonth(row.at)}: ${movedWords(row, whose, put)}.`];
  });
}

/** Today's card for `hunt`, or '' with nothing to tell: every Save of its places since the version the reader knew that
 *  moved homes out of their search or into it, and was someone else's (whoIs read them). OK names the version the card
 *  was drawn at, so a Save made since is told next. Never beside the welcome: someone not
 *  yet welcomed has never seen the search, and OK on the welcome puts its Saves away (welcome.ts postWelcome). */
export function toldCard(who: Who, hunt: string): string {
  const m = who.hunts.find((x) => x.hunt === hunt);
  if (!m?.untold.length || who.person.welcomedAt === null) return '';
  const whose = yourOr(who, hunt);
  const shown = toldWords(m, whose, SHOWN);
  if (!shown.length) return '';
  const said = toldWords(m, whose, SAID);
  return `<div class="hello"><p>${saidTwice(`${shown.join(' ')} Your answers stay.`, `${said.join(' ')} Your answers stay.`)}</p>`
    + `<form method="post" action="/told" data-seen><input type="hidden" name="version" value="${m.placesVersion}"><button type="submit" class="btn">OK</button>${huntField(hunt)}</form></div>`;
}

/** OK on the card (`POST /told`): the reader knows the hunt's places as they were at `version`, never past the
 *  version the hunt is at, and never back from one they knew. It writes the reader's own row alone, through hereOf: a
 *  page drawn for someone else, or a hunt they are not in, writes nothing. With the page's script (WELCOME) a 204, the
 *  card gone; without, back to Today. */
export async function postTold(request: Request, env: Env, who: Who): Promise<Response> {
  if (request.method !== 'POST') return text('method not allowed', 405);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  const raw = form.get('version');
  if (!(typeof raw === 'string' && /^\d{1,9}$/.test(raw))) return text('not a version', 400);
  await written(env, 'putting a change of places away', [env.DB.prepare(
    `UPDATE members SET known_places = MIN(?3, (SELECT places_version FROM hunts WHERE id = ?1))
     WHERE hunt_id = ?1 AND person_id = ?2 AND removed_at IS NULL AND known_places < MIN(?3, (SELECT places_version FROM hunts WHERE id = ?1))`)
    .bind(here.hunt, here.person, Number(raw))]);
  if (request.headers.get('x-live') === '1') return new Response(null, { status: 204 });
  return seeOther(backTo(who, '/', here.hunt));
}
