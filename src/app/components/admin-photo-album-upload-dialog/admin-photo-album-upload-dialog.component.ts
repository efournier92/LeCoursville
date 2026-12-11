import { Component, Inject, ChangeDetectionStrategy, ElementRef, ViewChild } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import {
  basenameOfPickedFolder,
  collectFilesFromDataTransfer,
  filterImageFiles,
} from 'src/app/services/photo-folder-files';

export interface AdminPhotoAlbumUploadDialogData {
  albumTitle?: string;
}

export type AdminPhotoAlbumUploadDialogResult =
  | { action: 'start'; title: string; files: File[] }
  | { action: 'cancel' }
  | undefined;

@Component({
    selector: 'app-admin-photo-album-upload-dialog',
    templateUrl: './admin-photo-album-upload-dialog.component.html',
    styleUrls: ['./admin-photo-album-upload-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule
]
})
export class AdminPhotoAlbumUploadDialogComponent {
  @ViewChild('folderInput') folderInput?: ElementRef<HTMLInputElement>;

  title: string;
  files: File[] = [];
  touched = false;
  dragOver = false;
  isUploading = false;

  constructor(
    public dialogRef: MatDialogRef<AdminPhotoAlbumUploadDialogComponent, AdminPhotoAlbumUploadDialogResult>,
    @Inject(MAT_DIALOG_DATA) public data: AdminPhotoAlbumUploadDialogData,
  ) {
    this.title = data.albumTitle || '';
  }

  get fileCount(): number {
    return this.files.length;
  }

  isValid(): boolean {
    return !this.isUploading && !!this.title.trim() && this.files.length > 0;
  }

  showRequiredError(): boolean {
    return this.touched && !this.title.trim();
  }

  onBlur(): void {
    this.touched = true;
  }

  pickFolder(): void {
    this.folderInput?.nativeElement.click();
  }

  onFolderPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) {
      return;
    }
    this.addFiles(Array.from(input.files));
    input.value = '';
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = true;
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = false;
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = false;
    const dt = event.dataTransfer;
    if (!dt) {
      return;
    }
    collectFilesFromDataTransfer(dt.items, files => this.addFiles(files));
  }

  private addFiles(files: File[]): void {
    this.files = filterImageFiles(files);
    if (!this.title.trim() && this.files.length > 0) {
      this.title = basenameOfPickedFolder(this.files);
    }
    this.touched = true;
  }

  onCancel(): void {
    if (this.isUploading) {
      return;
    }
    this.dialogRef.close({ action: 'cancel' });
  }

  onStart(): void {
    if (!this.isValid()) {
      return;
    }
    this.isUploading = true;
    this.dialogRef.close({ action: 'start', title: this.title.trim(), files: this.files });
  }
}
