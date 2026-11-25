import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AdminRecoveryComponent, formatAbsoluteTimestamp } from './admin-recovery.component';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { RtdbService } from 'src/app/services/rtdb.service';

describe('AdminRecoveryComponent', () => {
  let fixture: ComponentFixture<AdminRecoveryComponent>;
  let component: AdminRecoveryComponent;
  let recipientsStream: Observable<unknown>;
  let auditStream: Observable<any[]>;
  let cloudFunctions: jasmine.SpyObj<CloudFunctionsService>;
  let confirmSpy: jasmine.Spy;
  let lastConfirm: { message: string; destructive?: boolean } | undefined;

  beforeEach(async () => {
    recipientsStream = of(['admin@example.test', 'backup@example.test']);
    auditStream = of([]);
    confirmSpy = jasmine.createSpy('confirm').and.returnValue(Promise.resolve(false));

    const rtdb = {
      list: (path: string) => ({
        valueChanges: () => {
          if (path === 'recoveryAudit') return auditStream;
          return of([]);
        },
      }),
      object: (path: string) => ({
        valueChanges: () => (path === 'config/adminAlertRecipients' ? recipientsStream : of(null)),
      }),
    } as unknown as RtdbService;

    cloudFunctions = jasmine.createSpyObj('CloudFunctionsService', ['updateAlertRecipients']);
    cloudFunctions.updateAlertRecipients.and.returnValue(Promise.resolve());

    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [AdminRecoveryComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: RtdbService, useValue: rtdb },
        { provide: CloudFunctionsService, useValue: cloudFunctions },
        { provide: ConfirmDialogService, useValue: { confirm: confirmSpy } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
  });

  it('formats absolute timestamps as YYYY-MM-DD HH:mm', () => {
    const timestamp = new Date(2026, 0, 2, 3, 4, 5).getTime();

    expect(formatAbsoluteTimestamp(timestamp)).toBe('2026-01-02 03:04');
    expect(component.formatTimestamp(timestamp)).toBe('2026-01-02 03:04');
  });

  it('renders an empty string for a missing timestamp', () => {
    expect(formatAbsoluteTimestamp(0)).toBe('');
  });

  it('does not remove a recipient when cancelled', async () => {
    fixture.detectChanges();
    confirmSpy.and.callFake((data: { message: string; destructive?: boolean }) => {
      lastConfirm = data;
      return Promise.resolve(false);
    });

    await component.removeRecipient('backup@example.test');

    expect(lastConfirm?.destructive).toBe(true);
    expect(lastConfirm?.message).toContain('backup@example.test');
    expect(cloudFunctions.updateAlertRecipients).not.toHaveBeenCalled();
  });

  it('removes a recipient after confirmation', async () => {
    fixture.detectChanges();
    confirmSpy.and.returnValue(Promise.resolve(true));

    await component.removeRecipient('backup@example.test');

    expect(cloudFunctions.updateAlertRecipients).toHaveBeenCalledWith(['admin@example.test']);
  });

  it('shows a retryable error when the audit stream fails', () => {
    auditStream = throwError(() => new Error('offline'));
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.auditLoadError).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('app-load-error').length).toBe(1);
  });

  it('paginates the recipient list with a card footer', () => {
    const many = Array.from({ length: 12 }, (_, i) => `person${i}@example.test`);
    recipientsStream = of(many);
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.recipients.length).toBe(12);
    expect(fixture.nativeElement.querySelectorAll('.recipient-row').length).toBe(10);
    expect(fixture.nativeElement.querySelector('.admin-pagination').textContent).toContain('Showing 1-10 of 12');

    component.nextRecipientsPage();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('.recipient-row').length).toBe(2);
    expect(fixture.nativeElement.querySelector('.admin-pagination').textContent).toContain('Showing 11-12 of 12');
  });

  it('paginates audit rows with the shared footer', () => {
    const audits = Array.from({ length: 12 }, (_, i) => ({
      action: 'generate_reset_link',
      actorEmail: 'admin@example.test',
      createdAt: Date.now() - i,
    }));
    auditStream = of(audits);
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('.audit-row').length).toBe(10);
    expect(component.auditShowingRange).toContain('Showing 1-10 of 12');

    component.nextAuditPage();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('.audit-row').length).toBe(2);
  });

  it('shows the no-results empty state and keeps the add form when no recipients exist', () => {
    recipientsStream = of([]);
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="admin-recipients"] app-no-results-message')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-testid="admin-recipient-email"]')).toBeTruthy();
  });
});
