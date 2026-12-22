import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TestSharedModule } from '../../../../test-shared.module';
import { SharedModule } from '../shared.module';
import { PersonDetailHeaderComponent } from './person-detail-header.component';

@Component({
  standalone: true,
  imports: [SharedModule],
  template: `
    <app-person-detail-header name="Mia Fern">
      <p class="subtitle">1950–2020</p>
    </app-person-detail-header>
  `,
})
class HeaderHostComponent {}

describe('PersonDetailHeaderComponent', () => {
  let fixture: ComponentFixture<PersonDetailHeaderComponent>;
  let component: PersonDetailHeaderComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestSharedModule, SharedModule],
    }).compileComponents();
    fixture = TestBed.createComponent(PersonDetailHeaderComponent);
    component = fixture.componentInstance;
  });

  it('renders the name and heading id', () => {
    component.name = 'Mia Fern';
    component.headingId = 'detail-heading';
    fixture.detectChanges();

    const heading = fixture.nativeElement.querySelector('.person-detail-name') as HTMLElement;
    expect(heading.textContent).toBe('Mia Fern');
    expect(heading.getAttribute('id')).toBe('detail-heading');
  });

  it('projects subtitle content into the name block', () => {
    const hostFixture = TestBed.createComponent(HeaderHostComponent);
    hostFixture.detectChanges();

    const block = hostFixture.nativeElement.querySelector('.person-detail-name-block') as HTMLElement;
    expect(block.querySelector('.subtitle')?.textContent).toBe('1950–2020');
  });

  it('emits closed when the close button is clicked', () => {
    let closed = 0;
    component.closed.subscribe(() => closed++);
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.person-detail-close') as HTMLElement).click();
    expect(closed).toBe(1);
  });

  it('applies custom close label, test id, and icon', () => {
    component.closeLabel = 'Dismiss';
    component.closeTestId = 'detail-close';
    component.closeIcon = 'chevron_right';
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('.person-detail-close') as HTMLElement;
    expect(button.getAttribute('aria-label')).toBe('Dismiss');
    expect(button.getAttribute('data-testid')).toBe('detail-close');
    expect(button.textContent).toContain('chevron_right');
  });
});
