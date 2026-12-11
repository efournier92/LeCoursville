import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { MediaConstants } from 'src/app/constants/media-constants';
import { UploadableMedia } from 'src/app/models/media/media';
import { User } from 'src/app/models/user';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { AuthService } from 'src/app/services/auth.service';
import { MediaService } from 'src/app/services/media.service';
import { MediaIconsService } from 'src/assets/img/media-placeholders/services/media-icons.service';

@Component({
    selector: 'app-media-list',
    templateUrl: './media-list.component.html',
    styleUrls: ['./media-list.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class MediaListComponent implements OnInit, OnChanges {
  @Input() mediaTypesToShow: string[];
  @Input() isAdminMode = false;
  /** Detail-route rows collapse to icon + title + year. */
  @Input() compact = false;
  /** Id of the open item, so its compact row can read as selected. */
  @Input() selectedId = '';
  /** External search term — set by the hosting page toolbar (non-admin mode).
   *  The list re-filters whenever it changes. In admin mode the internal
   *  toolbar binds to the same property. */
  @Input() searchQuery = '';
  /** Admin mode renders its own Library header by default; hosting pages that
   *  put the filter in their own toolbar turn it off. */
  @Input() showHeader = true;

  @Output() mediaClickEvent = new EventEmitter<UploadableMedia>();
  @Output() countChange = new EventEmitter<number>();

  user: User;
  allMedia: UploadableMedia[] = [];
  filteredMedia: UploadableMedia[];
  sortTypes: string[];
  selectedSortType: string;
  status: 'loading' | 'error' | 'ready' = 'loading';
  private mediaSubscription: Subscription | null = null;
  skeletonIterations = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  constructor(
    private authService: AuthService,
    private mediaService: MediaService,
    private mediaIconsService: MediaIconsService,
    private analyticsService: AnalyticsService,
  ) {}

  // LIFECYCLE HOOKS

  ngOnInit(): void {
    this.subscribeToUserObservable();
    this.subscribeToMediaObservable();
    this.initializeList();
    this.sortTypes = ['Date Added', 'Date Recorded'];
    this.selectedSortType = this.sortTypes[1];
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The hosting page toolbar owns the search box and passes the term here;
    // re-filter on every change.
    if (changes['searchQuery']) {
      this.filteredMedia = this.filterMediaByType(
        this.mediaTypesToShow,
        this.allMedia,
      );
      this.filteredMedia = this.mediaService.filterByQuery(
        this.searchQuery,
        this.filteredMedia,
      );
      this.filteredMedia = this.sortMedia(this.filteredMedia);
      this.publishCount();
    }
  }

  // SUBSCRIPTIONS

  private subscribeToUserObservable() {
    this.authService.userObservable.subscribe(
      (user: User) => (this.user = user),
      // Auth only gates list visibility and analytics ids here; the page
      // load state is owned by mediaObservable below.
      () => {},
    );
  }

  private subscribeToMediaObservable(): void {
    this.mediaSubscription = this.mediaService.mediaObservable.subscribe((mediaList) => {
      this.allMedia = mediaList;
      this.filteredMedia = this.filterMediaByType(
        this.mediaTypesToShow,
        this.allMedia,
      );
      this.filteredMedia = this.sortMedia(this.filteredMedia);
      this.status = 'ready';
      this.publishCount();
    }, () => this.status = 'error');
  }

  onRetry(): void {
    this.status = 'loading';
    this.mediaSubscription?.unsubscribe();
    this.subscribeToMediaObservable();
  }

  // PUBLIC METHODS

  getPlaceholderName(mediaType: string): string {
    return this.mediaIconsService.getPlaceholderNameByMediaType(mediaType);
  }

  shouldDisplayMedia(media: UploadableMedia): boolean {
    return this.isAdminMode || media?.isHidden !== true;
  }

  /** Normalizes stored `Y-M-D` (or `Y:M:D`) to the zero-padded ISO form. */
  formatDate(date: string): string {
    if (!date) {
      return '';
    }
    const match = date.trim().match(/^(\d{4})[-:/](\d{1,2})[-:/](\d{1,2})$/);
    if (!match) {
      return date;
    }
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  }

  onImageLoaded(media: any): void {
    media.isIconLoaded = true;
  }

  /** Four-digit year extracted from the stored date, or the raw value. */
  formatYear(date: string): string {
    const formatted = this.formatDate(date);
    const match = formatted.match(/^(\d{4})/);
    return match ? match[1] : formatted;
  }

  /** Every compact row shows its own year; the year is identifying data, not
   *  a difference against the open item. */
  shouldShowYear(media: UploadableMedia): boolean {
    return !!this.formatYear(media.date);
  }

  /** Preserves the row's pre-compact accessible name when subtitles are hidden. */
  mediaRowLabel(media: UploadableMedia): string {
    const extra = media as UploadableMedia & {
      location?: string;
      duration?: string;
    };
    return [
      media.title,
      media.artist,
      extra.location,
      this.formatDate(media.date),
      extra.duration,
    ]
      .filter((part) => !!part)
      .join(' ');
  }

  onMediaSelect(media: UploadableMedia): void {
    this.mediaClickEvent.emit(media);
    this.analyticsService.logEvent('media_list_select', {
      id: media?.id,
      title: media?.title,
      userId: this.user?.id,
    });
  }

  onSelectMediaType(selectedTypes: string[]): void {
    this.filteredMedia = this.mediaService.filterByTypes(
      selectedTypes,
      this.allMedia,
    );
    this.filteredMedia = this.sortMedia(this.filteredMedia);
    this.publishCount();
    this.analyticsService.logEvent('media_list_select_type', {
      type: selectedTypes.toString(),
      userId: this.user?.id,
    });
  }

  onSearchInputChange(event: any): void {
    const query = this.searchQuery;
    this.filteredMedia = this.filterMediaByType(
      this.mediaTypesToShow,
      this.allMedia,
    );
    this.filteredMedia = this.mediaService.filterByQuery(
      query,
      this.filteredMedia,
    );
    this.filteredMedia = this.sortMedia(this.filteredMedia);
    this.publishCount();
    this.analyticsService.logEvent('media_list_search', {
      query,
      userId: this.user?.id,
    });
  }

  onSortBySelectionChange(event: any): void {
    this.selectedSortType = event?.value;
    this.filteredMedia = this.sortMedia(this.filteredMedia);
    this.publishCount();
  }

  // HELPER METHODS

  private initializeList(): void {
    if (!this.mediaTypesToShow) {
      this.mediaTypesToShow = this.getDefaultMediaTypes();
    }

    if (this.mediaTypesToShow) {
      this.filteredMedia = this.filterMediaByType(
        this.mediaTypesToShow,
        this.allMedia,
      );
      this.filteredMedia = this.sortMedia(this.filteredMedia);
      this.publishCount();
    }
  }

  private publishCount(): void {
    this.countChange.emit(this.filteredMedia?.length ?? 0);
  }

  private getDefaultMediaTypes(): string[] {
    return [
      MediaConstants.VIDEO.id,
      MediaConstants.AUDIO_ALBUM.id,
      MediaConstants.PHOTO_ALBUM.id,
      MediaConstants.DOC.id,
    ];
  }

  private filterMediaByType(
    mediaTypesToShow: string[],
    mediaToFilter: UploadableMedia[],
  ) {
    return this.mediaService.filterByTypes(mediaTypesToShow, mediaToFilter);
  }

  private sortMedia(mediaList: UploadableMedia[]): UploadableMedia[] {
    if (this.selectedSortType === 'Date Added') {
      mediaList = mediaList.sort(this.compareMediaByDateUpdated);
    } else {
      mediaList = mediaList.sort(this.compareMediaByTimestamp);
    }
    return this.bumpStickies(mediaList);
  }

  private bumpStickies(mediaList: UploadableMedia[]): UploadableMedia[] {
    mediaList.forEach((media, index) => {
      if (media.isSticky) {
        const stickyItem = mediaList.splice(index, 1)[0];
        mediaList.splice(0, 0, stickyItem);
      }
    });

    return mediaList;
  }

  private getOldestDateString(): Date {
    return new Date(0);
  }

  private compareMediaByDateUpdated(
    a: UploadableMedia,
    b: UploadableMedia,
  ): number {
    // If updated date is not known, treat it as old
    if (!a.dateUpdated) a.dateUpdated = this.getOldestDateString();
    if (!b.dateUpdated) b.dateUpdated = this.getOldestDateString();

    const aDate = this.getTimeFromDateString(a.dateUpdated);
    const bDate = this.getTimeFromDateString(b.dateUpdated);

    return bDate - aDate;
  }

  private compareMediaByTimestamp(
    a: UploadableMedia,
    b: UploadableMedia,
  ): number {
    return a.date.localeCompare(b.date);
  }

  private getTimeFromDateString(dateString: any): number {
    return new Date(dateString).getTime();
  }
}
