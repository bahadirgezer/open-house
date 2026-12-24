// The sides of a building by what they are kept on, and which of them a home has on a floor. Small, and of no table: both the rooms (rooms.ts) and
// the sums that are kept (sun.ts) stand on it.

import type { Side } from './sun-kit.ts';

export const AT_STREET = 14;     // metres straight out to a street: a side this near stands on it (house/sun/building.py)

/** What a room is kept on: the way a side faces, whether it is on the street, and its courtyard. Never the side's number: new sums
 *  may count the sides anew, and a room set by hand stays where it was put. */
export const keyOf = (s: Side): string => `${s.az}${onStreet(s) ? 's' : ''}${s.court ? `c${s.court}` : ''}`;
export const onStreet = (s: Side): boolean => s.street !== null && s.street <= AT_STREET;
export const turned = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** The side a key means now: the one that faces nearest its way, street or not as it was, within 45 degrees; -1 when there is none. */
export function sideOf(key: string, sides: Side[]): number {
  const m = /^(\d{1,3})(s?)(?:c(\d{1,2}))?$/.exec(key);
  if (!m) return -1;
  const fits = sides.map((s, n) => ({ n, by: turned(s.az, Number(m[1])), like: onStreet(s) === (m[2] === 's') && s.court === Number(m[3] ?? 0) }))
    .filter((q) => q.like && q.by <= 45).sort((a, b) => a.by - b.by);
  return fits[0]?.n ?? -1;
}

/** The first floor a side is free on: above it nothing stands against the lowest of its walls. */
export const freeFrom = (s: Side): number => Math.min(...s.walls.map((w) => w[4]!));
/** The sides a home has, by their number: of a flat those free on its floor; of a house all, since it is on every floor. */
export const sidesOn = (sides: Side[], floor: number, house: boolean): number[] => sides.flatMap((s, n) => (house || freeFrom(s) <= floor ? [n] : []));
