import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { BehaviorSubject, Subject, of } from 'rxjs';

import { AdminUserUploadsComponent } from './admin-user-uploads.component';
import { UserUploadService } from '../../services/user-upload.service';
import { PhotoAlbumsService } from '../../services/photo-albums.service';
import { FirebaseService } from '../../services/firebase.service';
import { AnalyticsService } from '../../services/analytics.service';
import { FeatureFlagsService } from '../../services/feature-flags.service';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { MatDialog, MatDialogActions, MatDialogContent, MatDialogModule, MatDialogTitle } from '@angular/material/dialog';
import { UserUpload } from '../../models/user-upload';
import { PhotoAlbum } from '../../models/photo-album';

describe('AdminUserUploadsComponent', () => {
  let fixture: ComponentFixture<AdminUserUploadsComponent>;
  let component: AdminUserUploadsComponent;
  let uploads$: Subject<UserUpload[]>;
  let confirmSpy: jasmine.Spy;
  let approveUpload: jasmine.Spy;
  let rejectUpload: jasmine.Spy;
  let approveUploadToAlbum: jasmine.Spy;
  let createAlbum: jasmine.Spy;
  let albums$: BehaviorSubject<PhotoAlbum[]>;
  let photoAlbumsFlag: boolean;
  let closePreview: jasmine.Spy;
  let dialogOpen: jasmine.Spy;

  const upload = (id: string, status: UserUpload['status'] = 'pending'): UserUpload => {
    const item = new UserUpload();
    item.id = id;
    item.fileName = `${id}.png`;
    item.status = status;
    item.fileType = 'image/png';
    return item;
  };

  const previewTemplateRoot = () => {
    const viewRef = (component as any).previewDialog.createEmbeddedView({});
    viewRef.detectChanges();
    const root = document.createElement('div');
    for (const node of viewRef.rootNodes) {
      root.appendChild(node);
    }
    return { root, viewRef };
  };

  beforeEach(async () => {
    uploads$ = new Subject<UserUpload[]>();
    albums$ = new BehaviorSubject<PhotoAlbum[]>([]);
    photoAlbumsFlag = false;
    confirmSpy = jasmine.createSpy('confirm').and.returnValue(Promise.resolve(false));
    approveUpload = jasmine.createSpy('approveUpload').and.returnValue(Promise.resolve());
    approveUploadToAlbum = jasmine.createSpy('approveUploadToAlbum').and.returnValue(Promise.resolve());
    rejectUpload = jasmine.createSpy('rejectUpload').and.returnValue(Promise.resolve());
    createAlbum = jasmine.createSpy('createAlbum').and.returnValue(Promise.resolve({ id: 'new-album' }));
    closePreview = jasmine.createSpy('close');
    dialogOpen = jasmine.createSpy('open').and.returnValue({ close: closePreview });

    await TestBed.configureTestingModule({
      imports: [AdminUserUploadsComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: UserUploadService,
          useValue: {
            allUploads$: uploads$.asObservable(),
            approveUpload,
            approveUploadToAlbum,
            rejectUpload,
          },
        },
        { provide: PhotoAlbumsService, useValue: { albums$: albums$.asObservable(), createAlbum } },
        { provide: FirebaseService, useValue: { storage: {} } },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: ConfirmDialogService, useValue: { confirm: confirmSpy } },
        { provide: AnalyticsService, useValue: { logEvent: jasmine.createSpy('logEvent') } },
        {
          provide: FeatureFlagsService,
          useValue: { getAllFeatureFlags: () => of({ enablePhotoAlbums: { enabled: photoAlbumsFlag } }) },
        },
      ],
    })
    // The standalone component's imported MatDialogModule shadows the stub above.
    .overrideComponent(AdminUserUploadsComponent, {
      remove: { imports: [MatDialogModule] },
      add: { imports: [MatDialogTitle, MatDialogContent, MatDialogActions] },
    })
    .compileComponents();

    fixture = TestBed.createComponent(AdminUserUploadsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows skeleton rows until uploads load', () => {
    expect(component.uploadsLoading).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('.admin-skeleton-rows span').length).toBe(5);
    expect(fixture.nativeElement.querySelector('.admin-table')).toBeNull();
  });

  it('shows the caught-up empty state when nothing is pending', () => {
    uploads$.next([upload('approved-1', 'approved')]);
    fixture.detectChanges();
    expect(component.uploadsLoading).toBe(false);
    expect(fixture.nativeElement.querySelector('app-no-results-message')).not.toBeNull();
  });

  it('shows an error with retry when the upload stream fails', () => {
    uploads$.error(new Error('rtdb down'));
    fixture.detectChanges();
    expect(component.uploadsLoading).toBe(false);
    expect(fixture.nativeElement.querySelector('app-load-error')).not.toBeNull();
  });

  it('renders clickable rows without action buttons', () => {
    uploads$.next([upload('u1')]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.admin-table')).not.toBeNull();
    expect(el.querySelectorAll('td[data-label="File"]').length).toBe(1);
    expect(el.textContent).toContain('u1.png');
    expect(el.querySelectorAll('.uploads-table tbody button').length).toBe(0);

    const row = el.querySelector('.uploads-table tbody tr') as HTMLElement;
    expect(row.getAttribute('tabindex')).toBe('0');
    row.click();
    expect(component.previewUpload?.id).toBe('u1');
    expect(dialogOpen).toHaveBeenCalled();
  });

  it('renders disabled Approve/Reject in the modal for a decided upload', () => {
    const target = upload('u1', 'approved');
    uploads$.next([target]);
    fixture.detectChanges();
    component.setFilter('all');
    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector('.uploads-table tbody tr') as HTMLElement;
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();

    const { root, viewRef } = previewTemplateRoot();
    expect((root.querySelector('.preview-approve') as HTMLButtonElement).disabled).toBe(true);
    expect((root.querySelector('.preview-reject') as HTMLButtonElement).disabled).toBe(true);
    expect(root.querySelector('.upload-action-status')?.textContent?.trim()).toBe('Already approved');
    viewRef.destroy();
  });

  it('renders the Approve Upload header and inline album decision when enabled', async () => {
    photoAlbumsFlag = true;
    albums$.next([{ id: 'album-1', title: 'E2E Album One' } as PhotoAlbum]);
    const target = upload('u1');
    target.eventName = 'Reunion';
    uploads$.next([target]);
    fixture.detectChanges();

    await component.onPreview(target);
    fixture.detectChanges();

    const { root, viewRef } = previewTemplateRoot();
    expect(root.querySelector('.app-dialog-title')?.textContent).toContain('Approve Upload');
    expect(root.querySelector('.app-dialog-close')?.getAttribute('aria-label')).toBe('Close preview');
    expect(root.querySelector('.album-decision')).not.toBeNull();
    expect(root.querySelector('.album-decision-title')?.textContent).toContain('Add Photo to Album');
    expect(root.querySelector('.album-mode-toggle')).not.toBeNull();
    expect(root.querySelector('.album-decision')?.textContent).toContain('Use Existing');
    expect(root.querySelector('.album-decision')?.textContent).toContain('Create New');
    expect(root.querySelector('input[placeholder="Album title"]')).not.toBeNull();
    expect(component.newAlbumTitle).toBe('Reunion');
    viewRef.destroy();
  });

  it('approves with the inline new album title', async () => {
    photoAlbumsFlag = true;
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    await component.onPreview(target);
    component.newAlbumTitle = '  New Album  ';
    createAlbum.and.returnValue(Promise.resolve({ id: 'created-album' }));

    expect(await component.onApprove(target)).toBe(true);
    expect(createAlbum).toHaveBeenCalledWith('New Album');
    expect(approveUploadToAlbum).toHaveBeenCalledWith(target, 'created-album');
  });

  it('blocks approval when the inline album decision is invalid', async () => {
    photoAlbumsFlag = true;
    albums$.next([]);
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    await component.onPreview(target);
    component.approveMode = 'existing';
    component.selectedAlbumId = null;

    const { root, viewRef } = previewTemplateRoot();
    expect(root.querySelector('.album-mode-toggle')).not.toBeNull();
    const existingToggle = root.querySelector('mat-button-toggle') as HTMLElement;
    expect(existingToggle.classList.contains('mat-button-toggle-disabled')).toBe(true);
    expect((existingToggle.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
    viewRef.destroy();

    expect(await component.onApprove(target)).toBe(false);
    expect(createAlbum).not.toHaveBeenCalled();
    expect(approveUploadToAlbum).not.toHaveBeenCalled();
    expect(approveUpload).not.toHaveBeenCalled();
  });

  it('approves in one click', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();

    await component.onApprove(target);
    expect(approveUpload).toHaveBeenCalledWith(target);
  });

  it('ignores a second approve while the first is still in flight', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    let release!: () => void;
    approveUpload.and.returnValue(new Promise<void>((resolve) => { release = resolve; }));

    const first = component.onApprove(target);
    const second = component.onApprove(target);
    expect(await second).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(approveUpload).toHaveBeenCalledTimes(1);
  });

  it('refuses to reject a row that is no longer pending', async () => {
    const target = upload('u1', 'rejected');
    uploads$.next([target]);
    fixture.detectChanges();

    expect(await component.onReject(target)).toBe(false);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(rejectUpload).not.toHaveBeenCalled();
  });

  it('cancelling the reject confirmation keeps the upload', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();

    await component.onReject(target);
    expect(confirmSpy).toHaveBeenCalled();
    expect(rejectUpload).not.toHaveBeenCalled();
  });

  it('confirming the reject dialog rejects the upload', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    confirmSpy.and.returnValue(Promise.resolve(true));

    await component.onReject(target);
    expect(rejectUpload).toHaveBeenCalledWith(target);
  });

  it('approves from the preview dialog and closes it after success', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    (component as any).previewDialogRef = { close: closePreview };

    await component.onApproveFromPreview(target);

    expect(approveUpload).toHaveBeenCalledWith(target);
    expect(closePreview).toHaveBeenCalled();
  });

  it('keeps the preview dialog open when approval fails', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    (component as any).previewDialogRef = { close: closePreview };
    approveUpload.and.returnValue(Promise.reject(new Error('denied')));

    await component.onApproveFromPreview(target);

    expect(component.pageError).toContain('Couldn');
    expect(closePreview).not.toHaveBeenCalled();
  });

  it('rejects from the preview dialog and closes it after confirmation', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    (component as any).previewDialogRef = { close: closePreview };
    confirmSpy.and.returnValue(Promise.resolve(true));

    await component.onRejectFromPreview(target);

    expect(rejectUpload).toHaveBeenCalledWith(target);
    expect(closePreview).toHaveBeenCalled();
  });

  it('paginates uploads at 10 per page and resets the page on filter change', () => {
    uploads$.next(Array.from({ length: 11 }, (_, i) => upload(`u${i}`)));
    fixture.detectChanges();
    expect(component.pageData.items.length).toBe(10);
    expect(component.pageData.pageCount).toBe(2);

    component.nextPage();
    fixture.detectChanges();
    expect(component.pageData.items.length).toBe(1);

    component.setFilter('all');
    expect(component.page).toBe(1);
  });

  it('marks the active segmented filter with aria-pressed', () => {
    uploads$.next([]);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll('.gallery-segmented-btn');
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('surfaces an approve failure and clears the in-flight flag', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    approveUpload.and.returnValue(Promise.reject(new Error('denied')));

    await component.onApprove(target);
    fixture.detectChanges();

    expect(component.pageError).toContain('Couldn');
    expect(component.isProcessing('u1')).toBe(false);
    expect(fixture.nativeElement.querySelector('.action-error')).not.toBeNull();
  });

  it('surfaces a reject failure and clears the in-flight flag', async () => {
    const target = upload('u1');
    uploads$.next([target]);
    fixture.detectChanges();
    confirmSpy.and.returnValue(Promise.resolve(true));
    rejectUpload.and.returnValue(Promise.reject(new Error('denied')));

    await component.onReject(target);
    fixture.detectChanges();

    expect(component.pageError).toContain('Couldn');
    expect(component.isProcessing('u1')).toBe(false);
    expect(fixture.nativeElement.querySelector('.action-error')).not.toBeNull();
  });

  it('shows a file-listing error instead of the empty state on failure', async () => {
    await component.loadFilesInFolder('userUploads/missing');

    expect(component.isLoadingFiles).toBe(false);
    expect(component.filesError).toBeTruthy();
  });

  it('counts failed blob fetches in the ZIP notice', () => {
    const notice = (component as any).buildZipNotice('Folder', 10, 5, 2);

    expect(notice).toContain('5 of 10');
    expect(notice).toContain('2 files could not be added');
  });

  it('has no ZIP notice when every file was added', () => {
    expect((component as any).buildZipNotice('Folder', 3, 3, 0)).toBeNull();
  });
});
