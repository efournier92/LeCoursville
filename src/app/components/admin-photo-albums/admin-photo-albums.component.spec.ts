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
import {
  PhotoEditDialogComponent,
  PhotoEditDialogData,
} from '../photo-edit-dialog/photo-edit-dialog.component';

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
  let dialogOpenSpy: any;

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
        { provide: ConfirmDialogService, useValue: { confirm: confirmSpy } },
        { provide: AnalyticsService, useValue: { logEvent: jasmine.createSpy('logEvent') } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminPhotoAlbumsComponent);
    component = fixture.componentInstance;
    dialogOpenSpy = spyOn((component as any).dialog, 'open');
    dialogOpenSpy.mockReturnValue({ afterClosed: () => of(undefined) });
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

  it('renders all albums without slicing', () => {
    albums$.next(Array.from({ length: 13 }, (_, i) => album(`a${i}`, `Album ${i}`)));
    fixture.detectChanges();
    expect(component.displayAlbums.length).toBe(13);
    expect(fixture.nativeElement.querySelectorAll('.admin-album-card').length).toBe(13);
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

  describe('photo edit dialog', () => {
    const photo = (id: string, overrides: Partial<Photo> = {}): Photo =>
      ({ id, albumId: 'a1', info: `Photo ${id}`, ...overrides } as Photo);

    const dialogSpy = (): any => dialogOpenSpy;

    const openedData = (): PhotoEditDialogData =>
      dialogSpy().mock.calls[dialogSpy().mock.calls.length - 1][1].data;

    const openAlbumWith = (photos: Photo[], target = album('a1', 'Album One')) => {
      component.selectedAlbum = { ...target, coverPhotoId: target.coverPhotoId ?? null };
      component.selectedAlbumPhotos = photos;
      fixture.detectChanges();
    };

    it('opens the edit dialog with the photo, album, and cover state', () => {
      const target: PhotoAlbum = { ...album('a1', 'Album One'), coverPhotoId: 'p1' };
      albums$.next([target]);
      fixture.detectChanges();
      const first = photo('p1');
      openAlbumWith([first, photo('p2')], target);

      component.openPhotoEditor(first);

      expect(dialogSpy()).toHaveBeenCalledWith(
        PhotoEditDialogComponent,
        jasmine.objectContaining({
          width: '600px',
          maxWidth: 'calc(100vw - 32px)',
          autoFocus: 'first-tabbable',
          data: jasmine.objectContaining({ photo: first, album: target, isCover: true }),
        }),
      );
      expect(openedData().isCover).toBe(true);
    });

    it('does not open the editor while arranging photos', () => {
      openAlbumWith([photo('p1')]);
      component.arrangePhotos = true;

      component.openPhotoEditor(photo('p1'));

      expect(dialogSpy()).not.toHaveBeenCalled();
    });

    it('opens the editor from a card click and Enter/Space, but not from arrows', () => {
      openAlbumWith([photo('p1'), photo('p2')]);
      const card = fixture.nativeElement.querySelector('.admin-photo-card') as HTMLElement;
      card.click();
      expect(dialogSpy()).toHaveBeenCalledTimes(1);

      const enter = (key: string) => {
        const target = {};
        return {
          key,
          target,
          currentTarget: target,
          preventDefault: jasmine.createSpy('preventDefault'),
        } as any;
      };
      const enterEvent = enter('Enter');
      component.onPhotoCardKeydown(enterEvent, photo('p1'));
      expect(enterEvent.preventDefault).toHaveBeenCalled();
      expect(dialogSpy()).toHaveBeenCalledTimes(2);

      component.onPhotoCardKeydown(enter(' '), photo('p1'));
      expect(dialogSpy()).toHaveBeenCalledTimes(3);

      component.onPhotoCardKeydown(enter('ArrowLeft'), photo('p1'));
      expect(dialogSpy()).toHaveBeenCalledTimes(3);
    });

    it('renders clickable cards in normal mode and non-editable reorder cards in arrange mode', () => {
      openAlbumWith([photo('p1'), photo('p2')]);
      const cards = fixture.nativeElement.querySelectorAll('.admin-photo-card') as NodeListOf<HTMLElement>;
      expect(cards[0].getAttribute('role')).toBe('button');
      expect(cards[0].getAttribute('aria-label')).toBe('Edit Photo p1');
      expect(cards[0].getAttribute('tabindex')).toBe('0');
      expect(fixture.nativeElement.querySelectorAll('.photo-actions, .photo-action').length).toBe(0);

      component.arrangePhotos = true;
      fixture.detectChanges();
      expect(cards[0].getAttribute('role')).toBe('listitem');
      expect(cards[0].getAttribute('aria-label')).toBe('Reorder Photo p1');
      expect(cards[0].getAttribute('tabindex')).toBe('0');
      expect(fixture.nativeElement.querySelectorAll('.photo-actions, .photo-action').length).toBe(0);
    });

    it('sets the cover through the dialog callback and updates the selected album', async () => {
      const target: PhotoAlbum = { ...album('a1', 'Album One'), coverPhotoId: 'p1' };
      openAlbumWith([photo('p1'), photo('p2')], target);
      component.openPhotoEditor(photo('p2'));

      await openedData().setCover('p2');

      expect(setAlbumCover).toHaveBeenCalledWith('a1', 'p2');
      expect(component.selectedAlbum?.coverPhotoId).toBe('p2');
    });

    it('propagates a cover write failure to the dialog', async () => {
      openAlbumWith([photo('p1')]);
      setAlbumCover.and.returnValue(Promise.reject(new Error('denied')));
      component.openPhotoEditor(photo('p1'));

      let rejected = false;
      try {
        await openedData().setCover('p1');
      } catch {
        rejected = true;
      }
      expect(rejected).toBe(true);
      expect(component.selectedAlbum?.coverPhotoId).toBeNull();
    });

    it('saves the edited draft through the dialog callback', async () => {
      const photosService = TestBed.inject(PhotosService) as any;
      openAlbumWith([photo('p1')]);
      component.openPhotoEditor(photo('p1'));
      const draft = photo('p1', { info: 'Updated caption' });

      await openedData().save(draft);

      expect(photosService.updatePhoto).toHaveBeenCalledWith(draft);
    });

    it('deletes the photo and clears the cover through the dialog callback', async () => {
      const target: PhotoAlbum = { ...album('a1', 'Album One'), coverPhotoId: 'p1' };
      openAlbumWith([photo('p1')], target);
      component.openPhotoEditor(photo('p1'));

      await openedData().deletePhoto(photo('p1'), true);

      expect(deletePhoto).toHaveBeenCalledWith(photo('p1'));
      expect(setAlbumCover).toHaveBeenCalledWith('a1', null);
      expect(updateAlbum).toHaveBeenCalledWith('a1', {});
    });

    it('deletes a non-cover photo without touching the album cover', async () => {
      const target: PhotoAlbum = { ...album('a1', 'Album One'), coverPhotoId: 'p1' };
      openAlbumWith([photo('p2')], target);
      component.openPhotoEditor(photo('p2'));

      await openedData().deletePhoto(photo('p2'), false);

      expect(deletePhoto).toHaveBeenCalledWith(photo('p2'));
      expect(setAlbumCover).not.toHaveBeenCalled();
      expect(updateAlbum).toHaveBeenCalledWith('a1', {});
    });

    it('clears the selected album cover when the dialog closes after deleting the cover', () => {
      const target: PhotoAlbum = { ...album('a1', 'Album One'), coverPhotoId: 'p1' };
      openAlbumWith([photo('p1')], target);
      dialogOpenSpy.mockReturnValue({ afterClosed: () => of({ action: 'deleted' }) });

      component.openPhotoEditor(photo('p1'));

      expect(component.selectedAlbum?.coverPhotoId).toBeNull();
    });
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

  it('reorders the full list across a former page boundary', async () => {
    albums$.next(Array.from({ length: 25 }, (_, i) => ({ ...album(`a${i}`, `Album ${i}`), sortOrder: i })));
    fixture.detectChanges();
    component.arrangeAlbums = true;
    expect(component.displayAlbums.length).toBe(25);

    await component.onAlbumDrop({ previousIndex: 0, currentIndex: 1 } as any);

    const saved = [
      'a1', 'a0', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11',
      'a12', 'a13', 'a14', 'a15', 'a16', 'a17', 'a18', 'a19', 'a20', 'a21', 'a22', 'a23', 'a24',
    ];
    expect(setAlbumOrder).toHaveBeenCalledWith(saved);
    expect(saved[0]).toBe('a1');
    expect(saved[1]).toBe('a0');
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

      component.onAlbumCardKeydown(event, component.displayAlbums[1]);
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

      component.onAlbumCardKeydown(keyEvent('ArrowDown'), component.displayAlbums[0]);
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

      component.onAlbumCardKeydown(keyEvent('ArrowLeft'), component.displayAlbums[0]);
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
