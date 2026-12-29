// What the pages share that stand by themselves, without the site around them: /how-it-works (how-page.mjs), /one-flat-three-buyers (one-flat.mjs), /grade-a-home (grade-page.mjs) and /python (code-page.mjs). Whoever comes from a search
// or a link lands on one of them, in a browser or without one. So each is small, says all it has to say in plain HTML, and has the colours of the site (site/worker/lib/style.ts).

import { esc } from '../site/worker/lib/html.ts';

export const HOW = '/how-it-works', STORY = '/one-flat-three-buyers', GRADE = '/grade-a-home', CODE = '/python';
/** On every page that shows a home of the example, once. */
export const SAID = 'Made-up homes. Nothing here is for sale.';

/** 361000 is "€361,000", as the judges write it, and not "€ 361.000", as the site does: whoever comes here first may never have seen a Belgian price. */
export const euros = (n) => `€${n.toLocaleString('en-GB')}`;

const BEGINS = '<!doctype html><html lang="en" class="alone">';
/** Whether a page is one of these. Nothing of the site is laid over it (example-pages.mjs). */
export const alone = (html) => html.startsWith(BEGINS);

const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--ink:#14181f;--soft:#5d6673;--faint:#687080;--line:#e7e9ed;--line2:#c9ced6;--wash:#f5f6f8;--sel:#e9eef6;--blue:#1f5fbf;--on:#fff;--green:#167a48;--amber:#9a5b00}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--ink:#e9ebef;--soft:#a5adb9;--faint:#8b94a1;--line:#262a31;--line2:#3a4049;--wash:#1a1d23;--sel:#1d2738;--blue:#7eaaf2;--on:#0f1115;--green:#58c78f;--amber:#e3ab52}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-text-size-adjust:100%;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
main{max-width:42rem;margin:0 auto;padding:18px 20px 56px}a{color:var(--blue)}:focus-visible{outline:3px solid var(--blue);outline-offset:2px}
.top{display:flex;flex-wrap:wrap;gap:0 18px;font-size:.875rem;margin-bottom:22px}.top a{padding:8px 0}
h1{font-size:clamp(1.75rem,6vw,2.375rem);line-height:1.12;letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}h2{font-size:1.375rem;line-height:1.25;margin:44px 0 10px}h3{font-size:1.0625rem;line-height:1.3;margin:0 0 6px}p{margin:0 0 12px}
small{display:block;font-size:.875rem;line-height:1.4;color:var(--soft)}ul,ol{margin:0 0 12px;padding-left:20px}li+li{margin-top:6px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px;padding:12px 14px;border-radius:10px;background:var(--wash);font:.875rem/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
pre span{display:inline-block}
footer{margin-top:48px;padding-top:16px;border-top:1px solid var(--line);font-size:.875rem;color:var(--soft)}`;

/** The ways to the other pages, at the top of each, or at the foot of the one that somebody comes to use. `here`: the page itself, which is left out. The last three need the address of the code (`repo`). `how`: the way to the picture, for a page that has no other place for it. */
export const ways = (repo, here, how) => `<nav class="top" aria-label="Open House">${[['/', 'Fifteen example homes'], [STORY, 'One flat, three buyers'], ...(how ? [[how, 'How it works, in one picture']] : []), ...(repo ? [[GRADE, 'Grade a home'], [CODE, 'Use it in Python'], [repo, 'The code']] : [])]
  .filter(([to]) => to !== here).map(([to, name]) => `<a href="${esc(to)}">${name}</a>`).join('')}</nav>`;

/** A command to copy. Where it is too long for one line, it goes on in the next with an option (--skill open-house), not in the middle of a word. */
export const command = (text) => `<pre>${text.split(/ (?=--)/).map((part, n) => (n ? `<span>${esc(part)}</span>` : esc(part))).join(' ')}</pre>`;

/** Who made it, at the foot of each. */
export const maker = (repo) => `Part of <a href="${esc(repo)}">Open House</a>, which I built to find a home of my own. MIT licence. <a href="https://bgezer.com">Bahadir Gezer</a>`;

/** A whole page. `body` is what stands in <main>. Search engines are kept out until the example says that they may come. */
export const openPage = ({ title, style = '', body, script = '' }) => `${BEGINS}<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title><link rel="icon" href="/icon.svg" type="image/svg+xml"><style>${STYLE}${style}</style></head><body><main>
${body}
</main>${script && `<script>${script}</script>`}</body></html>`;

/** What such a page may do: load nothing from elsewhere, send no form, stand in no frame, and run no script but the one that `script` names. */
export const policyOf = (script = '') => `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; ${script && `script-src '${script}'; `}base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
