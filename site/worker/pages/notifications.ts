// Notifications from the site: this
// device, as its browser can take them, and what was sent, how late and by which way. Turning them
// on is a subscription his browser makes, kept here with a test sent to it; the test's receipt
// proves the device, and from then on every push goes by the app (push.ts, the door). Every tap
// answers in place: the page's own script, below, never loads a document.
//
// The page is each person's: what waits is the reader's own, across their hunts, and the owner's
// alarms; under the lead, a line for each of their hunts that pushes nothing to them, and why. ntfy, and how good a
// home must be for a push (push-line.ts), are the owner's alone: a member's page, its script included, holds neither.

import { ntfySet, pushWait } from '../alarm.ts';
import type { Env } from '../env.ts';
import { backTo, hereOf, type Membership, type Who } from '../people.ts';
import { possessive, shortName } from '../crew.ts';
import { CHEVRON_LEFT, clock, count, esc, fragment, huntField, json, page, seeOther, sinceDay, text } from '../lib/html.ts';
import { cleanShare, POOL_LEAST, saveShare, SHARES } from '../push-line.ts';
import { appKey, firstChance, NIGHT, SITE } from '../push.ts';
import {
  forgetSubscription, keepSubscription, lastSends, liveSubscription, MOST_DEVICES, noteTest, receipt, Refused, subscriptions, taughtOf, waitingFor,
  type SentRow, type Subscription, type WaitingRow,
} from '../store.ts';
import { b64u, webPush, type Answer, type Device, type Vapid } from '../webpush.ts';
import { railState } from './settings.ts';
import { whoseOf } from './switch.ts';
import { ALARM } from '../lib/site-address.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const FULL = 6 * HOUR;   // a push this late or later fills its bar
const SHOWN = 10;        // the sends the page lists

// ---------------------------------------------------------------- the device

/** What the page calls a device: by its user agent, or as its own page said (an iPad's Safari
 *  says it is a Mac). Never anything else. */
const LABELS = ['iPhone', 'iPad', 'Mac', 'a browser'];
export function labelOf(ua: string, said?: unknown): string {
  if (typeof said === 'string' && LABELS.includes(said)) return said;
  return /\biPhone\b/.test(ua) ? 'iPhone' : /\biPad\b/.test(ua) ? 'iPad' : /\bMacintosh\b/.test(ua) ? 'Mac' : 'a browser';
}
const thisOne = (label: string) => (label === 'a browser' ? 'this browser' : `this ${label}`);

/** The push services the site sends to: Apple's, Google's, Mozilla's and Microsoft's. */
const HOSTS = [/^(?:[a-z0-9-]+\.)+push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^(?:[a-z0-9-]+\.)+notify\.windows\.com$/];
const B64U = /^[A-Za-z0-9_-]{1,128}$/;

/** A browser's subscription as its page sends it ({endpoint, keys: {p256dh, auth}}), or a 400: an
 *  https address of a known push service, as the browser writes it; a public key of 65 bytes from
 *  0x04 that is a point on P-256; a secret of 16 bytes. Anything else is kept nowhere. */
async function deviceOf(body: unknown): Promise<Device> {
  const b = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = b?.endpoint;
  if (typeof endpoint !== 'string' || endpoint.length > 1024) throw new Refused(400, 'not a push subscription');
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Refused(400, 'not a push subscription');
  }
  if (url.href !== endpoint || url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || !HOSTS.some((h) => h.test(url.hostname))) {
    throw new Refused(400, 'not a push service this site sends to');
  }
  const keys = b?.keys ?? {};
  const refused = new Refused(400, 'not the keys of a push subscription');
  if (typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') throw refused;
  const [p256dh, auth] = [keys.p256dh.replace(/={1,2}$/, ''), keys.auth.replace(/={1,2}$/, '')];   // kept as base64url without padding
  if (!B64U.test(p256dh) || !B64U.test(auth)) throw refused;
  let point: Uint8Array;
  let secret: Uint8Array;
  try {
    [point, secret] = [b64u.dec(p256dh), b64u.dec(auth)];
  } catch {
    throw refused;
  }
  if (point.length !== 65 || point[0] !== 4 || secret.length !== 16) throw refused;
  try {
    await crypto.subtle.importKey('raw', point, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  } catch {
    throw new Refused(400, 'its key is no point on the curve');
  }
  return { endpoint, p256dh, auth };
}

async function bodyOf(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (raw.length > 4096) throw new Refused(413, 'too long');
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Refused(400, 'not JSON');
  }
}

/** The test, the same for everyone: a member never reads a floor. */
const TEST = { title: 'Notifications are on', body: 'A home the judges call an opportunity will come like this.', url: '/notifications' };

/** The test, to one device by the app alone, never by ntfy and never a claim in `pushes`: written
 *  down when its push service took it, the device marked when it said it is gone. */
async function sendTest(env: Env, person: string, key: Vapid, device: Device, now: number): Promise<Answer> {
  const id = crypto.randomUUID();
  let answer: Answer;
  try {
    answer = await webPush(key, device, { id, ...TEST }, now, fetch, pushWait(env));
  } catch (err) {
    console.error({ message: 'web push failed', host: new URL(device.endpoint).host, error: (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).split(device.endpoint).join('[device]').slice(0, 200) });
    answer = 'later';
  }
  await noteTest(env, person, now, {
    sent: answer === 'taken' ? { id, at: now, kind: 'test', title: TEST.title, message: TEST.body, click: `${SITE}${TEST.url}`, via: 'app', found: now, items: 0, endpoint: device.endpoint } : null,
    gone: answer === 'gone' ? [device.endpoint] : [],
  });
  return answer;
}

/** The person's taps on the page, and the service worker's receipt: on, test, off, seen. Behind
 *  their session and from this site, as every tap is (index.ts). A device turned on is theirs, and
 *  only they test it or turn it off. Without the site's key, none of them is there. */
export async function postNotifications(request: Request, env: Env, who: Who, now: number, what: 'on' | 'test' | 'off' | 'seen'): Promise<Response> {
  const person = who.person.id;
  const key = await appKey(env);
  if (!key) return text('notifications are not set up on this site', 404);
  const body = await bodyOf(request);
  const endpoint = (body as { endpoint?: unknown } | null)?.endpoint;
  if (what === 'seen') {
    // The same answer whatever it did: it says nothing about what is kept.
    const id = (body as { id?: unknown } | null)?.id;
    if (typeof id === 'string' && id.length <= 64 && typeof endpoint === 'string' && endpoint.length <= 1024) await receipt(env, id, endpoint, now, person);
    return new Response(null, { status: 204 });
  }
  if (what === 'on') {
    const device = await deviceOf(body);
    const label = labelOf(request.headers.get('user-agent') ?? '', (body as { label?: unknown }).label);
    if (!(await keepSubscription(env, person, { ...device, label }, now))) return text(`${MOST_DEVICES} devices at most: turn one off first.`, 409);
    return json({ kept: true, test: await sendTest(env, person, key, device, now) });
  }
  if (typeof endpoint !== 'string' || endpoint.length > 1024) throw new Refused(400, 'not a device');
  if (what === 'off') {
    await forgetSubscription(env, person, endpoint);
    return json({ off: true });
  }
  const device = await liveSubscription(env, person, endpoint);
  if (!device) return text('This device is not on: turn notifications on first.', 404);
  return json({ test: await sendTest(env, person, key, device, now) });
}

// ---------------------------------------------------------------- what was sent

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const titled = (kind: string, title: string) => (kind === 'test' ? 'Test' : (title.startsWith(ALARM) ? `Alarm: ${title.slice(ALARM.length)}` : title).replace(/^Opportunity: /, ''));
function lateWords(ms: number): string {
  const m = Math.round(ms / MIN);
  if (m < 60) return `${m} min late`;
  const [h, r] = [Math.floor(m / 60), m % 60];
  return r ? `${h} h ${r} late` : `${h} h late`;
}

/** One message sent: what it was, how late from its first chance (found, or 08:00 after his night),
 *  when it was found and went, by which way, and whether the device said it showed. */
function sentRow(env: Env, s: SentRow, now: number): string {
  const day = (at: number) => cap(sinceDay(at, now));
  const way = s.via === 'app' ? 'the app' : 'ntfy';
  const chance = s.kind === 'test' ? s.at : firstChance(env, s.found);
  const late = Math.max(0, s.at - chance);
  const held = chance > s.found + MIN;   // claimed in his night: it waited for the morning
  const seen = s.seen_at === null ? '' : s.seen_at - s.at < 5 * MIN ? ', seen' : `, seen ${clock(s.seen_at)}`;
  const line = held ? `${day(s.at)}, held for the night, through ${way} at ${clock(s.at)}`
    : late < MIN ? `${day(s.at)} ${clock(s.at)}, through ${way}`
      : `${day(s.found)}, found ${clock(s.found)}, through ${way} at ${day(s.at) === day(s.found) ? '' : `${day(s.at)} `}${clock(s.at)}`;
  const bar = late < MIN ? '' : `<b class="lbar"><i class="late" style="width:${Math.min(100, Math.max(1, Math.round((late / FULL) * 100)))}%"></i></b>`;
  return `<li><div class="l1"><span>${esc(titled(s.kind, s.title))}</span><span class="${late < MIN ? 'ok' : 'lt'}">${late < MIN ? 'At once' : lateWords(late)}</span></div><small>${esc(line + seen)}</small>${bar}</li>`;
}

/** What a waiting message will say (push-words.ts pushWords): for someone in two or more hunts the hunt's short name
 *  first, in place of "Opportunity" ("Mom & Dad: 2 bed in Hombeek", "Mom & Dad: 3 new opportunities"). The words are
 *  its claim's, as near as the page needs them: the push makes its own from the home as it is when it goes. */
function waitingTitle(who: Who, w: WaitingRow): string {
  if (w.kind !== 'opportunity' || w.hunt === null || who.hunts.length < 2) return w.title;
  const what = w.n > 1 ? w.title : w.title === 'A new opportunity' ? 'a new opportunity' : w.title.replace(/^Opportunity: /, '');
  return `${shortName(who, w.hunt)}: ${what}`;
}

function waitingRow(env: Env, who: Who, w: WaitingRow, now: number): string {
  const chance = firstChance(env, w.at);
  const since = chance > now ? `Held for the night, until ${clock(chance)}`
    : `Waiting since ${sinceDay(chance, now) === 'today' ? '' : `${cap(sinceDay(chance, now))} `}${clock(chance)}`;
  return `<li class="waiting"><div class="l1"><span>${esc(titled(w.kind, waitingTitle(who, w)))}</span><span class="wt">Waiting</span></div><small>${esc(since)}</small></li>`;
}

function sentPart(env: Env, who: Who, sends: SentRow[], waiting: WaitingRow[], now: number): string {
  const rows = [...waiting.map((w) => waitingRow(env, who, w, now)), ...sends.map((s) => sentRow(env, s, now))].join('');
  return `<section class="nsent" id="notify-sent"><h2>What was sent</h2>${rows ? `<ul class="sent">${rows}</ul>` : '<p class="soft">Nothing sent yet.</p>'}</section>`;
}

// ---------------------------------------------------------------- this device

/** "This iPhone", as its browser can take them: every state, for the page's script to show the one
 *  that holds (it alone knows what the browser can do). The site's public key, to subscribe with,
 *  and the devices kept, for the script to find this one among them: one kept before its person's last sign-out
 *  everywhere shows as gone, so Turn on renews it (push.ts reads no such device). ntfy is the owner's word
 *  alone: a member's states, and the words of a refused test (`data-refused`), say nothing of it, nor do the
 *  owner's on a site without it. */
function devicePart(env: Env, key: Vapid, label: string, devices: Subscription[], now: number, who: Who): string {
  const ios = label === 'iPhone' || label === 'iPad';
  const one = thisOne(label);
  const ntfy = who.person.owner && ntfySet(env);
  const kept = devices.map((d) => ({ e: d.endpoint, p: d.proven_at === null ? null : `Test seen ${sinceDay(d.proven_at, now)} ${clock(d.proven_at)}`,
    g: d.gone_at === null && d.at > who.person.signedOutBefore ? 0 : 1 }));   // the sender's own bound (store.ts TOLD_BY_APP)
  const toggle = `<button type="button" role="switch" aria-checked="true" aria-label="Notifications on ${esc(one)}" class="switch" data-do="off"><span></span></button>`;
  const allow = ntfy
    ? ios ? 'To allow them: iOS Settings, Notifications, house. Pushes keep coming through ntfy.' : 'To allow them, allow notifications for this site in the settings. Pushes keep coming through ntfy.'
    : ios ? 'To allow them, open the Settings app, tap Notifications, then house, and turn on Allow Notifications.' : 'To allow them, allow notifications for this site in the settings.';
  const off = ntfy ? 'Off. Pushes come through ntfy, sometimes hours late.' : `Off. No pushes come to ${label === 'iPhone' ? 'this iPhone' : 'this device'}.`;
  const refused = ntfy ? 'The test was refused. Pushes keep coming through ntfy.' : 'The test was refused.';
  return `<section class="nbox" id="notify-device" data-state="checking" data-key="${esc(key.publicKey)}" data-label="${esc(label)}" data-devices="${esc(JSON.stringify(kept))}" data-refused="${esc(refused)}">
<h2>${esc(cap(one))}</h2>
<div data-show="checking"><p class="soft">Looking at what ${esc(one)} can do…</p></div>
<div data-show="unsupported" hidden><p class="soft">${ios
    ? 'Notifications come to the house app on your Home Screen. In Safari, tap Share, then Add to Home Screen, and open house from there.'
    : 'This browser cannot take notifications. On an iPhone they come to the house app on its Home Screen.'}</p></div>
<div data-show="denied" hidden><p class="bad">Not allowed on ${esc(one)}.</p><p class="soft">${allow}</p></div>
<div data-show="off" hidden><p class="soft">${esc(off)}</p><button type="button" class="btn wide" data-do="on">Turn on notifications</button></div>
<div data-show="waiting" hidden class="onrow"><span class="txt">Waiting for the test<small>It shows in a moment.</small></span><button type="button" class="btn line" data-do="test">Send it again</button>${toggle}</div>
<div data-show="on" hidden class="onrow"><span class="txt">On<small data-line></small></span><button type="button" class="btn line" data-do="test">Send a test</button>${toggle}</div>
<div data-show="failed" hidden><p class="bad" data-why>Could not turn them on here.</p><button type="button" class="btn line wide" data-do="on">Try again</button></div>
<p class="said" data-said></p>
</section>`;
}

const back = `<a class="back phone" href="/settings">${CHEVRON_LEFT}Settings</a>`;
const pad = (n: number) => String(n).padStart(2, '0');

/** What comes, for the reader: the owner's new homes by their hunts' share and the watcher's alarms; anyone else's
 *  opportunities, with no number. The night is everyone's. */
function leadOf(who: Who): string {
  const shares = [...new Set(who.hunts.map((m) => m.pushShare))];
  const homes = shares.length > 1 ? 'New homes, as many as each house hunt asks for' : shares[0] === 100 ? 'Every new opportunity' : `New homes among the best ${shares[0]}%`;
  const what = who.person.owner ? `${homes}, and the watcher’s alarms.` : 'A push comes for each new home the judges call an opportunity.';
  return `<p class="lead">${esc(what)} Quiet from ${pad(NIGHT.from)}:00 to ${pad(NIGHT.until)}:00.</p>`;
}

/** What a share comes to in a hunt now, in the judges' own scores. */
function lineWords(m: Membership): string {
  if (m.pushShare === 100) return 'Every home the judges call an opportunity, whatever it scores.';
  if (m.pool !== null && m.pool < POOL_LEAST) {
    return `A push needs a score of ${m.floor}. That stays so until the judges have seen the photos of ${POOL_LEAST} homes for sale: they have seen ${count(m.pool)}.`;
  }
  return `Now that is a score of ${m.floor} or more${m.pool === null ? '' : `, among the ${count(m.pool)} homes for sale the judges have seen photos of`}. The site moves that score when the judges change.`;
}
/** How good a home must be for a push, in each of the owner's hunts: one of four shares of all its homes, a form a hunt. `saved`: the hunt just saved. The owner's
 *  alone: a member reads no number of the judges'. */
function sharePart(who: Who, saved: string | null): string {
  if (!who.person.owner) return '';
  return who.hunts.map((m) => {
    const id = esc(m.hunt), name = who.hunts.length > 1 ? shortName(who, m.hunt) : '';
    const legend = name === '' ? 'Push me' : name === 'Yours' ? 'Push of yours' : `Push of ${possessive(name)}`;
    return `<form class="nshare" method="post" action="/notifications/share" autocomplete="off">${huntField(m.hunt)}<fieldset aria-describedby="line-${id}"><legend>${esc(legend)}</legend>${
      SHARES.map((s) => `<label><input type="radio" name="push_share" value="${s}"${s === m.pushShare ? ' checked' : ''}><span>${s === 100 ? 'Every opportunity' : `The best ${s}%`}</span></label>`).join('')}</fieldset><p class="nhint" id="line-${id}">${esc(lineWords(m))}</p><div class="do"><button class="btn line">Save</button>${
      saved === m.hunt ? '<p class="said" tabindex="-1" autofocus>Saved.</p>' : ''}</div></form>`;
  }).join('');
}

/** POST /notifications/share: the owner's, for one of their hunts. */
export async function postShare(request: Request, env: Env, who: Who, now: number): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  if (!who.person.owner) return text('Only the site’s owner sets what is pushed.', 403);
  const share = cleanShare(form.get('push_share'));
  if (share === null) return text('not one of the shares', 400);
  await saveShare(env, here.hunt, share, now);
  return seeOther(backTo(who, `/notifications?saved=${here.hunt}`, here.hunt));
}

/** A line for each of the reader's hunts that pushes nothing to them, in their order: its pushes off, with Turn on
 *  pushes (pages/pushes.ts, back here), or its taste not taught yet. Named by hunt from two hunts on; their own hunt is
 *  "your homes". Without it, pushes that never started, or stopped, say so nowhere, and someone in one hunt has no
 *  switch to turn them back on. */
function whyNone(who: Who, taught: Set<string>): string {
  const several = who.hunts.length > 1;
  return who.hunts.map((m) => {
    const name = several ? shortName(who, m.hunt) : 'Yours';
    const theirs = name === 'Yours' ? 'your homes' : name;
    if (!m.pushes) {
      return `<div class="nwhy"><p>${esc(`Pushes for ${theirs} are off.`)}</p><form method="post" action="/settings/pushes"><input type="hidden" name="hunt" value="${esc(m.hunt)}">`
        + '<input type="hidden" name="on" value="1"><input type="hidden" name="back" value="notifications"><button class="btn line">Turn on pushes</button></form></div>';
    }
    if (taught.has(m.hunt)) return '';
    const taste = `“Teach it ${whoseOf(who, m.hunt).whose} taste”`;
    return `<p class="nwhy">${esc(several ? `Pushes for ${theirs} start once ${taste} is done.` : `Pushes start once ${taste} is done.`)}</p>`;
  }).join('');
}

/** The page; with x-live, its two parts alone, for its script to draw anew in place. Its lists are the reader's own,
 *  whichever hunt the page is drawn for: its `c` changes nothing it lists. */
export async function renderNotifications(request: Request, env: Env, who: Who, now: number, live: boolean): Promise<Response> {
  const key = await appKey(env);
  const shares = sharePart(who, new URL(request.url).searchParams.get('saved'));
  const head = `${back}<h1 class="title">Notifications</h1>`;
  if (!key) {
    const none = who.person.owner && ntfySet(env) ? 'Notifications are not set up on this site: every push comes through ntfy.' : 'Notifications are not set up on this site.';
    return page('Notifications', `<div class="page notify">${head}<p class="lead">${none}</p>${shares}</div>`, 200, true,
      { active: 'notify', rail: await railState(env, who, now), css: CSS });
  }
  const label = labelOf(request.headers.get('user-agent') ?? '');
  const [devices, sends, waiting, taught, rail] = await Promise.all([subscriptions(env, who.person.id), lastSends(env, who.person.id, SHOWN), waitingFor(env, who),
    live ? null : taughtOf(env, who.hunts.map((m) => m.hunt)), live ? null : railState(env, who, now)]);
  const parts = devicePart(env, key, label, devices, now, who) + sentPart(env, who, sends, waiting, now);
  if (live) return fragment(parts);
  return page('Notifications', `<div class="page notify">${head}${leadOf(who)}${whyNone(who, taught!)}${shares}${parts}</div>`, 200, true, { active: 'notify', rail: rail!, css: CSS, script: SCRIPT });
}

const CSS = `.notify .nbox,.notify .nsent{margin-top:18px}
.notify .nshare{margin-top:1.25rem}
.notify .nshare fieldset{margin:0;padding:0;border:0;min-width:0}
.notify .nshare legend{padding:0 0 .375rem;font-weight:600}
.notify .nshare label{display:flex;flex-wrap:wrap;align-items:center;gap:0 .75rem;min-height:3rem;border-top:1px solid var(--line);cursor:pointer}
.notify .nshare label:last-of-type{border-bottom:1px solid var(--line)}
.notify .nshare input{flex:none;width:1.25rem;height:1.25rem;margin:0;accent-color:var(--ink)}
.notify .nshare label span{flex:1}
.notify .nshare small{color:var(--soft);font-size:.875rem}
.notify .nshare .do{display:flex;align-items:center;gap:1rem;margin-top:.75rem}.notify .nshare .said{margin:0;outline:0}
.notify .nhint{margin:.5rem 0 0;font-size:.8125rem;color:var(--soft)}
.notify .nbox h2,.notify .nsent h2{font-size:.8125rem;font-weight:600;color:var(--soft);margin:0 0 6px}
.notify [data-show]{padding:12px 0 14px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.notify [data-show][hidden]{display:none}
.notify [data-show] p{margin:0}
.notify .btn.wide{display:flex;width:100%;margin-top:12px}
.notify .onrow{display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 0}
.notify .onrow .txt{flex:1}
.notify .onrow small{display:block;color:var(--soft);font-size:.8125rem}
.notify .onrow .btn{flex:none;min-height:36px;padding:0 14px}
.notify .switch{flex:none;position:relative;width:51px;height:31px;padding:0;border:0;border-radius:16px;background:var(--ink);cursor:pointer;touch-action:manipulation}
.notify .switch span{position:absolute;top:2px;left:22px;width:27px;height:27px;border-radius:50%;background:var(--bg);box-shadow:0 2px 4px rgba(0,0,0,.22)}
.notify .switch:disabled,.notify .btn:disabled{opacity:.5}
.notify .bad{color:var(--red)}
.notify .nwhy{margin:12px 0 0;padding:12px 0;border-top:1px solid var(--line)}
.notify .nwhy+.nwhy{margin-top:0}
.notify .nwhy .btn{margin-top:10px}
.notify .said{margin:8px 0 0;color:var(--soft);font-size:.875rem}
.notify .said:empty{display:none}
.notify .sent{list-style:none;margin:0;padding:0}
.notify .sent li{padding:9px 0;border-bottom:1px solid var(--line)}
.notify .sent .l1{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 8px}
.notify .sent .l1 span:first-child{flex:1 1 8rem;min-width:0;overflow-wrap:anywhere}
.notify .sent .l1 span:last-child{flex:none;font-size:.8125rem}
.notify .sent .ok{color:var(--green)}
.notify .sent .lt,.notify .sent .wt{color:var(--amber)}
.notify .sent small{display:block;font-size:.8125rem;color:var(--soft)}
.notify .sent .lbar{display:block;height:4px;margin-top:5px;border-radius:2px;background:var(--wash)}
.notify .sent .late{display:block;height:4px;border-radius:2px;background:var(--amber)}`;

// The page's own script. It alone knows what this browser can do, so it shows the one state that
// holds: no Push API (Safari outside the Home Screen app), not allowed, off, waiting for the test,
// on, or failed. Turning on is the browser's subscription, made in the tap itself (Safari asks for
// the permission only from a tap), kept by the site, which sends it the test. The service worker
// tells the page when a push showed (lib/sw.ts), and the page draws this device and what was sent
// anew, in place. A subscription whose push service said it is gone is dropped, so Turn on makes a
// new one. No tap here loads a document.
export const SCRIPT = `(()=>{const box=document.getElementById('notify-device');if(!box)return;
const ua=navigator.userAgent,label=/Macintosh/.test(ua)&&navigator.maxTouchPoints>1?'iPad':box.dataset.label;
let devices=[];const read=b=>{try{devices=JSON.parse(b.dataset.devices||'[]')}catch(e){devices=[]}};read(box);
const can='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;let reg=null,sub=null,busy=0;
const show=s=>{box.dataset.state=s;box.querySelectorAll('[data-show]').forEach(x=>{x.hidden=x.dataset.show!==s})};
const say=t=>{const n=box.querySelector('[data-said]');if(n)n.textContent=t||'';if(t)document.dispatchEvent(new CustomEvent('say',{detail:t}))};
const mine=()=>sub?devices.find(d=>d.e===sub.endpoint):null;
function paint(){if(!can)return show('unsupported');if(Notification.permission==='denied')return show('denied');const d=mine();if(!d||d.g)return show('off');
const l=box.querySelector('[data-show=on] [data-line]');if(l)l.textContent=d.p||'';show(d.p?'on':'waiting')}
function fail(why){const w=box.querySelector('[data-why]');if(w)w.textContent=why;show('failed')}
const post=(what,body)=>fetch('/notifications/'+what,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',redirect:'manual'})
.then(r=>{if(r.type==='opaqueredirect'||(r.status>=300&&r.status<400))throw new Error('You are logged out. Log in again, then try once more.');
if(!r.ok)return r.text().then(t=>{throw new Error(t||'The site refused it.')});return r.status===204?{}:r.json()});
function refresh(){return fetch('/notifications',{headers:{'x-live':'1'},credentials:'same-origin',cache:'no-store'}).then(r=>r.ok&&r.headers.get('x-live')==='1'?r.text():null)
.then(h=>{if(!h)return;const t=document.createElement('template');t.innerHTML=h;const nb=t.content.getElementById('notify-device'),ns=t.content.getElementById('notify-sent'),os=document.getElementById('notify-sent');
if(nb)read(nb);if(ns&&os)os.replaceWith(ns);if(box.dataset.state!=='failed')paint()}).catch(()=>{})}
const told=a=>a==='taken'?'The test is on its way.':a==='gone'?'This device no longer takes them. Turn them on again.':a==='later'?'The test did not go out yet. Try again in a minute.':box.dataset.refused||'The test was refused.';
function key(){const s=box.dataset.key.replace(/-/g,'+').replace(/_/g,'/'),b=atob(s+'='.repeat((4-s.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0))}
function on(b){if(!reg||busy)return;busy=1;b.disabled=true;say('');let p;
try{p=reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key()})}catch(e){p=Promise.reject(e)}
p.then(s=>{sub=s;const j=s.toJSON();return post('on',{endpoint:j.endpoint,keys:j.keys,label})}).then(a=>{say(told(a.test));return refresh()})
.catch(e=>{if(Notification.permission==='denied')return show('denied');fail(e&&e.name==='Error'&&e.message?e.message:'Could not turn them on here.')})
.then(()=>{busy=0;b.disabled=false})}
function test(b){if(!sub||busy)return;busy=1;b.disabled=true;say('');post('test',{endpoint:sub.endpoint}).then(a=>{say(told(a.test));return refresh()},e=>{say(e.message)}).then(()=>{busy=0;b.disabled=false})}
function off(b){if(!sub||busy)return;busy=1;b.disabled=true;const s=sub;sub=null;show('off');say('');
Promise.all([s.unsubscribe().catch(()=>{}),post('off',{endpoint:s.endpoint}).catch(()=>{})]).then(refresh).then(()=>{busy=0;b.disabled=false})}
box.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-do]');if(!b||!box.contains(b))return;e.preventDefault();
const d=b.dataset.do;if(d==='on')on(b);else if(d==='test')test(b);else if(d==='off')off(b)});
if(!can){paint();return}
navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.seen)refresh()});
navigator.serviceWorker.register('/sw.js').then(r=>{reg=r;return r.pushManager.getSubscription()}).then(s=>{sub=s;const d=mine();if(s&&d&&d.g){sub=null;return s.unsubscribe().catch(()=>{})}})
.then(paint,paint)})();`;
