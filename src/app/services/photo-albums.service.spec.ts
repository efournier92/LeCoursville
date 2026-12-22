import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { PhotoAlbumsService } from './photo-albums.service';
import { AuthService } from './auth.service';
import { RtdbService } from './rtdb.service';
import { PhotoAlbum } from '../models/photo-album';

describe('PhotoAlbumsService', () => {
  let rtdbSpy: jasmine.SpyObj<RtdbService>;
  let listCalls: number;
  let snapshotEntries: { key: string; value: PhotoAlbum }[];
  let user$: BehaviorSubject<any>;
  let resolved$: BehaviorSubject<boolean>;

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
    user$ = new BehaviorSubject<any>({ id: 'u1', roles: { user: true } });
    resolved$ = new BehaviorSubject<boolean>(true);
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
        {
          provide: AuthService,
          useValue: { userObservable: user$.asObservable(), authResolved$: resolved$.asObservable() },
        },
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

  it('does not listen while pending and follows live approval and revocation', () => {
    user$.next({ id: 'u1', roles: {} });
    const snapshots = new Subject<typeof snapshotEntries>();
    let tornDown = false;
    rtdbSpy.list.and.callFake(() => ({
      snapshotChanges: () => snapshots.asObservable().pipe(finalize(() => tornDown = true)),
    }) as any);

    const service = TestBed.inject(PhotoAlbumsService);
    const albums: (PhotoAlbum[] | null)[] = [];
    const errors: boolean[] = [];
    service.albums$.subscribe(value => albums.push(value));
    service.error$.subscribe(value => errors.push(value));

    expect(rtdbSpy.list).not.toHaveBeenCalled();

    user$.next({ id: 'u1', roles: { user: true } });
    expect(rtdbSpy.list).toHaveBeenCalledWith('photoAlbums');
    snapshots.next(snapshotEntries);
    expect(albums[albums.length - 1]).toEqual([album]);

    user$.next({ id: 'u1', roles: {} });
    expect(tornDown).toBe(true);
    expect(albums[albums.length - 1]).toBeNull();
    expect(errors[errors.length - 1]).toBe(false);
  });

  it('waits for auth to resolve before reading albums', () => {
    resolved$.next(false);
    user$.next({ id: 'u1', roles: { user: true } });
    TestBed.inject(PhotoAlbumsService);
    expect(rtdbSpy.list).not.toHaveBeenCalled();

    resolved$.next(true);
    expect(rtdbSpy.list).toHaveBeenCalledWith('photoAlbums');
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
