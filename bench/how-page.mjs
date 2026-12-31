// The page /how-it-works of the online example: one picture of the way from a home's ads to a phone, for whoever has never heard of Open House. Its boxes and arrows are those of the first flowchart in docs/how-it-works.md,
// or fewer (site/worker/how-page.test.ts holds the two against each other). Each box leads to that step for the bright flat, on a page that the example has anyway. bench/how-picture.mjs makes files of this picture and of a smaller one.

import { esc } from '../site/worker/lib/html.ts';
import { flat } from './one-flat.mjs';
import { GRADE, maker, openPage, policyOf } from './open-page.mjs';

export const TITLE = 'How Open House works, from the ads to your phone',
  WORDS = 'One picture of how AI checks a home for you: its ads and photos, your wishes, two judges and an alert on your phone. Each box shows that step for one flat.';

const HOME = `/p/${flat.id}`, STEP = `${HOME}/trail#`, [OLDER, NOW] = flat.ads;
/** The boxes, row by row. Of each: its name in the guide’s flowchart, the column it stands in, what it says, and where it leads. After a change here or in ARROWS the file has to be made again (how-picture.mjs). */
export const BOXES = [
  [['a1', 0, 'Ad on site A', NOW], ['a3', 2, 'Older ad, now gone', OLDER]],
  [['home', 1, 'One home', `${STEP}s-one`]],
  [['text', 0, 'What the ads say', `${STEP}t-not`], ['photos', 1, 'What the photos show', `${STEP}s-rooms`], ['maps', 2, 'Building and surroundings', `${HOME}/map`]],
  [['wishes', 0, 'Your wishes', '/guidance'], ['j1', 1, 'First judge', `${STEP}s-judge`], ['sides', 2, 'Sunlight where known', `${STEP}s-sun`]],
  [['j2', 1, 'Second judge checks it again', `${STEP}s-second`], ['page', 2, 'The home’s page', HOME]],
  [['phone', 1, 'Your phone', `${STEP}s-phone`]],
];
/** The arrows, each to the next row or to the next box in its own, and what stands beside two of them. */
export const ARROWS = [['a1', 'home'], ['a3', 'home'], ['home', 'text'], ['home', 'photos'], ['home', 'maps'], ['text', 'j1'], ['photos', 'j1'], ['photos', 'sides'], ['maps', 'sides'], ['wishes', 'j1'],
  ['j1', 'j2', 'opportunity'], ['j1', 'page'], ['sides', 'page'], ['j2', 'page'], ['j2', 'phone', 'if alerts are on']];

/** The columns are the same parts of the width on a phone as on a computer, so one drawing of the arrows fits both: the middle of each, in hundredths, and how far from there an arrow to another column begins or ends. */
const MIDDLE = [15, 50, 85], ASIDE = 8;
/** The two heads of an arrow, which the first drawing holds for all. */
const HEADS = '<defs><path id="down" d="M-4-6 0-1 4-6"/><path id="right" d="M-6-4-1 0-6 4"/></defs>';
/** Draws rows of boxes, and the arrows between them. A screen reader hears a list with an item for each row. A box without an address leads nowhere. */
export function draw(rows, arrows) {
  const at = Object.fromEntries(rows.flatMap((row, y) => row.map(([name, x]) => [name, { x, y }]))), end = (here, there) => MIDDLE[at[here].x] + ASIDE * Math.sign(at[there].x - at[here].x);
  const line = ([from, to]) => `M${end(from, to)} 0C${end(from, to)} 5 ${end(to, from)} 5 ${end(to, from)} 10`, head = ([from, to]) => `<use href="#down" x="${end(to, from)}%" y="100%"/>`;
  return `<ol class="way">${rows.map((boxes, y) => {
    const here = arrows.filter(([, to]) => at[to].y === y), down = here.filter(([from]) => at[from].y < y), beside = new Set(here.filter(([from]) => at[from].y === y).map(([, to]) => to));
    return `<li>${down.length ? `<svg class="down" aria-hidden="true">${y === 1 ? HEADS : ''}<svg viewBox="0 0 100 10" preserveAspectRatio="none"><path d="${down.map(line).join('')}"/></svg>${down.map(head).join('')}</svg>` : ''}${down.filter(([, , when]) => when).map(([, , when]) => `<small>${when}</small> `).join('')}${
      boxes.map(([name, x, says, to]) => `${beside.has(name) ? `<svg aria-hidden="true" style="grid-column:${2 * x}"><line x2="100%" y1="5" y2="5"/><use href="#right" x="100%" y="5"/></svg>` : ''}<a style="grid-column:${2 * x + 1}"${to ? ` href="${to}"` : ''}>${esc(says)}</a>`).join(' ')}</li>`;
  }).join('\n')}</ol>`;
}

/** Three columns, with room for an arrow between them. The lines are stretched to the width, and stay as thin as they are. */
export const DRAWN = `
.way{--gap:32px;margin:0;padding:0;list-style:none}.way li{position:relative;display:grid;grid-template-columns:minmax(0,30fr) minmax(0,5fr) minmax(0,30fr) minmax(0,5fr) minmax(0,30fr);margin:0}
.way a{grid-row:2;display:grid;place-items:center;min-height:44px;padding:6px 3px;border:1px solid #8b94a1;border-radius:10px;background:var(--sel);font-size:clamp(.75rem,3.6vw,.875rem);line-height:1.25;text-align:center;text-decoration:none;text-wrap:balance;overflow-wrap:anywhere}
.way svg{display:block;overflow:visible;width:100%;fill:none;stroke:var(--faint);stroke-width:1.5}.way path{vector-effect:non-scaling-stroke}.way li>svg{grid-row:2;align-self:center;height:10px}.way li>.down{grid-area:1/1/2/6;height:var(--gap)}
.way small{position:absolute;right:calc(50% + 10px);top:0;font-size:.8125rem;line-height:var(--gap)}
@media (hover:hover){.way a:hover{border-color:var(--blue);background:var(--bg)}}
@media (min-width:600px){.way{--gap:40px}.way a{padding:8px 12px;font-size:1rem}.way small{font-size:.875rem}}`;

const STYLE = `${DRAWN}
main{padding-top:32px}figure{margin:0}figcaption,figure+p{font-size:.875rem;line-height:1.4;color:var(--soft)}figcaption{margin-bottom:20px}figure+p{margin:20px 0 0}
.do{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0;padding:0;list-style:none}.do li{margin:0}.do a{display:inline-flex;align-items:center;min-height:44px;padding:4px 12px;border:1px solid var(--line2);border-radius:22px;font-size:.9375rem;line-height:1.25;text-decoration:none}
.do li:first-child a{border-color:var(--blue);background:var(--blue);color:var(--on);font-weight:600}
@media (hover:hover){.do li+li a:hover{background:var(--wash)}}
@media (min-width:600px){.do a{padding:4px 16px}}`;

/** The page, and the policy that goes with it. */
export const howPage = (repo) => ({ policy: policyOf(), html: openPage({ title: TITLE, style: STYLE, body: `<h1>How Open House works</h1>
<p>Every day, Open House searches the property sites you choose, lets AI judge each home against your wishes, and tells your phone which are worth a visit.</p>
<figure><figcaption>Press a box to see an example.</figcaption>
${draw(BOXES, ARROWS)}</figure>
<p>The search covers Flanders and Brussels.</p>
<ul class="do"><li><a href="/">See fifteen homes graded</a></li><li><a href="${GRADE}">Grade a home in any country</a></li><li><a href="${esc(repo)}">Get the code</a></li></ul>
<footer>${maker(repo)}</footer>` }) });
