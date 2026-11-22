// The strip at the top of Today links to How the judges do in Settings, beside the watcher's health.
// Both show the week's alerts, the share of final calls the reader would visit and the time
// from first seen to the reader's phone. The page also compares answers with the judges' calls
// and shows each version of the judges.
// The numbers are judges.ts's, each drawn as well as written (lib/draw.ts).

import type { Env } from '../env.ts';
import { hinted, pageHunt, tagOf, type Who } from '../people.ts';
import { crewOf, thumbWord, type Crew } from '../crew.ts';
import { agreement, alerts, ANSWERS_TO_MEASURE, floorFor, type Agreement, type Alerts, type Cell, type Tier } from '../judges.ts';
import { againstLine, alertsSpark, alertsWeek, hourBins, medianMark, shareRing, waitLong, waitWords } from '../lib/draw.ts';
import { CHEVRON_LEFT, count, dayMonth, esc, page } from '../lib/html.ts';
import { railState } from './settings.ts';
import { huntLine, huntName } from './switch.ts';

/** The default target is two or three alerts a week.
 *  The weekly count is amber above the upper limit and green otherwise. */
export const ALERT_LINE = 3;
const LINE_WORDS = '2–3';

/** Where he answers the alerted homes: All homes, the opportunities still for sale that he has set
 *  no status on (not passed, not on his shortlist). The nearest list there is: none of All homes'
 *  filters reads his Worth a visit or Not for me, so a home he answered without setting a status
 *  is in it too. */
export const TO_ANSWER = '/all?tier=opportunity&mine=none';

const CHEVRON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

/** The first ten hours a home of the alerts could have taken: the start of the first bin that holds one. */
const soonest = (x: Alerts): number | null => {
  const i = x.hours.bins.findIndex((c) => c > 0);
  return i < 0 ? null : i * 10;
};

// ---------------------------------------------------------------- the strip on Today

/** The strip at the top of Today links to the judges page. Its accessible name gives the week's
 *  alerts, the final calls the reader would visit and the time to their phone.
 *  Only the hunt owner sees the default target and the warning above it.
 *  `tag` keeps the link in the current hunt for someone in two or more (people.ts tagOf). */
export function judgesStrip(a: Agreement, x: Alerts, owner: boolean, tag?: string): string {
  const n = x.week.alerts, over = owner && n > ALERT_LINE;
  const { up, down } = a.final, calls = up + down;
  const median = x.hours.median;
  const share = `${count(up)}/${count(calls)}`;
  const said = [
    `${n ? plural(n, 'alert') : 'no alerts'} this week${owner ? `, your line is ${LINE_WORDS.replace('–', ' to ')}` : ''}`,
    calls ? `you’d visit ${count(up)} of ${count(calls)} final calls` : 'no final call answered yet',
    median === null ? (x.pushed ? 'no time to your phone measured' : 'no alert yet') : `${waitLong(median)} to your phone for half the homes`,
  ];
  const col = (label: string, figure: string, sub: string) => `<span class="jc"><span class="jlab">${label}</span>${figure}<span class="jsub">${sub}</span></span>`;
  return `<a class="jstrip" href="/judges${esc(hinted(tag))}" aria-label="${esc(`How the judges do: ${said.join('; ')}.`)}">${
    col('Alerts this week', `<span class="jnum${owner ? ` ${over ? 'a' : 'g'}` : ''}">${esc(count(n))}</span>${alertsSpark(x.days, over)}`, owner ? `your line is ${LINE_WORDS}` : '')}${
    col('Final calls', `<span class="jr">${shareRing(up, calls)}<span class="jnum${share.length > 3 ? ' long' : ''}">${calls ? esc(share) : '–'}</span></span>`, calls ? 'you’d visit' : 'answer an alert')}${
    col('To your phone', `<span class="jnum">${median === null ? '–' : esc(waitWords(median))}</span>${medianMark(median, soonest(x))}`,
      median === null ? (x.pushed ? 'not measured' : 'no alert yet') : 'for half the homes')}</a>`;
}

// ---------------------------------------------------------------- the page

const DAY_NUMBER = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'Europe/Brussels' });
const MONTH = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Europe/Brussels' });
const DAY = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Brussels' });

/** "18 Nov", "16 to 20 Nov", "28 Oct to 3 Nov": the days of a version's answers. */
function days(first: number, last: number): string {
  if (DAY.format(first) === DAY.format(last)) return dayMonth(first);
  if (MONTH.format(first) === MONTH.format(last)) return `${DAY_NUMBER.format(first)} to ${dayMonth(last)}`;
  return `${dayMonth(first)} to ${dayMonth(last)}`;
}

/** The week's alerts, with a comparison to the default target for the hunt owner and a bar for each day. */
function alertsPart(x: Alerts, owner: boolean): string {
  const { alerts: n, homes } = x.week;
  const over = owner && n > ALERT_LINE;
  const held = n ? `${plural(homes, 'home')} in ${n === 1 ? 'this one alert' : `these ${count(n)} alerts`}.`
    : x.pushed ? 'No alert reached your phone in the last seven days.' : 'No alert has reached your phone yet.';
  return `<section class="jsec" aria-labelledby="j-alerts"><h2 id="j-alerts">Alerts this week</h2>${owner ? againstLine(n, ALERT_LINE, LINE_WORDS, over) : ''}${
    alertsWeek(x.days, over)}<p class="cap">${esc(held)}</p></section>`;
}

/** One cell of what the judge said against what he said: an answer that agrees in green, one that
 *  does not in red, none in grey. */
function cell(n: number, agrees: boolean, words: string, none: string): string {
  const cls = agrees ? (n ? 'ok' : 'zero') : n ? 'miss' : 'zero';
  return `<td class="${cls}"><b>${esc(count(n))}</b><span>${esc(agrees || n ? words : none)}</span></td>`;
}

const TIER_WORD: Record<Tier, string> = { opportunity: 'Opportunity', maybe: 'Maybe', no: 'No' };

/** A row a tier the judge gave, a column his answer. An opportunity under its hunt's floor is held back
 *  (store.ts, tellable): once one is answered, the page gives those a row of their own under
 *  the ones pushed, as the headline counts them. The owner's two say their scores, by the hunt's `floor`; a
 *  member's say "pushed" and "held back", since a member reads no floor (in one row
 *  a member would read that a home never pushed was "alerted, not wanted"). Every hunt is pushed now, so
 *  every page reads "alerted, not wanted". A No is shown once one is answered. `owner`: the
 *  owner is viewing. The column says the hunt's own "Not for me", or "Not for us" in a shared hunt (crew.ts
 *  thumbWord). */
function tierTable(a: Agreement, owner: boolean, floor: number, crew: Crew): string {
  const row = (th: string, { up, down }: Cell, sent: boolean) => `<tr><th scope="row">${th}</th>${sent
    ? `${cell(up, true, 'agree', '')}${cell(down, false, 'alerted, not wanted', 'none unwanted')}`
    : `${cell(up, false, 'held back, wanted', 'none held back')}${cell(down, true, 'agree', '')}`}</tr>`;
  const split = a.under.up + a.under.down > 0;
  const rows = [
    row(split ? `${TIER_WORD.opportunity}<small>${owner ? `${floor} or more` : 'pushed'}</small>` : TIER_WORD.opportunity, a.tiers.opportunity, true),
    split ? row(`${TIER_WORD.opportunity}<small>${owner ? `under ${floor}` : 'held back'}</small>`, a.under, false) : '',
    row(TIER_WORD.maybe, a.tiers.maybe, false),
    a.tiers.no.up + a.tiers.no.down > 0 ? row(TIER_WORD.no, a.tiers.no, false) : '',
  ].join('');
  return `<table class="jtiers"><caption class="vh">What the judges said, against your answer</caption><thead><tr><td></td><th scope="col">Worth a visit</th><th scope="col">${esc(thumbWord(-1, crew))}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Answer N more, as a row to the alerted homes, in the page's hunt (`tag`); with enough answers, a line that says so. */
function moreToAnswer(a: Agreement, x: Alerts, tag?: string): string {
  const left = ANSWERS_TO_MEASURE - a.answers;
  if (left <= 0) return `<p class="jdone">With ${esc(plural(a.answers, 'answer'))}, a change to your words can now be measured before it ships.</p>`;
  const waiting = Math.max(0, x.pushed - x.liked - x.disliked - x.passed);
  const wait = !x.pushed ? 'No home has been alerted yet.' : waiting === 0 ? 'Every alerted home has an answer.'
    : waiting === 1 ? '1 alerted home waits for an answer.' : `${count(waiting)} alerted homes wait for an answer.`;
  return `<a class="jmore" href="${esc(`${TO_ANSWER}${hinted(tag, true)}`)}"><span class="txt"><b>Answer ${esc(count(left))}${a.answers ? ' more' : ''}</b><small>${
    esc(`${wait} With ${ANSWERS_TO_MEASURE}, a change to your words is measured before it ships.`)}</small></span>${CHEVRON}</a>`;
}

/** The line these answers are measured by, which moves with the hunt's share (push-line.ts). */
const byLine = (line: number) => (line === 0 ? 'Measured with every opportunity pushed, as now.' : `Measured with pushes from a score of ${line}, as now.`);

/** His answers that stand against what the judges said, and the final call's alone. `owner`: the owner is viewing,
 *  who reads the hunt's `floor`. */
function answersPart(a: Agreement, x: Alerts, owner: boolean, floor: number, crew: Crew, tag?: string): string {
  const head = '<section class="jsec" aria-labelledby="j-answers"><h2 id="j-answers">Your answers</h2>';
  if (!a.answers) {
    return `${head}<p class="jnone">${esc(`No answers yet. Open an alerted home and say Worth a visit or ${thumbWord(-1, crew)}: each answer is set against what the judges said of it.`)}</p>${moreToAnswer(a, x, tag)}</section>`;
  }
  const { up, down } = a.final, calls = up + down;
  const final = !calls ? 'You haven’t answered an opportunity of the final call yet.'
    : calls === 1 ? `The final call: you’d ${up ? '' : 'not '}visit its one opportunity.`
      : `The final call: you’d visit ${count(up)} of its ${count(calls)} opportunities.`;
  return `${head}<p class="jbig"><b class="g">${esc(count(a.agree))} of ${esc(count(a.answers))}</b><span>${a.agree === 1 ? 'agrees' : 'agree'} with the judges</span></p>${
    tierTable(a, owner, floor, crew)}<p class="cap">${esc(final)}${owner ? ` ${esc(byLine(floor))}` : ''}</p>${moreToAnswer(a, x, tag)}</section>`;
}

/** From the first time a run saw a home to its alert: the median, and ten hours a bar. */
function timePart(x: Alerts): string {
  const head = '<section class="jsec" aria-labelledby="j-time"><h2 id="j-time">Time to your phone</h2>';
  const median = x.hours.median;
  if (median === null) {
    // An alert that came before the home's first sighting, by the clocks, is no wait to measure.
    return `${head}<p class="jnone">${x.pushed ? 'Nothing to measure yet.' : 'Nothing to measure yet: no alert has reached your phone.'}</p></section>`;
  }
  const last = x.hours.bins[x.hours.bins.length - 1]! > 0 ? ' The last bar holds 100 h and more.' : '';
  return `${head}<p class="jbig"><b>${esc(waitWords(median))}</b><span>or less for half the homes</span></p>${hourBins(x.hours.bins, median)}<p class="cap">From the first time a run saw a home to its alert.${last}</p></section>`;
}

/** Each version of the judges his answers were given on, the newest first: a bar of the answers
 *  that agree, and how many. */
function versionsPart(a: Agreement): string {
  if (!a.versions.length) return '';
  const rows = a.versions.map((v, i) => {
    const share = v.answers ? (v.agree / v.answers) * 100 : 0;
    return `<li><span>${esc(i === 0 ? `Since ${dayMonth(v.first)}` : days(v.first, v.last))}</span><span class="tr" aria-hidden="true"><i style="width:${share.toFixed(1)}%"></i></span><span class="n">${
      esc(`${count(v.agree)} of ${count(v.answers)}`)}<span class="vh"> ${v.agree === 1 ? 'agrees' : 'agree'}</span></span></li>`;
  }).join('');
  return `<section class="jsec" aria-labelledby="j-versions"><h2 id="j-versions">By version of the judges</h2><ul class="jvers">${rows}</ul>
<p class="cap note">A version is your words, the context and the judges’ prompts as they stood. An answer counts once a home, the last one you gave.</p></section>`;
}

export async function renderJudges(env: Env, who: Who, now: number): Promise<Response> {
  const hunt = pageHunt(who), floor = floorFor(who, hunt);
  const [a, x, rail, crew] = await Promise.all([agreement(env, hunt, floor), alerts(env, hunt, now), railState(env, who, now), crewOf(env, hunt)]);
  const body = `<div class="page judges"><a class="back phone" href="/settings">${CHEVRON_LEFT}Settings</a><h1 class="title">How the judges do${huntLine(who, pageHunt(who))}</h1>
<p class="lead">Measured against your answers and the alerts that reached your phone.</p>
<div class="jcols">${alertsPart(x, who.person.owner)}${answersPart(a, x, who.person.owner, floor, crew, tagOf(who, hunt))}${timePart(x)}${versionsPart(a)}</div></div>`;
  return page('How the judges do', body, 200, true, { active: 'judges', rail, huntName: huntName(who, pageHunt(who)) });
}
