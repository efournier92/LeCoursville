import { Injectable } from '@angular/core';
import { combineLatest, Observable, of, ReplaySubject, Subscription } from 'rxjs';
import { UploadableMedia } from 'src/app/models/media/media';
import { AuthService } from 'src/app/services/auth.service';
import { User, isApprovedUser } from 'src/app/models/user';
import { MediaTypesService } from './media-types-service.service';
import { RtdbService } from './rtdb.service';

@Injectable({
  providedIn: 'root'
})
export class MediaService {
  user: any;

  // A BehaviorSubject's seed [] is indistinguishable from a loaded-but-empty library, so it flashed the empty state over the loading skeleton. ReplaySubject(1) emits only after the RTDB list actually resolves and still replays the latest value to late subscribers.
  private mediaSource: ReplaySubject<UploadableMedia[]> = new ReplaySubject<UploadableMedia[]>(1);
  mediaObservable: Observable<UploadableMedia[]> = this.mediaSource.asObservable();
  allMedia: UploadableMedia[];
  private mediaSubscription: Subscription | null = null;
  private mediaPath = '';

  constructor(
    private rtdb: RtdbService,
    private auth: AuthService,
    private mediaTypesService: MediaTypesService,
  ) {
    // Wait for auth to resolve so a restored admin session never briefly reads
    // the public index before its private `media` subscription takes over.
    combineLatest([this.auth.userObservable, this.auth.authResolved$ ?? of(true)]).subscribe(
      ([user, resolved]: [User, boolean]) => {
        if (!resolved) {
          return;
        }
        if (user) {
          this.user = user;
        }
        this.watchMedia(isApprovedUser(user));
      }
    );
  }

  /** Approved users read the private node; everyone else reads the public index. */
  private watchMedia(approved: boolean): void {
    const path = approved ? 'media' : 'publishedMedia';
    if (path === this.mediaPath) {
      return;
    }
    this.mediaPath = path;
    this.mediaSubscription?.unsubscribe();
    const source = approved ? this.getMedia() : this.getPublishedMedia();
    this.mediaSubscription = source.valueChanges().subscribe(
      (mediaList: UploadableMedia[]) => {
        this.allMedia = mediaList;
        this.updateMediaEvent(mediaList);
      }
    );
  }

  updateMediaEvent(mediaFiles: UploadableMedia[]): void {
    this.mediaSource.next(mediaFiles);
  }

  async create(media: UploadableMedia): Promise<void> {
    if (!media || !media.id) {
      media.id = this.rtdb.createPushId();
    }

    await this.rtdb.object(`media/${media.id}`).update(media as any);
  }

  getMedia() {
    return this.rtdb.list<UploadableMedia>('media');
  }

  getPublishedMedia() {
    return this.rtdb.list<UploadableMedia>('publishedMedia');
  }

  getMediaById(id: string): UploadableMedia {
    if (this.allMedia?.length > 0) {
      return this.allMedia.find(x => x.id === id);
    }

    return {} as UploadableMedia;
  }

  filterByTypes(selectedTypes: string[], allMedia: UploadableMedia[]): UploadableMedia[] {
    const hiddenTypes = this.mediaTypesService.getHiddenTypeIds();

    return allMedia.filter(
      (media: UploadableMedia) => !hiddenTypes?.includes(media.type) && selectedTypes?.includes(media.type)
    );
  }

  filterByQuery(query: string, allMedia: UploadableMedia[]): UploadableMedia[] {
    return allMedia.filter(
      (media: UploadableMedia) => {
        return this.doesAnyKeyIncludeQuery(media, query);
      }
    );
  }

  loadMoreMedia(numberToLoad: number, allMedia: UploadableMedia[], loadedMedia: UploadableMedia[]): UploadableMedia[] {
    for (let i = 0; i < numberToLoad; i++) {
      loadedMedia = this.loadAnotherMediaFile(allMedia, loadedMedia);
    }

    return this.filterMedia(loadedMedia);
  }

  async deleteMedia(media: UploadableMedia): Promise<void> {
    const removals: Promise<void>[] = [];
    if (media?.listing?.length > 0) {
      media.listing.forEach((id: string) => {
        removals.push(this.rtdb.object(`media/${id}`).remove());
      });
    }

    removals.push(this.rtdb.object(`media/${media.id}`).remove());
    await Promise.all(removals);
  }

  loadAllMedia(type: string) {

  }

  private filterMedia(mediaList: UploadableMedia[], ): UploadableMedia[] {
    return mediaList.filter(media => !this.mediaTypesService.getHiddenTypeIds().includes(media.type));
  }

  private loadAnotherMediaFile(allMedia: UploadableMedia[], loadedMedia: UploadableMedia[]): UploadableMedia[] {
    const newMedia = allMedia[loadedMedia.length];

    if (this.shouldLoadMediaFile(newMedia, allMedia, loadedMedia)) {
      loadedMedia.push(newMedia);
    }

    return loadedMedia;
  }

  private shouldLoadMediaFile(mediaFile: UploadableMedia, allMedia: UploadableMedia[], loadedMedia: UploadableMedia[]): boolean {
    return loadedMedia.length < allMedia.length
      && !loadedMedia.some(media => media.id === mediaFile.id);
  }

  private doesAnyKeyIncludeQuery(media: UploadableMedia, query: string): boolean {
    return Object.keys(media).some(
      (key: string) => {
          let value = media[key];
          if (!this.isString(value)) {
            return;
          }

          if (value) {
            value = value.toLowerCase();
          }

          if (query) {
            query = query.toLowerCase();
          }

          return value && value.includes(query);
    });
  }

  private isString(input: any) {
    return typeof input === 'string';
  }

  tryLoadingFirstBatch(allMedia: UploadableMedia[], loadedMedia: UploadableMedia[]): UploadableMedia[] {
    if (this.shouldLoadFirstBatch(allMedia, loadedMedia)) {
      loadedMedia = this.loadFirstBatch(allMedia, loadedMedia);
    }

    return this.filterMedia(loadedMedia);
  }

  private shouldLoadFirstBatch(allMedia: UploadableMedia[], loadedMedia: UploadableMedia[]): boolean  {
    return allMedia.length && !loadedMedia.length;
  }

  private loadFirstBatch(allMedia: UploadableMedia[], loadedMedia: UploadableMedia[]): UploadableMedia[] {
    return this.loadMoreMedia(10000, allMedia, loadedMedia);
  }
}
