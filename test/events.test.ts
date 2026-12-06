import { describe, expect, it } from 'vitest';
import {
  eventsByDay,
  formatEventPlain,
  sameEvent,
  similarTitles,
  sortEvents,
} from '../src/events.js';
import { event } from './fixtures.js';

describe('similarTitles', () => {
  it('matches the same event written differently', () => {
    expect(similarTitles('Джазовый концерт «Blue Note»', 'джазовый концерт Blue Note!')).toBe(true);
    expect(similarTitles('Лекция: История Яффо', 'История Яффо')).toBe(true);
  });
  it('does not match different events', () => {
    expect(similarTitles('Лекция об истории Яффо', 'Концерт в Яффо')).toBe(false);
  });
});

describe('sameEvent', () => {
  it('requires the same date and compatible times', () => {
    expect(sameEvent(event(), event({ title: 'Джазовый концерт!' }))).toBe(true);
    expect(sameEvent(event(), event({ startDate: '2026-12-13' }))).toBe(false);
    expect(sameEvent(event(), event({ startTime: '18:00' }))).toBe(false);
    expect(sameEvent(event(), event({ startTime: null }))).toBe(true);
  });
});

describe('sortEvents', () => {
  it('puts the primary city (and unknown city) first, then other cities, by time', () => {
    const sorted = sortEvents(
      [
        event({ title: 'Хайфа', city: 'Хайфа', startTime: '10:00' }),
        event({ title: 'ТА поздно', city: 'Тель-Авив', startTime: '21:00' }),
        event({ title: 'Без города', city: null, startTime: '12:00' }),
        event({ title: 'ТА рано', city: 'Tel Aviv', startTime: '09:00' }),
        event({ title: 'Иерусалим', city: 'Иерусалим', startTime: '08:00' }),
      ],
      ['Тель-Авив', 'Tel Aviv'],
    );
    expect(sorted.map((e) => e.title)).toEqual([
      'ТА рано',
      'Без города',
      'ТА поздно',
      'Иерусалим',
      'Хайфа',
    ]);
  });
});

describe('formatEventPlain', () => {
  it('shows the fields that are set and every source', () => {
    const text = formatEventPlain({
      ...event(),
      id: 1,
      sources: [
        { url: 'https://t.me/a/1', channelTitle: 'A' },
        { url: 'https://t.me/b/2', channelTitle: 'B' },
      ],
    });
    expect(text).toContain('Джазовый концерт [концерт]');
    expect(text).toContain('Когда: 20:00');
    expect(text).toContain('Где: Barby, Тель-Авив');
    expect(text).toContain('Цена: 80 ₪');
    expect(text).not.toContain('Регистрация');
    expect(text).toContain('Источник: A https://t.me/a/1');
    expect(text).toContain('Источник: B https://t.me/b/2');
  });
});

describe('eventsByDay', () => {
  it('lists a multi-day event only on the first day of the range', () => {
    const expo = {
      ...event({ title: 'Выставка', startDate: '2026-12-01', endDate: '2026-12-31' }),
      id: 1,
      sources: [],
    };
    const gig = { ...event({ title: 'Концерт', startDate: '2026-12-11' }), id: 2, sources: [] };
    const days = eventsByDay(
      (d) => (d === '2026-12-11' ? [expo, gig] : [expo]),
      '2026-12-10',
      '2026-12-12',
      ['Тель-Авив'],
    );
    expect(days.map((d) => [d.date, d.events.map((e) => e.title)])).toEqual([
      ['2026-12-10', ['Выставка']],
      ['2026-12-11', ['Концерт']],
      ['2026-12-12', []],
    ]);
  });
});
