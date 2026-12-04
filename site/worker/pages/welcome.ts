// The welcome card: after a first sign-in ever, one card on Today and on a home's page, right after the page's h1.
// It says whom the homes are found for, from the reader's side, and who answers together, from the
// hunt's crew the page has read already: no read of its own. OK puts it away on every device.

import type { Env } from '../env.ts';
import { backTo, mayWrite, type Who } from '../people.ts';
import { listed, type Crew } from '../crew.ts';
import { esc, huntField, seeOther, text } from '../lib/html.ts';

/** Where OK may come back to: Today, or a home's page, as the card's form names it. */
const BACK = /^\/(p\/[A-Za-z0-9_-]+)?(\?[A-Za-z0-9_=&%.+-]*)?$/;

/** The card, while `who` has not been welcomed; else nothing. `back`: the page it is drawn on.
 *  "Welcome, Mom. The homes here are found for you and Dad. You, Dad and Ada answer together.
 *  Any of you can change an answer, and the others are told." With the reader alone, its first two. */
export function welcomeCard(who: Who, crew: Crew, back: string): string {
  if (who.person.welcomedAt !== null) return '';
  const me = who.person.id;
  const here = crew.mates.filter((m) => !m.removed);
  const forWhom = [...(here.some((m) => m.id === me && m.forThem) ? ['you'] : []), ...here.filter((m) => m.forThem && m.id !== me).map((m) => m.name)];
  const with_ = here.filter((m) => m.id !== me).map((m) => m.name);
  const words = [
    `<b>${esc(`Welcome, ${who.person.name}.`)}</b>`,
    forWhom.length ? esc(`The homes here are found for ${listed(forWhom)}.`) : '',
    with_.length ? esc(`${listed(['You', ...with_])} answer together.`) : '',
    with_.length === 1 ? 'Either of you can change an answer, and the other is told.' : with_.length > 1 ? 'Any of you can change an answer, and the others are told.' : '',
  ].filter(Boolean).join(' ');
  return `<div class="hello"><p>${words}</p><form method="post" action="/welcome" data-seen><input type="hidden" name="back" value="${esc(BACK.test(back) ? back : '/')}"><button type="submit" class="btn">OK</button>${huntField(crew.hunt)}</form></div>`;
}

/** OK: `who` is welcomed, once, whichever device asks. The page's script has put the card away
 *  itself (lib/html.ts WELCOME); a plain form comes back to the page it was on. A page drawn for
 *  someone else (a device two people share, signed in as the other since) welcomes nobody: the
 *  person signed in now has not seen theirs. */
export async function postWelcome(request: Request, env: Env, who: Who, now: number): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  const by = form.get('person');
  if (!(typeof by === 'string' && by !== '' && by !== who.person.id)) {
    // Welcomed, they know each of their hunts by its name now, and are told of no rename from before,
    // nor of a change of places: written first, and only while they
    // are not yet welcomed, so a second OK, from another device, puts away no rename or change that came since.
    await env.DB.batch([
      env.DB.prepare(`UPDATE members SET known_name = (SELECT name FROM hunts WHERE hunts.id = members.hunt_id),
          known_places = (SELECT places_version FROM hunts WHERE hunts.id = members.hunt_id)
        WHERE person_id = ?1 AND removed_at IS NULL AND EXISTS (SELECT 1 FROM people WHERE id = ?1 AND welcomed_at IS NULL)`).bind(who.person.id),
      env.DB.prepare(`UPDATE people SET welcomed_at = ?2 WHERE id = ?1 AND welcomed_at IS NULL`).bind(who.person.id, now),
    ]);
  }
  if (request.headers.get('x-live') === '1') return new Response(null, { status: 204 });
  const back = String(form.get('back') ?? '');
  // Back to the hunt its page was drawn for, for someone in two or more: only one of theirs.
  const hunt = String(form.get('hunt') ?? '');
  const to = BACK.test(back) ? back : '/';
  return seeOther(mayWrite(who, hunt) ? backTo(who, to, hunt) : to);
}
