// Voorbeeldstraat 12 in Mechelen, box 101, made up, as the run works it out (sun-fixture.json, by tests/made.py, on the street of
// tests/neighbourhood.py): three sides, one of them on the street, first floor. The home the sun's tests stand on, and the shape of its row for any other home a test needs.

import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type { Side } from './sun-kit.ts';

export const FX = JSON.parse(readFileSync(new URL('./sun-fixture.json', import.meta.url), 'utf8')) as { row: Record<string, any> & { sides: Side[] }; plan: Record<string, any> };
export const KEY = '2800|voorbeeldstraat|12|101';
/** Its row, as the run posts it. */
export const rowOf = (at: number) => ({ property_id: 'p_g', looked_up_at: at, address_key: KEY, asked: null, ...FX.row, plan: FX.plan });
/** What the run's reader says of it, as the run posts it: the living room and the kitchen on the street, the bedroom at the back, and a
 *  terrace of which the ad and its photos say another side. */
export const readOf = (at: number, over: Record<string, unknown> = {}) => ({
  property_id: 'p_g', read_at: at, reader: '30c849b6b4f9', building: FX.row.building as string, ads: 1, photos: 3,
  rooms: { living: ['310s'], kitchen: ['310s'], bedroom: ['130'] }, left: { terrace: 'differs' },
  notes: {
    living: { sides: ['310s'], ad: null, says: [], sure: 95, how: 'view', named: null, photos: [[2, 'https://img.test/2.jpg'], [3, 'https://img.test/3.jpg']], why: 'From its window in photo 2 you look over the street at a row of brick houses.' },
    kitchen: { sides: ['310s'], ad: 'agrees', says: [315], sure: 90, how: 'plan', named: null, photos: [[3, 'https://img.test/3.jpg']], why: 'The plan has it beside the living room, on the street.' },
    bedroom: { sides: ['130'], ad: null, says: [], sure: 91, how: 'plan', named: null, photos: [[3, 'https://img.test/3.jpg']], why: 'The plan has it at the back.' },
    terrace: { sides: ['130'], ad: 'differs', says: [225], sure: 93, how: 'view', named: null, photos: [[1, 'https://img.test/1.jpg']], why: 'Photo 1 shows it over the gardens behind the house.' },
  },
  floor: null, floor_from: null, ...over,
});
/** The same as it is kept, without a run to post it. */
export function seedRead(raw: DatabaseSync, id: string, over: Record<string, unknown> = {}): void {
  const r = readOf(1, over) as Record<string, unknown>;
  raw.prepare(`INSERT OR REPLACE INTO sun_read (property_id, read_at, reader, building, ads, photos, at, outline, rooms, left_open, notes, floor, floor_from) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?2, ?4, ?7, ?8, ?9, ?10, ?11)`)
    .run(...[id, r.read_at, r.reader, r.building, r.ads, r.photos, JSON.stringify(r.rooms), JSON.stringify(r.left), JSON.stringify(r.notes), r.floor, r.floor_from] as never[]);
}
/** The print of the test's photo `n`: far from every other's. */
export const printOf = (n: number): string => { let h = (n * 2654435761) >>> 0; return Array.from({ length: 4 }, () => { h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0; return h.toString(16).padStart(8, '0'); }).join(''); };
const shot = (n: number, at: string, over: Record<string, unknown> = {}) => ({ n, print: printOf(n), url: `https://img.test/1/${n}.jpg`, w: 1500, h: 1000, in: at, window: false, sees: null, shows: null, real: 'photo', of: 'this', ...over });
const room = (id: string, is: string[], name: string, over: Record<string, unknown> = {}) => ({ id, is, name, floor: 1, m2: null, from: 'photos', seen: 'white walls', says: null, light: null, why: null, ...over });
/** What the run's reader says of its rooms, as the run posts it: an open living room and kitchen, two bedrooms, the second only on the plan, a bathroom and a terrace, in six photos. */
export const HOME = {
  shows: 'one home',
  rooms: [room('r1', ['living', 'kitchen'], 'Living room and kitchen', { m2: 34, light: 'two tall windows on one wall' }), room('r2', ['bedroom'], 'Bedroom 1'), room('r3', ['bedroom'], 'Bedroom 2', { from: 'plan', seen: null, why: 'Photo 6, the plan, draws two.' }),
    room('r4', ['bathroom'], 'Bathroom'), room('r5', ['terrace'], 'Terrace', { says: 'terras van 8 m2' })],
  photos: [shot(1, 'r1', { window: true, sees: 'gardens and the backs of houses' }), shot(2, 'r1'), shot(3, 'r2'), shot(4, 'r4'), shot(5, 'r5', { window: true, sees: 'gardens' }), shot(6, 'plan', { shows: 'the plan of the flat' })],
  flags: [{ photo: 4, what: 'brown stain on the ceiling' }], missing: [], unsure: [], rang: [], all: 6,
};
export const EDITION = '000000000001';
/** The same, as the run posts it, of an ad with as many photos. */
export const homeRead = (at: number, over: Record<string, unknown> = {}) => ({ property_id: 'p_g', read_at: at, reader: EDITION, ads: { 'site-a:p_g.1': 6 }, why: null, error: null, same: null, trace: { points: 0 }, reading: HOME, ...over });
/** The same as it is kept, without a run to post it. */
export function seedHome(raw: DatabaseSync, id: string, at: number, reading: unknown = HOME, ads: Record<string, number> = {}): void {
  raw.prepare(`INSERT OR REPLACE INTO home_reads (property_id, read_at, reader, ads, at, reading) VALUES (?1, ?2, ?3, ?4, ?2, ?5)`).run(...[id, at, EDITION, JSON.stringify(ads), JSON.stringify(reading)] as never[]);
}
/** What the run's reader says of its sides, by the rooms of the reading of `of`: the living room and the first bedroom at the back, and the terrace of which its photos cannot tell. */
export const sidesRead = (at: number, of: number, over: Record<string, unknown> = {}) => ({
  property_id: 'p_g', read_at: at, reader: '30c849b6b4f9', building: FX.row.building as string, ads: 1, photos: 6, of,
  rooms: { r1: ['130'], r2: ['310s'] }, left: { r3: 'missing', r5: 'unsure' },
  notes: {
    r1: { sides: ['130'], ad: null, says: [], sure: 95, how: 'view', named: null, photos: [1, 2], why: 'Photo 1 looks out over the gardens behind the house, and photo 2 shows the same window.' },
    r2: { sides: ['310s'], ad: 'agrees', says: [315], sure: 91, how: 'plan', named: null, photos: [6], why: 'The plan in photo 6 has it on the street.' },
    r3: { sides: [], ad: null, says: [], sure: null, how: null, named: null, photos: [], why: 'No photo shows it.' },
    r5: { sides: ['130'], ad: null, says: [], sure: 60, how: 'view', named: null, photos: [5], why: 'Photo 5 may be of the back.' },
  },
  looks: { 130: 'Gardens, then houses', '310s': 'The street' }, floor: null, floor_from: null, ...over,
});
/** The number of each of its sides: north-east, south-east, and north-west on the street. */
export const [SIDE, GARDEN, STREET] = [40, 130, 310].map((az) => FX.row.sides.findIndex((s) => s.az === az)) as [number, number, number];

const above = <T extends { first: number; sky: string[] }>(floor: number, k: T): T => ({ ...k, sky: k.sky.map((t, f) => (f < floor ? '' : t)) });
/** The same building beside a lower neighbour: its north-east side is free from the third floor up. */
export const STEPPED: Side[] = FX.row.sides.map((s, n) => (n === SIDE ? { ...above(3, s), walls: s.walls.map((w) => [...w.slice(0, 4), 3]), air: above(3, s.air) } : s));

/** Puts a home's sums in the table as the run's door would, for a test of what is drawn from them. */
export function seedSun(raw: DatabaseSync, id: string, over: Record<string, unknown> = {}): void {
  const r: Record<string, any> = { ...FX.row, plan: FX.plan, ...over };
  const key = (raw.prepare(`SELECT address_key FROM properties WHERE id = ?`).get(id) as { address_key: string | null }).address_key;
  raw.prepare(`INSERT INTO sun (property_id, looked_up_at, version, address_key, asked, building, why, top, back, guessed, x, y, lat, lon, sides, plan) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(...[id, Date.now() - 60_000, key, r.asked ?? null, r.building ?? null, r.why ?? null, r.top ?? null, r.back ?? null, r.guessed ?? 0, r.x, r.y, r.lat, r.lon, r.why ? null : JSON.stringify(r.sides), r.plan ? JSON.stringify(r.plan) : null] as never[]);
}
