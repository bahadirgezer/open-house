// The site's folder: its tables, its copies, and that one program has it (data.mjs).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { copy, copyName, databaseIn, give, given, missing, open, TABLES, take } from './data.mjs';

const root = mkdtempSync(join(tmpdir(), 'host-data-'));
after(() => rmSync(root, { recursive: true }));
const folder = (name) => { const at = join(root, name); mkdirSync(at); return at; };
const stopped = (message) => ({ name: 'Stopped', message });

test('a new database gets every table file of the code once, in order, and keeps a note of each as Cloudflare’s program does', () => {
  const at = folder('new'), files = readdirSync(TABLES).filter((n) => n.endsWith('.sql')).sort(), db = open(databaseIn(at));
  assert.deepEqual([given(db), missing(db)], [[], files]);
  give(db, missing(db));
  assert.deepEqual([given(db), missing(db)], [files, []]);
  give(db, missing(db));
  assert.deepEqual(given(db), files, 'a second time there is nothing to do');
  db.close();
  const again = open(databaseIn(at));
  assert.deepEqual([again.prepare('SELECT count(*) AS n FROM hunts').get().n > 0, missing(again), again.prepare('PRAGMA journal_mode').get().journal_mode, again.prepare('PRAGMA foreign_keys').get().foreign_keys], [true, [], 'wal', 1]);
  again.close();
});

test('a table file goes in wholly or not at all, and code that is older than its database stops', () => {
  const at = folder('tables'), tables = pathToFileURL(`${at}/`), put = (name, sql) => writeFileSync(join(at, name), sql), db = open(databaseIn(at));
  put('0001_init.sql', 'CREATE TABLE homes (id INTEGER PRIMARY KEY); INSERT INTO homes VALUES (1);');
  put('0002_more.sql', 'ALTER TABLE homes ADD COLUMN price INTEGER; UPDATE homes SET price = 1; INSERT INTO nowhere VALUES (1);');
  put('README.md', 'no table file');
  assert.deepEqual(missing(db, tables), ['0001_init.sql', '0002_more.sql']);
  assert.throws(() => give(db, missing(db, tables), tables), stopped(/0002_more\.sql did not go in, and the database is as it was before it: no such table: nowhere/));
  assert.deepEqual([given(db), db.prepare('SELECT * FROM homes').all().map((r) => ({ ...r }))], [['0001_init.sql'], [{ id: 1 }]], 'nothing of the second one stays');
  put('0002_more.sql', 'ALTER TABLE homes ADD COLUMN price INTEGER;');
  give(db, missing(db, tables), tables);
  assert.deepEqual(given(db), ['0001_init.sql', '0002_more.sql']);
  rmSync(join(at, '0002_more.sql'));
  assert.throws(() => missing(db, tables), stopped(/older than the database, which was given 0002_more\.sql.*Nothing was changed/));
  db.close();
});

test('a copy is whole while the site goes on writing, is one file, and goes over none that is there', async () => {
  const at = folder('copies'), its = databaseIn(at), db = open(its);
  db.exec('CREATE TABLE pairs (n INTEGER, half TEXT)');
  const add = db.prepare('INSERT INTO pairs VALUES (?, ?)');
  let n = 0;
  const write = () => { db.exec('BEGIN'); add.run(++n, 'left'); add.run(n, 'right'); db.exec('COMMIT'); }, all = [];
  while (n < 2000) write();
  const timer = setInterval(write, 0);
  for (const name of ['one', 'two', 'three']) all.push(await copy(its, join(at, name)));
  clearInterval(timer);
  for (const file of all) {
    const made = new DatabaseSync(file, { readOnly: true }), { rows, alone } = made.prepare('SELECT count(*) AS rows, (SELECT count(*) FROM (SELECT n FROM pairs GROUP BY n HAVING count(*) <> 2)) AS alone FROM pairs').get();
    assert.ok(rows >= 4000 && alone === 0, `${rows} rows, ${alone} halves without the other`);
    made.close();
    for (const end of ['-wal', '-shm', '-journal', '.part']) assert.equal(existsSync(file + end), false, end);
  }
  await assert.rejects(copy(its, all[0]), stopped(/is there already/));
  await assert.rejects(copy(its, join(at, 'nowhere', 'x')), stopped(/There is no folder .*nowhere/));
  await assert.rejects(copy(join(at, 'none'), join(at, 'x')), stopped(/There is no .*none/));
  assert.equal(existsSync(join(at, 'none')), false, 'and none was made by asking');
  const moment = Date.UTC(2026, 11, 29, 9, 15), first = copyName(at, moment);
  assert.equal(first, join(at, 'copies', 'house-2026-12-29T09-15-00.sqlite'));
  assert.equal(copyName(at, moment), first);
  await copy(its, first);
  assert.equal(copyName(at, moment), join(at, 'copies', 'house-2026-12-29T09-15-00-2.sqlite'), 'a second one in the same second has a name of its own');
  // At the same moment: each has a name of its own, and one name that both want goes to one of them.
  const later = moment + 60_000, both = await Promise.all([1, 2, 3].map(() => copy(its, () => copyName(at, later))));
  assert.deepEqual(both.sort(), ['', '-2', '-3'].map((n) => join(at, 'copies', `house-2026-12-29T09-16-00${n}.sqlite`)).sort());
  symlinkSync(join(at, 'nowhere'), join(at, 'leads-nowhere'));
  await assert.rejects(copy(its, join(at, 'leads-nowhere')), stopped(/leads-nowhere is there already/));
  const wanted = join(at, 'wanted'), said = await Promise.allSettled([copy(its, wanted), copy(its, wanted)]);
  assert.deepEqual(said.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.match(said.find((r) => r.reason).reason.message, /wanted is there already\.$/);
  for (const file of [...both, wanted]) {
    const made = new DatabaseSync(file, { readOnly: true });
    assert.deepEqual({ ...made.prepare('SELECT count(*) AS rows FROM pairs').get(), ...made.prepare('PRAGMA integrity_check').get() }, { rows: 2 * n, integrity_check: 'ok' });
    made.close();
  }
  assert.deepEqual(readdirSync(at, { recursive: true }).filter((name) => /part|-wal$|-journal$/.test(name) && !name.startsWith('house.sqlite')), [], 'and nothing is left of the drafts');
  db.close();
});

test('one program has the folder, until it ends in whatever way', async () => {
  const at = folder('taken'), code = `import { take } from ${JSON.stringify(new URL('./data.mjs', import.meta.url).href)}; const held = take(${JSON.stringify(at)}); held.set('17 * * * *', 5); console.log('has it'); setInterval(() => {}, 1000);`;
  const other = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((done) => other.stdout.once('data', done));
  assert.throws(() => take(at), stopped(/The site of .*taken runs already\./));
  const over = new Promise((done) => other.once('exit', done));
  other.kill('SIGKILL');
  await over;
  const held = take(at);
  assert.deepEqual([held.get('17 * * * *'), held.get('0 6,7 * * *')], [5, undefined], 'and what the other noted is there');
  held.free();
  take(at).free();
});
