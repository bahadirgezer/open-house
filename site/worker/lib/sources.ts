// The property sites, as schema/sources.json has them for the program: sources.test.ts holds the two together.

/** A site's name in an ad's key and what a page calls it; whether its ads come by mail; whether no run can say it saw all of
 *  them; and the facts its pages give less often than others' for a reason, as so many of 100 ads: Health holds it to that. */
export interface Source { name: string; label: string; by_mail?: boolean; uncounted?: boolean; gives?: Record<string, number> }

export const REGISTRY: Source[] = [
  // Hiding the address also hides the pin. The build year may be missing or given as zero.
  { name: 'immoweb', label: 'Immoweb', gives: { lat: 89, build_year: 70 } },
  { name: 'immovlan', label: 'Immovlan', gives: { lat: 80 } },
  // A page may omit the condition or floor. This site also prints zero for an unknown floor.
  { name: 'immoscoop', label: 'Immoscoop', gives: { condition: 53, floor: 78 } },
  { name: 'notaris', label: 'Notaris', uncounted: true },

];

export const SOURCES: string[] = REGISTRY.map((s) => s.name);
export const SOURCE_LABEL: Record<string, string> = Object.fromEntries(REGISTRY.map((s) => [s.name, s.label]));
export const BY_MAIL: string[] = REGISTRY.filter((s) => s.by_mail).map((s) => s.name);
export const UNCOUNTED: string[] = REGISTRY.filter((s) => s.uncounted).map((s) => s.name);
/** In 100 ads of this source so many give the fact; 100 where nothing is known. */
export const gives = (source: string, field: string): number => REGISTRY.find((s) => s.name === source)?.gives?.[field] ?? 100;
