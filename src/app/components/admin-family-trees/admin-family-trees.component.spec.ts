import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { AdminFamilyTreesComponent } from './admin-family-trees.component';
import { AdminFamilyTreesUploadDialogComponent } from '../admin-family-trees-upload-dialog/admin-family-trees-upload-dialog.component';
import { FamilyTreesService } from 'src/app/services/family-trees.service';
import { NoResultsMessageComponent } from '../no-results-message/no-results-message.component';
import { PageToolbarComponent } from '../shared/page-toolbar/page-toolbar.component';

describe('AdminFamilyTreesComponent', () => {
  let fixture: ComponentFixture<AdminFamilyTreesComponent>;
  let component: AdminFamilyTreesComponent;
  let listArchives: ReturnType<typeof vi.fn>;
  let getArchive: ReturnType<typeof vi.fn>;
  let dialogOpen: ReturnType<typeof vi.fn>;

  const tree = {
    title: 'Example Family',
    published: true,
    people: { p1: { id: 'p1' }, p2: { id: 'p2' } },
  };

  beforeEach(async () => {
    listArchives = vi.fn();
    getArchive = vi.fn();
    dialogOpen = vi.fn().mockReturnValue({ afterClosed: () => of(undefined) });
    await TestBed.configureTestingModule({
      imports: [TestSharedModule, NoResultsMessageComponent, PageToolbarComponent],
      declarations: [AdminFamilyTreesComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: FamilyTreesService, useValue: { listArchives, getArchive } },
        { provide: MatDialog, useValue: { open: dialogOpen } },
      ],
    }).compileComponents();
  });

  function create(): void {
    fixture = TestBed.createComponent(AdminFamilyTreesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('announces loading with a hidden status while archives load', () => {
    listArchives.mockReturnValue(new Subject());
    create();

    const status = fixture.nativeElement.querySelector('.visually-hidden[role="status"]') as HTMLElement;
    expect(status?.textContent).toContain('Loading archives');
  });

  it('surfaces an error banner when listing archives fails', () => {
    listArchives.mockReturnValue(throwError(() => new Error('permission_denied')));
    create();

    expect(component.loading).toBe(false);
    expect(component.actionError).toBe('Could not load the archives.');
    expect(fixture.nativeElement.querySelector('.admin-error')?.textContent).toContain('Could not load the archives.');
  });

  it('renders a row per listed archive', () => {
    listArchives.mockReturnValue(of({ 'archive-1': { title: 'Example Family', published: true } }));
    create();

    expect(component.loading).toBe(false);
    expect(component.rows).toEqual([{ slug: 'archive-1', title: 'Example Family', published: true, updatedAt: undefined }]);
  });

  it('filters rows by title and by id', () => {
    listArchives.mockReturnValue(
      of({
        'archive-1': { title: 'Example Family', published: true },
        'smith-tree': { title: 'Another Clan', published: false },
      }),
    );
    create();

    component.onSearchChange('example');
    expect(component.filteredRows.map(row => row.slug)).toEqual(['archive-1']);

    component.onSearchChange('smith');
    expect(component.filteredRows.map(row => row.slug)).toEqual(['smith-tree']);

    component.clearSearch();
    expect(component.filteredRows.length).toBe(2);
  });

  it('labels the archive count for plural and singular results', () => {
    listArchives.mockReturnValue(
      of({
        'archive-1': { title: 'Example Family', published: true },
        'archive-2': { title: 'Another Clan', published: false },
      }),
    );
    create();

    expect(component.archiveCountLabel).toBe('2 archives');

    component.onSearchChange('example');
    expect(component.archiveCountLabel).toBe('1 archive');
  });

  it('makes each row a keyboard-focusable edit target labelled by title', () => {
    listArchives.mockReturnValue(
      of({
        'archive-1': { title: 'Example Family', published: true },
        wolf: { title: 'Wolf Clan', published: false },
      }),
    );
    create();

    const rows = Array.from(
      fixture.nativeElement.querySelectorAll('.admin-table tbody tr'),
    ) as HTMLElement[];
    expect(rows).toHaveLength(2);
    expect(rows.every(row => row.classList.contains('archive-row'))).toBe(true);
    expect(rows.map(row => row.getAttribute('role'))).toEqual(['button', 'button']);
    expect(rows.map(row => row.getAttribute('tabindex'))).toEqual(['0', '0']);
    expect(rows.map(row => row.getAttribute('aria-label'))).toEqual([
      'Edit Example Family',
      'Edit Wolf Clan',
    ]);
  });

  it('opens the upload dialog in edit mode prefilled from the clicked row', async () => {
    listArchives.mockReturnValue(of({ 'archive-1': { title: 'Example Family', published: true } }));
    getArchive.mockReturnValue(of(tree));
    create();

    const row = fixture.nativeElement.querySelector('.admin-table tbody tr') as HTMLElement;
    row.click();
    await fixture.whenStable();

    expect(getArchive).toHaveBeenCalledWith('archive-1');
    expect(dialogOpen).toHaveBeenCalledWith(
      AdminFamilyTreesUploadDialogComponent,
      expect.objectContaining({
        width: '640px',
        maxWidth: '96vw',
        panelClass: 'admin-family-upload-dialog',
        data: {
          existingSlugs: ['archive-1'],
          publishedBySlug: { 'archive-1': true },
          editTree: { slug: 'archive-1', tree },
        },
      }),
    );
  });

  it('does not open the editor when the trailing open-in-new-tab anchor is clicked', async () => {
    listArchives.mockReturnValue(of({ 'archive-1': { title: 'Example Family', published: true } }));
    create();

    const anchor = fixture.nativeElement.querySelector('[data-testid="archive-open-archive-1"]') as HTMLElement;
    anchor.click();
    await fixture.whenStable();

    expect(getArchive).not.toHaveBeenCalled();
    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('opens the editor on Enter and Space, ignoring nested keydowns', async () => {
    listArchives.mockReturnValue(of({ 'archive-1': { title: 'Example Family', published: true } }));
    getArchive.mockReturnValue(of(tree));
    create();

    const row = fixture.nativeElement.querySelector('.admin-table tbody tr') as HTMLElement;
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    expect(dialogOpen).toHaveBeenCalledTimes(1);

    row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    await fixture.whenStable();
    expect(dialogOpen).toHaveBeenCalledTimes(2);

    const nested = row.querySelector('td') as HTMLElement;
    nested.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
    expect(dialogOpen).toHaveBeenCalledTimes(2);
  });

  it('sets an action error when the archive fails to load', async () => {
    listArchives.mockReturnValue(of({ 'archive-1': { title: 'Example Family', published: true } }));
    getArchive.mockReturnValue(throwError(() => new Error('offline')));
    create();

    const row = fixture.nativeElement.querySelector('.admin-table tbody tr') as HTMLElement;
    row.click();
    await fixture.whenStable();

    expect(component.actionError).toBe('Could not load the archive.');
    expect(dialogOpen).not.toHaveBeenCalled();
  });
});
