// The example's four layers. The two ways of looking down on a town have the same roads,
// walls and trees, and the same roofs as the squares that the sun map stands up in 3D.
import { lambertKit } from '../site/worker/map/lambert.ts';
import { servable } from '../site/worker/tiles.ts';
import { across, bounds, expand, near } from './example-town.mjs';
import { labels } from './example-labels.mjs';

export { height, square } from './example-town.mjs';

const grid = lambertKit(), pi = Math.PI;
const world = (lat, lon) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * pi / 180)) / pi) / 2];
const n = (v) => Math.round(v * 10) / 10;

// Interpolate between fixed survey points. A tile boundary never moves a vertex, and a
// thousand roofs need only a handful of the full seven-parameter conversions.
const survey = new Map();
function corner(x, y) {
  const key = x * 1000000 + y;
  if (!survey.has(key)) {
    if (survey.size > 4096) survey.clear();
    survey.set(key, world(...grid.toWgs(x, y)));
  }
  return survey.get(key);
}

function frame(z, x, y) {
  const size = 256 * 2 ** z, left = 256 * x, top = 256 * y, step = z < 13 ? 8192 : 512;
  const at = ([u, v]) => [u * size - left, v * size - top];
  const degrees = (lat, lon) => at(world(lat, lon));
  const box = bounds([[0, 0], [256, 0], [0, 256], [256, 256]].map(([u, v]) =>
    grid.toLambert(Math.atan(Math.sinh(pi * (1 - 2 * (top + v) / size))) * 180 / pi, (left + u) * 360 / size - 180)));
  const px = 256 / (box[2] - box[0]);
  let west, south, a, b, c, d;
  function project([u, v]) {
    const w = Math.floor(u / step) * step, s = Math.floor(v / step) * step;
    if (west !== w || south !== s) {
      west = w; south = s;
      a = at(corner(w, s)); b = at(corner(w + step, s)); c = at(corner(w, s + step)); d = at(corner(w + step, s + step));
    }
    const i = (u - w) / step, j = (v - s) / step;
    return [(1 - j) * ((1 - i) * a[0] + i * b[0]) + j * ((1 - i) * c[0] + i * d[0]),
      (1 - j) * ((1 - i) * a[1] + i * b[1]) + j * ((1 - i) * c[1] + i * d[1])];
  }
  return { box, px, degrees, project, id: `under-${z}-${x}-${y}` };
}

const map = {
  land: '#f4f3ec', out: '#e5ecee', border: '#cfd6d5', built: '#e4e3df', works: '#dcdce1', block: '#cfcac5',
  park: '#c6e1bf', grass: '#dbe9c7', garden: '#d2e3bf', wood: '#afd4b1', cemetery: '#c5daca', sports: '#b8dac8',
  field: ['#ebeccb', '#eeefd5', '#e7eacb'], parking: '#d8d9d9', plaza: '#f4ede0', plot: ['#dbe9ce', '#d2e4c7', '#d6e5c7'],
  water: '#99cde4', rail: '#90939a', tie: '#f9f8f3', edge: '#b5b4af', road: '#fffefa', main: '#ffe6ad', fast: '#f9bf94',
  wall: '#b2aaa0', house: ['#d2c8c0', '#d7cdc4', '#d3cac3'], tree: ['#b2d49e', '#add09e', '#bedcaf'],
};
const air = {
  land: '#92a47d', out: '#89967b', border: '#859571', built: '#898e79', works: '#97958f', block: '#797470',
  park: '#728d58', grass: '#92a967', garden: '#80975b', wood: '#476744', cemetery: '#778867', sports: '#74965f',
  field: ['#adab6c', '#9caa70', '#b6a476', '#879954'], parking: '#878783', plaza: '#b5aca0', plot: ['#788c57', '#637e48', '#809957', '#718a4f'],
  water: '#467480', rail: '#555959', tie: '#91908a', edge: '#777a70', road: '#b4b1a7', main: '#bcb7aa', fast: '#aaa89f',
  wall: '#625a52', house: ['#908b84', '#acaaa2', '#868587', '#a69c92'], tree: ['#567739', '#688847', '#456838', '#78964e'],
  tiles: ['#b06a4b', '#a05f48', '#b97655', '#986652'], shade: '#583529',
};

function tint(f, colours) {
  if (typeof colours === 'string') return colours;
  const v = Math.sin(f.box[0] * 127 + f.box[1] * 311) * 43758;
  return colours[Math.floor((v - Math.floor(v)) * colours.length)];
}

function half(h) {
  const points = [], sign = h.b > h.a ? 1 : -1;
  let p = h.points.at(-1), u = sign * across(h, ...p);
  for (const q of h.points) {
    const v = sign * across(h, ...q);
    if ((u < 0) !== (v < 0)) points.push([p[0] + (q[0] - p[0]) * u / (u - v), p[1] + (q[1] - p[1]) * u / (u - v)]);
    if (v >= 0) points.push(q);
    p = q; u = v;
  }
  return points;
}

const order = ['land', 'border', 'built', 'works', 'field', 'grass', 'park', 'wood', 'garden', 'cemetery', 'sports', 'parking', 'plaza', 'block', 'plot', 'water', 'river', 'stream', 'rail', 'tunnel', 'culvert'];

/** Paths of one colour share their markup, even the shadows. */
function draw(z, view, ink, light) {
  const { project, px, box, degrees } = view, photo = ink === air, local = z >= 13;
  const out = [`<rect width="256" height="256" fill="${local ? ink.land : ink.out}"/>`];
  const round = z >= 17 && !light ? n : Math.round;
  function path(points, close = true, least = 0) {
    let d = '', a, b, count = 0;
    for (let i = 0; i < points.length; i++) {
      const [x, y] = project(points[i]), u = round(x), v = round(y);
      if (a !== undefined && ((u === a && v === b) || (i < points.length - 1 && Math.abs(u - a) + Math.abs(v - b) < least))) continue;
      d += (count++ ? ' ' : 'M') + u + ' ' + v;
      a = u; b = v;
    }
    return count < (close ? 3 : 2) ? '' : d + (close ? 'Z' : '');
  }

  const layers = new Map();
  function add(fill, d, stroke = '', width = 0, extra = '') {
    if (!d) return;
    const style = `fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${n(width)}"` : ''}${extra}`;
    layers.set(style, (layers.get(style) ?? '') + d);
  }
  function flush() {
    for (const [style, d] of layers) out.push(`<path ${style} d="${d}"/>`);
    layers.clear();
  }

  const items = [], grouped = new Map(), margin = expand(box, 18 + 4 / px);
  const load = (name, area = margin) => {
    for (const f of near(name, area)) {
      if (f.name && !photo) items.push(f);
      if (f.box[0] > margin[2] || f.box[1] > margin[3] || f.box[2] < margin[0] || f.box[3] < margin[1]) continue;
      if (!grouped.has(f.kind)) grouped.set(f.kind, []);
      grouped.get(f.kind).push(f);
    }
  };
  if (!local) {
    if (z < 8) load('outline');
    else {
      load('borders');
      load('country');
      load(z <= 10 ? 'overview' : 'region');
    }
  } else {
    const names = photo ? margin : expand(box, 315 / px);
    if (z <= 14) {
      load('district', names);
      load('blocks');
    } else load('town', names);
  }
  const get = (kind) => grouped.get(kind) ?? [];
  const fine = z >= 16 && !light;
  const simple = light ? 4 : z < 9 ? 4 : z < 11 ? 2 : z < 15 ? 1.5 : 0;
  for (const kind of order) {
    if (z < 5 && kind !== 'land' || kind === 'border' && photo || kind === 'plot' && z < 15) continue;
    for (const f of get(kind)) {
      const line = ['river', 'stream', 'rail', 'border', 'tunnel', 'culvert'].includes(kind);
      const d = path(f.points, !line, simple);
      if (kind === 'culvert' || kind === 'tunnel') {
        if (!photo && z >= 14) add('none', d, kind === 'culvert' ? ink.water : ink.rail, 1, ' stroke-dasharray="3 4" opacity=".8"');
      } else if (kind === 'rail') {
        if (z >= 7) add('none', d, ink.rail, Math.max(z < 12 ? .65 : 1.4, px * 2.5));
      } else if (line) {
        const river = kind === 'river';
        add('none', d, kind === 'border' ? ink.border : ink.water, kind === 'border' ? .6 : Math.max(river ? 1.3 : .8, px * (river ? 9 : 1.8)));
      } else add(tint(f, ink[kind]), d, kind === 'plot' && fine ? ink.garden : '', .75);
    }
    flush();
    if (kind === 'rail' && z >= 12) {
      for (const f of get(kind)) add('none', path(f.points, false, simple), ink.tie, Math.max(.75, px * 1.25), ' stroke-dasharray="5 5"');
      flush();
    }
  }
  if (photo && fine) {
    // Hedge, paving and planting stay below the height of the garden walls.
    for (const { points: [a, b, c, d], detail: i } of get('plot')) {
      const along = (u, v) => [a[0] + (b[0] - a[0]) * u + (d[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (d[1] - a[1]) * v];
      if (i % 3) add('none', path([a, d, c], false), '#526a41', px * .46);
      if (z >= 17) {
        const l = i % 2 ? .11 : .48, r = l + .34, v = i % 3 === 1 ? .63 : .1;
        add(i % 5 ? '#91a669' : '#b4a581', path([along(l, v), along(r, v), along(r, v + .26), along(l, v + .26)]));
        if (i % 4) {
          const [x, y] = project(along(i % 2 ? .79 : .2, .3 + (i % 5) * .1));
          add('none', `M${n(x)} ${n(y)}h0`, i % 2 ? '#566d42' : '#49633b', px * (1.8 + (i % 3) * .42), ' stroke-linecap="round"');
        }
      }
    }
    flush();
  }
  out.push('<g stroke-linejoin="round" stroke-linecap="round">');
  const roads = [];
  // One of the rows on the edge of the survey crosses a motorway. The road goes
  // underground before reaching the gardens on either side.
  const covers = get('cover'), clip = covers.length ? ` clip-path="url(#${view.id})"` : '';
  if (clip) out.push(`<defs><clipPath id="${view.id}"><path clip-rule="evenodd" d="M-50 -50H306V306H-50Z${covers.map((f) => path(f.points)).join('')}"/></clipPath></defs>`);
  for (let k = 1; k <= 9; k++) {
    if (z < 5 || k <= 2 && !fine || k === 3 && z < 14 || k < 5 && z < 13) continue;
    for (const f of get(String(k))) {
      const width = Math.max(f.width * px, k < 3 ? 1 : (.65 + k * .16) * Math.max(k >= 8 ? .76 : .48, (z - 7) / 5));
      roads.push({ k, width, made: f.made, d: path(f.points, false, simple) });
    }
  }
  if (clip && !photo) {
    for (const { k, width, d } of roads) if (k === 9) add('none', d, '#d1ae92', width * .36, ' stroke-dasharray="4 5"');
    flush();
  }
  if (z >= 11) {
    for (const { k, width, d } of roads) if (k >= 3) add('none', d, ink.edge, width + Math.max(.9, px * 1.3), k === 9 ? clip : '');
    flush();
  }
  for (const { k, width, d } of roads) {
    add('none', d, k >= 8 ? ink.fast : k >= 6 ? ink.main : ink.road, width, k < 3 && !photo ? ' stroke-dasharray="2 3"' : k === 9 ? clip : '');
  }
  flush();
  // The width in the example is from one front door to the next. On a wide street
  // distinguish the carriageway, pavements and verges instead of paving the whole width.
  if (fine) {
    for (const { made, k, width, d } of roads) {
      if (made) {
        const lane = Math.min(9 * px, width * .7);
        if (width > px * 16) add('none', d, photo ? '#839166' : '#dfe9d5', width - px * 4);
        add('none', d, photo ? '#98968f' : '#f8f6f1', lane);
      }
      if (photo && z >= 17 && (k >= 6 || (made && width >= px * 16))) {
        add('none', d, '#e6ded0', .32 * px, ` stroke-dasharray="${n(2 * px)} ${n(4 * px)}"` + (k === 9 ? clip : ''));
      }
    }
    flush();
  }
  out.push('</g>');

  if (z >= 15) {
    const houses = near('houses', expand(box, photo && fine ? 16 : 1));
    const walls = [], pots = [];
    for (const h of houses) {
      if (light && !h.made && (h.box[2] - h.box[0]) * (h.box[3] - h.box[1]) < 70) continue;
      const d = path(h.points, true, fine ? 0 : 1.15);
      if (d) (h.pot ? pots : walls).push([h, d]);
    }
    if (photo && fine) {
      for (const [h, d] of walls) {
        const u = n(px * Math.min(7, Math.round(h.high / 6)));
        add('#47483a', d, '', 0, ` opacity=".8" transform="translate(${u} ${-u})"`);
      }
      flush();
    }
    for (const [h, d] of walls) add(tint(h, photo && h.drop ? ink.tiles : ink.house), d, fine ? ink.wall : '', Math.min(1, .32 + .15 * px));
    flush();
    if (photo && fine) {
      for (const [h] of walls) if (h.drop) add(ink.shade, path(half(h)), '', 0, ' opacity=".51"');
      flush();
    }
    if (photo && z >= 17 && !light) {
      // The gardens, a roof light and the edge of a flat roof are visible only close in.
      for (const [h] of walls) if (h.made) {
        const [p, q, , r] = h.points;
        const at = (u, v) => [p[0] + (q[0] - p[0]) * u + (r[0] - p[0]) * v, p[1] + (q[1] - p[1]) * u + (r[1] - p[1]) * v];
        const patch = (a, b, c, e) => path([at(a, b), at(c, b), at(c, e), at(a, e)]);
        if (!h.drop) add('none', patch(.04, .04, .96, .96), '#ccc6ba', .5);
        if (h.detail % 3 !== 0) {
          const u = h.detail % 2 ? .6 : .28;
          add('#5c6161', patch(u, .61, u + .16, .79), '#c1c4bb', .65);
        }
        if (h.front) add('#aea587', patch(.12, 1, .87, 1.18), '', 0, ' opacity=".64"');
      }
      flush();
      for (const [, d] of pots) add('#443b37', d, '#c7ae93', .65);
      flush();
    }
    if (fine) {
      const trees = near('trees', expand(box, 8));
      for (const shadow of photo ? [true, false] : [false]) {
        for (const f of trees) {
          const [a, b] = project(f.points[0]), r = n(f.width * px), u = shadow ? f.high * px * .22 : 0;
          const d = `M${round(a + u)} ${round(b - u)}h0`;
          add('none', d, shadow ? '#39442d' : tint(f, ink.tree), 2 * r, ' stroke-linecap="round"' + (shadow ? ' opacity=".6"' : ''));
          if (photo && !shadow && z >= 17) {
            add('none', `M${n(a - r * .21)} ${n(b + r * .21)}h0`, '#b2c877', r * 1.22, ' stroke-linecap="round" opacity=".23"');
          }
        }
        flush();
      }
    }
  }
  if (!photo) out.push(labels(z, project, degrees, items));
  return out.join('');
}

export function picture(layer, z, x, y) {
  if (!['osm-be', 'plan-grey', 'cloudless', 'aerial'].includes(layer) || !servable(layer, z, x, y)) return null;
  const view = frame(z, x, y), ink = layer === 'aerial' || layer === 'cloudless' ? air : map;
  let body = draw(z, view, ink, false);
  if (body.length > 148000) body = draw(z, view, ink, true);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">${body}</svg>`;
}
