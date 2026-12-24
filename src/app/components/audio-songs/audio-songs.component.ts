import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { Sort } from '@angular/material/sort';
import { Subscription } from 'rxjs';
import { AudioQueueItem } from 'src/app/models/media/audio-queue-item';
import { UploadableMedia } from 'src/app/models/media/media';
import { MediaService } from 'src/app/services/media.service';
import {
  AudioSongRow,
  applySongView,
  buildSongRows,
  toQueueItems,
} from './audio-song-rows';

@Component({
  selector: 'app-audio-songs',
  templateUrl: './audio-songs.component.html',
  styleUrls: ['./audio-songs.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AudioSongsComponent implements OnInit, OnChanges, OnDestroy {
  @Input() searchQuery = '';
  @Input() selectedTrackId = '';
  @Output() songSelect = new EventEmitter<{
    album: UploadableMedia;
    track: UploadableMedia;
    queue: AudioQueueItem[];
  }>();
  @Output() visibleQueueChange = new EventEmitter<AudioQueueItem[]>();

  readonly displayedColumns = ['title', 'year', 'album'];
  readonly skeletonIterations = [1, 2, 3, 4, 5];
  status: 'loading' | 'error' | 'ready' = 'loading';
  allSongs: AudioSongRow[] = [];
  visibleSongs: AudioSongRow[] = [];
  sortActive = 'title';
  sortDirection: 'asc' | 'desc' = 'asc';

  private mediaSubscription: Subscription | null = null;

  constructor(private mediaService: MediaService) {}

  ngOnInit(): void {
    this.subscribeToMediaObservable();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['searchQuery']) {
      this.applyView();
    }
  }

  ngOnDestroy(): void {
    this.mediaSubscription?.unsubscribe();
  }

  onRetry(): void {
    this.status = 'loading';
    this.mediaSubscription?.unsubscribe();
    this.subscribeToMediaObservable();
  }

  onSortChange(sort: Sort): void {
    if (!sort.active || !sort.direction) {
      return;
    }
    this.sortActive = sort.active;
    this.sortDirection = sort.direction;
    this.applyView();
  }

  onSongSelect(row: AudioSongRow, event?: Event): void {
    event?.stopPropagation();
    this.songSelect.emit({
      album: row.album,
      track: row.track,
      queue: toQueueItems(this.visibleSongs),
    });
  }

  private subscribeToMediaObservable(): void {
    this.mediaSubscription = this.mediaService.mediaObservable.subscribe(
      (mediaList) => {
        this.allSongs = buildSongRows(mediaList);
        this.applyView();
        this.status = 'ready';
      },
      () => (this.status = 'error'),
    );
  }

  private applyView(): void {
    this.visibleSongs = applySongView(
      this.allSongs,
      this.searchQuery,
      this.sortActive,
      this.sortDirection,
    );
    this.visibleQueueChange.emit(toQueueItems(this.visibleSongs));
  }
}
