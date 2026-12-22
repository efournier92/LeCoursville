import { Component, OnInit, OnDestroy, AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { Photo } from 'src/app/models/photo';
import { PhotoAlbum } from 'src/app/models/photo-album';
import { PhotoAlbumsService } from 'src/app/services/photo-albums.service';
import { PhotosService } from 'src/app/services/photos.service';
import { AuthService } from 'src/app/services/auth.service';
import { isApprovedUser } from 'src/app/models/user';
import { sortPhotos } from 'src/app/services/photo-order';
import { PhotoswipeService } from 'src/app/services/photoswipe.service';
import { AnalyticsService } from 'src/app/services/analytics.service';

/**
 * User-facing album detail at /photos/:albumId. View-only: photo curation
 * (edit metadata, set cover, delete, add photos) happens on the admin side
 * at /admin/photo-albums.
 */
@Component({
    selector: 'app-photo-album-detail',
    templateUrl: './photo-album-detail.component.html',
    styleUrls: ['./photo-album-detail.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PhotoAlbumDetailComponent implements OnInit, OnDestroy, AfterViewInit {
  albumId = '';
  album: PhotoAlbum | null = null;
  photos: Photo[] = [];
  searchTerm = '';
  status: 'loading' | 'error' | 'ready' = 'loading';
  skeletonIterations = [1, 2, 3, 4, 5, 6];
  photoDimensions: { [id: string]: { width: number; height: number } } = {};

  private openedFromQuery = false;
  private lightboxOpened = false;
  private subscriptions: Subscription[] = [];
  private dataSubscriptions: Subscription[] = [];
  private approved = false;
  private dataKey = '';
  private loadToken = 0;
  private openRequestId = 0;
  private destroyed = false;
  private pendingMeasurements = new Map<string, Promise<{ width: number; height: number }>>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private photoAlbumsService: PhotoAlbumsService,
    private photosService: PhotosService,
    private authService: AuthService,
    private photoswipeService: PhotoswipeService,
    private analyticsService: AnalyticsService,
    private changeDetector: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.albumId = this.route.snapshot.paramMap.get('albumId') || '';
    this.subscriptions.push(
      this.authService.userObservable.subscribe((user: any) => {
        if (!user?.id) {
          return;
        }
        const approved = isApprovedUser(user);
        const key = `${user.id}|${approved}`;
        if (key === this.dataKey) {
          return;
        }
        this.dataKey = key;
        this.approved = approved;
        this.startSource();
      }),
    );
  }

  private startSource(): void {
    this.dataSubscriptions.forEach(s => s.unsubscribe());
    this.dataSubscriptions = [];
    this.status = 'loading';
    const token = ++this.loadToken;
    if (this.approved) {
      this.subscribeToApprovedData();
    } else {
      this.loadPublicData(token);
    }
  }

  private subscribeToApprovedData(): void {
    this.dataSubscriptions.push(
      this.photoAlbumsService.getAlbum(this.albumId).subscribe(album => {
        this.album = album;
      }, () => this.onLoadError()),
    );

    this.dataSubscriptions.push(
      this.photosService.getPhotosByAlbum(this.albumId).subscribe(photos => {
        this.photos = photos || [];
        if (this.status === 'loading') {
          this.status = 'ready';
        }
        // Children are only in the DOM after this change detection pass, so
        // (re)build the lightbox once the gallery markup exists.
        setTimeout(() => this.syncGallery(), 0);
        const targetId = this.route.snapshot.queryParamMap.get('photo');
        if (targetId && !this.openedFromQuery) {
          this.openedFromQuery = true;
          setTimeout(() => this.openPhotoSwipe(targetId), 0);
        }
      }, () => this.onLoadError()),
    );
  }

  private loadPublicData(token: number): void {
    this.photoAlbumsService.getPublicAlbum(this.albumId).then(result => {
      if (token !== this.loadToken) {
        return;
      }
      this.album = result.album;
      // Public photos only carry id/url/info/thumbUrl; fill the rest of the
      // Photo shape so the grid and lightbox keep working.
      this.photos = result.photos.map(photo => Object.assign(new Photo(), {
        id: photo.id,
        url: photo.url,
        info: photo.info,
        thumbUrl: photo.thumbUrl,
      }));
      this.status = 'ready';
      setTimeout(() => this.syncGallery(), 0);
    }).catch(() => {
      // A missing or non-public album resolves to the existing error state.
      if (token === this.loadToken) {
        this.onLoadError();
      }
    });
  }

  private onLoadError(): void {
    // Whichever stream errors first wins; later emits must not clear it.
    if (this.status === 'loading') {
      this.status = 'error';
    }
  }

  onRetry(): void {
    this.startSource();
  }

  ngAfterViewInit(): void {
    this.syncGallery();
  }

  // PhotoSwipe crops a slide when it is told a square size; feed it the real
  // pixel dimensions measured from the image instead of a fixed 1600x1600.
  onPhotoImageLoad(photo: Photo, event: Event): void {
    const img = event.target as HTMLImageElement;
    if (!img.naturalWidth || !img.naturalHeight) {
      return;
    }
    this.photoDimensions[photo.id] = {
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
    if (
      !this.lightboxOpened &&
      Object.keys(this.photoDimensions).length === this.photos.length
    ) {
      this.syncGallery();
    }
  }

  private syncGallery(): void {
    if (this.photos.length) {
      this.photoswipeService.initForGallery('#gallery-' + this.albumId);
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.openRequestId += 1;
    this.subscriptions.forEach(s => s.unsubscribe());
    this.dataSubscriptions.forEach(s => s.unsubscribe());
    this.photoswipeService.destroy();
  }

  getFilteredPhotos(): Photo[] {
    const term = this.searchTerm.trim().toLowerCase();
    const result = this.photos.filter(photo => {
      if (!term) {
        return true;
      }
      const haystack = `${photo.info || ''} ${photo.location || ''} ${photo.year || ''} ${photo.takenBy || ''}`.toLowerCase();
      return haystack.includes(term);
    });
    return sortPhotos(result);
  }

  orderedPhotos(): Photo[] {
    return sortPhotos(this.photos);
  }

  hasMetadata(photo: Photo): boolean {
    return !!(photo.info || photo.takenBy || photo.location || photo.year);
  }

  private measurePhoto(photo: Photo): Promise<{ width: number; height: number }> {
    const known = this.photoDimensions[photo.id];
    if (known) {
      return Promise.resolve(known);
    }
    let pending = this.pendingMeasurements.get(photo.id);
    if (!pending) {
      pending = new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          if (!img.naturalWidth || !img.naturalHeight) {
            reject(new Error('photo dimensions unavailable'));
            return;
          }
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = () => reject(new Error('photo failed to load'));
        img.src = photo.url;
      }).then(
        dims => {
          this.photoDimensions[photo.id] = dims;
          this.pendingMeasurements.delete(photo.id);
          return dims;
        },
        err => {
          this.pendingMeasurements.delete(photo.id);
          throw err;
        },
      );
      this.pendingMeasurements.set(photo.id, pending);
    }
    return pending;
  }

  openPhotoSwipe(photoId: string): void {
    const ordered = this.orderedPhotos();
    const idx = ordered.findIndex(p => p.id === photoId);
    if (idx < 0) {
      return;
    }
    const requestId = ++this.openRequestId;
    const open = () => {
      if (this.destroyed || requestId !== this.openRequestId) {
        return;
      }
      this.lightboxOpened = true;
      this.photoswipeService.openAtIndex(idx);
      this.analyticsService.logEvent('photo_view', {
        albumId: this.albumId,
        photoId,
        index: idx,
      });
    };
    if (this.photoDimensions[photoId]) {
      open();
      return;
    }
    this.measurePhoto(ordered[idx]).then(() => {
      if (this.destroyed || requestId !== this.openRequestId) {
        return;
      }
      this.changeDetector.detectChanges();
      this.syncGallery();
      open();
    }).catch(() => {});
  }

  onPhotoClick(photo: Photo): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { photo: photo.id },
      queryParamsHandling: 'merge',
    });
    this.openPhotoSwipe(photo.id);
  }

  onStartSlideshow(): void {
    this.router.navigate(['/photos', this.albumId, 'slideshow']);
  }
}
