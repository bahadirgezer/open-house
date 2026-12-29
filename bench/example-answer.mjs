// What the example says in answer to an address, wherever it is served: on one's own computer (example-site.mjs, `node look.mjs`) or online, for everybody. The site's own code draws the pages;
// here is what is laid over them, and the pages that are the example's own. Nothing in it needs Node or a file, so that it runs anywhere the site does.

import { SOURCES } from '../site/worker/lib/filters.ts';
import { SOURCE_LABEL } from '../site/worker/lib/html.ts';
import { OWNER_HUNT } from '../site/worker/people.ts';
import { HUNT_COOKIE } from '../site/worker/shown.ts';
import { about, ABOUT, adPage, attr, carried, GRADE, inHunt, notHere, plain, story, STORY, told } from './example-pages.mjs';

export { inHunt };
/** The site is asked under this name; what it says of itself is told under the name the visitor used. */
export const ORIGIN = 'https://house.test';
/** The moment at which the example stands still. */
export const NOW = Date.UTC(2026, 11, 27, 11, 30);
/** What is about running a site of one's own: one page says so for all of it. */
const RUNNING = /^\/(?:settings|notifications|hunts|health|same|logout|login|numbers|api)(?:\/|$)/;

// The same credits appear in HTML, JSON and the scripts the site sends to the browser.
// In 3D the site merges the credit for houses into the aerial photo's. Here the two
// credits are different. Leave the map's alone and add the scan only if it is missing.
const C = String.raw`(?:©|&copy;|\\xA9|\\u00A9)`;
const OSM = '© OpenStreetMap contributors', AIR = 'Drawn from the map © OpenStreetMap contributors · Heights © Digitaal Vlaanderen';
const MADE = [
  [/if\(v\.tall>0\)(?:\{var h='ouses and heights [^\n]+?\+h\)\}|out\.push\('Houses and heights,[^\n]+?'\);)/g,
    "if(v.tall>0&&!out.some(function(s){return s.includes('Digitaal Vlaanderen')}))out.push('Heights © Digitaal Vlaanderen');"],
  // In the published pages the credit is already a link. In a layer's settings it is text.
  [/Map data (<a [^>]+>© OpenStreetMap contributors<\/a>), tiles by <a [^>]+>Champs-Libres<\/a>/gi, '$1'],
  [/EOxCloudless [^<]+<a [^>]+>CC BY-NC-SA 4\.0<\/a>/gi, AIR],
  [new RegExp(String.raw`EOxCloudless https:\S+ by EOX IT Services GmbH \([^)]*\)(?:, CC BY-NC-SA 4\.0)?|Aerial photo ${C} Digitaal Vlaanderen|Bron: Luchtopnamen Digitaal Vlaanderen`, 'gi'), AIR],
  [new RegExp(`Map data ${C} OpenStreetMap contributors, tiles (?:generated )?by Champs-Libres|GRB ${C} Digitaal Vlaanderen|Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen`, 'gi'), OSM],
  [/Digitaal Vlaanderen, Paradigm/gi, 'Digitaal Vlaanderen'],
  [/aerial photo\b/gi, 'view from the air'],
  [/Road noise 2021: Departement Omgeving, Agentschap Wegen en Verkeer, Stad Antwerpen, Stad Brugge, Stad Gent, Stad Leuven/gi, 'Road noise unavailable'],
  [new RegExp(`(?: ${C} |, Bron: )(?:Departement Omgeving|Bruxelles Environnement(?:, CC BY)?|VMM)`, 'gi'), ' unavailable'],
  [/(<small class="attr">[^<]*?)© OpenStreetMap contributors/g, '$1<a href="https://www.openstreetmap.org/copyright" rel="noreferrer noopener" target="_blank">© OpenStreetMap contributors</a>'],
];
/** A script on a page may write the sign of a credit as \xA9: the tool that puts the Worker together does that to every script made from a function. */
export const madeUp = (text) => MADE.reduce((t, [is, says]) => t.replace(is, says), text);

/** The two sites of the example, which do not exist, take the place of the real ones: a list can be narrowed to them, and a page names them. */
export function twoSites(ads) {
  const sites = [...new Set(ads.map((l) => l.source))].sort();
  SOURCES.splice(0, SOURCES.length, ...sites);
  for (const s of sites) SOURCE_LABEL[s] = s.replace('site-', 'Site ').toUpperCase().replace('SITE', 'Site');
}

/** Which hunt a page shows is said by its address alone, `?c=`: the example keeps no choice of anybody's, in no cookie, tab or database, so a link says all there is to say.
 *  The site takes the hunt that was last chosen from a cookie. Here it is given the address's as if that had been chosen; without one it shows the first, Lena and Tom's. */
export const chosen = (url) => { const c = url.searchParams.get('c') ?? ''; return /^h_[a-z0-9]{10}$/.test(c) ? `${HUNT_COOKIE}=${c}` : ''; };
/** What the site's script keeps of the choice, in a tab and in a cookie: nothing. The tab's hunt is the page's. */
const KEPT = [[/const tab=\(\)=>\{const h=ss\('hunt:'\+me\);return h&&ID\.test\(h\)\?h:''\};/g, 'const tab=()=>mine;'], [/const jar=h=>\{if\(h\)try\{document\.cookie='__Host-house_hunt=[^}]*\}catch\(e\)\{\}\};/g, 'const jar=()=>{};'],
  // A link in the bar would get the page's hunt, whatever it says itself: there stand the ways to the other hunts.
  [/if\(a\)at\(a,!!a\.closest\('nav\.tabs'\)\)/g, `if(a)at(a,a.hasAttribute('data-tab'))`]];
/** The pages that a switch opens again in the other hunt. From any other it opens Today. */
const AGAIN = /^\/(?:$|(?:all(?:\/map)?|guidance|search|judges|taste)$|p\/[\w-]+(?:\/(?:trail|rooms|map))?$)/;
/** A switch as a link, where the site has a form that saves the choice: it works without a script, in a new tab, and where nothing is kept. */
const linked = (html) => html.replace(/<form method="post" action="\/switch"[^>]*><input type="hidden" name="hunt" value="(h_[a-z0-9]{10})"><input type="hidden" name="back" value="([^"]*)">\s*<button([^>]*)>([\s\S]*?)<\/button><\/form>/g,
  (_, hunt, back, more, inside) => { const to = plain(back); return `<a href="${attr(inHunt(AGAIN.test(new URL(to, ORIGIN).pathname) ? to : '/', hunt))}"${more}>${inside}</a>`; });
/** The hunt a page or a part of one is drawn for, or nothing. */
const huntOf = (html) => (/<main[^>]*\bdata-hunt="(h_[a-z0-9]{10})"/.exec(html) ?? /\bdata-hunt="(h_[a-z0-9]{10})"/.exec(html))?.[1] ?? null;
/** The example over its rows. `photos`: the folder of each ad's photos under examples/photos, by the ad's address; `names`: each home's name by its id; `listings`: the ads as rows. */
export function exampleOf({ photos = {}, names = {}, listings = [] }) {
  const whole = (text) => { const html = KEPT.reduce((t, [is, says]) => t.replace(is, says), linked(text)), hunt = huntOf(html), says = told(html, ids, hunt); return hunt && hunt !== OWNER_HUNT ? carried(says, hunt) : says; };
  const ids = Object.fromEntries(Object.entries(names).map(([id, name]) => [name, id])), numbered = Object.keys(photos).map((url) => [url, url.split('/').at(-1)]);
  const adOf = Object.fromEntries(listings.map((l) => [l.url.split('/').at(-1), l]));
  return {
    ids,
    /** The folder of the photos at /photos/<number>/, by that number. */
    folders: Object.fromEntries(numbered.map(([url, n]) => [n, photos[url]])),
    /** What the site said, as the example says it. An ad and its photos are at addresses that do not exist: here they come from the example itself. */
    said: (text, origin) => madeUp(numbered.reduce((t, [url, n]) => t.replaceAll(`${url}/`, `/photos/${n}/`).replaceAll(`"${url}"`, `"/ads/${n}"`), whole(text))).replaceAll(ORIGIN, origin),
    /** And what a page sends back, with the ads' own addresses again. `say`: how the form writes an address. */
    heard: (text, say) => numbered.reduce((t, [url, n]) => t.replaceAll(say(`/photos/${n}/`), say(`${url}/`)), text),
    /** A page of the example's own at an address, as example-pages.mjs `instead` takes it: its title, its words, and what is lit in the bar. Null: the site draws it. */
    own(path, online = false, repo = '') {
      if (RUNNING.test(path)) return [...notHere(ids, path.split('/')[1]), false];
      if (path === ABOUT) return [...about(ids, online, repo, online && repo ? GRADE : ''), true];
      if (path === STORY && ids['14-bright-flat']) return ['', story(repo, !online).html, false];
      const ad = adOf[/^\/ads\/(\d+)$/.exec(path)?.[1]];
      return ad ? [...adPage(ad), false] : null;
    },
  };
}
