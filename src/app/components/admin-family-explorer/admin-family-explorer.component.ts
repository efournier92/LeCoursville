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
import { Subscription } from 'rxjs';
import { FamilyExplorerListItem, FamilyExplorerService } from 'src/app/services/family-explorer.service';
import { RtdbService } from 'src/app/services/rtdb.service';
import {
  AdminFamilyExplorerUploadDialogComponent,
  AdminFamilyExplorerUploadDialogData,
  AdminFamilyExplorerUploadDialogResult,
} from '../admin-family-explorer-upload-dialog/admin-family-explorer-upload-dialog.component';

interface ExplorerRow {
  id: string;
  title: string;
  published: boolean;
  updatedAt?: number;
}

@Component({
  selector: 'app-admin-family-explorer',
  templateUrl: './admin-family-explorer.component.html',
  styleUrls: ['./admin-family-explorer.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminFamilyExplorerComponent implements OnInit, OnDestroy {
  @ViewChild('successBanner') successBanner?: ElementRef<HTMLElement>;

  rows: ExplorerRow[] = [];
  loading = true;
  actionError = '';
  successMessage = '';
  searchTerm = '';

  private sub?: Subscription;

  constructor(
    private rtdb: RtdbService,
    private explorers: FamilyExplorerService,
    private cdr: ChangeDetectorRef,
    private dialog: MatDialog,
  ) {}

  ngOnInit(): void {
    this.sub = this.explorers.listArchives().subscribe({
      next: list => {
        this.rows = Object.entries(list || {}).map(([id, item]) => ({
          id,
          title: (item as FamilyExplorerListItem).title,
          published: (item as FamilyExplorerListItem).published === true,
          updatedAt: (item as FamilyExplorerListItem).updatedAt,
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

  get filteredRows(): ExplorerRow[] {
    const needle = this.searchTerm.trim().toLowerCase();
    if (!needle) {
      return this.rows;
    }
    return this.rows.filter(
      row => row.title.toLowerCase().includes(needle) || row.id.toLowerCase().includes(needle),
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
    const data: AdminFamilyExplorerUploadDialogData = {
      existingIds: this.rows.map(r => r.id),
      publishedById: Object.fromEntries(this.rows.map(r => [r.id, r.published])),
    };
    this.dialog
      .open<
        AdminFamilyExplorerUploadDialogComponent,
        AdminFamilyExplorerUploadDialogData,
        AdminFamilyExplorerUploadDialogResult
      >(AdminFamilyExplorerUploadDialogComponent, {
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

  async onTogglePublished(row: ExplorerRow): Promise<void> {
    this.actionError = '';
    try {
      // Publish switch writes exactly this leaf; the rest of the node is untouched.
      await this.rtdb.object(`familyExplorer/${row.id}/published`).set(!row.published);
    } catch (err) {
      this.actionError = (err as Error).message;
    }
  }
}
