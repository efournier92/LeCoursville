import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { FamilyTreeIndexEntry, FamilyTreesService } from 'src/app/services/family-trees.service';

export interface FamilyTreeIndexCard {
  slug: string;
  title: string;
  peopleCount?: number;
  updatedAt?: number;
}

@Component({
  selector: 'app-family-trees-index',
  templateUrl: './family-trees-index.component.html',
  styleUrls: ['./family-trees-index.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class FamilyTreesIndexComponent implements OnInit, OnDestroy {
  status: 'loading' | 'error' | 'ready' = 'loading';
  trees: FamilyTreeIndexCard[] = [];
  skeletonIterations = [1, 2, 3, 4, 5, 6];

  private sub?: Subscription;

  constructor(private familyTrees: FamilyTreesService) {}

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get meta(): string {
    const count = this.trees.length;
    return `${count} ${count === 1 ? 'tree' : 'trees'}`;
  }

  peopleLabel(count?: number): string {
    const people = count ?? 0;
    return `${people} ${people === 1 ? 'person' : 'people'}`;
  }

  load(): void {
    this.status = 'loading';
    this.sub?.unsubscribe();
    this.sub = this.familyTrees.listTreeIndex().subscribe({
      next: index => {
        const entries: [string, FamilyTreeIndexEntry][] = Object.entries(index || {});
        this.trees = entries
          .filter(([, entry]) => entry.published === true)
          .map(([slug, entry]) => ({
            slug,
            title: entry.title,
            peopleCount: entry.peopleCount,
            updatedAt: entry.updatedAt,
          }))
          .sort((a, b) => a.title.localeCompare(b.title));
        this.status = 'ready';
      },
      error: () => {
        this.status = 'error';
      },
    });
  }
}
