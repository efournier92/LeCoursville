import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { Subject, of } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { PhotoAlbumDetailComponent } from './photo-album-detail.component';
import { PhotoAlbumsService } from 'src/app/services/photo-albums.service';
import { PhotosService } from 'src/app/services/photos.service';
import { PhotoswipeService } from 'src/app/services/photoswipe.service';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { AuthService } from 'src/app/services/auth.service';
import { Photo } from 'src/app/models/photo';

function photo(id: string, overrides: Partial<Photo> = {}): Photo {
  return { id, url: '', info: id, ...overrides } as Photo;
}

describe('PhotoAlbumDetailComponent', () => {
  let component: PhotoAlbumDetailComponent;
  let fixture: ComponentFixture<PhotoAlbumDetailComponent>;
  let photos$: Subject<Photo[]>;
  let photoswipe: jasmine.SpyObj<PhotoswipeService>;
  let user$: Subject<any>;

  beforeEach(async () => {
    photos$ = new Subject<Photo[]>();
    user$ = new Subject<any>();
    photoswipe = jasmine.createSpyObj('PhotoswipeService', ['initForGallery', 'openAtIndex', 'destroy']);

    await TestBed.configureTestingModule({
      declarations: [PhotoAlbumDetailComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: { get: () => 'album-1' },
              queryParamMap: { get: () => null },
            },
          },
        },
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
        { provide: PhotoAlbumsService, useValue: { getAlbum: () => of({ id: 'album-1', title: 'Album' }) } },
        { provide: PhotosService, useValue: { getPhotosByAlbum: () => photos$.asObservable() } },
        { provide: PhotoswipeService, useValue: photoswipe },
        { provide: AnalyticsService, useValue: { logEvent: () => {} } },
        { provide: AuthService, useValue: { userObservable: user$.asObservable() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PhotoAlbumDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    // Approved member: the component reads the private album/photo streams.
    user$.next({ id: 'u1', roles: { user: true } });
  });

  it('renders grid tiles in sortOrder then natural filename order', () => {
    photos$.next([
      photo('b', { sortOrder: 1, fileName: '10.jpg', info: '10.jpg' }),
      photo('a', { sortOrder: 0, fileName: '2.jpg', info: '2.jpg' }),
    ]);
    fixture.detectChanges();
    const alts = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.photo-tile img'),
    ).map(img => img.getAttribute('alt'));
    expect(alts).toEqual(['2.jpg', '10.jpg']);
  });

  it('renders grid tiles from thumbUrl when present', () => {
    photos$.next([photo('a', { url: 'full.jpg', thumbUrl: 'thumb.jpg' })]);
    fixture.detectChanges();
    const img = (fixture.nativeElement as HTMLElement).querySelector('.photo-tile img');
    expect(img?.getAttribute('src')).toBe('thumb.jpg');
  });

  it('falls back to url for grid tiles when thumbUrl is empty', () => {
    photos$.next([photo('a', { url: 'full.jpg', thumbUrl: '' })]);
    fixture.detectChanges();
    const img = (fixture.nativeElement as HTMLElement).querySelector('.photo-tile img');
    expect(img?.getAttribute('src')).toBe('full.jpg');
  });

  it('opens the lightbox at the ordered index', () => {
    photos$.next([
      photo('first', { sortOrder: 1, fileName: 'a.jpg' }),
      photo('second', { sortOrder: 0, fileName: 'b.jpg' }),
    ]);
    fixture.detectChanges();
    component.photoDimensions['first'] = { width: 10, height: 10 };
    component.openPhotoSwipe('first');
    expect(photoswipe.openAtIndex).toHaveBeenCalledWith(1);
  });
});
