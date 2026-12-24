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
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 25;

export interface RecipientEditDialogData {
  email: string | null;
  recipients: string[];
}

export interface RecipientEditDialogResult {
  saved: boolean;
}

@Component({
  selector: 'app-recipient-edit-dialog',
  templateUrl: './recipient-edit-dialog.component.html',
  styleUrls: ['./recipient-edit-dialog.component.scss'],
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
export class RecipientEditDialogComponent implements AfterViewInit {
  @ViewChild('emailInput') emailInput?: ElementRef<HTMLInputElement>;

  email: string;
  error = '';
  busy = false;
  private readonly originalEmail: string;

  constructor(
    private dialogRef: MatDialogRef<RecipientEditDialogComponent, RecipientEditDialogResult>,
    @Inject(MAT_DIALOG_DATA) public data: RecipientEditDialogData,
    private cloudFunctions: CloudFunctionsService,
    private confirmDialog: ConfirmDialogService,
  ) {
    this.originalEmail = data.email || '';
    this.email = data.email || '';
  }

  ngAfterViewInit(): void {
    // The dialog's own autofocus lands on the close button; the email field is
    // the first control the admin types into, so focus it once the view exists.
    setTimeout(() => this.emailInput?.nativeElement.focus());
  }

  onCancel(): void {
    this.dialogRef.close();
  }

  async onSave(): Promise<void> {
    if (this.busy) {
      return;
    }
    const isEditing = !!this.data.email;
    const email = this.email.trim().toLowerCase();
    this.error = '';
    if (!EMAIL_PATTERN.test(email)) {
      this.error = 'Enter a valid email address.';
      return;
    }
    if (isEditing && email === this.originalEmail) {
      this.dialogRef.close({ saved: true });
      return;
    }
    const originalIndex = this.data.recipients.indexOf(this.originalEmail);
    if ((!isEditing || originalIndex === -1) && this.data.recipients.length >= MAX_RECIPIENTS) {
      this.error = 'You can add up to 25 recipients.';
      return;
    }
    if (this.data.recipients.some((entry) => entry !== this.originalEmail && entry === email)) {
      this.error = 'That address is already on the list.';
      return;
    }
    const next = isEditing
      ? this.data.recipients.map((entry) => (entry === this.originalEmail ? email : entry))
      : [...this.data.recipients, email];
    this.busy = true;
    try {
      await this.cloudFunctions.updateAlertRecipients(next);
      this.dialogRef.close({ saved: true });
    } catch (err) {
      this.error = (err as Error)?.message || 'Could not save recipients.';
    } finally {
      this.busy = false;
    }
  }

  async onDelete(): Promise<void> {
    if (this.busy || !this.data.email) {
      return;
    }
    const confirmed = await this.confirmDialog.confirm({
      title: 'Remove Recipient?',
      message: `Remove ${this.originalEmail} from alert recipients? They will stop receiving new-account, recovery, and data-request alerts.`,
      confirmLabel: 'Remove recipient',
      destructive: true,
    });
    if (!confirmed || this.busy) {
      return;
    }
    this.busy = true;
    this.error = '';
    try {
      await this.cloudFunctions.updateAlertRecipients(
        this.data.recipients.filter((entry) => entry !== this.originalEmail),
      );
      this.dialogRef.close({ saved: true });
    } catch (err) {
      this.error = (err as Error)?.message || 'Could not save recipients.';
    } finally {
      this.busy = false;
    }
  }
}
