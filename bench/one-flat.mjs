// One flat and three buyers: the top of the example's first page, and the page /one-flat-three-buyers for whoever comes from a search, with a browser or without one. What they say is worked out here from the example's own files: the flat's ads and what
// changed in them (examples/look/hunt.json), what each buyer wrote (there, and in searches.json), and what the judges answered (examples/results/, examples/searches/). Written by hand are only the sentences around
// that, the English of one Dutch sentence, and which of the wishes are shown. site/worker/one-flat.test.ts holds the page against the files.

import english from '../examples/look/english.json' with { type: 'json' };
import its from '../examples/look/hunt.json' with { type: 'json' };
import beside from '../examples/look/searches.json' with { type: 'json' };
import first from '../examples/results/14-bright-flat.json' with { type: 'json' };
import nele from '../examples/searches/nele-and-wout/results/14-bright-flat.json' with { type: 'json' };
import robin from '../examples/searches/robin/results/14-bright-flat.json' with { type: 'json' };
import { rewrite, wordsOf } from '../site/worker/lib/ad-words.ts';
import { esc, TIER_LABEL } from '../site/worker/lib/html.ts';
import { OWNER_HUNT } from '../site/worker/people.ts';
import { CODE, command, euros, GRADE, HOW, maker, openPage, policyOf, SAID, STORY, ways } from './open-page.mjs';
import { RANKED, ranking } from './ranked.mjs';

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], NTH = ['ground', 'first', 'second', 'third', 'fourth', 'fifth'];
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const day = (at, more = {}) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/Brussels', ...more });

// ---------------------------------------------------------------- the flat and its ad

const ID = Object.keys(its.names).find((id) => its.names[id] === '14-bright-flat'), ads = its.listings.filter((l) => l.property_id === ID).sort((a, b) => a.first_seen - b.first_seen);
const [oldest] = ads, ad = JSON.parse(ads.at(-1).data), change = its.events.find((e) => e.property_id === ID && e.kind === 'description'), text = JSON.parse(oldest.data).description, { went, came } = rewrite(change.old, text);
/** Its pages show the English of the sentences that they quote. This one is on none of them. */
const ENGLISH = { ...english, 'De aankoop van een staanplaats in de kelderverdieping is verplicht (€ 19.000)': 'Buying a parking space in the basement is compulsory (€19,000)' };

/** What the ad said from a day on: its sentence on parking, the asking price, and what whoever buys the flat has to pay. */
function version(at, words, said) {
  const { how, price } = wordsOf(words).parking, must = how === 'must';
  return { at, said: `${said}.`, english: `${ENGLISH[said]}.`, asks: oldest.price, parking: price, must, pays: oldest.price + (must ? price : 0) };
}
const before = version(oldest.first_seen, change.old, went[0]), after = version(change.at, text, came[0]);
/** What is real of it (examples/README.md). */
const MADE = 'The flat is made after a real one, with its details changed. The buyers are made up.';
export const flat = { id: ID, before, after, changed: day(after.at), days: COUNT[Math.round((after.at - before.at) / 864e5)], photo: `/photos/${ads.at(-1).source_id}/1.jpg`, ads: ads.map((l) => `/ads/${l.source_id}`) };

// ---------------------------------------------------------------- the buyers

const sunLink = `/all/map?sun=355-1230&amp;tap=${ID}&amp;room=r1&amp;back=1`;
const RESULTS = { [OWNER_HUNT]: first, h_robin00000: robin, h_nelewout00: nele };
const wrote = (hunt) => (hunt === OWNER_HUNT ? its.guidance : beside.searches.find((s) => s.hunt.id === hunt).guidance);
/** Which of their wishes are shown: the number of each, and from which of its sentences to which. */
const SHOWN = { [OWNER_HUNT]: [[3, 0, 2], [2, 0, 2], [4, 0, 1]], h_robin00000: [[4, 1, 3], [3, 1, 2], [7, 0, 2]], h_nelewout00: [[1, 0, 2], [11, 0, 2]] };
/** A wish in the words of whoever wrote it. */
const wish = (hunt, [n, from, to]) => wrote(hunt).split(/^(?=\d+\. )/m).find((w) => w.startsWith(`${n}. `)).slice(`${n}. `.length).replaceAll('**', '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) (?=[\p{Lu}€\d])/u).slice(from, to).join(' ');
/** An amount that a buyer names in their wishes. */
const amount = (hunt, words) => Number(words.exec(wrote(hunt))[1].replaceAll(',', ''));
const km = JSON.parse(first.input).around.places.find((p) => p.name === 'Station').km.toFixed(1);
/** What decided it, in a sentence: the numbers are the ad's, the judge's and the buyers' own. */
const DECIDED = {
  [OWNER_HUNT]: `${capital(COUNT[ad.bedrooms])} bedrooms, ${km} km from the station, and within the ${euros(amount(OWNER_HUNT, /€([\d,]+) is the most we can pay/))} they can pay.`,
  h_robin00000: `High energy use, ${ad.epc_kwh} kWh/m² a year, and ${euros(after.pays - amount('h_robin00000', /stay under €([\d,]+)/))} more than Robin hopes to pay.`,
  h_nelewout00: `They want a house with a garden. A flat only counts under ${euros(amount('h_nelewout00', /exception:\*\* under €([\d,]+)/))}.`,
};
/** What each looks for, in a few words of theirs. */
const LOOKS = {
  [OWNER_HUNT]: `Two bedrooms near a station, up to ${euros(amount(OWNER_HUNT, /€([\d,]+) is the most we can pay/))}`,
  h_robin00000: `Finished, low energy use, around ${euros(amount('h_robin00000', /stay under €([\d,]+)/))}`,
  h_nelewout00: `A house with a garden, up to ${euros(amount('h_nelewout00', /€([\d,]+) is the most we can spend/))}`,
};
const model = (id) => id.replace(/^claude-(\w+)-(\d+)-(\d+).*$/, (_, name, a, b) => `Claude ${capital(name)} ${a}.${b}`);

/** The answer for each buyer, the first buyers first. `buyers`: who they are, by their hunt (example-pages.mjs). */
export const answers = (buyers) => Object.entries(buyers).map(([hunt, { who, household }]) => {
  const judged = RESULTS[hunt].verdicts, { tier, score, why } = judged.at(-1).verdict, its = hunt === OWNER_HUNT ? '' : `?c=${hunt}`;
  return { hunt, who, household, tier, score, why, word: TIER_LABEL[tier], decided: DECIDED[hunt], wishes: SHOWN[hunt].map((w) => wish(hunt, w)), before: judged.slice(0, -1).map((v) => v.verdict.score), models: judged.map((v) => model(v.models)),
    page: `/p/${ID}${its}`, wants: `/guidance${its}`, all: `/all${its}` };
});

// ---------------------------------------------------------------- the top of the first page

/** On a phone it stands above the list. On a computer it stands where a home opens, until one is chosen. */
export const FIRST = `<style>
.eg-first{--side:16px;container-type:inline-size;padding:20px var(--side) 22px;border-bottom:1px solid var(--line);font-size:1rem}body.detail-open .eg-first{display:none}.eg-first a{color:var(--blue)}.eg-first p{line-height:1.45;text-wrap:pretty}
.eg-first h1{font-size:1.75rem;line-height:1.12;letter-spacing:-.02em;text-wrap:balance}.eg-first h1+p{margin-top:8px}.eg-go{display:flex;flex-wrap:wrap;align-items:center;gap:6px 20px;margin-top:14px}.eg-first .eg-go a{display:inline-flex;align-items:center;min-height:44px}.eg-first .eg-do{padding:4px 20px;border-radius:999px;background:var(--blue);color:var(--bg);font-weight:600}.eg-first h2{font-size:1.25rem;line-height:1.25;letter-spacing:-.01em;text-wrap:balance}
.eg-flat{margin-top:20px}.eg-flat img{float:right;width:112px;height:84px;margin:2px 0 6px 12px;object-fit:cover;border-radius:10px}.eg-flat p{margin-top:4px}
.eg-three{display:grid;gap:8px;margin:14px 0 0;padding:0;list-style:none;clear:both}.eg-three a{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 10px;height:100%;box-sizing:border-box;padding:11px 14px 12px;border-radius:14px;background:var(--wash)}
.eg-three b{font-weight:600;color:var(--ink)}.eg-three small{flex:1 0 100%;font-size:.9375rem;line-height:1.35;color:var(--soft)}
.eg-three .t{display:flex;justify-content:space-between;align-items:center;gap:10px}.eg-three .t::after{content:"";width:.4em;height:.4em;margin-right:.15em;border:solid var(--faint);border-width:2px 2px 0 0;transform:rotate(45deg)}
.eg-both{margin-top:10px}.eg-both a{display:inline-block;padding:5px 0;font-weight:600}.eg-both small{display:block;font-size:.875rem;color:var(--soft)}
.eg-doors{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.eg-doors a{display:inline-flex;align-items:center;min-height:44px;box-sizing:border-box;padding:4px 14px;border:1px solid var(--line2);border-radius:999px;font-size:.9375rem;line-height:1.25}.eg-first p.eg-doors{display:block;font-size:.875rem;color:var(--soft)}
.eg-doors code{font:.9em ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink)}.eg-words{display:none}
@media (hover:hover){.eg-three a:hover{background:var(--sel)}.eg-doors a:hover{background:var(--wash)}}
@media (min-width:960px){.split>.eg-first{grid-area:1/2;height:100vh;box-sizing:border-box;overflow-y:auto;--side:32px;padding:30px var(--side) 40px;border:0}.split:has(>.eg-first)>.list{grid-area:1/1}body:not(.detail-open) .split:has(>.eg-first)>.detail{display:none!important}}
@container (min-width:520px){.eg-first>div{max-width:58rem}.eg-first h1{font-size:2.125rem}.eg-first h1+p{max-width:40rem;margin-top:10px;font-size:1.0625rem}.eg-first h2{font-size:1.5rem}
.eg-flat{display:grid;grid-template:auto auto/minmax(0,1fr) auto;column-gap:24px;margin-top:26px}.eg-flat img{grid-area:1/2/3/3;float:none;width:200px;height:134px;margin:0;border-radius:14px}.eg-flat h2{align-self:end}.eg-flat p{max-width:36rem;margin-top:8px}
.eg-three{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:20px}.eg-three a{flex-direction:column;flex-wrap:nowrap;justify-content:flex-start;gap:4px;padding:14px 16px 16px}.eg-three .t{order:-1;font-size:1.125rem}.eg-three small{flex:none}.eg-both{margin-top:14px}}
@container (min-width:820px){.eg-first h1{font-size:2.5rem}.eg-flat{margin-top:32px}.eg-flat img{width:330px;height:220px}.eg-three{margin-top:24px}}
@container (min-width:960px){.eg-first>div{display:grid;grid-template-columns:minmax(0,1fr) auto;max-width:96rem}.eg-first>div>*{grid-column:1/-1}.eg-first .eg-both{grid-column:1}.eg-first nav.eg-doors{grid-column:2;align-self:center}
.eg-first .eg-flat{grid-template:auto auto 1fr/minmax(0,1fr) auto;column-gap:32px;margin-top:28px}.eg-flat img{grid-row:1/4;width:360px;height:240px}.eg-first .eg-flat h2{align-self:start}
.eg-words{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;align-self:end;margin:18px 0 0;padding:0;list-style:none}.eg-words li{padding-left:14px;border-left:3px solid var(--line2);line-height:1.45}.eg-words small{display:block;font-size:.875rem;line-height:1.45;color:var(--soft)}}
${RANKED}</style>`;

/** What this is, the flat as a question, the answer for each buyer, the ways to the rest, and all the homes in their order. `rows`: that order (ranked.mjs ranks). `here`: on somebody's own computer (Look), where the code lies beside it and its other doors are commands and files. */
export function firstScreen(buyers, repo = '', here = false, rows = []) {
  const all = answers(buyers);
  return `<section class="eg-first" aria-labelledby="eg-first"><div><h1 id="eg-first">AI that scores homes against what you want</h1>
<p>Open House is open-source software. It reads a property listing and its photos, finds the red flags, and answers opportunity, maybe or no with a score out of 100.</p>${repo ? `
<p class="eg-go"><a class="eg-do" href="${GRADE}">Check a home you found</a> <a href="${HOW}">How it works, in one picture</a></p>` : ''}
<div class="eg-flat"><img src="${flat.photo}" width="1200" height="800" alt="The living room of the flat"><h2>Would you visit this flat at ${euros(after.pays)}?</h2>
<p>The asking price stayed at ${euros(after.asks)}. ${capital(flat.days)} days after the listing appeared, its ${euros(after.parking)} parking space became compulsory. <a href="/p/${ID}/trail">See the words that changed</a></p>
<ul class="eg-words">${[before, after].map((v) => `<li><small>${day(v.at)}</small> “${esc(v.english)}” <small lang="nl">${esc(v.said)}</small></li>`).join('')}</ul></div>
<ul class="eg-three">${all.map((a) => `<li><a href="${a.page}"><b>${a.who}</b> <span class="t ${a.tier}">${a.word} ${a.score}</span> <small>${a.decided}</small></a></li>`).join('')}</ul>
<p class="eg-both"><a href="${STORY}">What each buyer wants</a> · <a href="${sunLink}">See the living room on the 3D sun map</a><small>${MADE}</small></p>
${repo ? `<nav class="eg-doors" aria-label="Use Open House yourself"><a href="${CODE}">Rank your own list</a><a href="${esc(repo)}">The code</a></nav>`
    : here ? '<p class="eg-doors">To grade a home of your own, run <code>uv run python -m house try --new my-homes/first</code>. README.md says how it goes on. The parts that you can use in Python stand in docs/parts.md.</p>' : ''}
${rows.length ? ranking(buyers, LOOKS, rows) : ''}</div></section>`;
}

// ---------------------------------------------------------------- the page

export const TITLE = 'Compare one flat for three home buyers | Open House';
const scores = Object.values(RESULTS).map((r) => r.verdicts.at(-1).verdict.score);
export const WORDS = `One flat scores ${scores[0]}, ${scores[1]} and ${scores[2]} for three home buyers. Its price stayed ${euros(after.asks)}, but with the compulsory parking space it costs ${euros(after.pays)}.`;

const STYLE = `
main{max-width:66rem}main>p,main>pre,.head p,.do p{max-width:42rem}
.head{display:grid;gap:14px 36px}.head img{display:block;width:100%;height:auto;border-radius:14px}.head p:last-child{margin-bottom:0}
.two,.three{display:grid;gap:12px;margin:0 0 16px}.two,.three,.do{padding:0;list-style:none}.two>li,.three>li{display:flex;flex-direction:column;margin:0;padding:16px;border-radius:14px;background:var(--wash)}.do{margin:14px 0 0}.do>li{margin:0;padding-bottom:16px;break-inside:avoid}
h3 small{margin-top:1px;font-weight:400}h4{margin:12px 0 4px;font-size:.875rem;line-height:1.35;color:var(--soft)}
blockquote{margin:0 0 8px;padding-left:12px;border-left:3px solid var(--line2);text-wrap:balance}.two p{margin-bottom:12px}
dl{margin:auto 0 0}dl div{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-top:1px solid var(--line2)}dt{color:var(--soft)}dd{margin:0;font-weight:600}
.score{display:flex;align-items:baseline;gap:8px;margin:0;font-size:1.0625rem;font-weight:600}.score b{font-size:2.25rem;line-height:1.1;letter-spacing:-.02em}.opportunity{color:var(--green)}.maybe{color:var(--amber)}.no{color:var(--faint)}
.three ul{padding-left:18px}.three li li+li{margin-top:4px}.three p:last-child{margin:auto 0 0;padding-top:6px}.three p a{display:block;padding:5px 0}
@media (min-width:720px){.two{grid-template-columns:1fr 1fr}}
@media (min-width:900px){.head{grid-template-columns:minmax(0,1fr) 23rem;align-items:center}.three{grid-template-columns:repeat(3,minmax(0,1fr))}.do{columns:2;column-gap:36px}}`;

const quoted = (v, when) => `<li><h3>${when}</h3><blockquote lang="nl">${esc(v.said)}</blockquote><p>In English: “${esc(v.english)}”</p>
<dl><div><dt>Asking price</dt><dd>${euros(v.asks)}</dd></div><div><dt>What you pay${v.must ? '' : ' without the parking space'}</dt><dd>${euros(v.pays)}</dd></div></dl></li>`;
const answered = (a) => `<li><h3>${a.who}<small>${a.household.replace(/\.$/, '')}</small></h3><p class="score ${a.tier}"><b>${a.score}</b> ${a.word}</p>
<h4>Some of what they wrote</h4><ul>${a.wishes.map((w) => `<li>“${esc(w)}”</li>`).join('')}</ul>
<h4>What the judge answered</h4><blockquote>${esc(a.why)}</blockquote><p><a href="${a.page}">The flat as ${a.who} see${/ and /.test(a.who) ? '' : 's'} it</a><a href="${a.wants}">Everything they want</a></p></li>`;

/** The lines of Python on the page, and what they print. A test runs them. */
export const python = `from house.ads import cost

before = "${before.said}"
after = "${after.said}"

print(cost(${before.asks}, before).to_pay)
print(cost(${after.asks}, after).to_pay)`;
export const printed = `${before.pays}\n${after.pays}`;

/** How to do it with a listing of one's own. Where the code has no address yet, there is nothing to send anybody to. `here`: the page is shown by Look, on somebody's own computer, where the code lies beside it. */
const yourself = (all, repo, here) => (!repo && !here ? '' : `<h2>Do the same with a listing you found</h2>
<ul class="do">${repo ? `<li><h3>In your browser</h3><p><a href="${GRADE}">Paste the listing and say what you want.</a> Then ask ChatGPT or Claude. It works for homes to buy or to rent, in any country, and there is nothing to install.</p></li>
<li><h3>With an AI agent</h3><p>Install the skill once. Then paste the listing into it, and ask whether this home is one for you. In Claude Code:</p>${command(`/plugin install open-house --marketplace ${repo.replace('https://github.com/', '')}`)}<p>In Codex, Grok Build and other agents:</p>${command(`npx skills add ${repo.replace('https://github.com/', '')} --skill open-house`)}</li>`
    : `<li><h3>With a home of your own</h3><p>This makes the files to fill in:</p>${command('uv run python -m house try --new my-homes/first')}<p>The file README.md, beside look.mjs, says under “Run” what it needs and how it goes on.</p></li>`}
<li><h3>In Python</h3><p>These lines work out what you pay from the two sentences above:</p><pre>${esc(python)}</pre><p>They print:</p><pre>${printed}</pre><p>This part reads listings in Dutch, French and English, with prices in euros. ${repo ? `<a href="${CODE}">How to install it, and the other parts</a>` : 'The file docs/parts.md has the other parts.'}</p></li>
<li><h3>Several homes</h3><p>Score each home against the same preferences, and put the scores in order. Here are fifteen homes scored that way ${all.map((a, n) => `${n && n === all.length - 1 ? 'and ' : ''}<a href="${a.all}">for ${a.who}</a>`).join(', ')}.</p></li></ul>`);

/** The page, and the policy that goes with it. */
export function storyPage(buyers, repo = '', here = false) {
  const all = answers(buyers), [one] = all;
  return { policy: policyOf(), html: openPage({ title: TITLE, style: STYLE, body: `${ways(repo, STORY)}
<div class="head"><div><h1>One flat, scored by AI for three buyers</h1>
<p>Open House is open-source software. It reads the ads and photos, looks for problems and scores the home against your wishes. Here one flat got ${all.map((a, n) => `${n === all.length - 1 ? 'and ' : ''}<b>${a.score}</b>${n ? '' : ' out of 100'} for ${a.who} (${a.word.toLowerCase()})`).join(', ')}.</p>
<p>${MADE} The answers are what the AI judges gave, in ${day(first.verdicts.at(-1).at, { day: undefined, year: 'numeric' })}.</p></div>
<img src="${flat.photo}" width="1200" height="800" alt="The living room of the flat: a window from floor to ceiling, and a tall brick building across the street"></div>
<h2>The red flag: the parking space became compulsory</h2>
<p>The flat is in Mechelen, Belgium: ${ad.living_m2} m², ${COUNT[ad.bedrooms]} bedrooms, on the ${NTH[ad.floor]} floor of a building from ${ad.build_year}. The listing appeared at ${euros(before.asks)}. ${capital(flat.days)} days later one sentence in it changed. The asking price stayed the same.</p>
<ol class="two">${quoted(before, day(before.at, { year: 'numeric' }))}
${quoted(after, day(after.at, { year: 'numeric' }))}</ol>
<p>The ad still says ${euros(after.asks)}. Open House lists the flat at ${euros(after.pays)}, and keeps what the ad said before, so you can see what changed. <a href="/p/${ID}/trail">How this flat was worked out, step by step</a></p>
<h2>Three home buyers, three answers</h2>
<p>Each buyer wrote down what they want. An AI judge compared the flat with that, and answered opportunity, maybe or no with a score out of 100.</p>
<ul class="three">${all.map(answered).join('\n')}</ul>
<p>A second judge looks at every opportunity again. For ${one.who} the first judge, ${one.models[0]}, gave the flat ${one.before[0]}. The second, ${one.models[1]}, gave it ${one.score}, and that counts.</p>
<h2>Does the living room get winter sun?</h2>
<p>The listing calls this flat “bright”. <a href="${sunLink}">Open the 3D sun map</a> at midday in winter. The living room gets no direct sun that day. Move the date to June and follow the shadows.</p>
<p>The calculation uses the position of the sun and the heights of the buildings. It assumes clear skies. The AI judges don’t see the sunlight estimates, so they don’t affect the three scores.${repo ? ` <a href="${CODE}#hours-of-sun">Calculate sunlight for another building in Python</a>.` : ''}</p>
${yourself(all, repo, here)}
<h2>What it can’t tell you</h2>
<p>It knows what the listing says and the photos show. It doesn’t replace a visit, a survey or a lawyer. I ran each search once. Another run may give a different verdict.</p>
<footer>${repo ? `${maker(repo)}<br>` : ''}<a href="/example">${SAID}</a></footer>` }) };
}
