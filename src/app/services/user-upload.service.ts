import { Injectable } from '@angular/core';
import { deleteObject, ref } from 'firebase/storage';
import { Observable } from 'rxjs';
import { shareReplay } from 'rxjs/operators';
import { UserUpload, UploaderInfo } from '../models/user-upload';
import { AnalyticsService } from './analytics.service';
import { FirebaseService } from './firebase.service';
import { CloudFunctionsService } from './cloud-functions.service';
import { RtdbService } from './rtdb.service';
import { HttpUploadTask } from './http-upload-task';

const UPLOADS_PREFIX = 'userUploads/';
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const MAX_UPLOAD_MESSAGE = 'Files must be 50 MB or smaller.';

@Injectable({
  providedIn: 'root'
})
export class UserUploadService {
  private userUploadsRef = 'userUploads';
  allUploads$: Observable<UserUpload[]>;

  constructor(
    private firebase: FirebaseService,
    private rtdb: RtdbService,
    private analytics: AnalyticsService,
    private cloudFunctions: CloudFunctionsService,
  ) {
    // Lazy and shared: userUploads is admin-only, so anonymous upload pages must never trigger this read.
    this.allUploads$ = this.rtdb.list<UserUpload>(this.userUploadsRef).valueChanges().pipe(
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  }

  getPendingUploads() {
    return this.rtdb.list<UserUpload>(this.userUploadsRef, [
      this.rtdb.orderByChild('status'),
      this.rtdb.equalTo('pending'),
    ]);
  }

  getAllUploads() {
    return this.rtdb.list<UserUpload>(this.userUploadsRef);
  }

  subscribeToPendingUploads(callback: (uploads: UserUpload[]) => void): void {
    this.getPendingUploads().valueChanges().subscribe(callback);
  }

  subscribeToAllUploads(callback: (uploads: UserUpload[]) => void): void {
    this.getAllUploads().valueChanges().subscribe(callback);
  }

  /**
   * Reduces a client-supplied value to one path segment. Public upload takes
   * arbitrary names, so separators and traversal must never reach Storage.
   */
  private safeSegment(value: string | undefined, fallback: string): string {
    const cleaned = (value || '')
      .replace(/[\\/]+/g, '_')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^[._-]+/, '')
      .replace(/[._-]+$/, '')
      .slice(0, 120);
    return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback;
  }

  /**
   * Storage operations use the record's `path`, never its `url`: a URL is a
   * client-authored string, while the path is constrained to the uploads tree
   * by the RTDB rules.
   */
  private validatedUploadPath(upload: UserUpload): string {
    const path = (upload.path || '').trim();
    if (
      !path.startsWith(UPLOADS_PREFIX) ||
      path.includes('\0') ||
      path.split('/').some(segment => segment === '' || segment === '.' || segment === '..')
    ) {
      throw new Error('Upload path is outside the uploads folder.');
    }
    return path;
  }

  async uploadFile(file: File, eventName: string, uploader: UploaderInfo, uploaderName?: string, batchId?: string): Promise<{ task: HttpUploadTask, uploadId: string }> {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(MAX_UPLOAD_MESSAGE);
    }
    const now = new Date();
    const datePart = now.toISOString().split('T')[0];
    const hrs = String(now.getHours()).padStart(2, '0');
    const mins = String(now.getMinutes()).padStart(2, '0');
    const secs = String(now.getSeconds()).padStart(2, '0');
    const safeEvent = this.safeSegment(eventName, '');
    const safeUploader = this.safeSegment(uploaderName, 'Anonymous');
    const safeBatch = batchId
      ? this.safeSegment(batchId, '')
      : `${safeEvent ? `${safeEvent}_` : ''}${safeUploader}_${datePart}-${hrs}${mins}${secs}`;

    // The callable owns the path and mints the write target: clients cannot
    // create userUploads directly any more.
    const { id: uploadId, uploadUrl, headers } = await this.cloudFunctions.createUserUpload({
      eventName: safeEvent,
      uploader,
      fileName: this.safeSegment(file.name, 'upload'),
      fileType: file.type,
      fileSize: file.size,
      batchId: safeBatch,
    });

    const task = new HttpUploadTask(file, uploadUrl, headers ?? {
      'Content-Type': file.type || 'application/octet-stream',
    });

    task.then(
      () => this.analytics.logEvent('file_upload', {
        file_type: file.type,
        file_size: file.size,
        event_name: safeEvent || 'none',
        batch_id: safeBatch || 'single',
      }),
      err => console.error('Upload failed:', err),
    );

    return { task, uploadId };
  }

  /**
   * @deprecated Use `approveUploadToAlbum(upload, albumId)` so the resulting
   * photo gets an `albumId` and the album gains the new member. This legacy
   * method writes a loose photo (no album) and is kept only so any external
   * callers do not break; do not call from new code.
   */
  async approveUpload(upload: UserUpload): Promise<void> {
    await this.cloudFunctions.approveUserUpload({ uploadId: upload.id });
  }

  async approveUploadToAlbum(upload: UserUpload, albumId: string): Promise<void> {
    await this.cloudFunctions.approveUserUpload({ uploadId: upload.id, albumId });
  }

  async rejectUpload(upload: UserUpload): Promise<void> {
    try {
      const storageRef = ref(this.firebase.storage, this.validatedUploadPath(upload));
      await deleteObject(storageRef);
    } catch (e) {
      console.warn('File already deleted from storage');
    }
    await this.rtdb.object(`${this.userUploadsRef}/${upload.id}`).remove();
  }

  async deleteUpload(upload: UserUpload): Promise<void> {
    try {
      const storageRef = ref(this.firebase.storage, this.validatedUploadPath(upload));
      await deleteObject(storageRef);
    } catch (e) {
      console.warn('File already deleted from storage');
    }
    await this.rtdb.object(`${this.userUploadsRef}/${upload.id}`).remove();
  }
}
