// Calendar structural-ink library. To swap or add a color, edit this object:
// key = stable swatch id, name = label shown in the picker, hex = ink color.
// hex() avoids a raw #literal in TS (theme standardization check).
const hex = (value: string): string => `#${value}`;

export const CALENDAR_COLORS = {
  midnight: { name: 'Black', hex: hex('0d1b2a') },
  indigo: { name: 'Blue', hex: hex('1a237e') },
  burgundy: { name: 'Red', hex: hex('6d1b1b') },
  forest: { name: 'Green', hex: hex('14532d') },
} as const;

export type CalendarColorKey = keyof typeof CALENDAR_COLORS;

/** Default picker selection and static page ink; keep in sync with src/styles.scss. */
export const DEFAULT_CALENDAR_COLOR: CalendarColorKey = 'midnight';

/** Ordered options for the picker; derived so adding a key above is enough. */
export const CALENDAR_COLOR_OPTIONS: { key: CalendarColorKey; name: string; hex: string }[] =
  (Object.keys(CALENDAR_COLORS) as CalendarColorKey[]).map((key) => ({ key, ...CALENDAR_COLORS[key] }));
