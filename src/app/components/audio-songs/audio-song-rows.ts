import { MediaConstants } from 'src/app/constants/media-constants';
import { AudioQueueItem } from 'src/app/models/media/audio-queue-item';
import { UploadableMedia } from 'src/app/models/media/media';

export interface AudioSongRow extends AudioQueueItem {
  titleFold: string;
  albumFold: string;
  yearValue: number;
}

/** Case- and diacritic-insensitive fold shared with the songs list search. */
function fold(value: string | null | undefined): string {
  return (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Strip a leading track-number prefix like `01 - ` from the display title. */
function displayTitle(title: string | null | undefined): string {
  const raw = title || '';
  const stripped = raw.replace(/^\s*\d+\s*-\s*/, '').trim();
  return stripped || raw.trim();
}

/** Four-digit year extracted from the stored date, like the media list. */
export function formatYear(date: string | null | undefined): string {
  const raw = (date || '').trim();
  const match = raw.match(/^(\d{4})/);
  return match ? match[1] : raw;
}

export function buildSongRows(mediaList: UploadableMedia[]): AudioSongRow[] {
  const byId = new Map(mediaList.map((media) => [media.id, media]));
  const rows: AudioSongRow[] = [];

  mediaList
    .filter(
      (album) =>
        album?.type === MediaConstants.AUDIO_ALBUM.id && album.isHidden !== true,
    )
    .forEach((album) => {
      (album.listing || []).forEach((id: string) => {
        const track = byId.get(id);
        if (
          !track ||
          track.type !== MediaConstants.AUDIO_TRACK.id ||
          track.isHidden === true
        ) {
          return;
        }
        const title = displayTitle(track.title);
        const albumTitle = album.title || '';
        const year = formatYear(track.date || album.date);
        rows.push({
          album,
          track,
          title,
          year,
          albumTitle,
          titleFold: fold(title),
          albumFold: fold(albumTitle),
          yearValue: /^\d+$/.test(year) ? Number(year) : 0,
        });
      });
    });

  return rows;
}

export function filterSongRows(
  rows: AudioSongRow[],
  searchQuery: string,
): AudioSongRow[] {
  const needle = fold(searchQuery).trim();
  return rows.filter(
    (row) =>
      !needle ||
      [row.title, row.year, row.albumTitle]
        .map(fold)
        .join(' ')
        .includes(needle),
  );
}

export function sortSongRows(
  rows: AudioSongRow[],
  active: string,
  direction: 'asc' | 'desc',
): AudioSongRow[] {
  return rows.slice().sort((a, b) => compareSongs(a, b, active, direction));
}

function compareSongs(
  a: AudioSongRow,
  b: AudioSongRow,
  active: string,
  direction: 'asc' | 'desc',
): number {
  const sign = direction === 'desc' ? -1 : 1;
  let primary = 0;
  if (active === 'year') {
    primary = a.yearValue - b.yearValue;
  } else if (active === 'album') {
    primary = a.albumFold.localeCompare(b.albumFold);
  } else {
    primary = a.titleFold.localeCompare(b.titleFold);
  }
  if (primary !== 0) {
    return primary * sign;
  }
  const titleTieBreak = a.titleFold.localeCompare(b.titleFold);
  if (titleTieBreak !== 0) {
    return titleTieBreak;
  }
  return a.track.id.localeCompare(b.track.id);
}

export function applySongView(
  rows: AudioSongRow[],
  searchQuery: string,
  active: string,
  direction: 'asc' | 'desc',
): AudioSongRow[] {
  return sortSongRows(filterSongRows(rows, searchQuery), active, direction);
}

export function toQueueItems(rows: AudioQueueItem[]): AudioQueueItem[] {
  return rows.map((row) => ({
    album: row.album,
    track: row.track,
    title: row.title,
    year: row.year,
    albumTitle: row.albumTitle,
  }));
}

export function buildAlbumQueueItems(
  album: UploadableMedia,
  getById: (id: string) => UploadableMedia,
): AudioQueueItem[] {
  const items: AudioQueueItem[] = [];
  (album?.listing || []).forEach((id: string) => {
    const track = getById(id);
    if (!track || !track.id || !track.urls?.download) {
      return;
    }
    items.push({
      album,
      track,
      title: track.title || '',
      year: formatYear(track.date || album.date),
      albumTitle: album.title || '',
    });
  });
  return items;
}
