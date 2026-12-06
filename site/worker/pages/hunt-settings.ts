// A house hunt's own settings, for a member of it who is in two or more hunts: its name, and whether it is for them or
// they help. The address names the hunt, and is the only hunt the page writes to. A rename is told once
// to each other member in two or more hunts, on that hunt's Today and Settings, with an OK, as the
// welcome is (pages/welcome.ts): whoIs reads what the card says, so those pages read nothing more for it.

import type { Env } from '../env.ts';
import { written } from '../admin.ts';
import { crewOf, folded, shortName, whoseLine } from '../crew.ts';
import { CHEVRON_LEFT, esc, huntField, noSuchPage, page, seeOther, text } from '../lib/html.ts';
import { cleanHuntName } from '../names.ts';
import { backTo, hereOf, hinted, shownOf, tagOf, type Membership, type Who } from '../people.ts';
import { CHOICES } from './hunts.ts';
import { railState } from './settings.ts';

/** The reader's place in `hunt`, while they are in two or more hunts; else null, and for them the
 *  page, its saves and the card's OK are no such page. */
function memberOf(who: Who, hunt: string): Membership | null {
  return who.hunts.length > 1 ? who.hunts.find((m) => m.hunt === hunt) ?? null : null;
}

/** Where the card's OK comes back to without script: the page it was on, Today or Settings. */
const BACK = /^\/(?:settings)?(?:\?[A-Za-z0-9_=&%.+-]*)?$/;

const radio = (name: string, value: string, label: string, on: boolean) =>
  `<label><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}>${esc(label)}</label>`;

/** A save refused: its words, by the field it is for (`name`) or under the h1 (`top`), and what was typed. */
interface Refusal { at: 'name' | 'top'; words: string; typed?: string }

/** The name of another of the reader's own hunts, told apart as a name is cleaned, refused. A hunt the
 *  reader isn't in is never named here: each reader's side tells equal names apart (crew.ts nameOf). */
function takenWords(who: Who, hunt: string, name: string): string | null {
  const other = who.hunts.find((m) => m.hunt !== hunt && folded(m.name) === folded(name));
  return other ? `You are already in a house hunt called ${other.name}.` : null;
}

/** The hunt renamed by `person`, a member of it, in one batch that writes nothing for anyone else.
 *  Whoever renames it knows its name, so is told nothing. True when the name changed. Its name is
 *  cleaned before (cleanHuntName). */
export async function renameHunt(env: Env, hunt: string, person: string, name: string): Promise<boolean> {
  const db = env.DB;
  const [renamed] = await written(env, 'renaming a house hunt', [
    db.prepare(`UPDATE hunts SET name = ?1, renamed_by = ?2 WHERE id = ?3 AND name <> ?1
      AND EXISTS (SELECT 1 FROM members WHERE hunt_id = ?3 AND person_id = ?2 AND removed_at IS NULL)`).bind(name, person, hunt),
    db.prepare(`UPDATE members SET known_name = ?1 WHERE hunt_id = ?3 AND person_id = ?2 AND removed_at IS NULL
      AND ?1 = (SELECT name FROM hunts WHERE id = ?3)`).bind(name, person, hunt),
  ]);
  return (renamed?.meta.changes ?? 0) > 0;
}

/** A save's result where the reader is: at large text "Saved." sits under the tab bar and a refusal below the first
 *  screen, and VoiceOver begins at the top of a page. Once loaded, focus goes to what the page says (a field focused from script would raise the keyboard over the words). */
export const TOLD = `addEventListener('load',()=>{const m=document.querySelector('main [role=alert],main p.saved');if(m){m.tabIndex=-1;m.focus()}});`;

/** The page: its h1, the hunt's short name, with whose it is under it; "Its name"; and whether it is for
 *  them. `said`: "Saved.", or a save refused. */
async function draw(env: Env, who: Who, m: Membership, now: number, said: 'saved' | Refusal | null, status = 200): Promise<Response> {
  const hunt = m.hunt;
  const [crew, rail] = await Promise.all([crewOf(env, hunt), railState(env, { ...who, page: hunt }, now)]);
  const name = shortName(who, hunt);
  const refused = said === 'saved' ? null : said;
  const atName = refused?.at === 'name' ? refused : null;
  const action = `/settings/hunt/${esc(hunt)}`;
  // With two hunts for them, neither is "Yours": said where it would happen, by "For me" here.
  const another = who.hunts.some((x) => x.forThem && x.hunt !== hunt);
  const body = `<div class="page"><a class="back phone" href="${esc(`/settings${hinted(tagOf(who, shownOf(who)))}`)}">${CHEVRON_LEFT}Settings</a><h1 class="title">${esc(name)}</h1><p class="whose">${
    esc(whoseLine(who, crew))}</p>${said === 'saved' ? '<p class="saved">Saved.</p>' : refused?.at === 'top' ? `<p class="bad" role="alert">${esc(refused.words)}</p>` : ''}</div>
<form class="group" method="post" action="${action}"><h2>Its name</h2><div class="entry"><input type="hidden" name="do" value="name">${huntField(hunt)}
<label for="hunt-name">Name, under 10 characters</label><input id="hunt-name" name="name" type="text" autocomplete="off" spellcheck="false" required value="${
    esc(atName?.typed ?? m.name)}"${atName ? ' aria-invalid="true" aria-describedby="hunt-name-said"' : ''}>${atName ? `<p class="bad" role="alert" id="hunt-name-said">${esc(atName.words)}</p>` : ''}
<button class="btn">Save the name</button></div></form>
<form class="group" method="post" action="${action}"><div class="entry"><input type="hidden" name="do" value="for">${huntField(hunt)}
<fieldset class="choices"${another ? ' aria-describedby="hunt-for-note"' : ''}><legend>Is this house hunt for you, or are you helping?</legend>${radio('for', 'me', 'For me', m.forThem)}${radio('for', 'help', 'I’m helping', !m.forThem)}</fieldset>
${another ? '<p class="note" id="hunt-for-note">With two house hunts for you, neither is “Yours” any more.</p>\n' : ''}<button class="btn line">Save</button></div></form>`;
  return page(name, body, status, true, { active: 'settings', rail, hunt, css: CHOICES, script: said ? TOLD : undefined });
}

/** GET /settings/hunt/<id>: for a member of it in two or more hunts; for anyone else no such page. */
export async function renderHuntSettings(env: Env, who: Who, hunt: string, now: number, said?: string): Promise<Response> {
  const m = memberOf(who, hunt);
  return m ? draw(env, who, m, now, said === 'saved' ? 'saved' : null) : noSuchPage();
}

/** POST /settings/hunt/<id>: its name (`do=name`) or whether it is for them (`do=for`). The address is the
 *  only hunt it writes to: a form naming another, or none, is refused 403 and writes nothing; one from a
 *  page drawn for someone else is refused as every tap is (people.ts hereOf). Saved, back to the page
 *  saying so. */
export async function postHuntSettings(request: Request, env: Env, who: Who, hunt: string, now: number): Promise<Response> {
  const m = memberOf(who, hunt);
  if (!m) return noSuchPage();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  if (form.get('hunt') !== hunt) return text('this form is for another house hunt', 403);
  const here = await hereOf(env, who, form);
  if ('status' in here) return draw(env, who, m, now, { at: 'top', words: here.words }, here.status);
  const saved = seeOther(`/settings/hunt/${hunt}?said=saved`);
  const what = form.get('do');
  if (what === 'name') {
    const typed = String(form.get('name') ?? '');
    const clean = cleanHuntName(typed);
    const words = 'refused' in clean ? clean.refused : takenWords(who, hunt, clean.name);
    if (words !== null) return draw(env, who, m, now, { at: 'name', words, typed }, 400);
    await renameHunt(env, hunt, who.person.id, (clean as { name: string }).name);
    return saved;
  }
  if (what === 'for') {
    const to = form.get('for');
    if (to !== 'me' && to !== 'help') return text('for me, or helping', 400);
    await written(env, 'saving whose house hunt it is', [
      env.DB.prepare(`UPDATE members SET for_them = ?1 WHERE hunt_id = ?2 AND person_id = ?3 AND removed_at IS NULL`).bind(to === 'me' ? 1 : 0, hunt, who.person.id)]);
    return saved;
  }
  return text('unknown write', 400);
}

/** The card, on `hunt`'s Today and Settings, for a member in two or more hunts told of no rename since
 *  the name they last knew; else ''. "Dad renamed this house hunt “M & D”. It was “Mom & Dad”.": the
 *  newest name, whoever renamed it last while still in it, and the name they knew, however many renames
 *  came between. OK posts the name it showed. `back`: the page it is drawn on. */
export function renamedCard(who: Who, hunt: string, back: string): string {
  const m = memberOf(who, hunt);
  if (!m?.renamed) return '';
  const told = m.renamed.by ? `${m.renamed.by} renamed this house hunt “${m.name}”.` : `This house hunt was renamed “${m.name}”.`;
  return `<div class="hello"><p>${esc(`${told} It was “${m.renamed.was}”.`)}</p><form method="post" action="/settings/hunt/${esc(hunt)}/renamed" data-seen><input type="hidden" name="name" value="${
    esc(m.name)}"><input type="hidden" name="back" value="${esc(BACK.test(back) ? back : '/')}"><button type="submit" class="btn">OK</button>${huntField(hunt)}</form></div>`;
}

/** OK on the card: the name it showed is known, on every device, while it is still the hunt's name. After
 *  a newer rename it writes nothing, and the next page tells of the newest. A page drawn for someone else
 *  writes nothing, as the welcome's OK. The page's script has put the card away (lib/html.ts WELCOME); a
 *  plain form comes back to the page it was on, on its hunt. */
export async function postRenamed(request: Request, env: Env, who: Who, hunt: string): Promise<Response> {
  if (!memberOf(who, hunt)) return noSuchPage();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  if (form.get('hunt') !== hunt) return text('this card is for another house hunt', 403);
  const by = form.get('person');
  const name = form.get('name');
  if (typeof name === 'string' && !(typeof by === 'string' && by !== '' && by !== who.person.id)) {
    await written(env, 'putting a rename away', [
      env.DB.prepare(`UPDATE members SET known_name = ?1 WHERE hunt_id = ?2 AND person_id = ?3 AND ?1 = (SELECT name FROM hunts WHERE id = ?2)`).bind(name, hunt, who.person.id)]);
  }
  if (request.headers.get('x-live') === '1') return new Response(null, { status: 204 });
  const back = String(form.get('back') ?? '');
  return seeOther(backTo(who, BACK.test(back) ? back : '/', hunt));
}
