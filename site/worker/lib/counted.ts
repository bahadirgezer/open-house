// What to count on where a home's ads contradict themselves or each other. The run settles it by rules (house/settle.py) and
// tells the judge: `settled`, a sentence each, in the judge's input beside the facts that count (`home`). The site says the very same, from that input, so
// there is one place where it is decided and nobody reads a fact here that the judge did not have. An older verdict may have no such sentences:
// its page shows none until its next judge.

import { euro } from './html.ts';

type Json = Record<string, unknown>;
export interface Counted { home: Json; settled: string[] }

/** The same as a JSON text of SQL, of the verdict row `v`: null where the judge was told of nothing settled. With `only`, those facts alone. */
export const COUNTED = (v: string, only?: string[]): string => `(SELECT CASE WHEN json_valid(i.json) THEN CASE WHEN json_type(i.json, '$.settled') = 'array' THEN json_object('settled', json_extract(i.json, '$.settled'), 'home', ${
  only ? `json_object(${only.map((k) => `'${k}', json_extract(i.json, '$.home.${k}')`).join(', ')})` : `json_extract(i.json, '$.home')`}) END END FROM inputs i WHERE i.hash = ${v}.input_hash)`;

export function countedOf(raw: unknown): Counted | null {
  let v: unknown = null;
  try { v = typeof raw === 'string' ? JSON.parse(raw) : null; } catch { return null; }
  if (!v || typeof v !== 'object') return null;
  const { home, settled } = v as Json;
  if (!home || typeof home !== 'object' || Array.isArray(home) || !Array.isArray(settled)) return null;
  return { home: home as Json, settled: settled.filter((s): s is string => typeof s === 'string') };
}

/** Leave out instructions to the judge about old ads and the state of the home. */
export const sentencesOf = (c: Counted | null): string[] => (c?.settled ?? []).filter((s) => !/^(?:old ads|state):/.test(s)).map((s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/€(\d{1,3}(?:,\d{3})+)/g, (_, n: string) => euro(Number(n.replace(/,/g, '')))));

/** The price the text still names beside the price box; null where it names none. */
export function textPrice(c: Counted | null): number | null {
  const price = /^price: .*The text names €([\d,]+)/;
  const m = price.exec(c?.settled.find((s) => price.test(s)) ?? '');
  return m ? Number(m[1]!.replace(/,/g, '')) : null;
}
