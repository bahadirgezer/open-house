// A home of one's own, to look at: what `python -m house try` left of it in out/try/ (house/try_look.py), in the site's own pages. `node look.mjs out/try [--maps]` starts it.
//
// Homes tried for the same wishes are shown together. Others are named and not mixed in: each is judged for whoever's wishes lay beside it. The database is in memory, and nothing is kept: whoever wants
// a home judged for something else changes the files it was made of, and tries again. So no page here offers a form.
//
// Nothing leaves this computer: the photos are the copies in out/try/photos/, and a page may ask nothing of any other address (`headers`). With --maps this program asks the map services of a deployed
// site (tiles.ts, ground-tiles.ts) for what somebody looks at, and says before it does which those are (SERVICES).

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { session } from '../site/worker/lib/testdb.ts';
import { SOURCES } from '../site/worker/lib/filters.ts';
import { esc, euro, MONEY, SOURCE_LABEL } from '../site/worker/lib/html.ts';
import { inBelgium } from '../site/worker/lib/places.ts';
import { groundTile } from '../site/worker/ground-tiles.ts';
import { tile } from '../site/worker/tiles.ts';
import { MARK, money, pageOf, rowOf } from './elsewhere.mjs';
import { madeUp, ORIGIN } from './example-answer.mjs';
import { filled } from './example-load.mjs';
import { ABOUT, adPage as madeUpAd, dressed, SAID } from './example-pages.mjs';
import { listening, photoIn, serverOf } from './example-site.mjs';
import { picture, square } from './example-streets.mjs';

/** Every service that --maps may ask, and for what. Any other address is asked nothing. */
export const SERVICES = {
  'geo.api.vlaanderen.be': 'photos from the air, the map from near, heights, and the outlines of buildings in Flanders',
  'tile.openstreetmap.be': 'the map',
  'tiles.maps.eox.at': 'photos from space',
  'geoservices-vector.irisnet.be': 'the outlines of buildings in Brussels',
  'www.mercator.vlaanderen.be': 'the noise of roads in Flanders',
  'ows.environnement.brussels': 'the noise of roads in Brussels',
  'inspirepub.waterinfo.be': 'where rain floods',
};

/** What is said to whoever typed the command, and no stack of errors. */
class Wrong extends Error { said = true; }

/** The tries in a folder or one file of it, the last one first. */
export function tries(asked) {
  const at = resolve(asked);
  if (!existsSync(at)) throw new Wrong(`There is no ${asked}. First let a home go through: uv run python -m house try my-homes/first`);
  const folder = statSync(at).isDirectory() ? at : dirname(at), files = folder === at ? readdirSync(at).filter((f) => f.endsWith('.json')).sort().map((f) => join(at, f)) : [at], all = [], old = [];
  for (const file of files) {
    let r = null;
    try { r = JSON.parse(readFileSync(file, 'utf8')); } catch { /* no try of ours */ }
    if (r?.look?.properties?.length === 1 && Array.isArray(r.verdicts)) all.push({ ...r, look: r.look.there ? { ...r.look, properties: r.look.properties.map((p) => rowOf(p, r.look.there)) } : r.look, file, folder }); else old.push(near(file));
  }
  if (!all.length) throw new Wrong(old.length ? `Not a try that can be shown: ${old.join(', ')}. Let the home go through again: uv run python -m house try my-homes/first` : `Nothing was tried yet: ${asked} is empty. First: uv run python -m house try my-homes/first`);
  return all.sort((a, b) => b.look.at - a.look.at);
}

/** The ones that are shown together, those of the last one's wishes, and the others. */
export function together(all) {
  const of = (r) => `${r.look.made_up} ${r.look.whose}`, [last] = all;
  return [all.filter((r) => of(r) === of(last)), all.filter((r) => of(r) !== of(last))];
}

/** A path as it is typed from here, or whole where it is not under here. */
const near = (path) => { const at = relative(process.cwd(), path); return at.startsWith('..') ? path : at; };
const day = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const sentence = (t) => { const s = t.trim().replace(/ The judging goes on without\.$/, ''); return (/^\S*[./]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1)) + (/[.!?]$/.test(s) ? '' : '.'); };
/** Why there is no verdict, behind a colon. */
const why = (failed) => sentence(failed.replace(/^no verdict: /, '')).replace(/^A judge/, 'a judge');
const TIERS = { opportunity: 'Opportunity', maybe: 'Maybe', no: 'No' };

/** The copy of a photo that a result names: from its own folder in photos/ and from nowhere else. A link in the place of that folder is not followed out of out/try either.
 *  A result beside its home's own photos (examples/elsewhere/) has no such folder, and has them from photos/ itself. */
function copyOf(r, file) {
  try {
    const folder = realpathSync.native(r.folder), all = join(folder, 'photos'), its = join(all, basename(r.file, '.json')), own = existsSync(its) ? its : all, at = resolve(folder, file);
    return realpathSync.native(own) === own && dirname(at) === own ? photoIn(own, at) : null;
  } catch { return null; }
}

/** What is laid over the site's pages, as example-site.mjs `serverOf` takes it. `maps`: whether the services may be asked. */
export function laidOver(shown, others, { maps, send }) {
  const [last] = shown, made = last.look.made_up, drawn = made || maps, shots = new Map(), ads = new Map(), homes = new Map(shown.map((r) => [r.home, r]));
  // Outside Flanders and Brussels there is no map of any home, and --maps would change nothing.
  const none = shown.every((r) => r.look.there), away_ = (id) => homes.get(id)?.look.there;
  /** The home that a page is of: the first that it names. */
  const about = (text) => homes.get(/(?:data-shows="|\/p\/)(p_[0-9a-f]+)/.exec(text)?.[1]);
  for (const r of shown) {
    for (const [url, file] of Object.entries(r.look.photos)) shots.set(new URL(url).pathname.slice(1), [r, file]);
    for (const l of r.look.listings) ads.set(l.url, l);
  }
  const numbers = [...ads.keys()].map((url) => [url, new URL(url).pathname.slice(1)]);
  const line = made ? SAID : maps ? 'The map services see which place you look at.' : 'On this computer alone: nobody is asked.';
  const lacks = (r) => [
    ...(r.later ? [`A later try, on ${day(r.later.at)}, came to no verdict: ${why(r.later.failed)} What stands here is of the try of ${day(r.look.at)}.`] : []),
    ...(r.look.failed ? [`No judge has answered yet: ${why(r.look.failed)} What was read of the photos is kept: the same command goes on from there.`] : []),
    ...(r !== last && (r.look.guidance !== last.look.guidance || r.look.hunt.places !== last.look.hunt.places) ? [`Your wishes or places changed since this try, of ${day(r.look.at)}. Its verdict goes by the old ones: try it again.`] : []),
    ...r.look.lacks.map(sentence)];
  const verdict = (r) => { const v = r.verdicts.at(-1)?.verdict; return v ? `${TIERS[v.tier] ?? v.tier}, ${v.score} of 100. ${v.why}` : 'No verdict yet'; };
  const title = (r) => { const p = r.look.properties[0]; return p.street ? `${p.street} ${p.number ?? ''}`.trim() : r.look.name; };

  const first = () => ['What you tried', `<ul>${shown.map((r) => `<li><a href="/p/${r.home}"><b>${esc(title(r))}</b></a> · <a href="/p/${r.home}/trail">how it was worked out</a><small>${esc(verdict(r))}</small><small>${esc(r.look.name)}, tried ${esc(day(r.look.at))}</small></li>`).join('')}</ul>
${others.length ? `<p>Also tried, for other wishes, and not mixed in here: ${others.map((r) => `${esc(r.look.name)} (<code>node look.mjs ${esc(near(r.file))}</code>)`).join(', ')}.</p>` : ''}
<h2 id="wishes">${made ? 'What the made-up buyers want' : 'What you want'}</h2><p class="its">${esc(last.look.guidance.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#+ *(.+)$/gm, '<b>$1</b>')}</p>
<h2>${made ? 'Their' : 'Your'} places</h2>${placesOf(last)}
<h2>To change something</h2><p>${made ? 'This is one of the example homes.' : `Your wishes, your places and the home itself are files in <code>${esc(last.look.whose)}</code>. Change them there and try again.`} A page here saves nothing.${none ? '' : ' On the page of the rooms you can say which side a room is on, and see its hours of sun: that is gone when you stop the program.'}</p>
<h2>What leaves this computer</h2><p>${made ? 'Nothing, while you look. The street is made up. The town map is on this computer.' : maps ? `While you look at a map, this program asks for the part you look at. These services then see which place that is, and this computer’s address on the internet:</p><ul>${Object.entries(SERVICES).map(([host, what]) => `<li>${host}<small>${esc(sentence(what))}</small></li>`).join('')}</ul><p>Nothing else, while you look.`
    : none ? 'Nothing, while you look. There is no map, for the program has none of where it is.' : `Nothing, while you look. So there is no map: with <code>node look.mjs ${esc(near(last.folder) || '.')} --maps</code> the official map services are asked for it, and they then see which place you look at.`}</p>`, true];

  return {
    ids: {}, homes, drawn,
    headers: { 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" },
    said: (text, origin) => { const t = numbers.reduce((all, [url, n]) => all.replaceAll(`${url}/`, `/photos/${n}/`).replaceAll(`"${url}"`, `"/ads/${n}"`), text); return money(UNTRUE.reduce((all, [is, says]) => all.replaceAll(is, says), made ? madeUp(t) : t).replaceAll(ORIGIN, origin), about(t)?.look.there?.currency ?? 'EUR'); },
    heard: (text) => text,
    own(path) {
      const ad = ads.get(numbers.find(([, n]) => path === `/ads/${n}`)?.[0]);
      if (ad) return [...(made ? madeUpAd : adPage)(ad), false];
      return path === '/' || path === ABOUT ? first() : null;
    },
    async file(path, sent, req) {
      const plain = (status, why) => [status, 'text/plain; charset=utf-8', `${why}\n`];
      if (sent && !/^\/p\/[\w-]+\/rooms$/.test(path)) return plain(405, 'Nothing is saved here. Change the files your home is made of, and try it again.');
      const shot = /^\/photos\/(.+)$/.exec(path)?.[1], [, kind, a, b, c] = /^\/tiles\/([a-z-]+)\/(\d+)\/(\d+)(?:\/(\d+))?$/.exec(path) ?? [];
      if (shot) { const its = shots.has(shot) && copyOf(...shots.get(shot)); return its ? [200, ...its] : plain(404, 'no such photo'); }
      if (kind) {
        if (made) {
          if (c === undefined) return ['surface', 'ground', 'houses'].includes(kind) ? [200, kind === 'houses' ? 'application/json' : 'text/plain; charset=x-user-defined', kind === 'houses' ? square(kind, +a, +b) : Buffer.from(square(kind, +a, +b))] : plain(404, 'no such tile');
          const svg = picture(kind, +a, +b, +c);
          return svg ? [200, 'image/svg+xml', svg] : plain(404, 'no such tile');
        }
        if (!maps) return c === undefined ? plain(404, 'No map service is asked. With --maps they are.') : [200, 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'];
        const r = await groundTile(path, send) ?? await tile(path, Date.now(), send);
        // Under a map a picture that did not come would be an empty frame. The grey map lies over another, and is left out.
        if (r.headers.get('x-tile') === 'missing' && kind !== 'plan-grey') return [200, 'image/svg+xml', notCome((+b + +c) % 2 === 0)];
        return [r.status, r.headers.get('content-type') ?? 'text/plain', Buffer.from(await r.arrayBuffer()), { 'cache-control': r.headers.get('cache-control') ?? 'no-store' }];
      }
      // What a home has pages for, and the map. The rest of the site is about running a hunt.
      const page = /^\/p\/([\w-]+)(?:\/(?:trail|rooms|sides|map|others))?$/.exec(path), away = [303, 'text/plain; charset=utf-8', '', { location: '/' }];
      if (page && !homes.has(page[1])) return away;
      if (!drawn && (/^\/all\/map/.test(path) || /^\/p\/[\w-]+\/(?:map|others)$/.test(path)) || away_(page?.[1]) && /\/(?:map|others)$/.test(path)) return away;
      if (!page && path !== '/' && path !== ABOUT && !path.startsWith('/ads/') && !path.startsWith('/all/map') && /text\/html/.test(req.headers.accept ?? '')) return away;
      return null;
    },
    dressed(html) {
      const id = /<article class="d" data-shows="([\w-]+)"/.exec(html)?.[1], its = id && homes.has(id) ? lacks(homes.get(id)) : [];
      const says = its.length ? `<aside class="eg" aria-label="What this try did not have">${its.map((t) => `<p>${esc(t)}</p>`).join('')}</aside>` : '';
      let out = dressed(html, { ids: {} }).replaceAll(SAID, line).replaceAll(`href="${ABOUT}"`, 'href="/"').replaceAll('href="/guidance"', 'href="/#wishes"').replace('</head>', `${CSS}${drawn ? '' : NO_MAP}${id && !homes.get(id)?.verdicts.length ? '<style>.mk{display:none!important}</style>' : ''}</head>`)
        .replace(/<article class="d" data-shows="[\w-]+">/, (open) => open + says);
      // The bar: the page with everything that was tried, and the map where there is one.
      out = out.replace(/<a [^>]*data-tab="(all|map|guidance|search|taste|judges|settings)"[^>]*>[\s\S]*?<\/a>/g, (link, tab) => (tab === 'map' && drawn ? link : ''))
        .replace(/(<a href="\/"[^>]*data-tab="home">[\s\S]*?<span>)Today<\/span>(?:<b class="tbadge"[\s\S]*?<\/b>)?/, '$1What you tried</span>').replace(/<a href="\/"[^>]*>About this example<\/a>/, '')
        .replace(/(<a class="back" href=")\/[^"]*("[^>]*>(?:<svg[\s\S]*?<\/svg>)?)(?:Today|All homes)<\/a>/, '$1/$2What you tried</a>');
      const its_ = about(html);
      if (its_?.look.there) return pageOf(out, its_);
      if (drawn) return out;
      return out.replace(/<a class="btn line s-map"[^>]*>Open the sun map<\/a>/, `<p class="eg-say">${NO_MAPS}</p>`).replace(/<div class="wf-m">/, `<p class="eg-say">${NO_MAPS}</p>$&`);
    },
  };
}
/** What the site says of a hunt that goes on day after day, and what is so of one try. */
const UNTRUE = [
  ['Nothing ruled it out.', 'Not a part of a try: it goes to the judges at once.'],
  ['It did not ring for this home.', 'Not a part of a try.'],
  ['No answer yet.', 'Not a part of a try.'],
  ['This place has not been looked up yet: no noise or flood map is laid over it.', 'A try does not look up noise and floods, so no map of them is laid over it.'],
  [/(?:their spots are|its spot is) kept private, so no map draws (?:it|them)/g, 'a map here does not draw your places'],
  [/(?:It|That) comes by itself(?:, within a day)?\./g, 'Try it again once the maps answer.'],
  [/([Tt])he official map does not say which building this home is in\./g, '$1he official maps do not have what is needed of its building.'],
  ['It is tried again by itself.', 'Try it again.'],
  [' Your answer counts all the same.', ''],
  [' · is that right?', ''],
];
/** Nothing that a page would send: it would be kept in memory, and lost with it. */
const CSS = '<style>form[method="post"],a[href*="building="],.ansbar,.sv,.nt,.acts,.share,.mk h3 small{display:none!important}.eg,.eg-page{overflow-wrap:anywhere}.d>.eg{margin:0 0 14px}</style>', NO_MAP = '<style>.wf-m,.wf-r,#place .src,.mp-t,.mp .by{display:none!important}</style>';
/** In the place of a picture that did not come; every other one says so. */
const notCome = (says) => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e6e9ed"/>${says ? '<g font-family="system-ui,sans-serif" font-size="25" text-anchor="middle" fill="#59626d"><text x="128" y="105">This picture</text><text x="128" y="137">did not come.</text><text x="128" y="169">Try again later.</text></g>' : ''}</svg>`;
const NO_MAPS = 'No map here, since no map service is asked. With <code>--maps</code> behind the command they are, and they then see which place you look at.';
/** An ad as `ad.toml` gives it. */
function adPage(ad) {
  const d = JSON.parse(ad.data), of = (d.photos ?? []).map((s, i) => `<img src="${esc(s)}" alt="Photo ${i + 1}" loading="lazy">`).join('');
  return [`An ad on ${SOURCE_LABEL[ad.source] ?? ad.source}`, `<p>${ad.gone ? 'This ad is gone. ' : ''}These are the words and the photos that the judges were given, from your own files.</p><p><b>${esc(euro(ad.price))}</b></p>
${of ? `<div class="pics">${of}</div>` : ''}<p class="its">${esc(d.description)}</p><p><a href="/p/${ad.property_id}">What the program makes of this home</a></p>`];
}
const placesOf = (r) => { const places = JSON.parse(r.look.hunt.places); return places.length ? `<ul>${places.map((p) => `<li>${esc(p.name)}<small>${esc(p.points.map((q) => q.name).join(', '))}${p.limitKm ? `, ${p.limitKm} km at most` : ''}</small></li>`).join('')}</ul>` : '<p>None, so no distance is told.</p>'; };

/** The one way out: to the services and to nobody else. `ask`: a fetch. A service that does not answer is said once, in a sentence, until it answers again. */
function wayOut(ask) {
  const silent = new Set(), loud = console.error;
  // What tiles.ts and ground-tiles.ts write down of a failure is a stack of errors for each picture. Their own words of it end so.
  console.error = (...a) => { if (!a[0]?.fromAService && !/ answered \d+$|^an answer /.test(a[0]?.message ?? '')) loud(...a); };
  return async (url, init) => {
    const { host, protocol } = new URL(url);
    if (protocol !== 'https:' || !Object.hasOwn(SERVICES, host)) return new Response(null, { status: 404 });
    let r, why;
    try { r = await ask(url, init); } catch (e) { why = e; }
    if (r?.ok) silent.delete(host);
    else if (!silent.has(host)) { silent.add(host); console.log(`${host} ${r ? `answered ${r.status}` : 'did not answer'}: what it would show is left out (${SERVICES[host]}).`); }
    if (r) return r;
    throw Object.assign(new Error(`${host} did not answer`, { cause: why }), { fromAService: true });
  };
}

/** The rows of the homes that are shown, as example-load.mjs `filled` takes them, and when their run was. */
function rowsOf(shown) {
  const [last] = shown, all = (what) => shown.flatMap((r) => r.look[what]), times = shown.map((r) => r.look.at), of = [...new Set(all('properties').map((p) => p.postcode))];
  // A hunt of the site also has a price and a distance to search by. A home that was tried was never searched for: these take the place of the ones the database comes with, and no page here says them.
  const search = { types: ['house', 'apartment'], postcodes: of, price_min: null, price_max: Math.max(...all('properties').map((p) => p.price)), bedrooms_min: null };
  // The site keeps places in Belgium alone. Of a home elsewhere the distances are those that its judge was told (elsewhere.mjs).
  const places = JSON.parse(last.look.hunt.places).every((p) => p.points.every((q) => inBelgium(q.lat, q.lon))) ? last.look.hunt.places : '[]';
  return [{ sun: all('sun'), properties: all('properties'), listings: all('listings'), events: all('events'), hunt: { ...last.look.hunt, places, stations: '[]', ride_km: 50, price_centre: search.price_max }, guidance: last.look.guidance, search },
    { began: Math.min(...times) - 60_000, run: { id: 'r_examples', kind: 'normal', started: Math.min(...times) - 30_000, finished: Math.max(...times) } }];
}

export async function start(asked, { port = 8790, maps = false, ask } = {}) {
  const [shown, others] = together(tries(asked)), made = shown[0].look.made_up;
  for (const s of new Set(shown.flatMap((r) => r.look.listings.map((l) => l.source)))) { if (!SOURCES.includes(s)) SOURCES.push(s); SOURCE_LABEL[s] ??= s.replace(/^site-/, 'Site ').replace(/^./, (c) => c.toUpperCase()); }
  const none = shown.every((r) => r.look.there), [rows, when] = rowsOf(shown), { env } = await filled(rows, shown.map((r) => r.file), when);
  if (shown.some((r) => r.look.there && r.look.there.currency !== 'EUR')) MONEY.sign = MARK;
  const sent = maps && !made && !none ? wayOut(ask) : null;
  // Whatever the site itself would ask of anybody is "not there": the maps alone are asked, by the way above.
  globalThis.fetch = async () => new Response(null, { status: 404 });
  const own = laidOver(shown, others, { maps: !!sent, send: sent });
  const say = [`${shown.length === 1 ? `${shown[0].look.name}, as you tried it` : `${shown.length} homes, as you tried them`}.`];
  if (others.length) say.push(`Judged for other wishes, and not mixed in: ${others.map((r) => `${r.look.name} (node look.mjs ${near(r.file)})`).join(', ')}.`);
  if (maps && made) say.push('It is an example home. Its street is made up. The town map is on this computer. No service is asked.');
  else if (none) say.push('Without a map: the program has none of where this is, and nobody is asked.');
  else if (maps) say.push(`--maps: as you look at a map, these services are asked for the part you look at. They then see which place that is, and this computer's address on the internet:\n${Object.entries(SERVICES).map(([host, what]) => `  ${host.padEnd(32)}${what}`).join('\n')}`);
  else if (!made) say.push(`Without a map, since nobody is asked. With one: node look.mjs ${asked} --maps`);
  console.log(say.join('\n'));
  const up = await listening(serverOf(env, await session(env), { own }), port);
  console.log(`Open this in your browser:\n\n  ${up.url}\n\nTo stop: Ctrl-C.`);
  return up;
}
