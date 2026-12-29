// Two homes side by side, on shared axes: how each fits his taste, mirrored, then price per
// m², living area, the distance to the centre and the energy each uses. Reached from a home on
// his shortlist; read only. What one home does not say is left off its side, never guessed.

import type { Env } from '../env.ts';
import { backTo, hinted, pageHunt, placesOf, tagOf, type Who } from '../people.ts';
import { distances, kmTo, spoken, fromBefore } from '../lib/places.ts';
import { fitMirror, kmWords, readFit, twoOnALine } from '../lib/draw.ts';
import { CHEVRON_LEFT, esc, euro, notFound, page, photo, place, present, saidTwice, seeOther, streetLine } from '../lib/html.ts';
import { mergedInto, propertyView, type PropertyView } from '../store.ts';
import { railState } from './settings.ts';
import { huntLine, huntName } from './switch.ts';
import { placeCompare } from './place.ts';
import { placeOf } from '../lib/place.ts';
import { payOf } from '../lib/price.ts';

const ID = /^[A-Za-z0-9_-]{1,64}$/;   // as the /p/{id} routes take an id

function stated(v: PropertyView, field: string): unknown {
  for (const l of v.listings) if (present(l.data[field])) return l.data[field];
  return null;
}
const numberOr = (raw: unknown): number | null => {
  const n = Number(raw);
  return raw !== null && raw !== undefined && raw !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

/** One home's side, a link to its page, in the page's hunt (`tag`, people.ts tagOf). */
function side(v: PropertyView, cls: string, tag?: string): string {
  const p = v.property;
  const urls = v.listings.flatMap((l) => (Array.isArray(l.data.photos) ? l.data.photos : [])).filter((u): u is string => typeof u === 'string');
  const img = photo(p.main_photo ?? urls[0]);
  return `<a class="one" href="/p/${esc(p.id)}${esc(hinted(tag))}"><span class="ph">${img}</span><b><i class="key ${cls}" aria-hidden="true"></i>${esc(streetLine(p) || place(p.postcode) || 'Address unknown')}</b><span>${
    present(p.price) ? esc(euro(payOf(p) ?? Number(p.price))) : 'Price unknown'}</span></a>`;
}

/** Asked without two different homes: what the page is, and how to get there. Still a 400. */
async function noPair(env: Env, who: Who, now: number): Promise<Response> {
  const body = `<div class="page"><h1 class="title">Side by side${huntLine(who, pageHunt(who))}</h1><p class="lead">Two homes on shared lines: their fit, price per m², size, the way to the centre and their energy.</p>
<p class="lead">Open a home on your shortlist and tap “Side by side with” another one there.</p>
<p><a class="btn line again" href="/all?mine=watching&amp;mine=visiting&amp;mine=offer${esc(hinted(tagOf(who, pageHunt(who)), true))}">Your shortlist</a></p></div>`;
  return page('Side by side', body, 400, true, { active: 'home', rail: await railState(env, who, now), huntName: huntName(who, pageHunt(who)) });
}

export async function renderCompare(env: Env, who: Who, url: URL, now: number): Promise<Response> {
  const a = url.searchParams.get('a') ?? '';
  const b = url.searchParams.get('b') ?? '';
  if (!ID.test(a) || !ID.test(b) || a === b) return noPair(env, who, now);
  // A home the matcher has since found is another one: compare under the id it lives under now,
  // as /p/{id} does; two that turned out to be one home go to its page.
  const [ma, mb] = await Promise.all([mergedInto(env, a), mergedInto(env, b)]);
  if (ma || mb) {
    const [na, nb] = [ma ?? a, mb ?? b];
    return seeOther(backTo(who, na === nb ? `/p/${encodeURIComponent(na)}` : `/compare?a=${encodeURIComponent(na)}&b=${encodeURIComponent(nb)}`, pageHunt(who)));
  }
  // Each home and its place are asked for in the same moment, not one after the other.
  const [va, vb, rail, pa, pb] = await Promise.all([propertyView(env, pageHunt(who), a), propertyView(env, pageHunt(who), b), railState(env, who, now), placeOf(env, a), placeOf(env, b)]);
  if (!va || !vb) return notFound();

  const nameA = streetLine(va.property) || 'The first home';
  const nameB = streetLine(vb.property) || 'The second home';
  const fa = va.verdict ? readFit(va.verdict.fit) : null;
  const fb = vb.verdict ? readFit(vb.verdict.fit) : null;
  const both = (va2: number | null, vb2: number | null, fmt: (v: number) => string, tail = '') =>
    `${va2 === null ? 'not known' : fmt(va2)} against ${vb2 === null ? 'not known' : fmt(vb2)}${tail}`;

  const ppm2 = (v: PropertyView) => {
    const price = numberOr(v.property.price), area = numberOr(v.property.living_m2 ?? stated(v, 'living_m2'));
    return price !== null && area !== null ? price / area : null;
  };
  const area = (v: PropertyView) => numberOr(v.property.living_m2 ?? stated(v, 'living_m2'));
  const kwh = (v: PropertyView) => numberOr(stated(v, 'epc_kwh'));
  // To the centre alone: Compare has no station line, so it measures to none.
  const da = distances(va.property.lat, va.property.lon, []), db = distances(vb.property.lat, vb.property.lon, []);
  // Both measured to the same city's centre, or the line would compare two things.
  const sameCity = da && db && da.city.name === db.city.name;
  const centreA = da ? da.centre : null, centreB = db ? db.centre : null;
  const cityCentre = (da ?? db)?.city.centre ?? 'the centre';

  const rows: string[] = [];
  const instrument = (title: string, svg: string) => (svg ? `<div class="inst"><p class="l"><span>${title}</span></p>${svg}</div>` : '');
  const euroOf = (v: number) => euro(v);
  rows.push(instrument('Price per m²', twoOnALine(ppm2(va), ppm2(vb), euroOf, `${both(ppm2(va), ppm2(vb), euroOf)} per m²`)));
  rows.push(instrument('Living area', twoOnALine(area(va), area(vb), (v) => `${Math.round(v)} m²`, both(area(va), area(vb), (v) => `${Math.round(v)} m²`))));
  // A hunt's own places: the row measures to its first place, "To
  // School", each home's km or "No location known"; a hunt from before places (Station, then Centre), and one with none, keep the centre.
  const places = placesOf(who);
  const first = places.length && !fromBefore(places) ? places[0]! : null;
  const kmOfHome = (v: PropertyView) => {
    const lat = numberOr(v.property.lat), lon = numberOr(v.property.lon);
    return first && lat !== null && lon !== null && distances(lat, lon, []) ? kmTo(first, lat, lon).km : null;
  };
  // Every km said the English way to a screen reader, "1.8 km"; a street, as Dutch.
  const kmSaid = (v: number) => spoken(v, 'km');
  if (first) {
    const ka = kmOfHome(va), kb = kmOfHome(vb);
    const caption = (km: (v: number) => string, html: boolean) => {
      const one = (v: PropertyView, name: string, k: number | null) =>
        `${html && streetLine(v.property) ? `<span lang="nl">${esc(name)}</span>` : html ? esc(name) : name}: ${k === null ? 'No location known' : km(k)}.`;
      return `${one(va, nameA, ka)} ${one(vb, nameB, kb)}`;
    };
    rows.push(ka !== null && kb !== null
      ? instrument(`To ${esc(first.name)}`, twoOnALine(ka, kb, kmWords, `${both(ka, kb, kmSaid)} to ${first.name}, in a straight line`))
      : `<div class="inst"><p class="l"><span>To ${esc(first.name)}</span></p><p class="cap said">${
        saidTwice(caption(kmWords, false), caption(kmSaid, false), caption(kmWords, true), caption(kmSaid, true))}</p></div>`);
  } else if (da && db && !sameCity) {
    // Each is measured to its own city: two distances to two places are not one comparison.
    rows.push(`<div class="inst"><p class="l"><span>To the centre</span></p><p class="cap said">${esc(`Measured to different cities: ${da.city.name} and ${db.city.name}.`)}</p></div>`);
  } else {
    rows.push(instrument(`To ${esc(cityCentre.replace(/^the /, ''))}`, twoOnALine(centreA, centreB, kmWords,
      `${both(centreA, centreB, kmSaid)} to ${cityCentre}, in a straight line`)));
  }
  rows.push(instrument('Energy, kWh per m² a year', twoOnALine(kwh(va), kwh(vb), (v) => `${Math.round(v)} kWh`, both(kwh(va), kwh(vb), (v) => `${Math.round(v)} kWh`))));

  // Back to the first home, at the links that opened this (its compare part); with script, back along his trail.
  // Each way out opens the page's hunt.
  const tag = tagOf(who, pageHunt(who));
  const body = `<a class="back" href="/p/${esc(a)}${esc(hinted(tag))}#compare-${esc(a)}">${CHEVRON_LEFT}${esc(nameA)}</a>
<div class="cmpp"><h1 class="title">Side by side${huntLine(who, pageHunt(who))}</h1>
<div class="cmp-h">${side(va, 'k1', tag)}${side(vb, 'k2', tag)}</div>
${placeCompare({ ...va.property, id: a } as Parameters<typeof placeCompare>[0], pa, { ...vb.property, id: b } as Parameters<typeof placeCompare>[0], pb, placesOf(who))}
${fa || fb ? `<h2>Against your taste</h2>${fitMirror(fa, fb, [nameA, nameB])}${!fa || !fb ? `<p class="cap">${esc(!fa ? nameA : nameB)} has no fit from the judge yet: its side is left open.</p>` : ''}` : ''}
<h2>The numbers</h2><div class="nums">${rows.join('')}</div>
<p class="cap">Filled dot: ${esc(nameA)}. Ring: ${esc(nameB)}.</p></div>`;
  return page(`${nameA} and ${nameB}`, body, 200, true, { active: 'home', bodyClass: 'solo', rail, huntName: huntName(who, pageHunt(who)) });
}
