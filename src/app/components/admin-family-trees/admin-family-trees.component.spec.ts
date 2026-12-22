import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { AdminFamilyTreesComponent } from './admin-family-trees.component';
import { FamilyTreesService } from 'src/app/services/family-trees.service';
import { NoResultsMessageComponent } from '../no-results-message/no-results-message.component';
import { PageToolbarComponent } from '../shared/page-toolbar/page-toolbar.component';

describe('AdminFamilyTreesComponent', () => {
  let fixture: ComponentFixture<AdminFamilyTreesComponent>;
  let component: AdminFamilyTreesComponent;
  let listArchives: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    listArchives = vi.fn();
    await TestBed.configureTestingModule({
      imports: [TestSharedModule, NoResultsMessageComponent, PageToolbarComponent],
      declarations: [AdminFamilyTreesComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: FamilyTreesService, useValue: { listArchives } },
        { provide: MatDialog, useValue: {} },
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
});
