export interface NameParts {
  given?: string | null;
  surname?: string | null;
  name?: string | null;
  suffix?: string | null;
  id?: string | null;
}

/**
 * Full display name: all given names + surname + suffix when structured parts
 * exist, else the explicit name, else the id fallback.
 */
export function fullName(person: NameParts): string {
  const parts = [person.given, person.surname, person.suffix].filter(Boolean).join(' ');
  return (person.given && person.surname ? parts : '') || person.name || parts || person.id || '';
}

/**
 * Tree/short display name: first given-name token + surname + suffix.
 * Middle names stay in `given` for the detail panel. Falls back to the
 * explicit name when the parts cannot be split safely.
 */
export function shortName(person: NameParts): string {
  const givenTokens = (person.given || '').trim().split(/\s+/).filter(Boolean);
  if (givenTokens.length === 0) {
    return fullName(person);
  }
  return [givenTokens[0], person.surname, person.suffix].filter(Boolean).join(' ') || fullName(person);
}

/** First whitespace token, used by branch-head and couple labels. */
export function firstName(person: NameParts): string {
  return shortName(person).split(/\s+/)[0];
}
