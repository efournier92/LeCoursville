import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { Photo } from 'src/app/models/photo';
import { PhotoAlbum } from 'src/app/models/photo-album';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import {
  PhotoEditDialogComponent,
  PhotoEditDialogData,
} from './photo-edit-dialog.component';

describe('PhotoEditDialogComponent', () => {
  let fixture: ComponentFixture<PhotoEditDialogComponent>;
  let component: PhotoEditDialogComponent;
  let dialogRef: { close: jasmine.Spy };
  let confirmSpy: jasmine.Spy;
  let setCover: jasmine.Spy;
  let save: jasmine.Spy;
  let deletePhoto: jasmine.Spy;
  let data: PhotoEditDialogData;

  const album = (coverPhotoId: string | null = 'p1'): PhotoAlbum => ({
    id: 'a1',
    title: 'Album One',
    coverPhotoId,
    createdAt: 1,
    updatedAt: 1,
  });

  const photo = (overrides: Partial<Photo> = {}): Photo => ({
    id: 'p2',
    albumId: 'a1',
    info: 'Beach day',
    location: 'Pier',
    year: 1999,
    takenBy: 'Ada',
    isYearCirca: false,
    url: 'https://example.com/p2.jpg',
    path: 'photos/p2.jpg',
    thumbUrl: 'https://example.com/p2-thumb.jpg',
    ...overrides,
  } as Photo);

  async function create(overrides: Partial<PhotoEditDialogData> = {}): Promise<void> {
    data = {
      photo: photo(),
      album: album(),
      isCover: false,
      setCover,
      save,
      deletePhoto,
      ...overrides,
    };
    await TestBed.configureTestingModule({
      imports: [PhotoEditDialogComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: ConfirmDialogService, useValue: { confirm: confirmSpy } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PhotoEditDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    dialogRef = { close: jasmine.createSpy('close') };
    confirmSpy = jasmine.createSpy('confirm').and.returnValue(Promise.resolve(false));
    setCover = jasmine.createSpy('setCover').and.returnValue(Promise.resolve());
    save = jasmine.createSpy('save').and.returnValue(Promise.resolve());
    deletePhoto = jasmine.createSpy('deletePhoto').and.returnValue(Promise.resolve());
  });

  it('titles the dialog Edit Photo and renders the labelled action controls', async () => {
    await create();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('h2.app-dialog-title')?.textContent).toContain('Edit Photo');
    expect(el.querySelector('button.app-dialog-close')?.getAttribute('aria-label')).toBe('Close');
    expect(el.querySelector('.photo-dialog-cover .photo-dialog-action-label')?.textContent).toBe('Cover');
    expect(el.querySelector('.photo-dialog-download .photo-dialog-action-label')?.textContent).toBe('Download');
    expect(el.querySelector('.photo-dialog-delete .photo-dialog-action-label')?.textContent).toBe('Delete');
    expect(el.querySelector('.photo-dialog-delete')?.getAttribute('aria-label')).toBe('Delete photo');
    const actionLabels = Array.from(el.querySelectorAll('.photo-dialog-actions button'))
      .map(button => button.textContent?.trim());
    expect(actionLabels).toContain('Cancel');
    expect(actionLabels).toContain('Save');
  });

  it('prefills a deep-cloned draft from the photo', async () => {
    await create();

    expect(component.draft.info).toBe('Beach day');
    expect(component.draft.location).toBe('Pier');
    expect(component.draft.year).toBe(1999);
    expect(component.draft.takenBy).toBe('Ada');
    expect(component.draft.isYearCirca).toBe(false);

    component.draft.info = 'Changed';
    expect(data.photo.info).toBe('Beach day');
  });

  it('saves the edited draft and closes on success', async () => {
    await create();
    component.draft.info = 'Updated caption';
    component.draft.isYearCirca = true;

    await component.onSave();

    expect(save).toHaveBeenCalledWith(jasmine.objectContaining({
      id: 'p2',
      info: 'Updated caption',
      isYearCirca: true,
    }));
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'saved' });
  });

  it('guards Save against a double-submit', async () => {
    let release!: () => void;
    save.and.returnValue(new Promise<void>(resolve => { release = resolve; }));
    await create();

    const first = component.onSave();
    const second = component.onSave();
    expect(save).toHaveBeenCalledTimes(1);

    release();
    await Promise.all([first, second]);
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
  });

  it('stays open with an inline error and re-enables Save when saving fails', async () => {
    save.and.returnValue(Promise.reject(new Error('denied')));
    await create();
    component.draft.info = 'Updated caption';

    await component.onSave();
    fixture.detectChanges();

    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(component.saving).toBe(false);
    expect(component.error).toContain('Couldn’t save the photo');
    expect(fixture.nativeElement.querySelector('.dialog-error')?.getAttribute('role')).toBe('alert');
    const saveButton = fixture.nativeElement.querySelector('.photo-dialog-actions-primary button[mat-flat-button]') as HTMLButtonElement;
    expect(saveButton.disabled).toBe(false);
  });

  it('disables the dialog chrome and cancel while saving', async () => {
    let release!: () => void;
    save.and.returnValue(new Promise<void>(resolve => { release = resolve; }));
    await create();

    const pending = component.onSave();
    fixture.detectChanges();

    const closeButton = fixture.nativeElement.querySelector('button.app-dialog-close') as HTMLButtonElement;
    expect(closeButton.disabled).toBe(true);
    component.onCancel();
    expect(dialogRef.close).not.toHaveBeenCalled();

    release();
    await pending;
  });

  it('cancels without saving and closes', async () => {
    await create();

    component.onCancel();

    expect(save).not.toHaveBeenCalled();
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'cancel' });
  });

  it('sets the photo as cover and toggles the pressed state on success', async () => {
    await create();
    const cover = fixture.nativeElement.querySelector('.photo-dialog-cover') as HTMLElement;
    expect(cover.getAttribute('aria-pressed')).toBe('false');
    expect(cover.getAttribute('aria-label')).toBe('Set as album cover');

    await component.onSetCover();
    fixture.detectChanges();

    expect(setCover).toHaveBeenCalledWith('p2');
    expect(component.isCover).toBe(true);
    expect(cover.getAttribute('aria-pressed')).toBe('true');
    expect(cover.getAttribute('aria-label')).toBe('Album cover');
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('keeps the prior cover state and shows an error when setting the cover fails', async () => {
    setCover.and.returnValue(Promise.reject(new Error('denied')));
    await create();

    await component.onSetCover();
    fixture.detectChanges();

    expect(component.isCover).toBe(false);
    expect(component.error).toContain('Couldn’t set the album cover');
  });

  it('prompts with the delete copy and does nothing when cancelled', async () => {
    await create();

    await component.onDelete();

    expect(confirmSpy).toHaveBeenCalledWith(jasmine.objectContaining({
      title: 'Delete Photo?',
      message: 'Delete “Beach day” from “Album One”? This cannot be undone.',
      confirmLabel: 'Delete photo',
      destructive: true,
    }));
    expect(deletePhoto).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('uses the generic noun when the photo has no caption', async () => {
    await create({ photo: photo({ info: '' }) });

    await component.onDelete();

    expect(confirmSpy).toHaveBeenCalledWith(jasmine.objectContaining({
      message: 'Delete this photo from “Album One”? This cannot be undone.',
    }));
  });

  it('deletes the photo and closes once confirmed', async () => {
    confirmSpy.and.returnValue(Promise.resolve(true));
    await create({ isCover: true });

    await component.onDelete();

    expect(deletePhoto).toHaveBeenCalledWith(jasmine.objectContaining({ id: 'p2' }), true);
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'deleted' });
  });

  it('stays open with an inline error when deleting fails', async () => {
    confirmSpy.and.returnValue(Promise.resolve(true));
    deletePhoto.and.returnValue(Promise.reject(new Error('denied')));
    await create();

    await component.onDelete();
    fixture.detectChanges();

    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(component.deleting).toBe(false);
    expect(component.error).toContain('Couldn’t delete the photo');
  });

  it('renders the download link with the photo url and new-tab attributes', async () => {
    await create();
    const link = fixture.nativeElement.querySelector('a.photo-dialog-download') as HTMLAnchorElement;

    expect(link.getAttribute('href')).toBe('https://example.com/p2.jpg');
    expect(link.getAttribute('download')).toBe('photos/p2.jpg');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('aria-label')).toBe('Download photo in a new tab');
    expect(link.getAttribute('matTooltip') ?? link.getAttribute('mattooltip')).toBe('Download in a new tab');
  });
});
