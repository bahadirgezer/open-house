// Map tiles, served by the site itself. The sources are official and open; his browser never
// talks to them, so no map provider sees his device or his address. A provider does see which
// tiles the site asks for, and whose site it is: see AGENT below. (The map makes no outside
// request. The page round it can: a home's photo is loaded from the portal that published it,
// without a referrer, as everywhere on the site.) Only real tiles, in a layer named here, are
// ever asked for: of the whole world at the zooms that show it, of Belgium with a margin closer
// in (servable, the one rule the map's script follows too: map/place-kit.ts). Only a whole
// picture of the layer's one kind is ever passed on: a PNG or a JPEG that says it is a tile,
// 256 by 256, ends as its kind ends, and weighs 1 MB at most. A source gets ten seconds and is
// never followed to another address.

import { text } from './lib/html.ts';
import { COVERS } from './map/cover.ts';
import { placeKit, type Spec } from './map/place-kit.ts';

const KIT = placeKit(COVERS);

interface Layer {
  /** What the switch calls it. */
  name: string;
  /** Whose it is: shown on every map that draws it. */
  credit: string;
  min: number;
  max: number;
  /** Where it is served, [west, south, east, north] in degrees: beyond `world`, a tile must touch it. */
  box: [number, number, number, number];
  /** Up to this zoom any tile of the world is served: the zooms a map shows the world at. */
  world?: number;
  /** A view at zoom z is drawn from its tiles of zoom ⌊z + deeper⌋: ½ unless it says (a map, at
   *  the nearest zoom), 1 for a photo (one deeper, sharp on his phone's screen). map/place-kit.ts. */
  deeper?: number;
  /** Where it has something to show, within its box (map/cover.ts): served there only. */
  cover?: string;
  /** The one kind of picture its source sends, and the only one passed on. */
  format: 'png' | 'jpeg';
  url: (z: number, x: number, y: number) => string;
  /** A reading laid over the map, not the picture under it. A tile of it that could not be had
   *  is drawn hatched, "not read": a clear one would read as quiet, or as dry. */
  overlay?: boolean;
}

/** A WMTS source of Digitaal Vlaanderen, in the tile numbering everyone uses. */
const flanders = (service: string, layer: string) => (z: number, x: number, y: number) =>
  `https://geo.api.vlaanderen.be/${service}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=&FORMAT=image/png` +
  `&TILEMATRIXSET=GoogleMapsVL&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`;

const R = 20037508.342789244;   // half the width of the Web Mercator world, in metres
/** A tile's bounds in EPSG:3857: west, south, east, north. */
export function bounds(z: number, x: number, y: number): [number, number, number, number] {
  const s = (2 * R) / 2 ** z;
  return [x * s - R, R - (y + 1) * s, (x + 1) * s - R, R - y * s];
}
/** A WMS map cut to a tile's bounds, 256 px, transparent where nothing is drawn. */
const wms = (base: string, layer: string) => (z: number, x: number, y: number) =>
  `${base}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&CRS=EPSG:3857&BBOX=${bounds(z, x, y).join(',')}` +
  '&WIDTH=256&HEIGHT=256&FORMAT=image/png&TRANSPARENT=true';

/** Belgium with a margin, as lib/place.ts has it: where a point may be, and what an overlay covers. */
const BELGIUM: [number, number, number, number] = [2.5, 49.45, 6.45, 51.55];
/** What Digitaal Vlaanderen's tile services cover, Brussels within it: the bounding box their
 *  capabilities give for the photos and the GRB alike. Outside Flanders and
 *  Brussels inside it, both answer a clear tile. */
const FLANDERS: [number, number, number, number] = [2.53, 50.685, 5.92, 51.52];
/** Up to zoom 10 a picture of the whole world is served: the map can be taken out to the world. */
export const WORLD = 10;
/** From zoom 9 in, the map keeps its middle in Belgium (HOLD, map/place-kit.ts clampView), and its
 *  pictures are served round Belgium only: 3 degrees east and west of it, 1.5 north and south.
 *  That is more than half a frame 2560 by 1440 px at zoom 10, where the photos' tiles, drawn
 *  from one zoom deeper (11), are the first to be held to it: 1.8 degrees of longitude and 0.7 of
 *  latitude. Tiles of zooms 9 and 10 are still the world's. */
const AROUND: [number, number, number, number] = [BELGIUM[0] - 3, BELGIUM[1] - 1.5, BELGIUM[2] + 3, BELGIUM[3] + 1.5];
export const HOLD = { z: 9, box: BELGIUM };

// Checked with real requests, and their terms read. Each
// layer is served at the zooms its source draws and the map uses, and where it is drawn. Not here:
// the NGI's national map (its terms forbid copying and automatic downloading without the NGI's
// leave); OpenStreetMap's own tile servers (their policy asks a relay for a contactable name and
// the browser's Referer, and none is published for this site); CARTO's basemaps (a key, asked for
// with an e-mail address); UrbIS's grey map, which its server no longer serves ("LAYER
// urbisNLGray is not known"; only urbisFR is left, which shows nothing OpenStreetMap does not).
export const LAYERS: Record<string, Layer> = {
  // Sentinel-2 cloudless 2025 by EOX: the whole world from space, 10 m to a pixel, under the
  // photos and further out than they go. Its own pixels stop at zoom 14; closer in, tile 14 is
  // drawn larger. JPEG.
  cloudless: {
    name: 'Satellite', credit: 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025), CC BY-NC-SA 4.0',
    min: 0, max: 14, world: WORLD, box: AROUND, deeper: 1, format: 'jpeg',
    url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`,
  },
  // Flanders' own aerial photographs, winter, the most recent. They cover Brussels too, and are
  // clear outside the two (cover fb). The source serves zooms 0 to 21; drawn from 14 (the view at
  // 13, one deeper), where they are sharper than the satellite's, to 20.
  aerial: { name: 'Aerial', credit: 'Bron: Luchtopnamen Digitaal Vlaanderen', min: 14, max: 20, box: FLANDERS, cover: 'fb', deeper: 1, format: 'png', url: flanders('OMWRGBMRVL', 'omwrgbmrvl') },
  // OpenStreetMap Belgium's map, drawn by Champs-Libres: every zoom, the world from far out, and
  // Belgium and its neighbours in full (in both languages) to zoom 18.
  'osm-be': {
    name: 'Map', credit: 'Map data © OpenStreetMap contributors, tiles by Champs-Libres', min: 0, max: 18, world: WORLD, box: AROUND, format: 'png',
    url: (z, x, y) => `https://tile.openstreetmap.be/osmbe/${z}/${x}/${y}.png`,
  },
  // The large-scale reference map in grey: buildings, house numbers and the parcels, which
  // OpenStreetMap does not map. Close in, over the open map, in Flanders; clear outside it, in
  // Brussels too (cover f).
  'plan-grey': { name: 'Map', credit: 'Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen', min: 17, max: 20, box: FLANDERS, cover: 'f', format: 'png', url: flanders('GRB', 'grb_bsk_grijs') },
  // Overlays of the opened map: road noise (day and night together) and where rain floods.
  // Flanders' road noise is two maps, and the stored reading uses both (house/place.py): every
  // road inside an agglomeration, and the major roads everywhere. Both are drawn, one over the
  // other: with the first alone a home by a motorway outside every agglomeration had its band
  // in the legend and no noise on the map.
  noise: {
    name: 'Noise', credit: 'Road noise 2021: Departement Omgeving, Agentschap Wegen en Verkeer, Stad Antwerpen, Stad Brugge, Stad Gent, Stad Leuven', min: 16, max: 19, box: BELGIUM, overlay: true, format: 'png',
    url: wms('https://www.mercator.vlaanderen.be/raadpleegdienstenmercatorpubliek/ows', 'hh:hh_agglo_weg_lden_2021_c,hh:hh_weg_aan_lden_2021_c'),
  },
  'noise-bxl': {
    name: 'Noise', credit: 'Road noise 2016 © Bruxelles Environnement, CC BY', min: 16, max: 19, box: BELGIUM, overlay: true, format: 'png',
    // Moved: until 1 Dec 2026 it was at wms.environnement.brussels/be_wms, which holds no noise layer any more.
    url: wms('https://ows.environnement.brussels/noise', 'noise_road_lden_16'),
  },
  flood: {
    name: 'Flood', credit: 'Flood-prone from rain 2023, Bron: VMM', min: 16, max: 19, box: BELGIUM, overlay: true, format: 'png',
    url: (z, x, y) => `https://inspirepub.waterinfo.be/arcgis/rest/services/watertoets/watertoets_pluviaal/MapServer/export?bbox=${bounds(z, x, y).join(',')}` +
      '&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image',
  },
};

/** A layer as the map draws it: what map/place-kit.ts needs of it, and nothing of its source. */
export function specOf(key: string): Spec | undefined {
  const l = Object.hasOwn(LAYERS, key) ? LAYERS[key]! : undefined;   // `constructor` is a name every object has, and no layer
  return l && { name: key, min: l.min, max: l.max, box: l.box, ...(l.world !== undefined ? { world: l.world } : {}), ...(l.deeper ? { deeper: l.deeper } : {}),
    ...(l.cover ? { cover: l.cover } : {}), credit: l.credit };
}

// The name the relay gives the sources. It sends no contact detail and no Referer. That is not
// all a source is told: Cloudflare adds a `cf-worker` header naming the site's domain to every
// request a Worker makes, and it cannot be removed (seen in workerd, a placeholder
// there). So a provider can tie the tiles asked for to that domain; not to his device or address.
export const AGENT = 'open-house/0.1 (personal home search, low volume)';
const HOUR = 3600;
const WEEK = 604_800;
const MONTH = 2_592_000;
const BRIEF = 'private, max-age=300';      // a tile that could not be had: tried again in five minutes
/** Milliseconds a source gets to answer, headers and picture. After that its tile could not be
 *  had. Left pending, a noise or flood tile would be clear, and clear reads as quiet, or dry. */
export const PATIENCE = 10_000;
/** The most a tile may weigh, in bytes: 1 MB. The heaviest of the real ones read is
 *  90 kB, and 256 by 256 pixels with nothing squeezed are 262 kB. */
export const MAX_BYTES = 1_048_576;
const TILE_PX = 256;
// A tile is a picture and nothing else: never guessed to be another type, and nothing in it runs.
export const SAFE = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" };
const png = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
// A transparent 256 px PNG: what a tile of the picture under the map looks like when its source
// could not give it, so the map keeps its frame and shows no broken picture.
const EMPTY = png('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAQAAAD2e2DtAAAAlUlEQVR42u3BAQ0AAADCoPdP7ewBFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3AR4AAY/4QuAAAAAASUVORK5CYII=');
// A hatched 256 px PNG: what a tile of an overlay looks like when its source could not give it.
// A dark line beside a light one every 16 px, so it shows on a photo and on a grey map, over a
// faint wash, so no pixel of it is clear; the lines run on from one tile to the next.
const UNREAD = png('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEAAgMAAAAhHED1AAAACVBMVEUUGB////8UGB+oHsi1AAAAA3RSTlP//y4LHACOAAAAr0lEQVR42u3UoRHDABADQRG34OJcgrtIJ4EeVRn3IBCyQPTBzfzmaLssZ/ssy9V+l+VuP8syJjgyJjgzJrgyJrgzJmjGBO+BLcF7YEvwHhifIWOCZkzQjAkaHvCABzzgAQ94wAMe8IAHPOABD3jAAx7wgAc84AEPeMADHvCABzzgAQ94wAMe8IAHPOABD3jAAx7wgAc84AEPeMADHvCABzzgAQ94wAMe8IAHPPiTBz8ftIn/OPjXVQAAAABJRU5ErkJggg==');
const missing = (layer: Layer) => new Response(layer.overlay ? UNREAD : EMPTY,
  { headers: { 'content-type': 'image/png', 'cache-control': BRIEF, 'x-tile': layer.overlay ? 'unread' : 'missing', ...SAFE } });

/** What a source's `cache-control` says of keeping a tile, in seconds: what it allows a cache
 *  that is not his browser, a month at most, and 0 (not kept at all) when it says no-store,
 *  no-cache or private, or gives an age that cannot be read. Undefined: it gives no age, or
 *  there is no `cache-control`. */
function ageSaid(cacheControl: string | null): number | undefined {
  if (cacheControl === null) return undefined;
  const said = cacheControl.toLowerCase().split(',').map((d) => d.trim());
  if (said.some((d) => /^(no-store|no-cache|private)(=|$)/.test(d))) return 0;
  const age = (name: string): number | null | undefined => {
    const d = said.find((x) => x.startsWith(`${name}=`));
    if (d === undefined) return undefined;
    return /^\d{1,10}$/.test(d.slice(name.length + 1)) ? Number(d.slice(name.length + 1)) : null;
  };
  const seconds = age('s-maxage') !== undefined ? age('s-maxage') : age('max-age');
  return seconds === undefined ? undefined : seconds === null ? 0 : Math.min(seconds, MONTH);
}

// A time as HTTP writes one: "Tue, 17 Nov 2026 23:19:34 GMT". Anything else ("0", "-1", a date
// in another form) is no date, which HTTP reads as a time that has passed.
const HTTP_DATE = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

/** How many seconds the site may keep a tile, from everything its source says of keeping it.
 *  Not at all when the source says `Pragma: no-cache` or sends an `Expires` that has passed,
 *  whatever else it says: a no is taken. Else what `cache-control` allows (ageSaid); and where
 *  that gives no age, until an `Expires` yet to come, a month at most. A source that says
 *  nothing of keeping forbids nothing: a month, the last line here, and a call the owner can
 *  veto. `now` is in milliseconds. */
export function mayKeep(said: Headers, now: number): number {
  if ((said.get('pragma') ?? '').toLowerCase().split(',').some((d) => d.trim() === 'no-cache')) return 0;
  const expires = said.get('expires');
  const until = expires === null ? null : HTTP_DATE.test(expires.trim()) ? Date.parse(expires.trim()) : NaN;
  if (until !== null && !(until > now)) return 0;
  const age = ageSaid(said.get('cache-control'));
  if (age !== undefined) return age;
  return until === null ? MONTH : Math.min(MONTH, Math.floor((until - now) / 1000));
}

/** What his own browser is told: a week, or what the source still allows when that is less; and
 *  never under an hour, also for a source that says no-store, so that going back to a map he
 *  just looked at asks nothing again. (That hour is a call the owner can veto.) */
const browserFor = (seconds: number): string => `private, max-age=${Math.min(WEEK, Math.max(HOUR, Math.floor(seconds)))}`;

// How every PNG starts: its eight-byte signature, then the header chunk (its length, 13; its
// name, IHDR), which opens with the width and the height, four bytes each. And how every PNG
// ends: the IEND chunk, which is empty, so its twelve bytes (length, name, checksum) never differ.
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];
const PNG_END = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
const PNG_LEAST = 8 + 25 + 12;   // the signature, the header chunk and the end chunk: no PNG is shorter

// How every JPEG starts: its start-of-image marker, and the marker of the segment after it. And
// how it ends: the end-of-image marker. Its size is in its frame header (SOF), which comes before
// its picture data: two bytes of height, then two of width, after the segment's length and the
// sample precision.
const JPEG_START = [0xff, 0xd8, 0xff];
const JPEG_END = [0xff, 0xd9];
const JPEG_LEAST = 125;   // the markers, a quantisation table, a frame header, a Huffman table and a scan's header: no JPEG is shorter

/** A JPEG's width and height from its frame header, walking its segments from the start; null
 *  when the walk meets the picture data, the end, or anything that is not a segment first. */
export function jpegSize(bytes: Uint8Array): [number, number] | null {
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const m = bytes[at + 1]!;
    if (m === 0xff) { at += 1; continue; }                                  // fill before a marker
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { at += 2; continue; }      // markers that hold nothing
    if (m === 0xd9 || m === 0xda) return null;                              // the end, or the picture data, before any frame header
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (length < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (at + 9 > bytes.length) return null;
      return [(bytes[at + 7]! << 8) | bytes[at + 8]!, (bytes[at + 5]! << 8) | bytes[at + 6]!];
    }
    at += 2 + length;
  }
  return null;
}

/** Whether bytes are a whole tile of a layer's one kind: by the source's own word, by how the
 *  picture starts and by how it ends, 256 by 256. Nothing else is passed on. An SVG can carry
 *  script, and served from the site's own address it would run as the site. A picture whose
 *  source stopped early starts like any other, and a browser draws the rows that came and leaves
 *  the rest clear (a JPEG, grey), which over a noise or flood map reads as quiet, or dry: so a PNG
 *  must end with IEND and a JPEG with its end marker, as every real tile that was read
 *  does. A JPEG is passed on only for a layer whose source sends JPEG, and a PNG only for one that
 *  sends PNG. */
function whole(type: string, bytes: Uint8Array, format: 'png' | 'jpeg'): boolean {
  const said = type.split(';')[0]!.trim().toLowerCase();
  if (format === 'jpeg') {
    if (said !== 'image/jpeg' || bytes.length < JPEG_LEAST) return false;
    if (!JPEG_START.every((v, i) => bytes[i] === v) || !JPEG_END.every((v, i) => bytes[bytes.length - 2 + i] === v)) return false;
    const size = jpegSize(bytes);
    return !!size && size[0] === TILE_PX && size[1] === TILE_PX;
  }
  if (said !== 'image/png' || bytes.length < PNG_LEAST) return false;
  const end = bytes.length - PNG_END.length;
  if (!PNG_START.every((v, i) => bytes[i] === v) || !PNG_END.every((v, i) => bytes[end + i] === v)) return false;
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return head.getUint32(16) === TILE_PX && head.getUint32(20) === TILE_PX;
}
const TYPE = { png: 'image/png', jpeg: 'image/jpeg' } as const;

/** An answer's body, or null when it weighs more than a tile may (MAX_BYTES; `times` that for the outlines of a dense
 *  square, ground-tiles.ts): refused unread where the answer states a longer length, and otherwise as soon as what
 *  has come passes the limit, so no more than that of anything is ever held. A length stated is no promise: the
 *  bytes are counted all the same. */
export async function bodyOf(res: Response, times = 1): Promise<Uint8Array | null> {
  const hangUp = (on: { cancel: () => Promise<void> } | null) => { on?.cancel().catch(() => {}); return null; };
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES * times) return hangUp(res.body);
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES * times) return hangUp(reader);
    pieces.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) { bytes.set(piece, at); at += piece.byteLength; }
  return bytes;
}

/** The tile that holds a point, in the standard numbering. */
export function tileOf(lat: number, lon: number, z: number): [number, number] {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  return [Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n)];
}

/** Whether the relay serves this tile: what a page may draw. The one rule, map/place-kit.ts. */
export function servable(name: string, z: number, x: number, y: number): boolean {
  return KIT.servable(specOf(name), z, x, y);
}

const WHOLE = '(0|[1-9]\\d{0,6})';   // a whole number written the one plain way
const PATH = new RegExp(`^/tiles/([a-z-]{1,12})/${WHOLE}/${WHOLE}/${WHOLE}$`);

/** Answer `GET /tiles/{layer}/{z}/{x}/{y}`. A failure of the source is a tile made here, kept
 *  briefly, that says nothing of what the source said: clear under the map, hatched over it. A
 *  source that does not answer within `patience` milliseconds has failed, and so has one that
 *  answers with a redirect: the relay asks the addresses named in this file and no other. */
export async function tile(path: string, now: number, send: typeof fetch = fetch, patience = PATIENCE): Promise<Response> {
  const m = PATH.exec(path);
  const layer = m && Object.hasOwn(LAYERS, m[1]!) ? LAYERS[m[1]!] : undefined;
  if (!m || !layer) return text('no such tile', 404);
  const [z, x, y] = [Number(m[2]), Number(m[3]), Number(m[4])];
  if (!servable(m[1]!, z, x, y)) return text('no such tile', 404);
  const type = TYPE[layer.format];

  // Cloudflare's cache at this location, when there is one: a tile is kept here only as long as
  // its source allows (mayKeep), and one kept is not asked of its source again until then. A
  // copy that is not a whole tile of the layer's kind (kept before the relay looked at how a PNG
  // ends) is not passed on either: its source is asked again, and what comes takes its place.
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const key = new Request(`https://tiles.house.internal/${m[1]}/${z}/${x}/${y}`);
  const kept = cache ? await cache.match(key) : undefined;
  const copy = kept ? await bodyOf(kept) : null;
  if (kept && copy && whole(type, copy, layer.format)) {
    const left = (Number(kept.headers.get('x-until')) - now) / 1000;
    return new Response(copy, { headers: { 'content-type': type, 'cache-control': browserFor(Number.isFinite(left) ? left : 0), ...SAFE } });
  }

  let bytes: Uint8Array | null;
  let keep: number;
  try {
    // `manual`: a redirect comes back as the 3xx it is, which is not `ok`. (Not `error`: the
    // runtime the site runs on refuses that word outright, and every tile would fail; seen in
    // workerd.) The signal ends the wait for the answer and for its bytes alike.
    const res = await send(layer.url(z, x, y), { headers: { 'user-agent': AGENT }, redirect: 'manual', signal: AbortSignal.timeout(patience) });
    if (!res.ok) return missing(layer);
    keep = mayKeep(res.headers, now);
    bytes = await bodyOf(res);
    if (!bytes || !whole(res.headers.get('content-type') ?? '', bytes, layer.format)) return missing(layer);
  } catch (err) {
    console.error(err);
    return missing(layer);
  }
  if (cache && keep > 0) {
    await cache.put(key, new Response(bytes, { headers: { 'content-type': type, 'cache-control': `public, max-age=${keep}`, 'x-until': String(now + keep * 1000) } }));
  }
  return new Response(bytes, { headers: { 'content-type': type, 'cache-control': browserFor(keep), ...SAFE } });
}
