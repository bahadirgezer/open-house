// A home the page of rooms is tested on. It is made up: a corner flat in Voorbeeldstraat, its street to the west, a yard behind it, and a wall to
// the north on which every floor but the ground one is free.

import type { RoomShown, RoomsData, SideNow } from '../lib/rooms.ts';
import type { RoomsView } from './rooms-kit.ts';

export const side = (key: string, az: number, way: string, looks: string, walls: number[][], more: Partial<SideNow> = {}): SideNow => ({ key, az, way, street: false, court: false, looks, walls, ...more });
export const SIDES: SideNow[] = [
  side('0', 0, 'North', 'A block, 19 m', [[-60, 40, 60, 40, 1]]),
  side('90', 90, 'East', 'Gardens, then houses', [[60, -40, 60, 40, 0]]),
  side('180', 180, 'South', 'A yard', [[-60, -40, 60, -40, 0]]),
  side('270s', 270, 'West', 'The street', [[-60, -40, -60, 40, 0]], { street: true }),
];
export const room = (id: string, is: RoomShown['is'], name: string, more: Partial<RoomShown> = {}): RoomShown => ({ id, is, name, floor: null, m2: null, from: 'photos', photos: [], where: null, seen: null, says: null, light: null,
  asked: is.some((k) => ['living', 'dining', 'kitchen', 'bedroom', 'office', 'terrace', 'balcony', 'garden', 'court'].includes(k)), level: 1, denied: false, can: ['0', '90', '180', '270s'], sides: [], guess: false, closed: [], suggested: [], ad: [],
  by: null, end: null, sure: null, left: null, line: '', sun: null, counted: null, plan: false, ...more });
export const photo = (n: number, at: string, more: Partial<RoomsData['photos'][number]> = {}): RoomsData['photos'][number] => ({ n, print: String(n).padStart(32, '0'), src: `https://photos.example/${n}.jpg`, w: 1200, h: 800, in: at,
  window: false, sees: null, shows: null, real: 'photo', of: 'this', flag: null, ...more });

/** Read: a living room on the street, a kitchen that is asked, two bedrooms, a bathroom, a terrace no photo shows. */
export function home(over: Partial<RoomsData> = {}): RoomsData {
  return {
    id: 'house-1', name: 'Voorbeeldstraat 12', back: { href: '/p/house-1#sun', words: 'Home' }, of: 'house-1@100', at: 100, read: 'yes', shows: 'one home', newer: false, all: 9, last: null, lost: null, doubts: [], why: null,
    which: { href: '/p/house-1/rooms?building=', words: 'Choose another building' }, house: false, floor: { shown: 1, top: 3, line: '1st, from the ad' }, sides: SIDES,
    rooms: [
      room('r1', ['living'], 'Living room', { photos: [1, 2], sides: ['270s'], by: 'photos', sure: 95, suggested: ['270s'], line: 'The street is seen through its window in photo 1.', sun: { say: 'Sun from 14:00 in June', evening: null, but: null, points: 20, of: 45, used: true } }),
      room('r2', ['kitchen'], 'Kitchen, white', { photos: [3], suggested: ['180', '90'], ad: ['180'], left: 'unsure', line: 'Its photos suggest east or south, not for certain.' }),
      room('r3', ['terrace'], 'Small terrace by the kitchen', { from: 'words', line: 'Nobody has looked at its side yet. That comes by itself.' }),
      room('r4', ['bedroom'], 'Bedroom, green wall', { photos: [5, 4], sides: ['90'], by: 'photos', sure: 70, suggested: ['90'], sun: { say: 'Sun until 11:00 in June', evening: null, but: null, points: 9, of: 20, used: true } }),
      room('r5', ['bedroom'], 'Bedroom, bunk bed', { photos: [6] }),
      room('r6', ['bathroom'], 'Bathroom', { photos: [7], can: [], line: 'It has no window.' }),
    ],
    photos: [photo(1, 'r1', { window: true, sees: 'the street and parked cars' }), photo(2, 'r1'), photo(3, 'r2', { window: true, sees: 'a brick wall' }), photo(4, 'r4', { real: 'furnished', window: true, sees: 'trees' }),
      photo(5, 'r4', { window: true, sees: 'trees' }), photo(6, 'r5'), photo(7, 'r6'), photo(8, 'plan', { real: 'drawn', w: 800, h: 1200 }), photo(9, 'front', { shows: 'its door' })],
    ground: { lat: 51.05, lon: 3.72, reach: 900, home: [[-60, -40, 60, -40, 60, 40, -60, 40]], houses: [[-60, 50, 60, 50, 60, 200, -60, 200]], streets: [[[-200, -400, -100, -400, -100, 400, -200, 400]]] },
    score: 50, ad: 'https://ads.example/1', ...over,
  };
}
const FIVE: Array<[string, RoomShown['is'], string]> = [['living', ['living'], 'Living room'], ['kitchen', ['kitchen'], 'Kitchen'], ['terrace', ['terrace'], 'Terrace'], ['bedroom', ['bedroom'], 'Bedroom']];
/** The same home before anybody read its photos: the fixed rooms, and one list of photos whose sizes nobody knows. */
export const unread = (over: Partial<RoomsData> = {}, photos = 9): RoomsData => home({ of: '', read: 'soon', shows: null, all: photos, score: null, rooms: FIVE.map(([id, is, name]) => room(id, is, name, { from: 'before' })),
  photos: Array.from({ length: photos }, (_, i) => photo(i + 1, 'unsorted', { print: null, w: null, h: null, of: 'unknown' })), ...over });

export const view = (over: Partial<RoomsView> = {}): RoomsView => ({ here: '/p/house-1/rooms', cur: null, opened: null, adding: false, all: false, naming: null, note: null, state: null, fail: false, told: '', pick: null, id: '', ...over });
