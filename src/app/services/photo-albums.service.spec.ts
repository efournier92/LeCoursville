import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { PhotoAlbumsService } from './photo-albums.service';
import { RtdbService } from './rtdb.service';
import { PhotoAlbum } from '../models/photo-album';

describe('PhotoAlbumsService', () => {
  let rtdbSpy: jasmine.SpyObj<RtdbService>;
  let listCalls: number;
  let snapshotEntries: { key: string; value: PhotoAlbum }[];

  const album: PhotoAlbum = {
    id: 'album-1',
    title: 'Reunion',
    coverPhotoId: null,
    createdAt: 1,
    updatedAt: 1,
  };

  beforeEach(() => {
    listCalls = 0;
    snapshotEntries = [{ key: album.id, value: album }];
    rtdbSpy = jasmine.createSpyObj('RtdbService', ['list']);
    rtdbSpy.list.and.callFake(() => ({
      snapshotChanges: () => (listCalls++ === 0
        ? throwError(() => new Error('permission denied'))
        : of(snapshotEntries)),
    }) as any);

    TestBed.configureTestingModule({
      providers: [
        PhotoAlbumsService,
        { provide: RtdbService, useValue: rtdbSpy },
      ],
    });
  });

  it('keeps albums$ alive and emits again after an error and reload', () => {
    const service = TestBed.inject(PhotoAlbumsService);
    const emissions: (PhotoAlbum[] | null)[] = [];
    let completed = false;
    let hasError = false;
    service.error$.subscribe(value => hasError = value);
    service.albums$.subscribe({
      next: albums => emissions.push(albums),
      complete: () => completed = true,
    });

    expect(hasError).toBe(true);
    expect(completed).toBe(false);
    expect(emissions[emissions.length - 1]).toBeNull();

    service.reload();

    expect(hasError).toBe(false);
    expect(completed).toBe(false);
    expect(emissions[emissions.length - 1]).toEqual([album]);
  });

  it('overrides a mismatched stored id with the RTDB key', () => {
    snapshotEntries = [{ key: 'album-key', value: { ...album, id: 'album-1' } }];
    const service = TestBed.inject(PhotoAlbumsService);

    service.reload();

    let latest: PhotoAlbum[] | null = null;
    service.albums$.subscribe(albums => latest = albums);
    expect(latest![0].id).toBe('album-key');
  });
});
