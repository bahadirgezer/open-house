// Where this site is and the address its mail comes from: SITE_URL and MAIL_FROM, set as variables in wrangler.jsonc. What is
// written here stands in when they are not set. A link in a push needs the whole address, and a timer has no request to take it from.

import type { Env } from '../env.ts';

/** What this program is called under its icon on a phone, and what the title of an alarm begins with. */
export const APP = 'Open House';
export const ALARM = 'open-house: ';

/** The site's address, with no slash at its end. The same for as long as the Worker runs: `useAddress` sets it before anything is read. */
export let SITE = 'https://house.example';
export let MAIL_FROM = 'house@house.example';
/** Its name alone, as a sentence says it. */
export const siteName = (): string => new URL(SITE).host;

/** Take the addresses from the Worker's variables. One that is no web address is said in the log and left. */
export function useAddress(env: Pick<Env, 'SITE_URL' | 'MAIL_FROM'>): void {
  if (env.MAIL_FROM) MAIL_FROM = env.MAIL_FROM;
  if (!env.SITE_URL) return;
  if (URL.canParse(env.SITE_URL) && /^https?:/.test(env.SITE_URL)) SITE = new URL(env.SITE_URL).origin;
  else console.error({ message: 'SITE_URL is no address that starts with https://: a link in a push does not open this site' });
}
