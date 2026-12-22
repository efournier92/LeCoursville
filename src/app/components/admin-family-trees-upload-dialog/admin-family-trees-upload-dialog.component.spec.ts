import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { FamilyTreesService } from 'src/app/services/family-trees.service';
import {
  AdminFamilyTreesUploadDialogComponent,
  AdminFamilyTreesUploadDialogData,
} from './admin-family-trees-upload-dialog.component';

describe('AdminFamilyTreesUploadDialogComponent', () => {
  let fixture: ComponentFixture<AdminFamilyTreesUploadDialogComponent>;
  let component: AdminFamilyTreesUploadDialogComponent;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let ingest: ReturnType<typeof vi.fn>;
  let data: AdminFamilyTreesUploadDialogData;

  const validJson = '{"people":[{"id":"p1"},{"id":"p2"}]}';

  async function create(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [TestSharedModule],
      declarations: [AdminFamilyTreesUploadDialogComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: FamilyTreesService, useValue: { ingest } },
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminFamilyTreesUploadDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    dialogRef = { close: vi.fn() };
    ingest = vi.fn().mockResolvedValue({ count: 2 });
    data = { existingSlugs: ['archive-1'], publishedBySlug: { 'archive-1': true } };
  });

  it('prefills the published toggle from an existing archive id', async () => {
    await create();
    expect(component.published).toBe(false);

    component.slug = 'archive-1';
    component.onSlugInput();

    expect(component.published).toBe(true);
  });

  it('preserves the existing published state when re-ingesting an id', async () => {
    await create();

    component.slug = 'archive-1';
    component.onSlugInput();
    component.title = 'Example Family';
    component.onJsonInput(validJson);
    await component.onConfirm();

    expect(ingest).toHaveBeenCalledWith('archive-1', 'Example Family', true, validJson);
  });

  it('blocks confirm and sets an error when the family id is an invalid slug', async () => {
    await create();

    component.slug = 'Bad ID';
    component.title = 'Example Family';
    component.onJsonInput(validJson);

    expect(component.formError).toBe('Family ID must be lowercase letters, numbers, and dashes.');
    expect(component.previewCount).toBeNull();

    fixture.detectChanges();
    const confirm = fixture.nativeElement.querySelector('[data-testid="archive-confirm"]') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
  });
});
