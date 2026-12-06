import { describe, expect, it } from 'vitest';
import { addDays, formatDateTimeWithWeekday, listRange, todayIn, weekday } from '../src/dates.js';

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
