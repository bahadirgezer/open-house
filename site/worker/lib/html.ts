// Responses and the rendering helpers. Every page is a hand-written HTML string, and
// everything interpolated into it goes through esc().

import { townOf } from './places.ts';
import { screensWaiting, type Waiting } from './screens.ts';
import { CSS } from './style.ts';
import { PLACE_CSS } from './place-style.ts';
import { SUN_CSS } from './sun-style.ts';
import { LOADER } from './scripts.ts';
import { lean, PLACE_SCRIPT } from '../map/place-client.ts';
import { LISTS } from '../shown.ts';
import type { EventRow } from '../store.ts';
import { APP } from './site-address.ts';

export function json(value: unknown, status = 200): Response {
  return written(JSON.stringify(value), status);
}
/** The same of JSON that is text already. */
export function written(value: string, status = 200): Response {
  return new Response(value, { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

export function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** Words with a km written as the site writes it on screen ("1,8 km") and said as English says it to a screen reader
 *  ("1.8 km"): the screen's hidden from it, the spoken alone for it, in one stop. A hidden
 *  span inside a sentence is laid out apart, so an iPhone stopped at it apart. Words
 *  alike both ways are written once. `html` and `saidHtml`: each as markup, when they carry any (a street's
 *  lang="nl"). */
export const saidTwice = (shown: string, said: string, html: string = esc(shown), saidHtml: string = esc(said)): string =>
  (shown === said ? html : `<span aria-hidden="true">${html}</span><span class="vh">${saidHtml}</span>`);

/** A part of a page, for the page's script to put in place (header x-live): never a page of
 *  its own, never kept (index.ts adds no-store), and marked x-live so the script never takes
 *  anything else, a login page, for one. `stale`: the tap it answers was not applied, because
 *  what it named no longer stood; the part shows what is true and the script says so (x-stale). */
export function fragment(html: string, stale = false): Response {
  return new Response(html, { status: 200, headers: {
    'content-type': 'text/html; charset=utf-8', 'x-live': '1', vary: 'x-live', 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'", ...(stale ? { 'x-stale': '1' } : {}),
  } });
}

export function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { location } });
}

/** The hunt a form posts to: the one its page was drawn for, drawn by the server into every form of a
 *  hunt's page, so a tap without script names it too. None for a body drawn
 *  with no hunt (a bare panel), whose taps go where hereOf sends a tap that names none. */
export function huntField(hunt: string): string {
  return hunt ? `<input type="hidden" name="hunt" value="${esc(hunt)}">` : '';
}

/** The hunt a part names (data-hunt), for someone in two or more hunts: the page's script takes a part
 *  from a reply, and lights a queued tap on it, only for that hunt (LIVE's ofHunt). Nothing for someone
 *  in one hunt, whose parts name none. */
export const huntAttr = (tag?: string): string => (tag ? ` data-hunt="${esc(tag)}"` : '');

// The four places, with a small line icon each (24-unit grid, stroked).
// The map (pages/map.ts) is All homes on a map: under /all, so it remembers the same filters.
const NAV: Array<[string, string, string, string]> = [
  ['home', '/', 'Today', '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'],
  ['all', '/all?last=1', 'All homes', '<path d="M4 6h16M4 12h16M4 18h16"/>'],   // the filters he last had there: pages/all.ts
  ['map', '/all/map?last=1', 'Map', '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4z"/><path d="M9 4v13.5M15 6.5V20"/>'],   // and the map as he left it: pages/map.ts
  ['settings', '/settings', 'Settings', '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'],
];
// The pages Settings opens (pages/settings.ts), behind the Settings tab on a phone. On a desktop the
// rail lists them at its foot, in small type, some with a state: the hunt's rows first, then, for the
// owner, Admin's under its label (after the watcher's rows, so the label never heads them, though
// Settings puts Admin before The watcher), then Settings itself. The run's numbers have no row there.
const SETTINGS: Array<[string, string, string]> = [
  ['guidance', '/guidance', 'Guidance'], ['search', '/search', 'The search'], ['taste', '/taste', 'Teach it your taste'],
  ['notify', '/notifications', 'Notifications'],   // pages/notifications.ts, only where the site can send them (Rail.notify), and without a state
  ['judges', '/judges', 'How the judges do'],   // pages/judges.ts; the rail names it without a state, which every page would pay to read
];
/** Admin: the owner's pages, the whole site's and no hunt's, as Settings groups them. The
 *  rail draws them only when it is the owner's, under the label "Admin", after the hunt's rows. House hunts and
 *  people has no state there, as How the judges do has none: every page would pay to read it. */
const ADMIN: Array<[string, string, string]> = [
  ['same', '/same/answers', 'Same home?'], ['health', '/health', 'Health'], ['hunts', '/hunts', 'House hunts and people'],
];
/** The rail's foot rows that open a hunt's own page (shown.ts): for someone in two or more, each names the rail's hunt
 *  (Rail.shown), so it opens that hunt's wherever the cookie points. Admin's rows, Same home?, Health
 *  and House hunts and people, are the owner's, no hunt's. */
const HUNTS_OWN = new Set(['guidance', 'search', 'taste', 'notify', 'judges']);

/** The state beside each settings item: "1" suggestion waiting, "3 of 15", "All fine".
 *  `waiting`: the pairs of ads that wait for him and the screens they make, read with the rail, for a page that draws a home under it.
 *  `unread`: how many homes he has not read, on Today's tab (store.ts unreadMarks).
 *  `notify`: the site can send its own pushes (it has its key: push.ts appKey), so the rail names
 *  Notifications, as Settings does. */
/** `hunt`: the hunt the page is drawn for (people.ts pageHunt), which every tap on it names (page()).
 *  `person`: who is signed in, which every tap names beside it: a tap
 *  from a page someone else left signed in on this device is refused (people.ts hereOf).
 *  `health` null: Health is not theirs (the owner's alone), and the rail does not name it. Nor does it
 *  name Same home? when `same` is null, for the same reason. */
export interface Rail { health: string | null; bad: boolean; guidance: string; search: string; taste: string; same?: string | null; waiting?: Waiting; unread?: number; notify?: boolean; hunt?: string; person?: string;
  /** Its reader is the owner (settings.ts railState, from people.owner): the rail draws Admin's rows. Missing means not. */
  owner?: boolean;
  /** Its reader is in two or more hunts (settings.ts railState): every page of theirs draws main[data-several]. */
  many?: boolean;
  /** The shown hunt, whose count `unread` is, for someone in two or more hunts (people.ts tagOf): Today's
   *  badge names it (tabCount). */
  shown?: string;
  /** The rail's top, for someone in two or more hunts: whose homes, and the switch (pages/switch.ts). */
  several?: string;
  /** Whose the shown hunt's pages speak for (crew.ts whose): its link to the taste page says
   *  "Teach it Mom & Dad’s taste", as the page does. "your" without it. */
  whose?: string }

/** How many screens of Same home? wait (lib/screens.ts screensWaiting), beside it in the rail: a
 *  part of the page, so an answer saved in place redraws it and it is never stale. Empty when none
 *  waits. It takes the pairs with their screens, or the rail's words already worked out from them
 *  (settings.ts railState), never a number: a count of pairs cannot reach it. */
export function railSame(w: Waiting | string): string {
  const n = typeof w === 'string' ? w : String(screensWaiting(w));
  return `<small class="sug" id="rail-same" data-part>${n && n !== '0' ? esc(n) : ''}</small>`;
}

/** How many homes he has not read, on Today's tab, as iOS draws a tab's count: a part of every
 *  page, so whatever he reads or marks redraws it in place. Empty, and not drawn, at none. For
 *  someone in two or more hunts it names the hunt it counts (`hunt`, data-hunt): the rail's, the
 *  shown hunt's; a reply's, the hunt it answers for. The page's script takes a reply's only when
 *  the two are one hunt (LIVE keep), so a count of one hunt never stands on another's rail. */
export function tabCount(n: number, hunt?: string): string {
  return `<b class="tbadge" id="tab-unread" data-part${huntAttr(hunt)}>${n > 0 ? `<span class="vh">, </span>${n > 99 ? '99+' : n}<span class="vh"> unread</span>` : ''}</b>`;
}

/** What the tab bar calls the home screen, for a link back to it that says the same. */
export const HOME_LABEL = NAV[0]![2];

export function icon(paths: string, size = 22): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const CHEVRON_LEFT = icon('<path d="M15 5l-7 7 7 7"/>', 18);
export const CROSS = icon('<path d="M6 6l12 12M18 6L6 18"/>', 14);
export const CHEVRON_DOWN = icon('<path d="M6 9l6 6 6-6"/>', 14);
/** A link that goes on to a page of its own: "What your judge looks for ›". */
export const CHEVRON_RIGHT = icon('<path d="M9 5l7 7-7 7"/>', 16);

// Progressive enhancement only: every control works without it. The Filters sheet counts the
// homes as he changes it (the latest count he asked for wins), with the homes each filter keeps
// for want of a value under its pills, and the photo viewer's Done is the browser's Back. Besides the sheets and the
// auto-saving status menu. Where he is and the way back are TRAIL's, below. Every listener is the
// document's, and what a part needs once (a sheet's count) is set up again on a list put in place
// (the event "listed", LIVE), so a list drawn anew works as the one the page came with. Where's
// places and postcodes keep in step: a place ticks its postcodes, which the sheet
// then shows; a place is ticked while all of its postcodes are; and Anywhere stands alone.
const SCRIPT = `(()=>{const open=()=>document.querySelectorAll('details.dd[open]');
const shut=(keep)=>open().forEach(d=>{if(d!==keep)d.removeAttribute('open')});
document.addEventListener('submit',e=>{const f=e.target,m=document.querySelector('main[data-hunt]');if(!m||!f||!f.matches||!f.matches('form[method=post]:not([data-live])'))return;const put=(n,v)=>{if(!v||f.querySelector('input[name='+n+']'))return;const i=document.createElement('input');i.type='hidden';i.name=n;i.value=v;f.append(i)};put('hunt',m.dataset.hunt);put('person',m.dataset.person)},true);
document.addEventListener('click',e=>{const d=e.target.closest&&e.target.closest('details.dd');if(!d)shut()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')shut()});
document.addEventListener('toggle',e=>{const d=e.target;if(d&&d.matches&&d.matches('details.dd')&&d.open)shut(d)},true);
const dots=n=>String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g,'.');
const wh=(f,t)=>{const c=[...f.querySelectorAll('input[name=where]')],b=[...f.querySelectorAll('input[name=postcode]')];if(!c.length)return;
if(t.name==='where'){if(!t.value){c.forEach(x=>{x.checked=!x.value});b.forEach(x=>{x.checked=false})}else{b.forEach(x=>{if(x.dataset.place===t.value)x.checked=t.checked});
const d=b[0]&&b[0].closest('details.typed');if(d&&t.checked)d.open=true}}
c.forEach(x=>{const m=x.value?b.filter(y=>y.dataset.place===x.value):[];if(m.length)x.checked=m.every(y=>y.checked)});
const on=c.some(x=>x.value&&x.checked)||b.some(x=>x.checked);c.forEach(x=>{if(!x.value)x.checked=!on})};
function bind(root){root.querySelectorAll('form[data-auto]').forEach(f=>{f.classList.add('js')});
root.querySelectorAll('form[data-count]').forEach(f=>{if(f._go)return;const b=f.querySelector('button.btn');let k=0;f._go=()=>{const m=++k;
fetch(f.dataset.count+'?'+new URLSearchParams(new FormData(f))).then(r=>r.json()).then(j=>{if(m!==k)return;b.textContent=j.n===1?'Show 1 home':'Show '+dots(j.n)+' homes';
f.querySelectorAll('[data-also]').forEach(e=>{const t=j.also&&j.also[e.dataset.also];if(typeof t==='string')e.textContent=t})}).catch(()=>{})};f._go()})}
document.addEventListener('change',e=>{const t=e.target,f=t&&t.form;if(!f)return;if(t.name==='where'||t.name==='postcode')wh(f,t);if(f.hasAttribute('data-auto')&&f.classList.contains('js')){f.submit();return}if(!f._go)return;
if(t.name==='max_price'){const x=f.querySelector('[name=max_typed]');if(x)x.value=''}
if(t.name==='max_typed'&&t.value)f.querySelectorAll('[name=max_price]').forEach(r=>{r.checked=false});f._go()});
bind(document);document.addEventListener('listed',e=>bind(e.target));
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('.viewer a.done');if(a&&history.length>1&&/^#(photos|ph-)/.test(location.hash)){e.preventDefault();history.back()}});})();`;

// Where he is, and the way back, which opens on the place he scrolled to, and every page as he left
// it. A page with the tab bar runs it.
//
// Whose. All it keeps on the device is its reader's, under the id main[data-person] names
// (<person>:trail, <person>:at:u:<address>, <person>:last and the rest), as TABS keeps its hunt:
// someone who signs in after him in the same tab, or in the same Home Screen app, reads none of it,
// neither his last page on a back link nor his lists on the tab bar. A page that names no reader, a Not found, reads and keeps none.
//
// The trail. Each page he opens on the site in this tab is a step, kept on his device
// (sessionStorage "trail", the last 200): its address, its name (its heading), the tab it lights,
// its screen, and the step before it. A step is named in history.state (k), so Back, Forward and a
// reload find it again. It is written when the script runs, never at pageshow, which comes after the
// photos: a tap on Back before then went to the page before last. A step
// follows the one before only when a tap on this site left that one (a link or a form, within a
// minute): a page reached any other way, a push or a typed address, starts a trail of its own. A
// home opened in place is a step too, and closing it is Back (LIVE says so: the events leaving,
// shown and listback). A sort, a filter or a page of a list chosen in place is no step: the step
// takes the list's new address (listed).
// Every back link (a.back) goes back along the trail when it holds an earlier page: as many steps as
// it takes to leave this screen (the layers of a map, the homes of the taste screen, the pairs of
// Same home? are one screen each), saying that page's name where it fits (else its own word, as iOS
// does: the map's bar holds 90 px; and where this page's heading says it already, as over a home's rooms), and
// the tab bar lights that page's tab.
// Otherwise it is the plain link it always was, which lands on the row he came from where there is one.
// A link is only ever given a page of this site: an address kept in the trail that would leave it
// (//host or /\host, which a browser reads as another site) stays off every link, as safeNext does for login.
//
// The place: every screen as he left it, kept as it changes (once a frame at most), as he opens a
// home from a list and as the page goes or is hidden, under the screen's address (spot: a list
// without the home open on it, any page without the view of its map, which the address keeps on its
// own: map/place-client.ts), and under its tab when it is the tab's own page. What it holds:
//   where it is scrolled, by what is in view: in a list its rows, top first, each with where it
//     stood, a row he opened marked, so a row his answer moved or took away is not the one he comes
//     back to (on Today, an answer moves its row on the next load); elsewhere the parts with an id,
//     the headings and the blocks, each named by its id or by its place among its kind, never one
//     that stays put as the page scrolls (sticky or fixed: the search's map, a save bar), and put
//     back by the one whose top was nearest the top of the screen, above it or below: what is put
//     back further down, a draft's note, moves nothing he was reading. On a phone the window
//     scrolls; on a desktop, the list's own box, and the home beside it in its own;
//   the photo he was on in each strip of photos (at a strip's end, its last) and in the viewer
//     (whose address names it: #ph-n), and where any other box that scrolls stands (the pills, a
//     table, an open sheet);
//   what he had open: each disclosure (the Filters sheet, a menu, the description), by its name;
//   what he set in a form and did not send: a list's filters not yet shown, the search not yet
//     saved, only on the form it was set on. Text he typed (data-draft) is LIVE's, a draft on his
//     device, put back saying so and never sent for him.
// Put back by the script, not the engine (scrollRestoration manual, so every engine and iOS's own
// restoring after popstate land alike): on Back, Forward or a reload, on closing a home in place and
// on coming back to one by Back or Forward (LIVE's event homeback), when a tab brings him back to
// the page it names (a list's tab to the very list he left there, its filters, its page, and on a
// desktop the home beside it), and when the home-screen app opens again.
// Put back once as the script runs and again at load, unless the page has moved since, by his hand
// or any other way (the status bar, a screen reader, a home opened in place); the home shown beside
// a list is brought into view only when there is no place to put back and no tap on the site led here
// (a link to it from elsewhere): a new sort or filter keeps the home beside, and opens at the top.
//
// The home-screen app opened again, as Mail opens on the screen he left. iOS opens the app at its
// start address (/, the manifest's start_url) when it was closed, and at nothing else. So in the
// app alone (navigator.standalone, display-mode standalone) every page notes itself as he goes: its
// place on his device (localStorage <person>:last), as it is shown, as it changes and as it is hidden; and
// its address in the cookie house_last, only while the app is put away (hidden, and not for a page
// it goes to: each of its pages clears the cookie as it shows, and so does the server's answer to
// a launch), so a Back or a reload in the app, which may say Sec-Fetch-Site none as a launch does,
// is never taken anywhere. The server reads the cookie when the app asks for / as a launch does
// (lib/app.ts reopenTo) and answers with that address before Today is drawn. The page the app
// opens on puts that place back when it is the very page "last" names, reached by no tap on the
// site and by no step of history (no Back, no reload): in the app, where no link from elsewhere
// opens, a launch. A home he had open over a list comes back over that list, its way back the list
// where he left it. Today is the first tab, one tap away. A page that is not the site's own (Not
// found) notes Today instead, in the cookie alone: it names no reader, so it keeps no place. Safari
// keeps neither, its storage is not the app's, and is never taken anywhere: a push's link opens there.
//
// The tab bar. The lit tab with a home open over the list goes back to the list, as the home's own
// back link does; on its own page it takes the page to the top, as iOS does. A tap on a tab is noted
// for the page it opens, and a tab goes to the very page he left there. A tab whose link names a hunt
// (the rail's foot, for someone in two or more: c) goes there only when that page names the same hunt
// (hunted), so another hunt's page, opened from its panel, never stands behind the rail's link.
export const TRAIL = `(()=>{const nav=document.querySelector('nav.tabs'),H=window.history;if(!nav||!H||!H.replaceState)return;
const M=document.querySelector('main'),me=M&&M.dataset.person||'';
const ss=(k,v)=>{if(!me)return null;k=me+':'+k;try{if(v===undefined)return sessionStorage.getItem(k);if(v===null)sessionStorage.removeItem(k);else sessionStorage.setItem(k,v);return 1}catch(e){return null}};
const js=k=>{try{return JSON.parse(ss(k)||'null')}catch(e){return null}};
const B=document.body,own=B.dataset.tab||'',list=document.querySelector('.split>.list'),wide=()=>matchMedia('(min-width:960px)').matches;
const open=()=>B.classList.contains('detail-open')&&!wide(),here=()=>location.pathname+location.search;
const VOL=['zoom','at','tap','place','noise','flood','via','said','switched','sun','look','room','lay','back'];
const cut=p=>{const u=new URL(location.href);if(!p)u.searchParams.delete('p');VOL.forEach(x=>u.searchParams.delete(x));return u.pathname+u.search};
const bare=()=>cut(0),spot=()=>cut(!list||open());
const safe=u=>typeof u==='string'&&/^\\/(?![\\/\\\\])/.test(u);
const words=h=>h?Array.prototype.filter.call(h.childNodes,x=>x.nodeType===3).map(x=>x.data).join('').replace(/\\s+/g,' ').trim():'';
const name=()=>{const n=/^\\/search\\/place\\//.test(location.pathname)?'A place':words(open()?document.querySelector('.split>.detail h1'):list?list.querySelector('h1'):document.querySelector('main h1'))||document.title;return n.length>30?n.slice(0,29).trimEnd()+'…':n};
const screen=()=>{const p=open()&&new URLSearchParams(location.search).get('p');return p?'p:'+p:location.pathname.replace(/^\\/same\\/[0-9]+$/,'/same')};
const key=()=>'k'+Math.random().toString(36).slice(2,10);
const sev=!!document.querySelector('main[data-several]'),stamp=s=>sev&&!(s&&s.t0)?{t0:Date.now()}:{};
const T=js('trail')||{},store=()=>{const ks=Object.keys(T);ks.slice(0,Math.max(0,ks.length-200)).forEach(x=>{delete T[x]});ss('trail',JSON.stringify(T))};
let st=H.state,k=st&&st.k,cur=k&&T[k]?k:'';const known=!!cur;
const from=js('nav:from');ss('nav:from',null);
const app=()=>{try{return navigator.standalone===true||matchMedia('(display-mode: standalone)').matches}catch(e){return false}};
const jar=v=>{try{document.cookie='house_last='+v+'; Path=/; Max-Age='+(v?31536000:0)+'; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')}catch(e){}};if(app())jar('');
const ro=app()&&me&&!cur&&!from?(()=>{try{return JSON.parse(localStorage.getItem(me+':last')||'null')}catch(e){return null}})():null;
if(!cur){k=key();const p=from&&T[from.k]&&Date.now()-from.t<60000?from.k:'';
T[k]={u:here(),n:name(),t:own,s:screen(),p};cur=k;store();try{H.replaceState(Object.assign({},st,{k}),'')}catch(e){}}
const reopened=!!ro&&ro.h===here()+location.hash;
if(reopened&&ro.l&&open()&&!known&&safe(ro.l.u)){const k0=key(),h0=here()+location.hash;
T[k0]={u:ro.l.u,n:words(list&&list.querySelector('h1'))||document.title,t:own,s:location.pathname,p:''};T[cur].p=k0;store();ss('at:u:'+ro.l.u,JSON.stringify(ro.l));
try{H.scrollRestoration='manual';H.replaceState({k:k0},'',ro.l.u);H.pushState({home:1,k:cur},'',h0)}catch(e){}}
if(sev&&!(H.state&&H.state.t0))try{H.replaceState(Object.assign({},H.state,stamp(H.state)),'')}catch(e){}
let prior=H.state;
const target=c=>{const e=T[c];let x=e,n=0;while(x&&x.p&&n<60){x=T[x.p];n++;if(x&&x.s!==e.s)return{e:x,n}}return null};
function light(t){nav.querySelectorAll('a[data-tab]').forEach(a=>{const on=a.dataset.tab===t||a.dataset.tab==='settings'&&!!nav.querySelector('.foot a[data-tab="'+t+'"]');
a.classList.toggle('on',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')})}
function marked(){const g=target(cur),bs=Array.prototype.filter.call(document.querySelectorAll('a.back'),a=>a.getClientRects().length);if(!g||!bs.length||!safe(g.e.u))return;const on=words(document.querySelector('main h1 small'));
bs.forEach(a=>{if(!a.dataset.was)a.dataset.was=words(a);a.setAttribute('href',g.e.u);const say=t=>{Array.prototype.slice.call(a.childNodes).forEach(x=>{if(x.nodeType===3)x.remove()});a.append(t)};
say(on===g.e.n?a.dataset.was:g.e.n);if(a.scrollWidth>a.clientWidth+1)say(a.dataset.was)});
if(g.e.t){light(g.e.t);if(T[cur].t!==g.e.t){T[cur].t=g.e.t;store()}}}
const back=g=>g&&g.n<H.length;
const up=()=>{(wide()&&list?list:window).scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})};
document.addEventListener('click',e=>{if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
const a=e.target.closest&&e.target.closest('a.back');if(a){const g=target(cur);if(back(g)){e.preventDefault();H.go(-g.n)}return}
const t=e.target.closest&&e.target.closest('nav.tabs a[data-tab]');if(!t)return;
if(t.classList.contains('on')){if(H.state&&H.state.home&&!wide()){e.preventDefault();const g=target(cur);if(back(g))H.go(-g.n);else H.back();return}
if(new URL(t.href).pathname===location.pathname&&!open()){e.preventDefault();up();return}}
ss('nav:tab',JSON.stringify({t:t.dataset.tab,at:Date.now()}))});
const left=()=>ss('nav:from',JSON.stringify({k:cur,t:Date.now()}));let hit=null;
addEventListener('click',e=>{if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest&&e.target.closest('a[href]');
if(!a||a.getAttribute('target'))return;let u;try{u=new URL(a.getAttribute('href'),location.href)}catch(x){return}
if(u.origin===location.origin&&!(u.pathname===location.pathname&&u.search===location.search&&u.hash)){hit=a.closest('[id]');left()}});
addEventListener('submit',e=>{if(!e.defaultPrevented)left()});
const can=!!ss('at:?','1');ss('at:?',null);
const box=()=>list&&wide()?list:null,pane=()=>wide()?document.querySelector('.split>.detail'):null,shows=d=>{const s=d&&d.querySelector('[data-shows]');return s?s.getAttribute('data-shows'):''};
const scope=()=>(list&&!open()&&!wide()?list:open()?document.querySelector('.split>.detail'):document.querySelector('main'))||B;
const tab=nav.querySelector('a[data-tab="'+own+'"]'),mine=!!tab&&new URL(tab.href,location.href).pathname===location.pathname;
const LAND='[id],h1,h2,h3,dt,li,p,figure,section,tr',PICS=['.hero','.astrip','.viewer .slides'],BOXES=['.bar','.fbar','.tbox','.panel','.om-sheet'];
function seen(root,top,h,rows){const a=[],n={},held=new Map();if(!root)return a;
const pinned=e=>{const up=[];let x=e,v=0;for(;x&&x!==root;x=x.parentElement){if(held.has(x)){v=held.get(x);break}up.push(x);const p=getComputedStyle(x).position;if(p==='sticky'||p==='fixed'){v=1;break}}up.forEach(y=>held.set(y,v));return v};
for(const r of root.querySelectorAll(rows?'.row>a[id]':LAND)){const t=r.tagName;n[t]=(n[t]||0)+1;if(r.closest('.viewer,.panel,nav.tabs')||!r.getClientRects().length)continue;
const q=r.getBoundingClientRect();if(q.bottom<=top)continue;if(q.top>=top+h){if(rows)break;continue}if(!rows&&(!r.id&&q.height>3*h||pinned(r)))continue;
const y=Math.round((q.top-top)*10)/10;a.push(rows?[r.id,y,r.parentNode.hasAttribute('data-opened')?1:0]:[r.id?'#'+r.id:t+':'+(n[t]-1),y]);if(a.length>(rows?7:11))break}return a}
const pad=e=>parseFloat(getComputedStyle(e).scrollPaddingLeft)||0;
const at=e=>{if(e.scrollLeft>1&&e.scrollLeft>=e.scrollWidth-e.clientWidth-2){let j=e.children.length-1;while(j>0&&!e.children[j].getClientRects().length)j--;return j}
const l=e.getBoundingClientRect().left+pad(e)+4;let i=0;for(const c of e.children){if(c.getClientRects().length&&c.getBoundingClientRect().right>l)return i;i++}return 0};
function to(e,i){const c=e.children[i];if(c)e.scrollLeft+=c.getBoundingClientRect().left-e.getBoundingClientRect().left-pad(e)}
const dk=d=>{if(d.id)return '#'+d.id;const p=d.querySelector(':scope>[aria-label]'),s=d.querySelector(':scope>summary');return d.className.replace(/\\s*\\bset\\b/g,'')+'|'+(p?p.getAttribute('aria-label'):s?s.textContent.trim():'')};
const sig=f=>Array.prototype.filter.call(f.elements,x=>x.type==='hidden').map(x=>x.name+'='+x.value).join('&');
const kept=f=>(f.getAttribute('method')||'get').toLowerCase()==='get'||f.hasAttribute('data-dirty');
function sent(sc){const out=[];sc.querySelectorAll('form').forEach((f,i)=>{if(!kept(f))return;const c=[];
Array.prototype.forEach.call(f.elements,(x,j)=>{if(x.type==='checkbox'||x.type==='radio'){if(x.checked!==x.defaultChecked)c.push([j,x.checked?1:0])}
else if((x.tagName==='INPUT'&&!/^(hidden|submit|button)$/.test(x.type)||x.tagName==='TEXTAREA'&&x.dataset.draft===undefined)&&x.value!==x.defaultValue)c.push([j,x.value])});
if(c.length)out.push([i,sig(f),c])});return out}
function refill(sc,fs){const all=sc.querySelectorAll('form');fs.forEach(([i,g,c])=>{const f=all[i];if(!f||!kept(f)||sig(f)!==g)return;let last=null;
c.forEach(([j,v])=>{const x=f.elements[j];if(!x)return;if(x.type==='checkbox'||x.type==='radio'){if(x.checked!==!!v){x.checked=!!v;last=x}}else if(x.value!==v){x.value=v;last=x}});
if(last)last.dispatchEvent(new Event('change',{bubbles:true}))})}
function placed(){const pl={u:spot(),t:Date.now()},b=box(),sc=scope(),L=list&&!open()&&list.getClientRects().length?list:null;
if(L){const top=b?b.getBoundingClientRect().top:0;pl.y=Math.round(b?b.scrollTop:scrollY);pl.a=seen(L,top,b?b.clientHeight:innerHeight,1)}
else{pl.y=Math.round(scrollY);pl.a=seen(sc,0,innerHeight,0);const y=hit&&sc.contains(hit)?hit.getBoundingClientRect().top:-1;if(y>=0&&y<innerHeight)pl.a.unshift(['#'+hit.id,Math.round(y*10)/10,1])}
const d=pane();if(d&&d.getClientRects().length){const q=d.getBoundingClientRect();pl.d={p:shows(d),y:Math.round(d.scrollTop),a:seen(d,q.top,d.clientHeight,0)}}
pl.o=Array.prototype.map.call(sc.querySelectorAll('details[open]'),dk);
const x=[];PICS.concat(BOXES).forEach(s=>sc.querySelectorAll(s).forEach((e,i)=>{if(!e.getClientRects().length)return;
if(PICS.indexOf(s)>=0){const v=at(e);if(v)x.push([s,i,v])}else if(e.scrollLeft||e.scrollTop)x.push([s,i,[Math.round(e.scrollLeft),Math.round(e.scrollTop)]])}));
pl.x=x;pl.f=sent(sc);return pl}
let lastKey='',lastAt=0,lastT=0;
function keep(){if(!can)return;const pl=placed();ss('at:u:'+pl.u,JSON.stringify(pl));
if(app()){clearTimeout(lastT);if(Date.now()-lastAt>1000)last(pl);else lastT=setTimeout(()=>last(),1000)}
if(mine&&!open())ss('at:t:'+own,JSON.stringify(Object.assign({h:own==='map'||list&&wide()?here():pl.u},pl)));
if(pl.u!==lastKey){lastKey=pl.u;const ks=js('at:keys')||[],i=ks.indexOf(pl.u);if(i>=0)ks.splice(i,1);ks.push(pl.u);while(ks.length>300)ss('at:u:'+ks.shift(),null);ss('at:keys',JSON.stringify(ks))}}
function last(was){if(!app())return;lastAt=Date.now();const h=own?here()+location.hash:'/';
if(document.visibilityState==='hidden')jar(encodeURIComponent(h));
if(me)try{const pl=Object.assign({},was||placed());pl.h=h;if(open()){const l=js('at:u:'+bare());if(l)pl.l=l}localStorage.setItem(me+':last',JSON.stringify(pl))}catch(e){}}
function find(id,rows,sc){if(rows||id[0]==='#'){const e=document.getElementById(rows?id:id.slice(1));return e&&sc.contains(e)?e:null}
const i=id.lastIndexOf(':');return i>0?sc.getElementsByTagName(id.slice(0,i))[+id.slice(i+1)]||null:null}
function onto(b,a,rows,sc){const top=b?b.getBoundingClientRect().top:0,id=x=>x[0][0]==='#'?0:1;
const order=rows?a.filter(x=>!x[2]).concat(a.filter(x=>x[2])):a.slice().sort((x,y)=>(y[2]||0)-(x[2]||0)||Math.abs(x[1])-Math.abs(y[1])||id(x)-id(y));
for(const x of order){const r=find(x[0],rows,sc);if(r&&r.getClientRects().length){const d=r.getBoundingClientRect().top-top-x[1];if(b)b.scrollTop=Math.round(b.scrollTop+d);else scrollTo(scrollX,Math.round(scrollY+d));return 1}}return 0}
function land(pl){if(!pl)return 0;const L=list&&!open()&&list.getClientRects().length?list:null,b=box();
if(L){if(!onto(b,pl.a||[],1,L)){if(b)b.scrollTop=pl.y||0;else scrollTo(0,pl.y||0)}return 1}
if(!onto(null,pl.a||[],0,scope()))scrollTo(0,pl.y||0);return 1}
function put(pl){if(!pl)return 0;const sc=scope(),d=pane(),same=!!pl.d&&!!d&&shows(d)===pl.d.p;
if(pl.o){const o=pl.o;sc.querySelectorAll('details').forEach(x=>{const on=o.indexOf(dk(x))>=0;if(x.open!==on)x.open=on})}
if(pl.f)refill(sc,pl.f);
if(pl.x)pl.x.forEach(([s,i,v])=>{const e=sc.querySelectorAll(s)[i];if(!e||d&&d.contains(e)&&!same)return;if(PICS.indexOf(s)>=0)to(e,v);else{e.scrollLeft=v[0];e.scrollTop=v[1]}});
if(same&&!onto(d,pl.d.a||[],0,d))d.scrollTop=pl.d.y||0;
return land(pl)}
const hunted=(a,h)=>{try{const c=new URL(a.getAttribute('href'),location.href).searchParams.get('c');return!c||new URL(h,location.href).searchParams.get('c')===c}catch(e){return false}};
nav.querySelectorAll('a[data-tab]').forEach(a=>{const pl=js('at:t:'+a.dataset.tab);if(pl&&safe(pl.h)&&hunted(a,pl.h))a.setAttribute('href',pl.h)});
marked();
const tb=js('nav:tab');ss('nav:tab',null);
const tabbed=tb&&tb.t===own&&Date.now()-tb.at<60000?js('at:t:'+own):null;
const want=!can?null:known?js('at:u:'+spot()):reopened?ro:tabbed&&tabbed.u===spot()?tabbed:null;
if(can&&(want||list&&!open()))try{H.scrollRestoration='manual'}catch(e){}
const sel=!put(want)&&!T[cur].p&&wide()&&list&&list.querySelector('.row.sel');
if(sel)sel.scrollIntoView({block:'nearest'});
const where=()=>{const b=box(),d=pane();return Math.round(scrollY)+' '+(b?Math.round(b.scrollTop):'')+' '+(d?Math.round(d.scrollTop):'')};
let moved=0,was=where();['wheel','touchstart','keydown','mousedown'].forEach(t=>addEventListener(t,()=>{moved=1},{capture:true,passive:true}));
const near=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<150),still=()=>!moved&&near(where().split(' '),was.split(' ')),hold=pl=>{put(pl);was=where()};
if(want){const again=()=>{if(still())hold(want)};addEventListener('load',again);setTimeout(again,400)}
let busy=0;const soon=()=>{if(!busy){busy=1;requestAnimationFrame(()=>{busy=0;keep()})}};
document.addEventListener('scroll',soon,{capture:true,passive:true});document.addEventListener('toggle',soon,true);
document.addEventListener('change',soon,true);document.addEventListener('input',soon,true);
addEventListener('pagehide',()=>{keep();last()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){keep();last()}else if(app())jar('')});
let vt=0;document.addEventListener('scroll',e=>{const s=e.target;if(!s||!s.matches||!s.matches('.viewer .slides'))return;clearTimeout(vt);vt=setTimeout(()=>{if(!s.getClientRects().length||!/^#(photos|ph-)/.test(location.hash))return;
const n='#ph-'+(at(s)+1);if(location.hash!==n)try{H.replaceState(H.state,'',here()+n)}catch(x){}},150)},{capture:true,passive:true});
document.addEventListener('leaving',e=>{const a=list&&Array.prototype.find.call(list.querySelectorAll('.row>a'),x=>x.getAttribute('href')===e.detail);
if(a)a.parentNode.setAttribute('data-opened','');keep()});
document.addEventListener('shown',e=>{if(e.detail){const s=H.state,k2=key();T[k2]={u:here(),n:name(),t:(T[cur]||{}).t||own,s:screen(),p:cur};cur=k2;store();
try{H.replaceState(Object.assign({},s,{k:k2},stamp(s)),'');H.scrollRestoration='auto'}catch(x){}prior=H.state}else if(T[cur]){T[cur].u=here();store()}marked();last()});
document.addEventListener('listed',()=>{if(T[cur]){T[cur].u=here();store()}if(mine&&tab)tab.setAttribute('href',own==='map'||list&&wide()?here():bare());keep();last()});
document.addEventListener('listback',()=>{land(js('at:u:'+bare()));last()});
document.addEventListener('homeback',()=>{const pl=js('at:u:'+spot());if(!pl)return;moved=0;hold(pl);setTimeout(()=>{if(still())hold(pl)},400)});
addEventListener('popstate',e=>{const s=e.state;if(!s&&prior&&prior.k&&T[prior.k]){try{H.replaceState(prior,'')}catch(x){}return}cur=s&&s.k&&T[s.k]?s.k:'';if(s)prior=s;marked()});
addEventListener('hashchange',()=>{if(!H.state&&prior)try{H.replaceState(prior,'')}catch(x){}});
addEventListener('pageshow',e=>{if(!e.persisted)return;if(app())jar('');const fresh=js('trail')||{};Object.keys(T).forEach(x=>{delete T[x]});Object.assign(T,fresh);
const s=H.state;cur=s&&s.k&&T[s.k]?s.k:'';if(s)prior=s;land(js('at:u:'+spot()))});
last();})();`;
// His taps on a home save in the background. One delegated listener: a form marked data-live,
// inside an element with an id and data-part, is sent with fetch and the header x-live, and
// nothing reloads. What he tapped changes at once (pressed: .on and aria-pressed; on its way:
// .wait, and aria-busy on its section). Taps queue in the order he made them and go one at a
// time; each carries an id made on his device (tap), which the server keeps once, so sending
// it again is safe.
//
// What a tap names. A form that sets something (data-sets: an answer, a mark, a step) carries
// `was`, what the server said stood for that thing when it drew the panel. When his tap before
// it on the same thing has had no redrawn panel yet, the script sends that tap's id instead
// (`after`), so a second tap made before the first one's reply names the first; a tap the
// server did not store is not named by the next one, which names the last one it did. The server
// applies a tap only while what it names still stands, and answers x-stale when it did not.
// The form's `home` is set here from the page (article[data-shows]) at the moment of sending:
// the page, not the redrawn section, says which home the screen shows.
// A form with data-once (an answer about two ads) does not send the last tap of its section again
// (the same form, saying the same) while that waits for its reply, nor for SAME_THUMB ms after it:
// a double tap is one tap, however fast the reply. Any other tap, his change of mind (Same home,
// Two homes, Same home), is queued behind it as any tap is. For SAME_THUMB ms after its section is
// drawn again, a tap is sent only on a control that stood in that very place on screen before the
// redraw: a thumb's second touch would otherwise fall on what the redraw put there, unseen (Undo,
// where Not this home was). On screen, not on the page: a bar stuck to the bottom of a small phone
// stays under his thumb while the page scrolls. Once the window has scrolled since, nothing is
// held: he taps what he sees. (A pane's own scroll, beside the list on a desktop, is not counted yet.)
//
// A tap leaves his device only when the server has answered it:
//   stored            the reply holds the sections it changed (below);
//   not applied       x-stale: he changed that thing since. Said in the section, or, when the
//                     section is not on screen, on the page's own line, which names the home
//                     as its page did and is kept on the device (localStorage "off") until he
//                     taps OK, whatever page he is on by then;
//   refused (4xx)     said the same way, with the server's reason; a note comes back to its
//                     field; a tap of his still waiting that named the refused one names what the
//                     refused one named instead; and the home's panel is fetched as it stands
//                     (GET, x-live, given REDRAW_WAIT ms) and put in place, so the control he
//                     tapped shows what the site holds;
//   no connection     everything waits, in order (stuck); said in the section, with Try again;
//   a server error    (or an answer that is not the site's own) that tap and the later ones of
//                     its section are set aside (later), still kept on the device; the rest go on.
// The queue, waiting taps included, is kept in localStorage under a key of this page load; the
// next page load takes every such key over and sends what is there again, in the order made.
// A page that loads while taps wait and cannot send them says so on its own line (#pend):
// "1 change not saved yet", with Try again. Nothing is given up on after a number of tries.
//
// Redrawing. When the queue is empty, each section the server sent back takes the place of the
// one on the page, open details staying open, the tapped control staying where it was, focus
// kept. Typing never holds a reply back: a field he is typing in, or that holds text not yet
// added, stays the very same element (graft), with its text, caret and focus, and the new
// section is built around it. A section whose taps are set aside is left as he sees it until
// they land. A reply that cannot be placed at all, on a page that was open across a deploy,
// reloads the page once. Nothing is re-bound after a swap: a new form is live by its markup.
// Each part put in place says so (the event "swapped", from the part), before the place of the
// window is noted for the thumb's second tap: a page that moves the window then (Same home?, a
// new pair at the top) is counted as having moved it, and the hold still holds.
// Without script, the forms post as they are.
//
// A section with a status line (.sv) says there: nothing for the first second, then "Saving…",
// then "Saved", which fades; a tap not saved stays lit with a dashed outline. A form whose answer
// the status line says itself (data-said: an answer and its Undo) shows no "Saved", and clears
// the "Saved" of a tap just before it, so an answer right after an Undo shows at once.
// A control he taps on and off (data-toggle) works out its value at the tap: lit, the button
// sends its data-off (0 by default) and goes dark; dark, it sends data-v and lights, and the
// others in the form go dark, or with data-chain, the ones before it light too.
//
// Text. A note is added by his own act alone: its button, or Cmd/Ctrl+Enter in the field
// (data-add). Leaving the field, switching tab or going back sends nothing. At that act the
// text leaves the field for the list (shown there as on its way) and stops being a draft. What
// he is typing in a field with data-draft is kept on the device and put back when that field
// is drawn by a page load or a home opened in place, with the line that says so; never when
// the same text is already on its way, and never by a redraw: a draft on the device may be
// another tab's, and his own unsent text stays in its field through a redraw (graft). A
// guidance draft typed against an older version comes back saying which. A form with data-dirty keeps Save off until something changed.
//
// A home opens in place too: a tap on a row (or the find on the home screen) fetches that home
// alone (x-live) into the detail beside the list. On a phone that is a step back can undo
// (pushState; Back, the home's own back link or the lit tab closes it and the list is where he
// left it); on a desktop the address follows (replaceState) and the list keeps its scroll. Anything
// unexpected, and it is the plain link it always was. TRAIL keeps the steps and the list's place:
// it is told as the list is left (leaving, the row's address), as the home is in place (shown:
// whether that was a new step) and as the list is back (listback). The list's title is its heading.
// A row of several homes (data-page: one row per address, pages/address.ts) is a plain link to
// their address's page: a page of its own, with its way back, never opened in place.
// A home's map writes its view into the address in place and says so (shown, no new step:
// map/place-client.ts): the home shown is then at that address, and Back to it is no new home.
//
// A list's own controls answer in place too: a sort, a filter (its pill, its Apply, its Reset, its
// chip, the Filters sheet's Show homes and Clear all), a page of it (Next 100). The map tab's
// filters and panel (pages/map.ts, [data-relist]) are a list in this sense: the same controls, put
// in place the same way, the map's view and Best here kept, a card open on it closed. Each is a link or a
// GET form to the list's own address with other filters; the list alone is fetched (x-live: list,
// pages/list.ts; the map's own as x-live: map, pages/map.ts) and takes the place of the one shown, its element kept, while the home beside it
// on a desktop stays open as it is, its map's view with it. The address becomes the new list's
// (replaceState): no step of its own, so Back leaves the list as it always did, and Back to it or a
// reload brings that very list. It opens at its top, as a new list does; TRAIL keeps its place from
// there (listed). The menu or sheet tapped shuts at once and the rows wait, dimmed; a tap after it
// wins over the one before. Anything unexpected, and it is the plain link it always was.
// Teach it your taste, the same: Skip, an answer and Done show the next home in place. Skip is a
// link to the screen with one more home skipped; an answer and Done are the plain forms they were,
// sent by fetch with a tap id of this device (so a second sending is the same tap), the server's
// answer (the screen it sends him back to) put in the place of the one shown, its address the
// screen's (replaceState: the screen is one step, as its back link says). Anything unexpected, and
// the form is sent or the link followed as it always was, the same tap id with it.
// An answer in place that never comes, a home, a list or the next home to teach it, leaves the page
// as it was, its tap free to make again: the network failed, or he tapped somewhere else first (a
// tab, a link, Back), which WebKit cancels it for; the plain link then would take him away from
// where he went.
/** How long after a tap on an answer about two ads a second tap of its section is taken for the
 *  same thumb: longer than a double tap, shorter than reading the answer and deciding to take it back. */
export const SAME_THUMB = 600;
/** How long the panel's redraw after a refusal may take before the taps waiting behind it go on:
 *  it only puts the controls back as the site holds them, and the next reply does that too. */
export const REDRAW_WAIT = 6000;
export const LIVE = `(()=>{if(!window.fetch||!window.FormData||!window.history||!history.pushState)return;
const Q=[],got={},near={},since={},saved={},told={},prev={},kept={},once={},redrawn={},spoke={};const M=document.querySelector('main'),ME=M&&M.dataset.person||'',P=ME?ME+':'+(M.dataset.hunt||'')+':':'';
const speak=w=>document.dispatchEvent(new CustomEvent('say',{detail:w}));let later=[],off=[],busy=0,stuck=0,expired=0,last=null,seq=0;
/* The rooms of a home: a touch that was on its way when its page was left. Once it is kept, the home's own page is told (lib/sun-client.ts). */
const late=[],sidesOf=it=>{const u=it.url.split('?')[0].split('/');return u[3]==='sides'||u[3]==='rooms'?u[2]:''};
/* A page that draws itself, the page of rooms (map/rooms-client.ts), opens a door here: it sends its touches through this queue, and gets each answer as
data. What an ad wrote is in that data, so none of it is ever read as markup here. An answer that comes before the door is open waits for it. */
const doors={},post={};
const ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){return null}};
const offs=s=>{try{const o=JSON.parse(s||'[]');return Array.isArray(o)?o.filter(e=>e&&typeof e==='object'&&(e.h==null||typeof e.h==='string')&&(e.w==null||typeof e.w==='string')):[]}catch(e){return []}};off=offs(ls(P+'off'));
const uid=()=>{try{return crypto.randomUUID()}catch(e){const a=new Uint8Array(16);crypto.getRandomValues(a);return Array.from(a,b=>(b+256).toString(16).slice(1)).join('')}};
const tab=uid(),on=id=>document.getElementById(id),seen=id=>{const e=on(id);return !!(e&&e.getClientRects().length)};
const all=()=>later.concat(Q).sort((a,b)=>a.n-b.n);
// A tap queued on this device by someone signed in before (a tablet two people share) is sent, to be
// refused, and is never drawn as the reader's: not its words, not its button, not its home.
const own=x=>!x.body.get('person')||x.body.get('person')===ME;
// A tap is of a part here only when it names the part's hunt: a part names one for
// someone in two or more hunts, and none for someone in one, whose parts take any tap.
const ofHunt=(x,p)=>!p||!p.getAttribute('data-hunt')||x.body.get('hunt')===p.getAttribute('data-hunt');
// Where a tap's draft is kept: under the hunt it names, which is its page's.
const Pof=x=>ME?ME+':'+(x.body.get('hunt')||M&&M.dataset.hunt||'')+':':'';
const Pt=t=>{const f=t&&t.closest&&t.closest('form'),h=f&&f.querySelector('input[name=hunt]');return ME?ME+':'+(h&&h.value||M&&M.dataset.hunt||'')+':':''};
const keep2=()=>{const a=all();ls('q:'+tab,a.length?JSON.stringify(a.map(x=>({url:x.url,body:Array.from(x.body).filter(e=>typeof e[1]==='string'),part:x.part,k:x.k,d:x.d||[],said:x.said,sets:x.sets||'',add:x.add||'',t:x.t||'',n:x.n,h:x.h||'',back:x.back||''}))):null)};
const key=(f,b)=>{const a=f.getAttribute('action'),p=f.closest('[data-part][id]')||document;return {a,j:Array.prototype.filter.call(p.querySelectorAll('form'),g=>g.getAttribute('action')===a).indexOf(f),
n:b&&b.name&&!f.hasAttribute('data-toggle')?b.name:'',v:b&&b.name?b.value:'',i:b?Array.prototype.indexOf.call(f.querySelectorAll('button'),b):-1}};
const find=(root,k)=>{if(!k)return null;const fs=Array.prototype.filter.call(root.querySelectorAll('form'),f=>f.getAttribute('action')===k.a);
const pick=f=>{const bs=f.querySelectorAll('button');if(k.n){for(const b of bs)if(b.name===k.n&&b.value===k.v)return b;return null}return k.i>=0&&bs[k.i]||f};
if(!k.n)return fs[k.j||0]?pick(fs[k.j||0]):null;const f0=fs[k.j||0],r=f0?pick(f0):null;if(r)return r;for(const f of fs){const x=pick(f);if(x)return x}return null};
const formOf=it=>{const p=on(it.part),e=p&&ofHunt(it,p)&&find(p,it.k);return e?(e.tagName==='FORM'?e:e.closest('form')):null};
const typed=f=>f.querySelectorAll('textarea,input:not([type=hidden])');
const field=x=>!!x&&(x.tagName==='TEXTAREA'||x.tagName==='INPUT'&&x.type==='text');
const unsent=t=>t.value!==t.defaultValue&&t.value!==t._sent;
const dirty=f=>{const ch=Array.prototype.some.call(f.elements,x=>x.type==='checkbox'||x.type==='radio'?x.checked!==x.defaultChecked:(x.tagName==='TEXTAREA'||x.tagName==='INPUT'&&x.type!=='hidden')&&x.value!==x.defaultValue);
f.querySelectorAll('button:not([type=button])').forEach(b=>{b.disabled=!ch})};
const count=(n,one,many)=>n===1?'1 '+one:n+' '+many;
const words=(t,h)=>{const on=h?' on '+h:'',n=t.no.length;return [t.stale?(t.stale===1?'A change':t.stale+' changes')+on+(t.stale===1?' was not saved: it':' were not saved: they')+' had changed while the page was open':'',
n?count(n,'change','changes')+on+(n===1?' was':' were')+' refused'+(t.no[n-1]?': '+t.no[n-1]:''):''].filter(Boolean).join('. ')};
const offWords=()=>{const by={},hs=[];off.forEach(e=>{const h=String(e.h||'');if(!by[h]){by[h]={stale:0,no:[]};hs.push(h)}if(e.s)by[h].stale++;else by[h].no.push(String(e.w||''))});return hs.map(h=>words(by[h],h)).join('. ')};
function login(){const a=document.createElement('a');a.className='link';a.setAttribute('data-login','');a.href='/login/?next='+encodeURIComponent(location.pathname+location.search);a.textContent='Log in again';return a}
function again(){const r=document.createElement('button');r.type='button';r.className='link';r.setAttribute('data-retry','');r.textContent='Try again';return r}
function say(sv,state,text,retry){const sig=state+'|'+text+'|'+(retry||'');if(sv.getAttribute('data-sig')===sig)return;sv.setAttribute('data-sig',sig);
sv.setAttribute('data-state',state);sv.classList.toggle('unsaved',state==='bad');let n=sv.querySelector('.now');
if(!n){n=document.createElement('span');n.className='now';sv.append(n)}n.textContent=text;sv.querySelectorAll('[data-retry],[data-login]').forEach(x=>x.remove());
if(retry==='login')sv.append(login());else if(retry)sv.append(again())}
function hush(sv){if(!sv.hasAttribute('data-state'))return;sv.removeAttribute('data-sig');sv.removeAttribute('data-state');sv.classList.remove('unsaved');sv.querySelectorAll('.now,[data-retry],[data-login]').forEach(x=>x.remove())}
function pend(p,x,cls){const nt=p.querySelector('.nt'),id=x.body.get('tap');if(!nt||!id)return;let li=null;
nt.querySelectorAll('li[data-tap]').forEach(l=>{if(l.getAttribute('data-tap')===id)li=l});
if(!li){let ul=nt.querySelector('ul');if(!ul){ul=document.createElement('ul');nt.insertBefore(ul,nt.querySelector('form'))}
li=document.createElement('li');li.setAttribute('data-tap',id);li.textContent=String(x.body.get(x.t)||'');ul.prepend(li)}li.className=cls}
function tellPage(){const offp=x=>own(x)&&!(seen(x.part)&&ofHunt(x,on(x.part))),w=later.filter(offp).length+(stuck?Q.filter(offp).length:0),t=offWords(),out=stuck&&expired,sig=w+'|'+(out?1:0)+'|'+t;
let n=on('pend');if(!w&&!t){if(n)n.remove();return}if(n&&n.getAttribute('data-sig')===sig)return;
if(!n){n=document.createElement('p');n.id='pend';n.className='pend';(document.querySelector('main')||document.body).prepend(n)}
n.setAttribute('data-sig',sig);n.textContent='';const line=(text,b)=>{const s=document.createElement('span');s.textContent=text+' ';s.append(b);n.append(s)};
if(w)line(count(w,'change','changes')+' not saved yet'+(out?': you are logged out.':''),out?login():again());
if(t){const b=document.createElement('button');b.type='button';b.className='link';b.setAttribute('data-ok','');b.textContent='OK';line(t+'.',b)}}
function paint(){document.querySelectorAll('.wait,.unsent').forEach(x=>x.classList.remove('wait','unsent'));const a=all();
document.querySelectorAll('form[data-wait]').forEach(f=>{if(!a.some(x=>x.k.a===f.getAttribute('action'))){delete f.dataset.wait;typed(f).forEach(x=>{x.readOnly=false})}});
document.querySelectorAll('[data-part][id]').forEach(p=>{if(doors[p.id])return doors[p.id].paint();const mine=Q.filter(x=>x.part===p.id&&own(x)&&ofHunt(x,p)),held=later.filter(x=>x.part===p.id&&own(x)&&ofHunt(x,p));
if(mine.length&&!stuck)p.setAttribute('aria-busy','true');else p.removeAttribute('aria-busy');
mine.forEach(x=>{const el=x.add?null:find(p,x.k);if(el&&el.tagName==='BUTTON')el.classList.add(stuck?'unsent':'wait');if(x.add)pend(p,x,stuck?'unsent':'wait')});
held.forEach(x=>{const el=x.add?null:find(p,x.k);if(el&&el.tagName==='BUTTON')el.classList.add('unsent');if(x.add)pend(p,x,'unsent')});
if(!mine.length)delete since[p.id];
const fail=(stuck?mine.length:0)+held.length,t=told[p.id]?words(told[p.id]):'',sv=p.querySelector('.sv');
if(sv){if(fail&&stuck&&expired)say(sv,'bad',count(fail,'change','changes')+' not saved: you are logged out.','login');
else if(fail)say(sv,'bad',stuck&&sv.getAttribute('data-unsaved')||count(fail,'change','changes')+' not saved'+(stuck?': no connection':' yet'),1);
else if(t)say(sv,'bad',t);
else if(mine.length&&Date.now()-since[p.id]>=1000&&!sv.dataset.say)say(sv,'saving','Saving…');else if(!mine.length&&Date.now()-(saved[p.id]||0)<2000&&!sv.dataset.say)say(sv,'saved','Saved');else hush(sv);
const fold=p.querySelector('p.unsaved');if(fold)fold.remove();return}
let n=p.querySelector('p.unsaved');if(!fail){if(n)n.remove();return}
if(!n){n=document.createElement('p');n.className='unsaved';n.append('Not saved');n.append(again())}
const it=stuck&&mine.length?mine[0]:held[0],at=find(p,it.k),f=at&&(at.closest('form')||at)||p.lastElementChild;if(f&&f.nextElementSibling!==n)f.after(n)});tellPage()}
function shown(t,from){const n=t.form&&t.form.querySelector('.draftnote');if(!n)return;n.hidden=false;const x=n.querySelector('[data-from]');if(x)x.remove();
if(from){const s=document.createElement('span');s.setAttribute('data-from','');s.textContent='You wrote it when version '+from.m+' was in force; version '+from.n+' has been saved since.';n.insertBefore(s,n.querySelector('button'))}}
function restore(root){root.querySelectorAll('textarea[data-draft]').forEach(t=>{const k=t.dataset.draft,PT=Pt(t);let v=ls(PT+'draft:'+k),from=null;
if(!v){const m=/^(.*:v)([0-9]+)$/.exec(k);let best=0;if(m){try{for(let i=0;i<localStorage.length;i++){const q=localStorage.key(i),r=q.indexOf(PT+'draft:'+m[1])===0?q.slice(PT.length+6+m[1].length):'',n=Number(r);
if(r&&String(n)===r&&n>best&&n<Number(m[2]))best=n}}catch(e){}}
if(best){v=ls(PT+'draft:'+m[1]+best);from={m:best,n:Number(m[2]),k:m[1]+best}}}
if(!v||v===t.value&&v===t.defaultValue)return;
if(all().some(x=>x.add===k&&x.body.get(x.t)===v)){ls(PT+'draft:'+k,null);return}
t.value=v;t._restored=1;t._from=from?from.k:'';t._old=from;shown(t,from);if(t.form&&t.form.hasAttribute('data-dirty'))dirty(t.form)})}
function keeps(r){r.querySelectorAll('a[data-keep]').forEach(a=>a.setAttribute('role','button'))}
function seeq(q){q.scrollIntoView({block:q.offsetHeight>innerHeight*.75?'start':'nearest'})}
function ask(f){const q=on(f.dataset.ask);if(!q)return;q.hidden=false;keeps(q);speak('');const s=q.querySelector('[tabindex="-1"]')||q;s.focus({preventScroll:true});seeq(q)}
function settle(id){if(!all().some(x=>x.part===id))Object.keys(prev).forEach(k=>{if(k.indexOf(id+'|')===0){delete prev[k];delete kept[k]}})}
function unnamed(it){const s=it.sets;if(s&&prev[s]===it.body.get('tap')){if(kept[s])prev[s]=kept[s];else delete prev[s]}}
function twin(nu,t){const f=t.form;if(!f)return null;for(const g of nu.querySelectorAll('form'))if(g.getAttribute('action')===f.getAttribute('action')){const x=g.elements[t.name];if(x&&x.tagName===t.tagName)return x}return null}
function fits(o,n,t,t2){let a=t,b=t2;while(a!==o&&b!==n){if(!a||!b||a.tagName!==b.tagName)return false;a=a.parentNode;b=b.parentNode}return a===o&&b===n}
function graft(o,n,t,t2){for(const a of Array.from(o.attributes))if(!n.hasAttribute(a.name))o.removeAttribute(a.name);
for(const a of Array.from(n.attributes))if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value);
if(o===t)return;let oc=t,nc=t2;while(oc.parentNode!==o)oc=oc.parentNode;while(nc.parentNode!==n)nc=nc.parentNode;
while(o.firstChild!==oc)o.firstChild.remove();while(o.lastChild!==oc)o.lastChild.remove();
while(n.firstChild!==nc)o.insertBefore(n.firstChild,oc);while(nc.nextSibling)o.appendChild(nc.nextSibling);graft(oc,nc,t,t2)}
function ctl(f,b){const l=f.querySelector('input[name=listing]');return f.getAttribute('action')+'|'+(b&&b.name?b.name+'='+b.value:'')+'|'+(l?l.value:'')}
function placed(sec){return Array.prototype.map.call(sec.querySelectorAll('form[data-once] button'),x=>{const q=x.getBoundingClientRect();return {k:ctl(x.form,x),x:q.left,y:q.top,w:q.width,h:q.height}})}
function stood(r,f,b){if(scrollX!==r.sx||scrollY!==r.sy)return true;const q=b.getBoundingClientRect(),x=q.left+q.width/2,y=q.top+q.height/2;return r.was.some(e=>e.k===ctl(f,b)&&x>=e.x&&x<=e.x+e.w&&y>=e.y&&y<=e.y+e.h)}
// Nothing is drawn anew under a finger that is down: a tap begun on the old button ends on it, and the page follows after.
let down=0,held=0;const up=()=>{down=0;if(held){held=0;setTimeout(()=>{if(!busy&&!Q.length&&!stuck)swap()},60)}};
addEventListener('pointerdown',()=>{down=1},true);addEventListener('pointerup',up,true);addEventListener('pointercancel',up,true);addEventListener('blur',up);
function swap(){if(down){held=1;return}const ae=document.activeElement;for(const id of Object.keys(got)){const nu=got[id],h=nu.dataset.home,was=nu.dataset.was;
const old=on(id)||(was&&h?on(id.slice(0,id.length-h.length)+was):null);
if(!old){delete got[id];settle(id);continue}if(later.some(x=>x.part===old.id))continue;delete got[id];settle(old.id);settle(id);redrawn[id]=redrawn[old.id]={at:Date.now(),was:placed(old)};
const k=near[id]||near[old.id],a0=find(old,k),y0=a0?a0.getBoundingClientRect().top:0;
const fk=old.contains(ae)&&ae.form&&!field(ae)?key(ae.form,ae.tagName==='BUTTON'?ae:null):null,fi=fk||!old.contains(ae)?-1:Array.prototype.indexOf.call(old.querySelectorAll('summary,a[href]'),ae);
const open=Array.prototype.map.call(old.querySelectorAll('details'),d=>d.open);
const asked=old.querySelector('.ask:not([hidden])'),aid=asked?asked.id:'',lost=!ae||ae===document.body||old.contains(ae);
const tq=a0&&a0.closest&&a0.closest('.ask')?old.querySelector('form.ans button[aria-pressed="true"]'):null,tv=tq?tq.dataset.v:'';
const fs=Array.prototype.filter.call(old.querySelectorAll('textarea,input[type=text]'),t=>t===ae||unsent(t)),t=fs.indexOf(ae)>=0?ae:fs[0],t2=t?twin(nu,t):null;
fs.forEach(x=>{const y=x!==t&&twin(nu,x);if(y&&unsent(x))y.value=x.value});
const b1=!t&&a0&&a0.tagName==='BUTTON'?find(nu,k):null,kb=!!b1&&b1.tagName==='BUTTON'&&fits(old,nu,a0,b1);
let cur=nu;if(t&&t2&&fits(old,nu,t,t2)){const his=!(t._sent!==undefined&&t.value===t._sent),dv=t2.defaultValue,v=t2.value;
graft(old,nu,t,t2);t.defaultValue=dv;if(!his&&t.value!==v)t.value=v;delete t._sent;t.readOnly=false;cur=old;if(t._restored&&his)shown(t,t._old)}
else if(kb){graft(old,nu,a0,b1);if(a0.innerHTML!==b1.innerHTML)a0.innerHTML=b1.innerHTML;cur=old}
else{if(t&&t2&&unsent(t))t2.value=t.value;old.replaceWith(nu);if(t&&t2&&t===ae){t2.focus({preventScroll:true});try{t2.setSelectionRange(t.selectionStart,t.selectionEnd)}catch(e){}}}
cur.querySelectorAll('details').forEach((d,i)=>{if(open[i])d.open=true});cur.querySelectorAll('form[data-dirty]').forEach(dirty);keeps(cur);
const a1=find(cur,k);if(a0&&a1){const dy=a1.getBoundingClientRect().top-y0;if(Math.abs(dy)>1)scrollBy(0,dy)}
const fe=fk?find(cur,fk):cur.querySelectorAll('summary,a[href]')[fi];if(fe&&fe.focus)fe.focus({preventScroll:true});
else if(k&&lost&&!kb&&!cur.contains(document.activeElement)){const l=cur.querySelector('form.ans button[aria-pressed="true"]')||(tv?cur.querySelector('form.ans button[data-v="'+tv+'"]'):null),v0=cur.matches('section.v')?cur:cur.querySelector('section.v'),v=v0&&(v0.querySelector(':scope>h2.for')||v0);if(l||v)(l||v).focus({preventScroll:true})}
if(aid){const q=on(aid);if(q&&cur.contains(q)){q.hidden=false;keeps(q);(q.querySelector('[tabindex="-1"]')||q).focus({preventScroll:true});seeq(q)}}
const sp=spoke[id]||spoke[old.id];delete spoke[id];delete spoke[old.id];if(sp){const sv=cur.querySelector('.sv[data-say]');speak(sp==='stale'?sv&&sv.dataset.say||'Not saved: it had changed while the page was open.':sp==='say'&&sv?sv.dataset.say:'Saved')}
cur.dispatchEvent(new Event('swapped',{bubbles:true}));redrawn[id].sx=scrollX;redrawn[id].sy=scrollY;
try{sessionStorage.removeItem('re:'+location.pathname)}catch(e){}}}
function forget(){Object.keys(got).forEach(k=>{delete got[k]});Object.keys(near).forEach(k=>{delete near[k]})}
function keep(h){const t=document.createElement('template');t.innerHTML=h;let fit=0;t.content.querySelectorAll('[data-part][id]').forEach(n=>{
const hm=n.dataset.home,w=n.dataset.was,o=on(n.id)||(w&&hm?on(n.id.slice(0,n.id.length-hm.length)+w):null);if(o)fit=1;
if(o&&(o.getAttribute('data-hunt')||'')!==(n.getAttribute('data-hunt')||''))return;got[n.id]=n});return fit}
function done(it){const i=Q.indexOf(it);if(i>=0)Q.splice(i,1)}
function aside(it){for(let i=0;i<Q.length;)if(Q[i].part===it.part)later.push(Q.splice(i,1)[0]);else i++}
function tell(it,stale,why){const me=own(it);if(!me||!seen(it.part)||!ofHunt(it,on(it.part))){off.push({h:me?it.h||'':'',s:stale?1:0,w:stale?'':why});ls(P+'off',JSON.stringify(off));if(stale)speak('A change'+(me&&it.h?' on '+it.h:'')+' was not saved: it had changed while the page was open.');return}
const t=told[it.part]=told[it.part]||{stale:0,no:[]};if(stale)t.stale++;else t.no.push(why)}
function free(it){const f=formOf(it);if(f){delete f.dataset.wait;typed(f).forEach(x=>{delete x._sent;x.readOnly=false})}return f}
function refused(it,why){const other=!!it.body.get('person')&&it.body.get('person')!==ME;done(it);unnamed(it);const tp=it.body.get('tap'),af=it.body.get('after');[...Q,...later].forEach(x=>{if(x.body.get('after')===tp){if(af)x.body.set('after',af);else x.body.delete('after')}});const w=String(why||'').slice(0,160);tell(it,0,w);speak(w);const f=free(it);if(other)return;const v=it.add?it.body.get(it.t):null;
if(typeof v==='string'&&v){const ta=f&&f.querySelector('textarea'),k=it.add==='1'?'':it.add;
if(ta){ta.value=ta.value?ta.value+'\\n'+v:v;if(k)ls(Pof(it)+'draft:'+k,ta.value)}else if(k){const d=ls(Pof(it)+'draft:'+k);ls(Pof(it)+'draft:'+k,d&&d!==v?d+'\\n'+v:v)}}}
function fresh(it){const u=it.url.split('?')[0].split('/'),b=it.body.get('back'),own=u[3]==='sides'?'/sides':'';if(u[1]!=='p'||!u[2]||u.length<4)return;const c=new AbortController(),t=setTimeout(()=>c.abort(),${REDRAW_WAIT});
return fetch('/p/'+u[2]+own+(typeof b==='string'&&b?'?back='+encodeURIComponent(b):''),{headers:{'x-live':'1'},credentials:'same-origin',cache:'no-store',signal:c.signal})
.then(r=>r.ok&&r.headers.get('x-live')==='1'?r.text().then(keep):0).catch(()=>{}).then(()=>clearTimeout(t))}
// at: the number this very touch got on the site; none when it changed nothing. A site that does not say it yet has the home's own, which is this touch's when it is news and the reader's.
// What waits behind it says which words its own queue made (mine): on a slow net the first may seem to be said later than the second.
// back: it was taken back when it may have been there already. Then its Undo goes right behind it, before what was said since, and no page is told of the touch itself.
function given(it,status,data){const b=it.body,undo=b.get('do')==='undo',at=status!==200||undo||!data?0:data.kept!==undefined?data.kept:data.last&&!data.last.who&&data.at>Number(b.get('at'))?data.at:0;
if(at)all().forEach(x=>{if(x!==it&&x.part===it.part&&x.body.has('age'))x.body.set('mine',[x.body.get('mine'),at].filter(Boolean).join())});
if(at&&it.back){const body=new FormData();['of','hunt','person'].forEach(n=>{if(b.has(n))body.set(n,b.get(n))});[['do','undo'],['undo',at],['at',at],['tap',it.back]].forEach(e=>body.set(e[0],String(e[1])));done(it);Q.unshift({...it,body,back:''});return}
const x={tap:b.get('tap'),body:b,status,data,back:it.back},g=doors[it.part];if(!g&&!on(it.part)&&(status!==200||it.back))return it.back?done(it):refused(it,data&&data.not);
done(it);if(g)g.got(x);else if(on(it.part))(post[it.part]=post[it.part]||[]).push(x);else if(it.old&&sidesOf(it))late.push(sidesOf(it))}
document.addEventListener('door',e=>{const g=e.detail,id=g.part,mine=()=>all().filter(x=>x.part===id&&own(x)),going=x=>busy&&Q[0]===x,next=()=>{Q.push(...later.filter(x=>x.part===id));later=later.filter(x=>x.part!==id);stuck=0};doors[id]=g;
g.send=(url,f,h)=>{const body=new FormData(),tap=uid(),mh=document.querySelector('main[data-hunt]');f.forEach(x=>body.append(x[0],x[1]));body.set('tap',tap);body.set('age','0');if(mh&&!body.has('hunt'))body.set('hunt',mh.dataset.hunt);if(ME)body.set('person',ME);
next();Q.push({url,body,part:id,k:{a:url,j:0,n:'',v:'',i:-1},sig:'',d:[],said:1,sets:'',add:'',t:'',n:seq=Math.max(seq+1,Date.now()),h});keep2();pump();return tap};
g.wait=()=>mine().map(x=>({tap:x.body.get('tap'),body:x.body,back:x.back,how:later.indexOf(x)>=0?'late':stuck?(expired?'login':'net'):going(x)?'going':'next'}));
// Taken back: forgotten when it cannot have left the phone, nor will by another page that took it over (true); else its Undo follows it, under the name that wait() then gives.
g.drop=tap=>{const x=mine().find(y=>y.body.get('tap')===tap);if(!x)return false;const gone=x.old||x.went||going(x)||(ls('q:'+tab)||'').indexOf(tap)<0;if(gone){x.back=x.back||uid();next()}else{later=later.filter(y=>y!==x);done(x)}keep2();pump();return !gone};
const n=on(id)&&on(id).querySelector('p.unsaved');if(n)n.remove();if(on(id))on(id).removeAttribute('aria-busy');(post[id]||[]).splice(0).forEach(x=>g.got(x));paint()});
function reloadOnce(){const k='re:'+location.pathname;try{if(sessionStorage.getItem(k))return 0;sessionStorage.setItem(k,'1')}catch(e){return 0}location.reload();return 1}
function pump(){if(busy||stuck||!Q.length)return paint();busy=1;paint();const it=Q[0];if(navigator.onLine!==false)it.went=1;if(it.body.has('age'))it.body.set('age',String(Math.max(0,Date.now()-it.n)));const c=new AbortController(),t=setTimeout(()=>c.abort(),20000),s1=setTimeout(paint,1050);let lost=0;
fetch(it.url,{method:'POST',body:it.body,headers:{'x-live':'1'},credentials:'same-origin',redirect:'manual',cache:'no-store',signal:c.signal})
.then(r=>{if(r.type==='opaqueredirect'||(r.status>=300&&r.status<400)){if(!expired&&!doors[it.part])speak('Not saved: you are logged out.');expired=1;stuck=1;return}expired=0;
if((r.ok||r.status===409)&&(r.headers.get('content-type')||'').indexOf('application/json')===0)return r.json().then(d=>given(it,r.status,d));
if(r.ok&&r.headers.get('x-live')==='1')return r.text().then(h=>{const stale=r.headers.get('x-stale')==='1',fit=keep(h),hp=ofHunt(it,on(it.part)),PP=Pof(it);done(it);
if(stale){unnamed(it);if(seen(it.part)&&hp)spoke[it.part]='stale';else tell(it,1);free(it);const d=(it.d||[])[0],v=it.body.get(it.t);if(d&&typeof v==='string'&&!ls(PP+'draft:'+d))ls(PP+'draft:'+d,v)}
else{if(it.sets)kept[it.sets]=it.body.get('tap');(it.d||[]).forEach(d=>ls(PP+'draft:'+d,null));if(hp){spoke[it.part]=it.said?'say':'saved';if(!it.said&&!Q.some(x=>x.part===it.part)){saved[it.part]=Date.now();setTimeout(paint,2100)}else if(it.said)delete saved[it.part]}}
if(on(it.part)&&!fit)lost=1;if(it.old&&!on(it.part)&&sidesOf(it))late.push(sidesOf(it))});
if(r.status>=400&&r.status<500&&r.status!==408&&r.status!==429)return r.text().then(w=>w,()=>'').then(w=>{const g=own(it)&&doors[it.part];if(g){done(it);return g.got({tap:it.body.get('tap'),body:it.body,status:r.status,why:w,back:it.back})}if(it.back)return done(it);refused(it,w);return fresh(it)});
aside(it)})
.catch(()=>{if(it.old&&!on(it.part))aside(it);else{if(!stuck&&!doors[it.part]){const p=on(it.part),sv=p&&p.querySelector('.sv');speak(sv&&sv.dataset.unsaved||'Not saved: no connection.')}stuck=1}})
.then(()=>{clearTimeout(t);clearTimeout(s1);busy=0;keep2();if(lost&&reloadOnce())return;if(!Q.length&&!stuck){swap();late.splice(0).forEach(h=>document.dispatchEvent(new CustomEvent('late',{detail:h})))}pump()})}
function retry(){stuck=0;if(later.length){Q.push(...later);later=[]}pump()}
function back(){if(busy||Date.now()-(Number(M&&M.dataset.loaded)||Date.now())<1800000)return;const homes=[...new Set(Array.from(document.querySelectorAll('article[data-shows]'),a=>a.getAttribute('data-shows')))].filter(Boolean);if(!homes.length)return;if(M)M.dataset.loaded=String(Date.now());busy=1;paint();Promise.all(homes.map(h=>{const a=document.querySelector('article[data-shows="'+h+'"]'),b=a&&a.querySelector('input[name=back]');return fresh({url:'/p/'+encodeURIComponent(h)+'/back',body:new URLSearchParams(b&&b.value?{back:b.value}:{})})}))
.then(()=>{busy=0;if(!Q.length&&!stuck)swap();pump()})}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('button');if(!b)return;
if(b.hasAttribute('data-retry')){const u=b.closest('[data-part]'),w=u&&u.querySelector('.unsent');if(w)w.focus({preventScroll:true});retry();return}
if(b.hasAttribute('data-ok')){off=[];ls(P+'off',null);paint();return}
if(b.hasAttribute('data-discard')){const f=b.closest('form'),t=f&&f.querySelector('textarea[data-draft]');if(t){t.value=t.defaultValue;ls(Pt(t)+'draft:'+t.dataset.draft,null);if(t._from)ls(Pt(t)+'draft:'+t._from,null);
t._restored=0;t._from='';t._old=null;b.closest('.draftnote').hidden=true;if(f.hasAttribute('data-dirty'))dirty(f)}return}
if(b.form)last=b},true);
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[data-keep]');if(!a)return;e.preventDefault();const q=a.closest('.ask');if(!q)return;q.hidden=true;
const f=document.querySelector('form[data-ask="'+q.id+'"]')||q.previousElementSibling,l=f&&f.querySelector&&f.querySelector('button[aria-pressed="true"]');if(l)l.focus({preventScroll:true})});
document.addEventListener('keydown',e=>{const a=e.target;if(e.key===' '&&a&&a.matches&&a.matches('a[data-keep]')){e.preventDefault();a.click()}});
document.addEventListener('submit',e=>{const f=e.target,p=f.closest&&f.closest('[data-part][id]');if(!p||!f.matches('form[data-live]'))return;
e.preventDefault();if(f.dataset.wait)return;
const b=e.submitter||(last&&last.form===f?last:null),add=f.hasAttribute('data-add'),ta=f.querySelector('textarea');if(add&&(!ta||!ta.value.trim()))return;
if(f.dataset.ask&&b&&b.getAttribute('aria-pressed')==='true'){ask(f);return}
let body;try{body=new FormData(f,b)}catch(x){body=new FormData(f)}
if(b&&b.name&&body.getAll(b.name).indexOf(b.value)<0)body.append(b.name,b.value);
const sig=f.hasAttribute('data-once')?f.getAttribute('action')+'?'+Array.from(body).filter(([n])=>n!=='tap'&&n!=='home').map(([n,v])=>n+'='+v).join('&'):'';
if(sig){const o=once[p.id],now=Date.now(),r=redrawn[p.id];if(o&&o.sig===sig&&(now-o.at<${SAME_THUMB}||all().some(x=>x.part===p.id&&x.sig===sig)))return;
if(r&&now-r.at<${SAME_THUMB}&&b&&!stood(r,f,b))return;once[p.id]={at:now,sig}}
if(f.dataset.ask)f.removeAttribute('data-ask');const id=uid();body.set('tap',id);
const art=f.closest('[data-shows]');if(art)body.set('home',art.getAttribute('data-shows'));const mh=document.querySelector('main[data-hunt]');if(mh&&!body.has('hunt'))body.set('hunt',mh.dataset.hunt);if(ME)body.set('person',ME);const h1=(art||document).querySelector('h1'),h=h1?h1.textContent.trim().slice(0,80):'';
const sets=f.dataset.sets?p.id+'|'+f.dataset.sets+'|'+(body.get('hunt')||''):'';if(sets){if(prev[sets])body.set('after',prev[sets]);prev[sets]=id}
if(b&&f.hasAttribute('data-toggle')&&b.hasAttribute('data-v')){const bs=Array.from(f.querySelectorAll('button[data-v]')),i=bs.indexOf(b),on=b.getAttribute('aria-pressed')==='true',ch=f.hasAttribute('data-chain');
body.set(b.name,on?(b.dataset.off||'0'):b.dataset.v);
bs.forEach((x,j)=>{const pr=ch?(on?j<i:j<=i):(!on&&x===b);x.classList.toggle('on',pr);x.setAttribute('aria-pressed',pr?'true':'false');x.value=pr?(x.dataset.off||'0'):x.dataset.v})}
else if(b&&b.name)f.querySelectorAll('button').forEach(x=>{if(x.name===b.name){const on=x===b;x.classList.toggle('on',on);x.setAttribute('aria-pressed',on?'true':'false')}});
const d=[];f.querySelectorAll('textarea[data-draft]').forEach(x=>{d.push(x.dataset.draft);if(x._from)d.push(x._from)});
if(add){d.forEach(k=>ls(Pt(f)+'draft:'+k,null));ta.value='';ta._restored=0;ta._from='';ta._old=null;const dn=f.querySelector('.draftnote');if(dn)dn.hidden=true}
else if(typed(f).length){f.dataset.wait='1';typed(f).forEach(x=>{x.readOnly=true;x._sent=x.value})}
const k=key(f,b);near[p.id]=k;delete told[p.id];if(!since[p.id])since[p.id]=Date.now();
const back=later.filter(x=>x.part===p.id);later=later.filter(x=>x.part!==p.id);
Q.push(...back,{url:f.getAttribute('action'),body,part:p.id,k,sig,d:add?[]:d,said:f.hasAttribute('data-said'),sets,add:add?(ta.dataset.draft||'1'):'',t:ta?ta.name:'',n:seq=Math.max(seq+1,Date.now()),h});
stuck=0;keep2();pump()});
document.addEventListener('keydown',e=>{const t=e.target,f=t&&t.form;if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&f&&t.tagName==='TEXTAREA'&&f.hasAttribute('data-add')&&f.requestSubmit){e.preventDefault();f.requestSubmit()}});
document.addEventListener('input',e=>{const t=e.target;if(!t||!t.form)return;
if(t.dataset&&t.dataset.draft!==undefined){ls(Pt(t)+'draft:'+t.dataset.draft,t.value===t.defaultValue?null:t.value);if(t._from){ls(Pt(t)+'draft:'+t._from,null);t._from=''}}
if(t.form.hasAttribute('data-dirty'))dirty(t.form)});
document.addEventListener('change',e=>{const f=e.target&&e.target.form;if(f&&f.hasAttribute('data-dirty'))dirty(f)});
// Taps not saved: those of every earlier page load on this device, each sent once here (the
// server keeps a tap id once), in the order he made them; a tap after one of them on the same
// thing names it.
try{const had={},keys=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k==='q'||k.indexOf('q:')===0)keys.push(k)}
keys.forEach(k=>{let list=[];try{list=JSON.parse(ls(k)||'[]')}catch(e){}ls(k,null);
list.forEach(x=>{const t=(x.body.find(e=>e[0]==='tap')||[])[1];if(t&&had[t])return;had[t]=1;const body=new FormData();x.body.forEach(e=>body.append(e[0],e[1]));
Q.push({url:x.url,body,part:x.part,k:x.k,d:x.d||[],said:x.said,sets:x.sets||'',add:x.add||'',t:x.t||'',n:x.n||0,h:x.h||'',back:x.back||'',old:1})})});
Q.sort((a,b)=>a.n-b.n);Q.forEach(x=>{seq=Math.max(seq,x.n);if(x.sets)prev[x.sets]=x.body.get('tap')});keep2()}catch(e){}
restore(document);keeps(document);document.querySelectorAll('form[data-dirty]').forEach(dirty);tellPage();
if(Q.length){Q.forEach(x=>{since[x.part]=Date.now()});pump()}
addEventListener('online',retry);addEventListener('pageshow',e=>{if(e.persisted)back()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')back()});addEventListener('storage',e=>{if(e.key===P+'off'){off=offs(e.newValue);tellPage()}});const split=document.querySelector('.split'),wide=()=>matchMedia('(min-width:960px)').matches;
const lh=document.querySelector('.split>.list h1');let listTitle=lh?lh.textContent.trim():document.title,shownHref='';
document.addEventListener('shown',e=>{if(!e.detail&&shownHref)shownHref=location.pathname+location.search});
const lost=()=>null;
const other=r=>{const a=r&&r.querySelector('article[data-shows][data-hunt],[data-part][data-hunt]');return!!a&&a.getAttribute('data-hunt')!==(M&&M.getAttribute('data-hunt')||'')};
function show(href,push,row,again){const go=()=>{location.href=href};if(row)row.classList.add('wait');
fetch(href,{headers:{'x-live':'1'},credentials:'same-origin',cache:'no-store'}).then(r=>{if(!r.ok||r.headers.get('x-live')!=='1')throw new Error('page');return r.text().catch(lost)},lost).then(h=>{if(h===null)return;
const t=document.createElement('template');t.innerHTML=h;const d=t.content.querySelector('section.detail'),cur=split&&split.querySelector(':scope>.detail');if(!d||!cur||other(d))return go();
if(!document.body.classList.contains('detail-open'))listTitle=document.title;
document.dispatchEvent(new CustomEvent('leaving',{detail:href}));
if(push&&!wide()){history.replaceState(Object.assign({},history.state,{y:Math.round(scrollY)}),'');history.pushState({home:1},'',href)}else if(push)history.replaceState(history.state,'',href);
forget();cur.replaceWith(d);t.content.querySelectorAll('[data-part][id]').forEach(n=>{const o=on(n.id);if(o&&!d.contains(o))o.replaceWith(n)});shownHref=href;document.title=d.getAttribute('data-title')||listTitle;
d.querySelectorAll('[data-part][id]').forEach(p=>settle(p.id));restore(d);keeps(d);
split.querySelectorAll('.row').forEach(li=>{const a=li.querySelector(':scope>a'),on=!!a&&a.getAttribute('href')===href;li.classList.toggle('sel',on);li.classList.remove('picked');if(a){if(on)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')}});
document.body.classList.add('detail-open');if(!wide())scrollTo(0,0);document.dispatchEvent(new CustomEvent('shown',{detail:push&&!wide()}));if(again)document.dispatchEvent(new Event('homeback'));paint()}).catch(go).then(()=>{if(row)row.classList.remove('wait')})}
let lseq=0;const VIEW=['zoom','at','place','noise','flood'];const lister=()=>split?split.querySelector(':scope>.list'):document.querySelector('[data-relist]');
// The map tab may show the sun (map/sun-tab.ts), or have shown it when its filters were drawn: what a filter opens is as the map is now.
const sunny=href=>{const L=document.querySelector('.tm');if(!L)return href;const u=new URL(href,location.href),was=new URLSearchParams(location.search),on=L.classList.contains('insun');
['sun','look','room','lay','back'].forEach(x=>{const v=was.get(x);if(on&&v!==null&&x!=='back')u.searchParams.set(x,v);else u.searchParams.delete(x)});const t=was.get('tap');if(on&&t!==null)u.searchParams.set('tap',t);else u.searchParams.delete('tap');return u.pathname+u.search};
function relist(href,ctl){const L=lister();if(!L){location.href=href;return}const m=++lseq;href=sunny(href);
L.setAttribute('aria-busy','true');if(ctl&&ctl.classList)ctl.classList.add('wait');
fetch(href,{headers:{'x-live':split?'list':'map'},credentials:'same-origin',cache:'no-store'}).then(r=>{if(!r.ok||r.headers.get('x-live')!=='1')throw new Error('list');
return r.text().then(h=>[h,new URL(r.url||href,location.href)],lost)},lost).then(x=>{if(!x||m!==lseq)return;const h=x[0],u=x[1];
const t=document.createElement('template');t.innerHTML=h;const n=t.content.querySelector(split?'section.list':'[data-relist]');if(!n)throw new Error('list');if(other(n)){location.href=href;return}
const was=new URL(location.href),p=u.searchParams.get('p');if(p&&p===was.searchParams.get('p'))VIEW.forEach(x=>{const v=was.searchParams.get(x);if(v!==null)u.searchParams.set(x,v)});
if(!split){['zoom','at','best'].forEach(x=>{const v=was.searchParams.get(x);if(v!==null)u.searchParams.set(x,v);else u.searchParams.delete(x)})}
for(const a of Array.from(L.attributes))if(!n.hasAttribute(a.name))L.removeAttribute(a.name);for(const a of Array.from(n.attributes))L.setAttribute(a.name,a.value);
L.replaceChildren(...Array.from(n.childNodes));history.replaceState(history.state,'',u.pathname+u.search);
if(wide())L.scrollTop=0;else scrollTo(0,0);L.dispatchEvent(new Event('listed',{bubbles:true}));paint()})
.catch(()=>{if(m===lseq)location.href=href}).then(()=>{if(m===lseq){L.removeAttribute('aria-busy');if(ctl&&ctl.classList)ctl.classList.remove('wait')}})}
document.addEventListener('click',e=>{if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const L=lister();if(!L)return;
const back=split&&e.target.closest&&e.target.closest('.detail a.back');if(back&&history.state&&history.state.home){e.preventDefault();history.back();return}
const q=e.target.closest&&e.target.closest('a[href]');
if(q&&L.contains(q)&&!q.closest('.row,.ms')&&!q.classList.contains('back')&&!q.getAttribute('target')){let u=null;try{u=new URL(q.getAttribute('href'),location.href)}catch(x){}
if(u&&u.origin===location.origin&&u.pathname===location.pathname&&!(u.search===location.search&&u.hash)){e.preventDefault();const d=q.closest('details');if(d)d.removeAttribute('open');
if(u.search!==location.search)relist(u.pathname+u.search,q);return}}
if(!split)return;const a=e.target.closest&&e.target.closest('.row>a:not([data-page]),.find>a');if(!a||!split.contains(a))return;e.preventDefault();show(a.getAttribute('href'),true,a.closest('.row')||a)});
document.addEventListener('submit',e=>{const f=e.target,L=lister();if(e.defaultPrevented||!L||!f||!f.matches||!L.contains(f)||(f.getAttribute('method')||'get').toLowerCase()!=='get')return;
let u;try{u=new URL(f.getAttribute('action')||location.pathname,location.href)}catch(x){return}if(u.origin!==location.origin||u.pathname!==location.pathname)return;
e.preventDefault();let fd;try{fd=new FormData(f,e.submitter)}catch(x){fd=new FormData(f)}const d=f.closest('details');if(d)d.removeAttribute('open');
relist(u.pathname+'?'+new URLSearchParams(fd),e.submitter||f)});
const tasting=()=>document.body.dataset.tab==='taste'&&!!document.querySelector('main');
function next(href,init,ctl,plain){const M=document.querySelector('main'),H=M&&M.getAttribute('data-hunt');if(H&&M.hasAttribute('data-several'))try{const v=new URL(href,location.href);v.searchParams.set('c',H);href=v.pathname+v.search}catch(x){}if(ctl&&ctl.classList)ctl.classList.add('wait');M.setAttribute('aria-busy','true');
const free=()=>{if(ctl&&ctl.classList)ctl.classList.remove('wait');const f=ctl&&(ctl.form||ctl);if(f&&f.dataset)delete f.dataset.wait};
fetch(href,Object.assign({credentials:'same-origin',cache:'no-store'},init||{})).then(r=>{if(!r.ok)throw new Error('page');return r.text().then(h=>[h,new URL(r.url||href,location.href)],lost)},lost).then(x=>{if(!x){free();return}const h=x[0],u=x[1];
const d=new DOMParser().parseFromString(h,'text/html'),m=d.querySelector('main');if(!m||!d.body||d.body.dataset.tab!=='taste'||u.origin!==location.origin||u.pathname!=='/taste'||(m.getAttribute('data-hunt')||'')!==(M&&M.getAttribute('data-hunt')||''))throw new Error('page');
forget();M.replaceChildren(...Array.from(m.childNodes));document.title=d.title;document.body.className=d.body.className;
history.replaceState(history.state,'',u.pathname+u.search);scrollTo(0,0);M.querySelectorAll('[data-part][id]').forEach(p=>settle(p.id));restore(M);keeps(M);
document.dispatchEvent(new CustomEvent('shown',{detail:false}));M.dispatchEvent(new Event('listed',{bubbles:true}));paint()})
.catch(()=>{M.removeAttribute('aria-busy');if(ctl&&ctl.classList)ctl.classList.remove('wait');plain()}).then(()=>{M.removeAttribute('aria-busy')})}
document.addEventListener('click',e=>{if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||!tasting())return;
const a=e.target.closest&&e.target.closest('main a[href]');if(!a||a.getAttribute('target')||a.closest('[data-map]'))return;let u;try{u=new URL(a.getAttribute('href'),location.href)}catch(x){return}
if(u.origin!==location.origin||u.pathname!=='/taste'||u.hash||u.search===location.search||!Array.from(u.searchParams.keys()).every(k=>k==='skip'||k==='c'))return;
e.preventDefault();next(u.pathname+u.search,null,a,()=>{location.href=u.href})});
document.addEventListener('submit',e=>{const f=e.target;if(e.defaultPrevented||!f||!f.matches||!tasting()||f.hasAttribute('data-live')||(f.getAttribute('method')||'get').toLowerCase()!=='post')return;
const act=f.getAttribute('action')||'';if(!/^\\/(p\\/[A-Za-z0-9_-]+\\/react|taste\\/finish)$/.test(act))return;e.preventDefault();if(f.dataset.wait)return;f.dataset.wait='1';
const b=e.submitter||(last&&last.form===f?last:null);let body;try{body=new FormData(f,b)}catch(x){body=new FormData(f)}
if(b&&b.name&&body.getAll(b.name).indexOf(b.value)<0)body.append(b.name,b.value);const id=uid();body.set('tap',id);
next(act,{method:'POST',body},b||f,()=>{const put=(n,v)=>{const i=document.createElement('input');i.type='hidden';i.name=n;i.value=v;f.append(i)};put('tap',id);if(b&&b.name)put(b.name,b.value);f.submit()})});
addEventListener('popstate',e=>{const s=e.state;const here=location.pathname+location.search;if(s&&s.home){if(!(shownHref===here&&document.body.classList.contains('detail-open')))show(here,false,null,1);return}
if(split&&document.body.classList.contains('detail-open')&&!wide()&&!new URLSearchParams(location.search).has('p')){document.body.classList.remove('detail-open');document.title=listTitle;scrollTo(0,s&&s.y||0);document.dispatchEvent(new Event('listback'));paint()}});})();`;

// His answers kept in reach. A home's page ends with a compact bar
// holding the same two answers (.ansbar, pages/property.ts). It shows only while the inline
// answers are out of view: under the tab bar, or scrolled away above; it goes as soon as they are
// back. Coming in or leaving at the top, it waits while any of them shows; at the bottom it comes
// as soon as the tab bar covers any of them. Watched with an IntersectionObserver, the tab bar
// left out of the screen. A tap on the bar is the very tap on the inline answer (click()): one
// form, one state, saved in place by LIVE as any answer. It shows what the inline answers show,
// lit, on its way or not saved, as they change and when a save draws them again (a
// MutationObserver). When it goes while it has the focus, the focus moves to the same answer
// inline. A page that holds no home and opens none in place runs none of it. Without script, or
// without these observers, the bar never shows.
// For someone in two or more hunts, the bar says whose, and as text grows the
// floating chrome gives way in three stages, so it never takes more than a quarter of the screen: body.bar-one,
// the bar one button, "Answer for Mom & Dad", which takes focus to the inline answers; body.no-stick, the
// panel's h2 stops sticking; body.no-bar, no bar, and the inline answers get their own "For Mom & Dad". Each
// stage is judged by its full size: the bar as that stage draws it (measured unseen while it is hidden, as it
// is while the inline answers show), the sticking h2 and the tab bar, against a quarter of a probe 100svh
// tall, which Safari's toolbars don't move as innerHeight does. Measured as the page loads and from a
// ResizeObserver, which sees a change of text size too, where no resize comes. It only steps down, until the
// next load, so the stages never flip as the toolbars come and go. A control a stage hides gives its focus
// to its inline twin; scroll-padding keeps a focused control from under the h2 and the bar (WCAG 2.4.11).
export const BAR = `(()=>{if(!window.IntersectionObserver||!window.MutationObserver||!document.querySelector('.ansbar,.split'))return;let io=null,seen=null,box=null,cut=0;
const form=b=>{const a=b&&b.closest('article.d');return a&&a.querySelector('form.ans')};
const twin=(f,x)=>f&&x&&x.dataset&&x.dataset.v?f.querySelector('button[data-v="'+x.dataset.v+'"]'):null;
const measure=()=>{const t=document.querySelector('nav.tabs');return t&&getComputedStyle(t).position==='fixed'?Math.round(t.getBoundingClientRect().height):0};
function sync(){document.querySelectorAll('.ansbar').forEach(b=>{const f=form(b);b.querySelectorAll('button[data-v]').forEach(x=>{const y=twin(f,x);if(!y)return;
const on=y.getAttribute('aria-pressed')==='true'?'true':'false';if(x.getAttribute('aria-pressed')!==on)x.setAttribute('aria-pressed',on);
x.classList.toggle('on',on==='true');x.classList.toggle('wait',y.classList.contains('wait'));x.classList.toggle('unsent',y.classList.contains('unsent'))})})}
const head=f=>{const v=f&&f.closest('section.v');return v&&(v.querySelector(':scope>h2.for')||v)};
function show(b,on){if(b.hidden!==on)return;if(!on&&b.contains(document.activeElement)){const f=form(b),y=twin(f,document.activeElement)||(f&&f.querySelector('button[aria-pressed="true"]'))||head(f);if(y)y.focus({preventScroll:true})}b.hidden=!on}
function watch(again){const b=document.querySelector('.ansbar'),f=form(b);if(!again&&f===seen&&b===box)return;if(io){io.disconnect();io=null}seen=f;box=b;if(!b||!f)return;
io=new IntersectionObserver(es=>{const e=es[es.length-1],r=e.rootBounds,k=e.intersectionRatio;show(b,!(k>=.98||(k>0&&r&&e.boundingClientRect.top<r.top)))},
{rootMargin:'0px 0px -'+cut+'px 0px',threshold:[0,.98,1]});io.observe(f)}
document.addEventListener('click',e=>{const x=e.target.closest&&e.target.closest('.ansbar button[data-v]'),y=x&&twin(form(x),x);if(!y)return;e.preventDefault();y.click()});
new MutationObserver(rs=>{if(box&&rs.every(r=>box.contains(r.target)))return;watch();sync()}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-pressed','class']});
addEventListener('resize',()=>{const c=measure();if(c!==cut){cut=c;watch(1)}});cut=measure();watch();sync()})();
(()=>{if(!document.querySelector('main[data-several]')||!window.ResizeObserver)return;const STAGES=['bar-one','no-stick','no-bar'];
const B=document.body,R=document.documentElement;let at=0,ro=null;
const probe=document.createElement('div');probe.setAttribute('aria-hidden','true');probe.style.cssText='position:fixed;top:0;left:0;width:1px;height:100vh;height:100svh;visibility:hidden;pointer-events:none';B.append(probe);
const form=b=>{const a=b&&b.closest('article.d');return a&&a.querySelector('form.ans')};
const twin=(f,x)=>f&&x&&x.dataset&&x.dataset.v?f.querySelector('button[data-v="'+x.dataset.v+'"]'):null;
const tall=e=>e&&e.getClientRects().length?e.getBoundingClientRect().height:0;
const tabs=()=>{const t=document.querySelector('nav.tabs');return t&&getComputedStyle(t).position==='fixed'?tall(t):0};
const barOf=b=>{if(!b)return 0;if(!b.hidden)return tall(b);b.style.visibility='hidden';b.hidden=false;const x=tall(b);b.hidden=true;b.style.visibility='';return x};
function chrome(s){const h=document.querySelector('section.v>h2.for');return{top:s>=2?0:tall(h),bottom:(s>=3?0:barOf(document.querySelector('.ansbar')))+tabs()}}
function step(){const q=tall(probe)/4;if(!q)return;let c=chrome(at);while(at<3&&c.top+c.bottom>q){const a=document.activeElement;B.classList.add(STAGES[at]);at++;
if(a&&a.closest&&a.closest('.ansbar')&&!a.getClientRects().length){const f=form(a),y=twin(form(a),a)||(f&&(f.querySelector('button[aria-pressed="true"]')||f.querySelector('button[data-v]')));if(y)y.focus({preventScroll:true})}c=chrome(at)}
R.style.scrollPaddingTop=c.top?Math.ceil(c.top)+'px':'';R.style.scrollPaddingBottom=c.bottom?Math.ceil(c.bottom)+'px':''}
function watch(){if(ro)ro.disconnect();ro=new ResizeObserver(step);['form.ans','h2.for','nav.tabs','.ansbar'].forEach(q=>{const e=document.querySelector(q);if(e)ro.observe(e)})}
document.addEventListener('click',e=>{const o=e.target.closest&&e.target.closest('.ansbar [data-one]'),f=o&&form(o),y=f&&(f.querySelector('button[aria-pressed="true"]')||f.querySelector('button[data-v]'));
if(y)y.focus()});
document.addEventListener('swapped',watch);addEventListener('load',step);watch();step()})();`;

// The one voice of a signed-in page: #said, the first thing in <main>, empty from
// load and the only live region on any page. Every script speaks through it, by the event "say":
// emptied, then set 150 ms later, so the same words twice are said twice. What it says: a tap's
// receipt (the redrawn status line's data-say, for a form whose answer the line says, data-said), or
// Saved; a refusal; no connection; logged out; and the pages' own (Same home?, the search's map,
// Notifications). Never "Saving…".
const SAY = `(()=>{let t=0;document.addEventListener('say',e=>{const s=document.getElementById('said');if(!s||!s.classList.contains('vh'))return;clearTimeout(t);s.textContent='';const w=String(e.detail||'');if(w)t=setTimeout(()=>{s.textContent=w},150)})})();`;
const SAID = '<p class="vh" role="status" id="said"></p>';

// A push's own link to a home says so (?via=push, push.ts), for his open of it (store.ts
// unreadMarks). Said once: the address loses it before anything else reads it (TRAIL), so a
// reload or the way back is no push.
const VIA = `(()=>{try{const u=new URL(location.href),out=['via','switched'].filter(x=>u.searchParams.has(x));if(!out.length)return;out.forEach(x=>u.searchParams.delete(x));history.replaceState(history.state,'',u.pathname+u.search+u.hash)}catch(e){}})();`;

// What he has read, on a phone, with Mail's dot. A swipe to the right on a
// row of a list with dots (.rows[data-read]) marks it read, or unread when it is read, as in Mail. A
// row of several homes at one address is unread while any of them is, and a swipe marks each of
// them, one mark a home, as it marks a row of one: past
// SWIPE_GO px it is done when he lets go, short of it the row goes back. Touch alone, never a
// mouse. Never from the first SWIPE_EDGE px of the screen, where the system's own way back is;
// never upward or downward: a move that starts more up or down than right is the page's scroll,
// and the rows let the browser scroll them (touch-action: pan-y, lib/style.ts), so nothing here
// ever holds a scroll back; and never the row's link: a click right after a swipe is eaten. The
// dot changes at once; the mark goes as a tap of his (a form, data-live), through LIVE's queue,
// and its answer redraws the dot, the reason, the counts. Mark all read sends the moment the
// list was drawn ([data-drawn]), not the moment its heading was drawn again.
export const SWIPE_EDGE = 24;
export const SWIPE_GO = 90;
// Share: shown where the phone can share or copy, the home opened in place
// over a list too. A tap opens the share sheet with the home's words and its bare link; with no sheet,
// the link is copied, and #said says so.
const SHARE = `(()=>{if(!(navigator.share||navigator.clipboard))return;const show=()=>document.querySelectorAll('button[data-share][hidden]').forEach(b=>{b.hidden=false});show();
new MutationObserver(show).observe(document.body,{childList:true,subtree:true});
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('button[data-share]');if(!b)return;const url=new URL(b.dataset.url,location.href).href;
if(navigator.share)navigator.share({text:b.dataset.share,url}).catch(()=>{});else navigator.clipboard.writeText(url).then(()=>document.dispatchEvent(new CustomEvent('say',{detail:'Link copied'})),()=>{})})})();`;
// Copy: shown where the phone can copy, it copies the command beside it, and #said
// says so. Hidden on a page without script, which can't copy.
/** What a page names with autofocus, focused as it opens: the line a Save says (pages/search.ts), the heading of a
 *  suggestion for a place (pages/guidance.ts). A browser that honours autofocus on any element has done it already;
 *  Safari, and a page opened without the window's focus, don't. */
/** The part of a browser's Storage (localStorage) that clearDrafts uses: the Worker's types have no DOM. */
export interface DraftStorage { readonly length: number; key(index: number): string | null; removeItem(key: string): void }
/** Removes every draft of The search (map/editor.ts, `search-draft:<person>:<hunt>`) that isn't `person`'s, and every one
 *  on a page with no person: sign-in, and after logging out. A shared phone keeps no one's places for the next person. And
 *  what the pages before it left on a device: the numbers page's drafts and the map's own. Storage that
 *  refuses is left as it is. Run by its own source, on every page. */
export function clearDrafts(storage: DraftStorage, person: string | null): void {
  try {
    const gone: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k === null) continue;
      if (k.indexOf('numbers-draft:') === 0 || /:pcmap:draft$/.test(k) || (k.indexOf('search-draft:') === 0 && (person === null || k.split(':')[1] !== person))) gone.push(k);
    }
    gone.forEach((k) => storage.removeItem(k));
  } catch {
    return;
  }
}
/** The clearing, as every page's script runs it: for the person `main[data-person]` names, the drafts of anyone else; on a
 *  page for someone signed out (`main[data-out]`), every one; on a page that names no reader, a Not found, none (else a stale
 *  link would wipe the owner's own draft). */
export const CLEAR_DRAFTS = `(()=>{var __name=function(f){return f};try{const m=document.querySelector('main');if(!m)return;const p=m.dataset.person;
if(p||m.hasAttribute('data-out'))(${lean(String(clearDrafts))})(localStorage,p||null)}catch(e){}})();`;
export const AUTOFOCUS = `(()=>{const a=document.querySelector('[autofocus]');if(a&&document.activeElement!==a)a.focus()})();`;
const COPY = `(()=>{if(!navigator.clipboard)return;document.querySelectorAll('button[data-copy][hidden]').forEach(b=>{b.hidden=false});
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('button[data-copy]'),c=b&&b.parentElement.querySelector('code');
if(c)navigator.clipboard.writeText(c.textContent).then(()=>document.dispatchEvent(new CustomEvent('say',{detail:'Copied'})),()=>{})})})();`;
// OK on the welcome (pages/welcome.ts), and on a rename's card
// (pages/hunt-settings.ts), each a form[data-seen]: posted in the background to its own address, the card
// goes, and the h1 of the part it was in (Today's, Settings', or the home's) takes focus. The post names
// the person the page was drawn for (SCRIPT's own submit listener, which runs first), so a shared device
// puts nothing away for anyone else: it follows SCRIPT in the page.
export const WELCOME = `(()=>{document.addEventListener('submit',e=>{const f=e.target;if(e.defaultPrevented||!f||!f.matches||!f.matches('form[data-seen]'))return;e.preventDefault();
fetch(f.getAttribute('action'),{method:'POST',body:new FormData(f),headers:{'x-live':'1'},credentials:'same-origin',cache:'no-store'}).catch(()=>{});
const c=f.closest('.hello'),s=c&&c.parentElement.closest('section,article,main'),h=s&&s.querySelector('h1');if(c)c.remove();if(h){h.tabIndex=-1;h.focus()}})})();`;

// Pushes in Settings (pages/pushes.ts), a switch per house hunt. A tap flips its switch, and what the
// next tap asks for, at once, as a home's taps do; its posts go one at a time in the order of the taps, with x-live.
// A 204 says nothing more: the switch has said its own state (each message once), so nothing around it is
// marked busy, which may hold that word back from a screen reader (a home's taps speak through #said,
// outside their busy section). A refusal, a failure, or no answer in 20 seconds (as LIVE gives up) flips it back to what the site holds, drops
// the taps queued behind it on that switch, and says why through #said: a refusal (a 4xx but 408 and 429, as LIVE reads
// them) in the site's words, anything else in its own, with what stays. The switch is never disabled, and focus stays on it.
export const PUSHES = `(()=>{const g=document.getElementById('pushes');if(!g)return;const Q=[],known=new Map();let going=false;
const say=t=>document.dispatchEvent(new CustomEvent('say',{detail:t}));
const show=(it,v)=>{it.b.setAttribute('aria-checked',v?'true':'false');it.i.value=v?'0':'1'};
function next(){if(going)return;const it=Q.shift();if(!it)return;going=true;const c=new AbortController(),t=setTimeout(()=>c.abort(),20000);
fetch(it.f.getAttribute('action'),{method:'POST',body:it.body,headers:{'x-live':'1'},credentials:'same-origin',cache:'no-store',redirect:'manual',signal:c.signal})
.then(r=>{if(r.type==='opaqueredirect'||(r.status>=300&&r.status<400))throw new Error('You are logged out. Log in again, then try once more.');if(r.ok)return;
if(r.status<400||r.status>=500||r.status===408||r.status===429)throw 0;return r.text().then(w=>w,()=>'').then(w=>{throw new Error(w||'Not saved.')})})
.then(()=>{known.set(it.f,it.want)},e=>{const v=known.get(it.f);show(it,v);for(let k=Q.length-1;k>=0;k--)if(Q[k].f===it.f)Q.splice(k,1);
const n=(it.b.querySelector('.txt')||it.b).textContent.trim(),w=e===0?'Not saved.':e instanceof TypeError||e&&e.name==='AbortError'?'Not saved: no connection.':'';
say(w?w+' Pushes for '+n+' stay '+(v?'on':'off')+'.':String(e.message).slice(0,160))})
.finally(()=>{clearTimeout(t);going=false;next()})}
g.addEventListener('submit',e=>{const f=e.target;if(e.defaultPrevented||!f||!f.matches||!f.matches('form'))return;
const b=f.querySelector('[role=switch]'),i=f.querySelector('input[name=on]');if(!b||!i)return;e.preventDefault();
if(!known.has(f))known.set(f,b.getAttribute('aria-checked')==='true');
const it={f,b,i,want:i.value==='1',body:new FormData(f)};show(it,it.want);Q.push(it);next()})})();`;

// Log out, on Settings: with script, this device's notifications go first, as Turn off does on the
// notifications page (its subscription forgotten by the site and dropped by the browser), then the sign-out, so the next
// person on a shared iPad reads nothing of the last one's hunts. Three seconds at most, then it signs out whatever came
// back; the off is sent keepalive, so the sign-out's page does not cut it. A tap while it goes is held, and once the
// sign-out is sent Log out works again, should the browser show this page once more. Without script, or without push in
// the browser, it signs out alone.
export const SIGN_OUT = `(()=>{document.addEventListener('submit',e=>{const f=e.target;if(e.defaultPrevented||!f||!f.getAttribute||f.getAttribute('action')!=='/logout')return;
if(f.dataset.going){e.preventDefault();return}if(!('serviceWorker' in navigator)||!('PushManager' in window))return;e.preventDefault();f.dataset.going='1';
let done=0;const go=()=>{if(done)return;done=1;delete f.dataset.going;f.submit()},t=setTimeout(go,3000);
navigator.serviceWorker.getRegistration().then(r=>r?r.pushManager.getSubscription():null).then(s=>{if(!s)return;
return Promise.all([fetch('/notifications/off',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({endpoint:s.endpoint}),credentials:'same-origin',cache:'no-store',keepalive:true}).catch(()=>{}),s.unsubscribe().catch(()=>{})])})
.catch(()=>{}).then(()=>{clearTimeout(t);go()})})})();`;

// After a switch: the page says where it switched right after its h1, which
// takes focus once the page has loaded, so a screen reader starts at the hunt it now shows.
// Each app and each tab keeps its own hunt, for
// someone in two or more hunts alone: without main[data-several] it returns on its first line, and a
// page for one hunt runs none of it. What it keeps, by person, so that two people on one device never
// share it: sessionStorage hunt:<person>, the tab's hunt (in the Home Screen app, the app's); fix:<person>,
// the hunt a list was drawn again for; switched:<person>, the tab's last switch (ASK_SWITCH, below).
// - A list follows the tab's hunt, which only a switch changes. A list drawn for another hunt
//   (Back past a switch, a typed address, a link naming another) is drawn again for the tab's, once:
//   when the tab's hunt is no longer theirs the server draws another, whose address names fix, and the
//   tab takes that one. Then the list writes its hunt into its address (c), so a reload, a restored tab
//   and a tab opened from it keep it.
// - A list tab in front sets what new tabs open on: the cookie, as it loads, comes back from
//   the cache, or comes to the front. No other page writes it.
// - The tab bar's links follow the tab's hunt; a click on any other link to a list adds it when the link
//   names none (a panel's links name the panel's hunt).
// - A home's own page writes its panel's hunt (main's data-hunt) into its address when that names none,
//   or names another: a hunt they aren't in, which the page was not drawn for. In place, and it tells TRAIL the step's address: a reload, Back and a link copied from it
//   open the same panel, and name no hunt but it. It never writes the cookie: a home's page sets no hunt
//   for new tabs.
// - What the page fetches for itself names the page's hunt when it names none: HINT, below.
// - A switch says where it was made (POST /switch's where), and the tab keeps its new hunt and its words.
//
// HINT: what the page fetches for itself (a GET of a list or its parts, or of a home: show, relist, fresh
// and the 30-minute redraw, the filter sheet's count, the Map's rows, card and towns, /search/facts) names
// the page's hunt when it names none. Its own part, first in the page's script, because the filter sheet
// asks for its count as the page loads (SCRIPT's bind), before TABS would run (Safari).
export const HINT = `(()=>{const M=document.querySelector('main[data-several]'),F=window.fetch,mine=M&&/^h_[a-z0-9]{10}$/.test(M.dataset.hunt||'')?M.dataset.hunt:'';if(!M||!F||!mine)return;
const LIST=/${LISTS.source}/,HOME=/^\\/p\\/[A-Za-z0-9_-]{1,64}$/;
window.fetch=function(r,o){if(typeof r==='string'&&(!o||!o.method||/^get$/i.test(o.method)))try{const u=new URL(r,location.href);
if(u.origin===location.origin&&(LIST.test(u.pathname)||HOME.test(u.pathname))&&!u.searchParams.has('c')){u.searchParams.set('c',mine);r=u.pathname+u.search+u.hash}}catch(e){}return F.call(this,r,o)}})();`;
export const TABS = `(()=>{const M=document.querySelector('main[data-several]'),me=M&&M.dataset.person;if(!M||!me)return;
const ss=(k,v)=>{try{if(v===undefined)return sessionStorage.getItem(k);if(v===null)sessionStorage.removeItem(k);else sessionStorage.setItem(k,v);return 1}catch(e){return null}};
const ID=/^h_[a-z0-9]{10}$/,LIST=/${LISTS.source}/,mine=ID.test(M.dataset.hunt||'')?M.dataset.hunt:'',listed=M.hasAttribute('data-list');
const tab=()=>{const h=ss('hunt:'+me);return h&&ID.test(h)?h:''};
const jar=h=>{if(h)try{document.cookie='__Host-house_hunt='+h+'; Path=/; Max-Age=34560000; SameSite=Lax; Secure'}catch(e){}};
function follow(){if(!listed||!mine)return;const t=tab(),u=new URL(location.href),c=u.searchParams.get('c'),fix=ss('fix:'+me);
if(t&&t!==mine){if(!(fix&&c===fix)){ss('fix:'+me,t);u.searchParams.set('c',t);location.replace(u.pathname+u.search+u.hash);return}ss('hunt:'+me,mine)}
else if(!t)ss('hunt:'+me,mine);ss('fix:'+me,null);
const h=tab();if(c!==h){u.searchParams.set('c',h);try{history.replaceState(history.state,'',u.pathname+u.search+u.hash)}catch(e){}}jar(h)}
follow();addEventListener('pageshow',e=>{if(e.persisted)follow()});
if(mine&&/^\\/p\\/[A-Za-z0-9_-]+$/.test(location.pathname)){const u=new URL(location.href);if(u.searchParams.get('c')!==mine){u.searchParams.set('c',mine);
try{history.replaceState(history.state,'',u.pathname+u.search+u.hash);document.dispatchEvent(new CustomEvent('shown',{detail:false}))}catch(e){}}}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&listed)jar(tab())});
const at=(a,force)=>{const h=tab();if(!h)return;let u;try{u=new URL(a.getAttribute('href'),location.href)}catch(e){return}
if(u.origin!==location.origin||!LIST.test(u.pathname)||!force&&u.searchParams.has('c'))return;u.searchParams.set('c',h);a.setAttribute('href',u.pathname+u.search+u.hash)};
const nav=document.querySelector('nav.tabs');if(nav)nav.querySelectorAll('a[data-tab]').forEach(a=>at(a,1));
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(a)at(a,!!a.closest('nav.tabs'))},true);
document.addEventListener('submit',e=>{const f=e.target;if(!f||!f.matches||!f.matches('form[action="/switch"]'))return;
let w=f.querySelector('input[name=where]');if(!w){w=document.createElement('input');w.type='hidden';w.name='where';f.append(w)}
w.value=navigator.standalone===true?'ios':matchMedia('(display-mode: standalone)').matches&&/Android/.test(navigator.userAgent)?'android':'tab';
const x=f.querySelector('input[name=hunt]'),to=x?x.value:'';if(!ID.test(to))return;
ss('switched:'+me,JSON.stringify({at:Date.now(),from:tab()||mine,to,toName:f.dataset.name||'',toFor:f.dataset.for||'',said:f.dataset.said||''}));ss('hunt:'+me,to)},true)})();`;
// ASK_SWITCH: the one check. A tap in a home's panel, on a page
// this tab first loaded (TRAIL's t0, kept with its history entry, the device's clock) before its last switch
// (TABS's switched:<person>, the device's clock too), for the hunt it switched from, asks first, in place, as
// the question about a lit answer does: one group, its question taking focus, the live region left empty. It listens in the
// capture phase and stops the tap there, since LIVE ignores defaultPrevented: LIVE never lights or sends it.
// "Yes" makes the page current (t0, after a reload too) and sends the tap as it was, focus back on it; "See
// this home for Mom & Dad" opens the hunt chosen in this page's place, focus on its panel's h2 (STRIP's flag).
// Words are text, never markup. Never asks on a page drawn after the switch, nor in a tab that never switched.
export const ASK_SWITCH = `(()=>{const M=document.querySelector('main[data-several][data-homes]'),me=M&&M.dataset.person,ID=/^h_[a-z0-9]{10}$/;if(!M||!me)return;
const rec=()=>{try{const s=JSON.parse(sessionStorage.getItem('switched:'+me)||'null');return s&&typeof s.at==='number'&&ID.test(s.to||'')?s:null}catch(e){return null}};
const stale=s=>{const st=history.state||{};return typeof st.t0==='number'&&st.t0<s.at&&M.dataset.hunt===s.from};
const bare=n=>{const i=n.lastIndexOf(', for ');return i<0?n:n.slice(0,i)};
document.addEventListener('submit',e=>{const f=e.target;if(!f||!f.matches||!f.matches('form[data-live]')||!f.closest('section.v'))return;
const s=rec();if(!s||!stale(s))return;e.preventDefault();e.stopImmediatePropagation();
const b=e.submitter&&e.submitter.form===f?e.submitter:f.querySelector('button:not([type=button])'),n=bare(((b&&(b.getAttribute('aria-label')||b.textContent))||'').trim()),homes=M.dataset.homes,lit=b&&b.getAttribute('aria-pressed');
const what=lit==='false'?'Save “'+n+'” for '+homes+'?':lit==='true'?'Take back “'+n+'” for '+homes+'?':n+', for '+homes+'?';
const two=!!document.querySelector('form.switch[action="/switch"]'),said=two&&s.said?'You tapped “'+s.said+'” after this page opened. ':'You switched to '+(s.toFor==='you'?'yours':s.toName||'another house hunt')+' after this page opened. ';
const old=document.getElementById('switch-ask');if(old)old.remove();
const q=document.createElement('div'),p=document.createElement('p'),yes=document.createElement('button'),go=document.createElement('button'),two2=document.createElement('div');
q.className='ask';q.id='switch-ask';q.setAttribute('role','group');q.setAttribute('aria-labelledby','switch-ask-q');p.id='switch-ask-q';p.tabIndex=-1;p.textContent=said+what;
yes.type='button';yes.className='btn';yes.textContent='Yes, for '+homes;go.type='button';go.className='btn line';go.textContent='See this home for '+(s.toFor||s.toName||'that house hunt');
two2.className='two';two2.append(yes,go);q.append(p,two2);f.after(q);p.focus();
yes.addEventListener('click',()=>{try{history.replaceState(Object.assign({},history.state,{t0:Date.now()}),'')}catch(x){}q.remove();
if(b&&b.form===f)b.click();else if(f.requestSubmit)f.requestSubmit();else f.submit();if(b)b.focus({preventScroll:true})});
go.addEventListener('click',()=>{const href=location.pathname+'?c='+encodeURIComponent(s.to);try{sessionStorage.setItem('strip:focus',JSON.stringify({href,at:Date.now()}))}catch(x){}location.replace(href)})},true)})();`;
// STRIP: a line of a home's strip toward another hunt changes this page only:
// it keeps strip:focus, {href, at}, in the tab's sessionStorage, and replaces this history step with that
// hunt's page of the home. After load, the page at that address, within 10 seconds, puts focus on its
// panel's h2. Every page drops the flag as it reads it, so a replace that failed never moves focus
// on a later home. Without script the line is a plain link.
export const STRIP = `(()=>{const K='strip:focus';let s=null;try{s=JSON.parse(sessionStorage.getItem(K)||'null');sessionStorage.removeItem(K)}catch(e){}
if(s&&typeof s.href==='string'&&typeof s.at==='number'&&Date.now()-s.at<10000&&location.pathname+location.search===s.href)addEventListener('load',()=>{const h=document.querySelector('section.v>h2.for');if(h)h.focus()});
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[data-strip]');if(!a||e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const href=a.getAttribute('href');
try{sessionStorage.setItem(K,JSON.stringify({href,at:Date.now()}))}catch(x){}e.preventDefault();location.replace(href)})})();`;
const SWITCHED = `addEventListener('load',()=>{const s=document.querySelector('p.switched'),h=s&&s.previousElementSibling;if(h&&h.matches('h1'))h.focus()});`;

const SWIPE = `(()=>{document.addEventListener('submit',e=>{const f=e.target;if(f&&f.matches&&f.matches('form[data-through]')){const l=document.querySelector('[data-drawn]'),t=f.querySelector('input[name=through]');if(l&&t)t.value=l.getAttribute('data-drawn')}},true);
if(!('ontouchstart' in window)||!document.querySelector('.rows[data-read],.split>.list'))return;
let s=null,eat=0;const MAIL='${icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>', 22).replace(/'/g, "\\'")}';
const bare=()=>{const u=new URL(location.href);u.searchParams.delete('p');return u.pathname+u.search};
function mark(li){const rms=[...li.querySelectorAll(':scope>.rm[id]')];if(!rms.length)return;const read=rms.some(rm=>rm.querySelector('.udot'));
for(const rm of rms){const dot=rm.querySelector('.udot'),id=rm.id.slice(3);
if(read){if(dot)dot.remove()}else if(!dot){const d=document.createElement('i');d.className='udot';d.setAttribute('role','img');d.setAttribute('aria-label','Unread');rm.prepend(d)}
rm.querySelectorAll('form').forEach(f=>f.remove());const f=document.createElement('form');f.method='post';f.action='/p/'+encodeURIComponent(id)+'/read';f.setAttribute('data-live','');f.hidden=true;
const put=(n,v)=>{const i=document.createElement('input');i.type='hidden';i.name=n;i.value=v;f.append(i)};put('to',read?'read':'unread');put('back',bare());put('home',id);const h=rm.closest('[data-hunt]');if(h)put('hunt',h.getAttribute('data-hunt'));rm.append(f);
if(f.requestSubmit)f.requestSubmit();else{f.submit();return}}}
function end(go){if(!s)return;const x=s;s=null;if(!x.on)return;eat=Date.now();x.li.classList.remove('drag');x.a.style.transform='';
setTimeout(()=>{x.act.remove();x.li.classList.remove('swiping')},260);if(go&&x.dx>${SWIPE_GO})mark(x.li)}
document.addEventListener('touchstart',e=>{s=null;if(e.touches.length!==1)return;const a=e.target.closest&&e.target.closest('.rows[data-read] .row>a');if(!a)return;
const t=e.touches[0];if(t.clientX<${SWIPE_EDGE})return;s={a,li:a.parentNode,x:t.clientX,y:t.clientY,axis:0,dx:0,on:0,act:null}},{passive:true});
document.addEventListener('touchmove',e=>{if(!s)return;if(e.touches.length!==1){end(0);return}const t=e.touches[0],mx=t.clientX-s.x,my=t.clientY-s.y;
if(!s.axis){if(Math.abs(mx)<8&&Math.abs(my)<8)return;if(mx<=Math.abs(my)){s=null;return}s.axis=1}
if(!s.on){s.on=1;const u=!!s.li.querySelector(':scope>.rm .udot'),act=document.createElement('div');act.className='swact';act.setAttribute('aria-hidden','true');
act.innerHTML=MAIL+'<span>'+(u?'Read':'Unread')+'</span>';s.li.prepend(act);s.act=act;s.li.classList.add('drag','swiping')}
s.dx=Math.max(0,Math.min(mx,240));s.a.style.transform='translateX('+s.dx+'px)';s.act.classList.toggle('full',s.dx>${SWIPE_GO})},{passive:true});
document.addEventListener('touchend',()=>end(1),{passive:true});document.addEventListener('touchcancel',()=>end(0),{passive:true});
document.addEventListener('click',e=>{if(Date.now()-eat<500&&e.target.closest&&e.target.closest('.rows[data-read] .row')){e.preventDefault();e.stopImmediatePropagation()}},true);})();`;

/** `script` and `css`: a page's own code and styles (the search's map), added to the one script
 *  and the one stylesheet, so a page still runs one script, by its nonce. `hunt`: the hunt the page
 *  is drawn for, when it has no rail to say so; drawn on <main>, where its script reads it for every
 *  tap (a live one beside its home, and a post the browser sends itself), so each write names it. */
export interface PageOptions { active?: string; bodyClass?: string; rail?: Rail; script?: string; css?: string; hunt?: string; person?: string;
  /** A page for a reader signed out, the sign-in pages, where logging out lands: main[data-out], on which every page's
   *  script clears every draft kept on the device (CLEAR_DRAFTS). A page that names no reader, a Not found, clears none. */
  out?: boolean;
  /** More for the head, made here: a home's link preview (signin.ts previewPage). */
  head?: string;
  /** A list (shown.ts listPage): main[data-list], which the page's script reads. */
  list?: boolean;
  /** Its reader is in two or more hunts: main[data-several], without which the script's parts for
   *  several hunts run nothing. Without it, as the rail says (Rail.many). */
  several?: boolean;
  /** The hunt's short name, which ends the title for someone in two or more hunts: "Today · Mom & Dad"
   *  (pages/switch.ts huntName). */
  huntName?: string;
  /** Whose homes a home's panel saves to, "your homes" or "Mom & Dad’s homes" (crew.ts homesOf), on a home's own
   *  page for someone in two or more hunts: main's data-homes, which the one check's words take (ASK_SWITCH). */
  homes?: string }

/** The shell every page is poured into. `title` is escaped here; `body` is already HTML. */
/** What a page may load and run: its own one script (named by a fresh nonce), its own styles,
 *  pictures over https, requests and forms to this site only, and the service worker of this site
 *  alone (lib/sw.ts), which shows its pushes. Every string a page shows
 *  comes from somewhere else (an estate agent's ad, a portal's name) and goes through esc();
 *  this is the second lock, for the day one of them does not. */
function policy(nonce: string): string {
  return ["default-src 'none'", `script-src 'nonce-${nonce}'`, "style-src 'unsafe-inline'", "img-src 'self' https: data:",
    "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"].join('; ');
}

export function page(title: string, body: string, status = 200, nav = true, opts: PageOptions = {}): Response {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  // A page of Settings' lights the Settings tab on a phone, Admin's too.
  const inSettings = [...SETTINGS, ...ADMIN].some(([key]) => key === opts.active);
  const tab = (key: string) => opts.active === key || (key === 'settings' && inSettings);
  const rail = opts.rail;
  // Admin's rows are the owner's (index.ts): they need a rail that says its reader is the owner, so a page with
  // none, a Not found's, draws none of them (Rail.owner, set from who is signed in: pages/settings.ts railState).
  const owner = rail?.owner === true;
  const hunt = opts.hunt ?? rail?.hunt;
  const person = opts.person ?? rail?.person;
  const several = opts.several ?? rail?.many ?? false;
  const state: Record<string, string> = rail ? { health: rail.health ?? '', guidance: rail.guidance, search: rail.search, taste: rail.taste, same: rail.same ?? '' } : {};
  const row = ([key, href, label]: [string, string, string]) => `<a href="${href}${HUNTS_OWN.has(key) && rail?.shown ? `?c=${esc(rail.shown)}` : ''}"${opts.active === key ? ' class="on" aria-current="page"' : ''} data-tab="${key}">${key === 'taste' ? `Teach it ${esc(rail?.whose ?? 'your')} taste` : label}${
    key === 'same' ? railSame(state[key] ?? '')
      : state[key] ? `<small${key === 'health' && rail?.bad ? ' class="bad"' : key === 'guidance' ? ' class="sug"' : ''}>${esc(state[key])}</small>` : ''}</a>`;
  // The foot ends with Settings itself, for everyone: on a computer the tab bar's Settings is hidden, and Account,
  // Your house hunts and the rest are reached from there. It has no data-tab, so the script never lights it with the
  // tab (TABS' light()): lit by the server on Settings alone, as one link of each viewport is.
  const links = nav ? `<nav class="tabs" aria-label="Sections"><span class="brand">house</span>${rail?.several ?? ''}${NAV.map(([key, href, label, paths]) =>
    `<a href="${href}"${tab(key) ? ' class="on" aria-current="page"' : ''} data-tab="${key}">${icon(paths)}<span>${label}</span>${key === 'home' ? tabCount(rail?.unread ?? 0, rail?.shown) : ''}</a>`).join('')}
<div class="foot">${SETTINGS.filter(([key]) => key !== 'notify' || rail?.notify).map(row).join('')}${
    owner ? `<p class="rl" id="rail-admin" aria-hidden="true">Admin</p><div role="group" aria-labelledby="rail-admin">${ADMIN.map(row).join('')}</div>` : ''}<a href="/settings${rail?.shown ? `?c=${esc(rail.shown)}` : ''}"${opts.active === 'settings' ? ' class="on" aria-current="page"' : ''}>Settings</a>
<form method="post" action="/logout"><button class="link">Log out</button></form></div></nav>` : '';
  const cls = [nav ? 'nav' : 'bare', opts.bodyClass ?? ''].filter(Boolean).join(' ');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="light dark"><meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0f1115" media="(prefers-color-scheme: dark)">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${APP}"><meta name="apple-mobile-web-app-status-bar-style" content="default">
${opts.head ?? ''}<title>${esc(opts.huntName ? `${title} · ${opts.huntName}` : title)}</title><style>${CSS}${PLACE_CSS}${SUN_CSS}${opts.css ?? ''}</style></head><body class="${cls}"${nav && opts.active ? ` data-tab="${esc(opts.active)}"` : ''}>${links}<main class="main"${hunt ? ` data-hunt="${esc(hunt)}"` : ''}${several && opts.list ? ' data-list' : ''}${several ? ' data-several' : ''}${opts.homes ? ` data-homes="${esc(opts.homes)}"` : ''}${person ? ` data-person="${esc(person)}" data-loaded="${Date.now()}"` : ''}${opts.out ? ' data-out' : ''}>${person ? SAID : ''}${body}</main>
<script nonce="${nonce}">${HINT}${SAY}${SCRIPT}${WELCOME}${PUSHES}${SIGN_OUT}${SWITCHED}${VIA}${TRAIL}${TABS}${STRIP}${ASK_SWITCH}${LIVE}${PLACE_SCRIPT}${LOADER}${BAR}${SWIPE}${SHARE}${COPY}${AUTOFOCUS}${CLEAR_DRAFTS}${opts.script ?? ''}</script></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy(nonce) } });
}

/** Said under a field when the page's script puts back text he typed there and did not save,
 *  with the way to drop it: under it, so the field he comes back to stands where he left it. */
export const DRAFTNOTE = '<p class="draftnote" hidden>Unsaved text from earlier, restored. <button type="button" class="link" data-discard>Discard</button></p>';

export function notFound(): Response {
  return page('Not found', '<div class="page"><h1 class="title">Not found</h1><p class="soft">Nothing lives at this address.</p></div>', 404);
}

/** The router's own answer for an address it does not know (index.ts): also a page's answer to
 *  someone it does not exist for (pages/hunts.ts), so the two can never be told apart. */
export function noSuchPage(): Response {
  return page('Not found', '<h1>Not found</h1>', 404);
}

/** 1298 → "1.298": the site's one style for a number, thousands with a dot (and a decimal with a
 *  comma: kmWords, lib/draw.ts). Every count he reads goes through it, money through euro(). */
export function count(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** What stands before a price: the site's homes are all in euros. Look puts another there for a home tried in a country with another money (bench/elsewhere.mjs). */
export const MONEY = { sign: '€ ' };
/** 495000 → "€ 495.000"; no price, or nothing a price can be (zero, negative, infinite) → "price unknown". */
export function euro(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0) return 'price unknown';
  return `${MONEY.sign}${count(n)}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function ago(at: number | null | undefined, now: number): string {
  if (at === null || at === undefined || !Number.isFinite(at)) return '';
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  if (minutes < 48 * 60) return `${plural(Math.round(minutes / 60), 'hour')} ago`;
  return `${plural(Math.round(minutes / 1440), 'day')} ago`;
}

const STAMP = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Brussels',
});
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Brussels' });

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Europe/Brussels' });
const DAYKEY = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Brussels' });
const DAYMONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Brussels' });

/** A day as he would say it after "since": "today", "yesterday", "Tuesday", "3 Nov". */
export function sinceDay(at: number, now: number): string {
  const days = Math.round((Date.parse(DAYKEY.format(new Date(now))) - Date.parse(DAYKEY.format(new Date(at)))) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return WEEKDAY.format(new Date(at));
  return DAYMONTH.format(new Date(at));
}

/** "14 Nov 2026, 10:05", Brussels time. */
export function stamp(at: number): string {
  return STAMP.format(new Date(at));
}

const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Brussels' });

/** "21:40", Brussels time. */
export function clock(at: number): string {
  return CLOCK.format(new Date(at));
}

/** "14 Nov". */
export function dayMonth(at: number): string {
  return DAYMONTH.format(new Date(at));
}

/** "14 Nov 2026". */
export function day(at: number): string {
  return DAY.format(new Date(at));
}

/** A relative time, with the date and time on hover and for assistive tech. */
export function when(at: number | null | undefined, now: number): string {
  if (at === null || at === undefined || !Number.isFinite(at)) return '';
  return `<time datetime="${new Date(at).toISOString()}" title="${esc(stamp(at))}">${esc(ago(at, now))}</time>`;
}

/** A value worth showing: not missing, not empty, and not a source's literal "None". */
export function present(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  const s = String(v).trim();
  return s !== '' && !/^(none|null|undefined|n\/a)$/i.test(s);
}

export const isHttps = (url: unknown): url is string => typeof url === 'string' && /^https:\/\//.test(url);

/** A photo on the portal's own server: a link, never a copy, and no referrer sent. Fetched
 *  when it comes near the screen; `lead`, the first photo on the first screen, fetched first. */
export function photo(url: unknown, lead = false): string {
  return isHttps(url)
    ? `<img src="${esc(url)}" referrerpolicy="no-referrer" ${lead ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'} decoding="async" alt="">` : '';
}

/** A link out to a source: no referrer, new tab. Anything that is not https is shown as text. */
export function outLink(url: unknown, label: string): string {
  return isHttps(url)
    ? `<a href="${esc(url)}" rel="noreferrer noopener" target="_blank">${esc(label)}</a>`
    : esc(label);
}

/** A portal's words for a street it does not give ("non communiquée"): no street to name
 *  a home by, nor one to tell two homes apart by. */
const NO_STREET = /^(?:non[\s-]*communiqu[ée]e?s?|niet[\s-]+(?:meegedeeld|medegedeeld|gekend|bekend))$/i;

/** The street as a portal wrote it, or "" when it names none: missing, empty, or a word for "not given". */
export function streetOf(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v).normalize('NFC').trim();
  return NO_STREET.test(s) ? '' : s;
}

/** "Modelstraat 12 bus 3", or "" when the street is not known. */
export function streetLine(p: { street?: unknown; number?: unknown; box?: unknown }): string {
  const has = (v: unknown) => v !== null && v !== undefined && v !== '';
  const street = streetOf(p.street);
  if (!street) return '';
  return [street, p.number, has(p.box) ? `bus ${p.box}` : ''].filter(has).join(' ');
}

/** "Modelstraat 12 bus 3, 2800 Mechelen", escaped; "Address unknown" when there is nothing. */
export function address(p: { street?: unknown; number?: unknown; box?: unknown; postcode?: unknown }): string {
  return esc([streetLine(p), place(p.postcode)].filter(Boolean).join(', ') || 'Address unknown');
}

// ---------------------------------------------------------------- words

/** "2801 Heffen"; a postcode we have no name for stays a number. Not escaped. */
export function place(postcode: unknown): string {
  if (postcode === null || postcode === undefined || postcode === '') return '';
  const town = townOf(String(postcode));
  return town ? `${postcode} ${town}` : String(postcode);
}

export const TIER_LABEL: Record<string, string> = { opportunity: 'Opportunity', maybe: 'Maybe', no: 'No', none: 'Not judged' };
export const STATUS_LABEL: Record<string, string> = { for_sale: 'For sale', under_option: 'Under option', gone: 'Gone' };
export const MINE_LABEL: Record<string, string> = { none: 'No status', watching: 'Watching', visiting: 'Visiting', offer: 'Offer made', passed: 'Passed' };
export { SOURCE_LABEL } from './sources.ts';
export const TYPE_LABEL: Record<string, string> = { house: 'House', apartment: 'Apartment' };

/** A label from a table, or the raw value made readable ("no_alert_mail" → "No alert mail"). Escaped. */
export function label(table: Record<string, string>, value: unknown): string {
  if (value === null || value === undefined) return '';
  const v = String(value);
  if (table[v]) return esc(table[v]);
  const words = v.replace(/_/g, ' ');
  return esc(words.charAt(0).toUpperCase() + words.slice(1));
}

/** One change to a home, in a sentence (pages/history-lines.test.ts has them all). An event is one ad's (house/load.py): where the
 *  home stands as its other ads have it (`aside`, lib/history.ts), the sentence is the ad's. `known`: the home had history before it, so
 *  a `new` event is a further ad and not the home's first; an ad parted from another home (`parted`) was on the market before. */
export function change(e: Pick<EventRow, 'kind' | 'old' | 'new' | 'aside' | 'stood' | 'parted'>, known: boolean): string {
  switch (e.kind) {
    case 'price': {
      // Only a positive number is a price: an empty or zero side is said as not known, never as € 0.
      const n = (v: string | null) => { const x = Number(v); return v !== null && v !== '' && Number.isFinite(x) && x > 0 ? x : null; };
      const [was, is] = [n(e.old), n(e.new)];
      if (is === null) return e.aside ? 'One of its ads changed its price' : 'Price changed';
      if (was === null) return `${e.aside ? 'One of its ads now asks' : 'Price now'} ${euro(is)}`;
      return `${e.aside ? 'One of its ads is' : 'Price'} ${is < was ? 'down' : 'up'} from ${euro(was)} to ${euro(is)}`;
    }
    case 'status':
      // A second ad that says under option moves nothing, but it says the home still is, which the first may never have said here.
      if (e.aside) return e.new === 'for_sale' ? 'One of its ads is for sale again' : e.new === 'under_option' ? 'Still under option: another of its ads says so' : `One of its ads says ${label(STATUS_LABEL, e.new).toLowerCase()}`;
      // What it was: how the home stood, by all of its ads; what its ad said where none offered it.
      return `Now ${label(STATUS_LABEL, e.new).toLowerCase() || 'changed'}, was ${label(STATUS_LABEL, e.stood === 2 ? 'under_option' : e.stood === 1 ? 'for_sale' : e.old).toLowerCase() || 'unknown'}`;
    case 'new': return e.parted ? 'Split off from another home' : known ? 'Another ad of this home found' : 'New on the market';
    case 'gone': return e.new !== 'others' ? 'Taken off a portal' : e.aside ? 'One of its ads is gone' : 'Off the market: its other ads are gone';
    case 'relisted': return e.aside ? 'One of its ads is back' : 'Back on the market';
    case 'description': return e.new === 'first' ? 'Description read for the first time' : 'Description rewritten';   // house/load.py FIRST
    case 'photos': return 'Photos changed';
    default: return label({}, e.kind);
  }
}
