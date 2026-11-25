// People CSV -> Person[]. Never logs row contents; errors name only the row number.

export interface PersonDate {
  year: number;
  month: number;
  day: number;
}

export interface Person {
  id: string;
  name: {
    firstGiven: string | null;
    firstPreferred: string | null;
    maiden: string | null;
    last: string | null;
    suffix: string | null;
  };
  familyId: string | null;
  birthday: PersonDate;
  spouseId: string | null;
  anniversaryDate: PersonDate | null;
  deathDate: PersonDate | null;
  emails: unknown[];
  phones: unknown[];
  addresses: unknown[];
  directDescendent: boolean;
  generationNumber: number;
  parentIds: string[];
  lineage: string | null;
  isLiving: boolean;
  createdAt: number;
  updatedAt: number;
}

// RFC-4180 parser: quoted fields, "" escapes, embedded commas/newlines, CRLF, BOM.
export function parseCsvRecords(text: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i++;
      }
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else {
      field += ch;
    }
  }
  // Trailing record only when it has content (avoids a phantom row after a final newline).
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

// minimalist: strict YYYY-MM-DD only; the importer regex is identical.
function parseDate(value: string): PersonDate | null {
  if (!value) {
    return null;
  }
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return null;
  }
  return { year: parseInt(match[1], 10), month: parseInt(match[2], 10), day: parseInt(match[3], 10) };
}

function cell(values: string[], headerMap: Map<string, number>, name: string): string {
  const index = headerMap.get(name);
  return index === undefined ? '' : (values[index] ?? '').trim();
}

export function parsePeopleCsv(text: string): Person[] {
  const records = parseCsvRecords(text).filter(record => record.some(value => value !== ''));
  if (records.length === 0) {
    return [];
  }

  const header = records[0];
  const headerMap = new Map<string, number>();
  header.forEach((name, index) => headerMap.set(name, index));

  const people: Person[] = [];
  const seenIds = new Set<string>();

  for (let row = 1; row < records.length; row++) {
    const values = records[row];
    const id = cell(values, headerMap, 'ID');
    if (!id) {
      continue;
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate ID at row ${row + 1}`);
    }
    seenIds.add(id);

    const birthday = parseDate(cell(values, headerMap, 'Birthday')) || { year: 0, month: 1, day: 1 };
    const anniversaryDate = parseDate(cell(values, headerMap, 'Anniversary'));
    const deathDate = parseDate(cell(values, headerMap, 'Died'));
    const generationRaw = cell(values, headerMap, 'Generation_Number');
    const generationNumber = generationRaw ? parseInt(generationRaw, 10) : 0;
    const livingRaw = cell(values, headerMap, 'Living?');
    const directRaw = cell(values, headerMap, 'Direct_Descendent?');
    const lineage = cell(values, headerMap, 'Lineage_Full');

    people.push({
      id,
      name: {
        firstGiven: cell(values, headerMap, 'Name_First_Given') || null,
        firstPreferred: cell(values, headerMap, 'Name_First_Preferred') || null,
        maiden: cell(values, headerMap, 'Name_Maiden') || null,
        last: cell(values, headerMap, 'Name_Last') || null,
        suffix: cell(values, headerMap, 'Name_Suffix') || null,
      },
      familyId: null,
      birthday,
      spouseId: null,
      anniversaryDate,
      deathDate,
      emails: [],
      phones: [],
      addresses: [],
      directDescendent: directRaw === 'TRUE',
      generationNumber: Number.isNaN(generationNumber) ? 0 : generationNumber,
      parentIds: [],
      lineage: lineage || null,
      isLiving: livingRaw === '' ? true : livingRaw === 'TRUE',
      createdAt: 0,
      updatedAt: 0,
    });
  }

  resolveSpouses(people);
  return people;
}

// Mirrors admin-people-import.component.ts resolveSpouses().
function resolveSpouses(people: Person[]): void {
  const byId = new Map<string, Person>();
  for (const person of people) {
    byId.set(person.id, person);
  }

  for (const person of people) {
    const id = person.id;
    let spouseId: string;
    if (id.endsWith('-S')) {
      spouseId = id.slice(0, -2);
    } else {
      spouseId = id + '-S';
    }

    let spouse = byId.get(spouseId);
    if (spouse && spouse.id === id) {
      spouse = undefined;
    }
    if (!spouse && id.startsWith('0-') && !id.endsWith('-S')) {
      const alt = byId.get('0-S');
      spouse = alt && alt.id !== id ? alt : undefined;
    }

    if (spouse) {
      person.spouseId = spouse.id;
      if (!spouse.spouseId) {
        spouse.spouseId = id;
      }
      if (person.anniversaryDate && !spouse.anniversaryDate) {
        spouse.anniversaryDate = person.anniversaryDate;
      } else if (spouse.anniversaryDate && !person.anniversaryDate) {
        person.anniversaryDate = spouse.anniversaryDate;
      }
    }
  }
}
