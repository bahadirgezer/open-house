// One row per address. The homes at one street and number fold into one row of
// a list, and the row opens the address (pages/address.ts). Which homes fold is said by the site's
// own key of an address (lib/address.ts addressKey: postcode|street|number|box, each part folded),
// cut before its box: a building's key. Nothing here guesses: two homes fold only when their keys
// say the same postcode, street and number, and a home without a key is a row of its own.
//
// At an address, the homes are told apart as flats: the homes with one price and one energy
// label that the rules asked about as pairs (Same home?, match_candidates), and that he has not
// called two homes. Each flat can be answered at once ("One flat, three ads").

/** The characters a box may hold in a key (address.ts foldBox): the key without them at its end
 *  ends with the "|" before its box, and is its building's. */
export const BOX_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz./-';

/** The building of a key: "1080|chaussee de l exemple|26|0405" is "1080|chaussee de l exemple|26|". */
export const buildingOf = (key: string): string => key.replace(/[0-9a-z./-]*$/, '');

/** The same, in SQL, for the home `p`: NULL without a key. */
export const BUILDING = (p: string) => `rtrim(${p}.address_key, '${BOX_CHARS}')`;

const PART = /^[0-9a-z]+(?:[ -][0-9a-z]+)*$/;

/** The parts of a building's key: its postcode, its street folded, its number folded; null for
 *  anything that is not one. */
function partsOf(building: string): [string, string, string] | null {
  const m = /^(\d{4})\|([0-9a-z]+(?: [0-9a-z]+)*)\|([0-9a-z]+(?:-[0-9a-z]+)*)\|$/.exec(building);
  return m ? [m[1]!, m[2]!, m[3]!] : null;
}

/** The address page of a building: "/address/1080/chaussee-de-l-exemple/26". A street's name is
 *  folded to words of letters and digits, so its spaces can be written as hyphens and read back;
 *  the number keeps its own hyphens (47-49) in a part of its own. Null for a key it cannot be. */
export function addressPath(building: string): string | null {
  const p = partsOf(building);
  return p ? `/address/${p[0]}/${p[1].replace(/ /g, '-')}/${p[2]}` : null;
}

/** The address page's path, back as the building's key; null when it is not one. */
export function buildingOfPath(code: string, street: string, number: string): string | null {
  if (!/^\d{4}$/.test(code) || !PART.test(street) || street.includes(' ') || !PART.test(number) || number.includes(' ')) return null;
  return `${code}|${street.replace(/-/g, ' ')}|${number}|`;
}

/** A row's anchor for a building, where a way back lands (TRAIL): letters, digits, hyphens and
 *  "_" between the parts, which neither part holds. */
export function foldAnchor(building: string): string {
  const p = partsOf(building);
  return p ? `r-a${p[0]}_${p[1].replace(/ /g, '-')}_${p[2]}` : `r-a${building.replace(/[^0-9a-z]+/g, '-')}`;
}

/** What a flat is told apart by: its price and its energy label. */
export interface FlatHome { id: string; price: number | null; epc: string | null }

/** The homes as flats: homes with one price and one energy label, linked by a pair the rules
 *  raised between them (`links`, pairs he has not called two homes). The flats come in the
 *  order of their first home in `homes`, and the homes of each in that order too. */
export function flatsOf<T extends FlatHome>(homes: T[], links: Array<[string, string]>): T[][] {
  const at = new Map(homes.map((h, i) => [h.id, i]));
  const up = homes.map((_, i) => i);
  const root = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]!]!; i = up[i]!; } return i; };
  for (const [a, b] of links) {
    const [i, j] = [at.get(a), at.get(b)];
    if (i === undefined || j === undefined || i === j) continue;
    const [x, y] = [homes[i]!, homes[j]!];
    if (x.price !== y.price || x.epc !== y.epc) continue;
    const [ri, rj] = [root(i), root(j)];
    if (ri !== rj) up[Math.max(ri, rj)] = Math.min(ri, rj);
  }
  const flats = new Map<number, T[]>();
  homes.forEach((h, i) => { const r = root(i); (flats.get(r) ?? flats.set(r, []).get(r)!).push(h); });
  return [...flats.values()];
}

/** What the homes of a fold are called: flats, houses, or homes when they are of both kinds or
 *  do not say. */
export function nounOf(types: Array<string | null>): 'flat' | 'house' | 'home' {
  if (types.length && types.every((t) => t === 'apartment')) return 'flat';
  if (types.length && types.every((t) => t === 'house')) return 'house';
  return 'home';
}
