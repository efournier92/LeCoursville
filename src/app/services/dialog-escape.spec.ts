import { Subject } from 'rxjs';
import { MatDialogRef } from '@angular/material/dialog';

import { closeOnEscape } from './dialog-escape';

function fakeRef() {
  const keydown = new Subject<KeyboardEvent>();
  const close = jasmine.createSpy('close');
  const ref = {
    keydownEvents: () => keydown.asObservable(),
    close,
  } as unknown as MatDialogRef<unknown, unknown>;
  return { ref, keydown, close };
}

describe('closeOnEscape', () => {
  it('closes with the given result on Escape', () => {
    const { ref, keydown, close } = fakeRef();
    closeOnEscape(ref, 'result');

    const event = new KeyboardEvent('keydown', { key: 'Escape' });
    keydown.next(event);

    expect(close).toHaveBeenCalledWith('result');
  });

  it('ignores other keys', () => {
    const { ref, keydown, close } = fakeRef();
    closeOnEscape(ref);

    keydown.next(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(close).not.toHaveBeenCalled();
  });

  it('is a no-op when the ref has no keydownEvents', () => {
    expect(() => closeOnEscape({} as MatDialogRef<unknown, unknown>)).not.toThrow();
  });
});
