// One rule for every name: a house hunt's and a person's,
// at the site's forms, and in the run as house/hunts.py clean_name, which reads a name only as this
// writes it. Names reach the run's own lines and a judge's task, so the rule
// keeps out every character a shell reads inside double quotes, line breaks, bidi and zero-width
// marks, and any white space but the plain space. tests/fixtures/names.json holds both sides to it.

/** A house hunt's name: under 10 characters (the database checks it too). */
export const HUNT_NAME = 9;
/** A person's name. */
export const PERSON_NAME = 30;

/** Letters and marks (L*, M*), decimal digits (Nd), the plain space, and & ' ’ . , - */
const ALLOWED = /^[\p{L}\p{M}\p{Nd} &'’.,-]*$/u;

/** The name as the site writes it, or why it is refused, in words. NFC; spaces trimmed at both ends
 *  and each run of them made one, never any other white space, which is refused; 1 to `most`
 *  characters, counted as code points, as Python's len() counts them. */
export function cleanName(raw: string, most: number): { name: string } | { refused: string } {
  const name = raw.normalize('NFC').replace(/^ +| +$/g, '').replace(/ {2,}/g, ' ');
  if (name === '') return { refused: 'Give it a name.' };
  if ([...name].length > most) return { refused: `At most ${most} characters.` };
  if (!ALLOWED.test(name)) return { refused: 'Only letters, digits, spaces and & \' . , - may be in a name.' };
  return { name };
}

/** A house hunt's name, wherever one is given: the owner's /hunts and a rename. cleanName,
 *  and two refusals more, so that no name passes for the site's own words: "you", "your" or "yours" in any
 *  case, after NFKC, since "Yours" is how the site says the hunt that is for you; and a full stop, which the
 *  code mail would make a link of ("x.io"). */
export function cleanHuntName(raw: string): { name: string } | { refused: string } {
  const clean = cleanName(raw, HUNT_NAME);
  if ('refused' in clean) return clean;
  const plain = clean.name.normalize('NFKC');
  if (/^(?:you|your|yours)$/.test(plain.toLowerCase())) return { refused: '“Yours” is how the site says the house hunt that is for you. Choose another name.' };
  if (plain.includes('.')) return { refused: 'A name can’t have a full stop in it.' };
  return clean;
}
