import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { Photo } from 'src/app/models/photo';
import { PhotoAlbum } from 'src/app/models/photo-album';
import { PhotoAlbumsService } from 'src/app/services/photo-albums.service';
import { PhotosService } from 'src/app/services/photos.service';
import { AuthService } from 'src/app/services/auth.service';
import { User } from 'src/app/models/user';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { AlbumOrderMode, MEMBER_ORDER_OPTIONS, albumOrderLabel, sortAlbums } from 'src/app/services/album-order';

/**
 * User-facing album grid at /photos. View-only: album curation (create,
 * rename, delete, upload) happens on the admin side at /admin/photo-albums.
 */
@Component({
    selector: 'app-photo-albums',
    templateUrl: './photo-albums.component.html',
    styleUrls: ['./photo-albums.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PhotoAlbumsComponent implements OnInit, OnDestroy {
  albums: PhotoAlbum[] = [];
  photos: Photo[] = [];
  searchTerm = '';
  orderMode: AlbumOrderMode = 'curated';
  orderOptions = MEMBER_ORDER_OPTIONS;
  // status contract per design_specs/loading-contract.md; albums$ seeds
  // null (not loaded) and emits real snapshots (possibly empty) after.
  status: 'loading' | 'error' | 'ready' = 'loading';
  skeletonIterations = [1, 2, 3, 4, 5, 6];
  user: User | null = null;

  private subscriptions: Subscription[] = [];

  constructor(
    private photoAlbumsService: PhotoAlbumsService,
    private photosService: PhotosService,
    private authService: AuthService,
    private router: Router,
    private analyticsService: AnalyticsService,
  ) {}

  ngOnInit(): void {
    this.loadData();

    this.analyticsService.logEvent('photo_album_view', {});
  }

  private loadData(): void {
    this.subscriptions.push(
      this.photoAlbumsService.error$.subscribe(hasError => {
        if (hasError) {
          this.status = 'error';
        }
      }),
      this.photoAlbumsService.albums$.subscribe(albums => {
        // null is the service's not-yet-loaded seed; only a real snapshot
        // (even an empty one) resolves the page. The error signal owns the
        // failure state, so ignore any value that follows it.
        if (albums === null || this.status === 'error') {
          return;
        }
        this.albums = albums;
        this.status = 'ready';
      }, () => this.status = 'error'),
    );

    this.subscriptions.push(
      this.photosService.nonMessagePhotos$.subscribe(photos => {
        this.photos = photos || [];
      }, () => {
        // Covers-only stream; a failure degrades cover art, and the page
        // state is owned by albums$.
      }),
    );

    this.subscriptions.push(
      this.authService.userObservable.subscribe((user: User) => {
        this.user = user;
      }),
    );
  }

  // Contributors reach /upload; admins curate at /admin/photo-albums instead.
  get showUploadCta(): boolean {
    return !!this.user && this.user.roles?.admin !== true;
  }

  onRetry(): void {
    this.status = 'loading';
    this.subscriptions.forEach(s => s.unsubscribe());
    this.subscriptions = [];
    this.photoAlbumsService.reload();
    this.loadData();
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(s => s.unsubscribe());
  }

  resolveCover(album: PhotoAlbum): string | null {
    if (album.coverPhotoId) {
      const cover = this.photos.find(p => p.id === album.coverPhotoId);
      if (cover?.thumbUrl || cover?.url) {
        return cover.thumbUrl || cover.url;
      }
    }
    const first = this.photos.find(p => p.albumId === album.id && (p.thumbUrl || p.url));
    return first?.thumbUrl || first?.url || null;
  }

  getPhotoCount(album: PhotoAlbum): number {
    return this.photos.filter(p => p.albumId === album.id).length;
  }

  getFilteredAlbums(): PhotoAlbum[] {
    const term = this.searchTerm.trim().toLowerCase();
    const result = this.albums.filter(album => {
      if (!term) {
        return true;
      }
      return album.title.toLowerCase().includes(term);
    });
    return sortAlbums(result, this.orderMode);
  }

  get orderLabel(): string {
    return albumOrderLabel(this.orderMode);
  }

  onOrderChange(mode: AlbumOrderMode): void {
    this.orderMode = mode;
  }

  onAlbumClick(album: PhotoAlbum): void {
    this.analyticsService.logEvent('photo_album_open', { albumId: album.id });
    this.router.navigate(['/photos', album.id]);
  }
}
