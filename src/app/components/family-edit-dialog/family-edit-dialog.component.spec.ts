import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { TestSharedModule } from '../../../test-shared.module';
import { Family } from 'src/app/models/family';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { FamilyService } from 'src/app/services/family.service';
import { FamilyEditDialogComponent } from './family-edit-dialog.component';

const makeFamily = (overrides: Partial<Family> = {}): Family => ({
  id: 'family-1',
  name: 'Alder',
  hexColor: '#112233',
  sortOrder: 'A',
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe('FamilyEditDialogComponent', () => {
  let component: FamilyEditDialogComponent;
  let fixture: ComponentFixture<FamilyEditDialogComponent>;
  let dialogData: { family: Family | null };
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let familyService: {
    createPushId: ReturnType<typeof vi.fn>;
    saveFamily: ReturnType<typeof vi.fn>;
    updateFamily: ReturnType<typeof vi.fn>;
    deleteFamily: ReturnType<typeof vi.fn>;
  };
  let confirmDialog: { confirm: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dialogData = { family: null };
    dialogRef = { close: vi.fn() };
    familyService = {
      createPushId: vi.fn(() => 'push-id'),
      saveFamily: vi.fn(() => Promise.resolve()),
      updateFamily: vi.fn(() => Promise.resolve()),
      deleteFamily: vi.fn(() => Promise.resolve()),
    };
    confirmDialog = { confirm: vi.fn(() => Promise.resolve(false)) };

    await TestBed.configureTestingModule({
      imports: [FamilyEditDialogComponent, TestSharedModule],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: dialogData },
        { provide: FamilyService, useValue: familyService },
        { provide: ConfirmDialogService, useValue: confirmDialog },
      ],
    }).compileComponents();
  });

  const create = () => {
    fixture = TestBed.createComponent(FamilyEditDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  const buttons = (): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll('mat-dialog-actions button')).map(
      (button: Element) => button.textContent?.trim() ?? '',
    );

  it('starts in add mode with defaults, the add title, and no Delete button', () => {
    create();

    expect(component.formData).toEqual({ sortOrder: '', name: '', hexColor: '#000000' });
    expect(fixture.nativeElement.querySelector('h2').textContent).toContain('Add New Family');
    expect(buttons()).toEqual(['Cancel', 'Add']);
  });

  it('validates name and hex color before saving', async () => {
    create();

    await component.onSave();
    expect(component.formError).toBe('Name is required');
    expect(familyService.saveFamily).not.toHaveBeenCalled();

    component.formData = { sortOrder: 'A', name: 'Smith', hexColor: 'nope' };
    await component.onSave();
    expect(component.formError).toBe('Hex color must be in format #RRGGBB');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent)
      .toContain('Hex color must be in format #RRGGBB');
    expect(familyService.saveFamily).not.toHaveBeenCalled();
  });

  it('creates a trimmed family and closes with saved', async () => {
    create();
    component.formData = { sortOrder: ' A ', name: ' Smith ', hexColor: ' #112233 ' };

    await component.onSave();

    expect(familyService.saveFamily).toHaveBeenCalledWith(expect.objectContaining({
      id: 'push-id',
      name: 'Smith',
      hexColor: '#112233',
      sortOrder: 'A',
      createdAt: expect.any(Number),
      updatedAt: expect.any(Number),
    }));
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'saved' });
  });

  it('prefills an existing family and updates it on save', async () => {
    const family = makeFamily();
    dialogData.family = family;
    create();

    expect(component.formData).toEqual({ sortOrder: 'A', name: 'Alder', hexColor: '#112233' });
    expect(fixture.nativeElement.querySelector('h2').textContent).toContain('Edit Family');
    expect(buttons()).toEqual(['Cancel', 'Delete', 'Update']);

    component.formData = { sortOrder: 'B', name: 'Alder Updated', hexColor: '#445566' };
    await component.onSave();

    expect(familyService.updateFamily).toHaveBeenCalledWith(family.id, {
      name: 'Alder Updated',
      hexColor: '#445566',
      sortOrder: 'B',
      updatedAt: expect.any(Number),
    });
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'saved' });
  });

  it('shows an inline error and stays open when saving fails', async () => {
    familyService.saveFamily.mockReturnValue(Promise.reject(new Error('boom')));
    create();
    component.formData = { sortOrder: 'A', name: 'Smith', hexColor: '#112233' };

    await component.onSave();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent)
      .toContain('Could not save the family: boom');
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('keeps the family when delete confirmation is cancelled', async () => {
    dialogData.family = makeFamily();
    create();
    confirmDialog.confirm.mockResolvedValue(false);

    await component.onDelete();

    expect(confirmDialog.confirm).toHaveBeenCalledWith({
      title: 'Delete Family?',
      message: 'Delete family Alder? This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    expect(familyService.deleteFamily).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('deletes the family and closes with deleted when confirmed', async () => {
    const family = makeFamily();
    dialogData.family = family;
    create();
    confirmDialog.confirm.mockResolvedValue(true);

    await component.onDelete();

    expect(familyService.deleteFamily).toHaveBeenCalledWith(family.id);
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'deleted' });
  });

  it('shows an inline error and stays open when deleting fails', async () => {
    dialogData.family = makeFamily();
    create();
    confirmDialog.confirm.mockResolvedValue(true);
    familyService.deleteFamily.mockReturnValue(Promise.reject(new Error('boom')));

    await component.onDelete();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent)
      .toContain('Could not delete the family: boom');
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('closes with cancel', () => {
    create();

    component.onCancel();

    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'cancel' });
  });
});
