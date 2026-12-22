/** Canonical admin timestamp: local time, minute precision, `YYYY-MM-DD-HHmm`. */
export function formatAdminTimestamp(value: number | null | undefined): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  const pad = (part: number): string => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}
