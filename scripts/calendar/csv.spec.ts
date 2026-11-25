import { parseCsvRecords, parsePeopleCsv } from './csv';

describe('calendar csv', () => {
  it('parses quoted fields with commas, embedded newlines, and "" escapes', () => {
    const records = parseCsvRecords('a,b\n"x,y","line1\nline2"\n"say ""hi""",z');
    expect(records).toEqual([
      ['a', 'b'],
      ['x,y', 'line1\nline2'],
      ['say "hi"', 'z'],
    ]);
  });

  it('strips a BOM and handles CRLF line endings', () => {
    const records = parseCsvRecords('\uFEFFID,Name\r\n1-0,A\r\n');
    expect(records).toEqual([
      ['ID', 'Name'],
      ['1-0', 'A'],
    ]);
  });

  it('throws on duplicate IDs naming only the row number', () => {
    const text = 'ID,Birthday\n1-0,1990-01-01\n1-0,1991-01-01';
    expect(() => parsePeopleCsv(text)).toThrow(/Duplicate ID at row \d+/);
    expect(() => parsePeopleCsv(text)).toThrow(/Duplicate ID at row 3/);
  });

  it('links -S spouses and propagates the anniversary', () => {
    const text = [
      'ID,Name_First_Given,Name_Last,Birthday,Anniversary',
      '1-0,Alpha,Testperson,1990-05-10,2015-06-20',
      '1-0-S,Beta,Testperson,1992-07-15,',
    ].join('\n');

    const [primary, spouse] = parsePeopleCsv(text);
    expect(primary.spouseId).toBe('1-0-S');
    expect(spouse.spouseId).toBe('1-0');
    expect(spouse.anniversaryDate).toEqual({ year: 2015, month: 6, day: 20 });
  });
});
