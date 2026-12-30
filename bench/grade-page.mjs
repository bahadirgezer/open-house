// The page /grade-a-home of the example online: whoever found a home pastes its ad, says what they are looking for, and asks ChatGPT or Claude with the prompt of plugins/open-house/skills/open-house/prompt.md, filled in. Or copies it for another chat.
// It works without Open House, an account or a program. The page itself sends nothing: the prompt is put together in the browser, and the page's policy lets it reach no address. It leaves in the link that somebody presses.

import skill from '../plugins/open-house/skills/open-house/prompt.md';
import { esc } from '../site/worker/lib/html.ts';
import abroad from './abroad.json' with { type: 'json' };
import { GRADE, HOW, maker, openPage, policyOf, ways } from './open-page.mjs';

export const TITLE = 'Tested prompt: check a house listing for red flags',
  WORDS = 'Paste a property listing into ChatGPT, Claude or another AI: opportunity, maybe or no, and what to ask. Tested with Claude on 101 made-up homes.';

/** The skill's prompt, and what only a chat needs: open-house rank asks about each home by itself, so it does without. A person has left this page by then, so the chat itself says that the next home can come. */
const prompt = `${skill.trim()}

After this first answer, add one line that asks for the photos if none came, and invites the next ad into this chat: you will say whether to see that home before this one, and why.

**For later messages only.** When another ad comes into this chat, judge that home the same way, by the same wishes. If we change them, our latest words count. After each of those answers, give the order to see the homes in, best first, and say what decides the first place. A home with a no isn't in it. Say it too if the first two are level, which means the same verdict within five points, or if no home is left.`;

/** The prompt with its blanks filled in. The page's own script holds this same function, so that a test of it is a test of the page. */
export function filled(question, { today, wishes, where = '', ads, notes = '' }) {
  const its = {
    TODAY: today, WISHES: wishes.trim(), NOTES: notes.trim() || 'We have none on this place.', HOME: where.trim() || 'We know no more than the ads say.',
    ADS: ads.map((ad) => ad.trim()).filter(Boolean).map((ad, n) => `Ad ${n + 1}\n\n${ad}`).join('\n\n---\n\n'),
    PHOTOS: 'They are attached to this message, in the order of the ads. If none is attached, judge by the words.',
  };
  return question.replace(/\{\{(\w+)\}\}/g, (_, blank) => its[blank]);
}

/** The address that opens ChatGPT with the prompt in it, and sends it. Without a prompt, or with one that is too long, ChatGPT alone: one that was cut off would be answered all the same. Its site took an address
 *  of 33,000 characters on 29 December 2026. How long one Claude's site takes isn't written down anywhere, so there the page copies the prompt and opens an empty chat. Also in the page's own script, as are the next two. */
export function chat(text = '') {
  const q = encodeURIComponent(text.toWellFormed?.() ?? text);      // half a letter, cut off on the way here, would stop it
  return q && q.length <= 30_000 ? `https://chatgpt.com/?q=${q}` : 'https://chatgpt.com/';
}

/** What is wrong with the ads, in words for who pasted them, or nothing. On a phone people often have the link of an ad and not its text, and most property sites let no AI in: it would judge a home that it never saw. */
export function missing(ads) {
  const its = ads.map((ad) => ad.trim()).filter(Boolean);
  return !its.length ? 'Paste the ad here.' : its.some((ad) => ad.replace(/https?:\/\/\S+/g, '').trim().length > 100 || !/https?:\/\//.test(ad)) ? '' : 'This is only the link. Paste the text of the ad.';
}

/** A made-up house for whoever has no ad at hand, with a real answer to it, shortened: the second of the three that Claude Sonnet 5.6 gave on 29 December 2026 (bench/abroad.json has its ads and what is right about it). */
const HOUSE = abroad.find((home) => home.id === 'us-fl-buy');
const example = filled(prompt, { today: '29 December 2026', wishes: HOUSE.wishes, where: HOUSE.where, ads: HOUSE.ads.map(({ head, boxes, text }) => [head.replace(/^Ad \d+, (.)/, (_, first) => first.toUpperCase()), ...Object.entries(boxes).map(([name, value]) => `${name}: ${value}`), '', text].join('\n')) });

/** Runs in the browser. */
function script() {
  const $ = (id) => document.getElementById(id), form = $('form'), ads = $('ads'), chatgpt = $('chatgpt'), copy = $('copy'), whole = $('whole'), question = $('question').textContent;
  const wishes = $('wishes'), remember = $('remember'), key = 'open-house.wishes';
  // Some browsers refuse even a look, others only the write. Who comes back to an older copy of the page gets what was saved last.
  const load = () => {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null && saved !== wishes.value) { wishes.value = saved; $('next').textContent = ''; }
      remember.checked = saved !== null; remember.parentElement.hidden = false;
    } catch {}
  };
  load();
  // Unticked in one tab is unticked in all of them.
  addEventListener('storage', (e) => { if ((e.key === key || e.key === null) && e.newValue === null) remember.checked = false; });
  const save = () => {
    try {
      if (remember.checked) localStorage.setItem(key, wishes.value);
      else localStorage.removeItem(key);
    } catch {
      // If the new wishes don't fit, don't bring back the old ones.
      remember.checked = false;
      try { localStorage.removeItem(key); } catch {}
    }
  };
  remember.addEventListener('change', save);
  // The chat has the older wishes then, so the way for the next home isn't right any more.
  wishes.addEventListener('input', () => { $('next').textContent = ''; if (remember.checked) save(); });
  const boxes = () => [...ads.querySelectorAll('textarea')];
  const text = () => {
    const all = boxes().map((box) => box.value);
    return filled(question, { today: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), wishes: wishes.value, ads: all });
  };
  // The link holds the text only while it is pressed, so that it never sends an older one. What is too long for a link is copied, and the button says so before.
  const changed = () => {
    const [first] = boxes();
    first.setCustomValidity(missing(boxes().map((box) => box.value))); wishes.setCustomValidity(wishes.value.trim() ? '' : 'Say in a few words what you are looking for.');
    chatgpt.href = chat(); chatgpt.textContent = chat(text()) === chat() ? 'Copy and open ChatGPT' : 'Send to ChatGPT';
    copy.textContent = 'Copy the text instead'; whole.hidden = true; whole.value = '';
  };
  const sent = () => {
    const next = $('next');
    if (!next.textContent) next.textContent = 'For the next home, paste its ad into the same chat.';
  };
  // At once, while the press lasts: what waits is refused once another tab is in front.
  const copied = (from) => {
    whole.value = text(); whole.hidden = false; whole.select(); whole.setSelectionRange(0, whole.value.length);
    const done = document.execCommand('copy');
    whole.hidden = done; if (done) { sent(); from.focus(); }
    return done;
  };
  for (const link of [chatgpt, $('claude')]) link.addEventListener('click', (e) => {
    if (!form.reportValidity()) return e.preventDefault();
    if (link === chatgpt && (link.href = chat(text())) !== chat()) { sent(); return; }
    const done = copied(link); if (!done) e.preventDefault(); copy.textContent = done ? 'Copied. Paste it there.' : 'Copy the text below:';
  });
  copy.addEventListener('click', () => { if (form.reportValidity()) copy.textContent = copied(copy) ? 'Copied. Paste it into any AI chat.' : 'Copy the text below:'; });
  whole.addEventListener('copy', sent);
  $('more').addEventListener('click', () => {
    const next = $('extra').content.firstElementChild.cloneNode(true), n = 1 + Number(ads.lastElementChild.querySelector('textarea').id.slice(3)), box = next.querySelector('textarea'), label = next.querySelector('label');
    label.htmlFor = box.id = `ad-${n}`; label.textContent = `Ad ${n}`; next.querySelector('button').ariaLabel = `Remove ad ${n}`;
    next.querySelector('button').addEventListener('click', () => { next.remove(); changed(); $('more').focus(); }); ads.append(next); box.focus();
  });
  form.addEventListener('input', (e) => { if (e.target !== remember) changed(); }); addEventListener('pageshow', () => { load(); changed(); });
}
// The bundler wraps functions in a helper of its own, __name, which a page does not have.
const code = `const __name=(f)=>f;${filled}\n${chat}\n${missing}\n(${script})();`;
let allowed;

// A browser that comes back to the page fills its fields again. Without names it goes by their order, and a second ad landed among the wishes. It knows a form by the names of its first two fields, so the one that somebody adds has none.
// The fields have a thick see-through border and no room of their own above and below: text that scrolls stops at whole lines, and no letter is cut.
const STYLE = `
.whose{margin:0 0 18px;font-size:.9375rem;font-weight:600}.whose a{display:inline-block;padding:8px 0;color:var(--soft);text-decoration:none}h1+p{font-size:1.0625rem;color:var(--soft)}form{margin:26px 0 0}label{display:block;font-weight:600;margin:0 0 8px}
textarea{display:block;width:100%;padding:0 14px;border:solid transparent;border-width:12px 0;border-radius:12px;box-shadow:0 0 0 1px #8b94a1;background:var(--bg);color:var(--ink);font:inherit;resize:none;field-sizing:content;min-height:calc(4lh + 24px);max-height:calc(8lh + 24px)}#wishes{min-height:calc(2lh + 24px)}::placeholder{color:var(--soft);opacity:1}
#ads>div+div{margin-top:12px}.row{display:flex;justify-content:space-between;align-items:center}.row label{margin:0}.verdict{font-size:1.25rem;font-weight:700;line-height:1.3}blockquote .verdict{margin:0 0 6px}button{font:inherit;min-height:44px;padding:0;border:0;background:none;color:var(--blue);cursor:pointer}button:hover{text-decoration:underline}#more{margin-bottom:12px}
.remember{display:flex;align-items:center;gap:8px;min-height:44px;width:fit-content;margin:4px 0 0;font-size:.9375rem;font-weight:400;cursor:pointer}#remember{margin:0;width:18px;height:18px;accent-color:var(--blue)}.remember:not([hidden])+.ask{margin-top:8px}
.ask{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:22px}.ask a{display:grid;place-items:center;text-align:center;min-height:52px;padding:6px 10px;border:1px solid var(--blue);border-radius:12px;color:var(--blue);font-weight:600;text-decoration:none}.ask a:hover{background:var(--sel)}#chatgpt{background:var(--blue);color:var(--on)}#chatgpt:hover{filter:brightness(1.1)}.ask a:active{transform:translateY(1px)}
.then{margin:4px 0 0;text-align:center}.note{margin:6px 0 0;font-size:.875rem;color:var(--soft)}[hidden]{display:none}#whole{margin-top:8px}
blockquote{margin:0 0 6px;padding:16px 18px;border-radius:12px;background:var(--wash)}blockquote p{margin:0 0 10px}blockquote p:last-child{margin:0}summary{cursor:pointer;color:var(--blue);padding:10px 0}#question{max-height:24rem;overflow:auto}
.top{margin:44px 0 0;border-top:1px solid var(--line);padding-top:10px}footer{margin-top:10px;padding-top:0;border:0}`;

const body = (repo) => `<p class="whose"><a href="/">Open House</a></p>
<h1>Is this home worth a visit?</h1>
<p>Get a score out of 100, what doesn’t add up, and what to ask the agent.</p>
<form id="form">
<div id="ads"><div><label for="ad-1">Paste the ad</label><textarea id="ad-1" name="ad" placeholder="With the price, the facts and the whole text."></textarea></div></div>
<template id="extra"><div><div class="row"><label></label><button type="button">Remove</button></div><textarea placeholder="An older ad, or the one on another site."></textarea></div></template>
<button type="button" id="more">Add another ad for this home</button>
<label for="wishes">What are you looking for?</label><textarea id="wishes" name="wishes" placeholder="Two bedrooms, a place to park, at most 300,000."></textarea>
<label class="remember" hidden><input type="checkbox" id="remember" autocomplete="off">Remember what I’m looking for</label>
<div class="ask"><a id="chatgpt" href="https://chatgpt.com/" target="_blank" rel="noopener">Send to ChatGPT</a><a id="claude" href="https://claude.ai/new" target="_blank" rel="noopener">Copy and open Claude</a></div>
<p class="then"><button type="button" id="copy" aria-live="polite">Copy the text instead</button></p>
<textarea id="whole" name="whole" readonly hidden aria-label="The text for your AI chat"></textarea>
<p class="note" id="next" aria-live="polite"></p>
<p class="note">ChatGPT links contain your text and may stay in your browser’s history.</p>
</form>
<h2>An answer about a house in Florida</h2>
<blockquote><p class="verdict">No, 25 out of 100</p>
<p>With the seller’s flood premium, your monthly total is about $2,880, over your $2,700 limit.</p>
<p><b>Doesn’t add up:</b> Flood insurance is missing from ad 1, but ad 2 says “flood zone AE” and “$4,380 per year”, and your lender will almost certainly require it.</p>
<p><b>Ask the agent:</b> Can you send the elevation certificate, so we can get our own flood quote?</p></blockquote>
<p>The house is made up. <a id="try" href="${esc(chat(example))}" target="_blank" rel="noopener">Ask ChatGPT about it</a></p>
<h2>How well does it work?</h2>
<p>I tested it on made-up homes whose right answer was known. On 12 in ten countries, Claude and OpenAI’s model gave the right verdict every time. On 89 harder ones with photos, Claude was right on 67. <a href="${repo}/blob/main/docs/tests.md">How I tested it</a></p>
<details><summary>See what is sent</summary><pre id="question">${esc(prompt)}</pre></details>
<p>Do you have more homes to look at? <a href="https://claude.ai/customize/plugins/id/c086a01f-aea5-4627-a0df-d65b645634f3%40anthropic-plugin-directory?via=directory">Add Open House to Claude</a>, or <a href="${repo}/blob/main/docs/any-ai.md">to another app or agent</a>.</p>
${ways(repo, GRADE, HOW)}
<footer>${maker(repo)}</footer>`;

/** The page, and the policy that goes with it. */
export async function gradePage(repo) {
  allowed ??= btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)))));
  return { policy: policyOf(`sha256-${allowed}`), html: openPage({ title: TITLE, style: STYLE, body: body(repo), script: code }) };
}
