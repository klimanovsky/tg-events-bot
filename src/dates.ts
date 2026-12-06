import { ConfigError } from './config.js';

/** Today's date (YYYY-MM-DD) in the given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return formatDate(now, timeZone);
}

/** A Date as YYYY-MM-DD in the given time zone. */
export function formatDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** A Date as "YYYY-MM-DD HH:MM, Weekday" in the given time zone, for prompts. */
export function formatDateTimeWithWeekday(date: Date, timeZone: string): string {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(date);
  return `${formatDate(date, timeZone)} ${time}, ${weekday}`;
}

/** Add days to a YYYY-MM-DD date. */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Day of week of a YYYY-MM-DD date, 0 = Sunday. */
export function weekday(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00Z`).getUTCDay();
}

export const isIsoDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/**
 * A date typed by a person: YYYY-MM-DD, DD.MM.YYYY, DD.MM.YY or DD.MM (also with / or -).
 * Without a year, the next such date from today on. Returns undefined if it is not a real date.
 */
export function parseUserDate(text: string, today: string): string | undefined {
  const s = text.trim();
  if (isIsoDate(s)) return s;
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?$/);
  if (!m) return undefined;
  const [, d, mo, y] = m;
  const pad = (n: string) => n.padStart(2, '0');
  const build = (year: number) => `${year}-${pad(mo!)}-${pad(d!)}`;
  const isReal = (iso: string) =>
    isIsoDate(iso) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
  if (y) {
    const iso = build(y.length === 2 ? 2000 + Number(y) : Number(y));
    return isReal(iso) ? iso : undefined;
  }
  const year = Number(today.slice(0, 4));
  for (const candidate of [build(year), build(year + 1)]) {
    if (isReal(candidate) && candidate >= today) return candidate;
  }
  // 29.02 in a year without it: the next leap year is too far away to be meant.
  return undefined;
}

/** "суббота, 12 декабря" for a YYYY-MM-DD date. */
export function formatDayRu(isoDate: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${isoDate}T12:00:00Z`));
}

/** A moment as "DD.MM HH:MM" in the given time zone. */
export function formatShortDateTime(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}.${get('month')} ${get('hour')}:${get('minute')}`;
}

/** Resolve list options to a date range. */
export function listRange(args: string[], today: string): { from: string; to: string } {
  const arg = args.find((a) => a !== '--') ?? '--today';
  if (arg === '--today') return { from: today, to: today };
  if (arg === '--tomorrow') {
    const d = addDays(today, 1);
    return { from: d, to: d };
  }
  if (arg === '--week') return { from: today, to: addDays(today, 6) };
  if (arg === '--weekend') {
    // Israeli weekend: Friday and Saturday. On Saturday, "this weekend" is today.
    const wd = weekday(today);
    if (wd === 6) return { from: today, to: today };
    const friday = addDays(today, (5 - wd + 7) % 7);
    return { from: friday, to: addDays(friday, 1) };
  }
  const date = arg.replace(/^--date=?/, '') || args[args.indexOf(arg) + 1] || '';
  if (isIsoDate(date)) return { from: date, to: date };
  throw new ConfigError(
    `Unknown list option "${arg}". Use --today, --tomorrow, --weekend, --week or YYYY-MM-DD.`,
  );
}
