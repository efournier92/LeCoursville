import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewChild,
} from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { AccountEvent } from 'src/app/models/account-event';
import { DataRequest, DataRequestStatus } from 'src/app/models/data-request';
import { AuthRoles, isApprovedUser, User } from 'src/app/models/user';
import { AdminService } from 'src/app/services/admin.service';
import { AuthService } from 'src/app/services/auth.service';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { DataRequestsService } from 'src/app/services/data-requests.service';
import { RtdbService } from 'src/app/services/rtdb.service';
import { UserUpload } from 'src/app/models/user-upload';
import { UserUploadService } from 'src/app/services/user-upload.service';
import { formatAdminTimestamp } from '../shared/timestamp-format';

export interface RecoveryRequest {
  id: string;
  email: string;
  name?: string;
  alternateContact?: string | null;
  message?: string | null;
  status: string;
  createdAt: number;
}

interface RecoveryAuditEntry {
  action: string;
  requestId?: string;
  createdAt: number;
}

interface GeneratedResult {
  link: string;
  emailed: boolean;
  mintedAt: number;
}

interface DataRow extends DataRequest {
  source: 'data';
}

interface RecoveryRow extends RecoveryRequest {
  source: 'recovery';
}

/** A new account still waiting on admin approval; membership is the absence
 *  of roles.user, so these are the not-yet-approved users. */
export interface AccountRow {
  id: string;
  source: 'account';
  email: string;
  name?: string;
  status: string;
  createdAt: number;
  roles?: AuthRoles;
  approvedAt?: number;
  deniedAt?: number;
  authDeleted?: boolean;
  dbDeleted?: boolean;
}

/** A public upload still waiting on admin review; actions live on /admin/user-uploads. */
export interface UploadRow {
  id: string;
  source: 'upload';
  fileName: string;
  status: string;
  createdAt: number;
  uploaderName: string;
  eventName: string;
}

export type QueueRow = DataRow | RecoveryRow | AccountRow | UploadRow;

// Firebase password reset links expire one hour after the mint.
const RESET_LINK_TTL_MS = 60 * 60 * 1000;

@Component({
  selector: 'app-admin-data-requests',
  templateUrl: './admin-data-requests.component.html',
  styleUrls: ['./admin-data-requests.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminDataRequestsComponent implements OnInit, OnDestroy {
  dataRequests: DataRequest[] = [];
  recoveryRequests: RecoveryRequest[] = [];
  uploadRequests: UploadRow[] = [];
  allUsers: User[] = [];
  accountEvents: AccountEvent[] = [];
  isLoading = true;
  loadError = '';
  busy: Record<string, boolean> = {};
  actionError: Record<string, string> = {};
  approving: Record<string, boolean> = {};
  denying: Record<string, boolean> = {};

  reasons: Record<string, string> = {};
  emailAlternate: Record<string, boolean> = {};
  generated: Record<string, GeneratedResult> = {};
  errors: Record<string, string> = {};
  copied: Record<string, boolean> = {};
  copyErrors: Record<string, string> = {};
  generating: Record<string, boolean> = {};
  closing: Record<string, boolean> = {};
  audit: RecoveryAuditEntry[] = [];
  now = Date.now();

  sourceFilter: 'all' | 'data' | 'recovery' | 'account' | 'upload' = 'all';
  statusFilter = 'open';

  readonly sourceOptions: { value: 'all' | 'account' | 'data' | 'recovery' | 'upload'; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'account', label: 'Account' },
    { value: 'data', label: 'Data' },
    { value: 'recovery', label: 'Recovery' },
    { value: 'upload', label: 'Uploads' },
  ];

  selected: QueueRow | null = null;
  @ViewChild('rowModal') rowModal!: TemplateRef<unknown>;
  private modalRef: MatDialogRef<unknown> | null = null;

  private dataSub?: Subscription;
  private recoverySub?: Subscription;
  private uploadsSub?: Subscription;
  private usersSub?: Subscription;
  private accountEventsSub?: Subscription;
  private auditSub?: Subscription;
  private clockTimer?: ReturnType<typeof setInterval>;
  private deepLinkHandled = false;

  constructor(
    private dataRequestsService: DataRequestsService,
    private rtdb: RtdbService,
    private cloudFunctions: CloudFunctionsService,
    private confirmDialog: ConfirmDialogService,
    private authService: AuthService,
    private adminService: AdminService,
    private userUploadService: UserUploadService,
    private dialog: MatDialog,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    this.dataSub = this.dataRequestsService.requests$().subscribe({
      next: requests => {
        this.dataRequests = requests;
        this.isLoading = false;
      },
      error: () => {
        this.loadError = 'Could not load data requests.';
        this.isLoading = false;
      },
    });
    this.recoverySub = this.rtdb.list<RecoveryRequest>('recoveryRequests').valueChanges().subscribe({
      next: requests => {
        this.recoveryRequests = requests;
        this.isLoading = false;
      },
      error: () => {
        this.loadError = 'Could not load recovery requests.';
        this.isLoading = false;
      },
    });
    this.uploadsSub = this.userUploadService.allUploads$.subscribe({
      next: (uploads: UserUpload[]) => {
        this.uploadRequests = uploads
          .filter(upload => upload.status === 'pending')
          .map(upload => ({
            id: upload.id,
            source: 'upload' as const,
            fileName: upload.fileName,
            status: upload.status,
            createdAt: this.toMillis(upload.dateAdded),
            uploaderName:
              upload.uploader?.name || upload.uploader?.email || upload.uploader?.anonymousId || 'Anonymous',
            eventName: upload.eventName || '',
          }));
        this.isLoading = false;
      },
      // userUploads is admin-only; a denial must never break the request queue.
      error: () => {
        this.isLoading = false;
      },
    });
    this.auditSub = this.rtdb.list<RecoveryAuditEntry>('recoveryAudit').valueChanges().subscribe({
      next: entries => {
        this.audit = entries;
      },
    });
    this.usersSub = this.adminService.allUsersObservable.subscribe({
      next: (users: User[]) => {
        // The service seeds the stream with an empty object; wait for the list.
        if (!Array.isArray(users)) {
          return;
        }
        this.allUsers = users;
        this.isLoading = false;
        this.openDeepLinkedAccount();
      },
      // users is super-only; a denial must never break the request queue.
      error: () => {
        this.isLoading = false;
      },
    });
    this.accountEventsSub = this.rtdb.list<AccountEvent>('accountEvents').valueChanges().subscribe({
      next: events => {
        this.accountEvents = events;
        this.isLoading = false;
        this.openDeepLinkedAccount();
      },
      // accountEvents is super-read only; a denial must never break the request queue.
      error: () => {
        this.isLoading = false;
      },
    });
    this.clockTimer = setInterval(() => this.now = Date.now(), 30000);
  }

  ngOnDestroy(): void {
    clearInterval(this.clockTimer);
    this.dataSub?.unsubscribe();
    this.recoverySub?.unsubscribe();
    this.uploadsSub?.unsubscribe();
    this.usersSub?.unsubscribe();
    this.accountEventsSub?.unsubscribe();
    this.auditSub?.unsubscribe();
    this.modalRef?.close();
  }

  /** Accounts that have never been granted membership. */
  get pendingAccounts(): User[] {
    return this.allUsers.filter(user => !isApprovedUser(user));
  }

  get queueRows(): QueueRow[] {
    return this.combinedRows
      .filter(row => this.sourceFilter === 'all' || row.source === this.sourceFilter)
      .filter(row => this.statusFilter === 'all' || this.matchesStatus(row, this.statusFilter))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  get hasAnyRows(): boolean {
    return this.combinedRows.length > 0;
  }

  /** Counts every status across all sources so the chip total never filters itself. */
  statusCount(status: string): number {
    if (status === 'all') {
      return this.combinedRows.length;
    }
    return this.combinedRows.filter(row => this.matchesStatus(row, status)).length;
  }

  /** Open covers open and pending rows; Resolved covers resolved, closed, approved and denied. */
  private matchesStatus(row: QueueRow, filter: string): boolean {
    const target = filter.toLowerCase();
    const actual = row.status?.toLowerCase();
    if (target === 'open') {
      return actual === 'open' || actual === 'pending';
    }
    if (target === 'resolved') {
      return actual === 'resolved' || actual === 'closed' || actual === 'approved' || actual === 'denied';
    }
    return actual === target;
  }

  readonly statusOptions = ['open', 'resolved', 'all'];

  private get combinedAccountRows(): AccountRow[] {
    const accounts = new Map<string, AccountRow>();
    for (const event of this.accountEvents) {
      accounts.set(event.id, {
        id: event.id,
        source: 'account',
        email: event.email,
        name: event.name,
        status: event.status,
        createdAt: this.toMillis(event.createdAt),
        approvedAt: event.approvedAt,
        deniedAt: event.deniedAt,
        authDeleted: event.authDeleted,
        dbDeleted: event.dbDeleted,
      });
    }
    for (const user of this.pendingAccounts) {
      const existing = accounts.get(user.id);
      accounts.set(user.id, {
        ...existing,
        id: user.id,
        source: 'account',
        email: user.email,
        name: user.name,
        status: 'pending',
        createdAt: existing?.createdAt || this.toMillis(user.dateRegistered),
        roles: user.roles,
      });
    }
    for (const user of this.allUsers) {
      if (!isApprovedUser(user)) {
        continue;
      }
      const existing = accounts.get(user.id);
      if (!existing) {
        continue;
      }
      accounts.set(user.id, {
        ...existing,
        email: user.email,
        name: user.name,
        roles: user.roles,
        status: 'approved',
      });
    }
    return Array.from(accounts.values());
  }

  private get combinedRows(): QueueRow[] {
    const data: QueueRow[] = this.dataRequests.map(request => ({ ...request, source: 'data' as const }));
    const recovery: QueueRow[] = this.recoveryRequests.map(request => ({ ...request, source: 'recovery' as const }));
    const accounts: QueueRow[] = this.combinedAccountRows;
    const uploads: QueueRow[] = this.uploadRequests;
    return [...data, ...recovery, ...accounts, ...uploads];
  }

  get selectedRow(): QueueRow | null {
    if (!this.selected) {
      return null;
    }
    // Resolve against every row, not the filtered queue, so a status change
    // while the detail modal is open (for example Close under the Open filter)
    // keeps the modal populated instead of blanking it.
    return this.combinedRows.find(row => row.source === this.selected!.source && row.id === this.selected!.id) ?? null;
  }

  get selectedData(): DataRow | null {
    const row = this.selectedRow;
    return row && row.source === 'data' ? row : null;
  }

  get selectedRecovery(): RecoveryRow | null {
    const row = this.selectedRow;
    return row && row.source === 'recovery' ? row : null;
  }

  get selectedAccount(): AccountRow | null {
    const row = this.selectedRow;
    return row && row.source === 'account' ? row : null;
  }

  get selectedUpload(): UploadRow | null {
    const row = this.selectedRow;
    return row && row.source === 'upload' ? row : null;
  }

  sourceLabel(row: QueueRow): string {
    if (row.source === 'data') {
      return 'Data';
    }
    if (row.source === 'recovery') {
      return 'Recovery';
    }
    return row.source === 'upload' ? 'Upload' : 'Account';
  }

  rowEmail(row: QueueRow): string {
    if (row.source === 'data') {
      return row.contact;
    }
    return row.source === 'upload' ? row.uploaderName : row.email;
  }

  rowMessage(row: QueueRow): string {
    if (row.source === 'data') {
      return row.description;
    }
    if (row.source === 'recovery') {
      return row.message || '';
    }
    if (row.source === 'upload') {
      return row.fileName;
    }
    if (row.status === 'approved') {
      return row.name ? `${row.name} created account - approved` : 'New account approved';
    }
    if (row.status === 'denied') {
      return row.name
        ? `${row.name} created account - denied; profile and sign-in deleted`
        : 'New account denied; profile and sign-in deleted';
    }
    return row.name ? `${row.name} created account` : 'New account created';
  }

  openRow(row: QueueRow): void {
    this.selected = row;
    this.modalRef = this.dialog.open(this.rowModal, {
      width: '560px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: false,
    });
    this.modalRef.afterClosed().subscribe(() => {
      this.selected = null;
      this.modalRef = null;
    });
  }

  closeModal(): void {
    this.modalRef?.close();
  }

  /** Opens the account named by the ?account= deep link, once. */
  private openDeepLinkedAccount(): void {
    if (this.deepLinkHandled) {
      return;
    }
    const accountId = this.route.snapshot.queryParamMap.get('account');
    if (!accountId) {
      return;
    }
    const account = this.combinedAccountRows.find(candidate => candidate.id === accountId);
    // Not loaded yet: leave the flag unset so a later emit can match.
    if (!account) {
      return;
    }
    this.deepLinkHandled = true;
    this.sourceFilter = 'all';
    this.statusFilter = 'all';
    this.openRow(account);
  }

  async close(request: DataRequest): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Close Request?',
      message: 'Closing ends the request. You can reopen it if this was a mistake.',
      confirmLabel: 'Close',
      confirmTestId: 'admin-data-request-close-confirm',
    });
    if (confirmed) {
      await this.setStatus(request, 'closed');
    }
  }

  async reopen(request: DataRequest): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Reopen Request?',
      message: 'Reopening restores the open state.',
      confirmLabel: 'Reopen',
      confirmTestId: 'admin-data-request-reopen-confirm',
    });
    if (confirmed) {
      await this.setStatus(request, 'open');
    }
  }

  async approve(account: AccountRow): Promise<void> {
    if (this.approving[account.id]) {
      return;
    }
    const confirmed = await this.confirmDialog.confirm({
      title: 'Approve Account?',
      message: `Approve ${account.email}? They will get member access right away.`,
      confirmLabel: 'Approve',
    });
    if (!confirmed) {
      return;
    }
    this.approving[account.id] = true;
    this.actionError[account.id] = '';
    try {
      await this.adminService.changeUserRole(account.id, {
        user: true,
        admin: account.roles?.admin === true,
        super: account.roles?.super === true,
      });
      this.closeModal();
    } catch (error) {
      this.actionError[account.id] = (error as Error)?.message || 'Could not approve the account.';
    } finally {
      this.approving[account.id] = false;
    }
  }

  async deny(account: AccountRow): Promise<void> {
    if (this.denying[account.id]) {
      return;
    }
    const confirmed = await this.confirmDialog.confirm({
      title: 'Deny Account?',
      message: `Deny ${account.email}? This permanently deletes their profile and sign-in account.`,
      confirmLabel: 'Deny',
      destructive: true,
      confirmTestId: 'admin-account-deny-confirm',
    });
    if (!confirmed) {
      return;
    }
    this.denying[account.id] = true;
    this.actionError[account.id] = '';
    try {
      await this.adminService.deleteUser({ id: account.id });
      this.closeModal();
    } catch (error) {
      this.actionError[account.id] = (error as Error)?.message || 'Could not deny the account.';
    } finally {
      this.denying[account.id] = false;
    }
  }

  canGenerate(request: RecoveryRequest): boolean {
    return request.status === 'open' && (this.reasons[request.id] || '').trim().length > 0;
  }

  reasonHint(request: RecoveryRequest): string {
    return request.status === 'open'
      ? 'Enter a reason to generate a reset link.'
      : 'Only open requests can generate a reset link.';
  }

  /** Resolved and closed rows are terminal; open and stale pending rows stay closable. */
  // minimalist: a fresh pending row is enabled too and the callable rejects it;
  // upgrade by mirroring the function's RECOVERY_LOCK_TTL_MS once it is shared.
  canClose(request: RecoveryRequest): boolean {
    return request.status !== 'resolved' && request.status !== 'closed';
  }

  /** The reset link can only be emailed when the alternate contact is an email. */
  isEmailAlternate(contact: string | null | undefined): boolean {
    return typeof contact === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.trim());
  }

  async generate(request: RecoveryRequest): Promise<void> {
    if (this.generating[request.id]) {
      return;
    }
    const reason = (this.reasons[request.id] || '').trim();
    if (!reason) {
      return;
    }
    const account = request.name && request.name !== request.email
      ? `${request.name} (${request.email})`
      : request.email;
    const confirmed = await this.confirmDialog.confirm({
      title: 'Generate Reset Link?',
      message: `Generate a password reset link for ${account}?`,
      confirmLabel: 'Generate',
    });
    if (!confirmed) {
      return;
    }
    this.generating[request.id] = true;
    this.errors[request.id] = '';
    try {
      const emailAlternateContact =
        this.emailAlternate[request.id] === true && this.isEmailAlternate(request.alternateContact);
      const { data } = await this.cloudFunctions.adminGenerateResetLink({
        requestId: request.id,
        email: request.email,
        reason,
        ...(emailAlternateContact ? { emailAlternateContact: true } : {}),
      }) as { data: { link: string; emailed: boolean } };
      this.generated[request.id] = { link: data.link, emailed: data.emailed, mintedAt: Date.now() };
    } catch (error) {
      this.errors[request.id] = (error as Error)?.message || 'Failed to generate reset link.';
    } finally {
      this.generating[request.id] = false;
    }
  }

  async markClosed(request: RecoveryRequest): Promise<void> {
    if (this.closing[request.id]) {
      return;
    }
    const confirmed = await this.confirmDialog.confirm({
      title: 'Mark Request Closed?',
      message: `Close the recovery request for ${request.email} without generating a reset link?`,
      confirmLabel: 'Yes',
      cancelLabel: 'Cancel',
      destructive: true,
    });
    if (confirmed) {
      await this.confirmClose(request);
    }
  }

  async copyLink(link: string, requestId: string): Promise<void> {
    this.copyErrors[requestId] = '';
    try {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(link);
        } catch {
          this.copyFallback(link);
        }
      } else {
        this.copyFallback(link);
      }
      this.copied[requestId] = true;
      setTimeout(() => {
        this.copied[requestId] = false;
      }, 2000);
    } catch {
      this.copyErrors[requestId] = 'Could not copy the link. Select it and copy manually.';
    }
  }

  expiryLabel(requestId: string): string {
    const mint = this.resetMintAt(requestId);
    if (!mint) {
      return 'Expires about an hour after generation';
    }
    return this.isLinkExpired(requestId)
      ? 'Expired - generate a new link'
      : `Expires ${this.formatTimestamp(mint + RESET_LINK_TTL_MS)}`;
  }

  isLinkExpired(requestId: string): boolean {
    const mint = this.resetMintAt(requestId);
    return mint > 0 && this.now - mint >= RESET_LINK_TTL_MS;
  }

  formatTimestamp(createdAt: number): string {
    return formatAdminTimestamp(createdAt);
  }

  private toMillis(value: Date | number | string | null | undefined): number {
    if (value == null) {
      return 0;
    }
    if (typeof value === 'number') {
      return value;
    }
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  private resetMintAt(requestId: string): number {
    const audited = this.audit
      .filter(entry => entry.action === 'generate_reset_link' && entry.requestId === requestId)
      .reduce((latest, entry) => Math.max(latest, entry.createdAt || 0), 0);
    return audited || this.generated[requestId]?.mintedAt || 0;
  }

  private async confirmClose(request: RecoveryRequest): Promise<void> {
    this.closing[request.id] = true;
    this.errors[request.id] = '';
    try {
      const reason = (this.reasons[request.id] || '').trim();
      await this.cloudFunctions.closeRecoveryRequest({
        requestId: request.id,
        reason: reason || undefined,
      });
    } catch (error) {
      this.errors[request.id] = (error as Error)?.message || 'Failed to close request.';
    } finally {
      this.closing[request.id] = false;
    }
  }

  private async run(request: DataRequest, fallback: string, action: () => Promise<void>): Promise<void> {
    if (this.busy[request.id]) {
      return;
    }
    this.busy[request.id] = true;
    this.actionError[request.id] = '';
    try {
      await action();
    } catch (error) {
      this.actionError[request.id] = (error as Error)?.message || fallback;
    } finally {
      this.busy[request.id] = false;
    }
  }

  private async setStatus(request: DataRequest, status: DataRequestStatus): Promise<void> {
    if (this.busy[request.id]) {
      return;
    }
    await this.run(request, 'Could not update the request.',
      () => this.dataRequestsService.setStatus(request.id, status, this.actorUid()));
  }

  private actorUid(): string {
    return this.authService.getCachedUser()?.id || '';
  }

  private copyFallback(link: string): void {
    const textarea = document.createElement('textarea');
    let copied = false;
    try {
      textarea.value = link;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      copied = document.execCommand('copy');
    } finally {
      textarea.remove();
    }
    if (!copied) {
      throw new Error('Clipboard copy is unavailable.');
    }
  }
}
