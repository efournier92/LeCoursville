import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { RtdbService } from 'src/app/services/rtdb.service';
import { paginate, Page, pageRange } from 'src/app/admin/pagination';
import { formatAdminTimestamp } from '../shared/timestamp-format';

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

const VISIBLE_AUDIT_ACTIONS = new Set([
  'generate_reset_link',
  'generate_reset_link_failed',
  'generate_reset_link_resolve_raced',
  'close_request',
  'update_recipients',
  'recovery_attempt_denied',
]);

/** Absolute timestamps read `YYYY-MM-DD-HHmm` so audit rows align. */
export function formatAbsoluteTimestamp(createdAt: number): string {
  return formatAdminTimestamp(createdAt);
}

@Component({
  selector: 'app-admin-recovery',
  templateUrl: './admin-recovery.component.html',
  styleUrls: ['./admin-recovery.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminRecoveryComponent implements OnInit, OnDestroy {
  audit: RecoveryAuditEntry[] = [];
  auditLoadError = '';

  readonly pageSize = 10;
  auditPage = 1;

  private auditSub?: Subscription;

  constructor(private rtdb: RtdbService) {}

  ngOnInit(): void {
    this.loadAudit();
  }

  ngOnDestroy(): void {
    this.auditSub?.unsubscribe();
  }

  loadAudit(): void {
    this.auditLoadError = '';
    this.auditSub?.unsubscribe();
    this.auditSub = this.rtdb.list<RecoveryAuditEntry>('recoveryAudit').valueChanges().subscribe({
      next: entries => {
        this.audit = [...entries]
          .filter(entry => VISIBLE_AUDIT_ACTIONS.has(entry.action))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      },
      error: () => {
        this.auditLoadError = 'Could not load the audit trail.';
      },
    });
  }

  get auditPageData(): Page<RecoveryAuditEntry> {
    return paginate(this.audit, this.auditPage, this.pageSize);
  }

  get auditShowingRange(): string {
    return pageRange(this.auditPageData);
  }

  previousAuditPage(): void {
    this.auditPage = Math.max(1, this.auditPageData.page - 1);
  }

  nextAuditPage(): void {
    this.auditPage = Math.min(this.auditPageData.pageCount, this.auditPageData.page + 1);
  }

  formatTimestamp(createdAt: number): string {
    return formatAbsoluteTimestamp(createdAt);
  }

  auditActor(entry: RecoveryAuditEntry): string {
    // A denied recovery attempt has no authenticated actor, so fall back to the
    // address the locked-out person tried.
    return entry.actorEmail || entry.actorUid || entry.targetEmail || 'Unknown';
  }
}
