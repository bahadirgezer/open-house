// Lettering in world pixels. Every tile sees the same candidates, including the ones just
// outside it. A name yields to any better candidate that touches it, even one that in turn
// yields to another. That keeps the decision local and the two halves of a word together.

import { CITIES } from '../site/worker/lib/places.ts';
import { TOWN_NAMES } from '../site/worker/lib/town-names.ts';
import { TOWN_AT } from '../site/worker/map/towns.ts';

const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const n = (a) => Math.round(a * 100) / 100;
const cities = CITIES.map(({ name, centreAt }) => [name, centreAt]);
const towns = [...new Map(Object.entries(TOWN_AT).reverse().map(([pc, t]) => [TOWN_NAMES[pc], t.at]))];
const length = (word, size) => Array.from(word).reduce((w, c) => w + (/[ilIjt .']/u.test(c) ? .32 : /[mwMW]/u.test(c) ? .87 : .59), 0) * size;

/** Two rectangles, each along its own street. A gap on any of their four axes is enough. */
function touches(a, b) {
  const x = b.x - a.x, y = b.y - a.y;
  if (Math.abs(x) > a.w + b.w + 20 || Math.abs(y) > a.w + b.w + 20) return false;
  const c = Math.abs(a.c * b.c + a.s * b.s), s = Math.abs(a.c * b.s - a.s * b.c);
  const gap = (p, q) => Math.abs(x * p.c + y * p.s) > p.w + q.w * c + q.h * s ||
    Math.abs(y * p.c - x * p.s) > p.h + q.w * s + q.h * c;
  return !gap(a, b) && !gap(b, a);
}

/** Set type on a stretch long enough to take the word, and only if the street is nearly straight. */
function along(line, width, place) {
  const d = [0];
  for (let i = 1; i < line.length; i++) d.push(d[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = d.at(-1);
  if (total < width) return;
  let i = 1;
  function at(t) {
    while (i < d.length - 1 && d[i] < t) i++;
    const a = line[i - 1], b = line[i], f = (t - d[i - 1]) / (d[i] - d[i - 1] || 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }
  const span = Math.max(240, width * 2);
  for (let t = total / 2 - span * Math.floor((total - width) / (2 * span)); t <= total - width / 2; t += span) {
    const a = at(t - width / 2), [x, y] = at(t), b = at(t + width / 2);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < width * .965 || Math.hypot(x - (a[0] + b[0]) / 2, y - (a[1] + b[1]) / 2) > 4) continue;
    const turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
    place(x, y, turn > Math.PI / 2 ? turn - Math.PI : turn < -Math.PI / 2 ? turn + Math.PI : turn);
  }
}

export function labels(z, project, degrees, items) {
  const words = [], icons = [];
  function add(name, size, rank, [x, y], turn = 0, style = '') {
    if (!name || x < -315 || x > 571 || y < -315 || y > 571) return;
    const w = length(name, size) / 2 + 5;
    words.push({ name, x, y, w, h: size * .72 + 2, size, rank, style, turn, c: Math.cos(turn), s: Math.sin(turn) });
  }
  if (z >= 6 && z <= 14) {
    for (const [name, at] of cities) add(name, z < 9 ? 11 : z < 12 ? 14 : 16, name === 'Brussels' ? 22 : 21, degrees(...at), 0, 'city');
    if (z >= 10) for (const [name, at] of towns) add(name, z < 12 ? 11 : 13, 12, degrees(...at), 0, 'town');
  }
  for (const f of items) {
    if (!f.name) continue;
    if (f.kind === 'square') {
      if (z >= 15) add(f.name, z > 16 ? 13 : 11, 16, project(f.points[0]), 0, 'place');
    } else if (f.kind === 'place') {
      if (z >= 13 && z <= 15) add(f.name, z === 13 ? 11 : 13, 13, project(f.points[0]), 0, 'place');
    } else if (f.kind === 'station') {
      const [x, y] = project(f.points[0]);
      add(f.name, 12, 19, [x, y + 16], 0, 'station');
      if (x > -10 && y > -10 && x < 266 && y < 266) icons.push(`<g transform="translate(${n(x)} ${n(y)})"><rect x="-7" y="-7" width="14" height="14" rx="4" fill="#466989" stroke="white" stroke-width="1.5"/><path d="M-3 -3h6v3h-6zM-3 4l2 -2h2l2 2" fill="white" stroke="white"/></g>`);
    } else if (z >= 15 || (z === 14 && +f.kind >= 6)) {
      const size = z > 17 ? 13 : z > 15 ? 11.5 : 10.5, width = length(f.name, size);
      if (width > 204) continue;
      along(f.points.map(project), width + 8, (x, y, angle) => add(f.name, size, f.made ? 18 : +f.kind, [x, y], angle));
    }
  }
  words.sort((a, b) => b.rank - a.rank || a.x - b.x || a.y - b.y || a.name.localeCompare(b.name));
  const out = ['<g font-family="Arial,Helvetica,sans-serif" text-anchor="middle" fill="#495562" stroke="#faf9f5" stroke-width="3" stroke-linejoin="round" paint-order="stroke">'];
  for (let i = 0; i < words.length; i++) {
    const a = words[i], dx = Math.abs(a.c) * a.w + Math.abs(a.s) * a.h, dy = Math.abs(a.s) * a.w + Math.abs(a.c) * a.h;
    if (a.x < -dx || a.x > 256 + dx || a.y < -dy || a.y > 256 + dy) continue;
    let free = true;
    for (let j = 0; j < i; j++) if (touches(a, words[j])) { free = false; break; }
    if (!free) continue;
    const dark = a.style === 'city' || a.style === 'town', colour = dark ? '#304154' : a.style === 'station' ? '#315b81' : '#69747a';
    const ink = a.style ? ` fill="${colour}" font-weight="${dark ? 700 : 600}"` : '';
    out.push(`<text transform="translate(${n(a.x)} ${n(a.y)}) rotate(${n(a.turn * 180 / Math.PI)})" y="${n(a.size * .34)}" font-size="${a.size}"${ink}>${esc(a.name)}</text>`);
  }
  return out.concat('</g>', icons).join('');
}
