import { Person, PersonDate } from 'src/app/models/person';
import { dayOfWeek, daysInMonth, getHolidaysForYear } from 'src/app/config/calendar-holidays';
import { Months } from 'src/app/config/months';

export type CalendarEntryKind = 'holiday' | 'birthday' | 'anniversary';

export interface CalendarPrintEntry {
  text: string;
  kind: CalendarEntryKind;
  label: string;
  token: string;
  deceased?: boolean;
}

interface EntryParts {
  label: string;
  token: string;
  text: string;
}

export interface CalendarPrintOptions {
  year: number;
  months: number[];
  includeBirthdays: boolean;
  includeAnniversaries: boolean;
  includeDeceased: boolean;
  includeHolidays: boolean;
}

export interface CalendarDay {
  day: number | null;
  entries: CalendarPrintEntry[];
  moreCount: number;
}

export interface CalendarPage {
  year: number;
  month: number;
  monthName: string;
  title: string;
  weeks: CalendarDay[][];
}

// Re-exported under the old name so the component import stays stable.
export { Months as MONTH_NAMES };

export const WEEKDAY_NAMES: string[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const FAMILY_NAME = 'LeCoursville';

/** Canonical deceased rule: a missing isLiving is living, and an unknown death year is not a death. */
export function isDeceased(person: Person): boolean {
  if (person.isLiving === false) {
    return true;
  }
  return person.deathDate != null && person.deathDate.year > 0;
}

export function birthdayParts(person: Person, options: CalendarPrintOptions): EntryParts | null {
  const date = resolveDate(person.birthday, options.year);
  if (!date) {
    return null;
  }

  const label = fullName(person);
  return { label, token: ageToken(person.birthday, options.year), text: `${label}${ageSuffix(person.birthday, options.year)}` };
}

export function anniversaryParts(person: Person, spouse: Person | null, options: CalendarPrintOptions): EntryParts | null {
  const date = resolveDate(person.anniversaryDate, options.year);
  if (!date) {
    return null;
  }

  const years = person.anniversaryDate.year > 0 && options.year >= person.anniversaryDate.year
    ? options.year - person.anniversaryDate.year
    : null;
  const label = anniversaryLabel(person, spouse);
  return {
    label,
    token: years === null ? '' : String(years),
    text: years === null ? label : `${label} - ${years}`,
  };
}

function anniversaryLabel(person: Person, spouse: Person | null): string {
  if (!spouse) {
    return fullName(person);
  }

  const sharedSurname = person.name.last && person.name.last === spouse.name.last;
  if (sharedSurname) {
    return `${firstName(person)} & ${firstName(spouse)} ${person.name.last}`;
  }

  return `${fullName(person)} & ${fullName(spouse)}`;
}

export function buildCalendarPages(people: Person[], options: CalendarPrintOptions): CalendarPage[] {
  const byId = new Map<string, Person>();
  for (const person of people) {
    byId.set(person.id, person);
  }

  const months = Array.from(new Set(options.months)).sort((a, b) => a - b);
  return months.map(month => buildPage(people, byId, options, month));
}

const KIND_ORDER: Record<CalendarEntryKind, number> = {
  holiday: 0,
  birthday: 1,
  anniversary: 2,
};

function buildPage(people: Person[], byId: Map<string, Person>, options: CalendarPrintOptions, month: number): CalendarPage {
  const dateOptions = { ...options, months: [month] };
  const buckets = new Map<number, CalendarPrintEntry[]>();

  const addEntry = (day: number, kind: CalendarEntryKind, parts: EntryParts, deceased?: boolean): void => {
    const bucket = buckets.get(day) || [];
    bucket.push(deceased ? { kind, ...parts, deceased: true } : { kind, ...parts });
    buckets.set(day, bucket);
  };

  if (options.includeHolidays) {
    for (const holiday of getHolidaysForYear(options.year)) {
      if (holiday.month === month) {
        addEntry(holiday.day, 'holiday', { label: holiday.name, token: '', text: holiday.name });
      }
    }
  }

  // A -S spouse birthday is its own date unless it duplicates the primary's virtual copy.
  const seenAnniversaries = new Set<string>();
  for (const person of people) {
    if (options.includeBirthdays && person.birthday && person.birthday.year > 0) {
      const primary = person.id.endsWith('-S') ? byId.get(person.id.slice(0, -2)) : undefined;
      const primaryBirthday = primary?.birthday;
      const duplicatesPrimary = primaryBirthday != null && sameDate(primaryBirthday, person.birthday);
      const date = duplicatesPrimary ? null : resolveDate(person.birthday, options.year);
      if (date && date.month === month && (options.includeDeceased || !isDeceased(person))) {
        const parts = birthdayParts(person, dateOptions);
        if (parts) {
          addEntry(date.day, 'birthday', parts, isDeceased(person));
        }
      }
    }

    // -S records never emit an anniversary and a linked couple emits one, mirroring the service.
    if (options.includeAnniversaries && !person.id.endsWith('-S') && !seenAnniversaries.has(person.id)) {
      const spouse = person.spouseId ? byId.get(person.spouseId) || null : null;
      const date = resolveDate(person.anniversaryDate, options.year);
      const spouseDeceased = spouse ? isDeceased(spouse) : false;
      if (date && date.month === month
        && (options.includeDeceased || (!isDeceased(person) && !spouseDeceased))) {
        const parts = anniversaryParts(person, spouse, dateOptions);
        if (parts) {
          addEntry(date.day, 'anniversary', parts, isDeceased(person) || spouseDeceased);
        }
      }
      if (person.anniversaryDate && person.spouseId) {
        seenAnniversaries.add(person.id);
        seenAnniversaries.add(person.spouseId);
      }
    }
  }

  const firstWeekday = dayOfWeek(options.year, month, 1);
  const totalDays = daysInMonth(options.year, month);
  // Row count is dynamic so a short month renders no trailing empty week; the fixed sheet height stretches the rendered rows instead.
  const weekCount = Math.ceil((firstWeekday + totalDays) / 7);
  const weeks: CalendarDay[][] = [];

  for (let row = 0; row < weekCount; row++) {
    const week: CalendarDay[] = [];
    for (let column = 0; column < 7; column++) {
      const day = row * 7 + column - firstWeekday + 1;
      if (day < 1 || day > totalDays) {
        week.push({ day: null, entries: [], moreCount: 0 });
        continue;
      }

      const sorted = (buckets.get(day) || []).sort((a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
        || a.text.toLowerCase().localeCompare(b.text.toLowerCase()));
      const entries = sorted.map(({ text, kind, label, token, deceased }) => (
        deceased ? { text, kind, label, token, deceased: true } : { text, kind, label, token }
      ));
      week.push({
        day,
        entries,
        moreCount: 0,
      });
    }
    weeks.push(week);
  }

  const monthName = Months[month - 1];
  return {
    year: options.year,
    month,
    monthName,
    title: `${FAMILY_NAME} Family - ${monthName} ${options.year}`,
    weeks,
  };
}

function sameDate(a: PersonDate, b: PersonDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

function resolveDate(date: PersonDate | null | undefined, year: number): { month: number; day: number } | null {
  if (!date || date.month < 1 || date.month > 12) {
    return null;
  }

  const maxDay = daysInMonth(year, date.month);
  if (date.day < 1) {
    return null;
  }
  // Leap day renders on February 28 in a non-leap target year rather than disappearing.
  if (date.month === 2 && date.day === 29 && maxDay === 28) {
    return { month: 2, day: 28 };
  }
  if (date.day > maxDay) {
    return null;
  }
  return { month: date.month, day: date.day };
}

function fullName(person: Person): string {
  const first = firstName(person);
  const last = (person.name.last || '').trim();
  return [first, last].filter(Boolean).join(' ');
}

function firstName(person: Person): string {
  return (person.name.firstPreferred || person.name.firstGiven || '').trim();
}

function ageToken(birthday: PersonDate, year: number): string {
  if (birthday.year <= 0 || year < birthday.year) {
    return '';
  }
  return String(year - birthday.year);
}

function ageSuffix(birthday: PersonDate, year: number): string {
  const token = ageToken(birthday, year);
  return token ? ` - ${token}` : '';
}


