// The page /grade-a-home of the example online: whoever found a home pastes its ad and their own wishes, and gets the prompt of plugins/open-house/skills/house-hunting/prompt.md, filled in, to paste into an AI chat.
// It works without Open House, an account or a program. Nothing typed on it is sent anywhere: the prompt is put together in the browser, and the page's policy lets it reach no address.

import belgium from '../plugins/open-house/skills/house-hunting/notes/belgium.md';
import prompt from '../plugins/open-house/skills/house-hunting/prompt.md';
import { esc } from '../site/worker/lib/html.ts';
import abroad from './abroad.json' with { type: 'json' };
import { command, GRADE, maker, openPage, policyOf, ways } from './open-page.mjs';

export const TITLE = 'Tested prompt: check a house listing for red flags',
  WORDS = 'Paste a property listing into ChatGPT, Claude or another AI: opportunity, maybe or no, and what to ask. Tested with Claude on 101 made-up homes.';

/** A made-up home for whoever wants to try the page: its wishes and its ads, written out as bench/abroad.py shows them to a model. The same file says what is right about it (`key`), and no word of that is on the page. */
const { wishes, where, ads } = abroad.find((home) => home.id === 'ca-buy');
const EXAMPLE = { wishes, where, ads: ads.map(({ head, boxes, text }) => [head.replace(/^Ad \d+, (.)/, (_, first) => first.toUpperCase()), ...Object.entries(boxes).map(([name, value]) => `${name}: ${value}`), '', text].join('\n')) };

/** The prompt with its blanks filled in. The page's own script holds this same function, so that a test of it is a test of the page. */
export function filled(question, { today, wishes, where, ads, notes }) {
  const its = {
    TODAY: today, WISHES: wishes.trim(), NOTES: notes.trim() || 'We have none on this place.', HOME: where.trim() || 'We know no more than the ads say.',
    ADS: ads.map((ad) => ad.trim()).filter(Boolean).map((ad, n) => `Ad ${n + 1}\n\n${ad}`).join('\n\n---\n\n'),
    PHOTOS: 'They are attached to this message, in the order of the ads. If none is attached, we have none: judge by the words, and say so.',
  };
  return question.replace(/\{\{(\w+)\}\}/g, (_, blank) => its[blank]);
}

/** Runs in the browser. */
function script() {
  const $ = (id) => document.getElementById(id), form = $('form'), ads = $('ads'), said = $('said');
  const question = $('question').textContent, belgium = $('belgium-notes').textContent, example = JSON.parse($('example-home').textContent), boxes = () => [...ads.querySelectorAll('textarea')];
  const another = () => {
    const n = ads.children.length + 1, next = ads.firstElementChild.cloneNode(true), box = next.querySelector('textarea');
    next.querySelector('label').textContent = `Ad ${n}, for the same home`; next.querySelector('label').htmlFor = box.id = `ad-${n}`;
    box.value = ''; box.required = false; box.placeholder = 'An older ad, or the one on another site'; ads.append(next);
    return box;
  };
  $('more').addEventListener('click', () => another().focus());
  // The example is offered while the form is empty, and only then: it takes the place of nothing. Its room stays (#try[hidden]), so that no field moves under who types.
  const empty = () => !$('belgium').checked && [$('wishes'), $('where'), ...boxes()].every((box) => !box.value), offer = () => { $('try').hidden = !empty(); $('fill').hidden = false; };
  $('fill').addEventListener('click', () => {
    if (!empty()) return offer();
    $('wishes').value = example.wishes; $('where').value = example.where;
    while (boxes().length < example.ads.length) another();
    example.ads.forEach((ad, n) => { boxes()[n].value = ad; });
    // What is said of it stays beside it, until somebody changes a word.
    $('fill').hidden = true; $('copy').focus({ preventScroll: true });
  });
  form.addEventListener('input', offer); addEventListener('pageshow', offer);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = filled(question, {
      today: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), wishes: $('wishes').value, where: $('where').value,
      ads: boxes().map((box) => box.value), notes: $('belgium').checked ? belgium : '',
    });
    $('whole').value = text;
    $('after').hidden = false;
    let copied = true;
    try { await navigator.clipboard.writeText(text); } catch { $('see').open = true; $('whole').select(); copied = document.execCommand('copy'); }
    said.textContent = copied ? 'Copied. Paste it into your AI chat. If you have photos, attach them in the order of the ads, then send.' : 'Your browser did not let me copy it. It is selected below: copy it from there.';
  });
}
// The bundler wraps functions in a helper of its own, __name, which a page does not have.
const code = `const __name=(f)=>f;${filled}\n(${script})();`;
let allowed;

const STYLE = `
label{display:block;font-weight:600;margin:20px 0 6px}label.tick{display:flex;gap:10px;align-items:flex-start;font-weight:400}label.tick input{width:20px;height:20px;margin:2px 0 0;flex:none}label+small{margin:-4px 0 6px}
textarea,input[type=text]{display:block;width:100%;padding:11px 12px;border:1px solid #8b94a1;border-radius:10px;background:var(--bg);color:var(--ink);font:inherit}textarea{min-height:7.5rem;resize:vertical}#ads textarea{min-height:11rem}
::placeholder{color:var(--soft);opacity:1}
button{font:inherit;min-height:44px;border-radius:10px;cursor:pointer}#more,#fill{padding:8px 14px;border:1px solid var(--line2);background:var(--bg);color:var(--blue)}#more{margin-top:10px}
#try{margin-top:20px}#fill+small{margin-top:6px}#try[hidden]{display:block;visibility:hidden}
#copy{display:block;width:100%;margin-top:24px;padding:12px 18px;border:0;background:var(--blue);color:var(--on);font-weight:600}
#after{margin-top:14px;padding:14px 16px;border-radius:12px;background:var(--wash)}#after p{margin:0}#after p+p{margin-top:8px}
details{margin-top:14px}summary{cursor:pointer;color:var(--blue);min-height:32px}#whole{margin-top:8px;min-height:16rem;font-size:.875rem}
blockquote{margin:14px 0;padding:14px 16px;border-radius:12px;background:var(--wash)}blockquote p:last-child,blockquote ul:last-child{margin-bottom:0}`;

const body = (repo) => `${ways(repo, GRADE)}
<h1>Is this home worth a visit?</h1>
<p>Paste the listing and say what you want. You get a <a href="#tested">tested prompt</a> to evaluate the home with ChatGPT, Claude or another AI chat. The AI then answers <b>opportunity</b>, <b>maybe</b> or <b>no</b>, with a score out of 100, the red flags in the listing, and what to ask the agent.</p>
<p>It works for homes to buy or to rent, in any country. This page sends nothing. When you send the prompt, your AI gets everything you entered.</p>
<form id="form">
<div id="try" hidden><button type="button" id="fill">Fill in an example</button><small>It is a made-up condo in Toronto. Its first ad leaves out a cost that the older one names.</small></div>
<label for="wishes">What do you want?</label><small>In your own words: what it must have, the most you can pay, the places that matter, and what you would give up.</small>
<textarea id="wishes" required placeholder="Two bedrooms, and at most €300,000 with a place for the car. Under 2 km from the station. We want to move in by June. Sun in the living room would make us very happy."></textarea>
<div id="ads"><div><label for="ad-1">The ad</label><textarea id="ad-1" required placeholder="Paste the full ad, including the price and details such as floor area and energy use."></textarea></div></div>
<button type="button" id="more">Add another ad for the same home</button><small>An older ad may mention a cost the new one leaves out.</small>
<label for="where">Where is it? <span style="font-weight:400">(if you know)</span></label><input type="text" id="where" placeholder="The street or area, and how far it is from the places you named" autocomplete="off">
<label class="tick" for="belgium"><input type="checkbox" id="belgium"><span>It is in Belgium<small>Adds my notes on its energy labels and the duty to renovate.</small></span></label>
<button id="copy">Copy the prompt</button>
</form>
<div id="after" hidden><p id="said" role="status"></p><p><a href="https://claude.ai/new" target="_blank" rel="noopener">Open Claude</a> · <a href="https://chatgpt.com/" target="_blank" rel="noopener">Open ChatGPT</a></p><details id="see"><summary>See the prompt</summary><textarea id="whole" readonly aria-label="The prompt"></textarea></details></div>
<h2>What comes back</h2>
<p>This is the answer about a made-up flat in Valencia, for a family that has to move in by September 2027. The ad was in Spanish and began with “¡Oportunidad en Benimaclet!”.</p>
<blockquote><p><b>No, 3.</b> You couldn’t live there by September 2027: the sale is bare ownership, and the owner, 76, keeps the right to use the flat for life.</p>
<p><b>Doesn’t add up</b></p><ul><li>“Se transmite la nuda propiedad… conserva el usufructo vitalicio” (ad 1, near the end): you would own the flat on paper, but could neither move in nor let it until that right ends, normally at the owner’s death.</li>
<li>“Precio muy por debajo del valor de mercado” (ad 1): €149,000 buys a flat with no date for getting the keys, so it is no bargain for your purpose.</li></ul>
<p><b>Ask the agent</b></p><ul><li>Would the owner give up the usufruct and move out before September 2027, and at what total price including agency fees? Don’t visit without a written yes; nothing in the ad suggests it.</li></ul></blockquote>
<h2 id="tested">Can you trust it?</h2>
<p>I tested the prompt on made-up homes whose right answer was written down first, with Claude Sonnet 5.6. On 89 homes in Belgium the verdict was right for 73, and it named every fault that decided the answer. On 6 it said something that isn’t so. On 12 homes in ten other countries, asked five times each, all 60 verdicts were right. <a href="${repo}/blob/main/plugins/open-house/README.md#has-it-been-tested">How I tested it</a></p>
<p>It knows what the ads say and the photos show, and nothing else. It doesn’t replace a visit, a survey or a lawyer. What you paste goes to the AI that you choose.</p>
<h2>With an AI agent</h2>
<p>With Claude Code or Codex, you can install the house-hunting skill instead of copying the prompt each time. Install it once, then paste an ad and ask whether this home is one for you.</p>
${command(`npx skills add ${repo.replace('https://github.com/', '')} --skill house-hunting`)}
<p>In Claude Code you can also type:</p>
${command(`/plugin install open-house --marketplace ${repo.replace('https://github.com/', '')}`)}
<p>With Codex you can also run these two:</p>
<pre>codex plugin marketplace add ${esc(repo.replace('https://github.com/', ''))}
codex plugin add open-house@open-house</pre>
<h2>The prompt itself</h2>
<details><summary>With its blanks</summary><pre id="question">${esc(prompt.trim())}</pre></details>
<pre id="belgium-notes" hidden>${esc(belgium.trim())}</pre>
<pre id="example-home" hidden>${esc(JSON.stringify(EXAMPLE))}</pre>
<footer>${maker(repo)}</footer>`;

/** The page, and the policy that goes with it. */
export async function gradePage(repo) {
  allowed ??= btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)))));
  return { policy: policyOf(`sha256-${allowed}`), html: openPage({ title: TITLE, style: STYLE, body: body(repo), script: code }) };
}
