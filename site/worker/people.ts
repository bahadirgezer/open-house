// Who is signed in, and which house hunts they are in. A person signs in as
// themselves; every answer, step, mark, note and read belongs to one hunt and one person.

import type { Env } from './env.ts';
import { codeHash, codeMatches } from './lib/session.ts';   // lib/session.ts reads OWNER from here, inside a function: the cycle is safe
import { called, crewOf } from './crew.ts';
import { placesIn, type Place } from './lib/places.ts';
import type { Scope } from './store.ts';

/** The owner, and the owner's own hunt: made by the database's own first file under these ids,
 *  which a row that names no hunt belongs to. */
export const OWNER = 'u_k000000000';
export const OWNER_HUNT = 'h_t000000000';

/** One hunt a person is in: for them, or one they help with. Distances are measured to its places;
 *  `hunts.stations` and `ride_km` are the run's numbers alone, and whoIs does not read them. */
export interface Membership { hunt: string; name: string; forThem: boolean; pushes: boolean; joined: number;
  /** A rename they have not been told of: `was`, the name they last knew; `by`, the name of
   *  whoever renamed it last, while still in it. Null while they know its name, and always for someone in
   *  one hunt, who sees no hunt names. */
  renamed: { was: string; by: string | null } | null;
  /** The hunt's places, in their order of importance and with no `was`: what
   *  its lists, rows and judges measure to. None for a hunt that has none yet. */
  places: Place[];
  /** How many times its places were saved: 0 for a hunt that never had any. */
  placesVersion: number;
  /** The newest version of its search, or version 0 for one never set, which nothing checks. */
  search: { version: number; scope: Scope };
  /** The version of its places they last knew: what Today has told them of, their own
   *  Save's, or the version when they joined. */
  knownPlaces: number;
  /** The hunt's line: a final opportunity scoring this or more is pushed. */
  floor: number;
  /** The share of its homes the line is kept at, the best so many of a hundred (push-line.ts), and how many homes that
   *  was last counted of, or null before the first count. */
  pushShare: number; pool: number | null;
  /** The Saves of its places since, that moved homes out of the search or into it and were someone else's, oldest first:
   *  what Today's card tells them (pages/told.ts). */
  untold: Untold[] }

/** A Save of a hunt's places someone was not told of, as place_changes keeps it: its
 *  version, when, what it changed as saved (told.ts parses it, in a try), how many homes left the search and came in, and
 *  the name of whoever saved it, while still in the hunt. */
export interface Untold { version: number; at: number; by: string | null; what: string; left: number; came: number }

/** The Saves whoIs read for a hunt (json_group_array of them), oldest first; none for anything that isn't a list of them. */
function untoldIn(raw: string | null): Untold[] {
  let rows: unknown;
  try {
    rows = JSON.parse(raw ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r): Untold[] => {
    const o = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>;
    return typeof o.version === 'number' && typeof o.at === 'number' && typeof o.what === 'string' && typeof o.left === 'number' && typeof o.came === 'number'
      ? [{ version: o.version, at: o.at, by: typeof o.by === 'string' ? o.by : null, what: o.what, left: o.left, came: o.came }] : [];
  }).sort((a, b) => a.version - b.version);
}

/** A search never set: store.ts's NO_SCOPE, which nothing checks. */
const NO_SEARCH: Scope = { types: ['house', 'apartment'], postcodes: [], price_min: null, price_max: null, bedrooms_min: null };

/** The newest version of a hunt's search as whoIs reads it: `{"version", "scope"}` with the scope as its
 *  stored text, parsed here, so a version that isn't JSON fails one hunt's search, never the statement. */
function searchIn(json: string | null): { version: number; scope: Scope } {
  try {
    const s = json === null ? null : (JSON.parse(json) as { version: number; scope: string });
    if (s && typeof s.version === 'number' && typeof s.scope === 'string') return { version: s.version, scope: JSON.parse(s.scope) as Scope };
  } catch {
    // a search that isn't JSON: as if never set
  }
  return { version: 0, scope: NO_SEARCH };
}



/** `welcomedAt`: when they were welcomed (the welcome card); null until they are. `lastHunt`:
 *  the server's "last chosen", the hunt they last switched to anywhere; null until they switch. */
export interface Person { id: string; email: string | null; name: string; owner: boolean; signedOutBefore: number; welcomedAt: number | null; lastHunt: string | null }

/** The person signed in, and their hunts: the ones for them first, then by when they joined.
 *  `shown`: the hunt this request shows them (shown.ts shownHunt), which index.ts sets once they are
 *  signed in: the rail's, the badge's, the switch's and every list's. `page`: the hunt a page's own
 *  content is drawn for when that is not the shown one: a hunt's own page's hint. */
export interface Who { person: Person; hunts: Membership[]; shown?: string; page?: string;
  /** The request's own address, its path and query (index.ts): the page a switch on it opens again, and
   *  whether it says a switch was just made (pages/switch.ts). */
  address?: string }

/** Where a write goes: the person who made it, and the hunt its page was drawn for. */
export interface Here { person: string; hunt: string }

/** whoIs's statement, for the people `persons` gives (SQL: a parameter, or a statement that gives their
 *  ids): each person, with a row for each hunt they are in (none, when they are in none), and, only for a
 *  hunt whose name differs from the one they last knew, who renamed it; and, for each
 *  hunt, the Saves of its places they were not told of that moved homes. By
 *  person, then as whoIs lists their hunts. The sender reads its readers with it (store.ts dueStatements),
 *  so a column added here reaches the pushes too. */
export const WHO = (persons: string) =>
  `SELECT p.id, p.email, p.name, p.owner, p.signed_out_before, p.removed_at, p.welcomed_at, p.last_hunt, m.hunt_id, h.name AS hunt_name, m.for_them, m.pushes_on, m.joined,
          m.known_name, h.places, h.places_version, m.known_places, h.alert_floor, h.push_share, h.pool,
          (SELECT json_object('version', s.version, 'scope', s.json) FROM scopes s WHERE s.hunt_id = h.id ORDER BY s.version DESC LIMIT 1) AS search,
          CASE WHEN h.places_moved > m.known_places THEN (SELECT json_group_array(json_object('version', c.version, 'at', c.at, 'what', c.what, 'left', c.left_search, 'came', c.came_in,
                  'by', (SELECT r.name FROM people r JOIN members rm ON rm.hunt_id = c.hunt_id AND rm.person_id = r.id AND rm.removed_at IS NULL
                         WHERE r.id = c.by AND r.removed_at IS NULL)))
           FROM place_changes c WHERE c.hunt_id = h.id AND c.version > m.known_places AND (c.left_search > 0 OR c.came_in > 0) AND c.by IS NOT p.id) END AS untold,
          CASE WHEN m.known_name <> h.name THEN (SELECT r.name FROM people r JOIN members rm ON rm.hunt_id = h.id AND rm.person_id = r.id AND rm.removed_at IS NULL
                                                WHERE r.id = h.renamed_by AND r.removed_at IS NULL) END AS renamer
   FROM people p LEFT JOIN members m ON m.person_id = p.id AND m.removed_at IS NULL LEFT JOIN hunts h ON h.id = m.hunt_id
   WHERE p.id IN (${persons}) ORDER BY p.id, m.for_them DESC, m.joined, m.hunt_id`;

/** A row of WHO's. */
export interface WhoRow {
  id: string; email: string | null; name: string; owner: number; signed_out_before: number; removed_at: number | null; welcomed_at: number | null; last_hunt: string | null;
  hunt_id: string | null; hunt_name: string | null; for_them: number | null; pushes_on: number | null; joined: number | null;
  known_name: string | null; renamer: string | null; places: string | null; places_version: number | null; search: string | null;
  known_places: number | null; untold: string | null; alert_floor: number | null; push_share: number | null; pool: number | null;
}

/** One person's rows of WHO's, as who they are; null when there is nobody to sign in as: a person
 *  removed, or one in no hunt. */
function whoFrom(results: WhoRow[]): Who | null {
  const p = results[0];
  if (!p || p.removed_at !== null || p.hunt_id === null) return null;
  return {
    person: { id: p.id, email: p.email, name: p.name, owner: p.owner === 1, signedOutBefore: p.signed_out_before, welcomedAt: p.welcomed_at, lastHunt: p.last_hunt },
    hunts: results.map((m) => ({ hunt: m.hunt_id!, name: m.hunt_name!, forThem: m.for_them === 1, pushes: m.pushes_on === 1, joined: m.joined!,
      // A rename they have not been told of: the name they knew, and its renamer's while still in it.
      renamed: results.length > 1 && m.known_name !== null && m.known_name !== m.hunt_name ? { was: m.known_name, by: m.renamer } : null,
      places: placesIn(m.places), placesVersion: m.places_version ?? 0, search: searchIn(m.search),
      // The Saves of its places they were not told of: only those that moved homes, read by their
      // index, and only while the hunt's newest such Save is one they don't know: D1 counts a row for a search that finds
      // nothing, so with nothing to tell, nothing more is read.
      knownPlaces: m.known_places ?? 0, untold: untoldIn(m.untold), floor: m.alert_floor!, pushShare: m.push_share!, pool: m.pool })),
  };
}

/** WHO's rows of several people, each as who they are: none for someone removed or in no hunt. */
export function whoMap(results: WhoRow[]): Map<string, Who> {
  const by = new Map<string, WhoRow[]>();
  for (const r of results) (by.get(r.id) ?? by.set(r.id, []).get(r.id)!).push(r);
  const out = new Map<string, Who>();
  for (const [id, rows] of by) {
    const who = whoFrom(rows);
    if (who) out.set(id, who);
  }
  return out;
}

/** The person and their hunts, or null when there is nobody to sign in as: an unknown id, a person
 *  removed, or one in no hunt. One statement, as every request signed in reads it (WHO): whoAre's
 *  case of one. */
export async function whoIs(env: Env, person: string): Promise<Who | null> {
  const { results } = await env.DB.prepare(WHO('?')).bind(person).all<WhoRow>();
  return whoFrom(results);
}

/** Several people, each as `whoIs` reads them, in one statement: none for someone removed or in no hunt. */
export async function whoAre(env: Env, people: string[]): Promise<Map<string, Who>> {
  if (!people.length) return new Map();
  const { results } = await env.DB.prepare(WHO('SELECT value FROM json_each(?)')).bind(JSON.stringify(people)).all<WhoRow>();
  return whoMap(results);
}

/** The hunt the request shows (shown.ts shownHunt): the rail, the badge, the switch and
 *  the lists. Before index.ts sets it, or for a Who built by hand, their first hunt. */
export function shownOf(who: Who): string {
  return who.shown ?? who.hunts[0]!.hunt;
}

/** The hunt a page is drawn for: a hunt's own page's hint (`page`), else the shown
 *  hunt. On a list they are one. */
export function pageHunt(who: Who): string {
  return who.page ?? shownOf(who);
}

/** Who reads a page, and the hunt it is drawn for (pageHunt): what they have read is theirs, there. */
export function pageHere(who: Who): Here {
  return { person: who.person.id, hunt: pageHunt(who) };
}

/** Every hunt the person is in, theirs first (whoIs): where opening a home reads it. */
export const huntsOf = (who: Who): string[] => who.hunts.map((m) => m.hunt);


/** The places of a hunt the person is in, the page's unless said (whoIs read them, with no `was`): what a
 *  member's pages measure to. None for a hunt they are not in. */
export const placesOf = (who: Who, hunt: string = pageHunt(who)): Place[] => who.hunts.find((m) => m.hunt === hunt)?.places ?? [];

/** The newest version of the search of a hunt the person is in, the page's unless said (whoIs read it): what its
 *  lists hold. Version 0, which nothing checks, for a hunt they are not in. */
export const searchOf = (who: Who, hunt: string = pageHunt(who)): { version: number; scope: Scope } =>
  who.hunts.find((m) => m.hunt === hunt)?.search ?? { version: 0, scope: NO_SEARCH };

/** A hunt's places with `was`, and their version, read by its id: for the owner's search page and Save
 *  alone, behind the owner's gate. None, at version 0, for a hunt that isn't there. */
export async function placesOfHunt(env: Env, hunt: string): Promise<{ places: Place[]; version: number }> {
  const row = await env.DB.prepare(`SELECT places, places_version FROM hunts WHERE id = ?`).bind(hunt).first<{ places: string; places_version: number }>();
  return row ? { places: placesIn(row.places, 'was'), version: row.places_version } : { places: [], version: 0 };
}


/** The hunt a page's parts name (data-hunt; lib/html.ts huntAttr), for someone in two or more hunts:
 *  the page's script matches a reply's parts and a queued tap to it. None for
 *  someone in one hunt, whose pages say none. */
export const tagOf = (who: Who, hunt: string): string | undefined => (who.hunts.length > 1 ? hunt : undefined);

/** A link's `?c=<its hunt>` (tagOf), so the page it opens is drawn for the hunt of the page it
 *  is on; nothing for someone in one hunt. `and`: the link has a query already, and `&c=` follows it. */
export const hinted = (tag: string | undefined, and = false): string => (tag ? `${and ? '&' : '?'}c=${tag}` : '');

/** Where a write comes back to, naming the hunt it wrote to (`c`) for someone in two or more hunts, so
 *  the page it opens is drawn for that hunt. `c` is set, never
 *  appended, and the place after `#` is kept. For someone in one hunt the address is as it was. */
export function backTo(who: Who, path: string, hunt: string): string {
  if (who.hunts.length < 2) return path;
  const at = path.indexOf('#');
  const [rest, place] = at < 0 ? [path, ''] : [path.slice(0, at), path.slice(at)];
  const q = rest.indexOf('?');
  const params = new URLSearchParams(q < 0 ? '' : rest.slice(q + 1));
  params.set('c', hunt);
  return `${q < 0 ? rest : rest.slice(0, q)}?${params}${place}`;
}

/** Whether the person may write to the hunt: only to one they are in. */
export function mayWrite(who: Who, hunt: string): boolean {
  return who.hunts.some((m) => m.hunt === hunt);
}

/** A write refused before anything of it is saved: its status, and the words its page shows. */
export interface Refusal { status: 403 | 409; words: string }

/** Where a write goes. Every tap names the hunt its page was drawn for (`hunt`): one the person is
 *  in is where it goes, and any other is refused, never rerouted. A tap queued by an older page
 *  names none: it goes to the person's one hunt, and when they are in several,
 *  nothing says which page it came from, so it is refused too. A tap names who made
 *  it too (`person`): one someone else made on this device before this person
 *  signed in is refused, and says whose it was, named by a hunt the reader is in, else "Someone". One that names nobody, from an older page, is taken as theirs. */
export async function hereOf(env: Env, who: Who, form: FormData): Promise<Here | Refusal> {
  const named = form.get('hunt');
  const by = form.get('person');
  if (typeof by === 'string' && by !== '' && by !== who.person.id) {
    const hunt = typeof named === 'string' && named !== '' ? named : who.hunts[0]?.hunt;
    const name = hunt && mayWrite(who, hunt) ? called(await crewOf(env, hunt), by, who.person.id) : 'Someone';
    return { status: 409, words: `${name} tapped this before you signed in. Nothing was saved.` };
  }
  if (named === null || named === '') {
    if (who.hunts.length === 1) return { person: who.person.id, hunt: who.hunts[0]!.hunt };
    return { status: 409, words: 'Reload this page: it is older than your house hunts.' };
  }
  if (typeof named !== 'string' || !mayWrite(who, named)) return { status: 403, words: 'This house hunt isn\'t yours.' };
  return { person: who.person.id, hunt: named };
}

// ---------------------------------------------------------------- a code by mail

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** A code works this long, once, and this many wrong tries end it. */
export const CODE_FOR = 15 * MIN;
export const CODE_TRIES = 5;
/** The limits: an address, 3 codes in 15 minutes and 10 a day; a network, 10
 *  asks an hour and 30 wrong codes an hour; the site, 50 code mails a day. */
const LIMIT = { addr15: 3, addrDay: 10, netHour: 10, wrongHour: 30, mailDay: 50 } as const;

/** An address as typed, trimmed and in lower case; null unless it reads as a@b.c. */
export function normalEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** What the limits count an address as: normal, or as typed when it reads as none (counted all the same). */
export const addressOf = (raw: string): string => normalEmail(raw) ?? raw.trim().toLowerCase().slice(0, 254);

/** The network a request came from, as the limits count it: an IPv4 address as it is (written as
 *  IPv6 too), an IPv6 address by its /64, whichever way it is written. */
export function networkOf(ip: string): string {
  const a = ip.trim().toLowerCase();
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  if (v4) return v4[1]!;
  if (!a.includes(':')) return a;
  const words = (s: string) => (s ? s.split(':').flatMap((w) => (w.includes('.') ? ['0', '0'] : [w])) : []);
  const [head = '', tail] = a.split('::');
  const all = tail === undefined ? words(head) : [...words(head), ...Array<string>(Math.max(0, 8 - words(head).length - words(tail).length)).fill('0'), ...words(tail)];
  return `${all.slice(0, 4).map((w) => (Number.parseInt(w, 16) || 0).toString(16)).join(':')}::/64`;
}

/** Six digits from crypto.getRandomValues, without modulo bias: a 32-bit draw at or above
 *  4,294,000,000, the most a whole number of millions fits under 2^32, is drawn again. */
function drawCode(): string {
  const one = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(one);
    if (one[0]! < 4_294_000_000) return String(one[0]! % 1_000_000).padStart(6, '0');
  }
}

/** Every call that writes drops the counts older than a day, in the same batch (limits_at). */
const sweep = (db: D1Database, now: number) => db.prepare(`DELETE FROM limits WHERE at <= ?`).bind(now - DAY);

/** What a code is compared with when there is none to take: the hash of no code, so that a miss is
 *  the same work whether anyone holds the address or not. */
const NO_CODE = '0'.repeat(64);

/** Gives back the wrong try a request counted before it compared, when what it compared was right. */
const giveBack = (db: D1Database, key: string, at: number) =>
  db.prepare(`DELETE FROM limits WHERE rowid = (SELECT rowid FROM limits WHERE key = ? AND at = ? LIMIT 1)`).bind(key, at);

/** Ask for a code for `email` from `network`. A code for the address of someone in a hunt, kept
 *  as a keyed hash in place of any before it, to mail after the reply (`mail`; `hunts`: each hunt of
 *  theirs in the order of their hunts, at most eight, by its name, and who added them to it, null when they
 *  added themselves). For any other address, nothing
 *  to mail (`quiet`), and the page draws the same. Past a limit, `wait`, for every address alike:
 *  the site's mails run out for all. Every ask is counted against its address and its network.
 *  One batch, of the same statements for every address, checks the limits and counts the ask, so
 *  asks sent at the same moment are counted one after another, never all against one count. */
export async function askCode(env: Env, email: string, network: string, now: number):
  Promise<{ mail: { to: string; code: string; hunts: Array<{ hunt: string; inviter: string | null }> } } | 'quiet' | 'wait'> {
  const db = env.DB;
  const to = addressOf(email);
  // A code is drawn and hashed for every address, so that none is answered sooner than another.
  const code = drawCode();
  const hash = await codeHash(env.SESSION_SECRET, to, code);
  // ?1 the address's count, ?2 the network's, ?3 the address, ?4 now, ?5 15 minutes ago, ?6 a day ago, ?7 an hour ago.
  const args = [`code:addr:${to}`, `code:net:${network}`, to, now, now - CODE_FOR, now - DAY, now - HOUR];
  const held = `EXISTS (SELECT 1 FROM people p JOIN members m ON m.person_id = p.id AND m.removed_at IS NULL JOIN hunts h ON h.id = m.hunt_id
                        WHERE p.email = ?3 AND p.removed_at IS NULL)`;
  const under = `(SELECT COUNT(*) FROM limits WHERE key = ?1 AND at > ?5) < ${LIMIT.addr15} AND (SELECT COUNT(*) FROM limits WHERE key = ?1 AND at > ?6) < ${LIMIT.addrDay}
                 AND (SELECT COUNT(*) FROM limits WHERE key = ?2 AND at > ?7) < ${LIMIT.netHour} AND (SELECT COUNT(*) FROM limits WHERE key = 'mail:site' AND at > ?6) < ${LIMIT.mailDay}`;
  const [, , counted, mailTo] = await db.batch([
    sweep(db, now),
    // The code, for an address someone holds. Written before the ask is counted, so that both read
    // the counts as they were.
    db.prepare(`INSERT INTO codes (email, hash, at, tries, used_at) SELECT ?3, ?8, ?4, 0, NULL WHERE ${held} AND ${under}
                ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, at = excluded.at, tries = 0, used_at = NULL`).bind(...args, hash),
    // The ask, against its address and its network; its mail, against the site's day.
    db.prepare(`INSERT INTO limits (key, at) SELECT k, ?4 FROM (SELECT ?1 AS k UNION ALL SELECT ?2 UNION ALL SELECT 'mail:site' WHERE ${held})
                WHERE ${under}`).bind(...args),
    db.prepare(`SELECT h.name AS hunt, CASE WHEN i.id <> p.id THEN i.name END AS inviter
                FROM people p JOIN members m ON m.person_id = p.id AND m.removed_at IS NULL JOIN hunts h ON h.id = m.hunt_id LEFT JOIN people i ON i.id = m.added_by
                WHERE p.email = ? AND p.removed_at IS NULL ORDER BY m.for_them DESC, m.joined, m.hunt_id LIMIT 8`).bind(to),
  ]);
  if (!counted!.meta.changes) return 'wait';
  const hunts = (mailTo!.results as Array<{ hunt: string; inviter: string | null }>).map((w) => ({ hunt: w.hunt, inviter: w.inviter }));
  return hunts.length ? { mail: { to, code, hunts } } : 'quiet';
}

/** Check a code for `email`, typed on `network`: the person it signs in, once; `wrong`; `expired`
 *  when its 15 minutes are over or it was used; `wait` when the network has tried 30 wrong codes
 *  in the hour. A try is taken before the code is compared, so no number of tries at once gets
 *  past the fifth. A wrong code is answered from when the address was asked for alone (its count),
 *  never from what is left of a code: an address nobody holds, a person removed and a code used
 *  answer alike, so a check says nothing about who is invited. One batch, of the same statements
 *  for every address, counts the try against the network's limit and takes one of the code's tries
 *  before anything is compared, and a code is compared whether there is one or not: a miss costs
 *  every address one call. Only the right code is told it was used, or gets a second call. */
export async function checkCode(env: Env, email: string, code: string, network: string, now: number): Promise<{ person: string } | 'wrong' | 'expired' | 'wait'> {
  const db = env.DB;
  const to = addressOf(email);
  const wrongKey = `wrong:net:${network}`;
  // ?1 the network's count of wrong tries, ?2 an hour ago.
  const under = `(SELECT COUNT(*) FROM limits WHERE key = ?1 AND at > ?2) < ${LIMIT.wrongHour}`;
  const [, asked, took, counted] = await db.batch([
    sweep(db, now),
    db.prepare(`SELECT MAX(at) AS at FROM limits WHERE key = ?`).bind(`code:addr:${to}`),
    db.prepare(`UPDATE codes SET tries = tries + 1 WHERE email = ?3 AND at > ?4 AND ${under} RETURNING hash, tries, used_at`)
      .bind(wrongKey, now - HOUR, to, now - CODE_FOR),
    db.prepare(`INSERT INTO limits (key, at) SELECT ?1, ?3 WHERE ${under}`).bind(wrongKey, now - HOUR, now),
  ]);
  if (!counted!.meta.changes) return 'wait';
  const c = took!.results[0] as { hash: string; tries: number; used_at: number | null } | undefined;
  if (!(await codeMatches(env.SESSION_SECRET, to, code, c?.hash ?? NO_CODE))) {
    const at = (asked!.results[0] as { at: number | null } | undefined)?.at ?? null;
    return at !== null && at > now - CODE_FOR ? 'wrong' : 'expired';
  }
  if (c!.used_at !== null) return 'expired';
  if (c!.tries > CODE_TRIES) return 'wrong';   // five tries ended it before this one
  const [used, who] = await db.batch([
    db.prepare(`UPDATE codes SET used_at = ? WHERE email = ? AND hash = ? AND used_at IS NULL`).bind(now, to, c!.hash),
    db.prepare(`SELECT p.id FROM people p WHERE p.email = ? AND p.removed_at IS NULL
                AND EXISTS (SELECT 1 FROM members m WHERE m.person_id = p.id AND m.removed_at IS NULL)`).bind(to),
    giveBack(db, wrongKey, now),   // the right code was no wrong try
  ]);
  if (!used!.meta.changes) return 'expired';   // used by another try at the same moment
  const person = (who!.results[0] as { id: string } | undefined)?.id;
  return person ? { person } : 'wrong';
}

/** The owner's password (signin.ts), behind the limit a code is behind: once the network has had 30
 *  wrong codes or passwords in the hour, 'wait', right or not, and nothing is compared; a wrong one
 *  counts as a wrong code does. The try is counted, under the limit, before the password is
 *  compared, and given back when it was right: tries sent at the same moment can't pass the limit.
 *  With `owner` (a write on /hunts or Settings that asks for it), the owner's own
 *  wrong tries count too, 30 an hour, from whichever network: one statement counts both or neither.
 *  Signing in counts the network alone, so nobody who is not signed in can wear the owner's count down. */
export async function tryPassword(env: Env, network: string, now: number, right: () => Promise<boolean>, owner?: string): Promise<'ok' | 'wrong' | 'wait'> {
  const db = env.DB;
  const keys = [`wrong:net:${network}`, ...(owner === undefined ? [] : [`wrong:owner:${owner}`])];
  const each = keys.map((_, i) => `SELECT ?${i + 3} AS key`).join(' UNION ALL ');
  const under = keys.map((_, i) => `(SELECT COUNT(*) FROM limits WHERE key = ?${i + 3} AND at > ?2) < ${LIMIT.wrongHour}`).join(' AND ');
  const [, counted] = await db.batch([
    sweep(db, now),
    db.prepare(`INSERT INTO limits (key, at) SELECT key, ?1 FROM (${each}) WHERE ${under}`).bind(now, now - HOUR, ...keys),
  ]);
  if (!counted!.meta.changes) return 'wait';
  if (!(await right())) return 'wrong';
  await db.batch(keys.map((key) => giveBack(db, key, now)));
  return 'ok';
}
