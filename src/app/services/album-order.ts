import { PhotoAlbum } from '../models/photo-album';

export type AlbumOrderMode =
  | 'curated'
  | 'recent'
  | 'title-asc'
  | 'title-desc';

export interface AlbumOrderOption {
  mode: AlbumOrderMode;
  label: string;
}

export const MEMBER_ORDER_OPTIONS: AlbumOrderOption[] = [
  { mode: 'curated', label: 'Default' },
  { mode: 'recent', label: 'Latest' },
  { mode: 'title-asc', label: 'Title A–Z' },
  { mode: 'title-desc', label: 'Title Z–A' },
];

export function albumOrderLabel(mode: AlbumOrderMode): string {
  return MEMBER_ORDER_OPTIONS.find(option => option.mode === mode)?.label ?? mode;
}

function byTitleThenId(a: PhotoAlbum, b: PhotoAlbum): number {
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

function curatedTieBreak(a: PhotoAlbum, b: PhotoAlbum): number {
  return (b.updatedAt - a.updatedAt) || a.title.localeCompare(b.title);
}

export function sortAlbums(
  albums: PhotoAlbum[],
  mode: AlbumOrderMode,
): PhotoAlbum[] {
  const list = [...albums];
  switch (mode) {
    case 'curated':
      return list.sort((a, b) => {
        const aOrder = a.sortOrder;
        const bOrder = b.sortOrder;
        if (aOrder === undefined && bOrder === undefined) {
          return curatedTieBreak(a, b);
        }
        if (aOrder === undefined) {
          return 1;
        }
        if (bOrder === undefined) {
          return -1;
        }
        return (aOrder - bOrder) || curatedTieBreak(a, b);
      });
    case 'recent':
      return list.sort((a, b) => (b.updatedAt - a.updatedAt) || byTitleThenId(a, b));
    case 'title-asc':
      return list.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    case 'title-desc':
      return list.sort((a, b) => b.title.localeCompare(a.title) || a.id.localeCompare(b.id));
    default:
      return list;
  }
}
