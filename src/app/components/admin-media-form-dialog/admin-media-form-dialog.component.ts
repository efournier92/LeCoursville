import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AudioAlbum } from 'src/app/models/media/audio-album';
import { UploadableMedia } from 'src/app/models/media/media';
import { Video } from 'src/app/models/media/video';

export interface AdminMediaFormDialogData {
  section: 'video' | 'audio';
  media?: UploadableMedia | null;
}

@Component({
  selector: 'app-admin-media-form-dialog',
  templateUrl: './admin-media-form-dialog.component.html',
  styleUrls: ['./admin-media-form-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminMediaFormDialogComponent {
  constructor(
    private dialogRef: MatDialogRef<AdminMediaFormDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: AdminMediaFormDialogData,
  ) {}

  get isEdit(): boolean {
    return !!this.data.media;
  }

  get title(): string {
    if (this.data.section === 'audio') {
      return this.isEdit ? 'Edit Audio Album' : 'New Audio Album';
    }
    return this.isEdit ? 'Edit Video' : 'New Video';
  }

  get icon(): string {
    return this.data.section === 'audio' ? 'library_music' : 'video_library';
  }

  close(): void {
    this.dialogRef.close();
  }

  asVideo(): Video | null {
    return (this.data.media as Video) ?? null;
  }

  asAlbum(): AudioAlbum | null {
    return (this.data.media as AudioAlbum) ?? null;
  }
}
