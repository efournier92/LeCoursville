import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NO_ERRORS_SCHEMA } from '@angular/core';

import { MediaFilterRowComponent } from './media-filter-row.component';

describe('MediaFilterRowComponent', () => {
  let fixture: ComponentFixture<MediaFilterRowComponent>;
  let component: MediaFilterRowComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [MediaFilterRowComponent],
      imports: [FormsModule],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    fixture = TestBed.createComponent(MediaFilterRowComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders the label text', () => {
    component.label = 'Search';
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Search');
  });

  it('emits queryChange on input', () => {
    const emitted: string[] = [];
    component.queryChange.subscribe((value) => emitted.push(value));
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'alpha';
    input.dispatchEvent(new Event('input'));
    expect(emitted).toEqual(['alpha']);
  });

  it('hides the action button when actionLabel is empty', () => {
    expect(fixture.nativeElement.querySelector('button')).toBeNull();
  });

  it('renders, disables and emits for the action button', () => {
    let clicks = 0;
    component.actionLabel = 'Play';
    component.actionTestId = 'audio-play-results';
    component.actionDisabled = true;
    component.actionClick.subscribe(() => clicks++);
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(button).not.toBeNull();
    expect(button.textContent?.trim()).toBe('Play');
    expect(button.getAttribute('data-testid')).toBe('audio-play-results');
    expect(button.disabled).toBe(true);

    component.actionDisabled = false;
    fixture.detectChanges();
    button.click();
    expect(clicks).toBe(1);
  });
});
