// What a home's events say of the home, and what of one ad alone, worked out from the rows its
// page reads. Unread asks the same of the database, for the news alone (store.ts ASIDE): one rule written twice, and
// history.test.ts holds the two to the same answer on thousands of made-up events.

import type { EventRow } from '../store.ts';

/** An ad the home holds today, as its row says it. */
export interface Ad { key: string; first_seen: number; status: string | null; price: number | string | null }

const LIFE = new Set(['new', 'relisted', 'gone', 'status']), PRICED = new Set(['new', 'relisted', 'price']);
const STANDS: Record<string, number> = { under_option: 2, for_sale: 1 };
const standing = (status: unknown) => STANDS[String(status)] ?? 0;

/** The home's events with what each says (`aside`, `stood`), in the order given: newest first. Those of an ad that is
 *  another home's now are left out. */
export function told(events: EventRow[], ads: Ad[]): EventRow[] {
  const of = new Map<string, EventRow[]>(ads.map((ad) => [ad.key, []]));
  for (const e of [...events].reverse()) of.get(e.listing_key)?.push(e);      // each ad's own, oldest first

  /** The other ads that offered the home just before `e`, or once all of its moment was said: each one's standing and price. */
  const beside = (e: EventRow, after: boolean) => {
    if (e.listing_key === '') return [];
    const by = (at: number) => (after ? at <= e.at : at < e.at);
    return ads.flatMap((ad) => {
      if (ad.key === e.listing_key || !by(ad.first_seen)) return [];
      const its = of.get(ad.key)!, past = its.filter((s) => by(s.at)), next = its.filter((s) => !by(s.at));
      const last = past.filter((s) => LIFE.has(s.kind)).at(-1);
      if (last ? last.kind === 'gone' || (last.kind === 'status' && last.new === 'sold') : next.some((s) => s.kind === 'new')) return [];
      // What it said last, else what its next change says it was until then, else its row.
      const status = (last?.kind === 'status' ? last.new : null) ?? next.find((s) => s.kind === 'status')?.old ?? ad.status;
      const price = past.filter((s) => PRICED.has(s.kind)).at(-1)?.new ?? next.find((s) => s.kind === 'price')?.old ?? ad.price;
      return [{ stands: status === 'under_option' ? 2 : 1, price: Number(price) }];
    });
  };
  const cheaper = (others: Array<{ price: number }>, than: number) => others.some((o) => o.price > 0 && o.price < than);

  return events.filter((e) => e.listing_key === '' || of.has(e.listing_key)).map((e) => {
    switch (e.kind) {
      case 'relisted': return { ...e, aside: Number(beside(e, false).length > 0) };
      case 'gone': return { ...e, aside: Number(beside(e, true).length > 0) };
      case 'status': {
        const [stood, stands] = [[e.old, false], [e.new, true]].map(([own, after]) => Math.max(standing(own), ...beside(e, after as boolean).map((o) => o.stands))) as [number, number];
        return { ...e, stood, aside: Number(stands !== standing(e.new) || stood === standing(e.new)) };
      }
      case 'price': {
        const [was, is] = [Number(e.old), Number(e.new)], after = beside(e, true);
        return { ...e, aside: Number(was > 0 && is > 0 ? cheaper(beside(e, false), was) || cheaper(after, is) : after.length > 0) };
      }
      default: return e;
    }
  });
}
