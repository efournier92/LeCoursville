import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { PhotoAlbum } from 'src/app/models/photo-album';
import { PhotoAlbumsService } from 'src/app/services/photo-albums.service';
import { PhotosService } from 'src/app/services/photos.service';
import { AuthService } from 'src/app/services/auth.service';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { User, isApprovedUser } from 'src/app/models/user';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { AlbumOrderMode, MEMBER_ORDER_OPTIONS, albumOrderLabel, sortAlbums } from 'src/app/services/album-order';

/** Grid photo shape: approved users get full Photo rows, pending users get the
 *  server's public rows tagged with their albumId for cover/count lookups. */
interface GridPhoto {
  id: string;
  url?: string;
  thumbUrl?: string;
  albumId?: string | null;
}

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
  photos: GridPhoto[] = [];
  searchTerm = '';
  orderMode: AlbumOrderMode = 'curated';
  orderOptions = MEMBER_ORDER_OPTIONS;
  // status contract per design_specs/loading-contract.md; albums$ seeds
  // null (not loaded) and emits real snapshots (possibly empty) after.
  status: 'loading' | 'error' | 'ready' = 'loading';
  skeletonIterations = [1, 2, 3, 4, 5, 6];
  user: User | null = null;

  private subscriptions: Subscription[] = [];
  private sourceSubscriptions: Subscription[] = [];
  private approved = false;
  private dataKey = '';
  private loadToken = 0;

  constructor(
    private photoAlbumsService: PhotoAlbumsService,
    private photosService: PhotosService,
    private authService: AuthService,
    private cloudFunctions: CloudFunctionsService,
    private router: Router,
    private analyticsService: AnalyticsService,
  ) {}

  ngOnInit(): void {
    this.subscriptions.push(
      this.authService.userObservable.subscribe((user: User) => {
        // The auth stream seeds with an empty object before the user record
        // resolves; only a real id tells us the approval state.
        if (!user?.id) {
          return;
        }
        this.user = user;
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

    this.analyticsService.logEvent('photo_album_view', {});
  }

  private startSource(): void {
    this.sourceSubscriptions.forEach(s => s.unsubscribe());
    this.sourceSubscriptions = [];
    this.status = 'loading';
    const token = ++this.loadToken;
    if (this.approved) {
      this.loadApprovedData();
    } else {
      this.loadPublishedData(token);
    }
  }

  private loadApprovedData(): void {
    this.sourceSubscriptions.push(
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

    this.sourceSubscriptions.push(
      this.photosService.nonMessagePhotos$.subscribe(photos => {
        this.photos = photos || [];
      }, () => {
        // Covers-only stream; a failure degrades cover art, and the page
        // state is owned by albums$.
      }),
    );
  }

  private loadPublishedData(token: number): void {
    this.cloudFunctions.getPublishedAlbums().then(result => {
      if (token !== this.loadToken) {
        return;
      }
      this.albums = result.albums.map(entry => entry.album);
      this.photos = result.albums.flatMap(entry =>
        entry.photos.map(photo => ({ ...photo, albumId: entry.album.id })),
      );
      this.status = 'ready';
    }).catch(() => {
      if (token === this.loadToken) {
        this.status = 'error';
      }
    });
  }

  // Contributors reach /upload; admins curate at /admin/photo-albums instead.
  get showUploadCta(): boolean {
    return !!this.user && this.user.roles?.admin !== true;
  }

  onRetry(): void {
    if (this.approved) {
      this.photoAlbumsService.reload();
    }
    this.startSource();
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(s => s.unsubscribe());
    this.sourceSubscriptions.forEach(s => s.unsubscribe());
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
