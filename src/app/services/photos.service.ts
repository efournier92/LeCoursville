import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
  uploadBytesResumable,
} from 'firebase/storage';
import { Photo } from 'src/app/models/photo';
import { AuthService } from 'src/app/services/auth.service';
import { User, isApprovedUser } from 'src/app/models/user';
import { FirebaseService } from './firebase.service';
import { RtdbService } from './rtdb.service';
import { FireUploadTask } from './fire-upload-task';

export interface PhotoUpload {
  photo: Photo;
  task: FireUploadTask;
  onUrlAvailable: Observable<string>;
}

@Injectable({
  providedIn: 'root'
})
export class PhotosService implements OnDestroy {
  private readonly PHOTOS_PATH = 'photos';

  photoCount = 0;
  increment = 2;
  user: User;

  private allPhotosSource: BehaviorSubject<Photo[]> = new BehaviorSubject([]);
  allPhotosObservable: Observable<Photo[]> = this.allPhotosSource.asObservable();

  private nonMessagePhotosSource = new BehaviorSubject<Photo[]>([]);
  public nonMessagePhotos$: Observable<Photo[]> = this.nonMessagePhotosSource.asObservable();

  private userSub: Subscription;
  private photosSub: Subscription | null = null;
  private listenersForKey: string | null = null;

  constructor(
    private firebase: FirebaseService,
    private rtdb: RtdbService,
    private auth: AuthService,
  ) {
    this.userSub = this.auth.userObservable.subscribe(
      (user: User) => {
        if (!user?.id) {
          return;
        }
        this.user = user;
        const approved = isApprovedUser(user);
        // userObservable re-emits on every profile write; resubscribe only when
        // the user or their approval state changes.
        const key = `${user.id}|${approved}`;
        if (key === this.listenersForKey) {
          return;
        }
        this.listenersForKey = key;
        this.photosSub?.unsubscribe();
        this.photosSub = null;
        if (!approved) {
          this.allPhotosSource.next([]);
          this.nonMessagePhotosSource.next([]);
          return;
        }
        this.photosSub = this.rtdb.list<Photo>(this.PHOTOS_PATH).valueChanges().subscribe({
          next: (photos: Photo[]) => {
            this.updateAllPhotosEvent(photos);
            this.nonMessagePhotosSource.next(photos.filter(p => !p.isMessageAttachment));
          },
          error: () => {
            this.listenersForKey = null;
          },
        });
      }
    );
  }

  ngOnDestroy(): void {
    this.userSub?.unsubscribe();
    this.photosSub?.unsubscribe();
  }

  async updatePhoto(photo: Photo): Promise<void> {
    await this.rtdb.object(`${this.PHOTOS_PATH}/${photo.id}`).update({
      info: photo.info,
      location: photo.location,
      year: photo.year,
      isYearCirca: photo.isYearCirca,
      takenBy: photo.takenBy,
    });
  }

  deletePhoto(photo: Photo): void {
    this.rtdb.object(`${this.PHOTOS_PATH}/${photo.id}`).remove();
    const target = photo.path || photo.url;
    if (target) {
      deleteObject(ref(this.firebase.storage, target)).catch(() => {});
    }
    if (photo.thumbPath) {
      deleteObject(ref(this.firebase.storage, photo.thumbPath)).catch(() => {});
    }
  }

  updateAllPhotosEvent(photos: Photo[]): void {
    this.allPhotosSource.next(photos);
  }

  getAllPhotos(): Observable<Photo[]> {
    return this.rtdb.list<Photo>(this.PHOTOS_PATH).valueChanges();
  }

  getPhotoById(photoId: string): Observable<Photo> {
    return this.rtdb.object<Photo>(`photos/${photoId}`).valueChanges().pipe(
      filter((photo): photo is Photo => !!photo && !!photo.id),
      map(photo => photo as Photo),
    );
  }

  getPhotosByAlbum(albumId: string): Observable<Photo[]> {
    return this.rtdb.list<Photo>(this.PHOTOS_PATH, [
      this.rtdb.orderByChild('albumId'),
      this.rtdb.equalTo(albumId),
    ]).valueChanges();
  }

  getLoosePhotos(): Observable<Photo[]> {
    return this.rtdb.list<Photo>(this.PHOTOS_PATH, [
      this.rtdb.orderByChild('albumId'),
      this.rtdb.equalTo(''),
    ]).valueChanges();
  }

  async setPhotoAlbum(photoId: string, albumId: string | null): Promise<void> {
    await this.rtdb.object(`${this.PHOTOS_PATH}/${photoId}`).update({ albumId });
  }

  async setAlbumCover(albumId: string, photoId: string | null): Promise<void> {
    await this.rtdb.object(`photoAlbums/${albumId}`).update({ coverPhotoId: photoId, updatedAt: Date.now() });
  }

  async setPhotoOrder(photoIds: string[]): Promise<void> {
    const updates: Record<string, unknown> = {};
    photoIds.forEach((id, index) => {
      updates[`${this.PHOTOS_PATH}/${id}/sortOrder`] = index;
    });
    await this.rtdb.updateRoot(updates);
  }

  uploadPhoto(file: any, isMessageAttachment: boolean): PhotoUpload {
    return this.uploadImage(file, isMessageAttachment, 'photos');
  }

  uploadPhotoToAlbum(file: any, albumId: string, sortOrder?: number): PhotoUpload {
    const upload = this.uploadImage(file, false, 'photos');
    upload.photo.albumId = albumId;
    if (sortOrder !== undefined) {
      upload.photo.sortOrder = sortOrder;
    }
    return upload;
  }

  uploadVideoScreenshot(file: any, isMessageAttachment: boolean): void {
    this.uploadImage(file, isMessageAttachment, 'videoScreenshots');
  }

  uploadImage(file: any, isMessageAttachment: boolean, imageBucket: string): PhotoUpload {
    const photo: Photo = new Photo();
    photo.id = this.rtdb.createPushId();
    photo.dateAdded = new Date();
    photo.uploadedBy = this.user?.id || 'anonymous';
    photo.isMessageAttachment = isMessageAttachment;
    photo.fileName = file.name;
    photo.extension = file.name.split('.').pop();
    photo.path = `${imageBucket}/${photo.id}.${photo.extension}`;

    const storageRef = ref(this.firebase.storage, photo.path);
    const thumbPromise = this.createThumbnail(file, photo.id);
    const task = uploadBytesResumable(storageRef, file);
    const photoUploadSource = new BehaviorSubject('');

    task.on('state_changed', {
      next: () => {},
      error: (e) => console.error('Upload failed:', e),
      complete: async () => {
        try {
          const url = await getDownloadURL(storageRef);
          photo.url = url;
          const thumb = await thumbPromise;
          if (thumb) {
            photo.thumbPath = thumb.path;
            photo.thumbUrl = thumb.url;
          }
          await this.rtdb.object(`${imageBucket}/${photo.id}`).set(photo);
          photoUploadSource.next(url);
        } catch (e) {
          console.error('Upload finalize failed:', e);
        }
      },
    });

    const upload = new Object() as PhotoUpload;
    upload.task = new FireUploadTask(task);
    upload.photo = photo;
    upload.onUrlAvailable = photoUploadSource.asObservable();

    return upload;
  }

  private async createThumbnail(
    file: any,
    photoId: string,
  ): Promise<{ path: string; url: string } | null> {
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
      return null;
    }
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const longest = Math.max(bitmap.width, bitmap.height);
      if (longest <= 480) {
        return null;
      }
      const scale = 480 / longest;
      const width = Math.round(bitmap.width * scale);
      const height = Math.round(bitmap.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return null;
      }
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>(resolve =>
        canvas.toBlob(resolve, 'image/jpeg', 0.72),
      );
      if (!blob) {
        return null;
      }
      const path = `photos/thumbs/${photoId}.jpg`;
      const storageRef = ref(this.firebase.storage, path);
      await uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
      const url = await getDownloadURL(storageRef);
      return { path, url };
    } catch {
      return null;
    } finally {
      bitmap?.close();
    }
  }

  getYears(): number[] {
    const thisYear: number = new Date().getFullYear();
    const years: number[] = [];
    for (let i = 1800; i <= thisYear; i++) {
      years.push(i);
    }
    return years;
  }
}
