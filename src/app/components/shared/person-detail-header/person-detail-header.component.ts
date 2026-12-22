import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-person-detail-header',
  templateUrl: './person-detail-header.component.html',
  styleUrls: ['./person-detail-header.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class PersonDetailHeaderComponent {
  @Input() name = '';
  @Input() color = 'var(--color-brand-primary)';
  @Input() headingId = '';
  @Input() closeLabel = 'Close details';
  @Input() closeIcon = 'close';
  @Input() closeTestId: string | null = null;
  @Output() closed = new EventEmitter<void>();
}
