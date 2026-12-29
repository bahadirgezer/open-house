// What a push says and opens, for each reader. The words are made
// from the home as it is when the message goes, never from what its claim said. Someone in one hunt reads
// today's words; someone in two or more reads the hunt's short name first, from their own side (crew.ts shortName).
// No street, no number, no floor, and no hunt the reader is not in: a push shows on a locked phone, and an ntfy topic
// is read by anyone who knows its name. The judges' line ends every push of one home as they wrote it, unless it holds
// a link, an email address or a phone number.
//
// push.ts calls these, and these read the night and the site's address from push.ts, each only inside a function:
// either module may load first.

import type { Env } from './env.ts';
import { euro } from './lib/html.ts';
import { townOf } from './lib/places.ts';
import { shortName } from './crew.ts';
import { brussels, night, SITE } from './push.ts';
import type { Due, Find, Owed, Reader } from './store.ts';
import { withWords } from './lib/price.ts';

const HOUR = 3_600_000;
const NAMED = 5;          // places a push for several homes names; the rest it counts
const LAST_NIGHT = 12 * HOUR;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const and = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
/** Where a home is, by its place's name; a postcode with no name is its number. Never a street. */
const town = (postcode: string | null) => (postcode ? townOf(postcode) ?? postcode : null);
const clockTime = (at: number) => {
  const { hour, minute } = brussels(at);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

/** A home as a push names it: "2 bed in Hombeek", "2 bed", "Hombeek", or null with neither. */
function homeWords(h: { postcode: string | null; bedrooms: number | null }): string | null {
  const where = town(h.postcode);
  return h.bedrooms ? (where ? `${h.bedrooms} bed in ${where}` : `${h.bedrooms} bed`) : where;
}

/** Include the extras in a push. */
const priceOf = (h: { price: number | null; extras?: string | null }): string => (h.price ? [euro(h.price), withWords(h.extras)].filter(Boolean).join(' ') : '');

/** A home's facts as the site writes them: "€ 310.000, 2 bedrooms, 100 m²". */
function factsOf(h: { price: number | null; extras?: string | null; bedrooms: number | null; living_m2: number | null }): string {
  return [
    priceOf(h),
    h.bedrooms === null ? '' : plural(h.bedrooms, 'bedroom'),
    h.living_m2 === null ? '' : `${h.living_m2} m²`,
  ].filter(Boolean).join(', ');
}

/** A link: a scheme, "www.", a word with a dot and any domain followed by a path ("bit.ly/…", "wa.me/…"), a word with a
 *  dot and a domain an ad may name alone (".be", ".com", ".immo", ".xyz"…), or an address written to slip past ("[.]",
 *  "(dot)", "(at)"). */
const LINK = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9][a-z0-9-]*\.[a-z]{2,}\/|\[\.\]|[([](?:dot|at)[)\]]|\b[a-z0-9][a-z0-9-]*\.(?:be|com|net|org|eu|nl|fr|de|lu|uk|io|info|immo|biz|co|app|site|online|shop|house|homes|vlaanderen|brussels|gent|ly|gl|gle|me|ee|xyz|ch|es)\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
/** A phone number: nine digits or more (a Belgian one has nine or ten), with up to three spaces, dots, slashes, dashes,
 *  underscores, middle dots or brackets between. Eight are a date, a year's range or two numbers side by side. */
const PHONE = /\+?\d(?:[\s./()\-–—_·]{0,3}\d){8,}/;

/** The judges' line, or null when it may not go in a push: it holds a link, an email address or a phone number,
 *  which an ad's text can put there (house/judge.py), and a push must never become one to tap or call. */
export function plainLine(why: string | null): string | null {
  const line = why?.trim();
  if (!line || LINK.test(line) || EMAIL.test(line) || PHONE.test(line)) return null;
  return line;
}

/** What a claim says (push.ts claimOpportunities), as someone in one hunt would read it: what How the judges do
 *  counts as an alert. Its line is the judges', as they wrote it: nothing shows a claim's words, and one that said
 *  nothing would read as a mark as told (judges.ts alerts). What anyone reads is pushWords', from the home as it is when
 *  it goes, through plainLine. */
export function opportunityText(f: Find): { title: string; message: string } {
  const what = homeWords(f);
  return { title: what ? `Opportunity: ${what}` : 'A new opportunity', message: [factsOf(f), f.why].filter(Boolean).join('. ') };
}

type Summed = Pick<Due, 'key' | 'at' | 'postcode' | 'bedrooms' | 'price' | 'extras' | 'score'>;
/** Homes best first: the highest score, then the first found, then by key. */
const bestFirst = <H extends Summed>(homes: H[]): H[] => [...homes].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.at - b.at || a.key.localeCompare(b.key));

/** The push for two homes or more: "5 new opportunities", "Best: 2 bed in
 *  Heffen, € 379.000. Also Hombeek, Muizen, Duffel and Lier." The best is the
 *  highest score; the others go by place, best first, a place with two of them said once with
 *  how many. When every one of them waited through the night that just ended, everyone's (22:00 to 08:00:
 *  quiet hours of one's own come later), it says when they were found. Numbers as the site writes them; no street. */
export function summary(env: Env, homes: Summed[], now: number): { title: string; message: string } {
  const [best, ...others] = bestFirst(homes);
  const head = [homeWords(best!) ?? 'a home', priceOf(best!)].filter(Boolean).join(', ');
  const counts = new Map<string, number>();
  let unnamed = 0;
  for (const h of others) {
    const place = town(h.postcode);
    if (place) counts.set(place, (counts.get(place) ?? 0) + 1);
    else unnamed++;
  }
  const places = [...counts];
  const twice = places.some(([, n]) => n > 1);
  const also = places.slice(0, NAMED).map(([place, n]) => (twice ? `${n} in ${place}` : place));
  const more = unnamed + places.slice(NAMED).reduce((sum, [, n]) => sum + n, 0);
  if (more) also.push(`${more} more`);
  let found = '';
  if (homes.every((h) => night(env, h.at) && now - h.at < LAST_NIGHT)) {
    const times = homes.map((h) => h.at).sort((a, b) => a - b);
    const [first, last] = [clockTime(times[0]!), clockTime(times[times.length - 1]!)];
    found = `, ${homes.length === 2 ? 'both' : 'all'} found ${first === last ? `at ${first}` : `between ${first} and ${last}`}`;
  }
  return { title: `${homes.length} new opportunities`, message: `Best: ${head}. Also ${and(also)}${found}.` };
}

/** One message to one reader, for one of their hunts: what it says, and where a tap leads.
 *  - One home: "Opportunity: 2 bed in Heffen", or for someone in two or more hunts the hunt's short name in place of
 *    "Opportunity" ("Mom & Dad: 2 bed in Hombeek"); its facts, then the judges' line where it may go (plainLine). It
 *    opens its page on its hunt's panel, /p/<id>?c=<hunt>&via=push, by the key its delivery has now.
 *  - Two or more: summary's words, the short name first for someone in two or more. For someone in one hunt they open
 *    Today; for someone in two or more, the best of them on that hunt's panel: a list's `c` would
 *    move the tab's hunt, which a push never does.
 *  A reader the site no longer holds reads them as someone in one hunt: their message goes nowhere (push.ts deliver). */
export function pushWords(env: Env, reader: Reader | undefined, hunt: string, homes: Owed[], now: number): { title: string; message: string; click: string } {
  const who = reader?.who;
  const named = (who && who.hunts.length > 1 ? shortName(who, hunt) : '') || null;
  const panel = (key: string) => `${SITE}/p/${key}?c=${hunt}&via=push`;
  if (homes.length === 1) {
    const h = homes[0]!;
    const what = homeWords(h);
    const title = named ? `${named}: ${what ?? 'a new opportunity'}` : what ? `Opportunity: ${what}` : 'A new opportunity';
    return { title, message: [factsOf(h), plainLine(h.why)].filter(Boolean).join('. '), click: panel(h.key) };
  }
  const said = summary(env, homes, now);
  return { title: named ? `${named}: ${said.title}` : said.title, message: said.message, click: named ? panel(bestFirst(homes)[0]!.key) : `${SITE}/?via=push` };
}
