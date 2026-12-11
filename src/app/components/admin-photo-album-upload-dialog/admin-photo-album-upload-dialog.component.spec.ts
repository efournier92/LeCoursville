import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import {
  AdminPhotoAlbumUploadDialogComponent,
  AdminPhotoAlbumUploadDialogData,
} from './admin-photo-album-upload-dialog.component';

describe('AdminPhotoAlbumUploadDialogComponent', () => {
  let fixture: ComponentFixture<AdminPhotoAlbumUploadDialogComponent>;
  let component: AdminPhotoAlbumUploadDialogComponent;
  let dialogRef: { close: jasmine.Spy };
  let data: AdminPhotoAlbumUploadDialogData;

  const image = (name = 'photo.jpg'): File => new File([''], name, { type: 'image/jpeg' });

  async function create(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [AdminPhotoAlbumUploadDialogComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminPhotoAlbumUploadDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    dialogRef = { close: jasmine.createSpy('close') };
    data = { albumTitle: '' };
  });

  it('disables submit until the title is valid and files are chosen', async () => {
    await create();
    const submit = fixture.nativeElement.querySelector('button[mat-flat-button]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    component.title = 'Reunion 2026';
    fixture.detectChanges();
    expect(submit.disabled).toBe(true);

    component.files = [image()];
    fixture.detectChanges();
    expect(submit.disabled).toBe(false);

    component.title = '  ';
    fixture.detectChanges();
    expect(submit.disabled).toBe(true);
  });

  it('shows a required-field message after blur when the title is empty', async () => {
    await create();
    expect(fixture.nativeElement.querySelector('.upload-dialog-error')).toBeNull();

    component.onBlur();
    fixture.detectChanges();
    const error = fixture.nativeElement.querySelector('.upload-dialog-error');
    expect(error?.textContent).toContain('required');
    expect(error.getAttribute('role')).toBe('alert');
  });

  it('renders the no-images warning as an alert once touched', async () => {
    await create();
    expect(fixture.nativeElement.querySelector('.upload-dialog-warning')).toBeNull();

    component.touched = true;
    fixture.detectChanges();
    const warning = fixture.nativeElement.querySelector('.upload-dialog-warning');
    expect(warning).not.toBeNull();
    expect(warning.getAttribute('role')).toBe('alert');
  });

  it('closes with a start result and the chosen files on submit', async () => {
    await create();
    const files = [image()];
    component.title = 'Reunion 2026';
    component.files = files;
    component.onStart();
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'start', title: 'Reunion 2026', files });
  });

  it('closes with a cancel result and refuses to cancel while uploading', async () => {
    await create();
    component.onCancel();
    expect(dialogRef.close).toHaveBeenCalledWith({ action: 'cancel' });

    dialogRef.close = jasmine.createSpy('close');
    component.isUploading = true;
    component.onCancel();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('disables every action while uploading', async () => {
    await create();
    component.title = 'Reunion 2026';
    component.files = [image()];
    component.isUploading = true;
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>;
    buttons.forEach(button => expect(button.disabled).toBe(true));
  });

  it('auto-fills the title from the picked folder basename', async () => {
    await create();
    const file = new File([''], 'photo.jpg', { type: 'image/jpeg' });
    Object.defineProperty(file, 'webkitRelativePath', { value: 'Summer Trip/photo.jpg' });

    (component as any).addFiles([file]);

    expect(component.files.length).toBe(1);
    expect(component.title).toBe('Summer Trip');
    expect(component.touched).toBe(true);
  });
});
