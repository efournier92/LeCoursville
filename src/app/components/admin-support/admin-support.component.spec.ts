import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { RecipientEditDialogComponent } from '../recipient-edit-dialog/recipient-edit-dialog.component';
import { RtdbService } from 'src/app/services/rtdb.service';
import { AdminSupportComponent } from './admin-support.component';

describe('AdminSupportComponent', () => {
  let fixture: ComponentFixture<AdminSupportComponent>;
  let component: AdminSupportComponent;
  let recipientsSource: BehaviorSubject<string[] | null>;
  let dialog: { open: ReturnType<typeof vi.fn> };
  let closed: Subject<{ saved: boolean } | undefined>;
  let dialogRef: { afterClosed: () => Observable<{ saved: boolean } | undefined> };
  let open: ReturnType<typeof vi.fn>;

  const setup = (value: string[] | null = ['admin@e2e.local', 'second@example.com']) => {
    recipientsSource = new BehaviorSubject<string[] | null>(value);
    open = vi.fn((_component: unknown, _options?: unknown) => dialogRef);
    dialog = { open };
    dialogRef = { afterClosed: () => closed.asObservable() };
  };

  beforeEach(async () => {
    closed = new Subject<{ saved: boolean } | undefined>();
    setup();
    await TestBed.configureTestingModule({
      imports: [TestSharedModule],
      declarations: [AdminSupportComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: RtdbService,
          useValue: {
            object: vi.fn(() => ({ valueChanges: () => recipientsSource.asObservable() })),
          },
        },
        { provide: MatDialog, useValue: dialog },
      ],
    })
      .overrideProvider(MatDialog, { useFactory: () => dialog })
      .compileComponents();

    fixture = TestBed.createComponent(AdminSupportComponent);
    component = fixture.componentInstance;
  });

  it('renders clickable recipient rows with trailing chevrons and no remove buttons', () => {
    fixture.detectChanges();

    const rows = Array.from(
      fixture.nativeElement.querySelectorAll('.recipient-table tbody tr'),
    ) as HTMLElement[];
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.classList.contains('recipient-row'))).toBe(true);
    expect(rows.map((row) => row.getAttribute('role'))).toEqual(['button', 'button']);
    expect(rows.map((row) => row.getAttribute('tabindex'))).toEqual(['0', '0']);
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Edit admin@e2e.local',
      'Edit second@example.com',
    ]);
    for (const row of rows) {
      expect(row.querySelector('button')).toBeNull();
      const openCell = row.querySelector('td.recipient-open') as HTMLElement;
      expect(openCell.getAttribute('aria-hidden')).toBe('true');
      expect(openCell.querySelector('mat-icon')?.textContent?.trim()).toBe('chevron_right');
    }
  });

  it('opens the edit dialog from a row click, Enter, and Space', () => {
    fixture.detectChanges();
    const rows = fixture.nativeElement.querySelectorAll('.recipient-table tbody tr') as NodeListOf<HTMLElement>;

    rows[0].click();
    expect(open).toHaveBeenCalledWith(RecipientEditDialogComponent, {
      data: { email: 'admin@e2e.local', recipients: ['admin@e2e.local', 'second@example.com'] },
      width: '520px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'first-tabbable',
    });

    open.mockClear();
    rows[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(open).toHaveBeenCalledWith(RecipientEditDialogComponent, expect.objectContaining({
      data: { email: 'second@example.com', recipients: ['admin@e2e.local', 'second@example.com'] },
    }));

    open.mockClear();
    rows[1].dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(open).toHaveBeenCalled();
  });

  it('ignores row keyboard events originating in nested elements', () => {
    fixture.detectChanges();
    const row = fixture.nativeElement.querySelector('.recipient-row') as HTMLElement;
    const cell = row.querySelector('td') as HTMLElement;
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the dialog in add mode from the Add Recipient button', () => {
    fixture.detectChanges();
    const add = fixture.nativeElement.querySelector('[data-testid="alert-recipient-add"]') as HTMLButtonElement;
    expect(add.textContent?.trim()).toBe('Add Recipient');

    add.click();
    expect(open).toHaveBeenCalledWith(RecipientEditDialogComponent, expect.objectContaining({
      data: { email: null, recipients: ['admin@e2e.local', 'second@example.com'] },
      width: '520px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'first-tabbable',
    }));
  });

  it('sets the saved status after the dialog closes with a saved result', () => {
    fixture.detectChanges();
    component.openAddRecipient();

    closed.next({ saved: true });
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector('.recipient-status') as HTMLElement;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent?.trim()).toBe('Saved. New alerts will use this list.');
  });

  it('renders the empty warning when no recipients exist', () => {
    recipientsSource.next([]);
    fixture.detectChanges();

    const warning = fixture.nativeElement.querySelector('[data-testid="alert-recipients-empty"]') as HTMLElement;
    expect(warning.textContent).toContain('No one will receive alerts until configured.');
    expect(fixture.nativeElement.querySelector('.recipient-table')).toBeNull();
  });

  it('shows an error when the load fails', () => {
    recipientsSource.error(new Error('offline'));
    fixture.detectChanges();

    const error = fixture.nativeElement.querySelector('.admin-error') as HTMLElement;
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.textContent).toContain('Could not load alert recipients.');
  });

});
