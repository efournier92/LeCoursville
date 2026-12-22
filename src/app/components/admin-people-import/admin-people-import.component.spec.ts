import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';

import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { PeopleService, ImportResult } from 'src/app/services/people.service';
import { FamilyService } from 'src/app/services/family.service';
import { Person } from 'src/app/models/person';
import { AdminPeopleImportComponent } from './admin-people-import.component';

const CSV_HEADERS = 'ID,Name_First_Given,Name_First_Preferred,Name_Last,Birthday,Generation_Number,Living?,Address_Street,Family';
const CSV_ROW = 'p-1,Zoe,Zoe,Zimmerman,1990-01-15,1,TRUE,123 Main,Alder';
const CSV_HEADERS_WITH_DIED = `${CSV_HEADERS},Died`;

describe('AdminPeopleImportComponent', () => {
  let component: AdminPeopleImportComponent;
  let fixture: ComponentFixture<AdminPeopleImportComponent>;
  let peopleService: {
    importPeople: ReturnType<typeof vi.fn>;
    people$: Observable<Person[]>;
    peopleLoaded$: Observable<boolean>;
  };
  let peopleLoaded: BehaviorSubject<boolean>;
  let familyService: {
    createPushId: ReturnType<typeof vi.fn>;
    saveFamily: ReturnType<typeof vi.fn>;
    deleteFamily: ReturnType<typeof vi.fn>;
    resolveFamilyIdByName: ReturnType<typeof vi.fn>;
  };

  const parsedPerson = (): any => ({
    person: {
      id: 'p-1',
      name: { firstGiven: 'Zoe', last: 'Zimmerman' },
      birthday: { year: 1990, month: 1, day: 15 },
      addresses: [],
    } as unknown as Person,
    errors: [],
    warnings: [],
  });

  const readyToImport = () => {
    component.parsedPeople = [parsedPerson()];
    component.hasParsedFile = true;
    component.importPreview = { total: 1, created: 1, updated: 0, inactive: 0 };
    fixture.detectChanges();
  };

  beforeEach(async () => {
    peopleLoaded = new BehaviorSubject(true);
    peopleService = {
      importPeople: vi.fn(),
      people$: of([{ id: 'seed-person' } as Person]),
      peopleLoaded$: peopleLoaded.asObservable(),
    };
    familyService = {
      createPushId: vi.fn(() => 'family-push'),
      saveFamily: vi.fn(),
      deleteFamily: vi.fn(() => Promise.resolve()),
      resolveFamilyIdByName: vi.fn(() => undefined),
    };

    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      providers: [
        { provide: PeopleService, useValue: peopleService },
        { provide: FamilyService, useValue: familyService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminPeopleImportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('maps CSV rows into the parsed preview and counts', () => {
    component.parseCSV([CSV_HEADERS, CSV_ROW].join('\n'));
    fixture.detectChanges();

    expect(component.parsedPeople).toHaveLength(1);
    expect(component.parsedPeople[0].person.name.firstGiven).toBe('Zoe');
    expect(component.parsedPeople[0].person.name.last).toBe('Zimmerman');
    expect(component.parsedPeople[0].person.familyId).toBe('p-1');
    expect(component.importPreview).toEqual({ total: 1, created: 1, updated: 0, inactive: 0 });
  });

  it('renders the empty state when a file yields no parsed rows', () => {
    component.parseCSV([
      CSV_HEADERS,
      ',Zoe,Zoe,Zimmerman,1990-01-15,1,TRUE,123 Main,Alder',
    ].join('\n'));
    fixture.detectChanges();

    expect(component.parsedPeople).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('app-no-results-message')).toBeTruthy();
  });

  it('keeps preview read-only and creates drafted families only on confirm', async () => {
    peopleService.importPeople.mockReturnValue(of({ created: 1, updated: 0, inactive: 0, conflicts: [] }));

    component.parseCSV([CSV_HEADERS, CSV_ROW].join('\n'));
    fixture.detectChanges();

    expect(familyService.saveFamily).not.toHaveBeenCalled();
    expect(component.parsedPeople[0].person.familyId).toBe('p-1');

    component.confirmImport();
    await Promise.resolve();
    await Promise.resolve();

    expect(familyService.saveFamily).toHaveBeenCalledTimes(1);
    expect(familyService.saveFamily).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p-1', name: 'Alder' }),
    );
    expect(peopleService.importPeople).toHaveBeenCalledTimes(1);
    expect(component.lastImportTimestamp).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
  });

  it('rolls back drafted families when the people write fails', async () => {
    peopleService.importPeople.mockReturnValue(throwError(() => new Error('boom')));
    component.parseCSV([CSV_HEADERS, CSV_ROW].join('\n'));
    fixture.detectChanges();

    component.confirmImport();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(familyService.saveFamily).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p-1', name: 'Alder' }),
    );
    expect(familyService.deleteFamily).toHaveBeenCalledWith('p-1');
    expect(component.importError).toBe('Import failed: boom');
  });

  it('re-drafts a family after cancel so confirm writes it before the people', async () => {
    peopleService.importPeople.mockReturnValue(of({ created: 1, updated: 0, inactive: 0, conflicts: [] }));
    familyService.saveFamily.mockReturnValue(Promise.resolve());

    component.parseCSV([CSV_HEADERS, CSV_ROW].join('\n'));
    component.cancelImport();

    component.parseCSV([CSV_HEADERS, CSV_ROW].join('\n'));
    fixture.detectChanges();

    component.confirmImport();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(familyService.saveFamily).toHaveBeenCalledTimes(1);
    const savedFamily = familyService.saveFamily.mock.calls[0][0];
    const importedPeople = peopleService.importPeople.mock.calls[0][0];
    expect(importedPeople[0].familyId).toBe(savedFamily.id);
    expect(familyService.saveFamily.mock.invocationCallOrder[0]).toBeLessThan(
      peopleService.importPeople.mock.invocationCallOrder[0],
    );
  });

  it('surfaces rows skipped for a missing ID in the preview summary', () => {
    component.parseCSV([
      CSV_HEADERS,
      CSV_ROW,
      ',Zoe,Zoe,Zimmerman,1990-01-15,1,TRUE,123 Main,Alder',
    ].join('\n'));
    fixture.detectChanges();

    expect(component.skippedMissingId).toBe(1);
    expect(component.skippedSummary).toBe('1 row skipped: missing ID');
    expect(
      fixture.nativeElement.querySelector('[data-testid="import-skipped"]').textContent,
    ).toContain('1 row skipped: missing ID');
  });

  it('disables Confirm while the preview has errors', () => {
    component.parseCSV([CSV_HEADERS, CSV_ROW, 'bad,row'].join('\n'));
    fixture.detectChanges();

    expect(component.validationErrors.length).toBeGreaterThan(0);
    expect(
      fixture.nativeElement.querySelector('[data-testid="import-confirm"]').disabled,
    ).toBe(true);

    component.confirmImport();
    expect(peopleService.importPeople).not.toHaveBeenCalled();
  });

  it('calls the import service once and shows the busy state while it runs', () => {
    const result$ = new Subject<ImportResult>();
    peopleService.importPeople.mockReturnValue(result$);
    readyToImport();

    component.confirmImport();
    component.confirmImport();
    fixture.detectChanges();

    expect(peopleService.importPeople).toHaveBeenCalledTimes(1);
    expect(component.isImporting).toBe(true);
    expect(fixture.nativeElement.querySelector('[data-testid="import-progress"]')).toBeTruthy();
    expect(
      fixture.nativeElement.querySelector('[data-testid="import-confirm"]').disabled,
    ).toBe(true);

    result$.next({ created: 1, updated: 0, inactive: 0, conflicts: [] });
    result$.complete();
    fixture.detectChanges();

    expect(component.isImporting).toBe(false);
    expect(component.importResult).toEqual({ created: 1, updated: 0, inactive: 0, conflicts: [] });
    expect(component.parsedPeople).toHaveLength(0);
  });

  it('counts colliding IDs as updates and warns about the overwrite', () => {
    component.parseCSV([
      CSV_HEADERS,
      'seed-person,Zoe,Zoe,Zimmerman,1990-01-15,1,TRUE,123 Main,Alder',
    ].join('\n'));
    fixture.detectChanges();

    expect(component.importPreview).toEqual({ total: 1, created: 0, updated: 1, inactive: 0 });
    expect(
      fixture.nativeElement.querySelector('[data-testid="import-overwrite"]').textContent,
    ).toContain('1 existing record will be overwritten');
  });

  it('keeps Confirm disabled until the people list has loaded', () => {
    peopleLoaded.next(false);
    component.parseCSV([CSV_HEADERS, CSV_ROW].join('\n'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="import-confirm"]').disabled,
    ).toBe(true);

    peopleLoaded.next(true);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="import-confirm"]').disabled,
    ).toBe(false);
  });

  it('summarizes the import result with pluralized counts', () => {
    component.importResult = { created: 2, updated: 1, inactive: 0, conflicts: [] };
    component['lastImportSkipped'] = 1;
    fixture.detectChanges();

    expect(component.importResultSummary).toBe(
      '2 people created, 1 person updated, 1 row skipped, 0 errors.',
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="import-result-summary"]').textContent,
    ).toContain('2 people created');
  });

  it('sets deathDate from a Died column without warnings', () => {
    component.parseCSV([CSV_HEADERS_WITH_DIED, `${CSV_ROW},2015-06-15`].join('\n'));

    expect(component.parsedPeople).toHaveLength(1);
    expect(component.parsedPeople[0].person.deathDate).toEqual({ year: 2015, month: 6, day: 15 });
    expect(component.validationWarnings).toEqual([]);
  });

  it('imports with a null deathDate and no warning when the Died column is absent', () => {
    component.parseCSV([CSV_HEADERS, CSV_ROW].join('\n'));

    expect(component.parsedPeople).toHaveLength(1);
    expect(component.parsedPeople[0].person.deathDate).toBeNull();
    expect(component.validationWarnings).toEqual([]);
  });

  it('warns about a malformed Died value without blocking the row', () => {
    component.parseCSV([CSV_HEADERS_WITH_DIED, `${CSV_ROW},not-a-date`].join('\n'));

    expect(component.parsedPeople).toHaveLength(1);
    expect(component.parsedPeople[0].person.deathDate).toBeNull();
    expect(component.validationWarnings).toEqual([
      "Row 2: Invalid Died format 'not-a-date', expected YYYY-MM-DD",
    ]);
  });

  it('warns when the death date is before the birthday and still imports', () => {
    component.parseCSV([CSV_HEADERS_WITH_DIED, `${CSV_ROW},1980-01-01`].join('\n'));

    expect(component.parsedPeople).toHaveLength(1);
    expect(component.parsedPeople[0].person.deathDate).toEqual({ year: 1980, month: 1, day: 1 });
    expect(component.validationWarnings).toEqual([
      'Row 2: Death date 1980-01-01 is before Birthday; imported with the death date',
    ]);
  });

  it('renders the import error and keeps the preview so it can be retried', () => {
    peopleService.importPeople.mockReturnValue(throwError(() => new Error('boom')));
    readyToImport();

    component.confirmImport();
    fixture.detectChanges();

    expect(peopleService.importPeople).toHaveBeenCalledTimes(1);
    expect(component.importResult).toBeNull();
    expect(component.parsedPeople).toHaveLength(1);
    expect(component.importError).toBe('Import failed: boom');
    expect(fixture.nativeElement.querySelector('app-load-error')).toBeTruthy();
  });
});
