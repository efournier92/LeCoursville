import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject } from 'rxjs';

import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { Family } from 'src/app/models/family';
import { FamilyService } from 'src/app/services/family.service';
import { FamilyEditDialogComponent } from 'src/app/components/family-edit-dialog/family-edit-dialog.component';
import { AdminFamiliesComponent } from './admin-families.component';

const makeFamily = (id: number, name = `Family ${id}`): Family => ({
  id: `family-${id}`,
  name,
  hexColor: '#112233',
  sortOrder: String(id),
  createdAt: 1,
  updatedAt: 1,
});

describe('AdminFamiliesComponent', () => {
  let component: AdminFamiliesComponent;
  let fixture: ComponentFixture<AdminFamiliesComponent>;
  let familiesSource: BehaviorSubject<Family[]>;
  let familiesStatusSource: BehaviorSubject<'ready'>;
  let familyService: {
    families$: unknown;
    familiesStatus$: unknown;
    createPushId: ReturnType<typeof vi.fn>;
    saveFamily: ReturnType<typeof vi.fn>;
    updateFamily: ReturnType<typeof vi.fn>;
    deleteFamily: ReturnType<typeof vi.fn>;
  };
  let dialog: { open: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    familiesSource = new BehaviorSubject<Family[]>([]);
    familiesStatusSource = new BehaviorSubject<'ready'>('ready');
    familyService = {
      families$: familiesSource.asObservable(),
      familiesStatus$: familiesStatusSource.asObservable(),
      createPushId: vi.fn(() => 'push-id'),
      saveFamily: vi.fn(() => Promise.resolve()),
      updateFamily: vi.fn(() => Promise.resolve()),
      deleteFamily: vi.fn(() => Promise.resolve()),
    };
    dialog = { open: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      providers: [
        { provide: FamilyService, useValue: familyService },
        { provide: MatDialog, useValue: dialog },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminFamiliesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  const settle = (families: Family[]) => {
    familiesSource.next(families);
    fixture.detectChanges();
  };

  it('opens the editor dialog for a family with the shared row config', () => {
    const family = makeFamily(1, 'Alder');
    settle([family]);

    component.openEditor(family);

    expect(dialog.open).toHaveBeenCalledWith(
      FamilyEditDialogComponent,
      expect.objectContaining({
        width: '520px',
        maxWidth: 'calc(100vw - 32px)',
        autoFocus: 'first-tabbable',
        data: { family },
      }),
    );
  });

  it('opens the editor dialog in add mode from Add Family', () => {
    settle([makeFamily(1, 'Alder')]);

    component.onAdd();

    expect(dialog.open).toHaveBeenCalledWith(
      FamilyEditDialogComponent,
      expect.objectContaining({
        width: '520px',
        data: { family: null },
      }),
    );
  });

  it('makes each row a keyboard-focusable edit target labelled by family name', () => {
    settle([makeFamily(1, 'Alder'), makeFamily(2, 'Cedar')]);

    const rows = Array.from(
      fixture.nativeElement.querySelectorAll('.families-table tbody tr'),
    ) as HTMLElement[];
    expect(rows).toHaveLength(2);
    expect(rows.every(row => row.classList.contains('family-row'))).toBe(true);
    expect(rows.map(row => row.getAttribute('role'))).toEqual(['button', 'button']);
    expect(rows.map(row => row.getAttribute('tabindex'))).toEqual(['0', '0']);
    expect(rows.map(row => row.getAttribute('aria-label'))).toEqual(['Edit Alder', 'Edit Cedar']);
  });

  it('opens the editor with the row family on click, Enter, and Space', () => {
    const families = [makeFamily(1, 'Alder'), makeFamily(2, 'Cedar'), makeFamily(3, 'Birch')];
    settle(families);

    const rows = fixture.nativeElement.querySelectorAll('.families-table tbody tr') as NodeListOf<HTMLElement>;
    rows[1].click();
    expect(dialog.open).toHaveBeenCalledWith(
      FamilyEditDialogComponent,
      expect.objectContaining({ data: { family: families[1] } }),
    );

    dialog.open.mockClear();
    rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(dialog.open).toHaveBeenCalledWith(
      FamilyEditDialogComponent,
      expect.objectContaining({ data: { family: families[0] } }),
    );

    dialog.open.mockClear();
    rows[2].dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(dialog.open).toHaveBeenCalledWith(
      FamilyEditDialogComponent,
      expect.objectContaining({ data: { family: families[2] } }),
    );
  });

  it('ignores row keyboard events originating in nested elements', () => {
    settle([makeFamily(1, 'Alder')]);

    const row = fixture.nativeElement.querySelector('.families-table tbody tr') as HTMLElement;
    const nested = row.querySelector('td') as HTMLElement;
    nested.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('renders a trailing chevron affordance cell on every row', () => {
    settle([makeFamily(1, 'Alder'), makeFamily(2, 'Cedar')]);

    const opens = Array.from(
      fixture.nativeElement.querySelectorAll('.families-table tbody tr td.family-open'),
    ) as HTMLElement[];
    expect(opens).toHaveLength(2);
    for (const cell of opens) {
      expect(cell.getAttribute('aria-hidden')).toBe('true');
      expect(cell.querySelector('mat-icon')?.textContent?.trim()).toBe('chevron_right');
    }
  });

  it('paginates the family list 10 rows at a time', () => {
    settle(Array.from({ length: 12 }, (_, i) => makeFamily(i + 1)));

    expect(component.familyPageData.items).toHaveLength(10);
    expect(component.familyShowingRange).toBe('Showing 1-10 of 12');

    component.nextFamilyPage();
    fixture.detectChanges();

    expect(component.familyPageData.items).toHaveLength(2);
    expect(component.familyShowingRange).toBe('Showing 11-12 of 12');
  });

  it('renders CSV header errors instead of returning to the empty list', () => {
    (component as any).parseCsv('Name,ID\nSmith,1');
    fixture.detectChanges();

    expect(component.isCsvPreview).toBe(true);
    expect(component.csvErrors.join(' ')).toContain('Color_Hex');
    expect(fixture.nativeElement.querySelector('.csv-errors[role="alert"]').textContent).toContain('Color_Hex');
  });

  it('counts only valid rows and pluralizes the import label', () => {
    const rows = [
      'Smith,fam-1,#112233',
      ',fam-2,#112233',
    ];
    (component as any).parseCsv(['Name,ID,Color_Hex', ...rows].join('\n'));
    fixture.detectChanges();

    expect(component.validCsvCount).toBe(1);
    const button = fixture.nativeElement.querySelector('.csv-actions button:last-child');
    expect(button.textContent).toContain('Import 1 family');

    const many = Array.from({ length: 12 }, (_, i) => `Family ${i + 1},fam-${i + 1},#112233`);
    (component as any).parseCsv(['Name,ID,Color_Hex', ...many].join('\n'));
    fixture.detectChanges();
    expect(component.validCsvCount).toBe(12);
    expect(fixture.nativeElement.querySelector('.csv-actions button:last-child').textContent)
      .toContain('Import 12 families');
  });

  it('keeps the preview and shows an alert when a CSV write fails', async () => {
    familyService.saveFamily.mockReturnValue(Promise.reject(new Error('boom')));
    (component as any).parseCsv(['Name,ID,Color_Hex', 'Smith,fam-1,#112233'].join('\n'));

    await component.onCsvConfirm();
    fixture.detectChanges();

    expect(component.csvPreview).toHaveLength(1);
    expect(component.csvErrors).toEqual([]);
    expect(component.importError).toContain('Retry');
    expect(fixture.nativeElement.querySelector('.import-error[role="alert"]').textContent).toContain('Retry');
    expect(fixture.nativeElement.querySelector('.csv-actions button:last-child').disabled).toBe(false);
  });

  it('reports imported and skipped-duplicate counts after an import', async () => {
    settle([makeFamily(1, 'Smith')]);
    (component as any).parseCsv([
      'Name,ID,Color_Hex',
      'Smith,fam-1,#112233',
      'Jones,fam-2,#112233',
    ].join('\n'));

    await component.onCsvConfirm();
    fixture.detectChanges();

    expect(component.importSummary).toEqual({ imported: 1, skipped: 1 });
    expect(fixture.nativeElement.querySelector('[data-testid="families-import-summary"]').textContent)
      .toContain('Imported 1 family, skipped 1 duplicate.');
    expect(component.csvPreview).toEqual([]);
  });

  it('retries only the rows that failed the first import', async () => {
    familyService.saveFamily
      .mockReturnValueOnce(Promise.reject(new Error('boom')))
      .mockReturnValue(Promise.resolve());
    (component as any).parseCsv([
      'Name,ID,Color_Hex',
      'Smith,fam-1,#112233',
      'Jones,fam-2,#112233',
    ].join('\n'));

    await component.onCsvConfirm();
    fixture.detectChanges();

    expect(component.csvPreview).toHaveLength(1);
    expect(component.csvPreview[0].name).toBe('Smith');

    await component.onCsvConfirm();
    fixture.detectChanges();

    expect(familyService.saveFamily).toHaveBeenCalledTimes(3);
    expect(component.csvPreview).toEqual([]);
    expect(component.importSummary).toEqual({ imported: 1, skipped: 0 });
  });

  it('limits the CSV preview to 10 rows per page', () => {
    const rows = Array.from({ length: 12 }, (_, i) => `fam-${i + 1},Family ${i + 1},#112233`);
    (component as any).parseCsv(['Name,ID,Color_Hex', ...rows].join('\n'));

    expect(component.csvPreview).toHaveLength(12);
    expect(component.csvPageData.items).toHaveLength(10);
    expect(component.csvShowingRange).toBe('Showing 1-10 of 12');

    component.nextCsvPage();
    expect(component.csvPageData.items).toHaveLength(2);
  });
});
