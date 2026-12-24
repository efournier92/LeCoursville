import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Inject,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Family } from 'src/app/models/family';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { FamilyService } from 'src/app/services/family.service';

export interface FamilyEditDialogData {
  family: Family | null;
}

export type FamilyEditDialogResult =
  | { action: 'saved' | 'deleted' | 'cancel' }
  | undefined;

@Component({
  selector: 'app-family-edit-dialog',
  templateUrl: './family-edit-dialog.component.html',
  styleUrls: ['./family-edit-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
})
export class FamilyEditDialogComponent implements AfterViewInit {
  @ViewChild('sortOrderInput') sortOrderInput?: ElementRef<HTMLInputElement>;

  formData: { sortOrder: string; name: string; hexColor: string };
  formError = '';
  actionError = '';
  busy = false;

  constructor(
    private dialogRef: MatDialogRef<FamilyEditDialogComponent, FamilyEditDialogResult>,
    @Inject(MAT_DIALOG_DATA) public data: FamilyEditDialogData,
    private familyService: FamilyService,
    private confirmDialog: ConfirmDialogService,
  ) {
    const family = data.family;
    this.formData = family
      ? { sortOrder: family.sortOrder, name: family.name, hexColor: family.hexColor }
      : { sortOrder: '', name: '', hexColor: '#000000' };
  }

  ngAfterViewInit(): void {
    // The dialog's own autofocus lands on the close button; Sort Order is the
    // first field the admin types into, so focus it once the view exists.
    setTimeout(() => {
      const field = this.sortOrderInput?.nativeElement;
      if (!field) { return; }
      field.scrollIntoView({ block: 'center' });
      field.focus();
    });
  }

  async onSave(): Promise<void> {
    if (this.busy) {
      return;
    }
    const name = this.formData.name.trim();
    const hexColor = this.formData.hexColor.trim();
    const sortOrder = this.formData.sortOrder.trim();

    if (!name) {
      this.formError = 'Name is required';
      return;
    }

    if (!/^#[0-9A-Fa-f]{6}$/.test(hexColor)) {
      this.formError = 'Hex color must be in format #RRGGBB';
      return;
    }

    this.formError = '';
    this.actionError = '';
    this.busy = true;
    try {
      if (this.data.family) {
        await this.familyService.updateFamily(this.data.family.id, {
          name,
          hexColor,
          sortOrder,
          updatedAt: Date.now(),
        });
      } else {
        const family: Family = {
          id: this.familyService.createPushId(),
          name,
          hexColor,
          sortOrder,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await this.familyService.saveFamily(family);
      }
      this.dialogRef.close({ action: 'saved' });
    } catch (error) {
      this.actionError = this.writeFailure('save the family', error);
    } finally {
      this.busy = false;
    }
  }

  async onDelete(): Promise<void> {
    const family = this.data.family;
    if (!family || this.busy) {
      return;
    }
    const confirmed = await this.confirmDialog.confirm({
      title: 'Delete Family?',
      message: `Delete family ${family.name}? This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    this.actionError = '';
    this.busy = true;
    try {
      await this.familyService.deleteFamily(family.id);
      this.dialogRef.close({ action: 'deleted' });
    } catch (error) {
      this.actionError = this.writeFailure('delete the family', error);
    } finally {
      this.busy = false;
    }
  }

  onCancel(): void {
    this.dialogRef.close({ action: 'cancel' });
  }

  private writeFailure(action: string, error: unknown): string {
    const message = (error as Error)?.message || 'Unknown error';
    return `Could not ${action}: ${message}`;
  }
}
