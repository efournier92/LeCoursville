import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { Subject, of } from 'rxjs';

import { AdminPhotoAlbumsComponent } from './admin-photo-albums.component';
import { PhotoAlbumsService } from 'src/app/services/photo-albums.service';
import { PhotosService } from 'src/app/services/photos.service';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { MatDialog } from '@angular/material/dialog';
import { PhotoAlbum } from 'src/app/models/photo-album';
import { Photo } from 'src/app/models/photo';

describe('AdminPhotoAlbumsComponent', () => {
  let fixture: ComponentFixture<AdminPhotoAlbumsComponent>;
  let component: AdminPhotoAlbumsComponent;
  let albums$: Subject<PhotoAlbum[] | null>;
  let albumsError$: Subject<boolean>;
  let photos$: Subject<Photo[]>;
  let confirmSpy: jasmine.Spy;
  let deleteAlbumCascade: jasmine.Spy;
  let deletePhoto: jasmine.Spy;
  let updateAlbum: jasmine.Spy;
  let setAlbumCover: jasmine.Spy;
  let getPhotosByAlbum: jasmine.Spy;
  let reload: jasmine.Spy;
  let setAlbumOrder: jasmine.Spy;
  let setPhotoOrder: jasmine.Spy;
  let uploadPhotoToAlbum: jasmine.Spy;

  const album = (id: string, title: string): PhotoAlbum => ({
    id,
    title,
    coverPhotoId: null,
    createdAt: 1,
    updatedAt: 1,
  });

  beforeEach(async () => {
    albums$ = new Subject<PhotoAlbum[] | null>();
    albumsError$ = new Subject<boolean>();
    photos$ = new Subject<Photo[]>();
    confirmSpy = jasmine.createSpy('confirm').and.returnValue(Promise.resolve(false));
    deleteAlbumCascade = jasmine.createSpy('deleteAlbumCascade').and.returnValue(Promise.resolve());
    deletePhoto = jasmine.createSpy('deletePhoto').and.returnValue(Promise.resolve());
    updateAlbum = jasmine.createSpy('updateAlbum').and.returnValue(Promise.resolve());
    setAlbumCover = jasmine.createSpy('setAlbumCover').and.returnValue(Promise.resolve());
    getPhotosByAlbum = jasmine.createSpy('getPhotosByAlbum').and.returnValue(of([]));
    reload = jasmine.createSpy('reload');
    setAlbumOrder = jasmine.createSpy('setAlbumOrder').and.returnValue(Promise.resolve());
    setPhotoOrder = jasmine.createSpy('setPhotoOrder').and.returnValue(Promise.resolve());
    uploadPhotoToAlbum = jasmine.createSpy('uploadPhotoToAlbum');

    await TestBed.configureTestingModule({
      imports: [AdminPhotoAlbumsComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: PhotoAlbumsService,
          useValue: {
            get albums$() { return albums$.asObservable(); },
            error$: albumsError$.asObservable(),
            reload,
            createAlbum: jasmine.createSpy('createAlbum'),
            updateAlbum,
            deleteAlbumCascade,
            setAlbumOrder,
          },
        },
        {
          provide: PhotosService,
          useValue: {
            nonMessagePhotos$: photos$.asObservable(),
            getPhotosByAlbum,
            deletePhoto,
            setAlbumCover,
            updatePhoto: jasmine.createSpy('updatePhoto').and.returnValue(Promise.resolve()),
            uploadPhotoToAlbum,
            setPhotoOrder,
          },
        },
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
        { provide: ConfirmDialogService, useValue: { confirm: confirmSpy } },
        { provide: AnalyticsService, useValue: { logEvent: jasmine.createSpy('logEvent') } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminPhotoAlbumsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows a skeleton until the first album snapshot', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(component.status).toBe('loading');
    expect(el.querySelectorAll('.album-skeleton').length).toBe(6);
    expect(el.querySelector('app-load-error')).toBeNull();
  });

  it('shows the empty state for an empty album snapshot', () => {
    albums$.next([]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(component.status).toBe('ready');
    expect(el.querySelectorAll('.album-skeleton').length).toBe(0);
    const empty = el.querySelector('app-no-results-message');
    expect(empty).not.toBeNull();
    expect(empty!.getAttribute('title')).toBe('No Albums Yet');
  });

  it('shows an error with a retry when the album stream fails', () => {
    albums$.error(new Error('rtdb down'));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(component.status).toBe('error');
    expect(el.querySelectorAll('.album-skeleton').length).toBe(0);
    expect(el.querySelector('app-load-error')).not.toBeNull();
  });

  it('renders the album cards once a populated snapshot arrives', () => {
    albums$.next([album('a1', 'E2E Album One')]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.admin-album-card').length).toBe(1);
    expect(el.textContent).toContain('E2E Album One');
  });

  it('paginates albums at 12 per page', () => {
    albums$.next(Array.from({ length: 13 }, (_, i) => album(`a${i}`, `Album ${i}`)));
    fixture.detectChanges();
    expect(component.pageData.items.length).toBe(12);
    expect(component.pageData.pageCount).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('.admin-album-card').length).toBe(12);

    component.nextPage();
    fixture.detectChanges();
    expect(component.pageData.items.length).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('.admin-album-card').length).toBe(1);
  });

  it('resets to page 1 when the search changes', () => {
    albums$.next(Array.from({ length: 13 }, (_, i) => album(`a${i}`, `Album ${i}`)));
    fixture.detectChanges();
    component.nextPage();
    component.onSearchChange('Album');
    expect(component.page).toBe(1);
  });

  it('does not delete an album when the confirmation is cancelled', async () => {
    const target = album('a1', 'E2E Album One');
    albums$.next([target]);
    fixture.detectChanges();

    await component.onDeleteAlbum(target);
    expect(confirmSpy).toHaveBeenCalled();
    expect(deleteAlbumCascade).not.toHaveBeenCalled();
  });

  it('deletes the album when the confirmation is accepted', async () => {
    const target = album('a1', 'E2E Album One');
    albums$.next([target]);
    fixture.detectChanges();
    confirmSpy.and.returnValue(Promise.resolve(true));

    await component.onDeleteAlbum(target);
    expect(deleteAlbumCascade).toHaveBeenCalledWith('a1', []);
  });

  it('does not delete a photo when the confirmation is cancelled', async () => {
    const target = album('a1', 'E2E Album One');
    component.selectedAlbum = target;
    const photo = { id: 'p1', albumId: 'a1', info: 'A photo' } as Photo;

    await component.onDeletePhoto(photo);
    expect(confirmSpy).toHaveBeenCalled();
    expect(deletePhoto).not.toHaveBeenCalled();
  });

  it('deletes a photo when the confirmation is accepted', async () => {
    const target = album('a1', 'E2E Album One');
    component.selectedAlbum = target;
    const photo = { id: 'p1', albumId: 'a1', info: 'A photo' } as Photo;
    confirmSpy.and.returnValue(Promise.resolve(true));

    await component.onDeletePhoto(photo);
    expect(deletePhoto).toHaveBeenCalledWith(photo);
    expect(updateAlbum).toHaveBeenCalledWith('a1', {});
  });

  it('shows an error when the album error signal fires', () => {
    albumsError$.next(true);
    fixture.detectChanges();
    expect(component.status).toBe('error');
    expect(fixture.nativeElement.querySelector('app-load-error')).not.toBeNull();
  });

  it('reloads the album stream on retry', () => {
    albumsError$.next(true);
    fixture.detectChanges();

    component.onRetry();
    expect(reload).toHaveBeenCalled();
    expect(component.status).toBe('loading');
  });

  it('keeps the drill-in state and shows a page error when the cascade fails', async () => {
    const target = album('a1', 'E2E Album One');
    albums$.next([target]);
    fixture.detectChanges();
    component.selectedAlbum = target;
    confirmSpy.and.returnValue(Promise.resolve(true));
    deleteAlbumCascade.and.returnValue(Promise.reject(new Error('denied')));

    await component.onDeleteAlbum(target);

    expect(component.actionError).toContain('Couldn');
    expect(component.selectedAlbum).toBe(target);
    expect(component.isDeletingAlbum).toBe(false);
  });

  it('refuses to delete an album when the photo list failed to load', async () => {
    const target = album('a1', 'E2E Album One');
    albums$.next([target]);
    fixture.detectChanges();
    photos$.error(new Error('photos down'));
    fixture.detectChanges();
    confirmSpy.and.returnValue(Promise.resolve(true));

    await component.onDeleteAlbum(target);

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(deleteAlbumCascade).not.toHaveBeenCalled();
    expect(component.actionError).toContain('Couldn');
    expect(fixture.nativeElement.querySelector('.action-error')).not.toBeNull();
  });

  it('ignores stale photo emissions after opening another album', () => {
    const first = new Subject<Photo[]>();
    const second = new Subject<Photo[]>();
    getPhotosByAlbum.and.returnValues(first.asObservable(), second.asObservable());

    component.openAlbumPhotos(album('a1', 'Album One'));
    component.openAlbumPhotos(album('a2', 'Album Two'));
    first.next([{ id: 'p1', albumId: 'a1' } as Photo]);
    expect(component.selectedAlbumPhotos).toEqual([]);

    second.next([{ id: 'p2', albumId: 'a2' } as Photo]);
    expect(component.selectedAlbumPhotos.length).toBe(1);
  });

  it('toggles the circa switch and saves the flag', async () => {
    const photo = { id: 'p1', albumId: 'a1', isYearCirca: false } as Photo;
    component.selectedAlbum = album('a1', 'Album One');
    component.selectedAlbumPhotos = [photo];
    component.editingPhotoId = 'p1';
    component.editDraft = { ...photo };
    fixture.detectChanges();

    const toggle = fixture.nativeElement.querySelector(
      'mat-slide-toggle',
    ) as HTMLElement;
    const button = toggle.querySelector('button[role="switch"]') as HTMLButtonElement;
    expect(button.getAttribute('aria-checked')).toBe('false');

    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-checked')).toBe('true');
    expect(component.editDraft?.isYearCirca).toBe(true);

    await component.onSavePhotoEdit();
    const photosService = TestBed.inject(PhotosService) as any;
    expect(photosService.updatePhoto).toHaveBeenCalledWith(
      jasmine.objectContaining({ id: 'p1', isYearCirca: true }),
    );
  });

  it('reorders albums on drop and saves the full curated id order', async () => {
    albums$.next([
      album('a1', 'Alpha'),
      album('a2', 'Bravo'),
      album('a3', 'Charlie'),
    ]);
    fixture.detectChanges();
    component.arrangeAlbums = true;

    await component.onAlbumDrop({ previousIndex: 1, currentIndex: 0 } as any);

    expect(setAlbumOrder).toHaveBeenCalledWith(['a2', 'a1', 'a3']);
  });

  it('does not save a no-op album drop', async () => {
    albums$.next([
      album('a1', 'Alpha'),
      album('a2', 'Bravo'),
    ]);
    fixture.detectChanges();
    component.arrangeAlbums = true;

    await component.onAlbumDrop({ previousIndex: 0, currentIndex: 0 } as any);

    expect(setAlbumOrder).not.toHaveBeenCalled();
  });

  it('ignores an album drop while rearrange mode is off', async () => {
    albums$.next([
      album('a1', 'Alpha'),
      album('a2', 'Bravo'),
    ]);
    fixture.detectChanges();

    await component.onAlbumDrop({ previousIndex: 1, currentIndex: 0 } as any);

    expect(setAlbumOrder).not.toHaveBeenCalled();
    expect(component.albums.map(a => a.id)).toEqual(['a1', 'a2']);
  });

  it('maps visible drop indices through the page offset', async () => {
    albums$.next(Array.from({ length: 25 }, (_, i) => ({ ...album(`a${i}`, `Album ${i}`), sortOrder: i })));
    component.page = 2;
    fixture.detectChanges();
    component.arrangeAlbums = true;
    expect(component.pageData.items.map(a => a.id)).toEqual(
      Array.from({ length: 12 }, (_, i) => `a${i + 12}`),
    );

    await component.onAlbumDrop({ previousIndex: 0, currentIndex: 1 } as any);

    const saved = [
      'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11',
      'a13', 'a12',
      ...Array.from({ length: 11 }, (_, i) => `a${i + 14}`),
    ];
    expect(setAlbumOrder).toHaveBeenCalledWith(saved);
    expect(saved[12]).toBe('a13');
    expect(saved[13]).toBe('a12');
  });

  it('uses the clamped page offset when the page is past the end', async () => {
    albums$.next(Array.from({ length: 14 }, (_, i) => ({ ...album(`a${i}`, `Album ${i}`), sortOrder: i })));
    component.page = 99;
    fixture.detectChanges();
    component.arrangeAlbums = true;
    expect(component.pageData.items.map(a => a.id)).toEqual(['a12', 'a13']);

    await component.onAlbumDrop({ previousIndex: 0, currentIndex: 1 } as any);

    const saved = [
      'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11',
      'a13', 'a12',
    ];
    expect(setAlbumOrder).toHaveBeenCalledWith(saved);
    expect(saved[12]).toBe('a13');
    expect(saved[13]).toBe('a12');
  });

  it('does not reorder albums while a search filter is active', async () => {
    albums$.next([
      album('a1', 'Alpha'),
      album('a2', 'Bravo'),
    ]);
    fixture.detectChanges();
    component.arrangeAlbums = true;
    component.searchTerm = 'a';

    await component.onAlbumDrop({ previousIndex: 1, currentIndex: 0 } as any);

    expect(setAlbumOrder).not.toHaveBeenCalled();
  });

  it('prefers the cover thumbUrl and falls back to url', () => {
    const target: PhotoAlbum = { ...album('a1', 'Album One'), coverPhotoId: 'p1' };
    photos$.next([
      { id: 'p1', albumId: 'a1', url: 'original.jpg', thumbUrl: 'thumb.jpg' } as Photo,
    ]);
    fixture.detectChanges();
    expect(component.getCoverUrl(target)).toBe('thumb.jpg');

    photos$.next([
      { id: 'p1', albumId: 'a1', url: 'original.jpg' } as Photo,
    ]);
    fixture.detectChanges();
    expect(component.getCoverUrl(target)).toBe('original.jpg');
  });

  describe('drill-in filter', () => {
    const photo = (id: string, albumId: string, info: string, year?: number): Photo =>
      ({ id, albumId, info, year } as Photo);

    it('filters album photos by info and by year', () => {
      component.selectedAlbumPhotos = [
        photo('p1', 'a1', 'Beach day', 1999),
        photo('p2', 'a1', 'Mountain day', 2005),
      ];

      component.searchTerm = 'beach';
      expect(component.filteredAlbumPhotos.map(p => p.id)).toEqual(['p1']);

      component.searchTerm = '2005';
      expect(component.filteredAlbumPhotos.map(p => p.id)).toEqual(['p2']);
    });

    it('returns every album photo when the term is empty', () => {
      component.selectedAlbumPhotos = [
        photo('p1', 'a1', 'Beach day'),
        photo('p2', 'a1', 'Mountain day'),
      ];
      component.searchTerm = '';

      expect(component.filteredAlbumPhotos.length).toBe(2);
    });

    it('clears the filter when opening and closing an album', () => {
      component.searchTerm = 'leak';
      component.openAlbumPhotos(album('a1', 'Album One'));
      expect(component.searchTerm).toBe('');

      component.searchTerm = 'leak';
      component.closeAlbumPhotos();
      expect(component.searchTerm).toBe('');
    });

    it('renders photos in sortOrder/filename order, not RTDB key order', () => {
      component.selectedAlbumPhotos = [
        { id: 'p3', albumId: 'a1', sortOrder: 2, fileName: 'c.jpg' } as Photo,
        { id: 'p1', albumId: 'a1', sortOrder: 0, fileName: 'b.jpg' } as Photo,
        { id: 'p2', albumId: 'a1', sortOrder: 1, fileName: 'a.jpg' } as Photo,
      ];
      component.searchTerm = '';

      expect(component.filteredAlbumPhotos.map(p => p.id)).toEqual(['p1', 'p2', 'p3']);
    });

    it('falls back to natural filename order when sortOrder is absent', () => {
      component.selectedAlbumPhotos = [
        { id: 'p10', albumId: 'a1', fileName: 'photo10.jpg' } as Photo,
        { id: 'p2', albumId: 'a1', fileName: 'photo2.jpg' } as Photo,
      ];
      component.searchTerm = '';

      expect(component.filteredAlbumPhotos.map(p => p.id)).toEqual(['p2', 'p10']);
    });
  });

  it('reorders photos on drop and persists the new order', async () => {
    const p1 = { id: 'p1', albumId: 'a1', sortOrder: 0 } as Photo;
    const p2 = { id: 'p2', albumId: 'a1', sortOrder: 1 } as Photo;
    component.selectedAlbum = album('a1', 'Album One');
    component.selectedAlbumPhotos = [p1, p2];
    component.arrangePhotos = true;

    await component.onPhotoDrop({ previousIndex: 1, currentIndex: 0 } as any);

    expect(component.selectedAlbumPhotos.map(p => p.id)).toEqual(['p2', 'p1']);
    expect(component.selectedAlbumPhotos.map(p => p.sortOrder)).toEqual([0, 1]);
    expect(setPhotoOrder).toHaveBeenCalledWith(['p2', 'p1']);
  });

  it('ignores a photo drop while rearrange mode is off', async () => {
    const p1 = { id: 'p1', albumId: 'a1', sortOrder: 0 } as Photo;
    const p2 = { id: 'p2', albumId: 'a1', sortOrder: 1 } as Photo;
    component.selectedAlbum = album('a1', 'Album One');
    component.selectedAlbumPhotos = [p1, p2];

    await component.onPhotoDrop({ previousIndex: 1, currentIndex: 0 } as any);

    expect(setPhotoOrder).not.toHaveBeenCalled();
    expect(component.selectedAlbumPhotos.map(p => p.id)).toEqual(['p1', 'p2']);
  });

  describe('rearrange mode', () => {
    const wait = () => new Promise<void>(resolve => setTimeout(resolve));

    const keyEvent = (key: string): KeyboardEvent => {
      const target = {};
      return {
        key,
        target,
        currentTarget: target,
        preventDefault: jasmine.createSpy('preventDefault'),
      } as any;
    };

    const photo = (id: string, albumId: string, info: string): Photo =>
      ({ id, albumId, info } as Photo);

    it('cancels an in-progress photo edit when entering photo rearrange', () => {
      component.selectedAlbum = album('a1', 'Album One');
      component.editingPhotoId = 'p1';
      component.editDraft = photo('p1', 'a1', 'A photo');

      component.toggleArrangePhotos();

      expect(component.arrangePhotos).toBe(true);
      expect(component.editingPhotoId).toBeNull();
      expect(component.editDraft).toBeNull();
    });

    it('makes opening an album a no-op while arranging albums', () => {
      component.arrangeAlbums = true;

      component.openAlbumPhotos(album('a1', 'Album One'));

      expect(component.selectedAlbum).toBeNull();
    });

    it('exits both modes when the search changes', () => {
      component.arrangeAlbums = true;
      component.arrangePhotos = true;

      component.onSearchChange('x');

      expect(component.arrangeAlbums).toBe(false);
      expect(component.arrangePhotos).toBe(false);
    });

    it('does not toggle rearrange mode while a search filter is active', () => {
      component.searchTerm = 'x';
      component.toggleArrangeAlbums();
      component.toggleArrangePhotos();
      expect(component.arrangeAlbums).toBe(false);
      expect(component.arrangePhotos).toBe(false);
    });

    it('moves an album earlier with the up arrow and announces the position', async () => {
      albums$.next([
        { ...album('a1', 'Alpha'), sortOrder: 0 },
        { ...album('a2', 'Bravo'), sortOrder: 1 },
        { ...album('a3', 'Charlie'), sortOrder: 2 },
      ]);
      fixture.detectChanges();
      component.arrangeAlbums = true;
      const event = keyEvent('ArrowUp');

      component.onAlbumCardKeydown(event, component.pageData.items[1]);
      await wait();

      expect(event.preventDefault).toHaveBeenCalled();
      expect(setAlbumOrder).toHaveBeenCalledWith(['a2', 'a1', 'a3']);
      expect(component.arrangeAnnouncement).toBe('Album "Bravo" moved to position 1 of 3.');
    });

    it('moves an album later with the down arrow and announces the position', async () => {
      albums$.next([
        { ...album('a1', 'Alpha'), sortOrder: 0 },
        { ...album('a2', 'Bravo'), sortOrder: 1 },
        { ...album('a3', 'Charlie'), sortOrder: 2 },
      ]);
      fixture.detectChanges();
      component.arrangeAlbums = true;

      component.onAlbumCardKeydown(keyEvent('ArrowDown'), component.pageData.items[0]);
      await wait();

      expect(setAlbumOrder).toHaveBeenCalledWith(['a2', 'a1', 'a3']);
      expect(component.arrangeAnnouncement).toBe('Album "Alpha" moved to position 2 of 3.');
    });

    it('does not move an album past the start of the page', async () => {
      albums$.next([
        { ...album('a1', 'Alpha'), sortOrder: 0 },
        { ...album('a2', 'Bravo'), sortOrder: 1 },
      ]);
      fixture.detectChanges();
      component.arrangeAlbums = true;

      component.onAlbumCardKeydown(keyEvent('ArrowLeft'), component.pageData.items[0]);
      await wait();

      expect(setAlbumOrder).not.toHaveBeenCalled();
      expect(component.arrangeAnnouncement).toBe('');
    });

    it('moves a photo earlier with the left arrow and announces the position', async () => {
      component.selectedAlbum = album('a1', 'Album One');
      component.selectedAlbumPhotos = [
        photo('p1', 'a1', 'First'),
        photo('p2', 'a1', 'Second'),
      ];
      component.arrangePhotos = true;

      component.onPhotoCardKeydown(keyEvent('ArrowLeft'), component.selectedAlbumPhotos[1]);
      await wait();

      expect(component.selectedAlbumPhotos.map(p => p.id)).toEqual(['p2', 'p1']);
      expect(setPhotoOrder).toHaveBeenCalledWith(['p2', 'p1']);
      expect(component.arrangeAnnouncement).toBe('Second moved to position 1 of 2.');
    });

    it('moves a photo later with the right arrow and announces the position', async () => {
      component.selectedAlbum = album('a1', 'Album One');
      component.selectedAlbumPhotos = [
        photo('p1', 'a1', 'First'),
        photo('p2', 'a1', 'Second'),
      ];
      component.arrangePhotos = true;

      component.onPhotoCardKeydown(keyEvent('ArrowRight'), component.selectedAlbumPhotos[0]);
      await wait();

      expect(component.selectedAlbumPhotos.map(p => p.id)).toEqual(['p2', 'p1']);
      expect(setPhotoOrder).toHaveBeenCalledWith(['p2', 'p1']);
      expect(component.arrangeAnnouncement).toBe('First moved to position 2 of 2.');
    });

    it('does not move a photo past the end', async () => {
      component.selectedAlbum = album('a1', 'Album One');
      component.selectedAlbumPhotos = [photo('p1', 'a1', 'First')];
      component.arrangePhotos = true;

      component.onPhotoCardKeydown(keyEvent('ArrowDown'), component.selectedAlbumPhotos[0]);
      await wait();

      expect(setPhotoOrder).not.toHaveBeenCalled();
      expect(component.arrangeAnnouncement).toBe('');
    });

    it('does not move photos by keyboard while rearrange mode is off', async () => {
      component.selectedAlbum = album('a1', 'Album One');
      component.selectedAlbumPhotos = [
        photo('p1', 'a1', 'First'),
        photo('p2', 'a1', 'Second'),
      ];

      component.onPhotoCardKeydown(keyEvent('ArrowLeft'), component.selectedAlbumPhotos[1]);
      await wait();

      expect(setPhotoOrder).not.toHaveBeenCalled();
    });
  });

  it('assigns upload sortOrder in natural filename order after the existing max', () => {
    uploadPhotoToAlbum.and.callFake((file: File, albumId: string, sortOrder?: number) => ({
      photo: { id: file.name, albumId, sortOrder } as Photo,
      task: { percentageChanges: () => of(0) },
      onUrlAvailable: new Subject<string>(),
    }));
    component.selectedAlbum = album('a1', 'Album One');
    component.selectedAlbumPhotos = [
      { id: 'existing', albumId: 'a1', sortOrder: 4 } as Photo,
    ];

    (component as any).startUploads([
      new File([''], 'photo10.jpg'),
      new File([''], 'photo2.jpg'),
    ], 'a1');

    const calls = uploadPhotoToAlbum.mock.calls;
    expect(calls[0][0].name).toBe('photo2.jpg');
    expect(calls[0][2]).toBe(5);
    expect(calls[1][0].name).toBe('photo10.jpg');
    expect(calls[1][2]).toBe(6);
  });
});
