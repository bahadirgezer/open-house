// The owner's writes: house hunts, the people in them, their
// addresses. Only /hunts calls these, for the owner (pages/hunts.ts), and Settings for his own
// address. Each answers what it did, or the reason nothing changed, in words. An error thrown here
// names no address and no name: it says which write failed, and how, in the database's words alone.

import type { Env } from './env.ts';
import { passwordMatches } from './lib/session.ts';
import { cleanHuntName, cleanName, PERSON_NAME } from './names.ts';
import { NUMBERS_COLUMNS, numbersOf, type Numbers, type NumbersRow } from './numbers.ts';
import { networkOf, normalEmail, OWNER_HUNT, tryPassword, type Who } from './people.ts';
import { placesIn, type Place } from './lib/places.ts';

/** At most this many hunts, until kind=hunts reads in fewer calls: with 8 a batch of the
 *  run stays within its own 30 calls. */
export const MOST_HUNTS = 8;
/** Said when an address is not one, or someone else holds it: Settings' words (pages/settings.ts). */
export const TAKEN = 'That address is taken or isn’t an address.';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** `u_` or `h_` and 10 of a–z0–9, from crypto.getRandomValues without bias: a byte at or above 252
 *  (36 × 7) is drawn again. Never made from a name. */
export function newId(prefix: 'u_' | 'h_'): string {
  const out: string[] = [];
  const bytes = new Uint8Array(16);
  while (out.length < 10) {
    crypto.getRandomValues(bytes);
    for (const b of bytes) if (b < 252 && out.length < 10) out.push(LETTERS[b % 36]!);
  }
  return prefix + out.join('');
}

/** The owner's password, for a write that lets someone in (making a hunt, adding someone, an
 *  address changed, Settings' own included): null when it is right, else the words to say. Counted
 *  per network and per owner (people.ts tryPassword); never drawn back on the page. */
export async function passwordRefusal(request: Request, env: Env, who: Who, typed: string, now: number): Promise<string | null> {
  const network = networkOf(request.headers.get('cf-connecting-ip') ?? '');
  // An empty password is never the right one, whatever the secret holds (signin.ts).
  const got = await tryPassword(env, network, now, async () =>
    typed !== '' && !!env.SITE_PASSWORD && passwordMatches(env.SESSION_SECRET, typed, env.SITE_PASSWORD), who.person.id);
  return got === 'ok' ? null : got === 'wait' ? 'Too many wrong passwords. Try again in an hour.' : 'That password isn’t right.';
}

/** A write that failed: which one, and the database's kind of failure alone (a UNIQUE, a CHECK…). */
export class WriteFailed extends Error {
  kind: string;
  constructor(what: string, kind: string) {
    super(`${what}: the write failed (${kind})`);
    this.kind = kind;
  }
}

/** Runs a write's batch; a failure is thrown again as a WriteFailed, so no address or name the
 *  statements were bound with, or the database's own words, travel on. */
export async function written(env: Env, what: string, statements: D1PreparedStatement[]): Promise<D1Result[]> {
  try {
    return await env.DB.batch(statements);
  } catch (err) {
    throw new WriteFailed(what, /\b(UNIQUE|CHECK|FOREIGN KEY|NOT NULL|PRIMARY KEY)\b/.exec(String((err as Error)?.message ?? err))?.[1] ?? 'unknown');
  }
}

/** A house hunt, made by the owner: its name cleaned to 9 characters; the numbers a new hunt has, so share 0
 *  and no stations (it is judged in a catch-up only); no guidance and no search, which its own pages
 *  write. The owner is in it for themselves (`for-me`), helping (`help`), or not in it (`out`).
 *  A ninth is refused, in the same statement that makes it. */
export async function makeHunt(env: Env, owner: string, name: string, role: 'for-me' | 'help' | 'out', now: number): Promise<{ hunt: string } | string> {
  const clean = cleanHuntName(name);
  if ('refused' in clean) return clean.refused;
  const hunt = newId('h_');
  const db = env.DB;
  const [made] = await written(env, 'making a house hunt', [
    db.prepare(`INSERT INTO hunts (id, name, made_by, made_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM hunts) < ${MOST_HUNTS}`)
      .bind(hunt, clean.name, owner, now),
    ...(role === 'out' ? [] : [db.prepare(`INSERT INTO members (hunt_id, person_id, for_them, pushes_on, added_by, joined)
      SELECT ?1, ?2, ?3, 1, ?2, ?4 WHERE EXISTS (SELECT 1 FROM hunts WHERE id = ?1)`).bind(hunt, owner, role === 'for-me' ? 1 : 0, now)]),
  ]);
  return made!.meta.changes ? { hunt } : `At most ${MOST_HUNTS} house hunts for now.`;
}

/** Someone in a hunt. Sends nothing: the owner sends them a link, and they sign
 *  in with a code. An address someone on the site holds adds that person, under the name they have:
 *  another name is refused, and nobody is renamed. Someone with no live membership, removed
 *  or out of their last hunt, has every sign-in from before refused, and a removed one comes back.
 *  One batch makes it all, and decides that last part itself, whatever the look before it found. A
 *  person made by another write in between fails the batch, and the add is looked at again: the same
 *  add sent twice is done once, and an address someone else took is refused in words. */
export async function addMember(env: Env, owner: string, hunt: string, p: { email: string; name: string; forThem: boolean; pushes: boolean }, now: number): Promise<'added' | string> {
  const email = normalEmail(p.email);
  if (email === null) return 'That isn’t an email address.';
  const clean = cleanName(p.name, PERSON_NAME);
  if ('refused' in clean) return clean.refused;
  const db = env.DB;
  // The hunt, and whoever on the site holds the address: one row while the hunt exists.
  const look = () => db.prepare(
    `SELECT p.id, p.name, EXISTS (SELECT 1 FROM members m WHERE m.person_id = p.id AND m.hunt_id = h.id AND m.removed_at IS NULL) AS here
     FROM hunts h LEFT JOIN people p ON p.email = ?1 WHERE h.id = ?2`,
  ).bind(email, hunt).first<{ id: string | null; name: string; here: number }>();
  const refusal = (row: { id: string | null; name: string; here: number }) =>
    row.id === null ? null : row.name !== clean.name ? `That address is ${row.name}’s.` : row.here === 1 ? `${row.name} is in this house hunt already.` : null;
  const found = await look();
  if (!found) return 'No such house hunt.';
  const no = refusal(found);
  if (no) return no;
  const person = found.id ?? newId('u_');
  // Someone removed, or in no hunt, by the time this lands, comes back with every sign-in from before
  // refused: the batch decides, whatever the look found (another tab may take them out meanwhile).
  const statements: D1PreparedStatement[] = [found.id === null
    ? db.prepare(`INSERT INTO people (id, email, name, owner, created, welcomed_at) VALUES (?1, ?2, ?3, 0, ?4, NULL)`).bind(person, email, clean.name, now)
    : db.prepare(`UPDATE people SET removed_at = NULL, signed_out_before = MAX(signed_out_before, ?2)
        WHERE id = ?1 AND (removed_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM members WHERE person_id = ?1 AND removed_at IS NULL))`).bind(person, now)];
  statements.push(db.prepare(`INSERT INTO members (hunt_id, person_id, for_them, pushes_on, added_by, joined) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT(hunt_id, person_id) DO UPDATE SET for_them = excluded.for_them, pushes_on = excluded.pushes_on, added_by = excluded.added_by,
      joined = excluded.joined, removed_at = NULL WHERE members.removed_at IS NOT NULL`)
    .bind(hunt, person, p.forThem ? 1 : 0, p.pushes ? 1 : 0, owner, now));
  try {
    await written(env, 'adding someone to a house hunt', statements);
  } catch (err) {
    // The address was taken between the look and the write: the same add sent twice (a double tap)
    // made them already, or someone else holds it now. Looked at again, it is done, or said in words.
    if (!(err instanceof WriteFailed && err.kind === 'UNIQUE' && found.id === null)) throw err;
    const again = await look();
    if (again?.id && again.name === clean.name && again.here === 1) return 'added';
    const said = again && refusal(again);
    if (said) return said;
    throw err;
  }
  return 'added';
}

/** Someone out of a hunt: their membership ends. When it was their last, their next request is
 *  signed out (people.ts whoIs). The owner never leaves their own hunt. */
export async function leaveHunt(env: Env, hunt: string, person: string, now: number): Promise<'left' | string> {
  if (hunt === OWNER_HUNT && await env.DB.prepare(`SELECT 1 FROM people WHERE id = ? AND owner = 1`).bind(person).first()) return 'You stay in your own house hunt.';
  await written(env, 'taking someone out of a house hunt', [
    env.DB.prepare(`UPDATE members SET removed_at = ?3 WHERE hunt_id = ?1 AND person_id = ?2 AND removed_at IS NULL`).bind(hunt, person, now),
  ]);
  return 'left';
}

/** A person's address, Settings' rule: one statement, which saves it only while
 *  nobody else holds it. Anyone's but the owner's also signs them out everywhere: an address is often
 *  changed because a mailbox was lost. */
export async function setEmail(env: Env, person: string, email: string, now: number): Promise<'saved' | string> {
  const address = normalEmail(email);
  if (address === null) return TAKEN;
  const [res] = await written(env, 'changing an address', [env.DB.prepare(
    `UPDATE people SET email = ?1, signed_out_before = CASE WHEN owner = 1 THEN signed_out_before ELSE MAX(signed_out_before, ?3) END
     WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM people WHERE email = ?1 AND id <> ?2)`,
  ).bind(address, person, now)]);
  return res!.meta.changes ? 'saved' : TAKEN;
}

/** Someone off the site: every sign-in of theirs ends at once (people.ts whoIs), and every
 *  membership, so kind=hunts lists them removed. Their address stays. Never the owner. */
export async function removePerson(env: Env, owner: string, person: string, now: number): Promise<'removed' | string> {
  if (person === owner) return 'You can’t remove yourself.';
  await written(env, 'removing someone', [
    env.DB.prepare(`UPDATE people SET removed_at = ?2 WHERE id = ?1 AND owner = 0 AND removed_at IS NULL`).bind(person, now),
    env.DB.prepare(`UPDATE members SET removed_at = ?2 WHERE person_id = ?1 AND removed_at IS NULL
      AND EXISTS (SELECT 1 FROM people WHERE id = ?1 AND owner = 0)`).bind(person, now),
  ]);
  return 'removed';
}

/** For Settings' row "House hunts and people": the hunts, and the people on the site, a removed one not
 *  counted. One statement. */
export async function siteCounts(env: Env): Promise<{ hunts: number; people: number }> {
  const row = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM hunts) AS hunts, (SELECT COUNT(*) FROM people WHERE removed_at IS NULL) AS people`)
    .first<{ hunts: number; people: number }>();
  return row ?? { hunts: 0, people: 0 };
}

/** A hunt as /hunts draws it. `answered`: the homes with a standing answer, for a hunt of one member
 *  (a second person has them judged again); null with two or more. Its people in this
 *  order: for them first, then by when they joined. */
export interface HuntRow {
  id: string; name: string; madeAt: number; numbers: Numbers; answered: number | null;
  /** A judge has read one of its homes: its first sweep is behind it. */
  judged: boolean;
  /** Its places, in their order of importance, with no `was`. */
  places: Place[];
  members: Array<{ person: string; name: string; email: string | null; forThem: boolean; pushes: boolean; joined: number }>;
}
export interface PersonRow { id: string; name: string; email: string | null; owner: boolean; removed: boolean }

/** Every hunt with its numbers, oldest first, and everyone on the site with their live memberships:
 *  two statements, asked together. */
export async function huntsAndPeople(env: Env): Promise<{ hunts: HuntRow[]; people: PersonRow[] }> {
  const [hunts, people] = await Promise.all([
    env.DB.prepare(`SELECT h.id, h.name, h.made_at, h.places, ${NUMBERS_COLUMNS.split(', ').map((c) => `h.${c}`).join(', ')},
        CASE WHEN (SELECT COUNT(*) FROM members m WHERE m.hunt_id = h.id AND m.removed_at IS NULL) = 1
          THEN (SELECT COUNT(DISTINCT r.property_id) FROM reactions r WHERE r.hunt_id = h.id AND r.undone_at IS NULL) END AS answered,
        EXISTS (SELECT 1 FROM verdicts v WHERE v.hunt_id = h.id AND v.current = 1) AS judged
      FROM hunts h`).all<{ id: string; name: string; made_at: number; places: string | null; answered: number | null; judged: number } & NumbersRow>(),
    env.DB.prepare(`SELECT p.id, p.name, p.email, p.owner, p.removed_at, m.hunt_id, m.for_them, m.pushes_on, m.joined
      FROM people p LEFT JOIN members m ON m.person_id = p.id AND m.removed_at IS NULL
      ORDER BY m.for_them DESC, m.joined, p.id`).all<{ id: string; name: string; email: string | null; owner: number; removed_at: number | null;
        hunt_id: string | null; for_them: number | null; pushes_on: number | null; joined: number | null }>(),
  ]);
  const rows = [...hunts.results].sort((a, b) => a.made_at - b.made_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seen = new Map<string, PersonRow>();
  for (const p of people.results) {
    if (!seen.has(p.id)) seen.set(p.id, { id: p.id, name: p.name, email: p.email, owner: p.owner === 1, removed: p.removed_at !== null });
  }
  return {
    hunts: rows.map((h) => ({
      id: h.id, name: h.name, madeAt: h.made_at, numbers: numbersOf(h), answered: h.answered, judged: h.judged === 1, places: placesIn(h.places),
      members: people.results.filter((m) => m.hunt_id === h.id).map((m) => ({
        person: m.id, name: m.name, email: m.email, forThem: m.for_them === 1, pushes: m.pushes_on === 1, joined: m.joined!,
      })),
    })),
    // The owner first, then by name: everyone who has been on the site.
    people: [...seen.values()].sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)),
  };
}
