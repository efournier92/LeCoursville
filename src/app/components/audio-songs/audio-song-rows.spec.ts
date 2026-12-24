import { UploadableMedia } from 'src/app/models/media/media';
import { buildAlbumQueueItems, formatYear } from './audio-song-rows';

describe('audio-song-rows album queue helpers', () => {
  it('formats years from stored dates', () => {
    expect(formatYear('2024-06-01')).toBe('2024');
    expect(formatYear('2024')).toBe('2024');
    expect(formatYear('')).toBe('');
    expect(formatYear(null)).toBe('');
  });

  it('builds album queue items in listing order and skips unusable tracks', () => {
    const album = {
      id: 'album-1',
      title: 'Home',
      date: '2024',
      listing: ['a', 'missing-id', 'missing-url', 'b'],
      urls: { download: '', icon: '' },
    } as UploadableMedia;
    const tracks: Record<string, UploadableMedia> = {
      a: {
        id: 'a',
        title: '01 - First',
        date: '',
        urls: { download: '/a.mp3', icon: '' },
      } as UploadableMedia,
      'missing-id': {
        id: '',
        title: 'No id',
        date: '2024',
        urls: { download: '/x.mp3', icon: '' },
      } as UploadableMedia,
      'missing-url': {
        id: 'missing-url',
        title: 'No url',
        date: '2024',
        urls: { download: '', icon: '' },
      } as UploadableMedia,
      b: {
        id: 'b',
        title: '',
        date: '2023-05-04',
        urls: { download: '/b.mp3', icon: '' },
      } as UploadableMedia,
    };

    const items = buildAlbumQueueItems(album, (id) => tracks[id]);

    expect(items.map((item) => item.track.id)).toEqual(['a', 'b']);
    expect(items[0]).toEqual({
      album,
      track: tracks['a'],
      title: '01 - First',
      year: '2024',
      albumTitle: 'Home',
    });
    expect(items[1].title).toBe('');
    expect(items[1].year).toBe('2023');
  });
});
