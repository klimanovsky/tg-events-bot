import { addDays, formatDayRu } from '../dates.js';
import type { DayEvents } from '../events.js';
import type { StoredEvent } from '../types.js';

/** Telegram's limit is 4096 characters per message; keep a margin. */
export const MAX_MESSAGE_CHARS = 3900;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const escapeAttr = (text: string) => escapeHtml(text).replace(/"/g, '&quot;');
const isUrl = (text: string) => /^https?:\/\/\S+$/i.test(text.trim());
const link = (url: string, label: string) =>
  `<a href="${escapeAttr(url.trim())}">${escapeHtml(label)}</a>`;

/** "12.12" from "2026-12-12". */
const shortDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

/** One event as Telegram HTML. */
export function formatEventHtml(e: StoredEvent): string {
  const multiDay = e.endDate && e.endDate !== e.startDate;
  const when = [
    multiDay ? `${shortDate(e.startDate)} – ${shortDate(e.endDate!)}` : null,
    e.startTime ? (e.endTime ? `${e.startTime}–${e.endTime}` : e.startTime) : null,
  ]
    .filter(Boolean)
    .join(', ');
  const where = [e.venue, e.address, e.city].filter(Boolean).join(', ');
  const extras = [
    e.price ? escapeHtml(e.price) : null,
    e.registration
      ? isUrl(e.registration)
        ? link(e.registration, 'регистрация')
        : `регистрация: ${escapeHtml(e.registration)}`
      : null,
    e.website ? (isUrl(e.website) ? link(e.website, 'сайт') : escapeHtml(e.website)) : null,
  ].filter(Boolean);
  const sources = e.sources.map((s) => link(s.url, s.channelTitle));
  const lines = [
    `<b>${escapeHtml(e.title)}</b>${e.category ? ` · ${escapeHtml(e.category)}` : ''}`,
    [when, where].filter(Boolean).map(escapeHtml).join(' · '),
    extras.join(' · '),
    e.summary ? `<i>${escapeHtml(e.summary)}</i>` : '',
    sources.length ? `→ ${sources.join(', ')}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/** "Сегодня, суббота, 12 декабря" / "Завтра, ..." / "Суббота, 12 декабря". */
export function dayHeading(date: string, today: string): string {
  const day = formatDayRu(date);
  if (date === today) return `Сегодня, ${day}`;
  if (date === addDays(today, 1)) return `Завтра, ${day}`;
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/**
 * Messages listing events by day, each under Telegram's size limit. Messages are split
 * between events, never inside one. Days without events are left out of multi-day lists.
 */
export function renderDays(days: DayEvents[], today: string, emptyText: string): string[] {
  const nonEmpty = days.filter((d) => d.events.length > 0);
  if (nonEmpty.length === 0) return [emptyText];
  const messages: string[] = [];
  let current = '';
  const push = (block: string) => {
    if (current && current.length + block.length + 2 > MAX_MESSAGE_CHARS) {
      messages.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${block}` : block;
  };
  for (const { date, events } of nonEmpty) {
    events.forEach((e, i) => {
      const body = formatEventHtml(e);
      push(i === 0 ? `<u><b>${escapeHtml(dayHeading(date, today))}</b></u>\n\n${body}` : body);
    });
  }
  if (current) messages.push(current);
  return messages;
}
