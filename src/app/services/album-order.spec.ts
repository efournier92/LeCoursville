import { PhotoAlbum } from '../models/photo-album';
import { MEMBER_ORDER_OPTIONS, albumOrderLabel, sortAlbums } from './album-order';

describe('album order', () => {
  const album = (id: string, title: string, updatedAt: number, sortOrder?: number): PhotoAlbum => ({
    id,
    title,
    coverPhotoId: null,
    createdAt: updatedAt,
    updatedAt,
    sortOrder,
  });

  const albums: PhotoAlbum[] = [
    album('b', 'Bravo', 30, 1),
    album('a', 'Alpha', 10, 0),
    album('c', 'Charlie', 20),
  ];
  const titles = (list: PhotoAlbum[]): string[] => list.map(a => a.title);

  it('returns a new array without mutating the input', () => {
    const input = [...albums];
    const result = sortAlbums(input, 'title-asc');
    expect(result).not.toBe(input);
    expect(albums.map(a => a.title)).toEqual(['Bravo', 'Alpha', 'Charlie']);
  });

  it('sorts curated order with unarranged albums last', () => {
    expect(titles(sortAlbums(albums, 'curated'))).toEqual(['Alpha', 'Bravo', 'Charlie']);
  });

  it('breaks curated ties by updatedAt then title', () => {
    const list = [album('x', 'Zulu', 5), album('y', 'Alpha', 5), album('z', 'Beta', 9)];
    expect(titles(sortAlbums(list, 'curated'))).toEqual(['Beta', 'Alpha', 'Zulu']);
  });

  it('sorts latest by updatedAt with title tiebreak', () => {
    expect(titles(sortAlbums(albums, 'recent'))).toEqual(['Bravo', 'Charlie', 'Alpha']);
    const tied = [album('b', 'Beta', 5), album('a', 'Alpha', 5)];
    expect(titles(sortAlbums(tied, 'recent'))).toEqual(['Alpha', 'Beta']);
  });

  it('sorts titles ascending and descending', () => {
    expect(titles(sortAlbums(albums, 'title-asc'))).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(titles(sortAlbums(albums, 'title-desc'))).toEqual(['Charlie', 'Bravo', 'Alpha']);
  });

  it('exposes only the four member options', () => {
    expect(MEMBER_ORDER_OPTIONS.map(option => option.label)).toEqual([
      'Default',
      'Latest',
      'Title A–Z',
      'Title Z–A',
    ]);
    expect(albumOrderLabel('recent')).toBe('Latest');
  });
});
