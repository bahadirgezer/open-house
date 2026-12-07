// Pushes in Settings, a switch per house hunt.
// For someone in two or more hunts, right after Your house hunts: a row per hunt, in their order, each the
// switch of that hunt's pushes for them and a form of its own, so that a page without script turns it too. Its script is
// lib/html.ts PUSHES. For someone in one hunt Settings stays as it is; their pushes come back on from the
// notifications page, which posts here too.

import type { Env } from '../env.ts';
import { hereOf, type Who } from '../people.ts';
import { shortName } from '../crew.ts';
import { esc, seeOther, text } from '../lib/html.ts';
import { setPushes } from '../store.ts';

/** The Pushes group, for someone in two or more hunts: a switch per hunt, named by its short name and its name holding
 *  the words it shows ("Pushes, Mom & Dad"; WCAG 2.5.3), on as their `pushes_on` is. A tap asks for what its `on`
 *  holds: "0" under a switch that is on. With no device of theirs proven (`proven` false), the group ends with a line
 *  and the notifications page's link; without the site's key (`proven` undefined) no device can be, and nothing is
 *  said. '' for someone in one hunt. It reads nothing: Settings has read all it says. */
export function pushesGroup(who: Who, proven?: boolean): string {
  if (who.hunts.length < 2) return '';
  const rows = who.hunts.map((m) => {
    const name = shortName(who, m.hunt);
    return `<form method="post" action="/settings/pushes"><input type="hidden" name="hunt" value="${esc(m.hunt)}"><input type="hidden" name="on" value="${m.pushes ? '0' : '1'}">`
      + `<button class="item" role="switch" aria-checked="${m.pushes}" aria-label="${esc(`Pushes, ${name}`)}"><span class="txt">${esc(name)}</span><span class="switch" aria-hidden="true"></span></button></form>`;
  }).join('');
  const none = proven === false ? '<p class="gnote">No device of yours takes pushes yet. <a href="/notifications">Notifications</a></p>' : '';
  return `<section id="pushes" class="group"><h2>Pushes</h2>${rows}${none}</section>\n`;
}

/** A switch's tap: the hunt its form names (hereOf: one not theirs is 403, a tap someone else made on this device 409;
 *  someone in one hunt may name none), its pushes on ("1") or off ("0") for them (store.ts setPushes). With x-live, 204:
 *  the switch has said its own new state. A form goes back to the group, or to the notifications page it came from. */
export async function postPushes(request: Request, env: Env, who: Who, _now: number): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('Not saved: not a form.', 400);
  }
  const on = form.get('on');
  if (on !== '0' && on !== '1') return text('Not saved: pushes are either on or off.', 400);
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  await setPushes(env, here, on === '1');
  if (request.headers.get('x-live') === '1') return new Response(null, { status: 204 });
  return seeOther(form.get('back') === 'notifications' ? '/notifications' : '/settings#pushes');
}
