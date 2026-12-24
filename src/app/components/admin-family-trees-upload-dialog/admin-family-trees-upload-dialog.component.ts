import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { FamilyTree, FamilyTreesService, parseFamilyPeople } from 'src/app/services/family-trees.service';

export interface AdminFamilyTreesUploadDialogData {
  existingSlugs: string[];
  publishedBySlug: Record<string, boolean>;
  editTree?: { slug: string; tree: FamilyTree };
}

export type AdminFamilyTreesUploadDialogResult =
  | { uploaded: true; message: string }
  | { uploaded: false }
  | undefined;

export function normalizeFamilySlug(value: string): string {
  const raw = (value ?? '').trimEnd();
  const endsWithDash = raw.endsWith('-');
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '');
  return endsWithDash ? cleaned : cleaned.replace(/-+$/, '');
}

@Component({
  selector: 'app-admin-family-trees-upload-dialog',
  templateUrl: './admin-family-trees-upload-dialog.component.html',
  styleUrls: ['./admin-family-trees-upload-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminFamilyTreesUploadDialogComponent {
  slug = '';
  title = '';
  published = false;
  rawJson = '';
  selectedFileName = '';
  previewCount: number | null = null;
  formError = '';
  submitting = false;

  get isExistingSlug(): boolean {
    return this.slug !== '' && this.data.existingSlugs.includes(this.slug);
  }

  get dialogTitle(): string {
    return this.isExistingSlug ? 'Edit Tree' : 'New Tree';
  }

  constructor(
    private familyTrees: FamilyTreesService,
    private dialogRef: MatDialogRef<
      AdminFamilyTreesUploadDialogComponent,
      AdminFamilyTreesUploadDialogResult
    >,
    @Inject(MAT_DIALOG_DATA) public data: AdminFamilyTreesUploadDialogData,
  ) {
    const edit = data.editTree;
    if (edit) {
      // minimalist: seed fields directly instead of routing through slug normalization.
      this.slug = edit.slug;
      this.title = edit.tree.title;
      this.published = edit.tree.published;
      this.rawJson = JSON.stringify(Object.values(edit.tree.people || {}));
      this.refreshPreview();
    }
  }

  onSlugInput(): void {
    this.slug = normalizeFamilySlug(this.slug);
    // A re-ingest keeps the row's publish state, so mirror it from the existing archive.
    if (this.data.publishedBySlug[this.slug] !== undefined) {
      this.published = this.data.publishedBySlug[this.slug];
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
      const slugOk = /^[a-z0-9-]+$/.test(this.slug);
      if (!slugOk) {
        this.formError = 'Family Slug must be lowercase letters, numbers, and dashes.';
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
      const { count } = await this.familyTrees.ingest(this.slug, archiveTitle, this.published, this.rawJson);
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
    this.slug = '';
    this.title = '';
    this.published = false;
    this.rawJson = '';
    this.selectedFileName = '';
    this.previewCount = null;
    this.formError = '';
  }
}
