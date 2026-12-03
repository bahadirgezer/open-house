// No write leaves its hunt or its person to a column default: the defaults
// are for the rows from before the house hunts, and a write that
// leaned on them would land in the owner's hunt whoever made it. Read in the Worker's own source, as
// it stands: every statement on a table that belongs to a hunt or a person names the hunt, or takes
// its one row by that row's own id (found by a lookup that names the hunt); the few that are about
// the market, whoever's hunt it is, are listed below, each with why.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Tables whose rows name a hunt and a person. */
export const BOTH = ['reactions', 'notes', 'opens', 'actions', 'marks', 'steps', 'preferences', 'scopes', 'deliveries'];
/** Tables whose rows name a hunt alone. */
export const HUNT_ONLY = ['verdicts', 'pushes', 'proposals'];
/** Tables whose rows name a person alone: their devices, and what was sent to whom. */
export const PERSON_ONLY = ['subscriptions', 'sends'];

/** Statements about the market's homes and ads, or the run's contract, that read every hunt's rows
 *  on purpose: each a pattern of its SQL, and why. */
const MARKET: Array<[RegExp, string]> = [
  [/kind = 'same'/, 'Same home? is the owner\'s, about the ads of the market'],
  [/\(SELECT MAX\(id\) FROM actions\)/, 'a place in the log, whoever acted'],
  [/\$\{HIS_ACTS\}/, 'a merge keeps the home anyone acted on (same.ts keeper)'],
  [/FROM \(SELECT DISTINCT property_id FROM opens\)/, 'a home\'s photos are read once, for every hunt that opened, kept or scored it (lib/sun-read.ts)'],
];

/** Every source file of the Worker but the tests and their database. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'testdb.ts' ? [path] : [];
  });
}

/** Each SQL statement of `file`: the text of each template literal, with where it starts. */
function statements(file: string): Array<{ sql: string; line: number }> {
  const src = readFileSync(file, 'utf8');
  return [...src.matchAll(/`([^`]*)`/g)].map((m) => ({ sql: m[1]!, line: src.slice(0, m.index).split('\n').length }));
}

const WORKER = new URL('./', import.meta.url).pathname;
const all = sources(WORKER).flatMap((file) => statements(file).map((s) => ({ ...s, where: `${file.slice(WORKER.length)}:${s.line}` })));

test('no INSERT into a hunt or person table leaves hunt_id or person_id to a default', () => {
  let seen = 0;
  for (const t of [...BOTH, ...HUNT_ONLY, ...PERSON_ONLY]) {
    for (const { sql, where } of all) {
      for (const m of sql.matchAll(new RegExp(`INSERT (?:OR \\w+ )?INTO ${t}\\s*\\(([^)]*)\\)`, 'g'))) {
        seen += 1;
        if (!PERSON_ONLY.includes(t)) assert.match(m[1]!, /\bhunt_id\b/, `${where} ${t}: ${m[0]}`);
        if (!HUNT_ONLY.includes(t)) assert.match(m[1]!, /\bperson_id\b/, `${where} ${t}: ${m[0]}`);
      }
    }
  }
  assert.ok(seen >= 20, `the scan finds the writes (${seen})`);
});

test('every change, removal and lookup of a hunt\'s rows names its hunt, or takes a row by its own id', () => {
  const bad: string[] = [];
  for (const t of BOTH) {
    for (const { sql, where } of all) {
      for (const m of sql.matchAll(new RegExp(`\\b(UPDATE(?: OR \\w+)?|DELETE FROM|FROM|JOIN)\\s+${t}\\b`, 'g'))) {
        if (/\bhunt_id\b/.test(sql) || /\bWHERE id = /.test(sql.slice(m.index!, m.index! + 300))) continue;
        if (MARKET.some(([pattern]) => pattern.test(sql))) continue;
        bad.push(`${where} ${m[0]}: ${sql.replace(/\s+/g, ' ').trim().slice(0, 140)}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});
