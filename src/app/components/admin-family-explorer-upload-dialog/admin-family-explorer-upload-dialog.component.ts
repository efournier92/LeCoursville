import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { FamilyExplorerService, parseFamilyPeople } from 'src/app/services/family-explorer.service';

export interface AdminFamilyExplorerUploadDialogData {
  existingIds: string[];
  publishedById: Record<string, boolean>;
}

export type AdminFamilyExplorerUploadDialogResult =
  | { uploaded: true; message: string }
  | { uploaded: false }
  | undefined;

@Component({
  selector: 'app-admin-family-explorer-upload-dialog',
  templateUrl: './admin-family-explorer-upload-dialog.component.html',
  styleUrls: ['./admin-family-explorer-upload-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminFamilyExplorerUploadDialogComponent {
  familyId = '';
  title = '';
  published = false;
  rawJson = '';
  selectedFileName = '';
  previewCount: number | null = null;
  formError = '';
  submitting = false;

  constructor(
    private explorers: FamilyExplorerService,
    private dialogRef: MatDialogRef<
      AdminFamilyExplorerUploadDialogComponent,
      AdminFamilyExplorerUploadDialogResult
    >,
    @Inject(MAT_DIALOG_DATA) public data: AdminFamilyExplorerUploadDialogData,
  ) {}

  onFamilyIdInput(): void {
    // A re-ingest keeps the row's publish state, so mirror it from the existing archive.
    if (this.data.publishedById[this.familyId] !== undefined) {
      this.published = this.data.publishedById[this.familyId];
    }
    this.refreshPreview();
  }

  onJsonInput(json: string): void {
    this.rawJson = json;
    this.refreshPreview();
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    await this.readFile(file);
    // Re-selecting the same file must fire change again.
    input.value = '';
  }

  async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      await this.readFile(file);
    }
  }

  refreshPreview(): void {
    this.formError = '';
    this.previewCount = null;
    if (!this.rawJson.trim()) {
      return;
    }
    try {
      const slugOk = /^[a-z0-9-]+$/.test(this.familyId);
      if (!slugOk) {
        this.formError = 'Family ID must be lowercase letters, numbers, and dashes.';
        return;
      }
      if (!this.title.trim()) {
        this.formError = 'Title is required.';
        return;
      }
      this.previewCount = parseFamilyPeople(this.rawJson).count;
    } catch (err) {
      this.formError = (err as Error).message;
    }
  }

  async onConfirm(): Promise<void> {
    this.formError = '';
    this.submitting = true;
    try {
      const archiveTitle = this.title.trim();
      const { count } = await this.explorers.ingest(this.familyId, archiveTitle, this.published, this.rawJson);
      this.dialogRef.close({
        uploaded: true,
        message: `Uploaded the ${archiveTitle} archive with ${count} people.`,
      });
    } catch (err) {
      this.formError = (err as Error).message;
    } finally {
      this.submitting = false;
    }
  }

  onReset(): void {
    this.resetFields();
  }

  onCancel(): void {
    this.dialogRef.close({ uploaded: false });
  }

  private async readFile(file: File): Promise<void> {
    this.selectedFileName = file.name;
    this.onJsonInput(await file.text());
  }

  private resetFields(): void {
    this.familyId = '';
    this.title = '';
    this.published = false;
    this.rawJson = '';
    this.selectedFileName = '';
    this.previewCount = null;
    this.formError = '';
  }
}
