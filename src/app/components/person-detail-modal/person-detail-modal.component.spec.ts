import { ComponentFixture, TestBed } from '@angular/core/testing';
import { defer, of } from 'rxjs';
import { Router } from '@angular/router';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { PeopleService } from 'src/app/services/people.service';
import { CalendarService } from 'src/app/services/calendar.service';
import { FamilyService } from 'src/app/services/family.service';
import { Person } from 'src/app/models/person';
import { PersonDetailModalComponent } from './person-detail-modal.component';

function makePerson(overrides: Partial<Person> = {}): Person {
  return {
    id: 'person-1',
    name: {
      firstGiven: 'Edith',
      firstPreferred: 'Edith',
      maiden: null,
      last: 'Evans',
      suffix: null,
    },
    familyId: null,
    birthday: { year: 1935, month: 1, day: 10 },
    spouseId: null,
    anniversaryDate: null,
    deathDate: null,
    emails: [{ address: 'edith@example.com', label: null }],
    phones: [{ label: 'Home', number: '555-0101' }],
    addresses: [{
      id: null,
      full: 'Edith Evans',
      street: '1 Main St',
      city: 'Austin',
      state: 'TX',
      zip: '78701',
      label: 'Home',
    }],
    directDescendent: false,
    generationNumber: 2,
    parentIds: [],
    lineage: null,
    isLiving: true,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe('PersonDetailModalComponent', () => {
  let component: PersonDetailModalComponent;
  let fixture: ComponentFixture<PersonDetailModalComponent>;
  let currentPerson: Person;
  let routerNavigateSpy: jasmine.Spy;

  const renderPerson = (person: Person): void => {
    currentPerson = person;
    component.personId = person.id;
    fixture.detectChanges();
  };

  const rows = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('.detail-row'));
  const rowWithLabel = (label: string): HTMLElement | undefined =>
    rows().find(row => row.querySelector('.label')?.textContent?.trim() === label);

  beforeEach(async () => {
    routerNavigateSpy = jasmine.createSpy('navigate').and.returnValue(Promise.resolve(true));
    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      providers: [
        {
          provide: PeopleService,
          useValue: {
            people$: defer(() => of(currentPerson ? [currentPerson] : [])),
            getPerson: () => of(currentPerson),
          },
        },
        {
          provide: CalendarService,
          useValue: { getEventsByPerson: () => of([]) },
        },
        {
          provide: FamilyService,
          useValue: { families$: of([]) },
        },
        { provide: Router, useValue: { navigate: routerNavigateSpy } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PersonDetailModalComponent);
    component = fixture.componentInstance;
  });

  it('renders no Contact card for a deceased person with address data', () => {
    renderPerson(makePerson({ isLiving: false }));

    expect(fixture.nativeElement.querySelector('app-contact-info')).toBeFalsy();
    expect(fixture.nativeElement.textContent).not.toContain('Contact');
  });

  it('renders a Died row with the formatted date for a deceased person with a death date', () => {
    renderPerson(makePerson({
      isLiving: false,
      deathDate: { year: 2015, month: 6, day: 15 },
    }));

    const died = rowWithLabel('Died');
    expect(died).toBeTruthy();
    expect(died!.textContent).toContain('June 15, 2015');
  });

  it('renders no Died row and no placeholder for a deceased person without a death date', () => {
    renderPerson(makePerson({ isLiving: false, deathDate: null }));

    expect(rowWithLabel('Died')).toBeUndefined();
    expect(fixture.nativeElement.textContent).not.toContain('Died');
  });

  it('still renders the Contact card for a living person with contact data', () => {
    renderPerson(makePerson({ isLiving: true }));

    expect(fixture.nativeElement.querySelector('app-contact-info')).toBeTruthy();
  });

  it('computes age at death from the death date', () => {
    renderPerson(makePerson({
      birthday: { year: 1935, month: 1, day: 10 },
      deathDate: { year: 2015, month: 6, day: 15 },
      isLiving: false,
    }));

    expect(component.calculateAge()).toBe('80');
  });

  it('computes living age against today', () => {
    const today = new Date();
    renderPerson(makePerson({
      birthday: {
        year: today.getFullYear() - 30,
        month: today.getMonth() + 1,
        day: Math.min(today.getDate(), 28),
      },
      deathDate: null,
      isLiving: true,
    }));

    expect(component.calculateAge()).toBe('30');
  });

  it('treats a zero-year death date as unknown when computing age', () => {
    const today = new Date();
    renderPerson(makePerson({
      birthday: {
        year: today.getFullYear() - 30,
        month: today.getMonth() + 1,
        day: Math.min(today.getDate(), 28),
      },
      deathDate: { year: 0, month: 1, day: 1 },
      isLiving: false,
    }));

    expect(component.calculateAge()).toBe('30');
  });

  it('treats a missing isLiving value as living', () => {
    const person = makePerson();
    delete (person as Partial<Person>).isLiving;
    renderPerson(person);

    expect(fixture.nativeElement.querySelector('app-contact-info')).toBeTruthy();
  });

  describe('navigateToNextOccurrence', () => {
    const birthday = { year: 1990, month: 3, day: 10 };

    const withMockedToday = (today: Date, run: () => void): void => {
      vi.useFakeTimers({ now: today });
      try {
        run();
      } finally {
        vi.useRealTimers();
      }
    };

    it('navigates to next year when this year birthday has passed', () => {
      withMockedToday(new Date(2026, 5, 15), () => {
        component.navigateToNextOccurrence(birthday);
        expect(routerNavigateSpy).toHaveBeenCalledWith(['/calendar'], { queryParams: { month: 3, year: 2027 } });
      });
    });

    it('navigates to this year when the birthday is still ahead', () => {
      withMockedToday(new Date(2026, 0, 1), () => {
        component.navigateToNextOccurrence(birthday);
        expect(routerNavigateSpy).toHaveBeenCalledWith(['/calendar'], { queryParams: { month: 3, year: 2026 } });
      });
    });

    it('counts today as the next birthday', () => {
      withMockedToday(new Date(2026, 2, 10), () => {
        component.navigateToNextOccurrence(birthday);
        expect(routerNavigateSpy).toHaveBeenCalledWith(['/calendar'], { queryParams: { month: 3, year: 2026 } });
      });
    });

    it('clamps a Feb 29 birthday to Feb 28 in a non-leap year', () => {
      withMockedToday(new Date(2026, 5, 15), () => {
        component.navigateToNextOccurrence({ year: 2000, month: 2, day: 29 });
        expect(routerNavigateSpy).toHaveBeenCalledWith(['/calendar'], { queryParams: { month: 2, year: 2027 } });
      });
      const clamped = (component as any).birthdayInYear(2, 29, 2027);
      expect(clamped.getMonth()).toBe(1);
      expect(clamped.getDate()).toBe(28);
    });
  });
});
