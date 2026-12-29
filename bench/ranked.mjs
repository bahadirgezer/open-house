// The homes in the order of their scores, for each of the three buyers: on the example's first page, under the flat that it asks about. It is read from the example's own database when the page is made, the one
// that every other page is drawn from: the score and the red flags as the judge gave them, the price as the site adds it up, and the first photo. site/worker/example-pages.test.ts holds it against the saved
// answers, and its order against the site's own list.

import its from '../examples/look/hunt.json' with { type: 'json' };
import beside from '../examples/look/searches.json' with { type: 'json' };
import { outside } from '../site/worker/inside.ts';
import { esc, TIER_LABEL } from '../site/worker/lib/html.ts';
import { OWNER_HUNT } from '../site/worker/people.ts';
import { euros } from './open-page.mjs';

/** What each buyer searches, by their hunt: the area, the price, and how far from a place. */
const SEARCHES = new Map([[OWNER_HUNT, its], ...beside.searches.map((s) => [s.hunt.id, s])].map(([id, { search, hunt }]) => [id, [{ version: 1, scope: search }, JSON.parse(hunt.places)]]));

/** The homes in each buyer's search as they were judged for them, in the order of the site's own list, best first: of two with one score, the cheaper comes first. It only reads. */
export const ranks = async (db) => (await db.prepare(`SELECT v.hunt_id AS hunt, v.property_id AS id, v.tier, v.score, v.red_flags AS flags, p.type, p.living_m2 AS m2, p.price + p.extra AS pays, p.main_photo AS photo, p.postcode, p.price, p.bedrooms, p.lat, p.lon
  FROM verdicts v JOIN properties p ON p.id = v.property_id WHERE v.current = 1 ORDER BY v.score DESC, p.price + p.extra, p.id`).all()).results.filter((r) => SEARCHES.has(r.hunt) && !outside(r, ...SEARCHES.get(r.hunt)));

/** What is shown of a ranking: these places, and after them the last. */
const PLACE = ['1st', '2nd'];

/** On a phone the rankings stand beside each other, to push along. Their rows are one grid, so that the homes of one place stand in one line. */
export const RANKED = `
.eg-rank{margin-top:30px}.eg-rank h2+p{margin-top:4px;font-size:.9375rem;color:var(--soft)}
.eg-lists{display:grid;grid-template-rows:repeat(${PLACE.length + 4},auto);grid-auto-flow:column;grid-auto-columns:min(82%,19rem);column-gap:16px;margin:14px calc(-1*var(--side)) 0;padding:0 var(--side) 4px;overflow-x:auto;scroll-snap-type:x proximity;scroll-padding:0 var(--side)}
.eg-lists>div{display:grid;grid-row:1/-1;grid-template-rows:subgrid;scroll-snap-align:start}.eg-lists h3{font-size:1.0625rem;line-height:1.3}.eg-lists h3+p{padding-bottom:9px;font-size:.875rem;line-height:1.35;color:var(--soft)}
.eg-lists ol{display:grid;grid-row:span ${PLACE.length + 1};grid-template-rows:subgrid;margin:0;padding:0;list-style:none}.eg-lists li{border-top:1px solid var(--line2)}.eg-lists li.last{border-top-style:dashed}
.eg-lists li a{display:grid;grid-template:auto auto 1fr/64px minmax(0,1fr) auto;column-gap:11px;padding:10px 0 11px;color:var(--ink);font-size:.875rem;line-height:1.3}
.eg-lists img{grid-area:1/1/4/2;width:64px;height:64px;margin-top:2px;object-fit:cover;border-radius:8px}.eg-lists .t b{font-size:1.1875rem;line-height:1.1;letter-spacing:-.01em}.eg-lists .n{align-self:center;font-size:.8125rem;color:var(--soft)}.eg-lists .m,.eg-lists small{grid-column:2/4}
.eg-lists small{margin-top:3px;font-size:.8125rem;line-height:1.35;color:var(--soft)}.eg-lists .flag{display:flex;gap:6px;color:var(--ink)}.eg-lists .flag span{display:block}.eg-lists .flag span::first-letter{text-transform:uppercase}
.eg-lists .flag i{flex:none;display:grid;place-items:center;width:15px;height:15px;margin-top:1px;border-radius:50%;background:var(--red);color:var(--bg);font:700 .6875rem/1 system-ui,sans-serif}.eg-lists div>a{justify-self:start;padding:9px 0;font-size:.875rem}
@media (hover:hover){.eg-lists li a:hover .m,.eg-lists div>a:hover{text-decoration:underline}}
@container (min-width:520px){.eg-lists{grid-auto-columns:minmax(0,1fr);column-gap:24px;margin:14px 0 0;padding:0;overflow:visible}}
@container (min-width:520px) and (max-width:799px){.eg-lists{column-gap:16px}.eg-lists img{display:none}.eg-lists li a{grid-template-columns:minmax(0,1fr) auto}.eg-lists .m,.eg-lists small{grid-column:1/3}}
`;

/** One home: its score and place, what it is and costs, and the first thing that the judge warned of. */
const row = (r, its, place) => {
  const [flag] = JSON.parse(r.flags);
  return `<li${place ? '' : ' class="last"'}><a href="/p/${r.id}${its}"><img src="/photos${new URL(r.photo).pathname}" width="1200" height="800" loading="lazy" decoding="async" alt=""><span class="t ${r.tier}"><b>${r.score}</b> ${TIER_LABEL[r.tier]}</span> <span class="n">${place ?? 'Last'}</span> <span class="m">${r.type === 'house' ? 'House' : 'Flat'}, ${r.m2} m², ${euros(r.pays)}</span> ${flag ? `<small class="flag"><i aria-hidden="true">!</i><span>${esc(flag)}</span></small>` : '<small>No red flags</small>'}</a></li>`;
};

/** The three rankings. `looks`: what each buyer looks for, in a few words, by their hunt. `rows`: what ranks() read. */
export function ranking(buyers, looks, rows) {
  const lists = Object.entries(buyers).map(([hunt, { who }]) => {
    const all = rows.filter((r) => r.hunt === hunt), c = hunt === OWNER_HUNT ? '' : `?c=${hunt}`;
    return `<div><h3>${who}</h3><p>${looks[hunt]}</p>
<ol>${[...PLACE.map((place, n) => row(all[n], c, place)), row(all.at(-1), c)].join('')}</ol><a href="/all?sort=best${c.replace('?', '&amp;')}">All homes for ${who}, best first</a></div>`;
  });
  return `<div class="eg-rank"><h2>The same homes, ranked for each buyer</h2><p>The first two and the last of each ranking, with the first red flag that the AI named.</p>
<div class="eg-lists">${lists.join('\n')}</div></div>`;
}
