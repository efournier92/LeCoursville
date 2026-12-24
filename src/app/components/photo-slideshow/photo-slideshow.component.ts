import { Component, OnInit, OnDestroy, HostListener, ChangeDetectionStrategy, ViewChild, ElementRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest, Subscription } from 'rxjs';
import { take } from 'rxjs/operators';
import { PublicAlbumPhoto } from 'src/app/models/photo-album';
import { isApprovedUser } from 'src/app/models/user';
import { PhotoAlbumsService } from 'src/app/services/photo-albums.service';
import { PhotosService } from 'src/app/services/photos.service';
import { AuthService } from 'src/app/services/auth.service';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { sortPhotos } from 'src/app/services/photo-order';

const KEN_BURNS_CLASSES = ['kenburns-tl-br', 'kenburns-tr-bl', 'kenburns-bl-tr', 'kenburns-br-tl'];
const CHROME_IDLE_MS = 2500;

@Component({
    selector: 'app-photo-slideshow',
    templateUrl: './photo-slideshow.component.html',
    styleUrls: ['./photo-slideshow.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PhotoSlideshowComponent implements OnInit, OnDestroy {
  albumId = '';
  photos: PublicAlbumPhoto[] = [];
  playlist: PublicAlbumPhoto[] = [];
  orderMode: 'ordered' | 'shuffle' = 'ordered';
  currentIndex = 0;
  slideDurationMs = 8000;
  isPlaying = true;
  kenBurnsClass = '';
  status: 'loading' | 'error' | 'ready' = 'loading';
  // SSR-safe: document is absent on the server and requestFullscreen is absent
  // on unsupported browsers, where the fullscreen control degrades away.
  canFullscreen = typeof document !== 'undefined' && typeof document.documentElement?.requestFullscreen === 'function';
  isFullscreen = false;
  chromeVisible = true;
  shareCopied = false;
  @ViewChild('stage') private stage?: ElementRef<HTMLElement>;
  private photosViewed = 0;
  private authSub?: Subscription;
  private dataSub?: Subscription;
  private dataKey = '';
  private loadToken = 0;
  private approved = false;
  private intervalHandle: any = null;
  private chromeTimer: any = null;
  private shareTimer: any = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private photoAlbumsService: PhotoAlbumsService,
    private photosService: PhotosService,
    private authService: AuthService,
    private analyticsService: AnalyticsService,
  ) {}

  ngOnInit(): void {
    this.albumId = this.route.snapshot.paramMap.get('albumId') || '';
    const durationParam = this.route.snapshot.queryParamMap.get('duration');
    if (durationParam) {
      const seconds = Number(durationParam);
      if (seconds === 5 || seconds === 8 || seconds === 12 || seconds === 15) {
        this.slideDurationMs = seconds * 1000;
      }
    }

    this.authSub = combineLatest([
      this.authService.userObservable,
      this.authService.authResolved$,
    ]).subscribe(([user, resolved]: [any, boolean]) => {
      // authResolved$ flips true before the user record arrives on sign-in
      // restore, so only a genuinely signed-out boot may load without a user.
      if (!resolved || (!user?.id && !this.authService.isSignedOut())) {
        return;
      }
      const approved = !!user?.id && isApprovedUser(user);
      const key = `${user?.id ?? ''}|${approved}`;
      if (key === this.dataKey) {
        return;
      }
      this.dataKey = key;
      this.approved = approved;
      this.startSource();
    });
  }

  private startSource(): void {
    this.dataSub?.unsubscribe();
    this.dataSub = undefined;
    this.status = 'loading';
    const token = ++this.loadToken;
    if (this.approved) {
      this.loadApprovedPhotos(token);
    } else {
      this.loadPublicPhotos(token);
    }
  }

  private loadPublicPhotos(token: number): void {
    this.photoAlbumsService.getPublicAlbum(this.albumId).then(result => {
      if (token !== this.loadToken) {
        return;
      }
      this.applyPhotos(result.photos || []);
    }).catch(() => {
      if (token !== this.loadToken) {
        return;
      }
      this.clearInterval();
      this.status = 'error';
    });
  }

  private loadApprovedPhotos(token: number): void {
    this.dataSub = combineLatest([
      this.photoAlbumsService.getAlbum(this.albumId).pipe(take(1)),
      this.photosService.getPhotosByAlbum(this.albumId).pipe(take(1)),
    ]).subscribe({
      next: ([album, photos]) => {
        if (token !== this.loadToken) {
          return;
        }
        if (!album) {
          this.clearInterval();
          this.status = 'error';
          return;
        }
        const mapped: PublicAlbumPhoto[] = sortPhotos(photos || [])
          .filter(photo => !!photo?.url)
          .map(photo => ({
            id: photo.id,
            url: photo.url,
            info: photo.info || '',
            thumbUrl: photo.thumbUrl || undefined,
          }));
        this.applyPhotos(mapped);
      },
      error: () => {
        if (token !== this.loadToken) {
          return;
        }
        this.clearInterval();
        this.status = 'error';
      },
    });
  }

  private applyPhotos(photos: PublicAlbumPhoto[]): void {
    this.photos = photos;
    this.status = 'ready';
    this.restart();
    this.analyticsService.logEvent('photo_slideshow_start', {
      albumId: this.albumId,
      durationMs: this.slideDurationMs,
      photoCount: this.playlist.length,
    });
  }

  onRetry(): void {
    this.startSource();
  }

  ngOnDestroy(): void {
    this.authSub?.unsubscribe();
    this.dataSub?.unsubscribe();
    this.loadToken += 1;
    this.clearInterval();
    this.clearChromeTimer();
    if (this.shareTimer) {
      clearTimeout(this.shareTimer);
    }
  }

  async copyShareLink(): Promise<void> {
    const value = `${location.origin}/photos/${this.albumId}/slideshow`;
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      copied = this.copyWithFallback(value);
    }
    if (!copied) {
      return;
    }
    this.analyticsService.logEvent('photo_slideshow_share_link_copy', {
      albumId: this.albumId,
      value,
    });
    this.shareCopied = true;
    if (this.shareTimer) {
      clearTimeout(this.shareTimer);
    }
    this.shareTimer = setTimeout(() => {
      this.shareCopied = false;
      this.shareTimer = null;
    }, 2000);
  }

  private copyWithFallback(text: string): boolean {
    // minimalist: duplicates admin-calendars' private fallback, upgrade by extracting a shared clipboard util.
    const textarea = document.createElement('textarea');
    let copied = false;
    try {
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      copied = document.execCommand('copy');
    } finally {
      textarea.remove();
    }
    return copied;
  }

  async enterFullscreen(): Promise<void> {
    const el = this.stage?.nativeElement;
    if (!this.canFullscreen || !el?.requestFullscreen) {
      return;
    }
    try {
      await el.requestFullscreen();
    } catch {
      // Denied or unsupported at runtime: keep the normal in-page chrome.
      this.canFullscreen = false;
      this.isFullscreen = false;
      this.chromeVisible = true;
    }
  }

  exitFullscreen(): void {
    if (typeof document === 'undefined' || !document.fullscreenElement || !document.exitFullscreen) {
      return;
    }
    document.exitFullscreen().catch(() => {});
  }

  onMouseMove(): void {
    if (!this.isFullscreen) {
      return;
    }
    this.chromeVisible = true;
    this.scheduleChromeHide();
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.isFullscreen = !!document.fullscreenElement;
    this.chromeVisible = !this.isFullscreen;
    if (this.isFullscreen) {
      this.scheduleChromeHide();
    } else {
      this.clearChromeTimer();
    }
  }

  private scheduleChromeHide(): void {
    this.clearChromeTimer();
    this.chromeTimer = setTimeout(() => {
      this.chromeVisible = false;
    }, CHROME_IDLE_MS);
  }

  private clearChromeTimer(): void {
    if (this.chromeTimer) {
      clearTimeout(this.chromeTimer);
      this.chromeTimer = null;
    }
  }

  currentPhoto(): PublicAlbumPhoto | null {
    if (!this.playlist.length) {
      return null;
    }
    return this.playlist[this.currentIndex % this.playlist.length];
  }

  private restart(): void {
    this.playlist = this.orderMode === 'shuffle' ? this.shuffle([...this.photos]) : [...this.photos];
    this.currentIndex = 0;
    this.isPlaying = true;
    this.photosViewed = 0;
    this.applyKenBurns();
    this.startInterval();
  }

  private shuffle(arr: PublicAlbumPhoto[]): PublicAlbumPhoto[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  private pickNext(): void {
    if (!this.playlist.length) {
      return;
    }
    this.currentIndex = (this.currentIndex + 1) % this.playlist.length;
    this.photosViewed += 1;
    this.applyKenBurns();
    this.startInterval();
  }

  private applyKenBurns(): void {
    // Changing animation-name is what restarts the CSS animation on the same
    // <img> element, so avoid picking the same direction twice in a row.
    let idx: number;
    do {
      idx = Math.floor(Math.random() * KEN_BURNS_CLASSES.length);
    } while (KEN_BURNS_CLASSES[idx] === this.kenBurnsClass && KEN_BURNS_CLASSES.length > 1);
    this.kenBurnsClass = KEN_BURNS_CLASSES[idx];
  }

  private startInterval(): void {
    this.clearInterval();
    if (!this.isPlaying) {
      return;
    }
    this.intervalHandle = setTimeout(() => this.pickNext(), this.slideDurationMs);
  }

  private clearInterval(): void {
    if (this.intervalHandle) {
      clearTimeout(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  togglePlay(): void {
    this.isPlaying = !this.isPlaying;
    if (this.isPlaying) {
      this.startInterval();
    } else {
      this.clearInterval();
    }
  }

  toggleOrderMode(): void {
    this.orderMode = this.orderMode === 'shuffle' ? 'ordered' : 'shuffle';
    this.analyticsService.logEvent('photo_slideshow_order_mode', {
      albumId: this.albumId,
      mode: this.orderMode,
    });
    this.restart();
  }

  next(): void {
    this.pickNext();
  }

  prev(): void {
    if (!this.playlist.length) {
      return;
    }
    this.currentIndex = (this.currentIndex - 1 + this.playlist.length) % this.playlist.length;
    this.photosViewed += 1;
    this.applyKenBurns();
    this.startInterval();
  }

  exit(): void {
    this.analyticsService.logEvent('photo_slideshow_exit', {
      albumId: this.albumId,
      photosViewed: this.photosViewed,
    });
    this.router.navigate(['/photos', this.albumId]);
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.isFullscreen || (typeof document !== 'undefined' && document.fullscreenElement)) {
        this.exitFullscreen();
      } else {
        this.exit();
      }
    } else if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      this.togglePlay();
    } else if (event.key === 'ArrowRight') {
      this.next();
    } else if (event.key === 'ArrowLeft') {
      this.prev();
    }
  }
}
