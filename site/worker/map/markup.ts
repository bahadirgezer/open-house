// What the server draws of The search's map: its frame, which the page's script fills (client.ts) and a page without script
// never shows. And what a suggestion for the search changes, in words.

import { esc, euro, TYPE_LABEL } from '../lib/html.ts';
import type { Scope } from '../store.ts';

const FIT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';

/** The map's frame. Its script fetches the shapes (`shapes`, map/shapes.ts), and from the hunt of the page (`tag`, its links')
 *  the homes (pages/search.ts searchHomesFile) and the facts per postcode (map/facts.ts). */
export const mapShell = (shapes: string, tag: string): string => `<div class="pcmap live" id="pcmap" data-shapes="${esc(shapes)}" data-homes="/search/homes${esc(tag)}" data-facts="/search/facts${esc(tag)}">
<div class="mv" tabindex="0" role="group" aria-roledescription="map" aria-label="Map" aria-describedby="pcmap-note"></div>
<p class="vh" id="pcmap-note">Arrow keys move the map, plus and minus zoom, and 0 shows it all again.</p>
<p class="mload" hidden></p>
<div class="mcity" role="group" aria-label="Show" hidden></div>
<div class="mzoom"><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="fit" aria-label="Show it all again" hidden>${FIT}</button></div>
<div class="legend" aria-hidden="true"></div>
<p class="credit">© <a href="https://www.openstreetmap.org/copyright" rel="noreferrer noopener" target="_blank">OpenStreetMap</a></p>
<p class="mhint" hidden>Use two fingers to move the map</p>
<div class="card" id="pccard" hidden></div>
</div>`;

const types = (x: string[]) => x.map((y) => TYPE_LABEL[y]!.toLowerCase()).join(' and ');

/** What a suggestion changes besides its postcodes, in words: "Up to: € 520.000, now € 500.000". */
export function fieldChanges(was: Scope, next: Scope): string[] {
  const out: string[] = [];
  const price = (n: number | null) => (n === null ? 'any price' : euro(n));
  if (types(next.types) !== types(was.types)) out.push(`Type: ${types(next.types)}, now ${types(was.types)}`);
  if (next.price_min !== was.price_min) out.push(`From: ${price(next.price_min)}, now ${price(was.price_min)}`);
  if (next.price_max !== was.price_max) out.push(`Up to: ${price(next.price_max)}, now ${price(was.price_max)}`);
  if (next.bedrooms_min !== was.bedrooms_min) {
    out.push(`Bedrooms, at least: ${next.bedrooms_min ?? 'any'}, now ${was.bedrooms_min ?? 'any'}`);
  }
  return out;
}
