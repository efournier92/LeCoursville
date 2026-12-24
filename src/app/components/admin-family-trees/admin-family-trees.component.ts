import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Subscription, firstValueFrom } from 'rxjs';
import {
  FamilyTree,
  FamilyTreeListItem,
  FamilyTreesService,
} from 'src/app/services/family-trees.service';
import {
  AdminFamilyTreesUploadDialogComponent,
  AdminFamilyTreesUploadDialogData,
  AdminFamilyTreesUploadDialogResult,
} from '../admin-family-trees-upload-dialog/admin-family-trees-upload-dialog.component';

interface FamilyTreeRow {
  slug: string;
  title: string;
  published: boolean;
  updatedAt?: number;
}

@Component({
  selector: 'app-admin-family-trees',
  templateUrl: './admin-family-trees.component.html',
  styleUrls: ['./admin-family-trees.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminFamilyTreesComponent implements OnInit, OnDestroy {
  @ViewChild('successBanner') successBanner?: ElementRef<HTMLElement>;

  rows: FamilyTreeRow[] = [];
  loading = true;
  actionError = '';
  successMessage = '';
  searchTerm = '';

  private sub?: Subscription;

  constructor(
    private familyTrees: FamilyTreesService,
    private cdr: ChangeDetectorRef,
    private dialog: MatDialog,
  ) {}

  ngOnInit(): void {
    this.sub = this.familyTrees.listArchives().subscribe({
      next: list => {
        this.rows = Object.entries(list || {}).map(([slug, item]) => ({
          slug,
          title: (item as FamilyTreeListItem).title,
          published: (item as FamilyTreeListItem).published === true,
          updatedAt: (item as FamilyTreeListItem).updatedAt,
        }));
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.actionError = 'Could not load the archives.';
      },
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get filteredRows(): FamilyTreeRow[] {
    const needle = this.searchTerm.trim().toLowerCase();
    if (!needle) {
      return this.rows;
    }
    return this.rows.filter(
      row => row.title.toLowerCase().includes(needle) || row.slug.toLowerCase().includes(needle),
    );
  }

  get archiveCountLabel(): string {
    return `${this.filteredRows.length} ${this.filteredRows.length === 1 ? 'archive' : 'archives'}`;
  }

  onSearchChange(term: string): void {
    this.searchTerm = term;
  }

  clearSearch(): void {
    this.searchTerm = '';
  }

  openUpload(): void {
    this.openDialog(this.baseDialogData());
  }

  async openEditor(row: FamilyTreeRow): Promise<void> {
    let tree: FamilyTree | null;
    try {
      tree = await firstValueFrom(this.familyTrees.getArchive(row.slug));
    } catch {
      tree = null;
    }
    if (!tree) {
      this.actionError = 'Could not load the archive.';
      return;
    }
    this.openDialog({ ...this.baseDialogData(), editTree: { slug: row.slug, tree } });
  }

  onRowClick(event: MouseEvent, row: FamilyTreeRow): void {
    if ((event.target as Element | null)?.closest?.('a,button')) {
      return;
    }
    void this.openEditor(row);
  }

  onRowKeydown(event: KeyboardEvent, row: FamilyTreeRow): void {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      void this.openEditor(row);
    }
  }

  private baseDialogData(): AdminFamilyTreesUploadDialogData {
    return {
      existingSlugs: this.rows.map(r => r.slug),
      publishedBySlug: Object.fromEntries(this.rows.map(r => [r.slug, r.published])),
    };
  }

  private openDialog(data: AdminFamilyTreesUploadDialogData): void {
    this.dialog
      .open<
        AdminFamilyTreesUploadDialogComponent,
        AdminFamilyTreesUploadDialogData,
        AdminFamilyTreesUploadDialogResult
      >(AdminFamilyTreesUploadDialogComponent, {
        data,
        width: '640px',
        maxWidth: '96vw',
        panelClass: 'admin-family-upload-dialog',
      })
      .afterClosed()
      .subscribe(result => {
        if (!result?.uploaded) {
          return;
        }
        this.successMessage = result.message;
        this.cdr.detectChanges();
        this.successBanner?.nativeElement.focus({ preventScroll: true });
        this.successBanner?.nativeElement.scrollIntoView({ block: 'nearest' });
      });
  }
}
