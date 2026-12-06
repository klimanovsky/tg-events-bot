import { describe, expect, it } from 'vitest';
import { dayHeading, formatEventHtml, MAX_MESSAGE_CHARS, renderDays } from '../src/bot/format.js';
import type { StoredEvent } from '../src/types.js';
import { event } from './fixtures.js';

const stored = (over: Partial<StoredEvent> = {}): StoredEvent => ({
  ...event(),
  id: 1,
  sources: [{ url: 'https://t.me/a/1', channelTitle: 'A & B' }],
  ...over,
});

describe('formatEventHtml', () => {
  it('escapes text and links registration and website', () => {
    const html = formatEventHtml(
      stored({
        title: 'Rock & <Roll>',
        registration: 'https://example.com/reg?a=1&b="2"',
        website: 'по телефону 050-000',
        summary: 'Для всех',
      }),
    );
    expect(html).toContain('<b>Rock &amp; &lt;Roll&gt;</b> · концерт');
    expect(html).toContain('20:00 · Barby, Тель-Авив');
    expect(html).toContain(
      '<a href="https://example.com/reg?a=1&amp;b=&quot;2&quot;">регистрация</a>',
    );
    expect(html).toContain('по телефону 050-000');
    expect(html).toContain('<i>Для всех</i>');
    expect(html).toContain('→ <a href="https://t.me/a/1">A &amp; B</a>');
  });

  it('shows the date range of a multi-day event', () => {
    const html = formatEventHtml(
      stored({ startDate: '2026-12-01', endDate: '2026-12-31', startTime: null }),
    );
    expect(html).toContain('01.12 – 31.12 · Barby');
  });
});

describe('dayHeading', () => {
  it('names today and tomorrow', () => {
    expect(dayHeading('2026-12-10', '2026-12-10')).toBe('Сегодня, четверг, 10 декабря');
    expect(dayHeading('2026-12-11', '2026-12-10')).toBe('Завтра, пятница, 11 декабря');
    expect(dayHeading('2026-12-12', '2026-12-10')).toBe('Суббота, 12 декабря');
  });
});

describe('renderDays', () => {
  it('returns the empty text when there are no events', () => {
    expect(renderDays([{ date: '2026-12-10', events: [] }], '2026-12-10', 'Пусто')).toEqual([
      'Пусто',
    ]);
  });

  it('splits long lists between events, within the size limit', () => {
    const events = Array.from({ length: 60 }, (_, i) =>
      stored({ id: i, title: `Событие ${i}`, summary: 'x'.repeat(150) }),
    );
    const messages = renderDays(
      [
        { date: '2026-12-10', events: events.slice(0, 30) },
        { date: '2026-12-11', events: [] },
        { date: '2026-12-12', events: events.slice(30) },
      ],
      '2026-12-10',
      'Пусто',
    );
    expect(messages.length).toBeGreaterThan(1);
    for (const m of messages) expect(m.length).toBeLessThanOrEqual(MAX_MESSAGE_CHARS);
    const all = messages.join('\n\n');
    for (let i = 0; i < 60; i++) expect(all).toContain(`<b>Событие ${i}</b>`);
    expect(all).not.toContain('11 декабря');
  });
});
