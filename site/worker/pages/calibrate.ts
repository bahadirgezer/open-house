// Teach it your taste (once "Calibrate"; /calibrate sends him here): one home at a time, across
// the whole range of verdicts, fast to answer. Skip shows the next without recording anything.
// Each hunt teaches its own. Finishing a hunt opens the gate the run reads before it pushes
// any of its homes, so it sits apart, at the end, and says so:
// to the one person of a hunt of one member, in words of their own; to a shared hunt, to each
// of its people. There is no Finish before the hunt's first verdict: nothing judged,
// nothing to have taught.

import type { Env } from '../env.ts';
import { backTo, hereOf, pageHunt, type Who } from '../people.ts';
import { CHEVRON_LEFT, esc, huntField, page, seeOther, text } from '../lib/html.ts';
import { calibrationNext, huntsMarks, markCalibrated, propertyView, tasteFacts } from '../store.ts';
import { extrasFor, propertyBody } from './property.ts';
import { CALIBRATE_TARGET, railState } from './settings.ts';
import { huntLine, huntName, whoseOf } from './switch.ts';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** `look`: a GET, not a HEAD: the home it shows is his open of it (store.ts huntsMarks). */
export async function renderCalibrate(env: Env, who: Who, now: number, url = new URL('https://house.invalid/taste'), look = true): Promise<Response> {
  const hunt = pageHunt(who);
  const raw = url.searchParams.get('skip') ?? '';
  const skip = raw ? raw.split(',') : [];
  if (skip.length > 80 || !skip.every((id) => ID.test(id))) return text('unknown home to skip', 400);

  const { reacted, calibrated: done, judged, members } = await tasteFacts(env, hunt, true);   // its line and its picks count the answers, taught or not
  const shared = (members ?? 1) > 1;   // a push reaches each of its people, on a phone with notifications on
  const id = await calibrationNext(env, hunt, reacted, skip);
  // The home it shows is one he opened: asked with the home and the rail, in one call.
  // Every hunt's marks, the open stored and applied in each (store.ts huntsMarks): the rail is the shown
  // hunt's, and takes its count from them whichever hunt the page is.
  const everyHunt = huntsMarks(env, who, now, id && look ? { id, on: 'taste', page: hunt } : undefined);
  const [view, rail] = await Promise.all([id ? propertyView(env, hunt, id) : null, railState(env, who, now, { marks: everyHunt })]);
  const extras = view ? await extrasFor(env, who, hunt, view, now, { waiting: rail.waiting }, url) : undefined;
  const here = skip.length ? `/taste?skip=${encodeURIComponent(skip.join(','))}` : '/taste';

  const count = done ? `${reacted === 1 ? '1 home' : `${reacted} homes`} reacted to so far.` : `${reacted} of about ${CALIBRATE_TARGET} done.`;
  const lead = done ? `${count} ${shared ? 'Done, so new opportunities reach your phones.' : 'Done, so new opportunities reach your phone.'}` : count;
  const skipLink = view ? `<a class="btn line" href="${esc(backTo(who, `/taste?skip=${encodeURIComponent([...skip, String(view.property.id)].join(','))}`, hunt))}">Skip</a>` : '';
  // The hunt's own page speaks for its people: "Teach it Mom & Dad’s taste", and says whose homes.
  const name = `Teach it ${whoseOf(who, hunt).whose} taste`;
  const head = `<a class="back phone" href="/settings">${CHEVRON_LEFT}Settings</a><header class="calhead"><div><h1 class="title">${esc(name)}${huntLine(who, hunt)}</h1><p class="lead soft">${esc(lead)}</p></div>${skipLink}</header>`;
  const finish = done || !judged ? '' : `<section class="finish"><h2>Taught it enough?</h2>
<p>When the verdicts feel right, finish here. ${shared ? 'From then on, each of you gets a push for each new opportunity, on a phone with notifications on.'
    : 'From then on the run sends a push to your phone for each new opportunity.'}</p>
<form method="post" action="/taste/finish"><button class="btn line">Done, turn pushes on</button>${huntField(hunt)}</form></section>`;

  if (!view) {
    const again = skip.length ? ` <a class="link" href="${esc(backTo(who, '/taste', hunt))}">Show the ${skip.length === 1 ? 'skipped one' : `${skip.length} skipped`} again</a>` : '';
    return page(name, `${head}<div class="page"><p>Nothing left to react to.${again}</p></div>${finish}`, 200, true, { active: 'taste', rail, huntName: huntName(who, hunt) });
  }
  return page(name, `${head}${propertyBody(view, now, { me: who.person.id, back: here, extras, lead: true, said: url.searchParams.get('said') })}${finish}`, 200, true, { active: 'taste', bodyClass: 'calibrating', rail,
    huntName: huntName(who, hunt) });
}

/** Done teaching it the hunt's taste: in the hunt its page was drawn for, and only one the person is
 *  in. The button sends nothing else, so a post with no form at all names no hunt either. */
export async function finishCalibration(request: Request, env: Env, who: Who, now: number): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); } catch { form = new FormData(); }
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  await markCalibrated(env, here, now);
  return seeOther(backTo(who, '/taste', here.hunt));
}
