import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { Subject } from 'rxjs';
import { PhotoAlbumsComponent } from './photo-albums.component';
import { PhotoAlbumsService } from 'src/app/services/photo-albums.service';
import { PhotosService } from 'src/app/services/photos.service';
import { AuthService } from 'src/app/services/auth.service';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { Router } from '@angular/router';
import { PhotoAlbum } from 'src/app/models/photo-album';

describe('PhotoAlbumsComponent', () => {
  let component: PhotoAlbumsComponent;
  let fixture: ComponentFixture<PhotoAlbumsComponent>;
  let albums$: Subject<PhotoAlbum[] | null>;
  let albumsError$: Subject<boolean>;
  let photos$: Subject<any[]>;
  let user$: Subject<any>;

  beforeEach(async () => {
    albums$ = new Subject();
    albumsError$ = new Subject();
    photos$ = new Subject();
    user$ = new Subject();
    await TestBed.configureTestingModule({
      declarations: [PhotoAlbumsComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        // Getter so onRetry()'s resubscribe can be handed a live stream:
        // a Subject that errored is terminal and would fail the retry test
        // for the wrong reason.
        {
          provide: PhotoAlbumsService,
          useValue: {
            get albums$() { return albums$.asObservable(); },
            get error$() { return albumsError$.asObservable(); },
            reload: jasmine.createSpy('reload'),
          },
        },
        { provide: PhotosService, useValue: { nonMessagePhotos$: photos$.asObservable() } },
        { provide: AuthService, useValue: { userObservable: user$.asObservable() } },
        { provide: CloudFunctionsService, useValue: { getPublishedAlbums: jasmine.createSpy('getPublishedAlbums') } },
        { provide: AnalyticsService, useValue: { logEvent: () => {} } },
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PhotoAlbumsComponent);
    component = fixture.componentInstance;
    // Bootstrap so ngOnInit has subscribed before tests emit on the fake
    // streams (Subjects do not replay; pre-init emissions would be lost).
    fixture.detectChanges();
    // Approved member: the component reads the private streams.
    user$.next({ id: 'u1', roles: { user: true } });
  });

  it('shows skeleton tiles until the first real snapshot', () => {
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.skeleton-tile').length).toBe(6);
    expect(el.querySelector('app-load-error')).toBeNull();
  });

  it('treats the null seed as loading, an empty snapshot as the empty state', () => {
    // null is the service's not-yet-loaded seed.
    albums$.next(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.skeleton-tile').length).toBe(6);

    albums$.next([]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.skeleton-tile').length).toBe(0);
    // Child content is not rendered under NO_ERRORS_SCHEMA, so assert the
    // element and its inputs rather than projected text.
    const empty = el.querySelector('app-no-results-message');
    expect(empty).not.toBeNull();
    expect(empty!.getAttribute('title')).toBe('No Albums Yet.');
    expect(empty!.getAttribute('hint')).toBe('Please check again later.');
  });

  it('renders album tiles once a populated snapshot arrives', () => {
    albums$.next([{ id: 'a1', title: 'E2E Album One', updatedAt: 1 } as PhotoAlbum]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.skeleton-tile').length).toBe(0);
    expect(el.querySelectorAll('.album-tile').length).toBe(1);
    expect(el.textContent).toContain('E2E Album One');
  });

  it('shows the error component on stream failure and recovers on retry', () => {
    albums$.error(new Error('rtdb down'));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.skeleton-tile').length).toBe(0);
    expect(el.querySelector('app-load-error')).not.toBeNull();

    // The errored stream is terminal; hand retry a live one, as the real
    // service would after its internal refetch.
    albums$ = new Subject();
    component.onRetry();
    albums$.next([{ id: 'a1', title: 'E2E Album One', updatedAt: 1 } as PhotoAlbum]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-load-error')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.album-tile').length).toBe(1);
  });

  it('resolves the cover from thumbUrl when present', () => {
    albums$.next([{ id: 'a1', title: 'Album', updatedAt: 1, coverPhotoId: 'p1' } as PhotoAlbum]);
    photos$.next([{ id: 'p1', albumId: 'a1', url: 'full.jpg', thumbUrl: 'thumb.jpg' }]);
    expect(component.resolveCover({ id: 'a1', coverPhotoId: 'p1' } as PhotoAlbum)).toBe('thumb.jpg');
  });

  it('falls back to url for the cover when thumbUrl is empty', () => {
    albums$.next([{ id: 'a1', title: 'Album', updatedAt: 1, coverPhotoId: 'p1' } as PhotoAlbum]);
    photos$.next([{ id: 'p1', albumId: 'a1', url: 'full.jpg', thumbUrl: '' }]);
    expect(component.resolveCover({ id: 'a1', coverPhotoId: 'p1' } as PhotoAlbum)).toBe('full.jpg');
  });

  it('resolves the first-photo cover from thumbUrl when present', () => {
    albums$.next([{ id: 'a1', title: 'Album', updatedAt: 1 } as PhotoAlbum]);
    photos$.next([{ id: 'p1', albumId: 'a1', url: 'full.jpg', thumbUrl: 'thumb.jpg' }]);
    expect(component.resolveCover({ id: 'a1' } as PhotoAlbum)).toBe('thumb.jpg');
  });

  it('falls back to url for the first-photo cover when thumbUrl is empty', () => {
    albums$.next([{ id: 'a1', title: 'Album', updatedAt: 1 } as PhotoAlbum]);
    photos$.next([{ id: 'p1', albumId: 'a1', url: 'full.jpg', thumbUrl: '' }]);
    expect(component.resolveCover({ id: 'a1' } as PhotoAlbum)).toBe('full.jpg');
  });

  it('defaults to the curator order rather than recent', () => {
    albums$.next([
      { id: 'a', title: 'Alpha', updatedAt: 1, sortOrder: 1 } as PhotoAlbum,
      { id: 'b', title: 'Bravo', updatedAt: 2, sortOrder: 0 } as PhotoAlbum,
    ]);
    fixture.detectChanges();

    expect(component.orderMode).toBe('curated');
    expect(component.getFilteredAlbums().map(a => a.title)).toEqual(['Bravo', 'Alpha']);
  });

  it('reverses the album order when switching to title-desc', () => {
    albums$.next([
      { id: 'a', title: 'Alpha', updatedAt: 1, sortOrder: 0 } as PhotoAlbum,
      { id: 'b', title: 'Bravo', updatedAt: 2, sortOrder: 1 } as PhotoAlbum,
      { id: 'c', title: 'Charlie', updatedAt: 3, sortOrder: 2 } as PhotoAlbum,
    ]);
    fixture.detectChanges();
    const before = component.getFilteredAlbums().map(a => a.title);

    component.onOrderChange('title-desc');

    expect(component.getFilteredAlbums().map(a => a.title)).toEqual([...before].reverse());
  });
});
