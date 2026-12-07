import type { Modifier } from './tiles';

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** UTC day key, e.g. "2026-11-16". */
export const dayKey = (date: Date | number = Date.now()): string =>
  new Date(typeof date === 'number' ? date : date.getTime()).toISOString().slice(0, 10);

export const dayStartMs = (day: string): number => Date.parse(`${day}T00:00:00.000Z`);

export const dayIndex = (day: string): number => Math.floor(dayStartMs(day) / DAY_MS);

export const addDays = (day: string, n: number): string => dayKey(dayStartMs(day) + n * DAY_MS);

/** 0 = Sunday … 6 = Saturday (UTC). */
export const weekday = (day: string): number => new Date(dayStartMs(day)).getUTCDay();

/** ISO-8601 week key, e.g. "2026-W47". */
export const weekKey = (day: string): string => {
  const d = new Date(dayStartMs(day));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const prettyDay = (day: string): string => {
  const d = new Date(dayStartMs(day));
  return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

export const shortDay = (day: string): string => {
  const d = new Date(dayStartMs(day));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

/** Weekly rotation of modifiers (UTC weekday). */
export const modifierFor = (day: string): Modifier => {
  switch (weekday(day)) {
    case 0:
      return 'grand';
    case 2:
      return 'fog';
    case 3:
      return 'oneway';
    case 4:
      return 'keys';
    case 6:
      return 'fog';
    default:
      return 'classic';
  }
};

export const MODIFIER_INFO: Record<Modifier, { name: string; blurb: string }> = {
  classic: { name: 'Classic', blurb: 'Just you, the stone, and everyone who walked before you.' },
  fog: { name: 'Dust Storm', blurb: 'You can only see 3 tiles around you while walking.' },
  oneway: { name: 'Turnstiles', blurb: 'Carved arrows can only be crossed in their direction.' },
  keys: { name: 'Key & Gate', blurb: 'A bronze gate blocks a passage. Find the key to open it.' },
  grand: { name: 'Grand Sunday', blurb: 'A bigger maze for the slow day of the week.' },
};

export const msUntilNextDay = (now = Date.now()): number => DAY_MS - (now % DAY_MS);
