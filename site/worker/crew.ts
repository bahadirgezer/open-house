// Who is in a house hunt, and how its pages name them. A shared hunt, two or more people in it not removed, helpers included,
// says "Not for us", names whoever gave an answer, wrote a note or did a thing in the History, and
// says who reads the notes. A hunt of one keeps its words, but for whose judge a verdict is from,
// and for an answer someone else gave, which any hunt names as theirs.

import type { Env } from './env.ts';
import type { Who } from './people.ts';

export interface Mate { id: string; name: string; forThem: boolean; removed: boolean }
/** A hunt, and everyone ever in it: those it is for first, then by when they joined. */
export interface Crew { hunt: string; name: string; mates: Mate[] }

/** A crew of nobody, for a panel drawn without its extras: every word as a hunt of one says it. */
export const NOBODY: Crew = { hunt: '', name: '', mates: [] };

/** One statement, led by the hunt's key and its own rows of members (members' primary key); never
 *  kept, since a name or a membership changes with nothing to tell the kept numbers. */
export async function crewOf(env: Env, hunt: string): Promise<Crew> {
  const res = await env.DB.prepare(
    `SELECT h.name AS hunt_name, m.person_id AS id, p.name, m.for_them, (m.removed_at IS NOT NULL OR p.removed_at IS NOT NULL) AS removed
     FROM hunts h LEFT JOIN members m ON m.hunt_id = h.id LEFT JOIN people p ON p.id = m.person_id
     WHERE h.id = ?1 ORDER BY m.for_them DESC, m.joined, m.person_id`,
  ).bind(hunt).all<{ hunt_name: string; id: string | null; name: string | null; for_them: number | null; removed: number | null }>();
  return {
    hunt, name: res.results[0]?.hunt_name ?? '',
    mates: res.results.filter((r) => r.id !== null).map((r) => ({ id: r.id!, name: r.name ?? '', forThem: r.for_them === 1, removed: r.removed === 1 })),
  };
}

/** Every hunt's crew in one statement (the switch page and the rail's rows), each
 *  led by its key and its own rows of members, as crewOf reads one: about one row and two a member
 *  for each hunt. Never kept, for crewOf's reason. */
export async function crewsOf(env: Env, hunts: string[]): Promise<Map<string, Crew>> {
  const res = await env.DB.prepare(
    `SELECT h.id AS hunt, h.name AS hunt_name, m.person_id AS id, p.name, m.for_them, (m.removed_at IS NOT NULL OR p.removed_at IS NOT NULL) AS removed
     FROM json_each(?1) j JOIN hunts h ON h.id = j.value LEFT JOIN members m ON m.hunt_id = h.id LEFT JOIN people p ON p.id = m.person_id
     ORDER BY h.id, m.for_them DESC, m.joined, m.person_id`,
  ).bind(JSON.stringify(hunts)).all<{ hunt: string; hunt_name: string; id: string | null; name: string | null; for_them: number | null; removed: number | null }>();
  const out = new Map<string, Crew>(hunts.map((hunt) => [hunt, { hunt, name: '', mates: [] }]));
  for (const r of res.results) {
    const c = out.get(r.hunt);
    if (!c) continue;
    c.name = r.hunt_name;
    if (r.id !== null) c.mates.push({ id: r.id, name: r.name ?? '', forThem: r.for_them === 1, removed: r.removed === 1 });
  }
  return out;
}

/** Two or more people in it, not removed: helpers count. */
export const shared = (c: Crew): boolean => c.mates.filter((m) => !m.removed).length >= 2;

/** Who did a thing, as the reader reads it: "You", their name, or "Someone" for a person the hunt
 *  never held. A removed member keeps their name. */
export function called(c: Crew, person: string | null, me: string): string {
  if (person !== null && person === me) return 'You';
  return c.mates.find((m) => m.id === person)?.name || 'Someone';
}

/** The names of everyone in it, not removed, but the reader, in the order of `mates`. */
export const others = (c: Crew, me: string): string[] => c.mates.filter((m) => !m.removed && m.id !== me).map((m) => m.name);

/** "Dad", "Dad and Lena", "Mom, Dad and Lena". */
export function listed(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** An answer's words, on its button and wherever it is quoted. */
export const thumbWord = (thumb: 1 | -1, c: Crew): string => (thumb === 1 ? 'Worth a visit' : shared(c) ? 'Not for us' : 'Not for me');

/** "Mom & Dad’s", "Lena’s". */
export const possessive = (name: string): string => `${name}’s`;

/** Whether a hunt's name joins several people ("Mom & Dad", "Tom and Eva"): it takes "want" and "search",
 *  where one person's name takes "wants" and "searches". */
export const several = (name: string): boolean => /&| and |,|\+/.test(name);

/** Whose judge a verdict is from: "your" when the hunt is for the reader and the only one for them
 *  ("Yours"); else the hunt's name, "Mom & Dad’s", as a helper reads it. */
export function whose(who: Who, c: Crew): string {
  const forMe = who.hunts.filter((m) => m.forThem);
  return forMe.length === 1 && forMe[0]!.hunt === c.hunt ? 'your' : possessive(c.name);
}


// ---------------------------------------------------------------- the reader's words for a hunt
// Every page says a hunt with these, from the reader's side, and
// from who.hunts alone, which whoIs read: nothing more is read for them.

/** The one hunt that is for the reader: "Yours". With two hunts for them, neither is. */
export function isYours(who: Who, hunt: string): boolean {
  const forMe = who.hunts.filter((m) => m.forThem);
  return forMe.length === 1 && forMe[0]!.hunt === hunt;
}

/** A name as two names are told apart: after NFKC and case folding. */
export const folded = (name: string) => name.normalize('NFKC').toLowerCase();

/** The hunt's name as the reader reads it: two of their hunts said by name with one name are told apart
 *  on the reader's side, the second in their order with " 2" after it ("Lena 2"), the third " 3". The
 *  one that is "Yours" is said so, not by name, and is not counted. No name is refused for a hunt the
 *  renamer isn't in, since that would tell of it. */
function nameOf(who: Who, hunt: string): string {
  const named = who.hunts.filter((m) => !isYours(who, m.hunt));
  const i = named.findIndex((m) => m.hunt === hunt);
  if (i < 0) return '';
  const name = named[i]!.name;
  const before = named.slice(0, i).filter((m) => folded(m.name) === folded(name)).length;
  return before ? `${name} ${before + 1}` : name;
}

/** "Yours", or the hunt's name: the end of a page's title, the switch's words, the strip's lines. */
export const shortName = (who: Who, hunt: string): string => (isYours(who, hunt) ? 'Yours' : nameOf(who, hunt));
/** "your homes", or "Mom & Dad’s homes": whose homes a list shows. */
export const homesOf = (who: Who, hunt: string): string => (isYours(who, hunt) ? 'your homes' : `${possessive(nameOf(who, hunt))} homes`);
/** "you", or "Mom & Dad": whom a control answers for. */
export const forName = (who: Who, hunt: string): string => (isYours(who, hunt) ? 'you' : nameOf(who, hunt));

/** Who is in the hunt with the reader: the others not removed, in the order of `mates`, then "you":
 *  "Mom, Dad and you"; "Just you" when they are alone. */
export function withWhom(c: Crew, me: string): string {
  const rest = others(c, me);
  return rest.length ? listed([...rest, 'you']) : 'Just you';
}

/** Whose the hunt is, and who answers in it: "For you. Just you." or "You help. Mom, Dad and you." */
export function whoseLine(who: Who, c: Crew): string {
  const mine = who.hunts.find((m) => m.hunt === c.hunt)?.forThem ?? false;
  return `${mine ? 'For you.' : 'You help.'} ${withWhom(c, who.person.id)}.`;
}
