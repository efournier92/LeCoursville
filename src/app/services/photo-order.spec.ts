import { Photo } from '../models/photo';
import { compareFileNames, sortPhotos } from './photo-order';

function photo(id: string, overrides: Partial<Photo> = {}): Photo {
  return { id, url: '', ...overrides } as Photo;
}

const ids = (photos: Photo[]): string[] => photos.map(p => p.id);

describe('photo order', () => {
  it('sorts by sortOrder with arranged photos first', () => {
    const list = [
      photo('c'),
      photo('b', { sortOrder: 1 }),
      photo('a', { sortOrder: 0 }),
    ];
    expect(ids(sortPhotos(list))).toEqual(['a', 'b', 'c']);
  });

  it('breaks sortOrder ties by natural filename order', () => {
    const list = [
      photo('ten', { sortOrder: 0, fileName: '10.jpg' }),
      photo('two', { sortOrder: 0, fileName: '2.jpg' }),
    ];
    expect(ids(sortPhotos(list))).toEqual(['two', 'ten']);
    expect(compareFileNames('2.jpg', '10.jpg')).toBeLessThan(0);
  });

  it('falls back to filename then dateAdded when sortOrder is missing', () => {
    const list = [
      photo('late', { fileName: 'b.jpg', dateAdded: new Date(2000) }),
      photo('early', { fileName: 'b.jpg', dateAdded: new Date(1000) }),
      photo('first', { fileName: 'a.jpg' }),
    ];
    expect(ids(sortPhotos(list))).toEqual(['first', 'early', 'late']);
  });

  it('orders legacy photos by dateAdded then id', () => {
    const list = [
      photo('b', { dateAdded: new Date(2000) }),
      photo('a', { dateAdded: new Date(2000) }),
      photo('c', { dateAdded: new Date(1000) }),
    ];
    expect(ids(sortPhotos(list))).toEqual(['c', 'a', 'b']);
  });

  it('returns a new array without mutating the input', () => {
    const list = [photo('b', { sortOrder: 1 }), photo('a', { sortOrder: 0 })];
    const result = sortPhotos(list);
    expect(result).not.toBe(list);
    expect(ids(list)).toEqual(['b', 'a']);
  });
});
