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
