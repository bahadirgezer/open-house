// Several reads asked together are one call to the database, and each gets its own rows back.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedVerdicts, testDb } from './testdb.ts';
import { many } from './db.ts';

test('reads asked together cost one call, and come back in the order asked', async () => {
  const { env, calls } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'no', 10, 1000]]);
  calls();
  const [homes, verdicts, none] = await many(env.DB, [
    env.DB.prepare('SELECT id FROM properties ORDER BY id'),
    env.DB.prepare('SELECT property_id, tier FROM verdicts WHERE tier = ? ORDER BY property_id').bind('no'),
    env.DB.prepare(`SELECT id FROM properties WHERE id = 'p_none'`),
  ]);
  assert.equal(calls(), 1);
  assert.deepEqual(homes, [{ id: 'p_a' }, { id: 'p_b' }]);
  assert.deepEqual(verdicts, [{ property_id: 'p_b', tier: 'no' }]);
  assert.deepEqual(none, []);
});

test('asking for nothing calls nothing', async () => {
  const { env, calls } = testDb();
  calls();
  assert.deepEqual(await many(env.DB, []), []);
  assert.equal(calls(), 0);
});

test('a batch that writes still reports what it changed, and a failing statement undoes the batch', async () => {
  const { env, raw } = testDb({ hold: false });
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const res = await env.DB.batch([env.DB.prepare(`UPDATE properties SET price = 1 WHERE id = 'p_a'`), env.DB.prepare('SELECT price FROM properties')]);
  assert.equal(res[0]!.meta.changes, 1);
  assert.deepEqual(res[1]!.results, [{ price: 1 }]);
  await assert.rejects(env.DB.batch([env.DB.prepare(`UPDATE properties SET price = 2 WHERE id = 'p_a'`), env.DB.prepare('SELECT nothing FROM nowhere')]));
  assert.equal((raw.prepare(`SELECT price FROM properties WHERE id = 'p_a'`).get() as { price: number }).price, 1);
});

// ---------------------------------------------------------------- reads asked in the same moment

import { together } from './db.ts';

const twelve = async () => {
  const made = testDb({ hold: false });   // these write by hand through the surface they test
  await seedVerdicts(made.env, Array.from({ length: 12 }, (_, i) => [`p_${i}`, ['opportunity', 'maybe', 'no'][i % 3]!, 90 - i * 5, 1000] as [string, string, number, number]));
  made.calls();
  return { ...made, db: together(made.env.DB) };
};

test('reads asked in the same moment go as one call, and each asker gets its own answer', async () => {
  const { db, calls } = await twelve();
  const asked = await Promise.all([
    db.prepare('SELECT id FROM properties WHERE id = ?').bind('p_3').first(),
    db.prepare('SELECT id FROM properties WHERE id = ?').bind('p_none').first(),
    db.prepare('SELECT COUNT(*) AS n FROM properties').first<{ n: number }>(),
    db.prepare('SELECT id FROM properties WHERE id IN (?, ?) ORDER BY id').bind('p_1', 'p_2').all(),
    ...Array.from({ length: 12 }, (_, i) => db.prepare('SELECT tier FROM verdicts WHERE property_id = ?').bind(`p_${i}`).first<{ tier: string }>()),
  ]);
  assert.equal(calls(), 1);
  assert.deepEqual(asked.slice(0, 3), [{ id: 'p_3' }, null, { n: 12 }]);
  assert.deepEqual((asked[3] as { results: unknown[] }).results, [{ id: 'p_1' }, { id: 'p_2' }]);
  assert.deepEqual(asked.slice(4).map((v) => (v as { tier: string }).tier), Array.from({ length: 12 }, (_, i) => ['opportunity', 'maybe', 'no'][i % 3]));
});

test('a read asked alone is one plain call, and reads asked one after the other are one call each', async () => {
  const { db, calls } = await twelve();
  assert.deepEqual(await db.prepare(`SELECT id FROM properties WHERE id = 'p_0'`).first(), { id: 'p_0' });
  assert.equal(calls(), 1);
  await db.prepare('SELECT 1 AS a').first();
  await db.prepare('SELECT 2 AS a').first();
  assert.equal(calls(), 2);
});

test('a write is never held back or mixed in: it runs when asked and says what it changed', async () => {
  const { db, raw, calls } = await twelve();
  const [read, wrote, back] = await Promise.all([
    db.prepare(`SELECT price FROM properties WHERE id = 'p_0'`).first<{ price: number }>(),
    db.prepare(`UPDATE properties SET price = 1 WHERE id = 'p_0'`).run(),
    db.prepare(`UPDATE properties SET price = price + 1 WHERE id = 'p_1' RETURNING price`).all(),
  ]);
  assert.equal(wrote.meta.changes, 1);
  assert.deepEqual(back.results, [{ price: 410001 }]);
  assert.equal(read!.price, 410000, 'asked before the write, so it sees the row as it was');
  assert.equal(calls(), 3, 'the read, and each write on its own');
  assert.equal((raw.prepare(`SELECT price FROM properties WHERE id = 'p_0'`).get() as { price: number }).price, 1);
});

test('one column of the first row is asked the plain way', async () => {
  const { db } = await twelve();
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM properties').first('n'), 12);
});

test('a batch built from statements made here is passed on as a batch', async () => {
  const { db, raw, calls } = await twelve();
  const res = await db.batch([db.prepare(`UPDATE properties SET price = ? WHERE id = 'p_0'`).bind(7), db.prepare(`UPDATE properties SET price = ? WHERE id = 'p_1'`).bind(8)]);
  assert.deepEqual(res.map((r) => r.meta.changes), [1, 1]);
  assert.equal(calls(), 1);
  assert.deepEqual(raw.prepare(`SELECT price FROM properties WHERE id IN ('p_0', 'p_1') ORDER BY id`).all().map((r) => (r as { price: number }).price), [7, 8]);
});

test('a read that fails fails for everyone asked with it, with the database\'s own words, and the next reads work', async () => {
  const { db } = await twelve();
  const results = await Promise.allSettled([db.prepare('SELECT id FROM properties LIMIT 1').first(), db.prepare('SELECT id FROM nowhere').first()]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  assert.match(String((results[1] as PromiseRejectedResult).reason), /nowhere/);
  assert.deepEqual(await db.prepare(`SELECT id FROM properties WHERE id = 'p_0'`).first(), { id: 'p_0' });
});

test('what is asked in one moment reaches the database in the order asked: a read before a write sees the rows as they were', async () => {
  for (const write of ['run', 'batch', 'returning'] as const) {
    const { db, raw } = await twelve();
    const price = () => db.prepare(`SELECT price FROM properties WHERE id = 'p_0'`).first<{ price: number }>();
    const set = `UPDATE properties SET price = 1 WHERE id = 'p_0'`;
    const [before, , after] = await Promise.all([
      price(),
      write === 'run' ? db.prepare(set).run() : write === 'batch' ? db.batch([db.prepare(set)]) : db.prepare(`${set} RETURNING price`).all(),
      price(),
    ]);
    assert.equal(before!.price, 410000, `${write}: the read asked first`);
    assert.equal(after!.price, 1, `${write}: the read asked after`);
    assert.equal((raw.prepare(`SELECT price FROM properties WHERE id = 'p_0'`).get() as { price: number }).price, 1);
  }
});

test('a statement that opens with WITH and writes is a write: never sent with the reads, and a read that fails beside it undoes nothing', async () => {
  const { db, raw } = await twelve();
  const results = await Promise.allSettled([
    db.prepare(`WITH one AS (SELECT 'p_0' AS id) UPDATE properties SET price = 5 WHERE id IN (SELECT id FROM one)`).all(),
    db.prepare('SELECT id FROM nowhere').first(),
  ]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.equal((raw.prepare(`SELECT price FROM properties WHERE id = 'p_0'`).get() as { price: number }).price, 5);
  // and a WITH that only reads is still sent with the other reads
  const { db: again, calls } = await twelve();
  await Promise.all([again.prepare(`WITH one AS (SELECT 'p_0' AS id) SELECT id FROM one`).all(), again.prepare('SELECT 1 AS a').first()]);
  assert.equal(calls(), 1);
});
