// The rule of what an ad's event says of its home is written twice: for a home's page over the rows it reads (lib/history.ts), and
// for Unread in SQL (store.ts ASIDE). Here both are asked about the same made-up homes, and must answer alike.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './testdb.ts';
import { ASIDE, STILL_ITS, type EventRow } from '../store.ts';
import { told, type Ad } from './history.ts';

/** Numbers that look drawn by lot and are the same in every run. */
function lot(seed: number) {
  return (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; };
}

test('a home’s page and Unread’s query say the same of every event, on 400 homes made by lot', () => {
  const { raw } = testDb(), draw = lot(27), pick = <T>(of: T[]): T => of[draw(of.length)]!;
  const statuses = ['for_sale', 'under_option', 'sold'], prices = ['', '0', '380000', '390000', '400000', '410000', null];
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_other', 1, 1)`);
  for (let h = 0; h < 400; h++) {
    raw.prepare(`INSERT INTO properties (id, first_seen, last_seen) VALUES (?, 1, 1)`).run(`p_${h}`);
    const keys = Array.from({ length: 1 + draw(4) }, (_, k) => `site-a:${h}x${k}`);
    for (const key of keys) {
      raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, status, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, 'u', '{}', 'h', 'r', ?, ?, ?, 99)`)
        .run(key, draw(12) ? `p_${h}` : 'p_other', key, pick([null, 0, 385000, 400000]), pick([...statuses, null]), draw(6));
    }
    for (let i = draw(14); i >= 0; i--) {
      const kind = pick(['new', 'price', 'price', 'status', 'status', 'status', 'gone', 'relisted', 'photos']);
      const [old, nu] = kind === 'status' ? [pick([...statuses, null]), pick(statuses)] : kind === 'price' ? [pick(prices), pick(prices)] : [null, kind === 'new' || kind === 'relisted' ? pick(prices) : null];
      raw.prepare(`INSERT OR IGNORE INTO events (property_id, listing_key, at, kind, old, new) VALUES (?, ?, ?, ?, ?, ?)`).run(`p_${h}`, draw(15) ? pick(keys) : '', draw(9), kind, old, nu);
    }
  }
  let asked = 0, ads = 0;
  for (let h = 0; h < 400; h++) {
    const id = `p_${h}`;
    const rows = raw.prepare(`SELECT id, property_id, listing_key, at, kind, old, new FROM events WHERE property_id = ? ORDER BY at DESC, id DESC`).all(id) as unknown as EventRow[];
    const held = raw.prepare(`SELECT key, first_seen, status, price FROM listings WHERE property_id = ?`).all(id) as unknown as Ad[];
    const page = told(rows, held).map((e) => [(e as unknown as { id: number }).id, Boolean(e.aside)]);
    const query = raw.prepare(`SELECT e.id, ${ASIDE('e.kind')} AS aside FROM events e WHERE e.property_id = ? AND ${STILL_ITS('e.property_id')} ORDER BY e.at DESC, e.id DESC`)
      .all(id).map((e: any) => [e.id, Boolean(e.aside)]);
    assert.deepEqual(page, query, `${id}: ${JSON.stringify({ rows, held })}`);
    asked += page.length; ads += page.filter(([, aside]) => aside).length;
  }
  assert.ok(asked > 2000 && ads > 300 && ads < asked - 300, `${asked} events, ${ads} of them an ad's alone: enough of both`);
});
