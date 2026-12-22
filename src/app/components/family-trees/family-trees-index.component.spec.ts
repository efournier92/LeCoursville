import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { TestSharedModule } from '../../../test-shared.module';
import { FamilyTreesModule } from './family-trees.module';
import { FamilyTreesIndexComponent } from './family-trees-index.component';
import { FamilyTreeIndexEntry, FamilyTreesService } from 'src/app/services/family-trees.service';

describe('FamilyTreesIndexComponent', () => {
  let fixture: ComponentFixture<FamilyTreesIndexComponent>;
  let component: FamilyTreesIndexComponent;
  let listTreeIndex: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    listTreeIndex = vi.fn();
    await TestBed.configureTestingModule({
      imports: [TestSharedModule, FamilyTreesModule],
      providers: [{ provide: FamilyTreesService, useValue: { listTreeIndex } }],
    }).compileComponents();
  });

  function create(): void {
    fixture = TestBed.createComponent(FamilyTreesIndexComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('announces loading then renders published cards sorted by title', () => {
    const subject = new Subject<Record<string, FamilyTreeIndexEntry> | null>();
    listTreeIndex.mockReturnValue(subject);
    create();

    expect(fixture.nativeElement.querySelector('[data-testid="family-trees-index-loading"]')).not.toBeNull();
    const status = fixture.nativeElement.querySelector('.visually-hidden[role="status"]') as HTMLElement;
    expect(status?.textContent).toContain('Loading the family trees');

    subject.next({
      zeta: { title: 'Zeta', published: true, peopleCount: 1, updatedAt: 1700000000000 },
      alpha: { title: 'Alpha', published: true, peopleCount: 4, updatedAt: 1700000000000 },
      hidden: { title: 'Hidden', published: false, peopleCount: 2 },
    });
    fixture.detectChanges();

    const cards = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid^="family-tree-card-"]'),
    ) as HTMLElement[];
    expect(cards.map(card => card.getAttribute('data-testid'))).toEqual([
      'family-tree-card-alpha',
      'family-tree-card-zeta',
    ]);
    expect(cards[0].getAttribute('href')).toBe('/family-trees/alpha');
    expect(cards[0].textContent).toContain('Alpha');
    expect(cards[0].textContent).toContain('4 people');
    expect(cards[1].textContent).toContain('1 person');
    expect(fixture.nativeElement.querySelector('.page-toolbar-meta')?.textContent).toContain('2 trees');
  });

  it('shows the friendly empty state when no trees are published', () => {
    listTreeIndex.mockReturnValue(of({
      draft: { title: 'Draft', published: false },
    }));
    create();

    const empty = fixture.nativeElement.querySelector('[data-testid="family-trees-index-empty"]') as HTMLElement;
    expect(empty).not.toBeNull();
    expect(empty.textContent).toContain('No family trees yet');
    expect(empty.querySelector('mat-icon')?.textContent).toContain('account_tree');
    expect(fixture.nativeElement.querySelector('.page-toolbar-meta')?.textContent).toContain('0 trees');
  });

  it('shows the error state and retries the load', () => {
    listTreeIndex
      .mockReturnValueOnce(throwError(() => new Error('denied')))
      .mockReturnValueOnce(of({ alpha: { title: 'Alpha', published: true, peopleCount: 2 } }));
    create();

    expect(fixture.nativeElement.querySelector('app-load-error')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain("We couldn't load the family trees.");

    (fixture.nativeElement.querySelector('app-load-error button') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(listTreeIndex).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('[data-testid="family-tree-card-alpha"]')).not.toBeNull();
  });
});
