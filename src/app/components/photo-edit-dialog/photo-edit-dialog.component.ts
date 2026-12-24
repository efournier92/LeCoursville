import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Photo } from 'src/app/models/photo';
import { PhotoAlbum } from 'src/app/models/photo-album';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';

export interface PhotoEditDialogData {
  photo: Photo;
  album: PhotoAlbum;
  isCover: boolean;
  setCover: (photoId: string) => Promise<void>;
  save: (photo: Photo) => Promise<void>;
  deletePhoto: (photo: Photo, wasCover: boolean) => Promise<void>;
}

export type PhotoEditDialogResult =
  | { action: 'saved' }
  | { action: 'deleted' }
  | { action: 'cancel' }
  | undefined;

@Component({
  selector: 'app-photo-edit-dialog',
  templateUrl: './photo-edit-dialog.component.html',
  styleUrls: ['./photo-edit-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSlideToggleModule,
    MatTooltipModule,
  ],
})
export class PhotoEditDialogComponent {
  draft: Photo;
  isCover: boolean;
  saving = false;
  deleting = false;
  settingCover = false;
  error: string | null = null;

  constructor(
    public dialogRef: MatDialogRef<PhotoEditDialogComponent, PhotoEditDialogResult>,
    @Inject(MAT_DIALOG_DATA) public data: PhotoEditDialogData,
    private confirmDialog: ConfirmDialogService,
  ) {
    this.draft = JSON.parse(JSON.stringify(data.photo));
    this.isCover = data.isCover;
  }

  get busy(): boolean {
    return this.saving || this.deleting || this.settingCover;
  }

  onCancel(): void {
    if (this.busy) {
      return;
    }
    this.dialogRef.close({ action: 'cancel' });
  }

  async onSave(): Promise<void> {
    if (this.saving || this.deleting) {
      return;
    }
    this.saving = true;
    this.error = null;
    try {
      await this.data.save(this.draft);
      this.dialogRef.close({ action: 'saved' });
    } catch {
      // Keep the dialog open with the typed draft so the admin can retry.
      this.error = 'Couldn’t save the photo. Please try again.';
    } finally {
      this.saving = false;
    }
  }

  async onSetCover(): Promise<void> {
    if (this.busy || this.isCover) {
      return;
    }
    this.settingCover = true;
    this.error = null;
    try {
      await this.data.setCover(this.data.photo.id);
      this.isCover = true;
    } catch {
      this.error = 'Couldn’t set the album cover. Please try again.';
    } finally {
      this.settingCover = false;
    }
  }

  async onDelete(): Promise<void> {
    if (this.busy) {
      return;
    }
    const { photo, album } = this.data;
    const confirmed = await this.confirmDialog.confirm({
      title: 'Delete Photo?',
      message: `Delete ${photo.info ? `“${photo.info}”` : 'this photo'} from “${album.title}”? This cannot be undone.`,
      confirmLabel: 'Delete photo',
      destructive: true,
    });
    if (!confirmed || this.busy) {
      return;
    }
    this.deleting = true;
    this.error = null;
    try {
      await this.data.deletePhoto(photo, this.isCover);
      this.dialogRef.close({ action: 'deleted' });
    } catch {
      // Keep the dialog open on a failed write so the admin can retry.
      this.error = 'Couldn’t delete the photo. Please try again.';
    } finally {
      this.deleting = false;
    }
  }
}
