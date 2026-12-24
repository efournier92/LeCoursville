import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-media-filter-row',
  templateUrl: './media-filter-row.component.html',
  styleUrls: ['./media-filter-row.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class MediaFilterRowComponent {
  @Input() label = 'Filter';
  @Input() inputName = 'media-explorer-filter';
  @Input() query = '';
  @Input() actionLabel = '';
  @Input() actionTestId = '';
  @Input() actionTooltip = '';
  @Input() actionDisabled = false;

  @Output() queryChange = new EventEmitter<string>();
  @Output() actionClick = new EventEmitter<void>();
}
