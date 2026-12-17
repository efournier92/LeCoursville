export const MIN_SIGNUP_FILL_MS = 1200;

export function isSuspiciousSignup(
  input: { honeypot: string; openedAt: number },
  now = Date.now()
): boolean {
  return (
    input.honeypot.trim().length > 0 || now - input.openedAt < MIN_SIGNUP_FILL_MS
  );
}
