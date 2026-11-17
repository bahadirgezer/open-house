// The postcode areas of Belgium that the map on The search draws: one TopoJSON file from
// OpenStreetMap (site/postcodes/SOURCE.md). It is in the Worker as its text (wrangler.jsonc,
// rules), so serving it costs nothing. The page fetches it, and his browser keeps it: its address
// names its content, so a rebuilt file comes at a new address and the old one is never asked again.

import SHAPES from '../../postcodes/belgium-postcodes.topo.json';

let named: Promise<string> | null = null;

/** Where the shapes are: /search/postcodes.<the first 12 hex of their SHA-256>.json. */
export function shapesPath(): Promise<string> {
  named ??= crypto.subtle.digest('SHA-256', new TextEncoder().encode(SHAPES)).then((d) =>
    `/search/postcodes.${[...new Uint8Array(d).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')}.json`);
  return named;
}

/** The shapes at their address, for his browser to keep a year; null at any other address. */
export async function shapesFile(path: string): Promise<Response | null> {
  if (path !== (await shapesPath())) return null;
  return new Response(SHAPES, {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}
