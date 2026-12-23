import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { FamilyTree, FamilyTreesService, FamilyPerson } from 'src/app/services/family-trees.service';
import { archiveGenerationCount, Branch, buildBranches, findFoundingCouple, personName, yearsOf } from './family-tree.model';
import { firstName, shortName } from '../shared/person-name';
import { treeContainsId } from '../shared/tree-filter';
import { FamilyPanelComponent } from './family-panel.component';

@Component({
  selector: 'app-family-trees',
  templateUrl: './family-trees.component.html',
  styleUrls: ['./family-trees.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class FamilyTreesComponent implements OnInit, OnDestroy {
  slug = '';
  loading = true;
  familyTree: FamilyTree | null = null;
  available = false;
  people: FamilyPerson[] = [];
  searchText = '';
  selectedId: string | null = null;
  isDesktop = true;
  private desktopMedia?: MediaQueryList;
  private readonly onDesktopChange = (event: MediaQueryListEvent): void => {
    this.isDesktop = event.matches;
  };

  personName = personName;
  shortName = shortName;
  yearsOf = yearsOf;

  @ViewChild(FamilyPanelComponent) familyPanel?: FamilyPanelComponent;

  private returnFocusTarget: HTMLElement | null = null;
  private openerId: string | null = null;
  private sub?: Subscription;
  private routeSub?: Subscription;
  private archiveSub?: Subscription;

  constructor(
    private route: ActivatedRoute,
    private familyTrees: FamilyTreesService,
    private host: ElementRef<HTMLElement>,
  ) {}

  ngOnInit(): void {
    if (typeof window !== 'undefined') {
      // Side mode pushes the chart; only use it where three fixed card
      // columns stay comfortable. Narrower desktops use the overlay drawer.
      this.desktopMedia = window.matchMedia('(min-width: 1280px)');
      this.isDesktop = this.desktopMedia.matches;
      this.desktopMedia.addEventListener('change', this.onDesktopChange);
    }
    this.routeSub = this.route.paramMap.subscribe(params => {
      const slug = params.get('slug') || '';
      if (slug === this.slug) {
        return;
      }
      this.slug = slug;
      this.archiveSub?.unsubscribe();
      this.loading = true;
      this.familyTree = null;
      this.available = false;
      this.people = [];
      this.selectedId = null;
      this.returnFocusTarget = null;
      this.openerId = null;
      this.archiveSub = this.familyTrees.getArchive(slug).subscribe({
        next: familyTree => {
          this.loading = false;
          this.familyTree = familyTree;
          this.available = !!familyTree && familyTree.published === true;
          this.people = familyTree?.people ? Object.values(familyTree.people) : [];
          if (this.selectedId && !familyTree?.people?.[this.selectedId]) {
            this.selectedId = null;
            this.returnFocusTarget = null;
            this.openerId = null;
          }
        },
        error: () => {
          this.loading = false;
          this.available = false;
          this.familyTree = null;
          this.people = [];
        },
      });
    });
  }

  ngOnDestroy(): void {
    this.desktopMedia?.removeEventListener('change', this.onDesktopChange);
    this.routeSub?.unsubscribe();
    this.archiveSub?.unsubscribe();
  }

  private peopleRef: FamilyPerson[] | null = null;
  private branchCache: Branch[] = [];
  private coupleCache: FamilyPerson[] = [];
  private generationsCache = 0;

  private sync(): void {
    if (this.peopleRef !== this.people) {
      this.peopleRef = this.people;
      this.branchCache = buildBranches(this.people);
      this.coupleCache = findFoundingCouple(this.people);
      this.generationsCache = archiveGenerationCount(this.people);
    }
  }

  get branches(): Branch[] {
    this.sync();
    return this.branchCache;
  }

  get couple(): FamilyPerson[] {
    this.sync();
    return this.coupleCache;
  }

  get coupleNames(): string {
    return this.couple.map(personName).join(' and ');
  }

  get coupleLabel(): string {
    return this.couple.map(firstName).join(' and ');
  }

  get generations(): number {
    this.sync();
    return this.generationsCache;
  }

  get countsLabel(): string {
    return `${this.people.length} ${this.people.length === 1 ? 'Person' : 'People'} · ${this.generations} ${this.generations === 1 ? 'Generation' : 'Generations'}`;
  }

  select(id: string, focusPanel = true): void {
    const active = typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null;
    const host = this.host?.nativeElement;
    const fromPanel = !!active?.closest?.('app-family-panel');
    if (!fromPanel) {
      this.openerId = id;
      if (active && host?.contains(active)) {
        this.returnFocusTarget = active;
      }
    }
    const wasClosed = !this.selectedId;
    this.selectedId = id;
    if (fromPanel) {
      this.schedulePanelFocusIfStranded();
    } else if (wasClosed && focusPanel) {
      this.schedulePanelFocus(active);
    }
  }

  clearSelection(): void {
    const wasOpen = !!this.selectedId;
    const openerId = this.openerId;
    const target = this.returnFocusTarget;
    this.selectedId = null;
    this.returnFocusTarget = null;
    this.openerId = null;
    if (!wasOpen || typeof window === 'undefined') {
      return;
    }
    setTimeout(() => {
      if (typeof document === 'undefined') {
        return;
      }
      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
        return;
      }
      this.visibleTrigger(openerId)?.focus({ preventScroll: true });
    }, 0);
  }

  @HostListener('document:keydown.escape')
  onDocumentEscape(): void {
    if (this.selectedId) {
      this.clearSelection();
    }
  }

  private schedulePanelFocus(opener: HTMLElement | null): void {
    if (typeof window === 'undefined') {
      return;
    }
    setTimeout(() => {
      if (typeof document === 'undefined') {
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      if (active === opener || !active || active === document.body) {
        this.familyPanel?.focusPanel();
      }
    }, 0);
  }

  private schedulePanelFocusIfStranded(): void {
    if (typeof window === 'undefined') {
      return;
    }
    setTimeout(() => {
      if (typeof document === 'undefined') {
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body) {
        this.familyPanel?.focusPanel();
      }
    }, 0);
  }

  private visibleTrigger(id: string | null): HTMLElement | null {
    const host = this.host?.nativeElement;
    if (!host || !id) {
      return null;
    }
    const candidates = Array.from(
      host.querySelectorAll<HTMLElement>(`[data-person="${id}"], [data-testid="family-root-${id}"]`),
    );
    return candidates.find(el => el.offsetParent !== null || el.getClientRects().length > 0)
      || candidates.find(el => el.isConnected)
      || null;
  }

  get drawerMode(): 'side' | 'over' {
    return this.isDesktop ? 'side' : 'over';
  }

  /** A backdrop click or Escape closes the drawer; mirror that to the selection. */
  onDrawerOpenedChange(opened: boolean): void {
    if (!opened) {
      this.clearSelection();
    }
  }

  get selected(): FamilyPerson | null {
    if (!this.selectedId || !this.familyTree?.people) {
      return null;
    }
    return this.familyTree.people[this.selectedId] || null;
  }

  /** The chart's branch tint for the selected person, so the panel's color bar matches. */
  private colorCache: { id: string | null; branches: Branch[]; color: string } = { id: null, branches: [], color: '' };

  get selectedBranchColor(): string {
    const id = this.selectedId;
    const branches = this.branches;
    if (this.colorCache.id === id && this.colorCache.branches === branches) {
      return this.colorCache.color;
    }
    let color = '';
    if (id) {
      const branch = branches.find(candidate => treeContainsId(candidate.tree, id, node => node.person.id, node => node.spouses.map(spouse => spouse.id)));
      color = branch ? branch.color : '';
    }
    this.colorCache = { id, branches, color };
    return color;
  }
}
