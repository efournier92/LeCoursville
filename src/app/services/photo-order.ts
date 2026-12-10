import { Photo } from '../models/photo';

export function compareFileNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function timeOf(date: Date | undefined): number {
  return date ? new Date(date).getTime() : 0;
}

function compareByOrder(a: Photo, b: Photo): number {
  const aOrder = a.sortOrder;
  const bOrder = b.sortOrder;
  if (aOrder === undefined && bOrder === undefined) {
    return 0;
  }
  if (aOrder === undefined) {
    return 1;
  }
  if (bOrder === undefined) {
    return -1;
  }
  return aOrder - bOrder;
}

export function sortPhotos(photos: Photo[]): Photo[] {
  return [...photos].sort((a, b) => {
    const order = compareByOrder(a, b);
    if (order !== 0) {
      return order;
    }
    const byName = compareFileNames(a.fileName || '', b.fileName || '');
    if (byName !== 0) {
      return byName;
    }
    return (timeOf(a.dateAdded) - timeOf(b.dateAdded)) || a.id.localeCompare(b.id);
  });
}
