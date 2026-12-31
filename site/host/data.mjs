// The site's folder on this machine: its database, its tables, and the copies made of it.
//
//   house.sqlite     every home, answer and note
//   host.sqlite      the last minute of each timer. Whoever holds this file is the one program that serves the folder
//   copies/          copies of house.sqlite, each whole
//
// The table files that a database was given are noted in it as Cloudflare's own program notes them (d1_migrations).

import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

export const TABLES = new URL('../migrations/', import.meta.url);
const NOTED = 'CREATE TABLE IF NOT EXISTS "d1_migrations"(\n\t\tid         INTEGER PRIMARY KEY AUTOINCREMENT,\n\t\tname       TEXT UNIQUE,\n\t\tapplied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL\n)';

/** What stands in the way, in words for whoever typed the command. */
export class Stopped extends Error { name = 'Stopped'; }

export const databaseIn = (folder) => join(folder, 'house.sqlite');
export const isBusy = (err) => err?.errcode === 5 || /database is locked/.test(String(err));

/** The database at `file`, made when it is not there. Writers wait for each other, and a reader waits for nobody. */
export function open(file) {
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL');
  return db;
}

/** The table files a database was given, in order; none when it is new. */
export const given = (db) => (db.prepare(`SELECT 1 FROM sqlite_schema WHERE name = 'd1_migrations'`).get()
  ? db.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map((row) => row.name) : []);

/** The table files this folder of code has and the database was not given. Stops when the database has one that the code lacks. */
export function missing(db, tables = TABLES) {
  const files = readdirSync(tables).filter((name) => name.endsWith('.sql')).sort(), had = given(db);
  const newer = had.filter((name) => !files.includes(name));
  if (newer.length) throw new Stopped(`This code is older than the database, which was given ${newer.join(', ')}. Get the newer code first (git pull), then start again. Nothing was changed.`);
  return files.filter((name) => !had.includes(name));
}

/** Gives the database what it misses, in order, each file wholly or not at all. */
export function give(db, names, tables = TABLES) {
  db.exec(NOTED);
  for (const name of names) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(readFileSync(new URL(name, tables), 'utf8'));
      db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(name);
      db.exec('COMMIT');
    } catch (err) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw new Stopped(`The table file ${name} did not go in, and the database is as it was before it: ${err.message}`);
    }
  }
}

/** What was written in a file or a folder is on the disk after this, whenever the power goes. */
function down(path) {
  const at = openSync(path, 'r');
  try { fsyncSync(at); } finally { closeSync(at); }
}

/** A whole copy of the database in `from` as it is at one moment, by SQLite's own way to make one: whoever uses it may go on meanwhile. Until it is whole it has a name
 *  that no other copy has. Then it gets `to`, or the name that `to` finds for it, and goes over nothing that is there. */
export async function copy(from, to) {
  const name = typeof to === 'string' ? () => { if (existsSync(to)) throw new Stopped(`${to} is there already.`); return to; } : to;
  if (!existsSync(from)) throw new Stopped(`There is no ${from}.`);
  const first = name(), draft = `${first}.${randomUUID().slice(0, 8)}.part`;
  if (!existsSync(dirname(first))) throw new Stopped(`There is no folder ${dirname(first)} to put a copy in.`);
  const db = open(from);
  try {
    try { await backup(db, draft, { rate: 1e9 }); } finally { db.close(); }
    const made = new DatabaseSync(draft);
    try {
      made.exec('PRAGMA journal_mode = DELETE');      // one file, and no second one that has to go with it
      const said = made.prepare('PRAGMA quick_check').get().quick_check;
      if (said !== 'ok') throw new Stopped(`The copy is not whole: ${said}. The database itself may be damaged: keep your older copies.`);
    } finally { made.close(); }
    down(draft);
    for (let tries = 1; ; tries++) {
      const file = name();
      try { linkSync(draft, file); } catch (err) {      // a link, because a rename goes over a file that has the name
        if (err.code !== 'EEXIST') throw err;
        if (file === to || tries === 100) throw new Stopped(`${file} is there already.`);
        continue;
      }
      rmSync(draft);
      syncDirectory(dirname(file));      // some disks know no such thing for a folder
      return file;
    }
  } finally { for (const end of ['', '-journal', '-wal', '-shm']) rmSync(draft + end, { force: true }); }
}

function syncDirectory(folder) {
  try { down(folder); } catch (err) { if (!/^E(?:INVAL|PERM|ISDIR|ACCES|NOTSUP)$/.test(err.code)) throw err; }
}

/** Restore a trusted copy into a fresh site. Keep the existing site and the source file untouched. */
export async function restore(from, folder) {
  if (!existsSync(from)) throw new Stopped(`There is no ${from}.`);
  const to = databaseIn(folder);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const held = take(folder);
  try {
    if (['', '-wal', '-shm', '-journal'].some(end => existsSync(to + end))) {
      throw new Stopped('This site already has a database or recovery files. Use a fresh folder.');
    }
    const input = new DatabaseSync(from, { readOnly: true });
    const draft = join(folder, randomUUID() + '.restore');
    try {
      try {
        if (!given(input).length) throw new Stopped('This is not an Open House database.');
        missing(input);
        input.prepare('SELECT id FROM properties LIMIT 1').get();
        input.prepare('SELECT id FROM people LIMIT 1').get();
        await backup(input, draft);
      } finally { input.close(); }
      const db = new DatabaseSync(draft);
      try {
        db.exec('PRAGMA journal_mode = DELETE');
        if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Stopped('The backup failed its integrity check.');
      } finally { db.close(); }
      down(draft);
      linkSync(draft, to);    // never replace an existing database
      syncDirectory(folder);
    } finally {
      for (const end of ['', '-journal', '-wal', '-shm']) rmSync(draft + end, { force: true });
    }
  } finally { held.free(); }
}

/** A name for a copy made now, which none has yet: copies/house-2026-12-29T09-15-00.sqlite */
export function copyName(folder, now = Date.now()) {
  const at = join(folder, 'copies'), name = join(at, `house-${new Date(now).toISOString().slice(0, 19).replaceAll(':', '-')}`);
  mkdirSync(at, { recursive: true });
  for (let n = 1; ; n++) {
    const file = `${name}${n > 1 ? `-${n}` : ''}.sqlite`;
    if (!existsSync(file)) return file;
  }
}

/** Takes the folder for this program alone, for as long as it runs, however it ends: the system lets go of the file. Answers the timers' last minutes, and `free`. */
export function take(folder) {
  const db = new DatabaseSync(join(folder, 'host.sqlite'));
  try {
    db.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS timers (cron TEXT PRIMARY KEY, at INTEGER NOT NULL); COMMIT');
  } catch (err) {
    db.close();
    if (isBusy(err)) throw new Stopped(`The site of ${folder} runs already.`);
    throw err;
  }
  return {
    get: (cron) => db.prepare('SELECT at FROM timers WHERE cron = ?').get(cron)?.at,
    set: (cron, at) => void db.prepare('INSERT INTO timers VALUES (?, ?) ON CONFLICT (cron) DO UPDATE SET at = excluded.at').run(cron, at),
    free: () => db.close(),
  };
}
