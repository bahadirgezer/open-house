// How the judges do: the strip of three figures at the top of Today, one link to its page, and the page itself in Settings, beside the watcher's health.
// The week here: Monday 16 to Sunday 22 Nov 2026, in Brussels.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Env } from '../env.ts';
import { ANSWERS_TO_MEASURE } from '../judges.ts';
import { browse, byHand, INPUT, session, setStep, testDb, whoOf } from '../lib/testdb.ts';
import { renderOpportunities } from './opportunities.ts';
import { ALERT_LINE, renderJudges, TO_ANSWER } from './judges.ts';
import { judgesWords } from './settings.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const H = 3_600_000;
const DAY = 24 * H;
/** Sunday 22 Nov 2026, noon in Brussels. */
const NOW = Date.UTC(2026, 10, 22, 11, 0);
/** Monday 16 Nov 2026, midnight in Brussels: the first of the seven days that end on NOW. */
const MONDAY = Date.UTC(2026, 10, 15, 23, 0);
const at = (day: number, hour: number) => MONDAY + day * DAY + hour * H;   // day 0 is Monday

/** A home for sale, first seen at `seen`, with its current verdict from a run of version `jv`. */
async function judged(env: Env, id: string, tier: string, o: { stage?: string; jv?: string; seen?: number; judged?: number } = {}): Promise<string> {
  const db = byHand(env);
  const jv = o.jv ?? 'jv2', run = jv === 'jv1' ? 'r_1' : 'r_2', stage = o.stage ?? 'final', when = o.judged ?? at(0, 9);
  await db.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).bind(run, when, when).run();
  await db.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).bind(INPUT.hash, INPUT.json).run();
  await db.prepare(`INSERT INTO properties (id, postcode, street, number, price, status, first_seen, last_seen) VALUES (?, '2800', 'Teststraat', '1', 400000, 'for_sale', ?, ?)`)
    .bind(id, o.seen ?? when, o.seen ?? when).run();
  const verdict = `${id}:${run}:${stage}`;
  // An opportunity at a score that is pushed (store.ts ALERT_FLOOR), a maybe in its band.
  await db.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'seeded', ?, ?, 'test')`).bind(verdict, id, run, when, stage, tier, tier === 'opportunity' ? 80 : 60, INPUT.hash, jv).run();
  return verdict;
}
const answer = (env: Env, id: string, verdict: string | null, thumb: 1 | -1, when: number) =>
  byHand(env).prepare(`INSERT INTO reactions (property_id, verdict_id, at, thumb) VALUES (?, ?, ?, ?)`).bind(id, verdict, when, thumb).run();
const alert = (env: Env, id: string, sent: number) =>
  byHand(env).prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', ?, ?, ?, 'Opportunity', 'A garage, and EPC B', ?)`)
    .bind(id, sent, sent, `/p/${id}`).run();

/** A small week: eight answers on two versions of the judges, five
 *  alerts this week for six homes, and two more homes alerted before it. */
async function aWeek(env: Env): Promise<void> {
  const thu = at(3, 10), thu2 = at(3, 18), fri = at(4, 9), fri2 = at(4, 12), fri3 = at(4, 20), before = MONDAY - 2 * DAY;
  // Version 1, answered from 16 to 18 Nov: a maybe he would not visit, an opportunity he would.
  const p2 = await judged(env, 'p_2', 'maybe', { jv: 'jv1', judged: MONDAY - DAY });
  const p9 = await judged(env, 'p_9', 'opportunity', { jv: 'jv1', judged: MONDAY - DAY, seen: before - 120 * H });
  await judged(env, 'p_10', 'opportunity', { jv: 'jv1', judged: MONDAY - DAY, seen: before - 150 * H });
  await answer(env, 'p_2', p2, -1, at(0, 20));
  await answer(env, 'p_9', p9, 1, at(2, 20));
  // Version 2, answered from 20 Nov: four opportunities he would visit, two he would not.
  const v: Record<string, string> = {};
  for (const [id, seen] of [['p_1', thu - 20 * H], ['p_3', thu - 30 * H], ['p_4', thu2 - 50 * H], ['p_5', fri - 68 * H], ['p_6', fri2 - 68 * H], ['p_7', fri3 - 90 * H]] as const) {
    v[id] = await judged(env, id, 'opportunity', { seen });
  }
  const p8 = await judged(env, 'p_8', 'opportunity', { stage: 'assess' });       // not called by the final call yet: never alerted
  await alert(env, 'p_9', before); await alert(env, 'p_10', before);              // one alert, before the seven days
  await alert(env, 'p_1', thu); await alert(env, 'p_3', thu);                     // Thursday: one alert for two homes
  await alert(env, 'p_4', thu2);                                                  // and one for one
  await alert(env, 'p_5', fri); await alert(env, 'p_6', fri2); await alert(env, 'p_7', fri3);   // Friday: three
  for (const [id, thumb, day] of [['p_1', 1, 4], ['p_3', 1, 4], ['p_4', 1, 5], ['p_5', -1, 5], ['p_6', -1, 5]] as const) await answer(env, id, v[id]!, thumb, at(day, 21));
  await answer(env, 'p_8', p8, 1, at(5, 22));
}

const part = (page: string, from: string, to: string) => {
  const i = page.indexOf(from);
  assert.ok(i >= 0, `the page has ${from}`);
  const j = page.indexOf(to, i + from.length);
  return page.slice(i, j < 0 ? undefined : j + to.length);
};
const section = (page: string, title: string) => part(page, `>${title}</h2>`, '</section>');
const stripOf = (page: string) => part(page, '<a class="jstrip"', '</a>');

test('Today: under the quiet line, a strip of three figures that is one link to How the judges do', async () => {
  const { env } = testDb();
  await aWeek(env);
  const page = await (await renderOpportunities(env, await whoOf(env), NOW)).text();
  const strip = stripOf(page);
  assert.match(page, /<p class="quiet">[^\n]*<\/p>\n<a class="jstrip" href="\/judges"/, 'right under the line about the sources');
  assert.ok(page.indexOf('<a class="jstrip"') < page.indexOf('<div class="sect" id="unread-head"'), 'before the homes');
  assert.equal([...strip.matchAll(/<a\b/g)].length, 1, 'the whole strip is one link, with no other inside it');
  assert.match(strip, /aria-label="How the judges do: 5 alerts this week, your line is 2 to 3; you’d visit 4 of 6 final calls; 68 hours to your phone for half the homes\."/,
    'its name says the three figures in words');
  // The week's alerts, drawn: a bar a day, the number amber over his line.
  assert.match(strip, /<span class="jlab">Alerts this week<\/span><span class="jnum a">5<\/span><svg class="jspark"[^>]*aria-hidden="true">/);
  assert.equal([...strip.matchAll(/<rect [^>]*class="a"\/>/g)].length, 2, 'Thursday and Friday');
  assert.equal([...strip.matchAll(/<rect [^>]*class="none"\/>/g)].length, 5, 'and five days with none');
  assert.match(strip, /<span class="jsub">your line is 2–3<\/span>/);
  // The final calls he would visit, as a ring.
  assert.match(strip, /<span class="jlab">Final calls<\/span><span class="jr"><svg class="jring"[^>]*><circle [^>]*class="rt"\/><circle [^>]*class="ra" stroke-dasharray="(\d+\.\d+) (\d+\.\d+)"/);
  const [, arc, round] = /class="ra" stroke-dasharray="([\d.]+) ([\d.]+)"/.exec(strip)!;
  assert.ok(Math.abs(Number(arc) / Number(round) - 4 / 6) < 0.001, 'four of six round the ring');
  assert.match(strip, /<span class="jnum">4\/6<\/span><\/span><span class="jsub">you’d visit<\/span>/);
  // The time to his phone, with its median marked.
  assert.match(strip, /<span class="jlab">To your phone<\/span><span class="jnum">68 h<\/span><svg class="jmed"[^>]*>[\s\S]*class="half"[\s\S]*class="mk"/);
  assert.match(strip, /<span class="jsub">for half the homes<\/span>/);
});

test('How the judges do: the week against his line, his answers, the time to his phone, each version', async () => {
  const { env } = testDb();
  await aWeek(env);
  const page = await (await renderJudges(env, await whoOf(env), NOW)).text();
  assert.match(page, /<title>How the judges do<\/title>/);
  assert.match(page, /<a class="back phone" href="\/settings"><svg[^>]*>[\s\S]*?<\/svg>Settings<\/a><h1 class="title">How the judges do<\/h1>/, 'a page of Settings, with its way back');
  assert.match(page, /<p class="lead">Measured against your answers and the alerts that reached your phone\.<\/p>/);
  assert.deepEqual([...page.matchAll(/<h2 id="j-[a-z]+">([^<]+)<\/h2>/g)].map((m) => m[1]),
    ['Alerts this week', 'Your answers', 'Time to your phone', 'By version of the judges']);
  const tabs = part(page, '<nav class="tabs"', '</nav>');
  assert.match(tabs, /<a href="\/settings" class="on" aria-current="page" data-tab="settings">/, 'the Settings tab is lit');
  assert.match(tabs, /<a href="\/judges" class="on" aria-current="page" data-tab="judges">How the judges do<\/a>/, 'and so is the page in the rail');

  const week = section(page, 'Alerts this week');
  assert.match(week, /<div class="jline" role="img" aria-label="5 alerts this week, against your line of 2 to 3 a week\."><span>This week<\/span><span class="tr"><i class="a" style="width:92\.0%"><\/i><\/span><b class="a">5<\/b><span>Your line<\/span><span class="tr"><i class="g" style="width:55\.2%"><\/i><\/span><b class="g">2–3<\/b><\/div>/);
  assert.match(week, /<svg class="jweek"[^>]*role="img" aria-label="5 alerts in the last seven days: 2 on Thursday and 3 on Friday\.">/);
  assert.deepEqual([...week.matchAll(/<text [^>]*>([A-Z][a-z]{2})<\/text>/g)].map((m) => m[1]), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.match(week, /class="today">Sun<\/text>/, 'today in bold, as the runs of the week');
  assert.deepEqual([...week.matchAll(/class="n">(\d+)<\/text>/g)].map((m) => m[1]), ['2', '3'], 'each day its number over its bar');
  assert.equal([...week.matchAll(/<line [^>]*class="none"\/>/g)].length, 5, 'a dash on a day with none');
  assert.match(week, /<p class="cap">6 homes in these 5 alerts\.<\/p>/);

  const answers = section(page, 'Your answers');
  assert.match(answers, /<p class="jbig"><b class="g">6 of 8<\/b><span>agree with the judges<\/span><\/p>/);
  const row = (tier: string) => part(answers, `<th scope="row">${tier}</th>`, '</tr>');
  assert.equal(row('Opportunity'), '<th scope="row">Opportunity</th><td class="ok"><b>5</b><span>agree</span></td><td class="miss"><b>2</b><span>alerted, not wanted</span></td></tr>');
  assert.equal(row('Maybe'), '<th scope="row">Maybe</th><td class="zero"><b>0</b><span>none held back</span></td><td class="ok"><b>1</b><span>agree</span></td></tr>');
  assert.ok(!answers.includes('<th scope="row">No</th>'), 'no row for a No he never answered');
  assert.match(answers, /<thead><tr><td><\/td><th scope="col">Worth a visit<\/th><th scope="col">Not for me<\/th><\/tr><\/thead>/);
  assert.match(answers, /<p class="cap">The final call: you’d visit 4 of its 6 opportunities\. Measured with pushes from a score of 77, as now\.<\/p>/);
  assert.match(answers, new RegExp(`<a class="jmore" href="${TO_ANSWER.replace(/[?&]/g, (c) => (c === '?' ? '\\?' : '&amp;'))}"><span class="txt"><b>Answer 12 more</b><small>2 alerted homes wait for an answer\\. With 20, a change to your words is measured before it ships\\.</small></span><svg`));

  const time = section(page, 'Time to your phone');
  assert.match(time, /<p class="jbig"><b>68 h<\/b><span>or less for half the homes<\/span><\/p>/);
  assert.match(time, /<svg class="jhours"[^>]*aria-label="From first seen to alert, for 8 homes: half took 68 hours or less\. 1 in 20 to 30 hours, 1 in 30 to 40 hours, 1 in 50 to 60 hours, 2 in 60 to 70 hours, 1 in 90 to 100 hours and 2 in 100 hours or more\.">/);
  assert.equal([...time.matchAll(/<rect [^>]*class="on"\/>/g)].length, 6, 'a bar for each ten hours that holds a home');
  assert.equal([...time.matchAll(/<rect [^>]*class="none"\/>/g)].length, 5, 'a flat one for each that holds none');
  const median = Number(/<line x1="([\d.]+)"[^>]*class="med"\/>/.exec(time)![1]);
  assert.ok(Math.abs(median - (68 / 110) * 330) < 0.1, 'the median, dashed, at 68 of 110 hours');
  assert.deepEqual([...time.matchAll(/<text [^>]*>([^<]+)<\/text>/g)].map((m) => m[1]), ['0', '1 day', '2 days', '3 days', '4 days']);
  assert.match(time, /<p class="cap">From the first time a run saw a home to its alert\. The last bar holds 100 h and more\.<\/p>/);

  const versions = section(page, 'By version of the judges');
  assert.deepEqual([...versions.matchAll(/<li><span>([^<]+)<\/span><span class="tr" aria-hidden="true"><i style="width:([\d.]+)%"><\/i><\/span><span class="n">([^<]+)<span class="vh"> agree<\/span><\/span><\/li>/g)]
    .map((m) => [m[1], m[2], m[3]]), [['Since 20 Nov', '66.7', '4 of 6'], ['16 to 18 Nov', '100.0', '2 of 2']]);
  assert.match(versions, /An answer counts once a home, the last one you gave\./);
  assert.ok(!/[A-Z]{4,}|·/.test(page.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<svg[\s\S]*?<\/svg>/g, '').replace(/<!doctype html>/i, '')), 'no capitals for labels, no middle dots');

  // A home he passed on is answered too: one fewer waits.
  await byHand(env).prepare(`INSERT INTO steps (hunt_id, property_id, step, person_id, at) VALUES ('${OWNER_HUNT}', 'p_10', 'passed', '${OWNER}', ?)
    ON CONFLICT(hunt_id, property_id) DO UPDATE SET step = excluded.step, at = excluded.at`).bind(at(5, 9)).run();
  assert.match(section(await (await renderJudges(env, await whoOf(env), NOW)).text(), 'Your answers'), /<small>1 alerted home waits for an answer\. /);
});

test('a count of final calls too long to stand beside the ring is drawn smaller', async () => {
  const { env } = testDb();
  for (let i = 0; i < 15; i++) {
    const v = await judged(env, `p_${i}`, 'opportunity');
    await answer(env, `p_${i}`, v, i < 12 ? 1 : -1, at(2, i));
  }
  const strip = stripOf(await (await renderOpportunities(env, await whoOf(env), NOW)).text());
  assert.match(strip, /<span class="jnum long">12\/15<\/span>/);
  assert.match(strip, /you’d visit 12 of 15 final calls/);
});

test('a wait under an hour is said in minutes, on the strip and on the page', async () => {
  const { env } = testDb();
  await judged(env, 'p_1', 'opportunity', { seen: at(5, 9) });
  await alert(env, 'p_1', at(5, 9) + 40 * 60_000);
  const strip = stripOf(await (await renderOpportunities(env, await whoOf(env), NOW)).text());
  assert.match(strip, /<span class="jnum">40 min<\/span>/);
  assert.match(strip, /40 minutes to your phone for half the homes\./);
  const time = section(await (await renderJudges(env, await whoOf(env), NOW)).text(), 'Time to your phone');
  assert.match(time, /<b>40 min<\/b><span>or less for half the homes<\/span>/);
  assert.match(time, /half took 40 minutes or less\. 1 within 10 hours\./);
});

test('How the judges do, before he has answered: how to start, and nothing drawn as zero that is not known', async () => {
  const { env } = testDb();
  let page = await (await renderJudges(env, await whoOf(env), NOW)).text();
  const answers = section(page, 'Your answers');
  assert.match(answers, /<p class="jnone">No answers yet\. Open an alerted home and say Worth a visit or Not for me: each answer is set against what the judges said of it\.<\/p>/);
  assert.match(answers, /<a class="jmore" href="\/all\?tier=opportunity&amp;mine=none"><span class="txt"><b>Answer 20<\/b><small>No home has been alerted yet\. With 20, /);
  assert.ok(!answers.includes('<table') && !answers.includes('class="jbig"'), 'no table and no share of nothing');
  assert.ok(!page.includes('By version of the judges'), 'no version to show');
  const week = section(page, 'Alerts this week');
  assert.match(week, /<b class="g">0<\/b>/, 'no alerts: under his line');
  assert.match(week, /aria-label="No alerts in the last seven days\."/);
  assert.match(week, /<p class="cap">No alert has reached your phone yet\.<\/p>/);
  assert.match(section(page, 'Time to your phone'), /<p class="jnone">Nothing to measure yet: no alert has reached your phone\.<\/p><\/section>/);
  assert.ok(!page.includes('class="jhours"'), 'no bins drawn for no wait');

  const today = stripOf(await (await renderOpportunities(env, await whoOf(env), NOW)).text());
  assert.match(today, /aria-label="How the judges do: no alerts this week, your line is 2 to 3; no final call answered yet; no alert yet\."/);
  assert.match(today, /<span class="jnum g">0<\/span>/);
  assert.match(today, /<svg class="jring"[^>]*><circle [^>]*class="q"\/><\/svg><span class="jnum">–<\/span><\/span><span class="jsub">answer an alert<\/span>/, 'the ring unknown, and how to start');
  assert.match(today, /<span class="jnum">–<\/span><svg class="jmed"[^>]*><line [^>]*class="q"\/><\/svg><span class="jsub">no alert yet<\/span>/);

  // Alerts before the seven days only: none this week, and the time to his phone still measured.
  await judged(env, 'p_1', 'opportunity', { seen: MONDAY - 3 * DAY });
  await alert(env, 'p_1', MONDAY - DAY);
  page = await (await renderJudges(env, await whoOf(env), NOW)).text();
  assert.match(section(page, 'Alerts this week'), /<p class="cap">No alert reached your phone in the last seven days\.<\/p>/);
  assert.match(section(page, 'Time to your phone'), /<b>48 h<\/b>/);
  assert.match(section(page, 'Your answers'), /<small>1 alerted home waits for an answer\. /);
});

test('the alerts figure is green at his line of three a week or under, amber over it, on the strip and on the page', async () => {
  assert.equal(ALERT_LINE, 3);
  for (const [n, cls] of [[3, 'g'], [4, 'a']] as const) {
    const { env } = testDb();
    for (let i = 0; i < n; i++) {
      await judged(env, `p_${i}`, 'opportunity', { seen: at(i, 1) });
      await alert(env, `p_${i}`, at(i, 9));
    }
    const strip = stripOf(await (await renderOpportunities(env, await whoOf(env), NOW)).text());
    assert.match(strip, new RegExp(`<span class="jnum ${cls}">${n}</span>`), `${n} alerts on the strip`);
    assert.equal([...strip.matchAll(new RegExp(`<rect [^>]*class="${cls}"/>`, 'g'))].length, n, 'its bars the same');
    const week = section(await (await renderJudges(env, await whoOf(env), NOW)).text(), 'Alerts this week');
    assert.match(week, new RegExp(`<i class="${cls}" style="width:92\\.0%"></i></span><b class="${cls}">${n}</b>`), `${n} alerts against his line`);
    assert.equal([...week.matchAll(new RegExp(`<rect [^>]*class="${cls}"/>`, 'g'))].length, n, 'a bar a day, the same colour');
    assert.match(week, /<i class="g" style="width:[\d.]+%"><\/i><\/span><b class="g">2–3<\/b>/, 'his line always green');
  }
});

test('Answer N more: the answers still wanting to 20, and with 20 a plain line that a change can now be measured', async () => {
  assert.equal(ANSWERS_TO_MEASURE, 20);
  const { env } = testDb();
  for (let i = 0; i < 20; i++) {
    const v = await judged(env, `p_${i}`, i % 2 ? 'maybe' : 'opportunity');
    await answer(env, `p_${i}`, v, i % 2 ? -1 : 1, at(1, i));
    if (i === 18) assert.match(section(await (await renderJudges(env, await whoOf(env), NOW)).text(), 'Your answers'), /<b>Answer 1 more<\/b>/, 'nineteen: one more');
  }
  const answers = section(await (await renderJudges(env, await whoOf(env), NOW)).text(), 'Your answers');
  assert.match(answers, /<p class="jbig"><b class="g">20 of 20<\/b>/);
  assert.match(answers, /<p class="jdone">With 20 answers, a change to your words can now be measured before it ships\.<\/p>/);
  assert.ok(!answers.includes('class="jmore"') && !answers.includes('<a '), 'a line, not a link');
});

test('a No he answered gets its row; one he would visit is a home held back he wanted', async () => {
  const { env } = testDb();
  const v = await judged(env, 'p_1', 'no');
  await answer(env, 'p_1', v, 1, at(2, 9));
  const answers = section(await (await renderJudges(env, await whoOf(env), NOW)).text(), 'Your answers');
  assert.equal(part(answers, '<th scope="row">No</th>', '</tr>'), '<th scope="row">No</th><td class="miss"><b>1</b><span>held back, wanted</span></td><td class="zero"><b>0</b><span>agree</span></td></tr>');
  assert.match(answers, /<b class="g">0 of 1<\/b><span>agree with the judges/);
  assert.match(answers, /<p class="cap">You haven’t answered an opportunity of the final call yet\. Measured with pushes from a score of 77, as now\.<\/p>/);
});

test('Settings: How the judges do in the watcher, with its state in one line; behind the session', async () => {
  const { env } = testDb();
  await aWeek(env);
  const page = await (await browse(env, '/settings', { headers: { cookie: await session(env) } })).text();
  const watcher = part(page, '<h2>The watcher</h2>', '</div>');
  assert.deepEqual([...watcher.matchAll(/<a class="item" href="([^"]+)">/g)].map((m) => m[1]), ['/judges'], 'the watcher holds How the judges do; Health and the house hunts are in Admin, the run\'s numbers with what the hunt wants');
  assert.match(watcher, /<a class="item" href="\/judges"><span class="txt">How the judges do<small>6 of 8 answers agree, [^<]+ this week<\/small><\/span><svg/);
  assert.equal(judgesWords({ answers: 9, agree: 7 }, 24), '7 of 9 answers agree, 24 alerts this week');
  assert.equal(judgesWords({ answers: 0, agree: 0 }, 1), 'No answers yet, 1 alert this week');
  assert.equal(judgesWords({ answers: 1, agree: 1 }, 0), '1 of 1 answer agrees, no alerts this week');
  assert.equal(judgesWords({ answers: 9, agree: 1 }, 2), '1 of 9 answers agrees, 2 alerts this week');
  const res = await browse(env, '/judges');
  assert.equal(res.status, 303, 'behind his session like every page');
  assert.ok(res.headers.get('location')!.startsWith('/login/'));
  const ok = await browse(env, '/judges', { headers: { cookie: await session(env) } });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /<h1 class="title">How the judges do<\/h1>/);
  assert.equal((await browse(env, '/judges', { method: 'POST', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } })).status, 404, 'a page to read, nothing to post');
});

test('Answer N more links to All homes, the opportunities he has set no status on', async () => {
  const { env, raw } = testDb();
  for (const [id, tier] of [['p_open', 'opportunity'], ['p_maybe', 'maybe'], ['p_watch', 'opportunity'], ['p_passed', 'opportunity']] as const) await judged(env, id, tier);
  setStep(raw, 'p_watch', 'watching', 1);
  setStep(raw, 'p_passed', 'passed', 1);
  assert.equal(TO_ANSWER, '/all?tier=opportunity&mine=none');
  const list = await (await browse(env, TO_ANSWER, { headers: { cookie: await session(env) } })).text();
  assert.deepEqual([...new Set([...list.matchAll(/<li class="row[^"]*"><a href="\/all\?[^"]*p=(p_[a-z]+)"/g)].map((m) => m[1]))], ['p_open']);
});
