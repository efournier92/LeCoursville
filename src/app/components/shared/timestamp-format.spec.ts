import { formatAdminTimestamp } from './timestamp-format';

describe('formatAdminTimestamp', () => {
  it('formats a local morning timestamp as YYYY-MM-DD-HHmm', () => {
    expect(formatAdminTimestamp(new Date(2026, 0, 2, 3, 4, 5).getTime())).toBe('2026-01-02-0304');
  });

  it('formats an afternoon timestamp in 24-hour time', () => {
    expect(formatAdminTimestamp(new Date(2026, 11, 22, 15, 30).getTime())).toBe('2026-12-22-1530');
  });

  it('returns an empty string for a falsy value', () => {
    expect(formatAdminTimestamp(0)).toBe('');
    expect(formatAdminTimestamp(null)).toBe('');
    expect(formatAdminTimestamp(undefined)).toBe('');
  });
});
