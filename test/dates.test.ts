import { describe, expect, it } from 'vitest';
import {
  addDays,
  formatDateTimeWithWeekday,
  formatShortDateTime,
  listRange,
  parseUserDate,
  todayIn,
  weekday,
} from '../src/dates.js';

describe('dates', () => {
  it('uses the local date of the time zone', () => {
    const lateEvening = new Date('2026-12-06T22:30:00Z'); // 00:30 on Dec 7 in Israel
    expect(todayIn('Asia/Jerusalem', lateEvening)).toBe('2026-12-07');
    expect(formatDateTimeWithWeekday(lateEvening, 'Asia/Jerusalem')).toBe(
      '2026-12-07 00:30, Monday',
    );
  });
  it('adds days across months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekday('2026-12-06')).toBe(0); // Sunday
  });
});

describe('listRange', () => {
  const sunday = '2026-12-06';
  it('handles the shortcuts', () => {
    expect(listRange([], sunday)).toEqual({ from: sunday, to: sunday });
    expect(listRange(['--tomorrow'], sunday)).toEqual({ from: '2026-12-07', to: '2026-12-07' });
    expect(listRange(['--week'], sunday)).toEqual({ from: sunday, to: '2026-12-12' });
    expect(listRange(['2026-12-20'], sunday)).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(listRange(['--date', '2026-12-20'], sunday)).toEqual({
      from: '2026-12-20',
      to: '2026-12-20',
    });
  });
  it('treats Friday and Saturday as the weekend', () => {
    expect(listRange(['--weekend'], sunday)).toEqual({ from: '2026-12-11', to: '2026-12-12' });
    expect(listRange(['--weekend'], '2026-12-11')).toEqual({
      from: '2026-12-11',
      to: '2026-12-12',
    });
    expect(listRange(['--weekend'], '2026-12-12')).toEqual({
      from: '2026-12-12',
      to: '2026-12-12',
    });
  });
  it('rejects unknown options', () => {
    expect(() => listRange(['--yesterday'], sunday)).toThrow();
  });
});

describe('parseUserDate', () => {
  const today = '2026-12-10';
  it('accepts ISO and day.month forms', () => {
    expect(parseUserDate('2027-01-05', today)).toBe('2027-01-05');
    expect(parseUserDate('20.12', today)).toBe('2026-12-20');
    expect(parseUserDate('5/1', today)).toBe('2027-01-05');
    expect(parseUserDate('10.12', today)).toBe('2026-12-10');
    expect(parseUserDate('20.12.2026', today)).toBe('2026-12-20');
    expect(parseUserDate('20.12.26', today)).toBe('2026-12-20');
  });
  it('rejects things that are not real dates', () => {
    expect(parseUserDate('31.02', today)).toBeUndefined();
    expect(parseUserDate('32.12', today)).toBeUndefined();
    expect(parseUserDate('привет', today)).toBeUndefined();
    expect(parseUserDate('2026-13-01', today)).toBeUndefined();
  });
});

describe('formatShortDateTime', () => {
  it('formats in the given time zone', () => {
    expect(formatShortDateTime(new Date('2026-12-10T06:05:00Z'), 'Asia/Jerusalem')).toBe(
      '10.12 08:05',
    );
  });
});
