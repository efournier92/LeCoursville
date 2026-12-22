import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { NEVER, Observable, of } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AdminDataRequestsComponent } from './admin-data-requests.component';
import { AccountEvent } from 'src/app/models/account-event';
import { DataRequest } from 'src/app/models/data-request';
import { User } from 'src/app/models/user';
import { AdminService } from 'src/app/services/admin.service';
import { AuthService } from 'src/app/services/auth.service';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { DataRequestsService } from 'src/app/services/data-requests.service';
import { RtdbService } from 'src/app/services/rtdb.service';
import { UserUpload } from 'src/app/models/user-upload';
import { UserUploadService } from 'src/app/services/user-upload.service';

describe('AdminDataRequestsComponent', () => {
  let fixture: ComponentFixture<AdminDataRequestsComponent>;
  let component: AdminDataRequestsComponent;
  let dataStream: Observable<DataRequest[]>;
  let recoveryStream: Observable<any[]>;
  let uploadsStream: Observable<UserUpload[]>;
  let usersStream: Observable<User[]>;
  let accountEventsStream: Observable<AccountEvent[]>;
  let setStatus: jasmine.Spy;
  let changeUserRole: jasmine.Spy;
  let deleteUser: jasmine.Spy;
  let cloudFunctions: jasmine.SpyObj<CloudFunctionsService>;
  let confirmSpy: jasmine.Spy;
  let dialog: jasmine.SpyObj<MatDialog>;

  const dataRequest: DataRequest = {
    id: 'data-1',
    contact: 'data@example.test',
    description: 'A data request',
    status: 'open',
    createdAt: 1000,
  };
  const recoveryRequest = {
    id: 'recovery-1',
    email: 'locked@example.test',
    name: 'Locked Out',
    alternateContact: 'backup@example.test',
    status: 'open',
    createdAt: 2000,
  };
  const pendingUser = {
    id: 'pending-1',
    name: 'Pending Person',
    email: 'pending@example.test',
    roles: {},
    dateRegistered: 3000,
    dateLastActive: 3000,
  } as unknown as User;
  const approvedUser = {
    id: 'approved-1',
    name: 'Approved Person',
    email: 'approved@example.test',
    roles: { user: true },
    dateRegistered: 500,
    dateLastActive: 500,
  } as unknown as User;
  const pendingUpload = {
    id: 'upload-1',
    fileName: 'pending.png',
    status: 'pending',
    dateAdded: 4000,
    eventName: 'Reunion',
    uploader: { name: 'Uploader' },
  } as unknown as UserUpload;

  function configure(): void {
    const rtdb = {
      list: (path: string) => ({
        valueChanges: () => (
          path === 'recoveryRequests' ? recoveryStream
            : path === 'accountEvents' ? accountEventsStream
              : of([])
        ),
      }),
    } as unknown as RtdbService;

    TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [AdminDataRequestsComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: DataRequestsService, useValue: { requests$: () => dataStream, setStatus } },
        { provide: RtdbService, useValue: rtdb },
        { provide: CloudFunctionsService, useValue: cloudFunctions },
        { provide: ConfirmDialogService, useValue: { confirm: confirmSpy } },
        { provide: AuthService, useValue: { getCachedUser: () => ({ id: 'admin-1' }) } },
        { provide: AdminService, useValue: { get allUsersObservable() { return usersStream; }, changeUserRole, deleteUser } },
        { provide: UserUploadService, useValue: { get allUploads$() { return uploadsStream; } } },
        { provide: MatDialog, useValue: dialog },
      ],
    });
    fixture = TestBed.createComponent(AdminDataRequestsComponent);
    component = fixture.componentInstance;
  }

  beforeEach(() => {
    dataStream = of([dataRequest]);
    recoveryStream = of([recoveryRequest]);
    uploadsStream = of([]);
    usersStream = of([]);
    accountEventsStream = of([]);
    setStatus = jasmine.createSpy('setStatus').and.returnValue(Promise.resolve());
    changeUserRole = jasmine.createSpy('changeUserRole').and.returnValue(Promise.resolve());
    deleteUser = jasmine.createSpy('deleteUser').and.returnValue(Promise.resolve());
    confirmSpy = jasmine.createSpy('confirm').and.returnValue(Promise.resolve(true));
    cloudFunctions = jasmine.createSpyObj('CloudFunctionsService', [
      'adminGenerateResetLink',
      'closeRecoveryRequest',
    ]);
    cloudFunctions.adminGenerateResetLink.and.returnValue(
      Promise.resolve({ data: { link: 'https://example.test/reset', emailed: false } }),
    );
    cloudFunctions.closeRecoveryRequest.and.returnValue(Promise.resolve());
    dialog = jasmine.createSpyObj('MatDialog', ['open']);
    dialog.open.and.returnValue({ afterClosed: () => NEVER, close: () => undefined } as any);
    configure();
  });

  it('merges data and recovery requests into one queue, newest first', () => {
    fixture.detectChanges();

    expect(component.queueRows.length).toBe(2);
    expect(component.queueRows[0]).toEqual(jasmine.objectContaining({ id: 'recovery-1', source: 'recovery' }));
    expect(component.queueRows[1]).toEqual(jasmine.objectContaining({ id: 'data-1', source: 'data' }));
  });

  it('renders one table with Source, Message, and both row sources', () => {
    fixture.detectChanges();

    const table = fixture.nativeElement.querySelector('table.admin-table');
    expect(table).toBeTruthy();
    expect(table.textContent).toContain('Source');
    expect(table.textContent).toContain('Message');
    expect(fixture.nativeElement.querySelectorAll('.data-request-row').length).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('.recovery-row').length).toBe(1);
  });

  it('does not render inline row action buttons', () => {
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('tbody [data-testid="admin-data-request-close"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('tbody [data-testid="admin-recovery-generate"]')).toBeNull();
  });

  it('selects a row and opens the detail dialog', () => {
    fixture.detectChanges();

    component.openRow(component.queueRows[0]);

    expect(component.selectedRow?.id).toBe('recovery-1');
    expect(dialog.open).toHaveBeenCalled();
  });

  it('closes a data request from the detail action', async () => {
    fixture.detectChanges();

    await component.close(dataRequest);

    expect(setStatus).toHaveBeenCalledWith('data-1', 'closed', 'admin-1');
  });

  it('generates a reset link from the detail action, emailing the alternate when checked', async () => {
    fixture.detectChanges();
    component.reasons[recoveryRequest.id] = 'locked out';

    await component.generate(recoveryRequest);
    expect(cloudFunctions.adminGenerateResetLink).toHaveBeenCalledWith({
      requestId: recoveryRequest.id,
      email: recoveryRequest.email,
      reason: 'locked out',
    });
    expect(component.generated[recoveryRequest.id]?.link).toBe('https://example.test/reset');

    component.emailAlternate[recoveryRequest.id] = true;
    await component.generate(recoveryRequest);
    expect(cloudFunctions.adminGenerateResetLink).toHaveBeenCalledWith({
      requestId: recoveryRequest.id,
      email: recoveryRequest.email,
      reason: 'locked out',
      emailAlternateContact: true,
    });
  });

  it('does not email a phone alternate contact even when the toggle is set', async () => {
    fixture.detectChanges();
    component.reasons[recoveryRequest.id] = 'locked out';
    component.emailAlternate[recoveryRequest.id] = true;

    await component.generate({ ...recoveryRequest, alternateContact: '+1 555 0100' });

    expect(cloudFunctions.adminGenerateResetLink).toHaveBeenCalledWith({
      requestId: recoveryRequest.id,
      email: recoveryRequest.email,
      reason: 'locked out',
    });
  });

  it('closes a recovery request from the detail action after confirmation', async () => {
    fixture.detectChanges();
    component.reasons[recoveryRequest.id] = 'verified';

    await component.markClosed(recoveryRequest);

    expect(confirmSpy).toHaveBeenCalledWith(jasmine.objectContaining({ title: 'Mark Request Closed?' }));
    expect(cloudFunctions.closeRecoveryRequest).toHaveBeenCalledWith({
      requestId: recoveryRequest.id,
      reason: 'verified',
    });
  });

  it('lists pending accounts in the queue and excludes approved users', () => {
    fixture.detectChanges();
    component.allUsers = [pendingUser, approvedUser];

    expect(component.pendingAccounts.map(user => user.id)).toEqual(['pending-1']);
    const accountRow = component.queueRows.find(row => row.source === 'account');
    expect(accountRow).toEqual(jasmine.objectContaining({
      id: 'pending-1',
      source: 'account',
      status: 'pending',
      createdAt: 3000,
    }));
    expect(component.queueRows.some(row => row.id === 'approved-1')).toBe(false);
  });

  it('lists pending uploads as Upload source rows', () => {
    uploadsStream = of([pendingUpload, { ...pendingUpload, id: 'upload-2', status: 'approved' } as UserUpload]);
    fixture.detectChanges();

    const uploadRow = component.queueRows.find(row => row.source === 'upload');
    expect(uploadRow).toEqual(jasmine.objectContaining({
      id: 'upload-1',
      source: 'upload',
      fileName: 'pending.png',
      status: 'pending',
      createdAt: 4000,
      uploaderName: 'Uploader',
      eventName: 'Reunion',
    }));
    expect(component.queueRows.some(row => row.id === 'upload-2')).toBe(false);

    const rendered = fixture.nativeElement.querySelectorAll('.upload-row');
    expect(rendered.length).toBe(1);
    expect(rendered[0].textContent).toContain('Upload');
    expect(rendered[0].textContent).toContain('pending.png');
  });

  it('approves a pending account by granting membership and preserving other roles', async () => {
    fixture.detectChanges();

    await component.approve({
      id: 'pending-1',
      source: 'account',
      email: 'pending@example.test',
      name: 'Pending Person',
      status: 'pending',
      createdAt: 3000,
      roles: {},
    });

    expect(confirmSpy).toHaveBeenCalledWith(jasmine.objectContaining({ title: 'Approve Account?' }));
    expect(changeUserRole).toHaveBeenCalledWith('pending-1', { user: true, admin: false, super: false });
  });

  it('does not approve when the confirmation is cancelled', async () => {
    confirmSpy.and.returnValue(Promise.resolve(false));
    fixture.detectChanges();

    await component.approve({
      id: 'pending-1',
      source: 'account',
      email: 'pending@example.test',
      status: 'pending',
      createdAt: 3000,
      roles: {},
    });

    expect(changeUserRole).not.toHaveBeenCalled();
  });

  it('denies a pending account by deleting the user and closing the modal', async () => {
    fixture.detectChanges();
    const closeSpy = jasmine.createSpy('close');
    (component as any).modalRef = { close: closeSpy };

    await component.deny({
      id: 'pending-1',
      source: 'account',
      email: 'pending@example.test',
      status: 'pending',
      createdAt: 3000,
      roles: {},
    });

    expect(confirmSpy).toHaveBeenCalledWith(jasmine.objectContaining({
      title: 'Deny Account?',
      confirmLabel: 'Deny',
      destructive: true,
      confirmTestId: 'admin-account-deny-confirm',
    }));
    expect(deleteUser).toHaveBeenCalledWith({ id: 'pending-1' });
    expect(closeSpy).toHaveBeenCalled();
  });

  it('does not deny when the confirmation is cancelled', async () => {
    confirmSpy.and.returnValue(Promise.resolve(false));
    fixture.detectChanges();
    const closeSpy = jasmine.createSpy('close');
    (component as any).modalRef = { close: closeSpy };

    await component.deny({
      id: 'pending-1',
      source: 'account',
      email: 'pending@example.test',
      status: 'pending',
      createdAt: 3000,
      roles: {},
    });

    expect(deleteUser).not.toHaveBeenCalled();
    expect(closeSpy).not.toHaveBeenCalled();
  });

  it('reports a delete failure and keeps the modal open', async () => {
    deleteUser.and.returnValue(Promise.reject(new Error('delete failed')));
    fixture.detectChanges();
    const closeSpy = jasmine.createSpy('close');
    (component as any).modalRef = { close: closeSpy };

    await component.deny({
      id: 'pending-1',
      source: 'account',
      email: 'pending@example.test',
      status: 'pending',
      createdAt: 3000,
      roles: {},
    });

    expect(component.actionError['pending-1']).toBe('delete failed');
    expect(closeSpy).not.toHaveBeenCalled();
  });

  it('filters the queue by source', () => {
    fixture.detectChanges();
    component.dataRequests = [dataRequest];
    component.recoveryRequests = [recoveryRequest];
    component.allUsers = [pendingUser];

    component.sourceFilter = 'data';
    expect(component.queueRows.map(row => row.id)).toEqual(['data-1']);

    component.sourceFilter = 'recovery';
    expect(component.queueRows.map(row => row.id)).toEqual(['recovery-1']);

    component.sourceFilter = 'account';
    expect(component.queueRows.map(row => row.id)).toEqual(['pending-1']);
  });

  it('filters the queue by status, ignoring case', () => {
    fixture.detectChanges();
    const closed: DataRequest = { ...dataRequest, id: 'data-2', status: 'closed' };
    component.dataRequests = [dataRequest, closed];
    component.recoveryRequests = [];
    component.allUsers = [];

    component.statusFilter = 'resolved';
    expect(component.queueRows.map(row => row.id)).toEqual(['data-2']);

    component.statusFilter = 'OPEN';
    expect(component.queueRows.map(row => row.id)).toEqual(['data-1']);
  });

  it('restores every row when the filters are cleared', () => {
    fixture.detectChanges();
    component.dataRequests = [dataRequest];
    component.recoveryRequests = [recoveryRequest];
    component.allUsers = [pendingUser];

    component.sourceFilter = 'recovery';
    component.statusFilter = 'open';
    expect(component.queueRows.map(row => row.id)).toEqual(['recovery-1']);

    component.sourceFilter = 'all';
    component.statusFilter = 'all';
    expect(component.queueRows.map(row => row.id)).toEqual(['pending-1', 'recovery-1', 'data-1']);
  });

  it('always renders the fixed status tabs in order with Open selected by default', () => {
    fixture.detectChanges();
    component.dataRequests = [dataRequest, { ...dataRequest, id: 'data-2', status: 'closed' }];
    component.recoveryRequests = [recoveryRequest];
    component.allUsers = [];
    fixture.detectChanges();

    expect(component.statusFilter).toBe('open');
    expect(component.statusOptions).toEqual(['open', 'resolved', 'all']);
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid^="admin-requests-status-"]'),
    ).map((chip: Element) => chip.textContent?.trim().split(' ')[0]);
    expect(labels).toEqual(['Open', 'Resolved', 'All']);
  });

  it('counts every status across all sources, ignoring case', () => {
    fixture.detectChanges();
    component.dataRequests = [dataRequest, { ...dataRequest, id: 'data-2', status: 'closed' }];
    component.recoveryRequests = [
      recoveryRequest,
      { ...recoveryRequest, id: 'recovery-2', status: 'pending' },
      { ...recoveryRequest, id: 'recovery-3', status: 'resolved' },
    ];
    component.allUsers = [pendingUser];

    expect(component.statusCount('all')).toBe(6);
    expect(component.statusCount('open')).toBe(4);
    expect(component.statusCount('OPEN')).toBe(4);
    expect(component.statusCount('resolved')).toBe(2);
    expect(component.statusCount('pending')).toBe(2);
  });

  it('treats the resolved filter as closed plus resolved and hides open rows', () => {
    fixture.detectChanges();
    component.dataRequests = [dataRequest, { ...dataRequest, id: 'data-2', status: 'closed' }];
    component.recoveryRequests = [
      recoveryRequest,
      { ...recoveryRequest, id: 'recovery-resolved', status: 'resolved' },
    ];
    component.allUsers = [];

    component.statusFilter = 'resolved';

    expect(component.queueRows.map(row => row.id).sort())
      .toEqual(['data-2', 'recovery-resolved']);
  });

  it('renders titlecased status chips with counts', () => {
    fixture.detectChanges();
    const chip = (status: string): HTMLElement =>
      fixture.nativeElement.querySelector(`[data-testid="admin-requests-status-${status}"]`);

    expect(chip('all').textContent?.trim()).toMatch(/^All \(\d+\)$/);
    expect(chip('open').textContent?.trim()).toMatch(/^Open \(\d+\)$/);
    expect(chip('resolved').textContent?.trim()).toMatch(/^Resolved \(\d+\)$/);
  });

  it('puts approved and denied account events under Resolved while pending stays Open', () => {
    dataStream = of([]);
    recoveryStream = of([]);
    usersStream = of([
      pendingUser,
      { ...approvedUser, id: 'approved-evt', email: 'approved@example.test', name: 'Approved Person' } as User,
    ]);
    accountEventsStream = of([
      {
        id: 'approved-evt',
        email: 'approved@example.test',
        name: 'Approved Person',
        status: 'approved',
        createdAt: 5000,
        updatedAt: 6000,
        approvedAt: 6000,
      },
      {
        id: 'denied-evt',
        email: 'denied@example.test',
        name: 'Denied Person',
        status: 'denied',
        createdAt: 6000,
        updatedAt: 7000,
        deniedAt: 7000,
        authDeleted: true,
        dbDeleted: true,
      },
    ]);
    fixture.detectChanges();

    expect(component.statusCount('open')).toBe(1);
    expect(component.statusCount('resolved')).toBe(2);
    expect(component.statusCount('all')).toBe(3);

    component.statusFilter = 'open';
    expect(component.queueRows.map(row => row.id)).toEqual(['pending-1']);

    component.statusFilter = 'resolved';
    expect(component.queueRows.map(row => row.id)).toEqual(['denied-evt', 'approved-evt']);
  });

  it('retains a denied event with no user row and shows the deleted message without a Deny button', () => {
    dataStream = of([]);
    recoveryStream = of([]);
    usersStream = of([]);
    accountEventsStream = of([{
      id: 'denied-1',
      email: 'gone@example.test',
      name: '',
      status: 'denied',
      createdAt: 8000,
      updatedAt: 9000,
      deniedAt: 9000,
      authDeleted: true,
      dbDeleted: true,
    }]);
    fixture.detectChanges();

    component.statusFilter = 'all';
    const row = component.queueRows.find(candidate => candidate.id === 'denied-1') as any;
    expect(row).toBeTruthy();
    expect(row.email).toBe('gone@example.test');
    expect(component.rowEmail(row)).toBe('gone@example.test');
    expect(component.rowMessage(row)).toBe('New account denied; profile and sign-in deleted');

    component.openRow(row);
    fixture.detectChanges();
    const viewRef = (component as any).rowModal.createEmbeddedView({});
    viewRef.detectChanges();
    const root: HTMLElement = viewRef.rootNodes[0];
    expect(root.querySelector('[data-testid="admin-account-deleted-note"]')?.textContent)
      .toContain('profile and sign-in account were deleted');
    expect(root.querySelector('[data-testid="admin-account-deny"]')).toBeNull();
    expect(root.querySelector('[data-testid="admin-account-approve"]')).toBeNull();
    viewRef.destroy();
  });

  it('allows an approved account event to be denied', async () => {
    dataStream = of([]);
    recoveryStream = of([]);
    usersStream = of([]);
    accountEventsStream = of([{
      id: 'approved-1',
      email: 'approved@example.test',
      name: 'Approved Person',
      status: 'approved',
      createdAt: 5000,
      updatedAt: 6000,
      approvedAt: 6000,
    }]);
    fixture.detectChanges();

    component.statusFilter = 'all';
    const row = component.queueRows.find(candidate => candidate.id === 'approved-1') as any;
    expect(row).toBeTruthy();
    expect(row.status).toBe('approved');

    await component.deny(row);

    expect(deleteUser).toHaveBeenCalledWith({ id: 'approved-1' });
  });
});
