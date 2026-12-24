import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import {
  AudioQueueItem,
  AudioTrackChange,
} from 'src/app/models/media/audio-queue-item';
import { UploadableMedia } from 'src/app/models/media/media';
import { MediaService } from 'src/app/services/media.service';
import { buildAlbumQueueItems } from 'src/app/components/audio-songs/audio-song-rows';

/**
 * Shared queue-driven audio player: albums derive their queue from the album
 * listing, the songs view supplies its frozen filtered/sorted queue.
 */
@Component({
  selector: 'app-audio-player',
  templateUrl: './audio-player.component.html',
  styleUrls: ['./audio-player.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AudioPlayerComponent
  implements OnChanges, AfterViewInit, OnDestroy
{
  @Input() album: UploadableMedia | null = null;
  @Input() queue: AudioQueueItem[] = [];
  @Input() startTrackId: string | null = null;
  @Output() trackChange = new EventEmitter<AudioTrackChange>();
  @Output() downloadTrack = new EventEmitter<AudioQueueItem>();
  @Output() shareTrack = new EventEmitter<AudioQueueItem>();

  @ViewChild('mediaElement', { static: false })
  mediaElement?: ElementRef<HTMLAudioElement>;

  items: AudioQueueItem[] = [];
  currentIndex = 0;
  isPlaying = false;
  elapsed = 0;
  duration = 0;
  volume = 1;
  muted = false;
  playError = '';

  private playToken = 0;
  private sourceUrl = '';
  private initialized = false;
  private viewReady = false;

  constructor(
    private mediaService: MediaService,
    private cdr: ChangeDetectorRef,
  ) {}

  get currentItem(): AudioQueueItem | null {
    return this.items?.[this.currentIndex] ?? null;
  }

  get currentTrack(): UploadableMedia | null {
    return this.currentItem?.track ?? null;
  }

  get displayTitle(): string {
    return this.currentItem?.title || 'Untitled track';
  }

  get metaText(): string {
    const item = this.currentItem;
    if (!item) {
      return '';
    }
    const artist = item.track?.artist || item.album?.artist || '';
    return [artist, item.albumTitle, item.year].filter(Boolean).join(' · ');
  }

  get coverUrl(): string {
    const icon = this.currentItem?.album?.urls?.icon;
    return typeof icon === 'string' && icon.length > 0 ? icon : '';
  }

  get albumTitleText(): string {
    return this.currentItem?.albumTitle || this.currentItem?.album?.title || '';
  }

  get albumArtistText(): string {
    return this.currentItem?.album?.artist || '';
  }

  get seekMax(): number {
    return Number.isFinite(this.duration) && this.duration > 0
      ? this.duration
      : 0;
  }

  get hasDownloadUrl(): boolean {
    const url = this.currentItem?.track?.urls?.download;
    return typeof url === 'string' && url.length > 0;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['queue'] || changes['album'] || changes['startTrackId']) {
      this.items = this.resolveItems();
      this.onInputChange();
    }
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.currentIndex = this.resolveIndex();
    if (!this.currentItem) {
      return;
    }
    this.resetTransport();
    this.applyTrackSource();
    this.initialized = true;
    this.cdr.detectChanges();
  }

  ngOnDestroy(): void {
    this.playToken++;
    const audio = this.mediaElement?.nativeElement;
    if (!audio) {
      return;
    }
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    this.sourceUrl = '';
  }

  itemArtist(item: AudioQueueItem): string {
    return item?.track?.artist || item?.album?.artist || '';
  }

  selectTrack(index: number): void {
    this.selectIndex(index, 'select');
  }

  togglePlay(): void {
    const audio = this.mediaElement?.nativeElement;
    const url = this.currentItem?.track?.urls?.download;
    if (!audio || !url) {
      return;
    }
    if (this.isPlaying) {
      this.pausePlayback(audio);
      return;
    }
    this.playError = '';
    if (this.sourceUrl !== url || !audio.getAttribute('src')) {
      audio.src = url;
      this.sourceUrl = url;
      audio.load();
    }
    this.startPlayback(audio);
  }

  previous(): void {
    if (this.currentIndex <= 0) {
      return;
    }
    this.selectIndex(this.currentIndex - 1, 'previous');
  }

  next(): void {
    if (this.currentIndex >= this.items.length - 1) {
      return;
    }
    this.selectIndex(this.currentIndex + 1, 'next');
  }

  onEnded(): void {
    if (this.currentIndex < this.items.length - 1) {
      this.selectIndex(this.currentIndex + 1, 'ended');
      return;
    }
    const audio = this.mediaElement?.nativeElement;
    if (audio) {
      this.pausePlayback(audio);
      audio.currentTime = 0;
    } else {
      this.playToken++;
    }
    this.isPlaying = false;
    this.elapsed = 0;
  }

  onTimeUpdate(): void {
    const audio = this.mediaElement?.nativeElement;
    if (!audio) {
      return;
    }
    this.elapsed = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    this.syncDuration(audio);
  }

  onLoadedMetadata(): void {
    const audio = this.mediaElement?.nativeElement;
    if (audio) {
      this.syncDuration(audio);
    }
  }

  onPlayStateChange(): void {
    const audio = this.mediaElement?.nativeElement;
    if (audio) {
      this.isPlaying = !audio.paused;
    }
  }

  onVolumeChange(): void {
    const audio = this.mediaElement?.nativeElement;
    if (!audio) {
      return;
    }
    this.volume = audio.volume;
    this.muted = audio.muted;
  }

  onSeek(event: Event): void {
    const audio = this.mediaElement?.nativeElement;
    const value = Number((event.target as HTMLInputElement).value);
    if (!audio || Number.isNaN(value)) {
      return;
    }
    audio.currentTime = value;
    this.elapsed = value;
  }

  onVolumeInput(event: Event): void {
    const audio = this.mediaElement?.nativeElement;
    const value = Number((event.target as HTMLInputElement).value);
    if (!audio || Number.isNaN(value)) {
      return;
    }
    audio.volume = value;
    audio.muted = value === 0;
    this.volume = value;
    this.muted = value === 0;
  }

  toggleMute(): void {
    const audio = this.mediaElement?.nativeElement;
    if (!audio) {
      return;
    }
    audio.muted = !audio.muted;
    this.muted = audio.muted;
  }

  onAudioError(): void {
    this.playError = "Couldn't play this song.";
    this.isPlaying = false;
    this.playToken++;
    this.sourceUrl = '';
  }

  formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
      return '0:00';
    }
    const total = Math.floor(seconds);
    const minutes = Math.floor(total / 60);
    return `${minutes}:${(total % 60).toString().padStart(2, '0')}`;
  }

  seekValueText(): string {
    return `${this.formatTime(this.elapsed)} of ${this.formatTime(this.duration)}`;
  }

  private resolveItems(): AudioQueueItem[] {
    if (this.queue?.length) {
      return this.queue;
    }
    if (this.album) {
      return buildAlbumQueueItems(this.album, (id) =>
        this.mediaService.getMediaById(id),
      );
    }
    return [];
  }

  private onInputChange(): void {
    const wasInitialized = this.initialized;
    const previousIndex = this.currentIndex;
    const previousId = this.currentItem?.track?.id;
    this.currentIndex = this.resolveIndex();
    if (!this.viewReady) {
      return;
    }
    const item = this.currentItem;
    if (!item) {
      this.resetTransport();
      this.sourceUrl = '';
      return;
    }
    this.resetTransport();
    this.applyTrackSource();
    this.initialized = true;
    if (
      wasInitialized &&
      (item.track?.id !== previousId || this.currentIndex !== previousIndex)
    ) {
      const reason: AudioTrackChange['reason'] = !this.hasDownloadUrl
        ? 'error'
        : this.currentIndex < previousIndex
          ? 'previous'
          : 'next';
      this.trackChange.emit({ item, index: this.currentIndex, reason });
    }
  }

  private resolveIndex(): number {
    if (!this.items?.length) {
      return 0;
    }
    const index = this.items.findIndex(
      (item) => item.track?.id === this.startTrackId,
    );
    return index >= 0 ? index : 0;
  }

  private selectIndex(index: number, reason: AudioTrackChange['reason']): void {
    if (index < 0 || index >= this.items.length) {
      return;
    }
    this.currentIndex = index;
    this.resetTransport();
    this.applyTrackSource();
    this.initialized = true;
    const item = this.currentItem;
    if (item) {
      this.trackChange.emit({ item, index, reason });
    }
  }

  private applyTrackSource(): void {
    const item = this.currentItem;
    const url = item?.track?.urls?.download;
    const audio = this.mediaElement?.nativeElement;
    if (!url) {
      audio?.pause();
      this.sourceUrl = '';
      if (item) {
        this.playError = "Couldn't play this song.";
      }
      return;
    }
    if (!audio) {
      this.sourceUrl = '';
      return;
    }
    // D-20261117-12: assign src here, never a template [src], or a stale source keeps playing.
    audio.src = url;
    this.sourceUrl = url;
    audio.load();
    this.startPlayback(audio);
  }

  private startPlayback(audio: HTMLAudioElement): void {
    const token = ++this.playToken;
    this.isPlaying = true;
    const playback = audio.play();
    // A rejected play promise is an expected autoplay block, not an error.
    playback?.catch(() => {
      if (token === this.playToken) {
        this.isPlaying = false;
      }
    });
  }

  private pausePlayback(audio: HTMLAudioElement): void {
    this.playToken++;
    this.isPlaying = false;
    audio.pause();
  }

  private resetTransport(): void {
    this.playToken++;
    this.isPlaying = false;
    this.elapsed = 0;
    this.duration = 0;
    this.playError = '';
  }

  private syncDuration(audio: HTMLAudioElement): void {
    this.duration =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : 0;
  }
}
