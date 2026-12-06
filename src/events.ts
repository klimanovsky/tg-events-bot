import { addDays } from './dates.js';
import type { ExtractedEvent, StoredEvent } from './types.js';

/** Lowercase, strip punctuation and quotes, collapse spaces. */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** True if two titles most likely name the same event. */
export function similarTitles(a: string, b: string): boolean {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const wa = new Set(na.split(' ').filter((w) => w.length > 2));
  const wb = new Set(nb.split(' ').filter((w) => w.length > 2));
  if (wa.size === 0 || wb.size === 0) return false;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.min(wa.size, wb.size) >= 0.6;
}

/** True if two extracted events are the same event announced twice. */
export function sameEvent(a: ExtractedEvent, b: ExtractedEvent): boolean {
  if (a.startDate !== b.startDate) return false;
  if (a.startTime && b.startTime && a.startTime !== b.startTime) return false;
  return similarTitles(a.title, b.title);
}

export function isPrimaryCity(city: string | null, primaryCities: string[]): boolean {
  if (!city) return false;
  const c = normalizeTitle(city);
  return primaryCities.some((p) => normalizeTitle(p) === c);
}

/**
 * Order for display: primary-city events first (and events with no city, which are
 * usually local), then other cities grouped by city; within a group by time.
 */
export function sortEvents<T extends ExtractedEvent>(events: T[], primaryCities: string[]): T[] {
  const group = (e: T) => (isPrimaryCity(e.city, primaryCities) || !e.city ? 0 : 1);
  return [...events].sort(
    (a, b) =>
      group(a) - group(b) ||
      (group(a) === 1 ? (a.city ?? '').localeCompare(b.city ?? '') : 0) ||
      (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') ||
      a.title.localeCompare(b.title),
  );
}

export interface DayEvents {
  date: string;
  events: StoredEvent[];
}

/**
 * Events for each day in [from, to], in display order. A multi-day event (an exhibition, a
 * festival) is listed only on the first day of the range it covers, not repeated every day.
 */
export function eventsByDay(
  eventsOn: (day: string) => StoredEvent[],
  from: string,
  to: string,
  primaryCities: string[],
): DayEvents[] {
  const seen = new Set<number>();
  const days: DayEvents[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const events = sortEvents(
      eventsOn(day).filter((e) => !seen.has(e.id)),
      primaryCities,
    );
    for (const e of events) seen.add(e.id);
    days.push({ date: day, events });
  }
  return days;
}

/** Plain-text rendering for the terminal. */
export function formatEventPlain(e: StoredEvent): string {
  const when = [
    e.endDate && e.endDate !== e.startDate ? `${e.startDate} – ${e.endDate}` : null,
    e.startTime ? (e.endTime ? `${e.startTime}–${e.endTime}` : e.startTime) : null,
  ]
    .filter(Boolean)
    .join(', ');
  const where = [e.venue, e.address, e.city].filter(Boolean).join(', ');
  const lines = [
    `• ${e.title}${e.category ? ` [${e.category}]` : ''}`,
    when && `  Когда: ${when}`,
    where && `  Где: ${where}`,
    e.price && `  Цена: ${e.price}`,
    e.registration && `  Регистрация: ${e.registration}`,
    e.website && `  Сайт: ${e.website}`,
    e.summary && `  ${e.summary}`,
    ...e.sources.map((s) => `  Источник: ${s.channelTitle} ${s.url}`),
  ];
  return lines.filter(Boolean).join('\n');
}
