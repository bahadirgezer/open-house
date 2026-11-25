// The place's maps, moved in place: the figure on a home's page, the two side by side on the
// compare page and the opened map (pages/place.ts). Each is drawn first by the server, and every
// control on it is a link to the state it makes. With this script nothing on a map loads a page:
// it moves, zooms and switches its layers where it is, and keeps its view in the address
// (history.replaceState, a step of its own never), so a reload comes back to it and Back leaves
// the map in one step. It draws with the very code the server drew with (map/place-kit.ts, taken
// as its source): the same tiles, the same marks and lines, the same words.
//
// Tiles, per layer: a level for the zoom its tiles are drawn at, holding the tiles round the
// frame, moved and scaled as one while he moves the map. A level for a new tile zoom goes over
// the one before, which stays under it until the new one has every tile of the frame, so the map
// is never blank while it loads, and a layer further out than it is drawn has no level at all.
// Over the tiles, the drawing (svg.draw) is drawn again for every frame.
//
// Touch: in a page, one finger scrolls the page and two move the map, as maps in a page do and
// as the search's map does (map/engine.ts); a finger moving sideways is told how. The opened map
// is the page: one finger moves it. A second tap close to the first zooms in, on both. A mouse
// drags; the wheel zooms the opened map, and the figure only with ctrl or cmd held (a trackpad's
// pinch sends ctrl), as the search's map. Plain browser JavaScript in a string, run in the page's
// one script (lib/html.ts).

import { COVERS } from './cover.ts';
import { placeKit } from './place-kit.ts';

const CLIENT = String.raw`
var MOTION = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
var HINTS = 0, HELD = 0, HELD_AT = 0;
// A clip by a path, for the figure's flood mark: where a browser has none, the drawing holds the flood map itself, as the server's does.
var CLIP = !!(window.CSS && CSS.supports && (CSS.supports('clip-path', 'path("M0 0L1 0L1 1Z")') || CSS.supports('-webkit-clip-path', 'path("M0 0L1 0L1 1Z")')));
function wrapLon(lon) { return ((((lon + 180) % 360) + 360) % 360) - 180; }
function eased(t) { return 1 - Math.pow(1 - t, 3); }
function still() { return !!(MOTION && MOTION.matches); }

function PlaceMap(root, cfg) {
  // whole: the map is the page, the opened map and the map tab alike: one finger moves it and the wheel zooms it.
  var open = cfg.kind === 'open', tab = cfg.kind === 'tab', whole = open || tab;
  var wrap = root.closest(open ? '.om' : tab ? '.tm' : '.wf') || root.parentNode;
  var feat = cfg.feat, st = { layer: cfg.state.layer, noise: cfg.state.noise, flood: cfg.state.flood, tap: cfg.state.tap, town: cfg.town || null };
  var v = { lat: cfg.view.lat, lon: cfg.view.lon, z: cfg.view.z };
  var W = root.clientWidth, H = root.clientHeight;
  var svg = root.querySelector('svg.draw');
  var pane = document.createElement('div');
  pane.className = 'tp';
  root.insertBefore(pane, svg);
  var hint = document.createElement('div');
  hint.className = 'mhint';
  hint.hidden = true;
  root.appendChild(hint);
  var layers = [], served = true, raf = 0, settleT = 0, hintT = 0, anim = null, fillAt = 0, v0 = null;
  var cards = {}, slot = null, othersP = null;

  // ---- what the server laid out, taken as it is: the parts of the sheet that wait (templates) become
  // elements, hidden; the cards of his other homes are kept by id, and the one shown is the card's slot
  wrap.querySelectorAll('template[data-when]').forEach(function (t) {
    var e = t.content.firstElementChild;
    if (!e) { t.remove(); return; }
    e.setAttribute('data-when', t.getAttribute('data-when'));
    e.hidden = true;
    t.replaceWith(e);
  });
  wrap.querySelectorAll('[data-card]').forEach(function (c) {
    var id = c.getAttribute('data-card');
    cards[id] = c.innerHTML;
    if (c.tagName === 'TEMPLATE') c.remove(); else slot = c;
  });

  // ---- the view
  var zmin = function () { return whole ? Math.max(0, Math.log2(H / 256)) : 0; };
  function inHold(lat, lon) { var b = cfg.hold.box, w = wrapLon(lon); return lat >= b[1] && lat <= b[3] && w >= b[0] && w <= b[2]; }
  // No further out than the world fills the frame, no closer than the closest layer goes; from zoom hold.z in, the middle
  // in Belgium, where the relay serves tiles that close (tiles.ts): zooming in elsewhere stops short of it.
  function clampV(n) {
    var z = Math.max(zmin(), Math.min(cfg.zmax, n.z)), lat = Math.max(-85, Math.min(85, n.lat)), lon = n.lon;
    if (z >= cfg.hold.z && !inHold(lat, lon)) {
      if (v.z < cfg.hold.z || !inHold(v.lat, v.lon)) { z = Math.max(zmin(), cfg.hold.z - 0.001); held(); }
      else {
        var b = cfg.hold.box, w = wrapLon(lon);
        lat = Math.max(b[1], Math.min(b[3], lat));
        lon = lon - w + Math.max(b[0], Math.min(b[2], w));
      }
    }
    var size = 256 * Math.pow(2, z), y = KIT.worldPx(lat, lon, z)[1];
    var yy = size >= H ? Math.max(H / 2, Math.min(size - H / 2, y)) : size / 2;
    if (yy !== y) lat = KIT.pointAt(0, yy, z)[0];
    return { lat: lat, lon: lon, z: z };
  }
  function set(n) { v = clampV(n); changed(); }
  function centrePx(z) { return KIT.worldPx(v.lat, v.lon, z); }
  function at(cx, cy, z) { var p = KIT.pointAt(cx, cy, z); return { lat: p[0], lon: p[1], z: z }; }
  // The view zoomed to z2 round a point of the frame (px, py from its middle), the point staying where it is.
  function zoomedAt(z2, px, py) {
    var c = centrePx(v.z), f = Math.pow(2, z2 - v.z);
    return at((c[0] + px) * f - px, (c[1] + py) * f - py, z2);
  }
  // Where the map stands once it has come to rest: a glide counts as done, a fling as it is.
  function rest() { return anim && !anim.fling ? anim.to : v; }
  function panned(dx, dy) { var n = rest(), c = KIT.worldPx(n.lat, n.lon, n.z); return at(c[0] - dx, c[1] - dy, n.z); }
  function glide(to, ms) {
    anim = null;
    to = clampV(to);
    if (!ms || still()) { v = to; changed(); return; }
    anim = { from: v, to: to, t0: performance.now(), ms: ms };
    changed();
  }
  function step(now) {
    var a = anim;
    if (!a) return;
    var t = Math.max(0, Math.min(1, (now - a.t0) / a.ms)), e = eased(t);
    if (a.fling) {
      var k = 1 - Math.exp(-(now - a.t0) / 325);
      v = clampV(at(a.c[0] - a.vx * 325 * k, a.c[1] - a.vy * 325 * k, a.z));
      if (now - a.t0 > 1600 || (Math.abs(a.vx) + Math.abs(a.vy)) * Math.exp(-(now - a.t0) / 325) < 0.02) anim = null;
      return;
    }
    var z = a.from.z + (a.to.z - a.from.z) * e;
    var p = KIT.worldPx(a.from.lat, a.from.lon, z), q = KIT.worldPx(a.to.lat, a.to.lon, z);
    v = clampV(at(p[0] + (q[0] - p[0]) * e, p[1] + (q[1] - p[1]) * e, z));
    if (t >= 1) { v = clampV(a.to); anim = null; }
  }
  // The view a layer opens on: the wider one between the home and the two places it is measured from, or the home's.
  function opening(l) { return l === 'area' ? cfg.area : open ? { lat: cfg.near.lat, lon: cfg.near.lon, z: cfg.near.z } : cfg.near; }
  function middle(l, z) {
    if (l === 'area' || !open) { var o = opening(l); return [o.lat, o.lon]; }
    return KIT.centreOf(cfg.mid.front, cfg.mid.garden, z);
  }

  // ---- the address: the view where it is not the one the layer opens on, as the server reads it (pages/place.ts)
  // The opened map's address names the panel's hunt, for someone in two or more: the hunt its
  // page was drawn for, as main says it, so a reload draws the same hunt's stations and homes. Never the hunt its
  // address named: that may be one they aren't in, which the page was not drawn for.
  var HUNT = open ? (function () {
    var m = document.querySelector('main[data-several]'), h = m && m.getAttribute('data-hunt');
    return h && /^h_[a-z0-9]{10}$/.test(h) ? h : null;
  })() : null;
  function addr(o) {
    if (tab) return tabAddr(o);
    var l = o.layer || st.layer, vv = o.view || v, q, path, hash = '';
    if (open) {
      q = new URLSearchParams();
      path = cfg.path;
      if (l !== 'aerial') q.set('place', l);
      if (o.noise !== undefined ? o.noise : st.noise) q.set('noise', '1');
      if (o.flood !== undefined ? o.flood : st.flood) q.set('flood', '1');
    } else {
      var u = new URL(location.href);
      q = u.searchParams;
      path = u.pathname;
      hash = u.hash;
      q.delete('zoom');
      q.delete('at');
      if (l === 'aerial') q.delete('place'); else q.set('place', l);
    }
    // The opened map's wider view always says its zoom: it opens fitted to the frame it is in (fitted), and a reload, Back
    // or the trail must bring the view he had, though a card open under the map has made its frame smaller since.
    var oz = open && l === 'area' ? -1 : opening(l).z;
    KIT.viewWords({ lat: vv.lat, lon: wrapLon(vv.lon), z: vv.z }, oz, middle(l, vv.z)).forEach(function (w) { q.set(w[0], w[1]); });
    var tap = o.tap !== undefined ? o.tap : st.tap;
    if (open && tap && l === 'area') q.set('tap', tap);
    if (open && HUNT) q.set('c', HUNT);
    var s = q.toString();
    return path + (s ? '?' + s : '') + hash;
  }
  // Between Aerial and Map the view stays; the wider view opens on its own, and from it the map opens on the home again.
  function viewFor(l) { return l === st.layer || (l !== 'area' && st.layer !== 'area') ? v : opening(l); }
  // The opened map's wider view opens on the home at the zoom that fits the nearest of his other homes (KIT.fitZoom): the
  // server fits them in the smallest frame, and here they are fitted in the frame there is, clear of the panel that lies
  // over the map's left on a Mac. Only where the view is not in the address: the page opened without one, or the wider
  // view shown in place.
  var asked = open && /[?&](zoom|at)=/.test(location.search);
  function fitted() {
    var padX, ctl = wrap.querySelector('.om-ctl');
    if (ctl && ctl.getClientRects().length) {
      var cr = ctl.getBoundingClientRect(), mr = root.getBoundingClientRect();
      if (cr.right > mr.left && cr.left < mr.right && cr.bottom > mr.top && cr.top < mr.bottom) padX = Math.max(48, cr.right - mr.left + 16);
    }
    return { lat: cfg.area.lat, lon: cfg.area.lon, z: KIT.fitZoom([cfg.area.lat, cfg.area.lon], feat.others.map(function (o) { return o.at; }), { w: W, h: H }, padX) };
  }
  function same(a, b) { return !!a && !!b && Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(wrapLon(a.lon) - wrapLon(b.lon)) < 1e-7 && Math.abs(a.z - b.z) < 1e-6; }
  var wrote = '';
  function write() {
    if (!cfg.url || !root.isConnected) return;
    var a = addr({}), here = location.pathname + location.search + location.hash;
    if (tab) tabRemember(a);
    if (a === here || a === wrote) return;
    wrote = a;
    try { history.replaceState(history.state, '', a); } catch (e) { return; }
    // The trail keeps this step's address (lib/html.ts TRAIL), and a home shown beside a list keeps its own (LIVE).
    document.dispatchEvent(new CustomEvent('shown', { detail: false }));
  }

  // ---- tiles
  // The frame and a margin of a quarter of a tile all round: the tiles asked for, and where a layer must show to be asked.
  function fillBox() { return { w: W + 64, h: H + 64 }; }
  function wanted() {
    var out = [], area = st.layer === 'area';
    // Of the stack, only what shows: a layer under one that shows over all the frame is not asked for (KIT.shown).
    KIT.shown(cfg.stacks[st.layer] || [], v, fillBox()).forEach(function (s) { out.push({ key: 'b:' + s.name, spec: s, cls: 'tl b', box: '' }); });
    if (open) {
      if (!area && st.noise && cfg.noise) out.push({ key: 'n', spec: cfg.noise, cls: 'tl', box: ' ov-noise' });
      if (!area && st.flood && cfg.flood) out.push({ key: 'f', spec: cfg.flood, cls: 'tl', box: ' ov-flood' });
    } else if (!area && cfg.flood && feat.flood && CLIP) out.push({ key: 'k', spec: cfg.flood, cls: 'tl', box: ' fk', clip: true });
    return out;
  }
  function layout(prune) {
    if (served && !near) return;
    var want = wanted(), keys = want.map(function (w) { return w.key; });
    want.forEach(function (w) {
      if (layers.some(function (x) { return x.key === w.key; })) return;
      var L = { key: w.key, spec: w.spec, cls: w.cls, clip: !!w.clip, el: document.createElement('div'), cur: null, old: [] };
      L.el.className = 'ly' + w.box;
      layers.push(L);
    });
    var now = performance.now(), fill = now - fillAt > 90 || !anim;
    if (fill) fillAt = now;
    layers.forEach(function (L) {
      L.gone = keys.indexOf(L.key) < 0;
      if (L.gone) return;
      var tz = KIT.tileZoom(L.spec, v.z);
      if (tz < 0) { if (L.cur) { L.old.push(L.cur); L.cur = null; } L.old.forEach(drop); L.old = []; }
      else if (!L.cur || L.cur.tz !== tz) {
        if (L.cur) L.old.push(L.cur);
        L.cur = level(L, tz);
        while (L.old.length > 2) drop(L.old.shift());
        fill = true;
      }
      L.old.forEach(place);
      if (L.cur) { place(L.cur); if (fill) fillLevel(L, prune); }
      if (L.clip) clip(L);
    });
    // A layer of the stack now under one that shows over all the frame stays as it is, under it, until that one has its
    // tiles. One of another stack (switched from) goes at once, as an overlay switched off does: it would be drawn in the
    // look of the stack switched to (grey, or dark), which is not its own.
    var ready = layers.every(function (x) { return x.gone || !x.cur || x.cur.done; });
    var stack = cfg.stacks[st.layer] || [];
    layers = layers.filter(function (L) {
      if (!L.gone) return true;
      if (!ready && L.cls === 'tl b' && stack.some(function (s) { return s.name === L.spec.name; })) { L.old.concat(L.cur ? [L.cur] : []).forEach(place); return true; }
      L.el.remove();
      return false;
    });
    layers = layers.filter(function (L) { return L.gone; }).concat(keys.map(function (k) { return layers.filter(function (x) { return x.key === k; })[0]; }));
    layers.forEach(function (L, i) { if (pane.children[i] !== L.el) pane.insertBefore(L.el, pane.children[i] || null); });
    // The server's own tiles stay until the script's cover the frame, or until the view or what is on it changes.
    if (served && ready) unserve();
  }
  function level(L, tz) {
    var a = centrePx(tz), el = document.createElement('div');
    el.className = 'lv';
    L.el.appendChild(el);
    return { tz: tz, ax: a[0], ay: a[1], c0: Math.floor(a[0] / 256), r0: Math.floor(a[1] / 256), el: el, tiles: {}, m: 0 };
  }
  function drop(lv) { lv.el.remove(); }
  // A level's place: its anchor, in the copy of the world nearest the middle of the frame, where it falls now.
  function place(lv) {
    var s = Math.pow(2, v.z - lv.tz), size = 256 * Math.pow(2, lv.tz), c = centrePx(lv.tz);
    lv.m = Math.round((c[0] - lv.ax) / size);
    lv.el.style.transform = 'translate(' + ((lv.ax + lv.m * size - c[0]) * s).toFixed(2) + 'px,' + ((lv.ay - c[1]) * s).toFixed(2) + 'px) scale(' + s + ')';
  }
  // The tiles of the frame and a margin, the very ones the server lays out for a frame (KIT.tilesFor); those far
  // outside it are let go. A tile is a pixel wider than its place, so no seam shows between two at any scale.
  function fillLevel(L, prune) {
    var lv = L.cur, k = Math.pow(2, lv.tz), need = {}, keep = {};
    KIT.tilesFor(L.spec, v, fillBox()).forEach(function (t) {
      var col = t.ux - lv.m * k, key = col + ',' + t.y;
      need[key] = 1;
      if (lv.tiles[key]) return;
      var img = document.createElement('img'), rec = { img: img, ok: 0 };
      img.className = L.cls;
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.style.left = (col * 256 - lv.ax) + 'px';
      img.style.top = (t.y * 256 - lv.ay) + 'px';
      img.style.width = img.style.height = '257px';
      img.onload = img.onerror = function () { rec.ok = 1; loaded(L); };
      img.src = '/tiles/' + L.spec.name + '/' + t.z + '/' + t.x + '/' + t.y;
      lv.tiles[key] = rec;
      lv.el.appendChild(img);
    });
    if (prune) {
      KIT.tilesFor(L.spec, v, { w: 3 * W + 512, h: 3 * H + 512 }).forEach(function (t) { keep[(t.ux - lv.m * k) + ',' + t.y] = 1; });
      Object.keys(lv.tiles).forEach(function (key) { if (!keep[key]) { lv.tiles[key].img.remove(); delete lv.tiles[key]; } });
    }
    lv.need = need;
    loaded(L);
  }
  // Once the new level has every tile of the frame, the levels under it go; and once every layer has, the server's own tiles.
  function loaded(L) {
    var lv = L.cur;
    if (!lv || !lv.need) return;
    for (var key in lv.need) if (!lv.tiles[key] || !lv.tiles[key].ok) return;
    lv.done = 1;
    if (L.old.length) { L.old.forEach(drop); L.old = []; }
    if (layers.every(function (x) { return x.gone || !x.cur || x.cur.done; })) { if (served) unserve(); if (layers.some(function (x) { return x.gone; })) changed(); }
  }
  function unserve() {
    if (!served) return;
    served = false;
    root.querySelectorAll(':scope>img.tl,:scope>.cv').forEach(function (e) { e.remove(); });
  }
  // The figure's flood mark: the flood map seen through the plot, if it was read, and 20 m round the front, if the street was.
  function clip(L) {
    var d = '', ox = W / 2, oy = H / 2;
    var pt = function (p) { return (p[0] + ox).toFixed(1) + ' ' + (p[1] + oy).toFixed(1); };
    var sign = 1;
    if (feat.flood.plot && feat.ring) {
      var ps = feat.ring.map(function (ll) { return KIT.project(v, ll); }), a = 0;
      for (var i = 0, j = ps.length - 1; i < ps.length; j = i++) a += (ps[j][0] - ps[i][0]) * (ps[j][1] + ps[i][1]);
      sign = a < 0 ? -1 : 1;
      d += 'M' + ps.map(pt).join('L') + 'Z';
    }
    if (feat.flood.near) {
      var h = KIT.project(v, feat.home), r = 20 / KIT.metresPerPixel(v.lat, v.z);
      var c = [[h[0] - r, h[1] - r], [h[0] + r, h[1] - r], [h[0] + r, h[1] + r], [h[0] - r, h[1] + r]];
      // The same way round as the plot's outline, so the two are one shape where they meet.
      if (sign > 0) c.reverse();
      d += 'M' + c.map(pt).join('L') + 'Z';
    }
    var p = d ? 'path("' + d + '")' : 'inset(50%)';
    L.el.style.clipPath = p;
    L.el.style.webkitClipPath = p;
  }

  // ---- the drawing, the scale bar, the credit, the switch and the sheet
  function drawn() {
    var box = { w: Math.min(W, cfg.box.w), h: Math.min(H, cfg.box.h) };
    var flood = !open && !CLIP ? cfg.flood : null;
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('viewBox', (-W / 2) + ' ' + (-H / 2) + ' ' + W + ' ' + H);
    svg.style.left = '0px';
    svg.style.top = '0px';
    // The scale bar and the credit first, so that the drawing's words keep clear of them where they now are.
    var scl = root.querySelector('svg.scl'), bar = KIT.scaleSvg(v.lat, v.z);
    if (scl && scl.__was !== bar) { var t = document.createElement('template'); t.innerHTML = bar; var nb = t.content.firstChild; nb.__was = bar; scl.replaceWith(nb); }
    var attr = root.querySelector('.attr'), words = KIT.creditText(credit(), feat, st);
    if (attr && attr.textContent !== words) attr.textContent = words;
    // The words of the drawing keep clear of what lies over the opened map, where it is on the screen: the + and − box,
    // the scale bar, the credit, and the sheet: its rounded edge over the map's foot on a phone, its panel on a Mac.
    // The figure's too: its numbers kept clear of nothing, and "2" sat under the credit.
    var keep = [], zm = whole ? root.querySelector('.zm') : null, mr = root.getBoundingClientRect();
    var clearOf = function (e, pad, cut) {
      if (!e || !e.getClientRects().length) return;
      var r = e.getBoundingClientRect(), x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
      if (cut) { x0 = Math.max(x0, mr.left); y0 = Math.max(y0, mr.top); x1 = Math.min(x1, mr.right); y1 = Math.min(y1, mr.bottom); }
      if (x1 <= x0 || y1 <= y0) return;
      keep.push({ x0: x0 - mr.left - W / 2 - pad, y0: y0 - mr.top - H / 2 - pad, x1: x1 - mr.left - W / 2 + pad, y1: y1 - mr.top - H / 2 + pad });
    };
    clearOf(root.querySelector('svg.scl'), 4);
    if (attr && attr.textContent) clearOf(attr, 4);
    if (whole) {
      clearOf(zm, 6);
      if (open) {
        clearOf(wrap.querySelector('.om-ctl'), 4, true);
        clearOf(wrap.querySelector('.om-sheet'), 4, true);
      } else TAB.over.forEach(function (sel) { clearOf(wrap.querySelector(sel), 4, true); });
    }
    // A page that came with the sun on keeps the dots it came with until their script is there, or the map is moved.
    if (began && !SUN && svg.__was === undefined && inSun() && same(v, v0)) return;
    var html = tab ? tabDraw(keep) : KIT.draw(feat, st, v, box, { w: W, h: H }, flood, function (t) { return addr({ tap: t }); }, keep);
    if (html !== svg.__was) { svg.innerHTML = html; svg.__was = html; }
    if (tab) tabPanel();
    if (SUN && inSun()) SUN.drawn();
  }
  // What shows in the frame, as the server credits it (pages/place.ts creditsOf): the stack's layers that show, then what is laid over it.
  function credit() {
    var frame = { w: W, h: H }, area = st.layer === 'area', stack = cfg.stacks[st.layer] || [];
    var out = KIT.shown(stack, v, frame).map(function (s) { return s.credit; });
    layers.forEach(function (L) { if (!L.clip && !L.gone && L.cls !== 'tl b' && KIT.tilesFor(L.spec, v, frame).length) out.push(L.spec.credit); });
    if (!open && !area && cfg.flood && feat.flood && KIT.tilesFor(cfg.flood, v, frame).length) out.push('flood, Bron: VMM');
    return out.join(', ');
  }
  function on(w) {
    var area = st.layer === 'area', noise = !area && st.noise && !!cfg.noise, flood = !area && st.flood && !!cfg.flood;
    if (w === 'noise') return noise;
    if (w === 'flood') return flood;
    if (w === 'overlay') return noise || flood;
    if (w === 'ways') return !area && !noise && !flood;
    if (w === 'far') return (noise || flood) && [noise && cfg.noise, flood && cfg.flood].every(function (s) { return !s || KIT.tileZoom(s, v.z) < 0; });
    if (w === 'area') return area;
    if (w === 'aerial') return st.layer === 'aerial';
    return false;
  }
  function sheet() {
    if (tab) { tabSheet(); zoomButtons(); return; }
    var area = st.layer === 'area';
    root.classList.toggle('base', st.layer !== 'aerial');
    root.classList.toggle('grey', area);
    // The map's name is its first line: an iPhone stops on the line, not the group.
    var aria = open ? [cfg.aria[st.layer], on('noise') ? cfg.aria.noise : '', on('flood') ? cfg.aria.flood : ''].filter(Boolean).join(', ') : cfg.aria[st.layer];
    var named = root.querySelector('.mname');
    if (aria && named && named.textContent !== aria) named.textContent = aria;
    wrap.querySelectorAll('[data-when]').forEach(function (e) {
      var show = on(e.getAttribute('data-when')) && !(e.hasAttribute('data-nearest') && !e.textContent);
      if (e.hidden === show) e.hidden = !show;
    });
    wrap.querySelectorAll('.sw a').forEach(function (a) {
      var l = layerOf(a), is = l === st.layer;
      a.classList.toggle('on', is);
      if (is) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      if (open) a.setAttribute('href', addr({ layer: l, view: viewFor(l), tap: null }));
    });
    wrap.querySelectorAll('.tg a').forEach(function (a) {
      var which = toggleOf(a), is = on(which);
      a.classList.toggle('on', is);
      a.setAttribute('aria-pressed', is ? 'true' : 'false');
      var o = { tap: null };
      if (area) { o.layer = 'map'; o.view = opening('map'); o[which] = true; } else o[which] = !is;
      a.setAttribute('href', addr(o));
    });
    if (slot || (area && st.tap && cards[st.tap])) {
      if (!slot) { slot = document.createElement('div'); (wrap.querySelector('.om-sheet') || wrap).appendChild(slot); }
      var id = area && st.tap && cards[st.tap] ? st.tap : null;
      if (id) { if (slot.getAttribute('data-card') !== id) { slot.setAttribute('data-card', id); slot.innerHTML = cards[id]; } slot.hidden = false; }
      else slot.hidden = true;
    }
    var btn = wrap.querySelector('a.btn2');
    if (!open && btn && cfg.url) {
      var moved = KIT.viewWords({ lat: v.lat, lon: wrapLon(v.lon), z: v.z }, opening(st.layer).z, middle(st.layer, v.z));
      // What else its address says stays, the hunt (c) above all: in two hunts the map opened on another one without it.
      var to = btn.getAttribute('href').split('?'), path = to[0], q = new URLSearchParams(to[1] || '');
      ['place', 'zoom', 'at'].forEach(function (k) { q.delete(k); });
      if (st.layer !== 'aerial') q.set('place', st.layer);
      moved.forEach(function (w) { q.set(w[0], w[1]); });
      btn.setAttribute('href', path + (q.toString() ? '?' + q.toString() : ''));
    }
    zoomButtons();
  }
  function layerOf(a) { try { return new URL(a.getAttribute('href'), location.href).searchParams.get('place') || 'aerial'; } catch (e) { return 'aerial'; } }
  function toggleOf(a) { return /flood/i.test(a.textContent) ? 'flood' : 'noise'; }
  var zm = root.querySelector('.zm');
  function zoomButtons() {
    if (!zm) return;
    var zin = Math.min(cfg.zmax, KIT.pressed(v.z, 1)), zout = Math.max(zmin(), KIT.pressed(v.z, -1));
    var canIn = v.z < cfg.zmax - 1e-6 && (v.z < cfg.hold.z - 0.01 || inHold(v.lat, v.lon)), canOut = v.z > zmin() + 1e-6;
    var was = zm.__was, now = (canIn ? 1 : 0) + ',' + (canOut ? 1 : 0);
    if (was !== now) {
      zm.__was = now;
      zm.innerHTML = (canIn ? '<a aria-label="Closer">+</a>' : '<span class="off" aria-hidden="true">+</span>') + (canOut ? '<a aria-label="Further">−</a>' : '<span class="off" aria-hidden="true">−</span>');
    }
    var as = zm.querySelectorAll('a');
    if (canIn) as[0].setAttribute('href', addr({ view: { lat: v.lat, lon: v.lon, z: zin } }));
    if (canOut) as[canIn ? 1 : 0].setAttribute('href', addr({ view: { lat: v.lat, lon: v.lon, z: zout } }));
  }

  // ---- a frame: everything where the view says, at most once per frame of the screen
  function changed() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0;
    if (!root.isConnected) { stop(); return; }
    if (covered()) return;
    step(now);
    if (served && (v.lat !== v0.lat || v.lon !== v0.lon || v.z !== v0.z)) unserve();
    layout();
    drawn();
    if (anim) changed();
    clearTimeout(settleT);
    settleT = setTimeout(settle, anim ? 400 : 250);
  }
  function settle() {
    if (!root.isConnected || covered()) return;
    // Round the world and back: the same place, in the first copy of the world (a level finds its own copy: place).
    if (Math.abs(v.lon) > 180) v.lon = wrapLon(v.lon);
    layout(true);
    drawn();
    if (tab) tabSettle();
    sheet();
    write();
  }
  function stop() { clearTimeout(settleT); clearTimeout(hintT); if (ro) ro.disconnect(); if (io) io.disconnect(); }

  // ---- the map tab (pages/map.ts): his homes over the grey map, what is in view counted at its top as it moves, Best
  // here, and the card of a home he taps. Its spots come with the page, and with each list the filters bring (lib/html.ts
  // LIVE relist, then 'listed'). A tap on a spot, a number, a row or a card in the strip opens that home's card in place.
  var TAB = {
    // What lies over the map: its words keep clear of it all (keep); the spots under the panel and the strip are not in
    // view (cut), but those under a card he opened are: the counts do not change because he looked at one.
    cut: ['.ms', '.tm-top>.filters', '.tm-vw', '.tm-list'], over: ['.tm-top>.filters', '.tm-vw', '.tm-list', '.tm-card'],
    spots: [], list: [], best: [], lit: -1, bestOn: !!cfg.best, key: null, rows: {}, cards: {}, ask: 0, cardAsk: 0, was: '', sr: 0,
    // The towns whose homes hide their address (pages/map.ts), each a badge, and their lists, once a visit for these filters.
    towns: [], lists: {},
  };
  function wide() { return !!(window.matchMedia && matchMedia('(min-width:960px)').matches); }
  // The tab's other side: the sun over the same homes (pages/map-sun.ts). Its script comes when it is first asked for
  // (lib/scripts.ts) and takes the map over: SUN is what it does for this one (map/sun-tab.ts). over: its own drawing
  // lies over this map, which then rests. Until it is there the page stays as the server or Homes drew it.
  var SUN = null, SUNNY = ['sun', 'look', 'room', 'lay', 'back'], began = false;
  function inSun() { return tab && wrap.classList.contains('insun'); }
  function covered() { return !!(SUN && SUN.over); }
  // Homes or Sun, in place. The frame may be wider on the one than on the other: what is on the screen stays where it is. Where
  // the sun's sheet comes up over the foot of the map, the map goes up with it: what stood in the middle still does. The way back
  // takes it down by the same (raised: the frame, and by how much), since the panel of the homes fills in a moment after it is there.
  var raised = null;
  function turnTo(sun, id, link) {
    if (id) st.tap = id;
    if (sun === inSun()) { if (sun && SUN && id) SUN.pick(id, true); return; }
    var was = root.clientWidth, middle = function () { var r = tabFree(TAB.cut.concat('.tm-card')).r; return (r.y0 + r.y1) / 2; }, mid = middle();
    wrap.classList.toggle('insun', sun);
    wrap.classList.remove('from', 'best', 'carded');
    W = root.clientWidth;
    H = root.clientHeight;
    var down = middle() - mid;
    if (sun) raised = [W, H, down]; else if (raised && raised[0] === W && raised[1] === H) down = -raised[2];
    if (!covered()) { if (W !== was) { v = panned((was - W) / 2, 0); anim = null; } else glide(panned(0, down), 360); }
    st.town = null;
    TAB.key = null;
    TAB.was = '';
    if (sun) {
      if (SUN) SUN.on(id); else TAB.near = id;
      document.dispatchEvent(new CustomEvent('sunmap', { detail: link }));
    } else {
      // The home he looked at stays his: its card opens, where these filters have it, and the map comes to stand on it.
      var its = TAB.spots.filter(function (x) { return !!st.tap && (x[0] === st.tap || (x[6] || []).indexOf(st.tap) >= 0); })[0];
      tabOpen(its ? its[0] : null);
      if (SUN) SUN.off(was, its ? [its[1], its[2]] : null, down);
    }
    sheet();
    changed();
    write();
  }
  // The sun's script did not come, and there is no network to go to its page by: back to the homes.
  if (tab) document.addEventListener('sunless', function () { if (inSun() && !SUN) { turnTo(false); offline(); } });
  function readSpots() {
    var j = wrap.querySelector('script.tm-pts');
    try { var a = j ? JSON.parse(j.textContent) : []; return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function readTowns() {
    var j = wrap.querySelector('script.tm-towns');
    try { var a = j ? JSON.parse(j.textContent) : []; return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  if (tab) {
    began = inSun();
    TAB.spots = readSpots();
    TAB.towns = readTowns();
    // The list the page came with, for the towns its address names: kept, so it is not asked again.
    var tc0 = wrap.querySelector('.tm-card[data-town]');
    if (tc0) TAB.lists[tc0.getAttribute('data-town')] = tc0.innerHTML;
    // The rows the page came with, for the best in view as the server saw it: kept, so the same ten are not asked again.
    var ol0 = wrap.querySelector('.tm-rows[data-ids]');
    if (ol0) { TAB.key = ol0.getAttribute('data-ids'); TAB.rows[TAB.key] = ol0.innerHTML; }
  }
  function fmt(k) { return String(k).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  // The part of the map nothing lies over, in the view's pixels round its middle: a band across the frame (the panel and
  // the bar at the top, the strip at the foot) ends it; anything else (the Mac's panel, in its corner) is left out of it
  // where it lies (hide). Only what is shown counts.
  function tabFree(sels) {
    var mr = root.getBoundingClientRect(), r = { x0: -W / 2, y0: -H / 2, x1: W / 2, y1: H / 2 }, hide = [];
    sels.forEach(function (sel) {
      var e = wrap.querySelector(sel);
      if (!e || e.hidden || !e.getClientRects().length) return;
      var b = e.getBoundingClientRect();
      var k = { x0: b.left - mr.left - W / 2, y0: b.top - mr.top - H / 2, x1: b.right - mr.left - W / 2, y1: b.bottom - mr.top - H / 2 };
      if (k.x1 <= r.x0 || k.x0 >= r.x1 || k.y1 <= r.y0 || k.y0 >= r.y1 || k.x1 - k.x0 < 1 || k.y1 - k.y0 < 1) return;
      // 12 px clear of it, so a number in view is whole.
      if (k.x1 - k.x0 >= W * 0.8 && k.y0 <= r.y0 + 24) r.y0 = Math.max(r.y0, k.y1 + 12);
      else if (k.x1 - k.x0 >= W * 0.8 && k.y1 >= r.y1 - 24) r.y1 = Math.min(r.y1, k.y0 - 12);
      else hide.push(k);
    });
    return { r: r, hide: hide };
  }
  // Where the tab opens without a view in its address: every spot in the free part of the frame, 24 px in from its edges;
  // where a panel lies in a corner, under it or beside it, whichever brings them closer, and of two as close the larger.
  function tabFit() {
    var f = tabFree(TAB.cut), pts = TAB.spots.map(function (s) { return [s[1], s[2]]; }), room = [f.r];
    var area = function (q) { return Math.max(0, q.x1 - q.x0) * Math.max(0, q.y1 - q.y0); };
    f.hide.forEach(function (k) {
      room = room.reduce(function (all, r) {
        return all.concat([{ x0: r.x0, y0: Math.max(r.y0, k.y1), x1: r.x1, y1: r.y1 }, { x0: Math.max(r.x0, k.x1), y0: r.y0, x1: r.x1, y1: r.y1 }]);
      }, []).filter(area);
    });
    if (!room.length) room = [f.r];
    return room.sort(function (a, b) { return area(b) - area(a); }).map(function (r) {
      var pad = Math.min(24, (r.x1 - r.x0) / 4, (r.y1 - r.y0) / 4);
      return KIT.fitAll(pts, { x0: r.x0 + pad, y0: r.y0 + pad, x1: r.x1 - pad, y1: r.y1 - pad }, 8, 16);
    }).reduce(function (a, b) { return b.z > a.z ? b : a; });
  }
  // A view that holds none of the homes there are, nor a town whose homes hide their address, and nothing he opened: a map
  // that got away from him. The sun is looked at anywhere.
  function tabLost() {
    var f = tabFree(TAB.cut);
    return !inSun() && !st.tap && !st.town && TAB.spots.length > 0 && !KIT.spotsIn(TAB.spots, v, f.r, f.hide).length && !KIT.townsHere(TAB.towns, v, f.r, f.hide).length;
  }
  function tabDraw(keep) {
    var o = { tap: st.tap, best: TAB.best, lit: TAB.lit, towns: TAB.towns, town: st.town };
    if (inSun() && (SUN || began)) o.sun = SUN ? SUN.tone : function () { return 0; };
    return KIT.drawTab(TAB.spots, o, v, { w: W, h: H }, keep, null);
  }
  // The panel at the top: how many homes are in view and of which verdict, the best score, and on a Mac the scores'
  // spread; every frame he moves the map, written only where a number changed.
  function tabPanel() {
    var vw = wrap.querySelector('.tm-vw');
    if (!vw || inSun()) return;
    var f = tabFree(TAB.cut), s = KIT.inView(TAB.spots, v, f.r, f.hide);
    // The towns here whose homes hide their address: the line under the count, a link to their list.
    var here = KIT.townsHere(TAB.towns, v, f.r, f.hide), hk = here.map(function (x) { return x[0]; }).join(',');
    var key = s.homes + '|' + s.best + '|' + s.n.o + ',' + s.n.m + ',' + s.n.x + ',' + s.n.u + '|' + s.bins.join(',') + '|' + hk + '|' + (st.town || '');
    if (key === TAB.was && vw.__tm) return;
    TAB.was = key;
    vw.__tm = 1;
    var set = function (sel, words) { var e = vw.querySelector(sel); if (e && e.textContent !== words) e.textContent = words; };
    set('[data-n=homes]', fmt(s.homes));
    set('[data-n=word]', s.homes === 1 ? 'home in view' : 'homes in view');
    var b = vw.querySelector('.tm-best');
    if (b) { b.hidden = s.best === null; set('.tm-best b', s.best === null ? '' : String(s.best)); }
    ['o', 'm', 'x', 'u'].forEach(function (t) {
      set('[data-n=' + t + ']', fmt(s.n[t] || 0));
      var i = vw.querySelector('.tm-bar .' + t);
      if (i) { i.style.flexGrow = String(s.n[t] || 0); i.hidden = !s.n[t]; }
    });
    var line = vw.querySelector('.tm-hid');
    if (line) {
      var said = KIT.hiddenWords(here), sp = line.querySelector('span'), dot = line.querySelector('.tm-ho');
      if (line.hidden !== !said) line.hidden = !said;
      if (sp && sp.textContent !== said) sp.textContent = said;
      if (dot) dot.hidden = !here.some(function (x) { return x[4].indexOf('o') >= 0; });
      line.setAttribute('data-towns', hk);
      line.setAttribute('href', tabAddr({ town: hk || null, tap: null }));
    }
    var hist = vw.querySelector('.tm-hist');
    if (hist && hist.getClientRects().length) {
      var most = Math.max.apply(null, [1].concat(s.bins));
      Array.prototype.forEach.call(hist.children, function (i, k) { i.style.height = ((s.bins[k] || 0) / most * 100).toFixed(0) + '%'; i.className = s.tone[k] || 'x'; });
    }
  }
  // As the map settles: the best in view, numbered on the map when Best here is on, and their rows (the Mac's pane, the
  // phone's strip) fetched once for each ten.
  function tabSettle() {
    if (inSun()) return;
    var f = tabFree(TAB.cut);
    var want = TAB.bestOn || wide() ? KIT.bestOf(TAB.spots, v, f.r, f.hide, 10) : [];
    var best = TAB.bestOn ? want : [], again = best.join() !== TAB.best.join();
    TAB.list = want;
    TAB.best = best;
    if (want.join() !== TAB.key) { TAB.key = want.join(); TAB.lit = -1; tabRows(want); again = true; }
    if (again) drawn();
  }
  function tabRows(ids) {
    var box = wrap.querySelector('.tm-rows'), key = ids.join(',');
    if (!box) return;
    var put = function (h) {
      box.innerHTML = h;
      box.scrollLeft = 0;
      var none = wrap.querySelector('.tm-none');
      if (none) none.hidden = !!ids.length;
    };
    if (!ids.length) { put(''); return; }
    if (TAB.rows[key] !== undefined) { put(TAB.rows[key]); return; }
    var m = ++TAB.ask;
    fetch(cfg.rows + '?' + ids.map(function (id) { return 'id=' + encodeURIComponent(id); }).join('&'), { credentials: 'same-origin', cache: 'no-store', headers: { 'x-live': '1' } })
      .then(function (r) { if (!r.ok || r.headers.get('x-live') !== '1') throw new Error('rows'); return r.text(); })
      .then(function (h) { TAB.rows[key] = h; if (m === TAB.ask && TAB.key === key) put(h); })
      .catch(function () {});
  }
  // A home's card, in place: from the page when it came with it, else fetched once a visit. Back and a reload bring it,
  // as the address names it (tap).
  function tabOpen(id) {
    var card = wrap.querySelector('.tm-card');
    // A home of the map closes a town's list; one of the list keeps it, to go back to.
    var onMap = !!id && TAB.spots.some(function (x) { return x[0] === id; });
    if (!id || onMap) st.town = null;
    st.tap = id || null;
    wrap.classList.toggle('carded', !!st.tap || !!st.town);
    if (card) {
      if (!st.tap) { card.hidden = true; card.removeAttribute('data-id'); card.removeAttribute('data-town'); }
      else if (card.getAttribute('data-id') !== st.tap) {
        var mine = st.tap, n = ++TAB.cardAsk, from = onMap ? '' : st.town || '', ck = mine + (from ? '|' + from : '');
        card.setAttribute('data-id', mine);
        card.removeAttribute('data-town');
        card.hidden = false;
        card.setAttribute('aria-busy', 'true');
        var put = function (h) { if (n !== TAB.cardAsk) return; card.innerHTML = h; card.removeAttribute('aria-busy'); card.scrollTop = 0; reveal(mine); };
        if (TAB.cards[ck] !== undefined) put(TAB.cards[ck]);
        else {
          card.innerHTML = '<div class="tm-wait" aria-hidden="true"></div>';
          var sp = TAB.spots.filter(function (x) { return x[0] === mine; })[0];
          fetch(cfg.card + encodeURIComponent(mine) + '?n=' + (sp ? sp[4].length : 1) + (from ? '&town=' + from : ''), { credentials: 'same-origin', cache: 'no-store', headers: { 'x-live': '1' } })
            .then(function (r) { if (!r.ok || r.headers.get('x-live') !== '1') throw new Error('card'); return r.text(); })
            .then(function (h) { TAB.cards[ck] = h; put(h); })
            .catch(function (e) { if (n !== TAB.cardAsk) return; if (e instanceof TypeError) { tabOpen(null); offline(); } else location.href = tabAddr({ tap: mine }); });
        }
      }
    }
    var i = TAB.best.indexOf(st.tap);
    if (i >= 0 && i !== TAB.lit) { TAB.lit = i; strip(i); }
    drawn();
    write();
  }
  // On a phone the card rises over the map's foot: the home it is of glides into the band between the panel and the
  // card, where it is not in it already, so he sees which home it is. A town's list does the same with its badge.
  function reveal(id) {
    var s = TAB.spots.filter(function (x) { return x[0] === id; })[0];
    if (s && id === st.tap) towards([s[1], s[2]]);
  }
  function towards(ll) {
    var card = wrap.querySelector('.tm-card'), vw = wrap.querySelector('.tm-vw');
    if (wide() || !card || card.hidden) return;
    var mr = root.getBoundingClientRect(), top = (vw ? vw.getBoundingClientRect().bottom : mr.top) - mr.top - H / 2, bottom = card.getBoundingClientRect().top - mr.top - H / 2;
    if (bottom - top < 80) return;
    var p = KIT.project(v, ll), x = Math.max(-W / 2 + 40, Math.min(W / 2 - 40, p[0]));
    if (p[1] >= top + 40 && p[1] <= bottom - 40 && x === p[0]) return;
    var c = centrePx(v.z);
    glide(at(c[0] + p[0] - x, c[1] + p[1] - (top + bottom) / 2, v.z), 300);
  }
  // The phone's strip, on the card of number i.
  function strip(i) {
    var ol = wrap.querySelector('.tm-rows');
    if (!ol || wide() || !ol.children[i]) return;
    var li = ol.children[i], r = ol.getBoundingClientRect(), b = li.getBoundingClientRect();
    ol.scrollLeft += b.left + b.width / 2 - (r.left + r.width / 2);
  }
  // A town's homes whose ads hide their address (its badge or the line tapped), listed in place where a card opens: from
  // the page when it came with it, else fetched once a visit for these filters. Back and a reload bring it (town).
  function tabTown(pcs) {
    var card = wrap.querySelector('.tm-card');
    st.town = pcs || null;
    st.tap = null;
    wrap.classList.toggle('carded', !!st.town);
    if (card) {
      if (!st.town) { card.hidden = true; card.removeAttribute('data-id'); card.removeAttribute('data-town'); }
      else if (card.getAttribute('data-town') !== st.town || card.hasAttribute('data-id')) {
        var mine = st.town, n = ++TAB.cardAsk;
        card.removeAttribute('data-id');
        card.setAttribute('data-town', mine);
        card.hidden = false;
        card.setAttribute('aria-busy', 'true');
        // One town's list (its badge): the badge glides into view above it, lit. The line's towns are in view already.
        var one = TAB.towns.filter(function (t) { return t[0] === mine; })[0];
        var put = function (h) { if (n !== TAB.cardAsk) return; card.innerHTML = h; card.removeAttribute('aria-busy'); card.scrollTop = 0; if (one && st.town === mine) towards([one[2], one[3]]); };
        if (TAB.lists[mine] !== undefined) put(TAB.lists[mine]);
        else {
          card.innerHTML = '<div class="tm-wait" aria-hidden="true"></div>';
          var u = new URL(location.href), q = u.searchParams;
          ['zoom', 'at', 'best', 'tap', 'town', 'last'].forEach(function (k) { q.delete(k); });
          q.set('town', mine);
          fetch(cfg.towns + '?' + q.toString(), { credentials: 'same-origin', cache: 'no-store', headers: { 'x-live': '1' } })
            .then(function (r) { if (!r.ok || r.headers.get('x-live') !== '1') throw new Error('towns'); return r.text(); })
            .then(function (h) { TAB.lists[mine] = h; put(h); })
            .catch(function (e) { if (n !== TAB.cardAsk) return; if (e instanceof TypeError) { tabTown(null); offline(); } else location.href = tabAddr({ town: mine, tap: null }); });
        }
      }
    }
    TAB.was = '';
    drawn();
    write();
  }
  // The spot nearest to a point of the frame, within reach of a finger; more: how much further a large mark reaches.
  function tabNear(px, py, reach, more) {
    var at = KIT.projector(v), best = null, bd = reach;
    TAB.spots.forEach(function (s) {
      var p = at([s[1], s[2]]), d = Math.hypot(p[0] - px, p[1] - py) - (more ? more(s) : 0);
      if (d < bd) { bd = d; best = s[0]; }
    });
    return best;
  }
  // A tap on the map: a town's badge, else the spot under it, the nearest within 23 px, a large mark or a number before a
  // dot beside it.
  function tabTap(px, py) {
    if (inSun()) { if (SUN) SUN.tap(tabNear(px, py, 24)); return; }
    var tw = KIT.townAt(TAB.towns, v, { w: W, h: H }, px, py, st.town);
    if (tw) { tabTown(tw === st.town ? null : tw); return; }
    var best = tabNear(px, py, 23, function (s) { return TAB.best.indexOf(s[0]) >= 0 || s[4].charAt(0) === 'o' || (s[3] & 1) ? 6 : 0; });
    if (best !== null) tabOpen(best === st.tap ? null : best);
    else if (st.tap) tabOpen(null);
    else if (st.town) tabTown(null);
  }
  function tabAddr(o) {
    var u = new URL(location.href), q = u.searchParams, vv = o.view || v, sun = o.sun !== undefined ? o.sun : inSun();
    ['zoom', 'at', 'best', 'tap', 'town', 'last'].forEach(function (k) { q.delete(k); });
    q.set('zoom', String(Math.round(vv.z * 100) / 100));
    q.set('at', Number(vv.lat.toFixed(6)) + ',' + Number(wrapLon(vv.lon).toFixed(6)));
    if (!sun && (o.best !== undefined ? o.best : TAB.bestOn)) q.set('best', '1');
    var t = o.tap !== undefined ? o.tap : st.tap;
    if (t) q.set('tap', t);
    var tw = o.town !== undefined ? o.town : st.town;
    if (tw && !sun) q.set('town', tw);
    // The sun's own words: how the drawing is turned, the moment, the room, the layers.
    var its = sun ? (SUN && inSun() ? SUN.words() : { sun: q.get('sun') || 'now', look: q.get('look'), room: q.get('room'), lay: q.get('lay'), back: q.get('back') }) : {};
    SUNNY.forEach(function (k) { if (its[k]) q.set(k, its[k]); else q.delete(k); });
    return u.pathname + '?' + q.toString();
  }
  // The tab brings back the map as he left it: the view, Best here and the card, for the filters it was left with
  // (pages/map.ts toLastMap). The page's own cookie, so not HttpOnly; it names nothing but these: never the list's
  // hunt, which the tab's own link names.
  function tabRemember(a) {
    var q = new URLSearchParams(a.split('?')[1] || '');
    q.delete('c');
    try { document.cookie = 'house_map=' + encodeURIComponent(q.toString()) + '; Path=/all/map; Max-Age=31536000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : ''); } catch (e) {}
  }
  function tabSheet() {
    var sun = inSun();
    root.classList.add('grey');
    wrap.classList.toggle('best', TAB.bestOn && !sun);
    wrap.classList.toggle('carded', !sun && (!!st.tap || !!st.town));
    wrap.querySelectorAll('.ms-sw a').forEach(function (a, i) {
      var is = !!i === sun;
      a.classList.toggle('on', is);
      if (is) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      a.setAttribute('href', tabAddr({ sun: !!i }));
    });
    var b = wrap.querySelector('[data-best]');
    if (b) { b.setAttribute('aria-pressed', TAB.bestOn ? 'true' : 'false'); b.setAttribute('href', tabAddr({ best: !TAB.bestOn, tap: null })); }
  }
  if (tab) {
    wrap.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('a[data-best],a.tm-x,.tm-rows a,a.tm-hid,a.tm-back,.tm-trows a,.ms-sw a,a[data-sun-of]');
      if (!a || !wrap.contains(a)) return;
      e.preventDefault();
      if (a.hasAttribute('data-sun-of')) { turnTo(true, a.getAttribute('data-sun-of'), a.href); return; }
      if (a.closest('.ms-sw')) { turnTo(!!a.previousElementSibling, null, a.href); return; }
      if (a.hasAttribute('data-best')) { TAB.bestOn = !TAB.bestOn; TAB.key = null; TAB.was = ''; sheet(); drawn(); tabSettle(); write(); return; }
      if (a.classList.contains('tm-x')) { if (st.town) tabTown(null); else tabOpen(null); return; }
      if (a.classList.contains('tm-hid')) { var pcs = a.getAttribute('data-towns'); if (pcs) tabTown(pcs === st.town && !st.tap ? null : pcs); return; }
      if (a.classList.contains('tm-back')) { tabTown(st.town); return; }
      var t = null;
      try { t = new URL(a.getAttribute('href'), location.href).searchParams.get('tap'); } catch (x) {}
      if (t) tabOpen(t);
    });
    // The Mac's pane: the row under the pointer lights its number.
    wrap.addEventListener('mouseover', function (e) {
      var li = e.target.closest && e.target.closest('.tm-rows>li'), i = li ? Array.prototype.indexOf.call(li.parentNode.children, li) : -1;
      if (i !== TAB.lit && TAB.bestOn) { TAB.lit = i; drawn(); }
    });
    // The phone's strip: the card in its middle lights its number.
    wrap.addEventListener('scroll', function (e) {
      var ol = e.target;
      if (!ol || !ol.classList || !ol.classList.contains('tm-rows') || wide() || TAB.sr) return;
      TAB.sr = requestAnimationFrame(function () {
        TAB.sr = 0;
        var r = ol.getBoundingClientRect(), mid = r.left + r.width / 2, k = -1, bd = 1e9;
        Array.prototype.forEach.call(ol.children, function (li, i) { var b = li.getBoundingClientRect(), d = Math.abs(b.left + b.width / 2 - mid); if (d < bd) { bd = d; k = i; } });
        if (k !== TAB.lit) { TAB.lit = k; drawn(); }
      });
    }, true);
    // New filters, in place: their homes, the view kept, no card open (lib/html.ts relist).
    document.addEventListener('listed', function (e) {
      var sec = wrap.querySelector('[data-relist]');
      if (!root.isConnected || !sec || e.target !== sec) return;
      TAB.spots = readSpots();
      TAB.towns = readTowns();
      TAB.lists = {};
      TAB.key = null;
      TAB.was = '';
      if (!inSun()) st.tap = null;
      st.town = null;
      var card = wrap.querySelector('.tm-card');
      if (card) { card.hidden = true; card.removeAttribute('data-id'); card.removeAttribute('data-town'); }
      sheet();
      drawn();
      tabSettle();
      write();
    });
  }

  // ---- what he does
  function say(words, ms) {
    clearTimeout(hintT);
    hint.textContent = words;
    hint.hidden = false;
    hintT = setTimeout(function () { hint.hidden = true; }, ms || 1600);
  }
  // Asked for something with no network: the map he has stays, and says so. (An answer that is no good is another matter: then the
  // page itself is asked for, at the address of what he wanted.)
  function offline() {
    say('No connection', 3000);
    document.dispatchEvent(new CustomEvent('say', { detail: 'No connection' }));
  }
  function tell(how) { if (HINTS >= 2) return; HINTS++; say(how === 'wheel' ? 'Pinch, or hold ⌘ or Ctrl and scroll, to zoom the map' : 'Use two fingers to move the map'); }
  function held() { var now = Date.now(); if (HELD >= 2 || now - HELD_AT < 4000) return; HELD++; HELD_AT = now; say('Closer than this, the map is drawn round Belgium only'); }
  function layer(l) {
    if (l === st.layer) return;
    if (open && l === 'area' && feat.others.length) cfg.area = fitted();
    var to = viewFor(l);
    st.layer = l;
    if (l !== 'area') st.tap = null;
    if (l === 'area') loadOthers();
    sheet();
    if (to === v) changed(); else glide(to, 320);
  }
  function toggle(which) {
    if (st.layer === 'area') { st[which] = true; layer('map'); return; }
    st[which] = !on(which);
    sheet();
    changed();
  }
  function tapOther(id) {
    if (st.layer !== 'area') return;
    st.tap = id;
    sheet();
    changed();
  }
  function loadOthers() {
    if (!cfg.others || othersP) return;
    othersP = fetch(cfg.others, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error('others'); return r.json(); })
      .then(function (d) {
        feat.others = d.others || [];
        Object.keys(d.cards || {}).forEach(function (k) { cards[k] = d.cards[k]; });
        wrap.querySelectorAll('[data-nearest]').forEach(function (e) { e.textContent = d.nearest || ''; });
        cfg.others = null;
        // They came after the wider view was shown: a view still on its way to where it opens, or there, goes on to the fit.
        if (open && st.layer === 'area' && feat.others.length) {
          var was = cfg.area, going = same(v, was) || (anim && !anim.fling && same(anim.to, clampV(was)));
          cfg.area = fitted();
          if (going && !same(cfg.area, was)) glide(cfg.area, 320);
        }
        sheet();
        changed();
      })
      .catch(function () { othersP = null; });
  }
  function local(x, y) { var r = root.getBoundingClientRect(); return [x - r.left - r.width / 2, y - r.top - r.height / 2]; }
  function zoomBy(dz, px, py, ms) {
    if (covered()) { SUN.zoom(dz); return; }
    glide(zoomedAt(Math.max(zmin(), Math.min(cfg.zmax, KIT.pressed(v.z, dz))), px || 0, py || 0), ms === undefined ? 260 : ms);
  }
  function hitOther(px, py) {
    if (!open || st.layer !== 'area') return undefined;
    var best = null, bd = 23;
    feat.others.forEach(function (o) { var p = KIT.project(v, o.at), d = Math.hypot(p[0] - px, p[1] - py); if (d < bd) { bd = d; best = o.id; } });
    return best;
  }
  function tapped(px, py) {
    var now = performance.now();
    if (last && now - last.t < 300 && Math.hypot(px - last.x, py - last.y) < 30) { last = null; zoomBy(1, px, py); return; }
    last = { t: now, x: px, y: py };
    if (tab) { tabTap(px, py); return; }
    var hit = hitOther(px, py);
    if (hit !== undefined) tapOther(hit === st.tap ? null : hit);
  }
  var last = null;

  // Touch. T: the touches now on the map, what they started from.
  var T = null, track = [];
  function two(ts) { var a = local(ts[0].clientX, ts[0].clientY), b = local(ts[1].clientX, ts[1].clientY); return { m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; }
  function pinchFrom(ts) { var g = two(ts), c = centrePx(v.z); return { z: v.z, d: g.d, w: [c[0] + g.m[0], c[1] + g.m[1]] }; }
  root.addEventListener('touchstart', function (e) {
    // The + and − are buttons on the map: a finger on them taps them, as on any link.
    if (e.target.closest && e.target.closest('.zm,.attr')) { T = null; return; }
    anim = null;
    if (e.touches.length === 1) {
      var p = local(e.touches[0].clientX, e.touches[0].clientY);
      T = { x: p[0], y: p[1], moved: false, pan: whole ? { p: p, c: centrePx(v.z) } : null, pinch: null };
      track = [[performance.now(), p[0], p[1]]];
    } else if (e.touches.length === 2) {
      if (!e.cancelable) { T = null; return; }
      e.preventDefault();
      T = { moved: true, pinch: pinchFrom(e.touches) };
    }
  }, { passive: false });
  root.addEventListener('touchmove', function (e) {
    if (!T) return;
    if (T.pinch && e.touches.length >= 2) {
      if (e.cancelable) e.preventDefault();
      var g = two(e.touches), z = Math.max(zmin(), Math.min(cfg.zmax, T.pinch.z + Math.log2(g.d / T.pinch.d))), f = Math.pow(2, z - T.pinch.z);
      set(at(T.pinch.w[0] * f - g.m[0], T.pinch.w[1] * f - g.m[1], z));
      return;
    }
    if (e.touches.length !== 1) return;
    var p = local(e.touches[0].clientX, e.touches[0].clientY), dx = p[0] - T.x, dy = p[1] - T.y;
    if (!T.moved) {
      if (Math.hypot(dx, dy) < 8) return;
      T.moved = true;
      if (!whole && Math.abs(dx) > Math.abs(dy) * 1.5) tell('touch');
    }
    if (!T.pan) return;
    if (e.cancelable) e.preventDefault();
    var c = T.pan.c;
    set(at(c[0] - (p[0] - T.pan.p[0]), c[1] - (p[1] - T.pan.p[1]), v.z));
    track.push([performance.now(), p[0], p[1]]);
    if (track.length > 6) track.shift();
  }, { passive: false });
  root.addEventListener('touchend', function (e) {
    if (!T) return;
    if (T.pinch) {
      if (e.touches.length === 1 && whole) { var p0 = local(e.touches[0].clientX, e.touches[0].clientY); T = { moved: true, pan: { p: p0, c: centrePx(v.z) }, pinch: null }; track = []; }
      else if (!e.touches.length) T = null;
      return;
    }
    var t = T;
    T = null;
    if (t.moved) { if (t.pan) fling(); return; }
    if (!e.changedTouches.length || e.touches.length) return;
    if (e.cancelable) e.preventDefault();   // the tap is the map's: no click after it, and no page zoom
    var p = local(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    tapped(p[0], p[1]);
  }, { passive: false });
  root.addEventListener('touchcancel', function () { T = null; });
  // After a pan, the map goes on a little and slows, as a page does after a flick: no further than its frame is long, however
  // quick the flick, so the place he looked at is a drag away.
  function fling() {
    var a = track[0], b = track[track.length - 1];
    if (!a || !b || b[0] - a[0] < 10 || performance.now() - b[0] > 80) return;
    var vx = (b[1] - a[1]) / (b[0] - a[0]), vy = (b[2] - a[2]) / (b[0] - a[0]);
    var quick = Math.hypot(vx, vy), k = Math.min(1, Math.max(W, H) / 325 / quick);
    if (quick < 0.3 || still()) return;
    anim = { fling: true, t0: performance.now(), c: centrePx(v.z), z: v.z, vx: vx * k, vy: vy * k };
    changed();
  }

  // A mouse: a drag moves the map; a click on another home on the wider view is its link's (below).
  var M = null, dragged = 0;
  root.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target.closest && e.target.closest('.zm,.attr'))) return;
    anim = null;
    var p = local(e.clientX, e.clientY);
    M = { p: p, c: centrePx(v.z), moved: false, id: e.pointerId };
    track = [[performance.now(), p[0], p[1]]];
  });
  root.addEventListener('pointermove', function (e) {
    if (!M || e.pointerId !== M.id) return;
    // Let go where the map did not hear it (over a panel, outside the window): the mouse holds nothing any more.
    if (!(e.buttons & 1)) { M = null; root.classList.remove('dragging'); return; }
    var p = local(e.clientX, e.clientY);
    if (!M.moved) {
      if (Math.hypot(p[0] - M.p[0], p[1] - M.p[1]) < 4) return;
      M.moved = true;
      try { root.setPointerCapture(e.pointerId); } catch (x) {}
      root.classList.add('dragging');
    }
    set(at(M.c[0] - (p[0] - M.p[0]), M.c[1] - (p[1] - M.p[1]), v.z));
    track.push([performance.now(), p[0], p[1]]);
    if (track.length > 6) track.shift();
  });
  function up(e) {
    if (!M || e.pointerId !== M.id) return;
    var m = M;
    M = null;
    root.classList.remove('dragging');
    if (m.moved) { dragged = performance.now(); fling(); return; }
    if (e.target.closest && e.target.closest('svg.draw a')) return;
    var p = local(e.clientX, e.clientY);
    if (tab) { tapped(p[0], p[1]); return; }
    if (open && st.layer === 'area' && st.tap && hitOther(p[0], p[1]) === null) tapOther(null);
  }
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', function () { M = null; root.classList.remove('dragging'); });
  root.addEventListener('dblclick', function (e) {
    if (e.target.closest && e.target.closest('.zm,.attr')) return;
    e.preventDefault();
    var p = local(e.clientX, e.clientY);
    zoomBy(e.shiftKey ? -1 : 1, p[0], p[1]);
  });
  // In its own page the wheel zooms the map. In a page, the wheel scrolls the page, as anywhere else on it; a pinch
  // on a trackpad (the browser sends it with ctrl) or the wheel with ctrl or cmd held zooms the map.
  root.addEventListener('wheel', function (e) {
    if (!whole && !e.ctrlKey && !e.metaKey) { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) tell('wheel'); return; }
    e.preventDefault();
    anim = null;
    var p = local(e.clientX, e.clientY), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    set(zoomedAt(Math.max(zmin(), Math.min(cfg.zmax, v.z - dy * (e.ctrlKey ? 0.016 : 0.0032))), p[0], p[1]));
  }, { passive: false });
  // Safari's own pinch on a trackpad: gesture events, with no touches.
  var GS = null;
  root.addEventListener('gesturestart', function (e) { if (T) return; e.preventDefault(); var p = local(e.clientX, e.clientY); GS = { z: v.z, p: p }; });
  root.addEventListener('gesturechange', function (e) {
    if (!GS || T) return;
    e.preventDefault();
    set(zoomedAt(Math.max(zmin(), Math.min(cfg.zmax, GS.z + Math.log2(e.scale || 1))), GS.p[0], GS.p[1]));
  });
  root.addEventListener('gestureend', function () { GS = null; });
  // Taps on the controls: each does in place what its link does as a page.
  root.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (!a || !root.contains(a) || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.closest('.zm')) { e.preventDefault(); zoomBy(a.getAttribute('aria-label') === 'Closer' ? 1 : -1); return; }
    if (a.closest('svg.draw')) {
      e.preventDefault();
      if (performance.now() - dragged < 80) return;
      var t = null;
      try { t = new URL(a.getAttribute('href'), location.href).searchParams.get('tap'); } catch (x) {}
      tapOther(t);
    }
  });
  wrap.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.sw a,.tg a');
    if (!a || !wrap.contains(a) || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (a.closest('.sw')) layer(layerOf(a)); else toggle(toggleOf(a));
  });
  // The wider view's homes are fetched when it is about to be shown: a finger on its button is enough.
  wrap.addEventListener('pointerdown', function (e) { var a = e.target.closest && e.target.closest('.sw a'); if (a && layerOf(a) === 'area') loadOthers(); });

  var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () {
    var w = root.clientWidth, h = root.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    W = w;
    H = h;
    v = clampV(v);
    changed();
  }) : null;
  if (ro) ro.observe(root);
  // Until the map comes near the screen the server's own tiles stand, lazy as they are, and the script asks for none: the
  // figure lies well down a home's page, and a page he does not scroll down asks no source for a tile.
  var near = typeof IntersectionObserver === 'undefined';
  var io = near ? null : new IntersectionObserver(function (es) {
    var was = near;
    near = es.some(function (e) { return e.isIntersecting; });
    if (near && !was) changed();
  }, { rootMargin: '600px 0px' });
  if (io) io.observe(root);
  if (st.layer === 'area' && cfg.others) loadOthers();
  v = clampV(v);
  v0 = { lat: v.lat, lon: v.lon, z: v.z };
  // The wider view opened without its view in the address: fitted to this frame, the server's tiles let go if it moved,
  // and its zoom written in the address at once.
  var fit = open && st.layer === 'area' && !asked && feat.others.length;
  if (fit) {
    cfg.area = fitted();
    if (!same(v, cfg.area)) { v = clampV(cfg.area); unserve(); }
  }
  // The map tab opened without its view in the address, or with one that holds none of its homes: fitted to them in the part
  // of this frame nothing lies over.
  if (tab && (!/[?&](zoom|at)=/.test(location.search) || tabLost())) {
    fit = true;
    var to = clampV(tabFit());
    if (!same(v, to)) { v = to; unserve(); }
  }
  sheet();
  layout(true);
  drawn();
  if (tab) tabSettle();
  if (fit) write();
  return {
    get view() { return v; }, get state() { return st; },
    // For the sun's script: the kit, the homes, this map put somewhere (drawn, or only told of it), and the page's address.
    kit: KIT, cfg: cfg, get moving() { return !!anim; }, get spots() { return TAB.spots; }, get near() { return TAB.near; }, write: write, redraw: changed, near24: tabNear,
    put: function (n, ms) { TAB.was = ''; glide(n, ms); if (!inSun()) reveal(st.tap); },
    told: function (n) { v = clampV(n); if (served) unserve(); sheet(); },
    take: function (hook) { SUN = hook; }, offline: offline,
  };
}

function init() {
  document.querySelectorAll('[data-map]').forEach(function (root) {
    if (root.__pm) return;
    var cfg;
    try { cfg = JSON.parse(root.getAttribute('data-map')); } catch (e) { return; }
    root.__pm = PlaceMap(root, cfg);
  });
}
init();
// A home opened in place (lib/html.ts LIVE) brings its figure: it moves too.
document.addEventListener('shown', init);
`;

/** Code as it is sent: without its comments (a block, a line, the end of a line) and its indentation. Neither the kit
 *  nor the script has `/*` or a ` // ` inside a string or a pattern (place-client.test.ts holds them to it), so these
 *  are comments wherever they are. The kit's source is the bundler's once deployed, with none, and in the tests the
 *  file's own, with all of them: both are sent alike. */
export const lean = (js: string) => js.replace(/\/\*[^]*?\*\//g, '').split('\n').map((l) => l.replace(/\s+\/\/\s.*$/, '').trim())
  .filter((l) => l !== '' && !l.startsWith('//')).join('\n');

/** The kit's own source, as the page runs it. */
export const KIT_SOURCE = lean(String(placeKit));
/** The script, for the page's one script (lib/html.ts): the kit as it is, then the maps. `__name` is the bundler's
 *  helper for function names, which the kit's source calls once it is bundled; here, a function that changes nothing. */
export const PLACE_SCRIPT = `\n;(function(){'use strict';var __name=function(f){return f};var KIT=(${KIT_SOURCE})(${JSON.stringify(COVERS)});\n${lean(CLIENT)}\n})();`;
