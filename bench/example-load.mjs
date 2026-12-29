// The example hunt in a site's database in memory: the rows of examples/look/hunt.json (bench/build_look.py), and for each home what the steps left behind (a file of results, bench/through.py).
// For bench/example-site.mjs, which shows it.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { NOW } from './example-answer.mjs';
import { postAsIs, testDb } from '../site/worker/lib/testdb.ts';
import { OWNER, OWNER_HUNT as HUNT } from '../site/worker/people.ts';
import { ASKS } from '../site/worker/joins.ts';
import { EXTRAS } from '../site/worker/lib/price.ts';
import { addNote, addReaction } from '../site/worker/store.ts';
import { claimOpportunities, sendDue, SITE } from '../site/worker/push.ts';

export { HUNT, NOW };
export const root = fileURLToPath(new URL('..', import.meta.url));
/** Where a file of the examples is read from. */
const examples = `${root}examples/`;
export const exampleRoot = () => examples;
const example = (path) => exampleRoot(path) + path;
export const exampleFiles = (folder) => {
  const names = new Set([...readdirSync(examples + folder)]);
  return [...names].sort().map((f) => example(`${folder}/${f}`));
};
export const rows = () => JSON.parse(readFileSync(example('look/hunt.json'), 'utf8'));
const filesOf = (folder) => exampleFiles(folder).filter((f) => f.endsWith('.json'));
/** What the steps left behind of each home, for Lena and Tom. */
export const results = () => filesOf('results');
/** The hunts beside theirs, over the same homes, each with what its own judges left behind (bench/through.py --search). */
export const searches = () => JSON.parse(readFileSync(example('look/searches.json'), 'utf8')).searches.map((s) => ({ ...s, results: filesOf(`searches/${s.folder}/results`) }));

/** The site's statements number their parameters (?1, ?2) and are given the values in that order. Node 22.18 and 22.19, and 24 before 24.8, cannot do that ("column index out of range"): there a numbered
 *  one has to be given by its name. So a statement's values are split: first those with a name, then those of a bare ?, which stands for one more than the highest number before it. */
export function byName(sql, values) {
  const bare = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, ' '), named = new Set();
  let top = 0;
  for (const [, n] of bare.matchAll(/\?(\d*)/g)) { if (n) named.add(Number(n)); top = n ? Math.max(top, Number(n)) : top + 1; }
  return named.size ? [Object.fromEntries([...named].map((n) => [`?${n}`, values[n - 1]])), ...values.filter((_, i) => !named.has(i + 1))] : values;
}
try { new DatabaseSync(':memory:').prepare('SELECT ?1').get(1); } catch {
  for (const how of ['run', 'get', 'all', 'iterate']) { const its = StatementSync.prototype[how]; StatementSync.prototype[how] = function (...values) { return its.apply(this, byName(this.sourceSQL, values)); }; }
}

/** The example uses a fixed clock so the same homes and notifications appear each time you open it. */
const BEGAN = Date.UTC(2026, 9, 1, 8), RAN = { id: 'r_examples', kind: 'normal', started: Date.UTC(2026, 11, 26, 21, 45), finished: Date.UTC(2026, 11, 27, 1, 45) }, TOLD = Date.UTC(2026, 11, 27, 7);

/** A new site's database comes with an empty hunt; one with an owner's own has their wishes and search too. None of it is shown: the wishes and the search of the example take their place, as its first versions.
 *  Triggers keep anyone from changing a version, rightly, and stand again before anything is shown. */
function begin(raw, { hunt, guidance, search }, began) {
  const guards = raw.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN ('preferences', 'scopes')`).all();
  for (const { name } of guards) raw.exec(`DROP TRIGGER main.${name}`);
  raw.exec(`DELETE FROM preferences; DELETE FROM scopes; DELETE FROM sqlite_sequence WHERE name IN ('preferences', 'scopes')`);
  for (const { sql } of guards) raw.exec(sql);
  raw.prepare(`INSERT INTO preferences (at, author, text, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`).run(began, guidance, HUNT, OWNER);
  raw.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`).run(began, JSON.stringify(search), HUNT, OWNER);
  raw.prepare(`UPDATE settings SET value = ? WHERE key = 'deliveries_from'`).run(String(began));      // or it is the day on which somebody looks, and the pushes of before count as unknown
  raw.prepare(`UPDATE people SET name = 'You', created = ?1, welcomed_at = ?1 WHERE id = ?2`).run(began, OWNER);
  raw.prepare(`UPDATE hunts SET ${Object.keys(hunt).map((k) => `${k} = ?`).join(', ')}, places_version = 1, made_at = ? WHERE id = ?`).run(...Object.values(hunt), began, HUNT);
  raw.prepare(`UPDATE members SET joined = ?, known_name = ? WHERE hunt_id = ?`).run(began, hunt.name, HUNT);
}

/** A hunt beside the first: its people are in it for themselves, and whoever looks helps them. So a page says whose homes it shows. */
function beside(raw, { hunt, people, guidance, search }, began, n) {
  const put = (table, r) => raw.prepare(`INSERT INTO ${table} (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).run(...Object.values(r)), at = began + n * 60_000;
  put('hunts', { ...hunt, stations: '[]', budget_share: 0, places_version: 1, made_by: OWNER, made_at: at });
  for (const p of people) { put('people', { ...p, email: `${p.name.toLowerCase()}@example.com`, created: at, welcomed_at: at }); put('members', { hunt_id: hunt.id, person_id: p.id, for_them: 1, joined: at }); }
  put('members', { hunt_id: hunt.id, person_id: OWNER, for_them: 0, joined: at });
  put('preferences', { at, author: 'him', text: guidance, hunt_id: hunt.id, person_id: people[0].id });
  put('scopes', { at, author: 'him', json: JSON.stringify(search), hunt_id: hunt.id, person_id: people[0].id });
}

/** Update just the shared facts. Keep each search’s reading, distances and answers, including the spelling of numbers such as 1.0. */
export function inputOf(r, counted) {
  const facts = counted[r.home];
  if (!facts || !r.input) return r.input;
  const doc = JSON.parse(r.input, (_, v, context) => typeof v === 'number' ? JSON.rawJSON(context.source) : v);
  const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  return JSON.stringify(sorted({ ...doc, ...facts, home: sorted({ ...doc.home, ...facts.home }) }));
}

/** The site's `env` over the filled database. */
export const fill = async (...of) => (await filled(...of)).env;
/** And the database itself with it. `when`: when the hunt began, its one run, and when that told of what it found; without `told` nobody was told of anything. `more`: the hunts beside the first (searches). */
export async function filled({ sun, properties, listings, events, counted = {}, ...its }, results, { began, run: RUN, told } = { began: BEGAN, run: RAN, told: TOLD }, more = []) {
  const { env, raw } = testDb({ bare: true });
  const put = (table, all) => { for (const r of all) { const k = Object.keys(r); raw.prepare(`INSERT INTO ${table} (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...k.map((c) => r[c])); } };
  begin(raw, its, began);
  more.forEach((s, i) => beside(raw, s, began, i + 1));
  // The one run saw every home for the first time, a second after the other, the one whose ad came last at the end. An ad's own days, before that run, stand in `listings` and `events`.
  const seen = [...properties].sort((a, b) => a.first_seen - b.first_seen).map((p, i) => ({ ...p, first_seen: RUN.started + i * 1000 }));
  for (const [table, all] of Object.entries({ properties: seen, listings, events })) put(table, all);
  for (const update of [ASKS, EXTRAS]) raw.exec(update('SELECT id FROM properties'));
  const answer = async (path, body) => { const r = await postAsIs(env, path, body); if (r.status !== 200) throw new Error(`${path}: ${r.status} ${await r.text()}`); };
  const { finished, ...begun } = RUN;
  const known = raw.prepare(`SELECT hunt_id AS hunt, version AS scope_version FROM scopes ORDER BY version`).all();
  await answer('/api/run/start', { contract: 2, ...begun, hunts: known });
  await answer('/api/sun', { contract: 2, run: RUN.id, rows: sun });
  for (const file of results) {
    const r = JSON.parse(readFileSync(file, 'utf8'));
    if (r.reading) await answer('/api/readings', { contract: 2, run: RUN.id, rows: [r.reading] });
    if (r.sides) await answer('/api/rooms', { contract: 2, run: RUN.id, rows: [{ ...r.sides, of: r.reading.read_at }] });
    judged(r, HUNT);
  }
  for (const s of more) await answered(s);
  await end(env, raw, { finished, begun, began, told }, properties, listings, [[HUNT, results.length], ...more.map((s) => [s.hunt.id, properties.length])]);
  return { env, raw };

  /** A home's verdicts in a hunt, the last of them the one that counts. Keep the stored times unless `when` sets the start of a new sequence. `again` marks a follow-up. */
  function judged(r, hunt, when, again = '') {
    const input = inputOf(r, counted);
    const hash = createHash('sha256').update(input).digest('hex').slice(0, 32);
    if (again) raw.prepare(`UPDATE verdicts SET current = 0 WHERE property_id = ? AND hunt_id = ?`).run(r.home, hunt);
    // Two hunts may give their judges the very same: a home without an address, whose distance to every place is unknown.
    if (r.verdicts.length && !raw.prepare(`SELECT 1 FROM inputs WHERE hash = ?`).get(hash)) put('inputs', [{ hash, json: input, at: when ?? r.verdicts[0].at }]);
    put('verdicts', r.verdicts.map(({ stage, verdict: v, raw: said, models, at }, i) => ({ id: `${r.home}:${RUN.id}:${stage}:${hunt}${again}`, property_id: r.home, run_id: RUN.id, at: when === undefined ? at : when + i * 20_000, stage, tier: v.tier, score: v.score, why: v.why, tradeoffs: JSON.stringify(v.tradeoffs ?? []),
      unknowns: JSON.stringify(v.unknowns ?? []), red_flags: JSON.stringify(v.red_flags ?? []), energy: v.energy ?? null, input_hash: hash, judge_version: r.judge, models, raw: JSON.stringify(said ?? v), fit: v.fit ? JSON.stringify(v.fit) : null, current: Number(i === r.verdicts.length - 1), hunt_id: hunt })));
  }

  /** Another hunt's verdicts, given in the hours of the one run: first every home's, then what its people said, then what the judges made of a home once they were told. */
  async function answered({ hunt: { id: hunt }, said, results: its }) {
    const all = its.map((f) => [/\.answered\.json$/.test(f), JSON.parse(readFileSync(f, 'utf8'))]), after = all.filter(([again]) => again).map(([, r]) => r);
    all.filter(([again]) => !again).forEach(([, r], i) => judged(r, hunt, RUN.started + (i + 1) * 60_000));
    for (const [home, { answers, notes }] of Object.entries(said)) {
      const { id } = raw.prepare(`SELECT id FROM verdicts WHERE property_id = ? AND hunt_id = ? AND current = 1`).get(home, hunt);
      for (const a of answers) await addReaction(env, { hunt, person: a.by }, home, a.thumb, a.because, id, a.at, a.reason, null, { shortlist: true });
      for (const n of notes) await addNote(env, { hunt, person: n.by }, home, n.text, n.at);
    }
    after.forEach((r, i) => judged(r, hunt, Math.max(...said[r.home].answers.map((a) => a.at)) + (i + 1) * 30 * 60_000, ':again'));
  }
}

/** The run ends as a real one does: it says how each site answered and how many homes it judged, and what it found goes to the phone in the morning, in one message.
 *  No phone is told: whoever would send it says yes and does nothing. */
async function end(env, raw, { finished, begun, began, told }, properties, listings, hunts) {
  const health = [...new Set(listings.map((l) => l.source))].sort().map((source) => { const live = listings.filter((l) => l.source === source && !l.gone).length;
    return { source, requests: live + 4, results: live, seen: live, read: live, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '', cells: 4, covered: 4, missed: 0, checked: 0, gone: 0 }; });
  const r = await postAsIs(env, '/api/ingest', { contract: 2, run: { ...begun, finished }, health, reports: hunts.map(([hunt, judged]) => ({ hunt, judged, new: properties.length, waiting: properties.length - judged, unchecked: 0, places: 0, only: false })) });
  if (r.status !== 200) throw new Error(`/api/ingest: ${r.status} ${await r.text()}`);
  raw.prepare(`UPDATE hunts SET calibrated_at = ?`).run(began);      // taught before: an untaught hunt tells its people of no home
  if (!told) return;
  await claimOpportunities(env, told);
  await sendDue(env, told, 100, async () => new Response('ok'));
  for (const table of ['pushes', 'sends']) raw.prepare(`UPDATE ${table} SET click = replace(click, ?, '')`).run(SITE);      // a push leads to the site it is of: the example's is wherever it is looked at
}
