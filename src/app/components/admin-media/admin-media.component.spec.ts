import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';

import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AdminMediaComponent } from './admin-media.component';

describe('AdminMediaComponent', () => {
  let component: AdminMediaComponent;
  let fixture: ComponentFixture<AdminMediaComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [ AdminMediaComponent ],
      schemas: [NO_ERRORS_SCHEMA],
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AdminMediaComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('reports the page title for each section', () => {
    component.section = 'video';
    expect(component.pageTitle).toBe('Video');
    component.section = 'audio';
    expect(component.pageTitle).toBe('Audio');
    component.section = 'photo-albums';
    expect(component.pageTitle).toBe('Photos');
  });

  it('renders the media list and create action per section, without inline uploaders', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('app-media-list').length).toBe(1);
    expect(el.querySelector('[data-testid="admin-video-open-form"]')).not.toBeNull();
    expect(el.querySelectorAll('app-admin-media-upload-video').length).toBe(0);

    component.section = 'audio';
    fixture.detectChanges();

    expect(el.querySelectorAll('app-media-list').length).toBe(1);
    expect(el.querySelector('[data-testid="admin-audio-open-form"]')).not.toBeNull();

    component.section = 'photo-albums';
    fixture.detectChanges();

    expect(el.querySelectorAll('app-admin-photo-albums').length).toBe(1);
    expect(el.querySelectorAll('app-media-list').length).toBe(0);
  });

  it('dismisses upload errors', () => {
    component.errorMessages = ['Uploaded file is not valid JSON.'];
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const dismiss = el.querySelector('.media-upload-error-messages .message-dismiss') as HTMLButtonElement;
    dismiss.click();
    fixture.detectChanges();

    expect(component.errorMessages).toEqual([]);
    expect(el.querySelector('.media-upload-error-messages')).toBeNull();
  });

  it('dismisses upload success messages', () => {
    component.successMessages = ['Successfully uploaded E2E Video'];
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('.media-upload-success-messages .message-dismiss') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(component.successMessages).toEqual([]);
  });
});
