import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { RtdbService } from 'src/app/services/rtdb.service';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 25;

@Component({
  selector: 'app-admin-support',
  templateUrl: './admin-support.component.html',
  styleUrls: ['./admin-support.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminSupportComponent implements OnInit, OnDestroy {
  recipients: string[] = [];
  draft = '';
  loading = true;
  saving = false;
  error = '';
  status = '';

  private recipientsSub?: Subscription;

  constructor(
    private rtdb: RtdbService,
    private cloudFunctions: CloudFunctionsService,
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

  get draftValid(): boolean {
    return EMAIL_PATTERN.test(this.draft.trim());
  }

  async addRecipient(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.status = '';
    const email = this.draft.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      this.error = 'Enter a valid email address.';
      return;
    }
    if (this.recipients.includes(email)) {
      this.error = 'That address is already on the list.';
      return;
    }
    if (this.recipients.length >= MAX_RECIPIENTS) {
      this.error = 'You can add up to 25 recipients.';
      return;
    }
    if (await this.persistRecipients([...this.recipients, email])) {
      this.draft = '';
      this.status = 'Saved. New alerts will use this list.';
      this.cdr.markForCheck();
    }
  }

  async removeRecipient(email: string): Promise<void> {
    if (this.saving) {
      return;
    }
    const next = this.recipients.filter((entry) => entry !== email);
    if (await this.persistRecipients(next)) {
      this.status = 'Saved. New alerts will use this list.';
      this.cdr.markForCheck();
    }
  }

  private async persistRecipients(next: string[]): Promise<boolean> {
    this.saving = true;
    this.error = '';
    this.status = '';
    try {
      await this.cloudFunctions.updateAlertRecipients(next);
      this.recipients = next;
      return true;
    } catch (error) {
      this.error = (error as Error)?.message || 'Could not save recipients.';
      return false;
    } finally {
      this.saving = false;
      this.cdr.markForCheck();
    }
  }
}
