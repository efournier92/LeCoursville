import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { FamilyTreesService } from 'src/app/services/family-trees.service';
import {
  AdminFamilyTreesUploadDialogComponent,
  AdminFamilyTreesUploadDialogData,
  normalizeFamilySlug,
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

  it('forces the family slug to lowercase url-safe values', async () => {
    await create();

    component.slug = '  My Tree!! ';
    component.onSlugInput();
    expect(component.slug).toBe('my-tree');

    component.slug = 'Café_Family!';
    component.onSlugInput();
    expect(component.slug).toBe('cafe-family');

    component.slug = 'my-';
    component.onSlugInput();
    expect(component.slug).toBe('my-');
  });

  it('titles the dialog New Tree or Edit Tree from the slug', async () => {
    await create();
    expect(component.dialogTitle).toBe('New Tree');

    component.slug = 'archive-1';
    component.onSlugInput();
    expect(component.dialogTitle).toBe('Edit Tree');

    component.slug = 'test-family';
    component.onSlugInput();
    expect(component.dialogTitle).toBe('New Tree');
  });

  it('normalizes a slug through the exported helper', () => {
    expect(normalizeFamilySlug('Bad Slug!')).toBe('bad-slug');
    expect(normalizeFamilySlug('---')).toBe('');
  });

  it('prefills an editTree archive for Edit Tree mode with a live preview', async () => {
    data = {
      existingSlugs: ['archive-1'],
      publishedBySlug: { 'archive-1': true },
      editTree: {
        slug: 'archive-1',
        tree: {
          title: 'Example Family',
          published: true,
          people: { p1: { id: 'p1' }, p2: { id: 'p2' } },
        },
      },
    };
    await create();

    expect(component.slug).toBe('archive-1');
    expect(component.title).toBe('Example Family');
    expect(component.published).toBe(true);
    expect(component.rawJson).toBe('[{"id":"p1"},{"id":"p2"}]');
    expect(component.previewCount).toBe(2);
    expect(component.dialogTitle).toBe('Edit Tree');

    await component.onConfirm();
    expect(ingest).toHaveBeenCalledWith('archive-1', 'Example Family', true, '[{"id":"p1"},{"id":"p2"}]');
  });

  it('keeps New Tree defaults when no editTree is supplied', async () => {
    await create();

    expect(component.slug).toBe('');
    expect(component.title).toBe('');
    expect(component.published).toBe(false);
    expect(component.rawJson).toBe('');
    expect(component.previewCount).toBeNull();
    expect(component.dialogTitle).toBe('New Tree');
  });

  it('blocks confirm and sets an error when the family slug is empty', async () => {
    await create();

    component.slug = '';
    component.title = 'Example Family';
    component.onJsonInput(validJson);

    expect(component.formError).toBe('Family Slug must be lowercase letters, numbers, and dashes.');
    expect(component.previewCount).toBeNull();

    fixture.detectChanges();
    const confirm = fixture.nativeElement.querySelector('[data-testid="archive-confirm"]') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
  });
});
