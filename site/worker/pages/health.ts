// Is every source answering, and is it running? First a row per source, as the alarms judge it,
// then the last runs, a row per source and a row per step of its upkeep, and what a run that
// failed said of itself. And is any home stored twice, or its address misread, or two flats in one?

import type { Env } from '../env.ts';
import type { Who } from '../people.ts';
import { ago, CHEVRON_LEFT, count, esc, label, page, sinceDay, SOURCE_LABEL, when } from '../lib/html.ts';
import { once } from '../lib/cache.ts';
import { ntfySet } from '../alarm.ts';
import { mailLacks } from '../mail.ts';
import type { OldAds } from '../faults.ts';
import { appKey, runReport, sourceReport } from '../push.ts';
import { railState, type Report } from './settings.ts';
import { forSale, healthRows, identityReport, othersTold, subscriptions, UPKEEP_STEPS, type HealthRow } from '../store.ts';

const KIND: Record<string, string> = { sweep: 'Full sweep', normal: 'Scheduled run', mac: 'Run from the Mac' };

/** A step of a collecting run, its load and its upkeep: its name here, and the words for what it did and what it asked. */
const STEP: Record<string, { name: string; done: string; asked: string }> = {
  load: { name: 'Homes stored', done: 'stored', asked: 'read' },
  dedupe: { name: 'Homes stored twice', done: 'joined', asked: 'homes' },
  compare: { name: 'Photos of open pairs', done: 'compared', asked: 'shown' },
  addresses: { name: 'Register addresses', done: 'stored', asked: 'asked' },
  place: { name: 'Places', done: 'complete', asked: 'looked up' },
  sun: { name: 'Hours of sun', done: 'worked out', asked: 'looked at' },
  readings: { name: 'Homes read from their photos', done: 'read', asked: 'looked at' },
  rooms: { name: 'The side each room is on', done: 'living rooms', asked: 'homes looked at' },
};
const OUTCOME: Record<string, string> = { ok: 'OK', stopped: 'Stopped', skipped: 'Skipped' };

/** What the run's load and its upkeep did, a row a step in the order it takes them, each with its own line;
 *  empty for a run that said none (it only judged, or is from before runs said it). */
function upkeepRows(steps: string | null): string {
  let said: Record<string, { outcome: string; done: number; asked: number; line: string }>;
  try { said = steps ? JSON.parse(steps) : {}; } catch { return ''; }
  return UPKEEP_STEPS.filter((name) => said[name]).map((name) => {
    const s = said[name]!, words = STEP[name] ?? { name, done: 'done', asked: 'asked' };
    return `<tr${s.outcome === 'ok' ? '' : ' class="bad"'}><td>${esc(words.name)}</td><td>${label(OUTCOME, s.outcome)}</td>
<td class="num">${esc(count(Number(s.done)))} ${esc(words.done)}<small>${esc(count(Number(s.asked)))} ${esc(words.asked)}</small></td><td><small>${esc(s.line)}</small></td></tr>`;
  }).join('');
}

const back = `<a class="back phone" href="/settings">${CHEVRON_LEFT}Settings</a>`;

/** What looks wrong in which home is which, each home a link: stored twice, two that look like one, one
 *  that looks like two, an address that looks misread. Empty when nothing does. */
function storedWrong(report: Awaited<ReturnType<typeof identityReport>>): string {
  const group = (what: string, shared: string, ids: string[]) => `<tr><td>${what}</td><td>${
    ids.map((id) => `<a class="link" href="/p/${esc(encodeURIComponent(id))}">${esc(id)}</a>`).join(', ')}<small>${esc(shared)}</small></td></tr>`;
  const part = (title: string, lines: string[]) => (lines.length ? `<section class="run"><h2>${title}</h2><div class="tbox"><table>${lines.join('')}</table></div></section>` : '');
  return part('Stored twice', [
    ...report.twice.map((g) => group('Same address', g.address_key, g.ids)),
    ...report.certificates.map((g) => group('Same EPC certificate', g.epc_ref, g.ids)),
  ]) + part('Worth a look', [
    ...report.misread.map((g) => group('Address looks misread', g.address, [g.id])),
    ...report.alike.map((g) => {
      const [postcode, price, m2, bedrooms, kwh] = g.facts.split('|');
      return group('May be one home', `Both in ${postcode}, € ${count(Number(price))}, ${m2} m², ${bedrooms} bedroom${bedrooms === '1' ? '' : 's'}, ${kwh} kWh/m²`, g.ids);
    }),
    ...report.mixed.map((g) => group('May be two flats', g.why === 'two boxes' ? 'Its ads give two boxes' : 'Its ads give two sizes', [g.id])),
  ]);
}

/** Each source in one row, by the rules the alarms read (push.ts sourceReport): fine or not,
 *  why not, and when a run last read it. However many runs since only judged. */
function sourcesTable(report: Report, now: number): string {
  if (!report.sources.length) return '';
  const rows = report.sources.map((s) => {
    const state = !s.problem ? (s.outcome === 'ok' ? 'OK' : label({}, s.outcome))
      : s.outcome === 'ok' ? 'Needs a look' : s.last_ok ? `Not working since ${sinceDay(s.last_ok, now)}` : 'Not working';
    const said = [s.problem ?? '', s.behind ?? '', `Last read ${ago(s.checked, now)}.`].filter(Boolean).join(' ');
    return `<tr${s.problem ? ' class="bad"' : ''}><td>${label(SOURCE_LABEL, s.source)}</td><td>${esc(state)}<small>${esc(said)}</small></td></tr>`;
  }).join('');
  return `<section class="run src"><h2>Sources</h2><div class="tbox"><table>${rows}</table></div></section>`;
}

/** What of the site's own set-up stands in the way, which nothing else would say: a row each, and empty when nothing does. */
async function setUpTable(env: Env, who: Who): Promise<string> {
  const rows: Array<[string, string, string]> = [], lacks = mailLacks(env);
  if (lacks.length) rows.push(['Sign-in by email', 'Half set up: nobody can get a code.', `${lacks.join(', ')} ${lacks.length === 1 ? 'is' : 'are'} missing or empty.`]);
  // No way to the owner: no ntfy, and no device a push may go to. With ntfy nothing is read for it.
  if (!ntfySet(env)) {
    const [key, devices, others] = await Promise.all([appKey(env), subscriptions(env, who.person.id), othersTold(env)]);
    const mine = devices.filter((d) => d.gone_at === null && d.at > who.person.signedOutBefore);   // store.ts TOLD_BY_APP
    if (!key) rows.push(['Pushes', 'No phone is set up: nothing can be pushed.', 'The site has no key for its own pushes (VAPID_KEY), and no ntfy topic.']);
    else if (!mine.some((d) => d.proven_at !== null)) {
      const what = mine.length ? 'Your phone has not shown its test yet' : others ? 'No phone of yours is set up' : 'No phone is set up';
      rows.push(['Pushes', `${what}: nothing can be pushed${others ? ' to you' : ''}.`, `${mine.length ? 'Send it again under Settings, Notifications, on the phone.' : 'Turn them on under Settings, Notifications, on the phone.'
        } New homes found until then are on your Today alone, and alarms wait.${others ? ' Someone else’s phone still gets the homes of their house hunts.' : ''}`]);
    }
  }
  if (!rows.length) return '';
  return `<section class="run src"><h2>Set-up</h2><div class="tbox"><table>${
    rows.map(([what, said, why]) => `<tr class="bad"><td>${what}</td><td>${esc(said)}<small>${esc(why)}</small></td></tr>`).join('')}</table></div></section>`;
}

/** What is wrong with the runs though each ended well, by the rules the alarms read (push.ts runReport): in the
 *  words of its push, and with what the run said of it, which no push repeats. Empty when nothing is. */
function runsTable({ faults }: Awaited<ReturnType<typeof runReport>>): string {
  if (!faults.length) return '';
  const rows = faults.map((f) => `<tr class="bad"><td>${esc(f.title)}</td><td>${esc(f.said)}${f.why ? `<small>${esc(f.why)}</small>` : ''}</td></tr>`).join('');
  return `<section class="run src"><h2>The runs</h2><div class="tbox"><table>${rows}</table></div></section>`;
}

/** Whether the list is true, old ads and new: the homes for sale by whether a search still shows them, and the ads the
 *  last run that read the sources left for the next (house/collect.py, "177 deferred" in each source's words). */
function adsTable(homes: number, at: OldAds, rows: HealthRow[]): string {
  const last = rows.filter((r) => r.source !== null && r.run_id === rows.find((x) => x.source !== null)!.run_id);
  const cut = last.filter((r) => r.outcome !== 'ok').map((r) => label(SOURCE_LABEL, r.source));
  const unread = cut.length ? `${cut.join(', ')} ${cut.length === 1 ? 'was' : 'were'} not read whole` : '';
  const waiting = last.reduce((n, r) => n + Number((/([\d,]+) deferred/.exec(r.detail ?? '')?.[1] ?? '0').replace(/,/g, '')), 0);
  const old = at.unseen ? `${count(at.unseen)} ${at.unseen === 1 ? 'is' : 'are'} missing from the searches as of the last look: ${at.unseen === 1 ? 'it' : 'each'} goes once its own page says it is gone.`
    : 'None is missing from the searches as of the last look.';
  return `<section class="run src"><h2>Old and new ads</h2><div class="tbox"><table><tr><td>Homes for sale</td><td>${count(homes)}<small>${old}</small></td></tr>
<tr><td>New or changed ads</td><td>${waiting ? `${count(waiting)} not opened yet<small>The next runs open them.${unread && ` ${unread}: there may be more.`}</small>`
    : unread ? `Not known<small>${unread}.</small>` : 'All opened'}</td></tr></table></div></section>`;
}

/** What a run said of a source for the gone rule (house/gone.py), in his words: how much of his
 *  search it read to the end, and what of that went. Nothing where the run did not say: a source of mails, which
 *  has no search, and the runs before the rule. */
function goneLine(h: HealthRow): string {
  if (h.cells === null || h.covered === null) return '';
  const read = h.covered >= h.cells ? 'all of your search read to the end' : h.covered === 0 ? 'none of your search read to the end'
    : `${count(h.covered)} of ${count(h.cells)} parts of your search read to the end`;
  const some = (n: number | null, one: string, many: string) => (Number(n) ? `${count(Number(n))} ${Number(n) === 1 ? one : many}` : '');
  return [read, some(h.missed, 'ad absent', 'ads absent'), some(h.checked, 'page checked', 'pages checked'), some(h.gone, 'gone', 'gone')]
    .filter(Boolean).join(', ');
}

/** What a run that read no source did, in his words, where it is not a pass from the Mac (whose
 *  own words are its report) or a run that failed (whose words say why). Judged in more than one
 *  hunt, each hunt's homes by its name: "judged 12 homes (Lena & Tom 9, Mom & Dad 3)". */
const judgedOnly = (r: HealthRow) => {
  if (r.status === 'running') return 'No source read yet.';
  if (!r.judged) return 'Read no source; judged no home.';
  const each = r.hunts.length > 1 ? ` (${r.hunts.map((h) => `${h.name} ${count(h.judged)}`).join(', ')})` : '';
  return `Read no source; judged ${count(r.judged)} home${r.judged === 1 ? '' : 's'}${each}.`;
};

export async function renderHealth(env: Env, who: Who, now: number): Promise<Response> {
  // The homes stored twice read every home and every ad, more than once:
  // worked out once a change of homes or ads and kept (lib/cache.ts), like Today's numbers.
  const twiceKept = once(env, 'stored twice', 'data', () => identityReport(env));
  const [rows, rail, identity, report, own, homes, setUp] = await Promise.all([healthRows(env), railState(env, who, now), twiceKept, sourceReport(env, now), runReport(env), forSale(env), setUpTable(env, who)]);
  const head = `${back}<h1 class="title">Health</h1>`;
  // A home stored twice is said before the runs; that there is none, quietly, after them.
  const twice = storedWrong(identity);
  const none = identity.twice.length || identity.certificates.length ? '' : '<section class="run"><p class="soft">No home is stored twice.</p></section>';
  if (!rows.length) return page('Health', `<div class="page">${head}<p class="lead">No run yet.</p>${setUp}${twice}${none}</div>`, 200, true, { active: 'health', rail });

  const runs = new Map<string, HealthRow[]>();
  for (const r of rows) runs.set(r.run_id, [...(runs.get(r.run_id) ?? []), r]);
  const body = [...runs.values()].map((group) => {
    const r = group[0]!;
    const ended = r.status === 'failed' ? ', failed' : r.status === 'done' ? '' : ', not finished';
    const title = `${label(KIND, r.kind)}, ${r.finished === null ? 'started ' : ''}${when(r.finished ?? r.started, now)}${ended}`;
    const lines = group.filter((h) => h.source !== null).map((h) => {
      const kept = h.page ? `<a class="link" href="/health/page/${esc(encodeURIComponent(r.run_id))}/${esc(encodeURIComponent(h.source!))}">the page it could not read</a>` : '';
      const extra = [Number(h.parse_failures) ? `${esc(h.parse_failures)} not understood` : '', Number(h.blocks) ? `${esc(h.blocks)} blocked` : '', h.detail ? esc(h.detail) : '',
        esc(goneLine(h)), kept]
        .filter(Boolean).join(', ');
      return `<tr${h.outcome === 'ok' ? '' : ' class="bad"'}><td>${label(SOURCE_LABEL, h.source)}</td><td>${label({ ok: 'OK' }, h.outcome)}</td>
<td class="num">${esc(count(Number(h.results)))} results<small>${esc(count(Number(h.requests)))} requests</small></td><td>${extra ? `<small>${extra}</small>` : ''}</td></tr>`;
    }).join('');
    // What a run said of itself, as it stored it, where that is what there is to read: a run that failed (the site
    // refusing a batch is told here, in the run's own words), and a pass from the Mac that collected nothing (its
    // dedupe and register passes), whose words are its report: what it merged, held, and left unstored. Any other
    // run that read no source only judged: that is said in his words, not in the run's own bookkeeping.
    const own = (r.status === 'failed' || (!lines && r.kind === 'mac')) && r.summary ? `<p class="soft">${esc(r.summary)}</p>` : '';
    const why = own || (lines || r.status === 'failed' ? '' : `<p class="soft">${esc(judgedOnly(r))}</p>`);
    // Its upkeep, after its sources: what was joined, which addresses the register has, what the maps said.
    const upkeep = upkeepRows(r.steps);
    return `<section class="run"><h2>${title}</h2>${why}${
      lines ? `<div class="tbox"><table>${lines}</table></div>` : why ? '' : '<p class="soft">No source reported.</p>'}${
      upkeep ? `<div class="tbox"><table>${upkeep}</table></div>` : ''}</section>`;
  }).join('');
  return page('Health', `<div class="page">${head}<p class="lead">Each source as it stands, then the last runs.</p>${setUp}${sourcesTable(report, now)}${adsTable(homes, own.old, rows)}${runsTable(own)}${twice}${body}${none}</div>`, 200, true, { active: 'health', rail });
}
