// The search at work on the device: one draft of what it asks and of its places, drawn on
// the map (engine.ts) and on its three screens (search-kit.ts, the very markup the Worker draws), which this moves between
// in place. A change is made at once, with no network; the bar says what it does, with Discard and Save, and after a Save,
// Undo. Homes are counted here by the Worker's own function (lib/counts.ts), so a draft's places never leave the device
// before Save. One thing asks the site sooner: an address, when he picks Look up (seek).
//
// Each screen has its address, a step of history each, so Back, a reload and a shared window work as on any page; the
// site's own script keeps where each was scrolled (lib/html.ts TRAIL: 'leaving', 'shown' and 'homeback' are its events).
//
// The draft is kept on the device as changes until it is saved or discarded, and one from an earlier visit is laid on the
// search as it is now. A Save that finds the search changed since does the same and says so. Anyone who may not set the
// places gets none of their points, and this draws no ring, no dot and no count of where a limit runs.
//
// Plain browser JavaScript in a string (no backtick, no dollar-brace). What a person or a file named goes into the page
// through the kit's esc or as text, never as markup.

export const EDITOR = String.raw`
var ROOT = document.getElementById('srch'), MAIN = document.querySelector('main'), PANE = document.getElementById('pcmap');
var MAP = null, HOMES = null, MEMO = new Map(), CNT = null, FACTS = null, LAYER = 'search', HINTS = 0;
var D, SAVED, DRAFT, KN, SCR, OPEN = [], TOUCHED = {}, ADD = false, MINE = false, CITY = null, DID = null, BUSY = '', WAIT = null, OLD = '', PAIN = '', BLIND = false;
var TITLE = document.title.replace(/^.* · /, ''), LAST = null;
var SEEN_STEPS = [3, 10, 30], PRICE_STEPS = [2500, 3000, 3500, 4000], KM = WORLD / (2 * Math.PI * 6371);
var TOWN = {}, CITY_OF = {};
TOWNS.forEach(function (t) { TOWN[t[0]] = t[1]; CITY_OF[t[0]] = t[2]; });

function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }
function txt(s) { return document.createTextNode(s); }
function $(id) { return document.getElementById(id); }
function fold(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function uid() { try { return crypto.randomUUID(); } catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2, 12); } }
function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
// Said through the page's one live region (#said, lib/html.ts).
function say(t) { document.dispatchEvent(new CustomEvent('say', { detail: t })); }
function unproject(x, y) { return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))) / RAD, x / WORLD * 360 - 180]; }
function kmOf(a, b) { var h = Math.pow(Math.sin((b[0] - a[0]) * RAD / 2), 2) + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.pow(Math.sin((b[1] - a[1]) * RAD / 2), 2); return 2 * 6371 * Math.asin(Math.sqrt(h)); }
function cityAt(lat, lon) { var best = 0; CITIES.forEach(function (c, i) { if (kmOf([lat, lon], c.at) < kmOf([lat, lon], CITIES[best].at)) best = i; }); return best; }

// ---- what the kit asks of the site's towns, here from the shapes once they are in
var RING = {};
function feat(pc) { return MAP && MAP.data.byId[pc]; }
var K = KIT({
  town: function (pc) { return TOWN[pc] || (feat(pc) ? ownName(feat(pc)) : ''); },
  city: function (pc) { var i = CITY_OF[pc] || 0; return { key: CITIES[i].name.toLowerCase(), name: CITIES[i].name, at: i }; },
  // As the page was sent it for his search; for a postcode added since, from the map.
  ring: function (pc) {
    if (RING[pc]) return RING[pc];
    var out = [], f = feat(pc), flat = D.rings[pc];
    if (flat) for (var i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
    else if (f) { var big = f.rings.slice().sort(function (a, b) { return b.length - a.length; })[0]; out = big.map(function (p) { return unproject(p[0], p[1]); }); } else return out;
    return RING[pc] = out;
  },
  spot: function (lat, lon) {
    var known = D.spots[lat + ',' + lon];
    if (known) return known;
    if (!MAP) return 'A spot of yours';
    var p = project(lon, lat), best = null;
    for (var i = 0; i < MAP.data.feats.length; i++) {
      var f = MAP.data.feats[i], name = TOWN[f.id] || ownName(f);
      if (Math.abs(f.p.y - lat) < 1e-4 && Math.abs(f.p.x - lon) < 1e-4) return name;
      if (MAP.map.contains(f, p[0], p[1]) && (!best || f.area < best[1])) best = [name, f.area];
    }
    return best ? 'A spot in ' + best[0] : 'A spot of yours';
  },
  searched: function (pc) { return has(TOWN, pc); },
});
function here() { return DRAFT.places.filter(function (p) { return p.id === SCR.id; })[0] || null; }
/** The places whose limits the map draws here: the search's all, a place's own on its page, none on Where. */
function ringed() { var p = here(); return limited().filter(function (x) { return SCR.name === 'rest' || x === p; }); }
function limited() { return KN.owner ? DRAFT.places.filter(function (p) { return p.limitKm !== null && p.points.length; }) : []; }

// ---- the draft: counted, kept on the device, and said
function recount() {
  if (!HOMES) { CNT = null; return; }
  CNT = COUNT(HOMES, { search: SAVED, places: K.counted(SAVED) }, { search: DRAFT, places: K.counted(DRAFT) }, MEMO);
}
/** What the place on the screen does by itself, the other changes taken as made: the line under its slider and the dots on its
 *  map. The bar counts them all. */
var OWN = {};
function own() {
  var p = here();
  if (!CNT || !p) return CNT;
  if (OWN.all === CNT && OWN.id === p.id) return OWN.c;
  var base = K.without(SAVED, DRAFT, p.id);
  OWN = { all: CNT, id: p.id, c: K.none(K.change(SAVED, base)) ? CNT : COUNT(HOMES, { search: DRAFT, places: K.counted(base) }, { search: DRAFT, places: K.counted(DRAFT) }, MEMO) };
  return OWN.c;
}
/** Where the draft is kept: by the person and the hunt, and a suggestion he edits by itself. */
function store() { return 'search-draft:' + (MAIN.dataset.person || '') + ':' + (MAIN.dataset.hunt || '') + (D.from ? ':' + D.from : ''); }
// Taken off the device from outside this tab, as signing out does: a tab left open writes it back only once the site has
// answered it again as the same person (take).
var GONE = false;
window.addEventListener('storage', function (e) { if (e.key === null || (e.key === store() && e.newValue === null)) GONE = true; });
function keep() {
  if (GONE) return;
  try {
    var c = K.change(SAVED, DRAFT);
    if ((K.none(c) || (D.from && K.none(K.change(D.draft, DRAFT)))) && !WAIT) localStorage.removeItem(store()); else localStorage.setItem(store(), JSON.stringify({ v: 3, c: c, w: WAIT ? { tap: WAIT.tap, parts: WAIT.parts, placed: WAIT.placed } : undefined }));
  } catch (e) {}
}
function most() { return { codes: KN.most, places: KN.mostPlaces, points: KN.mostPoints }; }
function kept() {
  try {
    var v = JSON.parse(localStorage.getItem(store()) || 'null');
    if (v && v.v === 3 && v.c && Array.isArray(v.c.fresh)) { var r = K.onto(SAVED, v.c, most()); if (v.w && v.w.tap && Array.isArray(v.w.parts)) WAIT = v.w; OLD = r.lost ? 'From earlier, but for what no longer fits: ' : 'From earlier: '; return r.draft; }
  } catch (e) {}
  try { localStorage.removeItem(store()); } catch (e) {}
  return null;
}
/** After every change of the draft: counted, kept, the bar, the map, and the screen drawn anew (o.draw) or its numbers alone. */
function changed(o) {
  o = o || {};
  DID = null; OLD = ''; PAIN = '';
  recount(); keep();
  if (o.draw) body(); else numbers();
  bar();
  if (MAP) MAP.map.paint();
  var b = K.bar(SAVED, DRAFT, CNT, KN, Date.now(), SCR.name);
  if (o.say !== undefined) say(o.say); else say(b ? b.said : 'As it was saved.');
}

// ---- the bar: what the draft does, Discard and Save; after a Save, Undo
function bar() {
  var box = $('sbar'), t = $('bt'), q = $('bq'), s = $('bs'), bad = $('bad'), b = K.bar(SAVED, DRAFT, CNT, KN, Date.now(), SCR.name);
  // A Save whose answer was lost may have landed: until that is known nothing of the draft is judged against it.
  if (WAIT && b && b.no) b = { shown: 'Your last Save had no answer.', said: 'Your last Save had no answer.', no: false };
  var shown = BUSY ? BUSY : b ? (b.no ? '' : OLD) + b.shown : DID && !PAIN ? 'Saved.' : '', said = b && !BUSY ? (b.no ? '' : OLD) + b.said : shown;
  box.hidden = !shown && !PAIN;
  t.textContent = '';
  if (shown === said) t.textContent = shown; else { var x = el('span', '', shown); x.setAttribute('aria-hidden', 'true'); t.appendChild(x); t.appendChild(el('span', 'vh', said)); }
  box.classList.toggle('long', shown.length > 46);
  box.classList.toggle('one', !b && !BUSY);
  bad.textContent = PAIN; bad.hidden = !PAIN;
  q.textContent = b ? 'Discard' : 'Undo';
  q.hidden = !!BUSY || (!b && !(DID && DID.undo));
  s.hidden = !b && !BUSY;
  s.setAttribute('aria-disabled', BUSY || (b && b.no) ? 'true' : 'false');
  // Words that take more than two lines beside the buttons get a row of their own; and at the largest text sizes, where the
  // bar would take the screen, it waits at the page's foot.
  box.classList.remove('flat');
  if (!box.hidden && t.offsetHeight > parseFloat(getComputedStyle(t).lineHeight) * 2.4) box.classList.add('long');
  if (!box.hidden && box.offsetHeight > window.innerHeight * 0.3) box.classList.add('flat');
}
function pain(words, login) {
  PAIN = words; bar(); say(words);
  if (login) { var a = el('a', 'link', 'Log in'); a.target = '_blank'; a.rel = 'noopener'; a.href = '/login/?next=' + encodeURIComponent(location.pathname + location.search); $('bad').appendChild(txt(' ')); $('bad').appendChild(a); }
}

// ---- the screens, drawn by the kit; the focus stays where the hand was
function keyOf(e) {
  if (!e || !$('sb').contains(e)) return null;
  if (e.id) return '#' + CSS.escape(e.id);
  var k = ['data-all', 'data-go', 'data-drop'].filter(function (n) { return e.hasAttribute(n); })[0];
  if (!k && e.name && e.type !== 'text') return 'input[name="' + e.name + '"][value="' + e.value + '"]';
  return k ? '[' + k + '="' + e.getAttribute(k) + '"]' : e.name ? '[name="' + e.name + '"]' : null;
}
/** What Where lists: the postcodes saved, and those of this visit, so one taken out stays there to tick again. */
function listed() { return Object.assign({}, SAVED, { postcodes: SAVED.postcodes.concat(Object.keys(TOUCHED).filter(function (pc) { return SAVED.postcodes.indexOf(pc) < 0; })) }); }
function body() {
  var sb = $('sb'), key = keyOf(document.activeElement), a = document.activeElement, at = key && a.type === 'text' ? a.selectionStart : null, find = $('pf') ? $('pf').value : '', p = here();
  sb.innerHTML = SCR.name === 'rest' ? K.rest(SAVED, DRAFT, CNT, KN, Date.now()) : SCR.name === 'where' ? K.where(listed(), DRAFT, KN, OPEN) : p ? K.place(SAVED, DRAFT, p, own(), KN, ADD) : '';
  Array.prototype.forEach.call(sb.querySelectorAll('[data-some]'), function (x) { x.indeterminate = true; });
  layers(); values();
  if (BLIND) numbers();
  if ($('pf')) { combo(); $('pf').value = find; }
  var to = key && sb.querySelector(key);
  // The last of several taken out: the one before it.
  if (!to && key && key.indexOf('[data-drop') === 0) { var left = sb.querySelectorAll('[data-drop]'); to = left[left.length - 1]; }
  if (to) { to.focus({ preventScroll: true }); if (at !== null && to.setSelectionRange) try { to.setSelectionRange(at, at); } catch (e) {} }
  else if (key) { var h = document.querySelector('#sh h1'); if (h) h.focus({ preventScroll: true }); }
}
/** The numbers of a screen alone, while a hand is on one of its controls. */
var UNSEEN = 'The homes did not load, so none are counted here. Saving works.';
function numbers() {
  var p = here(), old = p && K.byId(SAVED, p.id);
  if ($('sum')) $('sum').innerHTML = CNT ? K.total(CNT) : BLIND ? UNSEEN : '';
  if ($('wsum')) $('wsum').textContent = K.whereWords(DRAFT, KN);
  if (!p || !$('lim')) return;
  $('lw').innerHTML = K.two(function (x) { return K.within(p.limitKm, x); });
  $('lwas').innerHTML = old && old.limitKm !== p.limitKm ? K.two(function (x) { return K.wasWords(old.limitKm, x); }) : '';
  $('fx').innerHTML = CNT ? K.effect(own()) : BLIND ? UNSEEN : '';
  $('lim').setAttribute('style', K.track(+$('lim').value));
  $('lim').setAttribute('aria-valuetext', K.within(p.limitKm, K.SAID));
}
function head() {
  var sh = $('sh'), p = here(), rest = SCR.name === 'rest';
  // A place is not named in the title, which a phone keeps in its history and its switcher.
  document.title = (rest ? '' : SCR.name === 'where' ? 'Where · ' : p && !K.fresh(p) ? 'A place · ' : 'New place · ') + TITLE;
  if (rest && D.head) { sh.innerHTML = D.head; return; }
  sh.innerHTML = '<a class="back' + (rest ? ' phone' : '') + '" ' + (rest ? '' : 'data-to="rest" ') + 'href="' + (rest ? D.back : '/search' + KN.tag) + '">' + BACK + (rest ? (D.back === '/hunts' ? 'House hunts and people' : 'Settings') : 'The search') + '</a><h1 class="title" tabindex="-1">'
    + (rest ? D.title : SCR.name === 'where' ? 'Where' : K.esc(p && p.name.trim() || 'New place')) + '</h1>';
}
/** A screen's address; while a suggestion is edited, with its name, so a reload has it still. */
function pathOf(s) { return '/search' + (s.name === 'where' ? '/where' : s.name === 'place' ? '/place/' + (s.id.indexOf('new:') === 0 ? 'new' : s.id) : '') + KN.tag + (D.from ? (KN.tag ? '&' : '?') + 'from=' + encodeURIComponent(D.from) : ''); }
/** Moves to a screen: a step forward ('push'), the one history came back to ('pop'), or this one under another address ('swap'). */
function go(s, how, city) {
  var from = SCR, st = window.history.state || {};
  if (how === 'push') document.dispatchEvent(new CustomEvent('leaving', { detail: '' }));
  // A place he opened and gave nothing goes as he leaves it.
  var n = DRAFT.places.length;
  DRAFT.places = DRAFT.places.filter(function (p) { return p.id === s.id || K.given(p); });
  if (DRAFT.places.length !== n) { recount(); keep(); }
  SCR = s; TOUCHED = {}; SPOT = null; LOOK = null; MINE = false; CITY = city === undefined ? null : city; ADD = false;
  closeCard();
  if (how === 'push') window.history.pushState({ sd: (st.sd || 0) + 1, id: s.id }, '', pathOf(s));
  else if (how === 'swap') window.history.replaceState(Object.assign({}, st, { id: s.id }), '', pathOf(s));
  ROOT.setAttribute('data-screen', s.name);
  head(); body(); bar();
  if (MAP) { MAP.map.paint(); frame(420); }
  name();
  if (how === 'swap') return;
  if (how === 'push') window.scrollTo(0, 0);
  var to = how === 'pop' && s.name === 'rest' ? $(from.name === 'where' ? 'rw-where' : 'rw-' + from.id) || $('rw-new') : null;
  (to || document.querySelector('#sh h1')).focus({ preventScroll: true });
  document.dispatchEvent(new CustomEvent('shown', { detail: how === 'push' ? 1 : 0 }));
  if (how === 'pop') document.dispatchEvent(new Event('homeback'));
  LAST = to ? '#' + CSS.escape(to.id) : null;
  seen(to);
}
/** What was given the focus without a scroll, brought clear of the bar and the tabs where it is under them. */
function seen(e) { if (e) requestAnimationFrame(function () { if (document.activeElement === e) e.scrollIntoView({ block: 'nearest' }); }); }
/** After Discard and Undo: the control last changed, where it is still there, else the title. */
function settle() {
  var e = LAST && $('sb').querySelector(LAST);
  if (!e || !e.getClientRects().length) e = document.querySelector('#sh h1');
  if (e) { e.focus({ preventScroll: true }); seen(e.tagName === 'H1' ? null : e); }
}
/** Back to the search: a step of history back where he came from it, else in this one's place. */
function leave() { if (window.history.state && window.history.state.sd) window.history.back(); else { go({ name: 'rest', id: null }, 'swap'); document.querySelector('#sh h1').focus({ preventScroll: true }); } }
window.addEventListener('popstate', function () {
  var m = /^\/search(?:\/(where)|\/place\/(new|pl_[a-z]+))?$/.exec(location.pathname), id = m && m[2] === 'new' ? window.history.state && window.history.state.id : m && m[2];
  if (!m) return;
  if (m[2] && !DRAFT.places.some(function (p) { return p.id === id; })) { go({ name: 'rest', id: null }, 'swap'); return; }
  go({ name: m[1] || (m[2] ? 'place' : 'rest'), id: id || null }, 'pop');
});

// ---- changes
function toggle(pcs, on) {
  var add = on ? pcs.filter(function (pc) { return DRAFT.postcodes.indexOf(pc) < 0; }) : [], no = add.filter(function (pc) { return !has(TOWN, pc) && SAVED.postcodes.indexOf(pc) < 0; })[0];
  if (no) { note(no + ' can’t be searched yet.'); return false; }
  if (DRAFT.postcodes.length + add.length > KN.most) { note('A search holds ' + KN.most + ' postcodes at most. Take one out first.'); return false; }
  DRAFT.postcodes = on ? DRAFT.postcodes.concat(add).sort() : DRAFT.postcodes.filter(function (pc) { return pcs.indexOf(pc) < 0; });
  pcs.forEach(function (pc) { TOUCHED[pc] = 1; });
  changed({ draw: true });
  return true;
}
/** A point more for the place on the screen; as: the address it was found by, said once and not kept. tapped: a spot picked on the map, which the next tap there moves (SPOT). */
var SPOT = null;
function addPoint(q, tapped, as) {
  var p = here();
  if (!p || p.points.length >= KN.mostPoints) return;
  if (p.points.some(function (x) { return x.lat === q.lat && x.lon === q.lon; })) { options(); note(K.pointName(q) + ' is a point already.'); return; }
  p.points.push(q); SPOT = tapped ? q : null; ADD = false; MINE = false;
  changed({ draw: true, say: (as || K.pointName(q)) + ' is a point of ' + (p.name.trim() || 'the place') + '.' });
  // Named next, but after a tap on the map: he may tap again to move it, with no keyboard over it. A named one: how far from it.
  var to = p.name.trim() ? (p.points.length > 1 && $('ap')) || $('lim') : tapped ? null : $('nm');
  if (to) { to.focus({ preventScroll: true }); seen(to); }
  frame(320);
}
/** One more place in the draft, with nothing given yet: its id. */
function blank() {
  var n = 1;
  while (K.byId(DRAFT, 'new:' + n)) n++;
  DRAFT.places.push({ id: 'new:' + n, name: '', limitKm: null, added: 1 + DRAFT.places.reduce(function (m, x) { return Math.max(m, x.added); }, 0), points: [] });
  return 'new:' + n;
}
function newPlace() {
  go({ name: 'place', id: blank() }, 'push');
  if ($('nm')) $('nm').focus({ preventScroll: true });
  say('New place.');
}
function discard() {
  // A Save whose answer was lost may have landed: that is asked first, and what did is not hidden, but offered its Undo.
  if (WAIT) { ask(function (landed) { if (!landed) discard(); }); return; }
  DRAFT = K.copy(SAVED); TOUCHED = {}; ADD = false; MINE = false;
  if (SCR.name === 'place' && !here()) { changed({ say: 'Changes discarded.' }); leave(); return; }
  changed({ draw: true, say: 'Changes discarded.' });
  head(); name(); frame(320); settle();
}

// ---- Save and Undo
/** The search as the site has it now: what the draft is counted against from here on. */
function take(page) {
  var moved = page.base !== D.base;
  D.base = page.base; D.placed = page.placed; D.rings = page.rings; D.spots = page.spots; KN = page.known; SAVED = page.saved; RING = {};
  if (page.foot && document.querySelector('.sfoot')) document.querySelector('.sfoot').innerHTML = page.foot;
  if (D.from) try { localStorage.removeItem(store()); } catch (e) {}
  D.head = null; D.from = null; GONE = false;
  if (moved) { HOMES = null; MEMO = new Map(); homes(); }
}
/** Posts, and hands on the site's answer; lost: what is said when none came, or none that could be read. */
function send(url, fields, then, lost, doing) {
  if (document.activeElement && document.activeElement.type === 'text') document.activeElement.blur();
  var b = new FormData();
  b.set('hunt', MAIN.dataset.hunt || ''); if (MAIN.dataset.person) b.set('person', MAIN.dataset.person);
  fields.forEach(function (f) { b.append(f[0], f[1]); });
  BUSY = doing || 'Saving…'; PAIN = ''; bar();
  fetch(url, { method: 'POST', body: b, headers: { 'x-live': '1' }, credentials: 'same-origin', cache: 'no-store', keepalive: true }).then(function (r) {
    var is = (r.headers.get('content-type') || '').indexOf('json') >= 0;
    return (is ? r.json() : r.text()).then(function (j) { return [is, j, r.redirected || r.status === 200, r.status]; });
  }).then(function (x) {
      var is = x[0], j = x[1];
      BUSY = '';
      // Refused before it was read: it never landed. After a fault of the site's own, that is not known.
      if (!is && (x[2] || x[3] < 500)) WAIT = null;
      if (is) then(j, x[3]);
      else if (x[2]) pain('Not saved: you are logged out. Log in in a new tab, then save here.', true);
      // Words of the site's own, or a server's error page, which says nothing to a person.
      else pain(lost + (/^\s*</.test(j) || !j ? ': the site had a problem. Try again in a minute.' : ': ' + String(j).slice(0, 160)));
  }, function () { BUSY = ''; pain(lost + ': no connection. Try again when you are online.'); });
}
function save() {
  var b = K.bar(SAVED, DRAFT, CNT, KN, Date.now(), SCR.name), c = K.change(SAVED, DRAFT), sent = K.copy(DRAFT), f = [];
  sent.places = sent.places.filter(K.given);
  if (BUSY) return;
  if (WAIT) { ask(save); return; }
  if (!b) return;
  if (b.no) { say(b.said); return; }
  f.push(['base', D.base]);
  if (c.add.length || c.del.length || Object.keys(c.fields).length) {
    f.push(['part', 'type'], ['part', 'where'], ['part', 'price'], ['price_min', DRAFT.price_min === null ? '' : DRAFT.price_min], ['price_max', DRAFT.price_max === null ? '' : DRAFT.price_max], ['beds', DRAFT.bedrooms_min === null ? '' : DRAFT.bedrooms_min]);
    DRAFT.types.forEach(function (x) { f.push(['type', x]); }); DRAFT.postcodes.forEach(function (x) { f.push(['postcode', x]); });
    if (D.from) f.push(['proposal', D.from]);
  }
  if (c.gone.length || c.fresh.length || Object.keys(c.set).length || c.first !== null) {
    f.push(['part', 'places'], ['placed', D.placed], ['places', JSON.stringify(sent.places.map(function (p) {
      return { id: K.fresh(p) ? null : p.id, name: p.name.trim(), limit: p.limitKm === null ? '' : String(p.limitKm), points: p.points.map(function (q) {
        if (q.key) return { key: q.key };
        var o = { lat: String(q.lat), lon: String(q.lon) }; if (q.name) o.name = q.name; return o;
      }) };
    }))]);
  }
  // Known by its tap until an answer is in, on this page and on one opened after it.
  WAIT = { tap: 'm-' + uid(), parts: f.filter(function (x) { return x[0] === 'part'; }), sent: sent, placed: D.placed }; keep();
  send('/search', [['tap', WAIT.tap]].concat(f), function (j, status) {
    WAIT = null;
    if (status === 200) { landed(j, sent); return; }
    if (status === 409) { behind(j); return; }
    keep(); pain('Not saved: ' + (j.refused || 'the site refused it.'));
  }, 'Not saved');
}
/** Whether the Save whose answer never came landed, asked by its tap, which saves nothing. It did: the draft is laid on what
 *  it made. It did not: it is as if never sent. Then what he pressed goes on (then, told whether it did): Save saves what
 *  still differs, Discard takes it away. */
function ask(then) {
  var w = WAIT;
  send('/search', [['tap', w.tap], ['known', '1'], ['placed', w.placed]].concat(w.parts), function (j, status) {
    if (WAIT !== w) return;
    if (status !== 200 && status !== 404) { pain(j.refused || 'Your last Save had no answer.'); return; }
    WAIT = null;
    if (status === 404) { keep(); bar(); } else landed(j, w.sent || null);
    if (then) then(status === 200);
  }, 'Not known yet whether your last Save landed', 'Checking your last Save…');
}
/** Saved: the draft from here on is what he changed while it was on its way, on top of it. sent: what was sent, or null. */
function landed(j, sent) {
  var before = SAVED;
  take(j.page);
  // On a page opened since, what was sent is not known, only what differed from the search of before.
  var c = sent ? null : K.change(before, DRAFT), r = sent ? K.landed(sent, DRAFT, SAVED, most()) : { draft: K.onto(SAVED, c, most()).draft, ids: {}, still: false };
  DRAFT = r.draft; OLD = '';
  if (!sent) r.still = K.none(K.change(SAVED, DRAFT));
  DID = r.still ? { scope: j.scope, placed: j.placed, undo: j.undo && (j.scope !== null || j.placed !== null) } : null;
  TOUCHED = {};
  // The address is the screen's own from here on: a new place's by the id it has now, and no suggestion's, which is decided.
  if (SCR.name === 'place') SCR.id = r.ids[SCR.id] || SCR.id;
  if (SCR.name === 'place' && !here()) SCR = { name: 'rest', id: null };   // taken out on another device meanwhile
  ROOT.setAttribute('data-screen', SCR.name);
  window.history.replaceState(Object.assign({}, window.history.state, { id: SCR.id }), '', pathOf(SCR));
  recount(); keep(); head(); name(); body(); bar();
  if (MAP) MAP.map.paint();
  $('bt').focus({ preventScroll: true });   // "Saved.", which is read out as it gets the focus
}
/** The search was changed since the page was opened: his changes are laid on it as it is now, and he saves again. */
function behind(j) {
  var c = K.change(SAVED, DRAFT), from = D.from;
  take(j.page);
  D.from = from;   // the suggestion he edits is decided by the Save that lands
  var r = K.onto(SAVED, c, most());
  DRAFT = r.draft;
  recount(); keep();
  if (SCR.name === 'place' && !here()) go({ name: 'rest', id: null }, 'swap');
  head(); name(); body();
  if (MAP) MAP.map.paint();
  var w = (j.errors || []).join(' ');
  if (w) pain(w); else if (K.none(K.change(SAVED, DRAFT))) { PAIN = ''; bar(); say('It was changed since, and holds your changes already.'); }
  else pain('Not saved: the search was changed since, here or on another device. Your changes are on top of it now' + (r.lost ? ', but for what no longer fits' : '') + ': save again.');
  $('bt').focus({ preventScroll: true });
}
function undo() {
  if (BUSY || !DID) return;
  var f = [['tap', DID.tap = DID.tap || 'm-' + uid()]];
  if (DID.scope !== null) f.push(['scope', DID.scope]);
  if (DID.placed !== null) f.push(['placed', DID.placed]);
  send('/search/undo', f, function (j, status) {
    DID = null;
    if (j.page) { take(j.page); DRAFT = K.copy(SAVED); }
    recount(); keep();
    if (SCR.name === 'place' && !here()) go({ name: 'rest', id: null }, 'swap');
    head(); name(); body(); bar(); MINE = false; frame(320);
    if (MAP) MAP.map.paint();
    if (status !== 200) { pain(j.refused || 'Not undone.'); return; }
    say('Undone: the search is as it was.'); settle();
  }, 'Not undone');
}

// ---- the search box: postcodes and towns, and for a point the stations and squares of the site's list, as a combobox (ARIA 1.2)
var OPTS = [], ACT = -1;
/** The address last looked up: q as typed, and what came of it: found, or in words; lost when it can be asked again. */
var LOOK = null;
/** Looks an address up, by the site, which asks the registers (lib/addresses.ts): when he picks that, and never as he types. */
function seek(q) {
  var mine = LOOK = { q: q, words: 'Looking it up…' }, b = new FormData();
  b.set('q', q); OPTS = []; ACT = -1; options(); say(mine.words);
  fetch('/search/address', { method: 'POST', body: b, headers: { 'x-live': '1' }, credentials: 'same-origin', cache: 'no-store' }).then(function (r) { mine.lost = r.status >= 500 ? 'The site had a problem' : ''; return r.ok && !r.redirected ? r.json() : null; }).then(function (j) {
    if (!j) { mine.words = mine.lost ? '' : 'Not looked up: you are logged out. Log in in a new tab, then try again here.'; return; }
    mine.found = j.found && j.found.length ? j.found : null; mine.lost = j.lost ? 'The address register doesn’t answer' : '';
    mine.words = j.many ? 'Many towns have that street. Add the town.' : 'Not found in Flanders or Brussels. Check the number and the town, or ' + (MAP ? 'pick it on the map.' : 'type its coordinates.');
  }).catch(function () { mine.lost = 'No connection'; }).then(function () {
    var a = document.activeElement, pf = $('pf');
    if (LOOK !== mine || SCR.name !== 'place' || !pf || pf.value.trim() !== q) return;
    // Gone on to another field meanwhile: the list waits until he is back in the box.
    if (a && a !== pf && a.tagName === 'INPUT') return;
    OPTS = matches(); ACT = -1; options();
    say(mine.found ? count() + ' ' + mine.found.map(function (a) { return a.street + ', ' + a.town; }).join('; ') : mine.lost ? mine.lost + '. Press Enter to try again.' : mine.words);
  });
}
function count() { return OPTS.length + (OPTS.length === 1 ? ' result.' : ' results.'); }
function towns() {
  var out = [], seen = {};
  TOWNS.forEach(function (t) { var f = feat(t[0]); seen[t[0]] = 1; out.push({ pc: t[0], name: t[1], alt: f ? [f.p.nl, f.p.fr, f.p.de] : [], ok: true }); });
  if (MAP && SCR.name === 'where') MAP.data.feats.forEach(function (f) { if (!seen[f.id]) out.push({ pc: f.id, name: ownName(f), alt: [f.p.nl, f.p.fr, f.p.de], ok: SAVED.postcodes.indexOf(f.id) >= 0 }); });
  return out;
}
function matches() {
  var raw = $('pf').value.trim(), q = fold(raw).replace(/^(\d{4})\s.*$/, '$1'), num = /^\d+$/.test(q), out = [], p = here();
  if (!q) return out;
  if (SCR.name === 'place') {
    var c = /^(\d{2}[.,]\d+)[,;\s]+(\d[.,]\d+)$/.exec(raw);
    if (c) return [{ name: c[1] + ', ' + c[2], what: 'A spot', q: { name: null, lat: +c[1].replace(',', '.'), lon: +c[2].replace(',', '.') } }];
    if (LOOK && LOOK.q === raw && !LOOK.lost) return (LOOK.found || []).map(function (a) { return { name: a.street, what: a.town, q: { name: null, lat: a.lat, lon: a.lon }, as: a.street }; });
    // An address is nothing else: no town is offered for the postcode in it.
    if (K.isAddress(raw)) return [LOOK && LOOK.q === raw ? { name: 'Try again', what: LOOK.lost, ask: raw } : { name: 'Look up ' + raw, what: 'Address', ask: raw }];
    PUBLIC.forEach(function (x) {
      var n = fold(x.name), s = n.indexOf(q.replace(/ station$/, ''));
      if (s >= 0 && !p.points.some(function (z) { return z.key === x.key; })) out.push({ name: x.name, what: x.from === 'station' ? 'Station' : 'City centre', q: Object.assign({}, x), rank: n === q ? -1 : s ? 2 : 0 });
    });
  }
  towns().forEach(function (t) {
    var names = [t.name].concat(t.alt.filter(Boolean)).map(fold), start = num ? t.pc.indexOf(q) === 0 : names.some(function (n) { return n.indexOf(q) === 0; });
    if (!start && (num || q.length < 3 || !names.some(function (n) { return n.indexOf(q) >= 0; }))) return;
    // A city by any of its names comes before the villages round it: gent, Ghent, Gand.
    var f = feat(t.pc), exact = !num && names.indexOf(q) >= 0;
    if (SCR.name === 'place') { if (f) out.push({ name: t.name, what: t.pc, q: { name: null, lat: Math.round(f.p.y * 1e5) / 1e5, lon: Math.round(f.p.x * 1e5) / 1e5 }, rank: exact ? 0 : start ? 1 : 3, at: +t.pc }); return; }
    var on = DRAFT.postcodes.indexOf(t.pc) >= 0;
    out.push({ name: t.name, pc: t.pc, on: on, what: t.pc + (on ? ', in the search' : t.ok ? '' : ', not searched yet'), no: !t.ok, rank: (t.ok ? 0 : 4) + (exact ? -1 : start ? 0 : 1), at: +t.pc });
  });
  // Those that go by the very word: a city before its villages, as their postcodes run.
  return out.sort(function (a, b) { return a.rank - b.rank || (a.rank < 1 && a.at && b.at ? a.at - b.at : a.name < b.name ? -1 : 1); }).slice(0, 7);
}
function options() {
  var box = $('prs'), pf = $('pf'), none = $('pfs');
  if (!box) return;
  box.textContent = '';
  OPTS.forEach(function (x, i) {
    var li = el('li');
    li.id = 'pf-' + i; li.setAttribute('role', 'option'); li.setAttribute('data-i', i); li.setAttribute('aria-selected', i === ACT ? 'true' : 'false');
    if (x.no) li.setAttribute('aria-disabled', 'true');
    li.appendChild(el('span', '', x.name)); li.appendChild(el('span', 'vh', ', ')); li.appendChild(el('small', '', x.what));
    box.appendChild(li);
  });
  box.hidden = !OPTS.length;
  var bare = !OPTS.length && pf.value.trim().length > 1;
  none.hidden = !bare;
  none.textContent = !bare ? '' : SCR.name === 'where' ? 'Nothing found. Try a postcode.' : LOOK && LOOK.q === pf.value.trim() ? LOOK.words : 'Nothing found. For an address, type the street, its number and the town.';
  pf.setAttribute('aria-expanded', OPTS.length ? 'true' : 'false');
  if (ACT >= 0) pf.setAttribute('aria-activedescendant', 'pf-' + ACT); else pf.removeAttribute('aria-activedescendant');
}
function combo() {
  var pf = $('pf');
  OPTS = []; ACT = -1;
  pf.setAttribute('role', 'combobox'); pf.setAttribute('aria-autocomplete', 'list'); pf.setAttribute('aria-expanded', 'false'); pf.setAttribute('aria-controls', 'prs');
}
var SAYT = 0;
function typed() {
  OPTS = matches(); ACT = -1; options();
  clearTimeout(SAYT);
  SAYT = setTimeout(function () { if ($('pf') && $('pf').value.trim().length > 1) say(!OPTS.length ? $('pfs').textContent : OPTS.length === 1 && OPTS[0].ask ? OPTS[0].name + ': press Enter.' : count()); }, 700);
}
function pick(i) {
  var x = OPTS[i];
  if (!x) return;
  if (x.no) { note(x.pc + ' can’t be searched yet.'); return; }
  if (x.ask) { seek(x.ask); return; }
  $('pf').value = ''; OPTS = []; ACT = -1; LOOK = null;
  if (x.q) { addPoint(x.q, false, x.as); return; }
  var key = CITIES[CITY_OF[x.pc] || 0].name.toLowerCase();
  if (OPEN.indexOf(key) < 0) OPEN.push(key);
  if (!x.on && !toggle([x.pc], true)) { options(); return; }
  if (x.on) { body(); say(x.pc + ' ' + x.name + ' is in the search already.'); }
  var row = document.querySelector('#groups input[name=postcode][value="' + x.pc + '"]');
  if (row) { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'center' }); }
  if (MAP && feat(x.pc)) { MINE = true; MAP.map.show(feat(x.pc), 320); fitB(); }
}

// ---- the map: what it draws on each screen, and where it looks
var HERE = {
  can: function (pc) { return has(TOWN, pc); },
  oneFinger: function () { return SCR.name === 'place' || pane(); },
  wheelZooms: function () { return pane(); },
  ground: function () {
    var where = SCR.name === 'where', far = where && KN.owner ? K.tooFar(DRAFT).codes : [];
    return { all: LAYER === 'search' || !where ? DRAFT.postcodes : [], strong: where ? (LAYER === 'search' ? DRAFT.postcodes.filter(function (pc) { return far.indexOf(pc) < 0; }) : []) : null, hatch: where,
      near: where ? [] : limited().map(function (p) { return { km: p.limitKm, pts: p.points.map(function (q) { return [q.lat, q.lon]; }) }; }) };
  },
  over: function () {
    var dots = { far: [], in: [], go: [], come: [] }, name = ['far', 'in', 'go', 'come'], c = SCR.name !== 'where' && KN.owner ? own() : null;
    if (c) for (var i = 0; i < HOMES.length; i++) if (HOMES[i].xy) dots[name[c.moves[i]]].push(HOMES[i].xy);
    return { dots: dots, rings: ringed().map(function (x) { return { km: x.limitKm, pts: x.points.map(function (q) { return [q.lat, q.lon]; }) }; }) };
  },
  fill: function (f) {
    if (SCR.name !== 'where' || LAYER === 'search') return '';
    var x = FACTS && FACTS.postcodes ? FACTS.postcodes[f.id] : null, step = function (v, s) { var i = 0; while (i < s.length && v >= s[i]) i++; return i; };
    if (!x) return '';
    return LAYER === 'seen' ? (x.seen ? 'f-s' + step(x.seen, SEEN_STEPS) : '') : LAYER === 'price' ? (x.price ? 'f-p' + step(x.price, PRICE_STEPS) : '') : x.yes || x.no ? (x.yes > x.no ? 'f-ay' : x.yes < x.no ? 'f-an' : 'f-ae') : '';
  },
  outline: function () {
    var where = SCR.name === 'where';
    return { edge: where && LAYER !== 'search' ? function (f) { return DRAFT.postcodes.indexOf(f.id) >= 0; } : null, del: where && LAYER === 'search' ? SAVED.postcodes.filter(function (pc) { return DRAFT.postcodes.indexOf(pc) < 0; }) : [] };
  },
  // A place's points first; then the cities, lifted over a ring that would cross them, but where its own points say where
  // it is; then the postcodes, by number and closer by name: every one of them where a spot is picked, or a tap adds one.
  labels: function (s) {
    var out = [], px = s * KM / Math.cos(51 * RAD), p = here(), where = SCR.name === 'where', pick = p && ($('pf') || SPOT);
    if (p) p.points.forEach(function (q, i) { var w = project(q.lon, q.lat), t = K.pointName(q); out.push({ k: 'p' + i, x: w[0], y: w[1], t: px > 9 || p.points.length < 3 ? t : t.split(/[-,]/)[0], cls: 'city', dot: true }); });
    if (!p || $('pf')) CITIES.forEach(function (c) {
      var w = project(c.at[1], c.at[0]), up = 0;
      ringed().forEach(function (x) { x.points.forEach(function (q) { var o = project(q.lon, q.lat), r = x.limitKm * KM / Math.cos(q.lat * RAD); if (Math.hypot(o[0] - w[0], o[1] - w[1]) < r + 2 * KM) up = Math.max(up, w[1] - o[1] + r); }); });
      out.push({ k: 'c' + c.name, x: w[0], y: w[1], t: c.name, cls: 'city', up: up });
    });
    if (px > (where ? 6 : pick ? 16 : 26)) ((where || p) && px > 16 ? MAP.data.feats : DRAFT.postcodes.map(feat)).forEach(function (f) {
      if (!f) return;
      out.push({ k: f.id, x: f.lab[0], y: f.lab[1], t: px > 22 ? TOWN[f.id] || ownName(f) : f.id, cls: where && DRAFT.postcodes.indexOf(f.id) >= 0 ? 'on' : '', w: px > 22 ? 6.4 : 8 });
    });
    return out;
  },
  onTap: function (f, x, y, touch) {
    if (SCR.name === 'where') { tapArea(f, touch); return; }
    var w = MAP.map.toWorld(x, y), at = unproject(w[0], w[1]);
    if (SCR.name === 'place') {
      var here2 = { name: null, lat: Math.round(at[0] * 1e5) / 1e5, lon: Math.round(at[1] * 1e5) / 1e5 }, own = here(), i = SPOT ? own.points.indexOf(SPOT) : -1;
      UNPOINT = null;
      if ($('pf')) { UNPOINT = { was: own.points.slice(), add: ADD }; addPoint(here2, true); }
      else if (i >= 0) { UNPOINT = { was: own.points.slice(), add: ADD, spot: SPOT }; own.points[i] = SPOT = here2; changed({ draw: true, say: 'Moved: ' + K.pointName(here2) + '.' }); }
      return;
    }
    var p = ringAt(at);
    // It opens on the city whose ring was touched.
    if (p) { var near = p.points.slice().sort(function (a, b) { return kmOf(at, [a.lat, a.lon]) - kmOf(at, [b.lat, b.lon]); })[0]; go({ name: 'place', id: p.id }, 'push', cityAt(near.lat, near.lon)); }
  },
  onDouble: function (x, y) {
    // The first of two taps was no pick: it is taken back.
    if (UNPOINT && here()) { here().points = UNPOINT.was; ADD = UNPOINT.add; SPOT = UNPOINT.spot || null; UNPOINT = null; changed({ draw: true, say: '' }); name(); }
    if (UNTAP) { DRAFT.postcodes = UNTAP; UNTAP = null; changed({ draw: true, say: '' }); } closeCard(); moved(); MAP.map.zoomAt(2, x, y); },
  onLong: function (f, x, y) { if (SCR.name === 'where' && f) showCard(f, true, x, y); },
  onHover: function (f, x, y) {
    var view = PANE.querySelector('.mv');
    if (SCR.name !== 'where') { MAP.map.hover(null); var w = f || x !== undefined ? MAP.map.toWorld(x, y) : null; view.style.cursor = SCR.name === 'place' ? ($('pf') || SPOT ? 'crosshair' : '') : w && ringAt(unproject(w[0], w[1])) ? 'pointer' : ''; return; }
    MAP.map.hover(f); view.style.cursor = f ? 'pointer' : '';
    if (SHOWN && SHOWN.pin) return;
    if (f) showCard(f, false, x, y); else closeCard();
  },
  onScrollTry: function (how) {
    var h = PANE.querySelector('.mhint');
    if (HINTS >= 2) return;
    HINTS++;
    h.textContent = how === 'wheel' ? 'Pinch, or hold ⌘ or Ctrl and scroll, to zoom the map' : 'Use two fingers to move the map';
    h.hidden = false;
    clearTimeout(HINTT);
    HINTT = setTimeout(function () { h.hidden = true; }, 1600);
  },
  onFit: function () { MINE = false; frame(300); },
  onMoved: function () { moved(); },
  onZoom: function () { if (SCR && SCR.name === 'where' && LAYER === 'search') legend(); },
  onSize: function () { if (!MINE) frame(0); legend(); },
};
var HINTT = 0, UNTAP = null, UNPOINT = null, SHOWN = null, AIM = 0;
function pane() { return getComputedStyle(PANE).position === 'fixed'; }
function moved() { if (!MINE) { MINE = true; fitB(); } }
function fitB() { PANE.querySelector('[data-zoom=fit]').hidden = !MINE; }
function ringAt(at) {
  var best = null;
  limited().forEach(function (p) { if ((!best || p.limitKm < best.limitKm) && p.points.some(function (q) { return kmOf(at, [q.lat, q.lon]) <= p.limitKm; })) best = p; });
  return best;
}
/** The room the controls leave: the zoom buttons' band at the right, or none beside them where that shows more. */
function pads() {
  var m = PANE.querySelector('.mv').getBoundingClientRect(), z = PANE.querySelector('.mzoom').getBoundingClientRect(), c = PANE.querySelector('.mcity'), top = c.hidden ? 16 : c.getBoundingClientRect().bottom - m.top + 8, side = Math.max(16, m.right - z.left + 8);
  return [[top, side, 20, 16], [Math.max(top, z.bottom - m.top + 8), 16, 20, 16]];
}
/** Fits what is to be seen, a box each: in the whole map where the zoom buttons then cover none of it, else beside them. */
function show(parts, ms) {
  var b = parts.reduce(function (a, p) { return [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[2]), Math.max(a[3], p[3])]; });
  var m = PANE.querySelector('.mv').getBoundingClientRect(), z = PANE.querySelector('.mzoom').getBoundingClientRect(), all = pads(), full = [all[0][0], 16, 20, 16], s = MAP.map.scaleOf(b, full);
  var x0 = m.width / 2 - (b[0] + b[2]) / 2 * s, y0 = (full[0] + m.height - full[2]) / 2 - (b[1] + b[3]) / 2 * s;
  var under = parts.some(function (p) { return p[2] * s + x0 > z.left - m.left - 6 && p[0] * s + x0 < z.right - m.left && p[1] * s + y0 < z.bottom - m.top + 6 && p[3] * s + y0 > z.top - m.top; });
  MAP.map.fitBox(b, under ? all : full, ms);
}
function around(points, km) {
  var b = [Infinity, Infinity, -Infinity, -Infinity];
  points.forEach(function (q) { circle(q.lat, q.lon, km, 8).forEach(function (p) { b = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]; }); });
  return b;
}
/** Shows what the screen is about, unless he moved the map himself: his search; or a place's rings, one city at a time where
 *  all of them would be too small to read, that with most homes first and the others a button away. */
function frame(ms, sliding) {
  if (!MAP) return;
  fitB();
  var p = here(), box = PANE.querySelector('.mcity'), groups = [];
  if (p) p.points.forEach(function (q) { var c = cityAt(q.lat, q.lon), g = groups.filter(function (x) { return x.c === c; })[0]; if (g) g.p.push(q); else groups.push({ c: c, p: [q], n: 0 }); });
  if (!p || !p.points.length) {
    box.hidden = true;
    if (MINE) return;
    // His postcodes, and each ring that reaches one of them.
    var pcs = (DRAFT.postcodes.length ? DRAFT.postcodes : SAVED.postcodes).filter(feat), parts = pcs.map(function (pc) { return feat(pc).box; });
    ringed().forEach(function (x) { x.points.forEach(function (q) { var one = { limitKm: x.limitKm, points: [q] }; if (pcs.some(function (pc) { return !K.beyond(K.ring(pc), one); })) parts.push(around([q], x.limitKm)); }); });
    show(parts.length ? parts : [MAP.map.boxOf([])], ms);
    return;
  }
  var km = p.limitKm === null ? 6 : p.limitKm, s = MAP.map.scaleOf(around(p.points, km + 1), pads()[0]), tight = groups.length > 1 && km * KM / Math.cos(51 * RAD) * s < 32;
  box.hidden = !tight;
  if (tight) {
    if (HOMES) HOMES.forEach(function (h, i) { if (!h.xy || CNT.moves[i] === 0) return; var best = null, d = Infinity; groups.forEach(function (g) { g.p.forEach(function (q) { var k = Math.hypot(h[1] - q.lat, (h[2] - q.lon) * 0.63); if (k < d) { d = k; best = g; } }); }); best.n++; });
    groups.sort(function (a, b) { return b.n - a.n || b.p.length - a.p.length; });
    if (!groups.some(function (g) { return g.c === CITY; })) CITY = groups[0].c;
    box.textContent = '';
    groups.slice().sort(function (a, b) { return a.c - b.c; }).forEach(function (g) { var b = el('button', '', CITIES[g.c].name); b.type = 'button'; b.setAttribute('data-c', g.c); b.setAttribute('aria-pressed', g.c === CITY ? 'true' : 'false'); box.appendChild(b); });
  }
  if (MINE) return;
  var of = tight ? groups.filter(function (g) { return g.c === CITY; })[0].p : p.points;
  var box2 = around(of, km + Math.max(0.4, km * 0.12)), size = MAP.map.view.s / MAP.map.scaleOf(box2, pads()[0]);
  // While the slider moves the rings grow and shrink where they stand; the map follows only once they outgrow it.
  if (sliding && size < 1.02) return;
  show(of.map(function (q) { return around([q], km + Math.max(0.4, km * 0.12)); }), ms);
}
/** What a screen reader hears of the map. */
function name() {
  var p = here(), v = PANE.querySelector('.mv'), l = limited().map(function (x) { return x.name + ', ' + K.within(x.limitKm, K.SAID).toLowerCase(); });
  v.setAttribute('aria-label', p ? 'Map of ' + (p.name.trim() || 'the new place') : SCR.name === 'where' ? 'Map of the postcodes' : 'Map of the search' + (l.length ? ': near ' + l.join('; ') : ''));
  $('pcmap-note').textContent = (SCR.name === 'where' ? 'Each area is also a tick in the list. ' : p && $('pf') ? 'A click or a touch picks a spot; so does the field, by name or by coordinates. ' : '') + 'Arrow keys move the map, plus and minus zoom, and 0 shows it all again.';
}

// ---- Where's map: a tap adds an area or takes it out, and what is known of it on a card
/** A tap on a phone changes an area at least 44 px across; a smaller one, too small to hit for sure, comes closer first. */
function tapArea(f, touch) {
  UNTAP = null;
  if (SHOWN && SHOWN.pin) { closeCard(); if (touch) return; }
  if (!f) { closeCard(); return; }
  if (touch && MAP.map.across(f) < 44 && MAP.map.closeOn(f, 320)) {
    moved(); MAP.map.focus(f); clearTimeout(AIM);
    AIM = setTimeout(function () { if (!SHOWN && MAP) MAP.map.focus(null); }, 1200);
    return;
  }
  var was = DRAFT.postcodes;
  if (toggle([f.id], was.indexOf(f.id) < 0)) { UNTAP = was; if (SHOWN) showCard(SHOWN.f, SHOWN.pin, SHOWN.x, SHOWN.y); }
}
function cardOf(f, pin) {
  var pc = f.id, on = DRAFT.postcodes.indexOf(pc) >= 0, ok = has(TOWN, pc) || SAVED.postcodes.indexOf(pc) >= 0, frag = document.createDocumentFragment(), head = el('div', 'ch'), t = el('p', 'cn');
  t.appendChild(el('b', null, pc)); t.appendChild(txt(' ' + (TOWN[pc] || ownName(f)))); head.appendChild(t);
  if (pin) { var c = el('button', 'cx', '×'); c.type = 'button'; c.setAttribute('aria-label', 'Close'); head.appendChild(c); }
  frag.appendChild(head);
  var far = on && KN.owner && limited().filter(function (p) { return K.beyond(K.ring(pc), p); })[0], names = [f.p.nl, f.p.fr, f.p.de].filter(function (n, i, all) { return n && all.indexOf(n) === i && fold(n) !== fold(TOWN[pc] || ownName(f)); });
  if (names.length) frag.appendChild(el('p', 'nms', names.join(', ')));
  frag.appendChild(el('p', 'cs' + (on ? ' in' : ''), !ok ? 'Not searched yet' : far ? 'In the search, too far from ' + far.name : on ? 'In the search' : 'Not in the search'));
  var fx = el('div', 'facts'), x = FACTS && FACTS.postcodes ? FACTS.postcodes[pc] : null;
  if (!FACTS || !x) fx.appendChild(el('p', 'no', FACTS === null ? 'Loading what the site knows…' : FACTS === false ? 'What the site knows did not load.' : 'No data here.'));
  else {
    fx.appendChild(el('p', x.seen ? '' : 'no', x.seen ? (x.seen === 1 ? '1 home' : x.seen + ' homes') + ' seen in the last ' + FACTS.seen_days + ' days' : 'No homes seen in the last ' + FACTS.seen_days + ' days'));
    if (x.price) fx.appendChild(el('p', '', K.SHOWN.euro(x.price) + ' per m² asked, the median of ' + (x.priced === 1 ? '1 home' : x.priced + ' homes')));
    if (x.yes || x.no) fx.appendChild(el('p', '', 'Your answers: ' + x.yes + ' yes, ' + x.no + ' no'));
  }
  frag.appendChild(fx);
  if (pin && ok) { var b = el('button', 'btn', (on ? 'Take out ' : 'Add ') + pc); b.type = 'button'; b.setAttribute('data-act', ''); frag.appendChild(b); }
  return frag;
}
function showCard(f, pin, x, y) {
  var c = $('pccard');
  SHOWN = { f: f, pin: pin, x: x, y: y };
  c.textContent = ''; c.appendChild(cardOf(f, pin)); c.className = 'card' + (pin ? ' sheet' : ' hover'); c.hidden = false;
  if (!pin) {
    var w = c.offsetWidth, h = c.offsetHeight, W = MAP.map.W, H = MAP.map.H;
    c.style.left = Math.max(8, x + 16 + w > W - 8 ? x - 16 - w : x + 16) + 'px'; c.style.top = Math.max(8, y + 16 + h > H - 8 ? y - 16 - h : y + 16) + 'px';
  } else { c.style.left = ''; c.style.top = ''; MAP.map.reveal(f, c.offsetTop - 8, 260); }
  MAP.map.focus(pin ? f : null);
}
function closeCard() { SHOWN = null; $('pccard').hidden = true; if (MAP) { MAP.map.focus(null); MAP.map.hover(null); } }
// The colours of Where, on a computer and a phone alike: what was seen there, what is asked, what he answered.
/** The same, in words, beside each postcode of the list: nothing is told by a colour alone. */
function values() {
  Array.prototype.forEach.call(document.querySelectorAll('#groups .lv'), function (e) {
    var x = FACTS && FACTS.postcodes ? FACTS.postcodes[e.getAttribute('data-pc')] || {} : null;
    e.innerHTML = LAYER === 'search' || !x ? '' : '<span class="vh">, </span>' + K.two(function (p) {
      return LAYER === 'seen' ? (x.seen ? p.n(x.seen) + (x.seen === 1 ? ' home seen' : ' homes seen') : 'None seen')
        : LAYER === 'price' ? (x.price ? p.euro(x.price) + ' per m²' : 'No price known') : x.yes || x.no ? p.n(x.yes || 0) + ' yes, ' + p.n(x.no || 0) + ' no' : 'No answers'; });
  });
}
function layers() { var s = $('pclayer'); if (s) s.value = LAYER; legend(); }
function legend() {
  var over = PANE.querySelector('.legend'), l = pane() ? over : $('lgd'), items = null, title = '';
  over.textContent = ''; if ($('lgd')) $('lgd').textContent = '';
  if (SCR.name !== 'where' || !l) return;
  if (LAYER === 'search') { if (pane() && MAP && MAP.map.view.s >= 0.024) { var h = el('span'); h.appendChild(el('i', 'hatched')); h.appendChild(txt('Not searched yet')); l.appendChild(h); } return; }
  if (LAYER === 'seen') { title = 'Homes seen, last 30 days'; items = [['f-s0', '1–2'], ['f-s1', '3–9'], ['f-s2', '10–29'], ['f-s3', '30 or more']]; }
  else if (LAYER === 'price') { title = 'Median asking price per m²'; items = [['f-p0', 'under € 2.500'], ['f-p1', '€ 2.500–3.000'], ['f-p2', '€ 3.000–3.500'], ['f-p3', '€ 3.500–4.000'], ['f-p4', '€ 4.000 or more']]; }
  else { title = 'Your answers'; items = [['f-ay', 'More yes'], ['f-ae', 'As many'], ['f-an', 'More no']]; }
  l.appendChild(el('b', 'lt', title));
  items.concat([['none', 'No data'], ['edge', 'The search']]).forEach(function (it) { var s = el('span'); s.appendChild(el('i', it[0])); s.appendChild(txt(it[1])); l.appendChild(s); });
}
var NOTET = 0;
/** What can't be done, said where the hand is: over the map's foot and aloud, for a few seconds. */
function note(words) {
  var h = PANE.querySelector('.mhint');
  h.textContent = words; h.hidden = false; say(words);
  clearTimeout(HINTT); clearTimeout(NOTET);
  NOTET = setTimeout(function () { h.hidden = true; }, 4000);
}

// ---- the page's controls, each listened for once, whatever screen is drawn
function wire() {
  ROOT.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('a,button,li[role=option]');
    if (!t || !ROOT.contains(t)) return;
    var to = t.getAttribute('data-to');
    if (to && t.tagName === 'A') {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (to === 'rest') leave(); else if (to === 'new') newPlace(); else go({ name: to, id: t.getAttribute('data-id') }, 'push');
      return;
    }
    if (t.getAttribute('role') === 'option') { pick(Number(t.getAttribute('data-i'))); return; }
    if (t.tagName !== 'BUTTON') return;
    var p = here(), z = t.getAttribute('data-zoom');
    if (z) { if (!MAP) return; if (z === 'fit') { HERE.onFit(); PANE.querySelector('.mv').focus({ preventScroll: true }); } else { moved(); MAP.map.zoomAt(z === 'in' ? 1.6 : 1 / 1.6, MAP.map.W / 2, MAP.map.H / 2); } return; }
    if (t.hasAttribute('data-c')) { CITY = Number(t.getAttribute('data-c')); MINE = false; frame(420); var again = PANE.querySelector('[data-c="' + CITY + '"]'); if (again) again.focus({ preventScroll: true }); return; }
    if (t.classList.contains('cx')) { closeCard(); PANE.querySelector('.mv').focus({ preventScroll: true }); return; }
    if (t.hasAttribute('data-act')) { var pc = SHOWN.f.id; if (toggle([pc], DRAFT.postcodes.indexOf(pc) < 0)) closeCard(); return; }
    if (t.id === 'bs') { save(); return; }
    if (t.id === 'bq') { if (DID) undo(); else discard(); return; }
    if (t.closest('.pt,.srch form') || t.id === 'rm' || t.id === 'ap') e.preventDefault();
    if (t.hasAttribute('data-open')) {
      var key = t.getAttribute('data-open'), i = OPEN.indexOf(key);
      if (i < 0) OPEN.push(key); else OPEN.splice(i, 1);
      t.closest('.cg').classList.toggle('out', i < 0); t.setAttribute('aria-expanded', i < 0 ? 'true' : 'false');
    } else if (t.id === 'ap') { ADD = true; body(); name(); $('pf').focus(); }
    else if (t.hasAttribute('data-go')) { var q = p.points[Number(t.getAttribute('data-go'))]; if (MAP) { MAP.map.fitBox(around([q], (p.limitKm === null ? 4 : p.limitKm) * 1.12), pads(), 420); moved(); } }
    else if (t.hasAttribute('data-drop')) { var gone = p.points.splice(Number(t.getAttribute('data-drop')), 1)[0]; MINE = false; changed({ draw: true, say: K.pointName(gone) + ' is taken out.' }); frame(320); if (!p.points.length) $('pf').focus({ preventScroll: true }); }
    else if (t.id === 'rm') { DRAFT.places = DRAFT.places.filter(function (x) { return x !== p; }); changed({ say: (p.name.trim() || 'The place') + ' is removed.' + (K.fresh(p) ? '' : ' Save to confirm.') }); leave(); }
  });
  var typing = 0;
  ROOT.addEventListener('change', function (e) {
    var t = e.target;
    LAST = keyOf(t) || LAST;
    if (t.name === 'postcode') { if (!toggle([t.value], t.checked)) t.checked = !t.checked; }
    else if (t.hasAttribute('data-all')) {
      var g = K.cities(DRAFT, listed()).filter(function (x) { return x.key === t.getAttribute('data-all'); })[0];
      if (!toggle(t.checked ? g.all : g.on, t.checked)) t.checked = !t.checked;
    } else if (t.id === 'pclayer') { LAYER = t.value; legend(); values(); if (MAP) MAP.map.paint(); say(LAYER === 'search' ? 'As in your search.' : 'Coloured by ' + t.options[t.selectedIndex].text.toLowerCase() + '. The number is beside each postcode.'); }
    else if (t.name === 'first') { var i = DRAFT.places.findIndex(function (p) { return p.id === t.value; }); DRAFT.places.unshift(DRAFT.places.splice(i, 1)[0]); changed({ draw: true }); }
    else if (t.name === 'type') { DRAFT.types = Array.prototype.filter.call(ROOT.querySelectorAll('input[name=type]'), function (x) { return x.checked; }).map(function (x) { return x.value; }); changed(); }
    else if (t.name === 'beds') { DRAFT.bedrooms_min = K.euros(t.value); changed(); }
    else if (t.name === 'price_min' || t.name === 'price_max') { var v = K.euros(t.value); t.value = v === null ? '' : K.SHOWN.n(v); }
    else if (t.id === 'lim') { frame(420); clearTimeout(typing); typing = setTimeout(function () { if ($('fx')) say(K.plain($('fx').querySelector('.vh') ? $('fx').querySelector('.vh').innerHTML : $('fx').innerHTML)); }, 500); }
  });
  function sayBar() { clearTimeout(typing); typing = setTimeout(function () { var b = K.bar(SAVED, DRAFT, CNT, KN, Date.now(), SCR.name); if (b) say(b.said); }, 900); }
  ROOT.addEventListener('input', function (e) {
    var t = e.target, p = here();
    if (t.id === 'lim') { p.limitKm = K.STEPS[Number(t.value)]; changed({ say: '' }); frame(160, true); }
    else if (t.id === 'nm') {
      p.name = t.value; changed({ say: '' }); sayBar();
      document.querySelector('#sh h1').textContent = p.name.trim() || 'New place';
      if ($('rm')) { $('rm').textContent = 'Remove ' + (p.name.trim() || 'it'); $('rm').hidden = !K.given(p); }
      if ($('lim')) $('lim').setAttribute('aria-label', 'How far from ' + (p.name.trim() || 'it') + ' a home may be');
    } else if (t.name === 'price_min' || t.name === 'price_max') {
      DRAFT[t.name] = K.euros(t.value); changed({ say: '' });
      sayBar();
    } else if (t.id === 'pf') typed();
  });
  ROOT.addEventListener('keydown', function (e) {
    var t = e.target;
    if (e.key === 'Escape') { if (SHOWN) closeCard(); else if (OPTS.length) { e.preventDefault(); OPTS = []; ACT = -1; options(); } return; }
    if (t.tagName !== 'INPUT' || t.type !== 'text') return;
    if (t.id === 'pf' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      if (!OPTS.length) OPTS = matches();
      if (!OPTS.length) return;
      e.preventDefault();
      ACT = e.key === 'ArrowDown' ? (ACT + 1) % OPTS.length : ACT <= 0 ? OPTS.length - 1 : ACT - 1;
      options();
      var on = $('pf-' + ACT); if (on) on.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.repeat) return;   // held down, it would look an address up and take it unseen
      if (t.id === 'pf') { if (!OPTS.length) { OPTS = matches(); options(); } var one = ACT >= 0 ? ACT : OPTS.length === 1 || OPTS[0] && OPTS[0].rank < 1 ? 0 : -1; if (one >= 0) pick(one); else if (OPTS.length) say(OPTS.length + ' results. Choose one with the arrow keys.'); else if (t.value.trim()) say($('pfs').textContent); } else t.blur();
    }
  });
  ROOT.addEventListener('submit', function (e) { e.preventDefault(); });
  // The list goes as the box is left, but not under the finger that picks from it: mousedown, since Safari on a phone leaves
  // the box on that one, and stopping pointerdown would keep it from ever coming.
  // Nor does a field lose it to the bar's buttons: the tabs would come back, and move the bar from under the finger.
  ROOT.addEventListener('mousedown', function (e) { if (e.target.closest && e.target.closest('#prs,.sbar')) e.preventDefault(); });
  ROOT.addEventListener('focusin', function (e) { if (e.target.id === 'pf' && LOOK && LOOK.q === e.target.value.trim() && !OPTS.length) { OPTS = matches(); options(); } });
  ROOT.addEventListener('focusout', function (e) { if (e.target.id === 'pf') setTimeout(function () { if (document.activeElement !== $('pf') && $('prs')) { OPTS = []; ACT = -1; options(); $('pfs').hidden = true; } }, 200); });
}

// ---- what the page fetches: the homes it counts, the map's shapes, and what is known of each postcode
/** The homes, asked for once more when they do not come; after that the page says it counts none. */
function homes(again) {
  fetch(PANE.getAttribute('data-homes'), { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('homes'); return r.json(); }).then(function (j) {
    if (j.base !== D.base) return;   // of a search saved over meanwhile: the Save asked for its own
    HOMES = j.homes; MEMO = new Map();
    HOMES.forEach(function (h) { if (KN.owner && h[1] !== null) h.xy = project(h[2], h[1]); });
    BLIND = false; recount(); numbers(); bar();
    if (MAP) { MAP.map.paint(); if (here() && !MINE) frame(0); }
  }).catch(function () { if (!again) { setTimeout(function () { homes(true); }, 3000); return; } BLIND = true; numbers(); });
}
function boot() {
  D = JSON.parse(ROOT.getAttribute('data-page'));
  SAVED = D.saved; KN = D.known; SCR = { name: D.screen, id: D.id }; D.head = D.screen === 'rest' ? $('sh').innerHTML : null;
  DRAFT = kept() || K.copy(D.from ? D.draft : SAVED);
  if (K.none(K.change(D.from ? D.draft : SAVED, DRAFT))) OLD = '';
  // Saved on another page, a suggestion used or a version used again: said here once, with its Undo, and not again on a reload.
  if (D.did && K.none(K.change(SAVED, DRAFT))) DID = D.did;
  var st = window.history.state;
  // The new place he was making, else one more.
  if (SCR.name === 'place' && SCR.id === 'new:1') SCR.id = st && st.id && K.byId(DRAFT, st.id) ? st.id : blank();
  else if (SCR.name === 'place' && !here()) SCR = { name: 'rest', id: null };
  wire();
  // Text this large needs the screen: the map of a place scrolls away with the rest.
  ROOT.classList.toggle('big', parseFloat(getComputedStyle(document.documentElement).fontSize) >= 30);
  ROOT.setAttribute('data-screen', SCR.name);
  if (SCR.name !== D.screen || D.did) window.history.replaceState(st, '', pathOf(SCR));
  if (OLD || D.from || SCR.name !== 'rest') { head(); body(); } else if (SCR.name === 'where') layers();
  bar(); name(); homes();
  if (DID) say('Saved.');
  if (WAIT) ask();
  fetch(PANE.getAttribute('data-shapes'), { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('shapes'); return r.json(); }).then(function (topo) {
    var data = decodeShapes(topo), view = PANE.querySelector('.mv');
    MAP = { data: data, map: PCMap(view, data, HERE) };
    MAP.map.paint(); frame(0);
    PANE.classList.add('up');
  }).catch(function () { var w = PANE.querySelector('.mload'); w.textContent = 'The map did not load. What stands beside it works without it.'; w.hidden = false; });
  fetch(PANE.getAttribute('data-facts'), { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { FACTS = j && j.postcodes ? j : false; }, function () { FACTS = false; })
    .then(function () { if (SCR.name === 'where') { values(); if (MAP) MAP.map.paint(); } });
}
if (ROOT && PANE && window.fetch && window.FormData && document.createElementNS) {
  document.documentElement.classList.add('srchjs');
  try { boot(); } catch (e) { document.documentElement.classList.add('srchdead'); throw e; }
}
`;
