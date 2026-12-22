import { firstName, fullName, shortName } from './person-name';

describe('person-name', () => {
  it('prefers structured given and surname parts over an explicit name', () => {
    expect(fullName({ name: 'Joan Rivers', given: 'Joan', surname: 'Rivers', id: 'x' })).toBe('Joan Rivers');
    expect(fullName({ name: 'Joan Rivers', given: 'Joan Marie', surname: 'Rivers', id: 'x' }))
      .toBe('Joan Marie Rivers');
  });

  it('keeps middle names in the full name and drops them in the short name', () => {
    const person = { name: 'Joan Rivers', given: 'Joan Marie', surname: 'Rivers', suffix: 'Jr.' };
    expect(fullName(person)).toBe('Joan Marie Rivers Jr.');
    expect(shortName(person)).toBe('Joan Rivers Jr.');
    expect(firstName(person)).toBe('Joan');
  });

  it('falls back to an explicit name when structured parts are incomplete', () => {
    expect(shortName({ name: 'Joan Marie', given: 'Joan Marie', id: 'x' })).toBe('Joan');
    expect(shortName({ name: 'Joan Rivers', id: 'x' })).toBe('Joan Rivers');
    expect(fullName({ name: 'Joan Rivers', given: 'Joan', id: 'x' })).toBe('Joan Rivers');
  });

  it('joins given and surname', () => {
    expect(fullName({ given: 'Joan', surname: 'Rivers' })).toBe('Joan Rivers');
  });

  it('appends the suffix after given and surname', () => {
    expect(fullName({ given: 'Dean', surname: 'Ribaudo', suffix: 'Jr.' })).toBe('Dean Ribaudo Jr.');
  });

  it('prefers parts over an explicit name even when a suffix is present', () => {
    expect(fullName({ name: 'Dean Ribaudo Jr.', given: 'Dean', surname: 'Ribaudo', suffix: 'Jr.' }))
      .toBe('Dean Ribaudo Jr.');
  });

  it('handles partial names', () => {
    expect(fullName({ given: 'Joan' })).toBe('Joan');
    expect(fullName({ surname: 'Rivers' })).toBe('Rivers');
    expect(fullName({ given: null, surname: null, name: null })).toBe('');
  });

  it('falls back to the id when no name parts exist', () => {
    expect(fullName({ id: 'fa-1' })).toBe('fa-1');
    expect(fullName({ given: '', surname: null, id: 'fa-2' })).toBe('fa-2');
  });

  it('takes the first whitespace token for labels', () => {
    expect(firstName({ given: 'Joan Marie', surname: 'Rivers' })).toBe('Joan');
    expect(firstName({ id: 'fa-1' })).toBe('fa-1');
  });
});
