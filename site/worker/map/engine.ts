// The search's map, as browser code: Belgium's postcode areas decoded once from the TopoJSON the
// site serves (map/shapes.ts), drawn as SVG, and moved by changing the viewBox, one frame at a
// time. No library, no tiles. What each area looks like, and what a tap does, is editor.ts's.
//
// Drawn in a few layers, so a frame stays cheap: the land as one path, his search as one path in a
// quiet tint, and over it the same path again, cut to where a home can be (near every place with a
// limit); a path for each area that has a colour of its own; the areas the watcher cannot search as
// one hatched path; the lines between areas; a dot for every home, a path for each kind of dot; the
// edge of each limit; then outlines with a halo so they show on any fill, in both themes. Labels and
// a place's points are screen-space, placed after each frame, the most useful first.
//
// On a phone one finger scrolls the page and two move the map, as maps embedded in a page do: the
// map sits in the page above what it draws, so a swipe through the page must not get stuck in it.
// On one place's page, where the map stays at the top of the screen, one finger moves it. A tap, a
// second tap and a touch held are the map's. On a desktop the mouse drags; in its
// own pane (a wide screen) the wheel zooms, and where the map sits in the page the wheel scrolls
// it unless ctrl or cmd is held (a trackpad's pinch sends ctrl), for the same reason. Plain
// browser JavaScript in a string, like the page's other script.

export const ENGINE = String.raw`
var NS = 'http://www.w3.org/2000/svg', WORLD = 4194304, RAD = Math.PI / 180;
// Web Mercator, 2^22 units round the world: a unit is about 6 m here.
function project(lon, lat) {
  return [Math.round((lon + 180) / 360 * WORLD), Math.round((1 - Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) / Math.PI) / 2 * WORLD)];
}
// A circle of km round a spot, as points: a place's limit in a straight line, as the judges measure it (R = 6371).
function circle(lat, lon, km, n) {
  var out = [], dLat = km / 6371 / RAD, dLon = dLat / Math.cos(lat * RAD);
  for (var i = 0; i < n; i++) { var a = i / n * 2 * Math.PI; out.push(project(lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat)); }
  return out;
}
// Postcode ranges follow the provinces, so the province and region lines come from the shapes themselves.
function province(pc) {
  var n = +pc;
  return n < 1300 ? 'BXL' : n < 1500 ? 'WBR' : n < 2000 ? 'VBR' : n < 3000 ? 'ANT' : n < 3500 ? 'VBR' : n < 4000 ? 'LIM'
    : n < 5000 ? 'LIE' : n < 6000 ? 'NAM' : n < 6600 ? 'HAI' : n < 7000 ? 'LUX' : n < 8000 ? 'HAI' : n < 9000 ? 'WVL' : 'OVL';
}
function region(pc) { var p = province(pc); return p === 'BXL' ? 'b' : /^(WBR|LIE|NAM|HAI|LUX)$/.test(p) ? 'w' : 'f'; }
function svgEl(tag, attrs, parent) {
  var e = document.createElementNS(NS, tag);
  for (var k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function ringPath(pts) {
  var s = 'M' + pts[0][0] + ' ' + pts[0][1] + 'l';
  for (var j = 1; j < pts.length; j++) s += (j > 1 ? ' ' : '') + (pts[j][0] - pts[j - 1][0]) + ' ' + (pts[j][1] - pts[j - 1][1]);
  return s + 'z';
}

// The shapes, decoded once: each area's rings in world units, its outline, box, label point and
// size; each line once, sorted by what it separates; each municipality's name and where it is.
function decodeShapes(topo) {
  var sx = topo.transform.scale[0], sy = topo.transform.scale[1], tx = topo.transform.translate[0], ty = topo.transform.translate[1];
  var arcs = topo.arcs.map(function (arc) {
    var x = 0, y = 0, out = [], last = null;
    for (var i = 0; i < arc.length; i++) {
      x += arc[i][0]; y += arc[i][1];
      var p = project(x * sx + tx, y * sy + ty);
      if (!last || p[0] !== last[0] || p[1] !== last[1]) { out.push(p); last = p; }
    }
    if (out.length === 1) out.push(out[0]);
    return out;
  });
  var use = arcs.map(function () { return []; });
  var feats = topo.objects.postcodes.geometries.map(function (g, gi) {
    var polys = g.type === 'Polygon' ? [g.arcs] : g.arcs, rings = [], d = '', box = [Infinity, Infinity, -Infinity, -Infinity], area = 0;
    polys.forEach(function (poly) {
      poly.forEach(function (ring) {
        var pts = [];
        ring.forEach(function (ai, k) {
          var i = ai >= 0 ? ai : ~ai, a = ai >= 0 ? arcs[i] : arcs[i].slice().reverse();
          if (use[i].indexOf(gi) < 0) use[i].push(gi);
          for (var j = k ? 1 : 0; j < a.length; j++) pts.push(a[j]);
        });
        rings.push(pts);
        d += ringPath(pts);
        for (var j = 0, k2 = pts.length - 1; j < pts.length; k2 = j++) {
          var p = pts[j];
          if (p[0] < box[0]) box[0] = p[0]; if (p[0] > box[2]) box[2] = p[0];
          if (p[1] < box[1]) box[1] = p[1]; if (p[1] > box[3]) box[3] = p[1];
          area += (pts[k2][0] - p[0]) * (pts[k2][1] + p[1]);
        }
      });
    });
    var pr = g.properties || {};
    return { id: g.id, p: pr, rings: rings, d: d, box: box, lab: project(pr.x, pr.y), area: Math.abs(area / 2), m: pr.m };
  });
  var byId = {};
  feats.forEach(function (f) { byId[f.id] = f; });
  // The areas each one touches: those that share a line with it.
  var nb = feats.map(function () { return {}; });
  use.forEach(function (u) { for (var a = 0; a < u.length; a++) for (var c = 0; c < u.length; c++) if (a !== c) nb[u[a]][feats[u[c]].id] = 1; });
  feats.forEach(function (f, i) { f.nb = Object.keys(nb[i]); });
  var mesh = { country: '', region: '', prov: '', muni: '', pc: '' }, arcD = [];
  arcs.forEach(function (a, i) {
    var u = use[i], kind, f = feats[u[0]], g = feats[u[1]];
    if (u.length < 2) kind = 'country';
    else kind = region(f.id) !== region(g.id) ? 'region' : province(f.id) !== province(g.id) ? 'prov' : f.m !== g.m ? 'muni' : 'pc';
    var s = 'M' + a[0][0] + ' ' + a[0][1] + 'l';
    for (var j = 1; j < a.length; j++) s += (j > 1 ? ' ' : '') + (a[j][0] - a[j - 1][0]) + ' ' + (a[j][1] - a[j - 1][1]);
    mesh[kind] += s;
    arcD.push(s);
  });
  var munis = {}, mlist = [];
  feats.forEach(function (f) {
    if (!f.m) return;
    var m = munis[f.m];
    if (!m) { m = munis[f.m] = { id: f.m, box: f.box.slice(), big: f, lang: (f.p.l || 'nl').split(' ')[0] }; mlist.push(m); return; }
    m.box = [Math.min(m.box[0], f.box[0]), Math.min(m.box[1], f.box[1]), Math.max(m.box[2], f.box[2]), Math.max(m.box[3], f.box[3])];
    if (f.area > m.big.area) m.big = f;
  });
  mlist.forEach(function (m) { var n = (topo.municipalities || {})[m.id] || {}; m.name = n[m.lang] || n.nl || n.fr || n.de || ''; });
  return {
    feats: feats, byId: byId, mesh: mesh, munis: munis, mlist: mlist,
    // The edge of a set of areas, as one path: every line with the set on exactly one side.
    edge: function (inSet) {
      var d = '';
      for (var i = 0; i < arcs.length; i++) { var u = use[i], n = 0; for (var j = 0; j < u.length; j++) if (inSet(feats[u[j]])) n++; if (n === 1) d += arcD[i]; }
      return d;
    },
    // Every line of a set of areas, each once, so a dashed one is dashed where two of them meet.
    lines: function (ids) {
      var d = '';
      for (var i = 0; i < arcs.length; i++) for (var j = 0; j < use[i].length; j++) if (ids.indexOf(feats[use[i][j]].id) >= 0) { d += arcD[i]; break; }
      return d;
    },
  };
}

/** An area's name in its own language first ("Saint-Josse-ten-Noode"), and in the other where it differs. */
function ownName(f) { var l = (f.p.l || 'nl').split(' '); for (var i = 0; i < l.length; i++) if (f.p[l[i]]) return f.p[l[i]]; return f.p.nl || f.p.fr || f.p.de || ''; }

function inRing(x, y, r) {
  var c = false;
  for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
    var xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// o: can(pc); fill(f) -> class or ''; outline() -> { edge, del }; ground() -> { all: [pc], near: [{ pts: [[lat, lon]], km }],
// strong: [pc] or null, hatch }: his search, each limit a home must be within, and which of it is strong, if not all; over() -> { dots: { cls: [[x, y]] }, rings: [{ pts, km }] };
// labels(s) -> [{ k, x, y, t, cls, a, up, dot }], the first first; onTap(f, x, y, touch), onDouble(x, y), onLong(f, x, y),
// onHover(f, x, y), onScrollTry('touch' | 'wheel'), onFit(), onMoved(): he moved it himself; oneFinger() -> whether one
// finger moves it here; onZoom(): the hatch came or went.
function PCMap(view, data, o) {
  var feats = data.feats, byId = data.byId;
  var svg = svgEl('svg', { class: 'pcsvg', 'aria-hidden': 'true', focusable: 'false' }, view);
  var defs = svgEl('defs', {}, svg);
  var pat = svgEl('pattern', { id: 'pchatch', patternUnits: 'userSpaceOnUse', width: 6, height: 6 }, defs);
  svgEl('rect', { class: 'hatch', width: 1.6, height: 6 }, pat);
  svgEl('path', { class: 'land', d: feats.map(function (f) { return f.d; }).join(''), 'fill-rule': 'evenodd' }, svg);
  var nos = svgEl('path', { class: 'nos', d: feats.filter(function (f) { return !o.can(f.id); }).map(function (f) { return f.d; }).join(''), 'fill-rule': 'evenodd', fill: 'url(#pchatch)' }, svg);
  var gMesh = svgEl('g', { class: 'mesh' }, svg);
  ['pc', 'muni', 'prov', 'region', 'country'].forEach(function (k) { svgEl('path', { d: data.mesh[k], class: 'm-' + k }, gMesh); });
  var pale = svgEl('path', { class: 'pale', d: '', 'fill-rule': 'evenodd' }, svg), gNear = svgEl('g', { class: 'near' }, svg);
  var gFill = svgEl('g', { class: 'fills' }, svg);
  // The homes, a path for each kind of dot, those that stay below those that move, which
  // have an edge in the page's colour: they are told from the rest by more than their own.
  var gDots = svgEl('g', { class: 'dots' }, svg), dotEls = {};
  ['far', 'in', 'go', 'come'].forEach(function (k) { if (k === 'go' || k === 'come') dotEls[k + '_'] = svgEl('path', { class: 'd-edge', d: '' }, gDots); dotEls[k] = svgEl('path', { class: 'd-' + k, d: '' }, gDots); });
  var gRings = svgEl('g', { class: 'rings' }, svg);
  // Each outline twice: a wide halo in the page's colour, then the line, so it shows on any fill.
  function pair(cls) { return [svgEl('path', { class: 'halo ' + cls, d: '' }, svg), svgEl('path', { class: 'line ' + cls, d: '' }, svg)]; }
  var lines = { edge: pair('edge'), del: pair('del'), hov: pair('hov'), foc: pair('foc') };
  function outline(name, d) { lines[name][0].setAttribute('d', d); lines[name][1].setAttribute('d', d); }
  var lab = svgEl('svg', { class: 'pclabels', 'aria-hidden': 'true' }, view);
  var W = 1, H = 1, v = { cx: 0, cy: 0, s: 0.01 }, raf = 0, fills = {}, labEls = {}, hovered = null, dotR = 0;
  var all = [Infinity, Infinity, -Infinity, -Infinity];
  feats.forEach(function (f) { all = [Math.min(all[0], f.box[0]), Math.min(all[1], f.box[1]), Math.max(all[2], f.box[2]), Math.max(all[3], f.box[3])]; });
  function minS() { return Math.min(W / (all[2] - all[0]), H / (all[3] - all[1])) * 0.8; }
  var MAXS = 0.6;   // about 10 m a pixel
  function size() { var r = view.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); }
  function clamp(x) {
    x.s = Math.min(MAXS, Math.max(minS(), x.s));
    x.cx = Math.min(all[2], Math.max(all[0], x.cx)); x.cy = Math.min(all[3], Math.max(all[1], x.cy));
    return x;
  }
  function apply() {
    raf = 0;
    svg.setAttribute('viewBox', (v.cx - W / 2 / v.s) + ' ' + (v.cy - H / 2 / v.s) + ' ' + W / v.s + ' ' + H / v.s);
    // the hatch and the stripes stay the same few pixels apart at any zoom
    pat.setAttribute('patternTransform', 'scale(' + (1 / v.s) + ') rotate(45)');
    // a dot grows a little as he comes closer, and stays a dot
    var r = Math.max(1.5, Math.min(4, v.s * 20));
    if (r !== dotR) { dotR = r; for (var k in dotEls) dotEls[k].setAttribute('stroke-width', (2 * r + (k.slice(-1) === '_' ? 2.4 : 0)).toFixed(2)); }
    // from far off the hatch is a texture over half the country, and says nothing
    var far = v.s < 0.024 ? 'hidden' : '';
    if (nos.style.visibility !== far) { nos.style.visibility = far; if (o.onZoom) setTimeout(o.onZoom, 0); }
    place();
  }
  function draw(now) { if (now) { if (raf) cancelAnimationFrame(raf); apply(); } else if (!raf) raf = requestAnimationFrame(apply); }
  function toScreen(x, y) { return [(x - v.cx) * v.s + W / 2, (y - v.cy) * v.s + H / 2]; }
  function toWorld(x, y) { return [(x - W / 2) / v.s + v.cx, (y - H / 2) / v.s + v.cy]; }
  function contains(f, x, y) {
    if (x < f.box[0] || x > f.box[2] || y < f.box[1] || y > f.box[3]) return false;
    var c = false;
    for (var i = 0; i < f.rings.length; i++) if (inRing(x, y, f.rings[i])) c = !c;
    return c;
  }
  function hit(sx, sy) {
    var w = toWorld(sx, sy), best = null;
    // The smallest that holds the point wins: an area inside another (Baarle's enclaves).
    for (var i = 0; i < feats.length; i++) { var f = feats[i]; if (contains(f, w[0], w[1]) && (!best || f.area < best.area)) best = f; }
    return best;
  }
  /** How wide an area is on the screen, in pixels: its narrower side, or less for a thin or ragged one. */
  function across(f) { return Math.min(f.box[2] - f.box[0], f.box[3] - f.box[1], 2 * Math.sqrt(f.area / Math.PI)) * v.s; }

  // ---- labels, as the page lists them, the most useful first: never one on another, nor over the edge. A point of a
  // place is a dot of its own, its name beside it, on the side with room.
  function place() {
    lab.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var placed = [], want = {}, fs = Math.min(1.54, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1);
    function free(b) { for (var i = 0; i < placed.length; i++) { var q = placed[i]; if (b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) return false; } return true; }
    function node(key, tag) { want[key] = 1; return labEls[key] || (labEls[key] = svgEl(tag, {}, lab)); }
    var list = o.labels(v.s);
    list.forEach(function (l) {
      if (!l.dot) return;
      var q = toScreen(l.x, l.y), e = node('.' + l.k, 'circle');
      e.setAttribute('class', 'pt'); e.setAttribute('r', 5.5); e.setAttribute('cx', q[0].toFixed(1)); e.setAttribute('cy', q[1].toFixed(1));
    });
    list.forEach(function (l) {
      var q = toScreen(l.x, l.y), w = (l.t.length * (l.w || 7) + 6) * fs, h = 16 * fs, x = q[0], y = q[1] - (l.up ? l.up * v.s + 11 : 0), side = 'middle';
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) return;
      if (l.dot) { side = x + 11 + w > W - 2 ? 'end' : 'start'; x += side === 'end' ? -11 : 11; }
      var b = side === 'middle' ? [x - w / 2, y - h / 2, x + w / 2, y + h / 2] : side === 'start' ? [x, y - h / 2, x + w, y + h / 2] : [x - w, y - h / 2, x, y + h / 2];
      if (b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2 || !free(b)) return;
      placed.push(b);
      var e = node(l.k, 'text');
      if (e.textContent !== l.t) e.textContent = l.t;
      if (e.getAttribute('class') !== 'pl ' + l.cls) e.setAttribute('class', 'pl ' + l.cls);
      e.setAttribute('text-anchor', side); e.setAttribute('x', x.toFixed(1)); e.setAttribute('y', (y + h * 0.29).toFixed(1));
    });
    for (var k in labEls) if (!want[k]) { labEls[k].remove(); delete labEls[k]; }
  }

  // ---- what each area looks like now: only the areas with a state get a path of their own
  function paint() {
    var want = {}, id;
    for (var i = 0; i < feats.length; i++) { var c = o.fill(feats[i]); if (c) want[feats[i].id] = c; }
    for (id in fills) if (!want[id]) { fills[id].remove(); delete fills[id]; }
    for (id in want) {
      var p = fills[id];
      if (!p) p = fills[id] = svgEl('path', { d: byId[id].d }, gFill);
      if (p.getAttribute('class') !== want[id]) p.setAttribute('class', want[id]);
    }
    var ol = o.outline();
    outline('edge', ol.edge ? data.edge(ol.edge) : '');
    outline('del', ol.del.length ? data.lines(ol.del) : '');
    ground(); over(); place();
  }
  // His search, quiet, and strong where a home can be: cut to each limit in turn, so within all of them. Drawn anew only
  // when it changed.
  var was = {};
  function ground() {
    var g = o.ground(), all = g.all.join(' '), near = JSON.stringify([g.near, g.strong]);
    nos.style.display = g.hatch ? '' : 'none';
    if (all === was.all && near === was.near) return;
    if (all !== was.all) { was.d = g.all.map(function (pc) { return byId[pc] ? byId[pc].d : ''; }).join(''); pale.setAttribute('d', was.d); }
    was.all = all; was.near = near;
    gNear.textContent = '';
    Array.prototype.forEach.call(defs.querySelectorAll('clipPath'), function (e) { e.remove(); });
    var into = gNear;
    g.near.forEach(function (n, i) {
      var c = svgEl('clipPath', { id: 'pcnear' + i }, defs);
      svgEl('path', { d: n.pts.map(function (p) { return ringPath(circle(p[0], p[1], n.km, 120)); }).join('') }, c);
      into = svgEl('g', { 'clip-path': 'url(#pcnear' + i + ')' }, into);
    });
    svgEl('path', { class: 'strong', d: g.strong ? g.strong.map(function (pc) { return byId[pc] ? byId[pc].d : ''; }).join('') : was.d, 'fill-rule': 'evenodd' }, into);
  }
  // The dots, and each limit's edge: one line round circles that overlap, each arc drawn only where no other covers it.
  function over() {
    var x = o.over();
    for (var k in dotEls) dotEls[k].setAttribute('d', (x.dots[k.replace('_', '')] || []).map(function (p) { return 'M' + p[0] + ' ' + p[1] + 'h.01'; }).join(''));
    gRings.textContent = '';
    x.rings.forEach(function (r) {
      svgEl('path', { class: 'tint', d: r.pts.map(function (p) { return ringPath(circle(p[0], p[1], r.km, 120)); }).join('') }, gRings);
      // Each one's middle and radius, in the map's own units.
      var at = r.pts.map(function (p) { var c = project(p[1], p[0]); return [c[0], c[1], r.km * WORLD / (2 * Math.PI * 6371 * Math.cos(p[0] * RAD))]; }), d = '', STEP = Math.PI / 90;
      at.forEach(function (c, i) {
        var on = false, spot = function (a) { return [c[0] + Math.cos(a) * c[2], c[1] + Math.sin(a) * c[2]]; };
        var hid = function (a) { var p = spot(a); return at.some(function (q, m) { return m !== i && (Math.hypot(p[0] - q[0], p[1] - q[1]) < q[2] - 0.5); }); };
        // Where it goes under another, or comes out, to a hair: so two arcs meet.
        var meet = function (out, under) { for (var k = 0; k < 12; k++) { var m = (out + under) / 2; if (hid(m)) under = m; else out = m; } return spot(out); };
        var put = function (p) { d += (on ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); on = true; };
        for (var j = 0; j <= 180; j++) {
          var h = hid(j * STEP), was = j > 0 && hid((j - 1) * STEP);
          if (j > 0 && h && !was) put(meet((j - 1) * STEP, j * STEP));
          if (j > 0 && !h && was) put(meet(j * STEP, (j - 1) * STEP));
          if (h) on = false; else put(spot(j * STEP));
        }
      });
      svgEl('path', { class: 'ring', d: d }, gRings);
    });
  }

  // ---- moving the view: at once, or an eased glide (none when he asks for less motion)
  var anim = 0;
  function glide(to, ms) {
    cancelAnimationFrame(anim);
    to = clamp(to);
    var from = { cx: v.cx, cy: v.cy, s: v.s }, t0 = performance.now();
    if (!ms || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { v = to; draw(true); return; }
    (function step(now) {
      var t = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - t, 3);
      v = { s: Math.exp(Math.log(from.s) + (Math.log(to.s) - Math.log(from.s)) * e), cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e };
      draw(true);
      if (t < 1) anim = requestAnimationFrame(step);
    })(t0);
  }
  function boxOf(ids) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    ids.forEach(function (id) { var f = byId[id]; if (f) b = [Math.min(b[0], f.box[0]), Math.min(b[1], f.box[1]), Math.max(b[2], f.box[2]), Math.max(b[3], f.box[3])]; });
    return b[0] === Infinity ? all : b;
  }
  /** The scale a box would be shown at in the part of the map pad leaves free. */
  function scaleOf(b, p, most) { return Math.min(most || 0.25, Math.max(1, W - p[1] - p[3]) / Math.max(1, b[2] - b[0]), Math.max(1, H - p[0] - p[2]) / Math.max(1, b[3] - b[1])); }
  /** A box in the part of the map left free by pad: a number, [top, right, bottom, left], or a list of those to choose
   *  from, the one that shows it largest. */
  function fitBox(b, pad, ms, most) {
    size();
    var opts = typeof pad === 'number' ? [[pad, pad, pad, pad]] : typeof pad[0] === 'number' ? [pad] : pad, best = null;
    opts.forEach(function (p) {
      var s = scaleOf(b, p, most);
      if (!best || s > best.s) best = { s: s, p: p };
    });
    var s = best.s, p = best.p;
    glide({ s: s, cx: (b[0] + b[2]) / 2 - (p[3] - p[1]) / 2 / s, cy: (b[1] + b[3]) / 2 - (p[0] - p[2]) / 2 / s }, ms);
  }
  function zoomAt(k, x, y, ms) {
    var w = toWorld(x, y), s = Math.min(MAXS, Math.max(minS(), v.s * k));
    glide({ s: s, cx: w[0] - (x - W / 2) / s, cy: w[1] - (y - H / 2) / s }, ms === undefined ? 240 : ms);
  }
  function local(e) { var r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  // ---- touch: a tap, a second tap within 300 ms (zoom in), a touch held (what is there), two
  // fingers to move and pinch. One finger moving is the page's: it scrolls, and the map says how to move it; where the
  // map is the page's own (o.oneFinger), it moves the map.
  var T = null, lastTap = null;
  function spread(ts) { return Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY); }
  function middle(ts) { var r = view.getBoundingClientRect(); return { x: (ts[0].clientX + ts[1].clientX) / 2 - r.left, y: (ts[0].clientY + ts[1].clientY) / 2 - r.top }; }
  function pinchStart(ts) { var c = middle(ts); return { c: c, d: spread(ts), s: v.s, w: toWorld(c.x, c.y) }; }
  view.addEventListener('touchstart', function (e) {
    if (e.touches.length === 1) {
      var p = local(e.touches[0]);
      T = { x: p.x, y: p.y, moved: false, long: false, pinch: null, w: toWorld(p.x, p.y), pan: o.oneFinger() };
      if (T.pan) cancelAnimationFrame(anim);
      T.timer = setTimeout(function () { if (T && !T.moved && !T.pinch) { T.long = true; o.onLong(hit(T.x, T.y), T.x, T.y); } }, 500);
    } else if (e.touches.length === 2) {
      if (T) clearTimeout(T.timer);
      T = { moved: true, pinch: pinchStart(e.touches) };
      e.preventDefault();
    }
  }, { passive: false });
  view.addEventListener('touchmove', function (e) {
    if (!T) return;
    if (T.pinch && e.touches.length >= 2) {
      e.preventDefault();
      var c = middle(e.touches), s = Math.min(MAXS, Math.max(minS(), T.pinch.s * spread(e.touches) / T.pinch.d));
      v = clamp({ s: s, cx: T.pinch.w[0] - (c.x - W / 2) / s, cy: T.pinch.w[1] - (c.y - H / 2) / s });
      o.onMoved();
      draw();
      return;
    }
    if (T.pan && e.touches.length === 1) {
      e.preventDefault();
      var f = local(e.touches[0]);
      if (!T.moved && Math.hypot(f.x - T.x, f.y - T.y) < 6) return;
      if (!T.moved) { T.moved = true; clearTimeout(T.timer); o.onMoved(); }
      v = clamp({ s: v.s, cx: T.w[0] - (f.x - W / 2) / v.s, cy: T.w[1] - (f.y - H / 2) / v.s });
      draw();
      return;
    }
    // A finger moving sideways meant to move the map, and is told how; one moving up or down scrolls the page.
    if (!T.moved && e.touches.length === 1) {
      var p = local(e.touches[0]), dx = p.x - T.x, dy = p.y - T.y;
      if (Math.hypot(dx, dy) > 10) { T.moved = true; clearTimeout(T.timer); if (o.onScrollTry && Math.abs(dx) > Math.abs(dy) * 1.5) o.onScrollTry('touch'); }
    }
  }, { passive: false });
  view.addEventListener('touchend', function (e) {
    if (!T) return;
    if (T.pinch) { if (!e.touches.length) T = null; else if (e.touches.length === 1) { var q = local(e.touches[0]); T = { moved: true, pinch: null, x: q.x, y: q.y, w: toWorld(q.x, q.y), pan: T.pan || o.oneFinger() }; } return; }
    clearTimeout(T.timer);
    var t = T;
    T = null;
    if (t.moved || t.long || !e.changedTouches.length) return;
    e.preventDefault();   // the tap is the map's: no click, no mouse events after it
    var p = local(e.changedTouches[0]);
    tapped(p.x, p.y, true);
  }, { passive: false });
  // A second tap or click within 300 ms, near the first, zooms in, as on Google Maps.
  function tapped(x, y, touch) {
    var now = performance.now();
    if (lastTap && now - lastTap.t < 300 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) { lastTap = null; o.onDouble(x, y); return; }
    lastTap = { t: now, x: x, y: y };
    o.onTap(hit(x, y), x, y, touch);
  }
  view.addEventListener('touchcancel', function () { if (T) clearTimeout(T.timer); T = null; });

  // ---- a mouse: hover says what is there, a click acts, a drag moves, the wheel zooms
  var M = null, hoverAt = null, hoverRaf = 0;
  view.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    var p = local(e);
    M = { x: p.x, y: p.y, moved: false, w: toWorld(p.x, p.y) };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    var p = local(e);
    if (M) {
      if (!M.moved && Math.hypot(p.x - M.x, p.y - M.y) < 4) return;
      if (!M.moved) { M.moved = true; view.classList.add('dragging'); o.onHover(null); o.onMoved(); }
      v = clamp({ s: v.s, cx: M.w[0] - (p.x - W / 2) / v.s, cy: M.w[1] - (p.y - H / 2) / v.s });
      draw();
      return;
    }
    hoverAt = p;
    if (!hoverRaf) hoverRaf = requestAnimationFrame(function () { hoverRaf = 0; if (hoverAt) o.onHover(hit(hoverAt.x, hoverAt.y), hoverAt.x, hoverAt.y); });
  });
  view.addEventListener('pointerup', function (e) {
    if (e.pointerType !== 'mouse' || !M) return;
    var m = M, p = local(e);
    M = null;
    view.classList.remove('dragging');
    if (!m.moved) tapped(p.x, p.y, false);
  });
  view.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && !M) { hoverAt = null; o.onHover(null); } });
  // In its own pane the wheel zooms the map. Where the map sits in the page the wheel scrolls the
  // page, as anywhere else on it; a pinch on a trackpad (the browser sends it with ctrl) or the
  // wheel with ctrl or cmd held zooms the map.
  view.addEventListener('wheel', function (e) {
    if (!e.ctrlKey && !e.metaKey && !(o.wheelZooms && o.wheelZooms())) { if (o.onScrollTry) o.onScrollTry('wheel'); return; }
    e.preventDefault();
    o.onMoved();
    var p = local(e), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0022)), p.x, p.y, 0);
  }, { passive: false });
  // ---- keys, when the map has focus: arrows move it, plus and minus zoom, 0 shows his search
  view.addEventListener('keydown', function (e) {
    var step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step) { e.preventDefault(); o.onMoved(); glide({ s: v.s, cx: v.cx + step[0] * W / 5 / v.s, cy: v.cy + step[1] * H / 5 / v.s }, 160); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); o.onMoved(); zoomAt(1.6, W / 2, H / 2); }
    else if (e.key === '-') { e.preventDefault(); o.onMoved(); zoomAt(1 / 1.6, W / 2, H / 2); }
    else if (e.key === '0') { e.preventDefault(); o.onFit(); }
  });

  size();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(function () { var w = W, h = H; size(); if (w !== W || h !== H) { v = clamp(v); draw(true); if (o.onSize) o.onSize(); } }).observe(view);
  return {
    byId: byId, feats: feats, paint: paint, boxOf: boxOf, fitBox: fitBox, scaleOf: scaleOf, zoomAt: zoomAt, hit: hit, contains: contains, across: across, toScreen: toScreen, toWorld: toWorld,
    get view() { return v; }, get W() { return W; }, get H() { return H; },
    hover: function (f) { if (f !== hovered) { hovered = f; outline('hov', f ? f.d : ''); } },
    focus: function (f) { outline('foc', f ? f.d : ''); },
    // An area brought into the part of the map a card leaves free (above y = free), at the same zoom.
    reveal: function (f, free, ms) {
      var q = toScreen(f.lab[0], f.lab[1]), m = 24;
      if (q[1] > m && q[1] < free - m && q[0] > m && q[0] < W - m) return;
      glide({ s: v.s, cx: v.cx + (q[0] < m || q[0] > W - m ? (q[0] - W / 2) / v.s : 0), cy: v.cy + (q[1] - Math.max(m * 2, free / 2)) / v.s }, ms);
    },
    // Close enough to tap: the area in the middle, at least 64 px across (a fingertip is about 44),
    // and at least 1.8 times nearer, so the tap does something he can see. False when the map is as
    // near as it goes already (a few areas stay small even then): nothing to zoom, the tap acts.
    closeOn: function (f, ms) {
      var u = across(f) / v.s, to = clamp({ cx: f.lab[0], cy: f.lab[1], s: Math.max(v.s * 1.8, 64 / Math.max(u, 1e-6)) });
      if (to.s < v.s * 1.05) return false;
      glide(to, ms);
      return true;
    },
    show: function (f, ms) { var w = 76 / Math.max(1, Math.min(f.box[2] - f.box[0], f.box[3] - f.box[1])); glide({ cx: f.lab[0], cy: f.lab[1], s: Math.max(v.s, Math.min(0.4, w)) }, ms); },
  };
}
`;
