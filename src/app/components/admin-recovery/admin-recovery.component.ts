import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { RtdbService } from 'src/app/services/rtdb.service';
import { paginate, Page, pageRange } from 'src/app/admin/pagination';

interface RecoveryAuditEntry {
  id?: string;
  action: string;
  actorUid?: string;
  actorEmail?: string;
  targetEmail?: string;
  requestId?: string;
  reason?: string;
  createdAt: number;
}

/** Absolute timestamps read `YYYY-MM-DD HH:mm` so audit rows align. */
export function formatAbsoluteTimestamp(createdAt: number): string {
  if (!createdAt) {
    return '';
  }
  const date = new Date(createdAt);
  const pad = (value: number): string => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

@Component({
  selector: 'app-admin-recovery',
  templateUrl: './admin-recovery.component.html',
  styleUrls: ['./admin-recovery.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminRecoveryComponent implements OnInit, OnDestroy {
  recipients: string[] = [];
  newRecipient = '';
  recipientsBusy = false;
  recipientsError = '';
  audit: RecoveryAuditEntry[] = [];
  recipientsLoading = true;
  recipientsLoadError = '';
  auditLoadError = '';

  readonly pageSize = 10;
  recipientsPage = 1;
  auditPage = 1;

  private recipientsSub?: Subscription;
  private auditSub?: Subscription;

  constructor(
    private rtdb: RtdbService,
    private cloudFunctions: CloudFunctionsService,
    private confirmDialog: ConfirmDialogService,
  ) {}

  ngOnInit(): void {
    this.loadRecipients();
    this.loadAudit();
  }

  ngOnDestroy(): void {
    this.recipientsSub?.unsubscribe();
    this.auditSub?.unsubscribe();
  }

  loadRecipients(): void {
    this.recipientsLoading = true;
    this.recipientsLoadError = '';
    this.recipientsSub?.unsubscribe();
    this.recipientsSub = this.rtdb.object<unknown>('config/adminAlertRecipients')
      .valueChanges()
      .subscribe({
        next: value => {
          this.recipients = this.normalizeRecipients(value);
          this.recipientsLoading = false;
        },
        error: () => {
          this.recipientsLoadError = 'Could not load alert recipients.';
          this.recipientsLoading = false;
        },
      });
  }

  loadAudit(): void {
    this.auditLoadError = '';
    this.auditSub?.unsubscribe();
    this.auditSub = this.rtdb.list<RecoveryAuditEntry>('recoveryAudit').valueChanges().subscribe({
      next: entries => {
        this.audit = [...entries].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      },
      error: () => {
        this.auditLoadError = 'Could not load the audit trail.';
      },
    });
  }

  get recipientPageData(): Page<string> {
    return paginate(this.recipients, this.recipientsPage, this.pageSize);
  }

  get recipientShowingRange(): string {
    return pageRange(this.recipientPageData);
  }

  get auditPageData(): Page<RecoveryAuditEntry> {
    return paginate(this.audit, this.auditPage, this.pageSize);
  }

  get auditShowingRange(): string {
    return pageRange(this.auditPageData);
  }

  previousRecipientsPage(): void {
    this.recipientsPage = Math.max(1, this.recipientPageData.page - 1);
  }

  nextRecipientsPage(): void {
    this.recipientsPage = Math.min(this.recipientPageData.pageCount, this.recipientPageData.page + 1);
  }

  previousAuditPage(): void {
    this.auditPage = Math.max(1, this.auditPageData.page - 1);
  }

  nextAuditPage(): void {
    this.auditPage = Math.min(this.auditPageData.pageCount, this.auditPageData.page + 1);
  }

  addRecipient(): void {
    const email = this.newRecipient.trim().toLowerCase();
    if (!this.isValidEmail(email)) {
      this.recipientsError = 'Enter a valid email address.';
      return;
    }
    if (this.recipients.includes(email)) {
      this.newRecipient = '';
      return;
    }
    this.saveRecipients([...this.recipients, email]);
  }

  async removeRecipient(email: string): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Remove Recipient?',
      message: `Remove ${email} from the recovery alert recipients? They will stop receiving recovery alerts.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    await this.saveRecipients(this.recipients.filter(recipient => recipient !== email));
  }

  formatTimestamp(createdAt: number): string {
    return formatAbsoluteTimestamp(createdAt);
  }

  auditActor(entry: RecoveryAuditEntry): string {
    // A denied recovery attempt has no authenticated actor, so fall back to the
    // address the locked-out person tried.
    return entry.actorEmail || entry.actorUid || entry.targetEmail || 'Unknown';
  }

  private async saveRecipients(emails: string[]): Promise<void> {
    this.recipientsBusy = true;
    this.recipientsError = '';
    try {
      await this.cloudFunctions.updateAlertRecipients(emails);
      this.recipients = emails;
      this.newRecipient = '';
    } catch (error) {
      this.recipientsError = (error as Error)?.message || 'Failed to update recipients.';
    } finally {
      this.recipientsBusy = false;
    }
  }

  private isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  /** Mirrors the function's normalization: array, index object, or legacy address->bool map. */
  private normalizeRecipients(value: unknown): string[] {
    const entries: Array<[string | null, unknown]> = Array.isArray(value)
      ? value.map(entry => [null, entry] as [null, unknown])
      : value && typeof value === 'object'
        ? Object.entries(value as Record<string, unknown>)
        : [];
    const addresses = entries.map(([key, entry]) =>
      typeof entry === 'string' ? entry : entry === true && key ? key : '');
    return [...new Set(addresses.map(entry => entry.trim()).filter(Boolean))];
  }
}