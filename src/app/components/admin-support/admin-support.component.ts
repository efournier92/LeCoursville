import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Subscription } from 'rxjs';
import { RtdbService } from 'src/app/services/rtdb.service';
import { RecipientEditDialogComponent, RecipientEditDialogResult } from 'src/app/components/recipient-edit-dialog/recipient-edit-dialog.component';

@Component({
  selector: 'app-admin-support',
  templateUrl: './admin-support.component.html',
  styleUrls: ['./admin-support.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminSupportComponent implements OnInit, OnDestroy {
  recipients: string[] = [];
  loading = true;
  error = '';
  status = '';

  private recipientsSub?: Subscription;

  constructor(
    private rtdb: RtdbService,
    private dialog: MatDialog,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.recipientsSub = this.rtdb
      .object<string[]>('config/adminAlertRecipients')
      .valueChanges()
      .subscribe({
        next: (value) => {
          this.recipients = (value ?? [])
            .map((email) => String(email).trim().toLowerCase())
            .filter((email) => !!email);
          this.loading = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this.error = 'Could not load alert recipients.';
          this.cdr.markForCheck();
        },
      });
  }

  ngOnDestroy(): void {
    this.recipientsSub?.unsubscribe();
  }

  openAddRecipient(): void {
    this.openRecipientEditor(null);
  }

  openRecipientEditor(email: string | null): void {
    const dialogRef = this.dialog.open<
      RecipientEditDialogComponent,
      { email: string | null; recipients: string[] },
      RecipientEditDialogResult
    >(RecipientEditDialogComponent, {
      data: { email, recipients: [...this.recipients] },
      width: '520px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'first-tabbable',
    });
    dialogRef.afterClosed().subscribe((result) => {
      if (result?.saved) {
        this.status = 'Saved. New alerts will use this list.';
        this.cdr.markForCheck();
      }
    });
  }

  onRowKeydown(event: KeyboardEvent, email: string): void {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.openRecipientEditor(email);
    }
  }
}
