// The database as the site calls it, over a file of SQLite (d1.mjs).

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { d1, split } from './d1.mjs';

function made() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE homes (id INTEGER PRIMARY KEY, name TEXT UNIQUE, sold INTEGER); CREATE TABLE log (what TEXT);
           CREATE TRIGGER told AFTER UPDATE ON homes BEGIN INSERT INTO log VALUES ('one'), ('two'); END;
           INSERT INTO homes (name, sold) VALUES ('a', 0), ('b', 0), ('c', 1)`);
  return db;
}

test('a statement answers as Cloudflare’s database does: rows, one row, one value of it, or none', async () => {
  const db = d1(made()), by = db.prepare('SELECT id, name FROM homes WHERE sold = ?1 ORDER BY id');
  assert.deepEqual((await by.bind(0).all()).results, [{ id: 1, name: 'a' }, { id: 2, name: 'b' }]);
  assert.deepEqual(await by.bind(1).first(), { id: 3, name: 'c' });
  assert.equal(await by.bind(1).first('name'), 'c');
  assert.equal(await by.bind(7).first(), null);
  assert.equal(await by.bind(7).first('name'), null);
  await assert.rejects(by.bind(1).first('nane'), /D1_ERROR: Column not found \(nane\)/);
  assert.equal(Object.getPrototypeOf(await by.bind(1).first()), Object.prototype, 'a plain object, which can be sent as JSON and compared');
  assert.deepEqual((await by.bind(true).all()).results, [{ id: 3, name: 'c' }], 'yes is 1');
});

test('`changes` is what the statement itself changed: not what a trigger did, and nothing for a question', async () => {
  const db = d1(made());
  assert.equal((await db.prepare('UPDATE homes SET sold = 1 WHERE sold = ?').bind(0).run()).meta.changes, 2);
  assert.equal((await db.prepare('SELECT * FROM homes').all()).meta.changes, 0, 'not the two of the statement before');
  assert.equal((await db.prepare(`UPDATE homes SET sold = 1 WHERE name = 'z'`).run()).meta.changes, 0);
  const added = await db.prepare(`INSERT INTO homes (name) VALUES ('d') RETURNING id, name`).run();
  assert.deepEqual([added.results, added.meta.changes, added.meta.last_row_id, added.success], [[{ id: 4, name: 'd' }], 1, 4, true]);
});

test('a batch is done wholly or not at all, and says what each statement did', async () => {
  const raw = made(), db = d1(raw), add = db.prepare('INSERT INTO homes (name) VALUES (?)'), count = db.prepare('SELECT count(*) AS n FROM homes');
  const said = await db.batch([add.bind('d'), count, add.bind('e')]);
  assert.deepEqual(said.map((s) => [s.results, s.meta.changes]), [[[], 1], [[{ n: 4 }], 0], [[], 1]]);
  await assert.rejects(db.batch([add.bind('f'), add.bind('a')]), /UNIQUE constraint failed: homes\.name/);
  assert.equal(await count.first('n'), 5, 'f is not there either');
  await assert.rejects(db.batch([add.bind('f'), db.prepare('INSERT INTO nowhere VALUES (1)')]), /no such table/);
  assert.equal(raw.isTransaction, false);
  await db.batch([add.bind('f')]);
  assert.equal(await count.first('n'), 6, 'and the next one goes in');
});

test('some hundreds of statements stay ready, and one that was put away is made ready again', async () => {
  const db = d1(made());
  for (let n = 0; n < 1000; n++) assert.equal(await db.prepare(`SELECT ${n} AS n`).first('n'), n);
  assert.equal(await db.prepare('SELECT 0 AS n').first('n'), 0);
});

test('Node 22.18 cannot put a value at a number, and gets the numbered ones by name', async () => {
  assert.deepEqual(split('SELECT ?, ?')([5, 6]), [5, 6], 'as it was');
  assert.deepEqual(split('SELECT ?1, ?1, ?2')([5, 6]), [{ '?1': 5, '?2': 6 }]);
  assert.deepEqual(split('SELECT ?2, ?, ?1')([5, 6, 7]), [{ '?1': 5, '?2': 6 }, 7]);
  assert.deepEqual(split(`SELECT '?9', "?8", ?, ?3 -- ?7\n /* ?6 */`)([5, 6, 7]), [{ '?3': 7 }, 5, 6], 'what stands in a text or a remark is none');
  const old = d1(made(), true);
  assert.deepEqual((await old.prepare('SELECT ?2 AS b, ?1 AS a, ?2 AS c').bind(1, 2).all()).results, [{ b: 2, a: 1, c: 2 }]);
  assert.deepEqual(await old.prepare('SELECT name FROM homes WHERE sold = ? AND id > ?').bind(0, 1).first(), { name: 'b' });
});
