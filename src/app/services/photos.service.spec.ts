import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { PhotosService } from './photos.service';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { RtdbService } from './rtdb.service';
import { Photo } from 'src/app/models/photo';

vi.mock('firebase/storage', () => ({
  ref: vi.fn((_storage: unknown, path: string) => ({ path })),
  getDownloadURL: vi.fn(),
  uploadBytes: vi.fn(),
  uploadBytesResumable: vi.fn(() => ({ on: () => {} })),
  deleteObject: vi.fn(),
}));

function makePhoto(overrides: Partial<Photo> = {}): Photo {
  return { id: 'photo-1', url: '', title: 'Sunset', isMessageAttachment: false, ...overrides } as Photo;
}

describe('PhotosService', () => {
  let service: PhotosService;
  let rtdbSpy: jasmine.SpyObj<RtdbService>;
  let photosSubject: BehaviorSubject<Photo[]>;

  beforeEach(() => {
    photosSubject = new BehaviorSubject<Photo[]>([]);
    rtdbSpy = jasmine.createSpyObj('RtdbService', ['object', 'list', 'createPushId', 'orderByChild', 'equalTo', 'updateRoot']);
    rtdbSpy.updateRoot.and.returnValue(Promise.resolve());
    rtdbSpy.object.and.returnValue({
      valueChanges: () => of(null),
      update: jasmine.createSpy('update'),
      set: jasmine.createSpy('set'),
      remove: jasmine.createSpy('remove'),
    });
    rtdbSpy.list.and.returnValue({ valueChanges: () => photosSubject.asObservable() });
    rtdbSpy.createPushId.and.returnValue('photo-id-1');
    rtdbSpy.orderByChild.and.returnValue('orderByChild');
    rtdbSpy.equalTo.and.returnValue('equalTo');

    TestBed.configureTestingModule({
      providers: [
        PhotosService,
        { provide: AuthService, useValue: { userObservable: of({ id: 'u1', roles: { user: true } }) } },
        { provide: FirebaseService, useValue: { storage: {} } },
        { provide: RtdbService, useValue: rtdbSpy },
      ]
    });

    service = TestBed.inject(PhotosService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('getYears covers 1800 through the current year', () => {
    const years = service.getYears();
    expect(years[0]).toBe(1800);
    expect(years[years.length - 1]).toBe(new Date().getFullYear());
  });

  it('updateAllPhotosEvent broadcasts the photo list', async () => {
    const photos = [makePhoto({ id: 'photo-1' }), makePhoto({ id: 'photo-2' })];
    service.updateAllPhotosEvent(photos);
    const emitted = await firstValueFrom(service.allPhotosObservable);
    expect(emitted).toEqual(photos);
  });

  it('excludes message attachments from nonMessagePhotos$', async () => {
    photosSubject.next([
      makePhoto({ id: 'photo-1', isMessageAttachment: false }),
      makePhoto({ id: 'photo-2', isMessageAttachment: true }),
    ]);

    const photos = await firstValueFrom(service.nonMessagePhotos$);
    expect(photos.map(p => p.id)).toEqual(['photo-1']);
  });

  it('updatePhoto delegates a partial update to RTDB', async () => {
    const photo = makePhoto({ id: 'photo-1', year: 1995 });
    await service.updatePhoto(photo);
    expect(rtdbSpy.object).toHaveBeenCalledWith('photos/photo-1');
    expect(rtdbSpy.object('photos/photo-1').update).toHaveBeenCalledWith(jasmine.objectContaining({ year: 1995 }));
  });

  it('setPhotoAlbum updates the albumId on the photo record', async () => {
    await service.setPhotoAlbum('photo-1', 'album-9');
    expect(rtdbSpy.object('photos/photo-1').update).toHaveBeenCalledWith({ albumId: 'album-9' });
  });

  it('getPhotosByAlbum queries photos filtered by album id', () => {
    service.getPhotosByAlbum('album-9');
    expect(rtdbSpy.list).toHaveBeenCalledWith('photos', ['orderByChild', 'equalTo']);
  });

  it('upload sets the original fileName and passes sortOrder through', async () => {
    // Re-import after resetting modules so the firebase/storage mock applies;
    // the shared AppModule in test-setup preloads the real module otherwise.
    vi.resetModules();
    const storage: any = await import('firebase/storage');
    storage.uploadBytesResumable.mockReturnValue({ on: () => {} });
    const mod = await import('./photos.service');
    const fresh = new mod.PhotosService(
      { storage: {} } as any,
      rtdbSpy as any,
      { userObservable: of({ id: 'u1', roles: { user: true } }) } as any,
    );

    const upload = fresh.uploadPhotoToAlbum({ name: '2.jpg' }, 'album-9', 4);
    expect(upload.photo.fileName).toBe('2.jpg');
    expect(upload.photo.albumId).toBe('album-9');
    expect(upload.photo.sortOrder).toBe(4);
  });

  it('does not listen while pending and follows live approval and revocation', () => {
    TestBed.resetTestingModule();
    (rtdbSpy.list as any).mockClear();
    rtdbSpy.list.and.returnValue({ valueChanges: () => photosSubject.asObservable() });
    const user$ = new BehaviorSubject<any>({ id: 'u1', roles: {} });
    TestBed.configureTestingModule({
      providers: [
        PhotosService,
        { provide: AuthService, useValue: { userObservable: user$.asObservable() } },
        { provide: FirebaseService, useValue: { storage: {} } },
        { provide: RtdbService, useValue: rtdbSpy },
      ],
    });
    const svc = TestBed.inject(PhotosService);

    expect(rtdbSpy.list).not.toHaveBeenCalled();

    const all: Photo[][] = [];
    const nonMessage: Photo[][] = [];
    svc.allPhotosObservable.subscribe(photos => all.push(photos));
    svc.nonMessagePhotos$.subscribe(photos => nonMessage.push(photos));

    user$.next({ id: 'u1', roles: { user: true } });
    expect(rtdbSpy.list).toHaveBeenCalledWith('photos');
    photosSubject.next([
      makePhoto({ id: 'photo-1', isMessageAttachment: false }),
      makePhoto({ id: 'photo-2', isMessageAttachment: true }),
    ]);
    expect(all[all.length - 1].map(p => p.id)).toEqual(['photo-1', 'photo-2']);
    expect(nonMessage[nonMessage.length - 1].map(p => p.id)).toEqual(['photo-1']);

    user$.next({ id: 'u1', roles: {} });
    expect(photosSubject.observed).toBe(false);
    expect(all[all.length - 1]).toEqual([]);
    expect(nonMessage[nonMessage.length - 1]).toEqual([]);
  });

  it('setPhotoOrder writes sortOrder by index in one atomic update', async () => {
    await service.setPhotoOrder(['a', 'b', 'c']);
    expect(rtdbSpy.updateRoot).toHaveBeenCalledWith({
      'photos/a/sortOrder': 0,
      'photos/b/sortOrder': 1,
      'photos/c/sortOrder': 2,
    });
  });
});
