import { MatDialogRef } from '@angular/material/dialog';

/**
 * Restores Escape-to-close on dialogs that set `disableClose` only to block
 * backdrop dismissal. Material suppresses its built-in Escape close when
 * `disableClose` is true, so wire Escape back without enabling backdrop close.
 */
export function closeOnEscape<T, R>(
  ref: MatDialogRef<T, R> | null | undefined,
  result?: R,
): void {
  if (typeof ref?.keydownEvents !== 'function' || typeof ref?.close !== 'function') {
    return;
  }
  ref.keydownEvents().subscribe((event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      ref.close(result);
    }
  });
}
