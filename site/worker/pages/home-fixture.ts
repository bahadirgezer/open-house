// A home to test its pages on (rooms.test.ts, sun.test.ts, which-building.test.ts): Voorbeeldstraat 12, read, with the sides of the building in
// lib/sun-fixture.ts, which nobody lives in, and two people in one hunt. On real SQL, through the same doors as a run's.

import assert from 'node:assert/strict';
import { FX, HOME, seedHome, seedSun, SIDE, GARDEN, STREET, sidesRead } from '../lib/sun-fixture.ts';
import { browse, post, postAsIs, seedPerson, session, spokenText, testDb } from '../lib/testdb.ts';
import type { RoomsData } from '../lib/rooms.ts';
import { keyOf } from '../lib/sun.ts';
import { roomsKit, type PageTouch, type RoomsAnswer } from '../map/rooms-kit.ts';
import { OWNER } from '../people.ts';

export const NOW = Date.now(), OF = NOW - 100_000, ADA = 'u_ada0000000', R = roomsKit();
/** Its sides, round the compass from the north; the last is on the street. */
export const KEYS = FX.row.sides.map(keyOf), [NE, SE, NW] = [KEYS[SIDE]!, KEYS[GARDEN]!, KEYS[STREET]!];
export type Answer = RoomsAnswer;
/** What is another than usual. `null`: it has none of that. `failed`: its last reading said nothing. `ad`: what the ad says besides its photos. */
export interface Made { sun?: Record<string, unknown> | null; read?: unknown; sides?: Record<string, unknown> | null; facts?: Record<string, unknown>; ad?: Record<string, unknown>; photos?: number; failed?: boolean }

export async function roomsHome({ sun = {}, read = HOME, sides = {}, facts = {}, ad = {}, photos = 6, failed = false }: Made = {}) {
  const m = testDb({ anywhere: true });
  assert.equal((await post(m.env, '/api/run/start', { id: 'r_1', kind: 'normal', started: NOW - 1000 })).status, 200);
  const p = { street: 'Voorbeeldstraat', number: '12', box: null, postcode: '2800', type: 'apartment', status: 'for_sale', ...facts } as Record<string, string | null>, gone = p.status === 'gone';
  m.raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, status, address_key, first_seen, last_seen) VALUES ('p_a', ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
    .run(p.postcode!, p.street!, p.number!, p.box!, p.type!, p.status!, p.number ? `${p.postcode}|voorbeeldstraat|12|${p.box ?? ''}` : null, NOW);
  m.raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, missed_runs, gone, first_seen, last_seen) VALUES ('site-a:1', 'p_a', 'site-a', '1', 'https://portal.test/ad', ?, 'h', 'h', ?, ?, 1, 1)`)
    .run(JSON.stringify({ photos: Array.from({ length: photos }, (_, i) => `https://img.test/1/${i + 1}.jpg`), ...ad }), gone ? 3 : 0, Number(gone));
  if (sun) seedSun(m.raw, 'p_a', sun);
  if (read) seedHome(m.raw, 'p_a', OF, read, { 'site-a:1': photos });
  if (failed) m.raw.prepare(`INSERT INTO home_reads (property_id, read_at, reader, ads, why) VALUES ('p_a', ?, '000000000001', '{}', 'answer')`).run(OF);
  if (read && sides && sun && !sun.why) {
    const r = await postAsIs(m.env, '/api/rooms', { contract: 2, run: 'r_1', rows: [{ ...sidesRead(NOW - 90_000, OF), property_id: 'p_a', ...sides }] });
    assert.match(await r.text(), /"stored":1/);
  }
  seedPerson(m.raw, { id: ADA, email: 'ada@example.com', name: 'Ada' });
  m.raw.prepare(`INSERT INTO members (hunt_id, person_id, for_them, joined) SELECT id, ?, 1, 2 FROM hunts LIMIT 1`).run(ADA);
  const cookies: Record<string, string> = { [OWNER]: await session(m.env), [ADA]: await session(m.env, ADA) };
  const see = (path = '/p/p_a/rooms', live = false, as = OWNER) => browse(m.env, path, { headers: { cookie: cookies[as]!, ...(live ? { 'x-live': '1' } : {}) } });
  const html = async (path = '/p/p_a/rooms', as = OWNER) => { const r = await see(path, false, as); assert.equal(r.status, 200, path); return r.text(); };
  /** The home as its page's script reads it. */
  const data = async (path = '/p/p_a/rooms', as = OWNER) => { const r = await see(path, true, as); assert.equal(r.status, 200, path); return await r.json() as Answer; };
  const send = (fields: Array<[string, string]>, live = true, as = OWNER, path = '/p/p_a/rooms') => browse(m.env, path, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual', headers: { cookie: cookies[as]!, ...(live ? { 'x-live': '1' } : {}) } });
  /** A touch as the page sends it: with the room as `d` shows it. */
  const tap = (d: RoomsData, t: PageTouch, live = true, as = OWNER) => send(R.fields(d, t), live, as);
  /** The home after a touch that is kept. */
  const after = async (t: PageTouch, d?: RoomsData, as = OWNER) => { const r = await tap(d ?? await data(), t, true, as); assert.equal(r.status, 200, JSON.stringify(t)); return await r.json() as Answer; };
  /** How many homes a person has said something of. */
  const kept = () => (m.raw.prepare(`SELECT COUNT(*) AS n FROM sun_set`).get() as { n: number }).n;
  return { ...m, see, html, data, send, tap, after, kept };
}
/** A new building as it is sold: drawings of several of its flats, and what is known of this one's rooms is what the ad says of them. */
export const DRAWN = { ...HOME, shows: 'several homes', photos: HOME.photos.map((p) => ({ ...p, in: 'unclear', window: false, sees: null, shows: null, real: 'drawn', of: 'unknown' })),
  rooms: [['r1', 'living', 'Living room'], ['r2', 'bedroom', 'Bedroom'], ['r3', 'terrace', 'Terrace']].map(([id, is, name]) => ({ id, is: [is], name, floor: null, m2: null, from: 'words', seen: null, says: null, light: null, why: null })) };
/** What a run writes of it: no side, and what the ad says of one. */
export const UNSEEN = { rooms: {}, left: { r1: 'missing', r2: 'missing', r3: 'missing' }, looks: {}, notes: Object.fromEntries([['r1', []], ['r2', []], ['r3', [180]]].map(([id, says]) => [id, { says, why: 'No photo shows which side it is on.', photos: [] }])) };
/** What one reads of a page's part with its script: not the forms of a page without, nor what a list of the phone's own holds. */
export const wordsOf = (part: string): string => spokenText(part.replace(/<(script|style|noscript|select)[\s\S]*?<\/\1>/g, '').replace(/></g, '> <')).replace(/\s+/g, ' ').trim();
/** The words of the page of rooms, from its bar on. */
export const roomsWords = (html: string): string => wordsOf(html.slice(html.indexOf('<div class="rms')));
/** What the page of rooms was drawn from, as it carries it. */
export const carried = (html: string): { data: RoomsData; cur: string | null; asked: boolean } => JSON.parse(/<script type="application\/json" id="rooms-is">([\s\S]*?)<\/script>/.exec(html)![1]!);
