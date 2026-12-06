import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AdminRecoveryComponent, formatAbsoluteTimestamp } from './admin-recovery.component';
import { RtdbService } from 'src/app/services/rtdb.service';

describe('AdminRecoveryComponent', () => {
  let fixture: ComponentFixture<AdminRecoveryComponent>;
  let component: AdminRecoveryComponent;
  let auditStream: Observable<any[]>;

  beforeEach(async () => {
    auditStream = of([]);

    const rtdb = {
      list: (path: string) => ({
        valueChanges: () => {
          if (path === 'recoveryAudit') return auditStream;
          return of([]);
        },
      }),
    } as unknown as RtdbService;

    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [AdminRecoveryComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: RtdbService, useValue: rtdb },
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

  it('shows a retryable error when the audit stream fails', () => {
    auditStream = throwError(() => new Error('offline'));
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.auditLoadError).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('app-load-error').length).toBe(1);
  });

  it('excludes telemetry and unknown actions from the audit trail', () => {
    auditStream = of([
      { action: 'password_reset_email', createdAt: Date.now() },
      { action: 'rate_limit_breach', createdAt: Date.now() },
      { action: 'recovery_denied_log_capped', createdAt: Date.now() },
      { action: 'account_created_notified', createdAt: Date.now() },
      { action: 'account_created_notify_failed', createdAt: Date.now() },
      { action: 'something_unknown', createdAt: Date.now() },
    ]);
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.audit.length).toBe(0);
    expect(fixture.nativeElement.querySelectorAll('.audit-row').length).toBe(0);
    expect(fixture.nativeElement.querySelector('mat-card')).toBeNull();
  });

  it('hides the audit card when there are no rows', () => {
    fixture.detectChanges();

    expect(component.audit.length).toBe(0);
    expect(fixture.nativeElement.querySelector('mat-card')).toBeNull();
  });

  it('shows the audit card once a human action is present', () => {
    auditStream = of([
      { action: 'close_request', actorEmail: 'admin@example.test', createdAt: Date.now() },
    ]);
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('mat-card')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.audit-row').length).toBe(1);
  });

  it('keeps human actions and resolves each actor from the right field', () => {
    auditStream = of([
      {
        action: 'generate_reset_link',
        actorEmail: 'admin@example.test',
        createdAt: Date.now(),
      },
      {
        action: 'recovery_attempt_denied',
        targetEmail: 'locked-out@example.test',
        createdAt: Date.now() - 1000,
      },
    ]);
    fixture = TestBed.createComponent(AdminRecoveryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const rows = fixture.nativeElement.querySelectorAll('.audit-row');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('admin@example.test');
    expect(rows[1].textContent).toContain('locked-out@example.test');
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
});
