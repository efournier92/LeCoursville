import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { FamilyTreesModule } from './family-trees.module';
import { FamilyTreesComponent } from './family-trees.component';
import { FamilyTree, FamilyTreesService, FamilyPerson } from 'src/app/services/family-trees.service';

function person(overrides: Partial<FamilyPerson> & { id: string }): FamilyPerson {
  return { given: overrides.id, surname: 'Fern', ...overrides };
}

function archive(people: FamilyPerson[], title = 'The Ferns'): FamilyTree {
  return {
    title,
    published: true,
    people: Object.fromEntries(people.map(entry => [entry.id, entry])),
  };
}

describe('FamilyTreesComponent', () => {
  let fixture: ComponentFixture<FamilyTreesComponent>;
  let component: FamilyTreesComponent;
  let getArchive: ReturnType<typeof vi.fn>;
  let paramMap: BehaviorSubject<ParamMap>;
  const originalMatchMedia = window.matchMedia;

  function stubDesktop(matches: boolean): void {
    window.matchMedia = vi.fn().mockReturnValue({
      matches,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
  }

  beforeEach(async () => {
    getArchive = vi.fn();
    paramMap = new BehaviorSubject(convertToParamMap({ slug: 'ferns' }));
    await TestBed.configureTestingModule({
      imports: [TestSharedModule, FamilyTreesModule],
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: paramMap.asObservable() } },
        { provide: FamilyTreesService, useValue: { getArchive } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  function create(): void {
    fixture = TestBed.createComponent(FamilyTreesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('clears the loading state when the archive read is denied', () => {
    getArchive.mockReturnValue(throwError(() => new Error('permission_denied')));
    stubDesktop(true);
    create();

    expect(component.loading).toBe(false);
    expect(component.available).toBe(false);
    expect(component.familyTree).toBeNull();
    expect(component.people).toEqual([]);
    expect(fixture.nativeElement.querySelector('[data-testid="family-trees-empty"]')).not.toBeNull();
  });

  it('focuses the panel on selection and restores focus on clear', async () => {
    getArchive.mockReturnValue(of(archive([person({ id: 'a', given: 'Adam', sex: 'M', birthDate: '1900' })])));
    stubDesktop(true);
    create();
    const trigger = fixture.nativeElement.querySelector('[data-testid="family-root-a"]') as HTMLElement;
    trigger.focus();
    component.select('a');
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));

    const panel = fixture.nativeElement.querySelector('[data-testid="family-panel"]') as HTMLElement;
    expect(document.activeElement).toBe(panel);

    component.clearSelection();
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(trigger);
  });

  it('restores focus to the opener when re-selecting from the panel after an unfocused click', async () => {
    getArchive.mockReturnValue(of(archive([
      person({ id: 'a', given: 'Adam', sex: 'M', birthDate: '1900' }),
      person({ id: 'b', given: 'Bea' }),
    ])));
    stubDesktop(true);
    create();
    const trigger = fixture.nativeElement.querySelector('[data-testid="family-root-a"]') as HTMLElement;
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    component.select('a');
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));

    const panel = fixture.nativeElement.querySelector('[data-testid="family-panel"]') as HTMLElement;
    panel.focus();
    expect(document.activeElement?.closest('app-family-panel')).not.toBeNull();

    component.select('b');
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));

    component.clearSelection();
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on a document Escape while focus is outside the panel', async () => {
    getArchive.mockReturnValue(of(archive([person({ id: 'a', given: 'Adam' })])));
    stubDesktop(true);
    create();
    component.select('a');
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));

    const search = fixture.nativeElement.querySelector('[data-testid="family-search"]') as HTMLElement;
    search.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(component.selectedId).toBeNull();
  });

  it('keeps chart navigation from moving focus into the panel', async () => {
    getArchive.mockReturnValue(of(archive([person({ id: 'a', given: 'Adam' })])));
    stubDesktop(true);
    create();
    const trigger = fixture.nativeElement.querySelector('[data-testid="family-root-a"]') as HTMLElement;
    trigger.focus();
    component.select('a', false);
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(trigger);
  });

  it('uses a side drawer at desktop widths', () => {
    getArchive.mockReturnValue(of(null));
    stubDesktop(true);
    create();
    expect(component.drawerMode).toBe('side');
  });

  it('uses an overlay drawer below 1280px', () => {
    getArchive.mockReturnValue(of(null));
    stubDesktop(false);
    create();
    expect(component.drawerMode).toBe('over');
  });

  it('renders the roots row for a single founder', () => {
    getArchive.mockReturnValue(of(archive([person({ id: 'a', given: 'Adam', sex: 'M', birthDate: '1900' })])));
    stubDesktop(true);
    create();

    const context = fixture.nativeElement.querySelector('[data-testid="family-context"]') as HTMLElement;
    expect(context).not.toBeNull();
    const row = context.querySelector('[data-testid="family-roots"]') as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.closest('app-page-toolbar')).toBeNull();
    expect(context.querySelector('[data-testid="family-hint"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-page-toolbar [data-testid="family-search"]')).not.toBeNull();
    const button = row.querySelector('[data-testid="family-root-a"]') as HTMLElement;
    expect(button).not.toBeNull();
    expect(button.textContent).toContain('Adam Fern');
    expect(button.textContent).toContain('1900');
    expect(button.querySelector('.root-years')?.textContent).toContain('1900');
  });

  it('pluralizes the subtitle and counts the whole archive', () => {
    getArchive.mockReturnValue(of(archive([person({ id: 'a', given: 'Adam' }), person({ id: 'b', given: 'Beth' })])));
    stubDesktop(true);
    create();

    expect(fixture.nativeElement.querySelector('.page-toolbar-meta')?.textContent).toContain('2 People · 1 Generation');
    expect(fixture.nativeElement.querySelector('[data-testid="family-hint"]')?.textContent).toContain('Select a name for details.');
  });

  it('announces loading with a hidden status while the archive loads', () => {
    getArchive.mockReturnValue(new Subject());
    stubDesktop(true);
    create();

    const status = fixture.nativeElement.querySelector('.visually-hidden[role="status"]') as HTMLElement;
    expect(status?.textContent).toContain('Loading the family tree');
  });

  it('counts the founders generation in a couple-shaped archive', () => {
    getArchive.mockReturnValue(of(archive([
      person({ id: 'fa-1', given: 'Fred', sex: 'M', spouseIds: ['fa-2'], childIds: ['fa-3'] }),
      person({ id: 'fa-2', given: 'Flo', sex: 'F', spouseIds: ['fa-1'] }),
      person({ id: 'fa-3', given: 'Gail', fatherId: 'fa-1', motherId: 'fa-2', childIds: ['fa-4'] }),
      person({ id: 'fa-4', given: 'Hana', fatherId: 'fa-3', childIds: ['fa-5'] }),
      person({ id: 'fa-5', given: 'Ivo', fatherId: 'fa-4' }),
    ])));
    stubDesktop(true);
    create();

    expect(fixture.nativeElement.querySelector('.page-toolbar-meta')?.textContent).toContain('5 People · 4 Generations');
    const items = Array.from(fixture.nativeElement.querySelectorAll('.root-item')) as HTMLElement[];
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.root-join')).toBeNull();
    expect(items[1].firstElementChild?.classList.contains('root-join')).toBe(true);
    expect(items[1].querySelector('.root-join + .root-btn')).not.toBeNull();
  });

  it('re-loads and resets state when the route family id changes', () => {
    getArchive.mockReturnValue(of(archive([person({ id: 'a', given: 'Adam' })])));
    stubDesktop(true);
    create();
    component.select('a');
    fixture.detectChanges();
    expect(component.slug).toBe('ferns');

    getArchive.mockReturnValue(of(archive([person({ id: 'z', given: 'Zoe' })], 'The Wolves')));
    paramMap.next(convertToParamMap({ slug: 'wolf' }));
    fixture.detectChanges();

    expect(component.slug).toBe('wolf');
    expect(getArchive).toHaveBeenLastCalledWith('wolf');
    expect(component.loading).toBe(false);
    expect(component.selectedId).toBeNull();
    expect(component.people.map(entry => entry.id)).toEqual(['z']);
    expect(component.familyTree?.title).toBe('The Wolves');
    expect(fixture.nativeElement.querySelector('.page-toolbar-title')?.textContent).toContain('The Wolves');
  });
});
