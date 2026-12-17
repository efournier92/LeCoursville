import { MIN_SIGNUP_FILL_MS, isSuspiciousSignup } from './signup-guard';

describe('isSuspiciousSignup', () => {
  const openedAt = 1_000;

  it('flags a filled honeypot even when the fill pace is normal', () => {
    expect(
      isSuspiciousSignup(
        { honeypot: 'Acme Corp', openedAt },
        openedAt + MIN_SIGNUP_FILL_MS,
      ),
    ).toBe(true);
  });

  it('flags a submit faster than the minimum fill time', () => {
    expect(
      isSuspiciousSignup(
        { honeypot: '', openedAt },
        openedAt + MIN_SIGNUP_FILL_MS - 1,
      ),
    ).toBe(true);
  });

  it('allows a normal typed pace with an empty honeypot', () => {
    expect(
      isSuspiciousSignup(
        { honeypot: '', openedAt },
        openedAt + MIN_SIGNUP_FILL_MS,
      ),
    ).toBe(false);
  });

  it('ignores a whitespace-only honeypot', () => {
    expect(
      isSuspiciousSignup(
        { honeypot: '   \t\n ', openedAt },
        openedAt + MIN_SIGNUP_FILL_MS,
      ),
    ).toBe(false);
  });
});
