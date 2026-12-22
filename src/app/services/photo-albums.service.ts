import { Injectable } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { BehaviorSubject, combineLatest, Observable, of, Subscription } from 'rxjs';
import { PhotoAlbum, PublicAlbum } from '../models/photo-album';
import { User, isApprovedUser } from '../models/user';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { RtdbService, RtdbListRef } from './rtdb.service';

export function albumsFromSnapshot(
  entries: { key: string; value: PhotoAlbum }[],
): PhotoAlbum[] {
  // The RTDB key is the identity. A stored id can be stale after an import or
  // restore, and trusting it makes rename/cover/delete hit the wrong album.
  return entries.map(({ key, value }) => ({ ...value, id: key }));
}

@Injectable({ providedIn: 'root' })
export class PhotoAlbumsService {
  private readonly PHOTO_ALBUMS_PATH = 'photoAlbums';
  // Seed is null, not []: an empty array means "Firebase says zero albums"
  // (empty state), null means "not yet loaded" (skeleton). Emitting a []
  // seed made consumers flash the empty state before the first real
  // snapshot. Admin consumers already coerce falsy to [].
  private albumsSource: BehaviorSubject<PhotoAlbum[] | null> = new BehaviorSubject<PhotoAlbum[] | null>(null);
  public albums$: Observable<PhotoAlbum[] | null> = this.albumsSource.asObservable();
  private errorSource: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  public error$: Observable<boolean> = this.errorSource.asObservable();
  private albumsSubscription: Subscription | null = null;
  private listenerKey: string | null = null;

  constructor(
    private rtdb: RtdbService,
    private firebase: FirebaseService,
    private auth: AuthService,
  ) {
    combineLatest([this.auth.userObservable, this.auth.authResolved$ ?? of(true)]).subscribe(
      ([user, resolved]: [User, boolean]) => {
        if (!resolved) {
          return;
        }
        const approved = !!user?.id && isApprovedUser(user);
        const key = `${user?.id ?? ''}|${approved}`;
        if (key === this.listenerKey) {
          return;
        }
        this.listenerKey = key;
        if (approved) {
          this.reload();
        } else {
          this.stop();
        }
      },
    );
  }

  /** Public, id-scoped album read for signed-out slideshow viewers. */
  async getPublicAlbum(albumId: string): Promise<PublicAlbum> {
    const call = httpsCallable<{ albumId: string }, PublicAlbum>(
      this.firebase.functions,
      'getPublicAlbum',
    );
    const result = await call({ albumId });
    return result.data;
  }

  /** Re-subscribes to the album stream after a transient failure. */
  reload(): void {
    this.albumsSubscription?.unsubscribe();
    this.albumsSource.next(null);
    this.errorSource.next(false);
    // A failed listener ends on its own; handling the error here leaves the
    // shared subject open so reload() can re-subscribe.
    this.albumsSubscription = this.getAllAlbums().snapshotChanges<PhotoAlbum>().subscribe({
      next: entries => this.albumsSource.next(Array.isArray(entries) ? albumsFromSnapshot(entries) : []),
      error: () => this.errorSource.next(true),
    });
  }

  private stop(): void {
    this.albumsSubscription?.unsubscribe();
    this.albumsSubscription = null;
    this.albumsSource.next(null);
    this.errorSource.next(false);
  }

  getAllAlbums(): RtdbListRef<PhotoAlbum> {
    return this.rtdb.list<PhotoAlbum>(this.PHOTO_ALBUMS_PATH);
  }

  getAlbum(id: string): Observable<PhotoAlbum | null> {
    return this.rtdb.object<PhotoAlbum>(`${this.PHOTO_ALBUMS_PATH}/${id}`).valueChanges();
  }

  async createAlbum(title: string, isPublic = false): Promise<PhotoAlbum> {
    const id = this.rtdb.createPushId();
    const now = Date.now();
    const album: PhotoAlbum = { id, title, coverPhotoId: null, createdAt: now, updatedAt: now, sortOrder: now, isPublic };
    await this.rtdb.object(`${this.PHOTO_ALBUMS_PATH}/${id}`).set(album);
    return album;
  }

  async setAlbumOrder(albumIds: string[]): Promise<void> {
    const updates: Record<string, unknown> = {};
    albumIds.forEach((id, index) => {
      updates[`${this.PHOTO_ALBUMS_PATH}/${id}/sortOrder`] = index;
    });
    await this.rtdb.updateRoot(updates);
  }

  async updateAlbum(id: string, partial: Partial<PhotoAlbum>): Promise<void> {
    await this.rtdb.object(`${this.PHOTO_ALBUMS_PATH}/${id}`).update({ ...partial, updatedAt: Date.now() } as Record<string, unknown>);
  }

  async deleteAlbum(id: string): Promise<void> {
    await this.rtdb.object(`${this.PHOTO_ALBUMS_PATH}/${id}`).remove();
  }

  async deleteAlbumCascade(id: string, photoIds: string[]): Promise<void> {
    // Not atomic: removals are chunked, so a mid-way failure can leave a partial album.
    // True atomicity needs a Cloud Function (out of scope).
    if (!photoIds || photoIds.length === 0) {
      await this.rtdb.object(`${this.PHOTO_ALBUMS_PATH}/${id}`).remove();
      return;
    }
    const chunkSize = 500;
    const chunks: string[][] = [];
    for (let i = 0; i < photoIds.length; i += chunkSize) {
      chunks.push(photoIds.slice(i, i + chunkSize));
    }
    for (let i = 0; i < chunks.length; i++) {
      const updates: Record<string, unknown> = {};
      if (i === 0) {
        updates[`${this.PHOTO_ALBUMS_PATH}/${id}`] = null;
      }
      for (const photoId of chunks[i]) {
        updates[`photos/${photoId}`] = null;
      }
      await this.rtdb.object('/').update(updates);
    }
  }

  createPushId(): string {
    return this.rtdb.createPushId();
  }
}
