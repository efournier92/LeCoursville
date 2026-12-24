import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { CloudFunctionsService } from 'src/app/services/cloud-functions.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import {
  RecipientEditDialogComponent,
  RecipientEditDialogData,
} from './recipient-edit-dialog.component';

describe('RecipientEditDialogComponent', () => {
  let fixture: ComponentFixture<RecipientEditDialogComponent>;
  let component: RecipientEditDialogComponent;
  let dialogData: RecipientEditDialogData;
  let close: ReturnType<typeof vi.fn>;
  let updateAlertRecipients: ReturnType<typeof vi.fn>;
  let confirm: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    close = vi.fn();
    updateAlertRecipients = vi.fn().mockResolvedValue({ ok: true });
    confirm = vi.fn().mockResolvedValue(true);
    dialogData = { email: null, recipients: [] };

    await TestBed.configureTestingModule({
      imports: [RecipientEditDialogComponent, TestSharedModule],
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useFactory: () => dialogData },
        { provide: CloudFunctionsService, useValue: { updateAlertRecipients } },
        { provide: ConfirmDialogService, useValue: { confirm } },
      ],
    }).compileComponents();
  });

  const create = (data: RecipientEditDialogData) => {
    dialogData = data;
    fixture = TestBed.createComponent(RecipientEditDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    return component;
  };

  it('rejects an invalid email without calling the service', async () => {
    create({ email: null, recipients: [] });
    component.email = 'not-an-email';
    await component.onSave();
    fixture.detectChanges();

    expect(component.error).toBe('Enter a valid email address.');
    expect(updateAlertRecipients).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    const alert = fixture.nativeElement.querySelector('.admin-error[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain('Enter a valid email address.');
  });

  it('rejects a duplicate address', async () => {
    create({ email: null, recipients: ['taken@example.com'] });
    component.email = ' Taken@Example.com ';
    await component.onSave();

    expect(component.error).toBe('That address is already on the list.');
    expect(updateAlertRecipients).not.toHaveBeenCalled();
  });

  it('rejects an add when the list already holds 25 recipients', async () => {
    const recipients = Array.from({ length: 25 }, (_, i) => `r${i}@example.com`);
    create({ email: null, recipients });
    component.email = 'new@example.com';
    await component.onSave();

    expect(component.error).toBe('You can add up to 25 recipients.');
    expect(updateAlertRecipients).not.toHaveBeenCalled();
  });

  it('appends a normalized address and closes saved', async () => {
    create({ email: null, recipients: ['existing@example.com'] });
    component.email = '  New@Example.com ';
    await component.onSave();

    expect(updateAlertRecipients).toHaveBeenCalledWith(['existing@example.com', 'new@example.com']);
    expect(close).toHaveBeenCalledWith({ saved: true });
  });

  it('prefills the edit email and replaces it in place', async () => {
    create({ email: 'old@example.com', recipients: ['first@example.com', 'old@example.com', 'last@example.com'] });

    expect(component.email).toBe('old@example.com');
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('[data-testid="recipient-edit-input"]') as HTMLInputElement;
    expect(input.value).toBe('old@example.com');

    component.email = 'new@example.com';
    await component.onSave();

    expect(updateAlertRecipients).toHaveBeenCalledWith(['first@example.com', 'new@example.com', 'last@example.com']);
    expect(close).toHaveBeenCalledWith({ saved: true });
  });

  it('closes saved without writing when an edit keeps the same email', async () => {
    create({ email: 'old@example.com', recipients: ['old@example.com'] });
    component.email = ' OLD@example.com ';
    await component.onSave();

    expect(updateAlertRecipients).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith({ saved: true });
  });

  it('does not delete when the confirmation is cancelled', async () => {
    confirm.mockResolvedValue(false);
    create({ email: 'old@example.com', recipients: ['old@example.com'] });
    await component.onDelete();

    expect(confirm).toHaveBeenCalledWith({
      title: 'Remove Recipient?',
      message: 'Remove old@example.com from alert recipients? They will stop receiving new-account, recovery, and data-request alerts.',
      confirmLabel: 'Remove recipient',
      destructive: true,
    });
    expect(updateAlertRecipients).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('removes the recipient and closes saved when deletion is confirmed', async () => {
    create({ email: 'old@example.com', recipients: ['old@example.com', 'keep@example.com'] });
    await component.onDelete();

    expect(updateAlertRecipients).toHaveBeenCalledWith(['keep@example.com']);
    expect(close).toHaveBeenCalledWith({ saved: true });
  });

  it('shows an inline error and does not close when the write fails', async () => {
    updateAlertRecipients.mockRejectedValue(new Error('permission_denied'));
    create({ email: null, recipients: [] });
    component.email = 'new@example.com';
    await component.onSave();
    fixture.detectChanges();

    expect(close).not.toHaveBeenCalled();
    expect(component.error).toBe('permission_denied');
    expect(component.busy).toBe(false);
    const alert = fixture.nativeElement.querySelector('.admin-error[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain('permission_denied');
  });

  it('hides the Delete button in add mode', () => {
    create({ email: null, recipients: [] });
    const addButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    expect(addButtons.some((button) => button.textContent?.trim() === 'Delete')).toBe(false);
    expect(addButtons.some((button) => button.textContent?.trim() === 'Add Recipient')).toBe(true);
  });

  it('shows Delete and Save in edit mode', () => {
    create({ email: 'old@example.com', recipients: ['old@example.com'] });
    const editButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    expect(editButtons.some((button) => button.textContent?.trim() === 'Delete')).toBe(true);
    expect(editButtons.some((button) => button.textContent?.trim() === 'Save')).toBe(true);
  });
});
