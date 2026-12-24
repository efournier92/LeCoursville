import { Component, ElementRef, EventEmitter, Input, OnInit, ChangeDetectionStrategy, Output, ViewChild } from '@angular/core';
import { ActivatedRoute, Params } from '@angular/router';
import { Subject } from 'rxjs';
import { MediaConstants } from 'src/app/constants/media-constants';
import { AudioQueueItem, AudioTrackChange } from 'src/app/models/media/audio-queue-item';
import { UploadableMedia } from 'src/app/models/media/media';
import { buildSongRows, sortSongRows, toQueueItems } from 'src/app/components/audio-songs/audio-song-rows';
import { User } from 'src/app/models/user';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { AuthService } from 'src/app/services/auth.service';
import { MediaService } from 'src/app/services/media.service';
import { RoutingService } from 'src/app/services/routing.service';
import { Clipboard } from '@angular/cdk/clipboard';
import { PromptModalService } from 'src/app/services/prompt-modal.service';
import { isExternalDriveUrl as isGoogleDriveUrl } from './video-source';

@Component({
    selector: 'app-media-explorer',
    templateUrl: './media-explorer.component.html',
    styleUrls: ['./media-explorer.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class MediaExplorerComponent implements OnInit {
  @Input() mediaTypesToShow: string;
  @Input() title = 'Media';
  @Input() audioViewMode: 'albums' | 'songs' = 'albums';
  @Output() audioViewModeChange = new EventEmitter<'albums' | 'songs'>();

  @ViewChild('nativeVideoPlayer') nativeVideoPlayer?: ElementRef<HTMLVideoElement>;
  @ViewChild('playerContainer') playerContainer?: ElementRef<HTMLElement>;

  user: User;
  // allMedia: UploadableMedia[] = [];
  loadedMedia: UploadableMedia[];
  selectedMedia: UploadableMedia;
  eventsSubject: Subject<UploadableMedia> = new Subject<UploadableMedia>();
  isLoading: boolean;
  searchQuery = '';
  audioStartTrackId: string | null = null;
  audioQueue: AudioQueueItem[] = [];
  audioVisibleQueue: AudioQueueItem[] = [];
  audioCurrentTrackId: string | null = null;
  audioUnavailable = false;
  videoErrorMessage = '';

  private latestMediaList: UploadableMedia[] | undefined;
  private handledQueryId: string | null = null;

  constructor(
    private authService: AuthService,
    private mediaService: MediaService,
    private analyticsService: AnalyticsService,
    private routingService: RoutingService,
    private activatedRoute: ActivatedRoute,
    private clipboard: Clipboard,
    private promptModal: PromptModalService,
  ) {}

  // LIFECYCLE HOOKS

  ngOnInit(): void {
    this.selectedMedia = undefined;
    // this.allMedia = [];

    // Query-param routing must not wait for the media read: a signed-out
    // visitor with no id has to reach sign-in even if the data stream is slow
    // or denied.
    this.getQueryParams();
    this.subscribeToUserObservable();

    // this.mediaService.getMedia().valueChanges().subscribe(
    this.mediaService.mediaObservable.subscribe(
      (mediaList) => {
        this.latestMediaList = mediaList;
        this.loadMediaByQueryId(this.activatedRoute.snapshot.queryParams.id);
      },
      // Page-level error UI lives in app-media-list, which subscribes to
      // this same stream; nothing in this template renders off its data.
      () => {},
    );

    this.analyticsService.logEvent('component_load_media_explorer', {});
  }

  sortMediaByDate(mediaList: UploadableMedia[]): UploadableMedia[] {
    throw new Error('Method not implemented.');
  }

  // SUBSCRIPTIONS

  private subscribeToUserObservable(): void {
    this.authService.userObservable.subscribe(
      (user: User) => (this.user = user),
      // minimalist: user only feeds analytics ids and the list gate here;
      // no loading UI keyed off it to recover.
      () => {},
    );
  }

  // PUBLIC

  onSearchQueryChange(query: string): void {
    this.searchQuery = query;
    this.analyticsService.logEvent('media_list_search', {
      query,
      userId: this.user?.id,
    });
  }

  onMediaSelect(media: UploadableMedia): void {
    this.clearSongsPlayback();
    this.handledQueryId = null;
    this.selectMedia(media);
  }

  isSongsSurface(): boolean {
    return this.audioQueue.length > 0 || this.audioUnavailable;
  }

  onAudioSongSelect(selection: {
    album: UploadableMedia;
    track: UploadableMedia;
    queue: AudioQueueItem[];
  }): void {
    const track = selection?.track ?? null;
    const album = selection?.album ?? null;
    this.resetSelectedMedia();
    this.audioUnavailable = false;
    this.audioQueue = selection?.queue ?? [];
    this.audioStartTrackId = this.audioCurrentTrackId = track?.id ?? null;
    if (this.authService.isUserSignedIn()) {
      this.routingService.clearQueryParams();
    }
    this.scrollToTop();
    const item = this.audioQueue.find((q) => q.track?.id === track?.id);
    this.analyticsService.logEvent('audio_song_select', {
      id: track?.id,
      title: item?.title ?? track?.title ?? '',
      albumId: album?.id,
      albumTitle: item?.albumTitle ?? album?.title,
      year: item?.year,
      queueLength: this.audioQueue.length,
      source: 'table',
      userId: this.user?.id,
    });
  }

  onAudioSongsVisibleChange(queue: AudioQueueItem[] = []): void {
    this.audioVisibleQueue = queue ?? [];
  }

  onPlayFilteredSongs(): void {
    if (!this.audioVisibleQueue.length) {
      return;
    }
    const queue = this.audioVisibleQueue.slice();
    const first = queue[0];
    this.resetSelectedMedia();
    this.audioUnavailable = false;
    this.audioQueue = queue;
    this.audioStartTrackId = this.audioCurrentTrackId = first.track?.id ?? null;
    if (this.authService.isUserSignedIn()) {
      this.routingService.clearQueryParams();
    }
    this.scrollToTop();
    this.analyticsService.logEvent('audio_song_select', {
      id: first.track?.id,
      title: first.title ?? '',
      albumId: first.album?.id,
      albumTitle: first.albumTitle ?? first.album?.title,
      year: first.year,
      queueLength: queue.length,
      source: 'filter',
      userId: this.user?.id,
    });
  }

  onAudioTrackChange(change: AudioTrackChange): void {
    const fromId = this.audioCurrentTrackId;
    this.audioCurrentTrackId = change.item.track.id;
    this.analyticsService.logEvent('audio_song_advance', {
      id: change.item.track.id,
      albumId: change.item.album.id,
      fromId,
      reason: change.reason,
      userId: this.user?.id,
    });
  }

  onAudioSongsDownload(item: AudioQueueItem): void {
    const url = item?.track?.urls?.download;
    this.analyticsService.logEvent('audio_song_download', {
      id: item?.track?.id,
      title: item?.title,
      albumId: item?.album?.id,
      type: 'audio-track',
      userId: this.user?.id,
    });
    if (url) {
      window.location.href = url;
    }
  }

  onAudioSongsShare(item: AudioQueueItem): void {
    const link = `${location.origin}${location.pathname}?id=${item?.track?.id}`;
    this.clipboard.copy(link);
    this.analyticsService.logEvent('audio_song_shareable_link_copy', {
      id: item?.track?.id,
      title: item?.title,
      albumId: item?.album?.id,
      type: 'audio-track',
      value: link,
      userId: this.user?.id,
    });
    this.promptModal.openDialog(
      'Thanks for Sharing!',
      'A shareable link has been copied to your clipboard',
      [
        {
          label: 'Continue',
          color: 'primary',
          isConfirmAction: true,
        },
      ],
    );
  }

  private selectMedia(media: UploadableMedia): void {
    this.isLoading = true;
    const reselectingSameMedia = !!media?.id && media.id === this.selectedMedia?.id;
    this.resetSelectedMedia();

    if (this.shouldSetCurrentMedia(media)) {
      this.setCurrentMedia(media);
      if (reselectingSameMedia) {
        this.reloadNativeVideo();
      }
      // 0ms lets the @if render the <video> before scroll and play run.
      this.revealVideoOnMobile();
    }

    this.scrollToTop();

    this.analyticsService.logEvent('media_select', {
      id: this.selectedMedia?.id,
      title: this.selectedMedia?.title,
      type: this.selectedMedia.type,
      userId: this.user?.id,
    });
  }

  // The breadcrumb clears the open item and returns to the list, labelled with
  // the collection ("All Video") rather than a separate route.
  get backLabel(): string {
    if (this.mediaTypesToShow === MediaConstants.AUDIO_ALBUM.id) {
      return this.audioViewMode === 'songs' ||
        this.audioQueue.length > 0 ||
        this.audioUnavailable
        ? 'All Songs'
        : 'All Audio';
    }
    if (this.mediaTypesToShow === MediaConstants.VIDEO.id) {
      return 'All Video';
    }
    return 'All Media';
  }

  resetSelection(): void {
    this.clearSongsPlayback();
    this.handledQueryId = null;
    this.resetSelectedMedia();
    this.routingService.clearQueryParams();
    this.scrollToTop();
  }

  getShareableLink(): string {
    return `${location.origin}${location.pathname}?id=${this.selectedMedia?.id}`;
  }

  onGetShareableLink(): void {
    const link = this.getShareableLink();
    this.clipboard.copy(link);
    this.analyticsService.logEvent('media_shareable_link_copy', {
      id: this.selectedMedia?.id,
      type: this.selectedMedia?.type,
      value: link,
      title: this.selectedMedia?.title,
      userId: this.user?.id,
    });

    this.promptModal.openDialog(
      'Thanks for Sharing!',
      'A shareable link has been copied to your clipboard',
      [
        {
          label: 'Continue',
          color: 'primary',
          isConfirmAction: true,
        },
      ],
    );
  }

  onVideoError(event: Event): void {
    const code = (event.target as HTMLVideoElement).error?.code;
    this.videoErrorMessage =
      code === 1 // MEDIA_ERR_ABORTED
        ? 'This video could not be played because playback was aborted.'
        : code === 2 // MEDIA_ERR_NETWORK
          ? 'This video could not be played because the network failed while loading it.'
          : code === 3 // MEDIA_ERR_DECODE
            ? 'This video could not be played because its data could not be decoded.'
            : code === 4 // MEDIA_ERR_SRC_NOT_SUPPORTED
              ? 'This video could not be played. Its format may not be supported.'
              : 'This video could not be played.';
  }

  downloadSelectedMedia(): void {
    this.analyticsService.logEvent('media_download', {
      id: this.selectedMedia?.id,
      title: this.selectedMedia?.title,
      type: this.selectedMedia.type,
      userId: this.user?.id,
    });

    window.location.href = this.selectedMedia?.urls?.download;
  }

  navigateToSignIn() {
    this.analyticsService.logEvent('media_sign_in_to_see_more', {
      title: this.selectedMedia?.title,
      id: this.selectedMedia?.id,
      type: this.selectedMedia.type,
      userId: this.user?.id,
    });
    this.routingService.NavigateToSignIn();
  }

  // MEDIA CHECKS

  hasSelectedMedia(): boolean {
    return !!this.selectedMedia?.id;
  }

  shouldShowShareableLinkButton() {
    return this.hasSelectedMedia();
  }

  shouldShowDownloadButton() {
    return (
      this.hasSelectedMedia() &&
      (this.isMediaDowloadLinkAZip(this.selectedMedia) ||
        (this.isVideo(this.selectedMedia) && !!this.selectedMedia.urls?.download))
    );
  }

  shouldDisplayMediaList(): boolean {
    return !!this.user?.id;
  }

  /** Stored durations are zero-padded (`00:30`); the meta line reads `0:30`. */
  formatDuration(duration: string): string {
    const match = duration?.trim().match(/^(\d+):(\d{2})$/);
    return match ? `${Number(match[1])}:${match[2]}` : duration;
  }

  isVideo(selectedMedia: UploadableMedia): boolean {
    return selectedMedia?.type === MediaConstants.VIDEO.id;
  }

  isExternalDriveUrl(selectedMedia: UploadableMedia): boolean {
    return isGoogleDriveUrl(selectedMedia?.urls?.download);
  }

  isDocument(selectedMedia: UploadableMedia): boolean {
    return selectedMedia?.type === MediaConstants.DOC.id;
  }

  isPhotoAlbum(selectedMedia: UploadableMedia): boolean {
    return selectedMedia?.type === MediaConstants.PHOTO_ALBUM.id;
  }

  isAudioAlbum(selectedMedia: UploadableMedia): boolean {
    return (
      !this.isLoading && selectedMedia?.type === MediaConstants.AUDIO_ALBUM.id
    );
  }

  // HELPERS

  private isMediaDowloadLinkAZip(media: UploadableMedia): boolean {
    return media?.urls?.download?.includes('.zip');
  }

  private clearSongsPlayback(): void {
    this.audioQueue = [];
    this.audioStartTrackId = null;
    this.audioCurrentTrackId = null;
    this.audioUnavailable = false;
  }

  private resetSelectedMedia(): void {
    this.selectedMedia = null;
    this.videoErrorMessage = '';
  }

  private scrollToTop(): void {
    // The app shell owns the scroll container, not the window.
    const container = document.querySelector('.app-container') as HTMLElement | null;
    if (container) {
      container.scrollTop = 0;
      return;
    }
    window.scroll(0, 0);
  }

  private shouldSetCurrentMedia(media: UploadableMedia) {
    return media?.urls?.download && media?.type;
  }

  private setCurrentMedia(media: UploadableMedia) {
    this.selectedMedia = media;
    this.waitToDisplaySelectedMedia();
    this.emitEventToChild(media);
    if (this.authService.isUserSignedIn()) {
      this.routingService.clearQueryParams();
    }
    this.analyticsService.logEvent('media_explorer_select', {
      title: this.selectedMedia?.title,
      id: this.selectedMedia?.id,
      type: this.selectedMedia.type,
      userId: this.user?.id,
    });
  }

  // Unfornate means to prevent audio-player bug when switching between playlists
  private waitToDisplaySelectedMedia() {
    // this.isLoading = false;
    setTimeout(() => {
      this.isLoading = false;
    }, 1);
  }

  private emitEventToChild(media: UploadableMedia) {
    this.eventsSubject.next(media);
  }

  // A reselected video keeps the same [src], so the browser never retries and
  // no fresh error event fires; load() forces a new attempt.
  private reloadNativeVideo(): void {
    setTimeout(() => {
      this.nativeVideoPlayer?.nativeElement.load();
      this.maybeAutoplayVideo();
    });
  }

  private maybeAutoplayVideo(): void {
    const el = this.nativeVideoPlayer?.nativeElement;
    if (!el || !this.selectedMedia || !this.isVideo(this.selectedMedia)) return;
    el.muted = true;
    const playback = el.play?.();
    playback?.catch(() => {});
  }

  // On phones the player sits above the library list, so a tap far down the
  // list needs to bring the chosen video back into view before it plays.
  private revealVideoOnMobile(): void {
    setTimeout(() => {
      if (this.isMobileViewport()) {
        this.playerContainer?.nativeElement?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
      this.maybeAutoplayVideo();
    });
  }

  private isMobileViewport(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 991.98px)').matches
    );
  }

  private getQueryParams() {
    this.activatedRoute.queryParams.subscribe((params) => {
      this.getMediaIdFromQueryParams(params);
    }, () => {});
  }

  private getMediaIdFromQueryParams(params) {
    const idFromParams = params.id;
    if (!idFromParams && !this.authService.isUserSignedIn()) {
      this.routingService.NavigateToSignIn();
    }
    if (idFromParams) {
      this.loadMediaByQueryId(idFromParams);
    }
  }

  private loadMediaByQueryId(id: string) {
    if (!id || this.latestMediaList === undefined || this.handledQueryId === id) {
      return;
    }

    const media = this.mediaService.getMediaById(id);
    const isAudioExplorer =
      this.mediaTypesToShow === MediaConstants.AUDIO_ALBUM.id;
    const isAudioTrack = media?.type === MediaConstants.AUDIO_TRACK.id;

    if (media?.id === id && !(isAudioExplorer && isAudioTrack)) {
      this.handledQueryId = id;
      this.clearSongsPlayback();
      this.selectedMedia = media;
      this.videoErrorMessage = '';
      this.revealVideoOnMobile();
      this.analyticsService.logEvent('media_explorer_load_by_query_param', {
        id: this.selectedMedia?.id,
        type: this.selectedMedia.type,
        title: this.selectedMedia?.title,
        userId: this.user?.id,
      });
      if (this.authService.isUserSignedIn()) {
        this.routingService.clearQueryParams();
      }
      return;
    }

    if (!isAudioExplorer) {
      return;
    }

    this.handledQueryId = id;
    const rows = buildSongRows(this.latestMediaList);
    const row = rows.find((candidate) => candidate.track.id === id);

    if (!row) {
      this.audioUnavailable = true;
      this.resetSelectedMedia();
      this.audioQueue = [];
      this.audioStartTrackId = null;
      this.audioCurrentTrackId = null;
      if (this.audioViewMode !== 'songs') {
        this.audioViewModeChange.emit('songs');
      }
      if (this.authService.isUserSignedIn()) {
        this.routingService.clearQueryParams();
      }
      this.scrollToTop();
      return;
    }

    this.audioUnavailable = false;
    this.resetSelectedMedia();
    this.audioQueue = toQueueItems(sortSongRows(rows, 'title', 'asc'));
    this.audioStartTrackId = id;
    this.audioCurrentTrackId = id;
    if (this.audioViewMode !== 'songs') {
      this.audioViewModeChange.emit('songs');
    }
    if (this.authService.isUserSignedIn()) {
      this.routingService.clearQueryParams();
    }
    this.scrollToTop();
    this.analyticsService.logEvent('media_explorer_load_by_query_param', {
      id: row.track.id,
      type: row.track.type,
      title: row.title,
      userId: this.user?.id,
    });
    this.analyticsService.logEvent('audio_song_select', {
      id: row.track.id,
      title: row.title,
      albumId: row.album.id,
      albumTitle: row.albumTitle,
      year: row.year,
      queueLength: this.audioQueue.length,
      source: 'link',
      userId: this.user?.id,
    });
  }
}
