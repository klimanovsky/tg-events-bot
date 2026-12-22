import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { formatDateTimeWithWeekday, isIsoDate, todayIn } from '../dates.js';
import type { ExtractedEvent, Post } from '../types.js';

/** How many posts go into one Claude request. */
export const BATCH_SIZE = 8;
/** Long posts are cut to this many characters before sending. */
const MAX_POST_CHARS = 4000;
/**
 * Output cap per request, thinking included. Higher values need streaming (SDK timeouts), so a
 * batch whose events do not fit is split instead.
 */
const MAX_OUTPUT_TOKENS = 16000;

const nullableString = z.string().nullable();

export const ExtractionSchema = z.object({
  events: z.array(
    z.object({
      post: z.number().int().describe('Number of the post the event comes from'),
      title: z.string(),
      summary: nullableString,
      category: nullableString,
      start_date: z.string().describe('YYYY-MM-DD'),
      end_date: nullableString.describe('YYYY-MM-DD, only for multi-day events'),
      start_time: nullableString.describe('HH:MM, 24h'),
      end_time: nullableString.describe('HH:MM, 24h'),
      venue: nullableString,
      address: nullableString,
      city: nullableString,
      is_online: z.boolean(),
      price: nullableString,
      registration: nullableString,
      website: nullableString,
    }),
  ),
});
export type ExtractionResult = z.infer<typeof ExtractionSchema>;

export const SYSTEM_PROMPT = `You extract announcements of events from Telegram channel posts.
The channels are mostly about leisure in Israel (Tel Aviv first of all). Posts are mostly in Russian,
sometimes in English or Hebrew, and can mix languages.

For every numbered post, find the specific events it announces: concerts, parties, lectures, tours,
exhibitions, markets, workshops, meetups, festivals, performances, sports and the like.
Return nothing for a post that announces no specific event with a date (news, ads for a product,
reviews of past events, general recommendations, a venue's opening hours).

Only events that are still ahead are wanted. Today's date is given before the posts. Skip an event
that is over before today, including single dates of a repeated event that have passed. Keep an
exhibition, festival or other continuous event that started earlier but still runs today: give its
real start_date and an end_date of today or later.

Rules:
- One entry per event. A post with a list of events gives several entries.
- An event repeated on several dates gives one entry per date. An exhibition or festival that runs
  continuously gives one entry with start_date and end_date.
- Resolve relative dates ("завтра", "в эту субботу", "this Friday") against the post's publication
  date given with the post. If the year is missing, choose the nearest such date that is not more than
  2 months before the publication date.
- Times in 24h HH:MM, local Israeli time. If only a start time is given, end_time is null.
- title: short name of the event in Russian (keep proper names as written).
- summary: 1-2 sentences in Russian on what it is and for whom. No marketing language.
- category: one or two Russian words, e.g. "концерт", "лекция", "вечеринка", "экскурсия", "выставка",
  "спектакль", "мастер-класс", "стендап", "кино", "фестиваль", "маркет", "спорт", "для детей".
- city: the city in Russian, e.g. "Тель-Авив", "Яффо", "Хайфа", "Иерусалим". Null if not stated and not
  clear from the venue.
- is_online: true only if the event takes place online only.
- price: as written, with currency ("80 ₪", "бесплатно", "от 50 ₪"). Null if not mentioned.
- registration: how to register or buy tickets: a link from the post, or a short instruction.
- website: the event's page or the organiser's site, taken from the post's links. Not a t.me link of
  the channel itself.
- Never invent details. Use null for anything the post does not say.`;

export interface MessagesClient {
  messages: Pick<Anthropic['messages'], 'parse'>;
}

export interface ExtractorOptions {
  model: string;
  timezone: string;
  /** For tests; "today" for skipping past events is taken from it. */
  now?: () => Date;
  client?: MessagesClient;
  effort?: 'low' | 'medium' | 'high';
  log?: (message: string) => void;
}

export interface BatchResult {
  /** Events per post, in the order of the posts given. */
  eventsByPost: ExtractedEvent[][];
  inputTokens: number;
  outputTokens: number;
}

export class ExtractionError extends Error {}

export function buildUserMessage(posts: Post[], timezone: string, now = new Date()): string {
  const today = `Today is ${formatDateTimeWithWeekday(now, timezone).replace(/ \d{2}:\d{2}/, '')}.`;
  const body = posts
    .map((p, i) => {
      const text = p.text.length > MAX_POST_CHARS ? `${p.text.slice(0, MAX_POST_CHARS)} …` : p.text;
      const links = p.links.length ? `\nLinks in the post: ${p.links.join(' ')}` : '';
      return `<post number="${i + 1}" channel="${p.channelTitle.replace(/"/g, "'")}" published="${formatDateTimeWithWeekday(p.date, timezone)}">\n${text}${links}\n</post>`;
    })
    .join('\n\n');
  return `${today}\n\n${body}`;
}

const clean = (v: string | null | undefined): string | null => {
  const t = v?.trim();
  return t ? t : null;
};
const cleanTime = (v: string | null): string | null => {
  const t = clean(v);
  const m = t?.match(/^(\d{1,2}):(\d{2})$/);
  return m ? `${m[1]!.padStart(2, '0')}:${m[2]}` : null;
};

/**
 * Turn the model's output into validated events grouped by post. Drops entries with bad dates,
 * and, given today (YYYY-MM-DD), events that are over before it.
 */
export function toEventsByPost(
  result: ExtractionResult,
  postCount: number,
  today?: string,
): ExtractedEvent[][] {
  const byPost: ExtractedEvent[][] = Array.from({ length: postCount }, () => []);
  for (const e of result.events) {
    const bucket = byPost[e.post - 1];
    const title = clean(e.title);
    if (!bucket || !title || !isIsoDate(e.start_date)) continue;
    const endDate =
      e.end_date && isIsoDate(e.end_date) && e.end_date > e.start_date ? e.end_date : null;
    if (today && (endDate ?? e.start_date) < today) continue;
    bucket.push({
      title,
      summary: clean(e.summary),
      category: clean(e.category),
      startDate: e.start_date,
      endDate,
      startTime: cleanTime(e.start_time),
      endTime: cleanTime(e.end_time),
      venue: clean(e.venue),
      address: clean(e.address),
      city: clean(e.city),
      isOnline: e.is_online,
      price: clean(e.price),
      registration: clean(e.registration),
      website: clean(e.website),
    });
  }
  return byPost;
}

/**
 * The zod output format, but a reply that is not valid JSON gives parsed_output null instead of
 * an exception. The SDK parses before we can look at stop_reason, so without this a reply cut
 * off at max_tokens surfaces only as "Unterminated string in JSON".
 */
const extractionFormat = (() => {
  const format = zodOutputFormat(ExtractionSchema);
  return {
    ...format,
    parse: (text: string): ExtractionResult | null => {
      try {
        return format.parse(text);
      } catch {
        return null;
      }
    },
  };
})();

export class Extractor {
  private readonly client: MessagesClient;

  constructor(private readonly options: ExtractorOptions) {
    this.client = options.client ?? new Anthropic();
  }

  /**
   * Extract events from up to BATCH_SIZE posts in one request. If the reply is cut off at
   * max_tokens (posts with long lists of events), the batch is split in half and each half is
   * sent again, down to single posts.
   */
  async extractBatch(posts: Post[]): Promise<BatchResult> {
    if (posts.length === 0) return { eventsByPost: [], inputTokens: 0, outputTokens: 0 };
    const now = this.options.now?.() ?? new Date();
    const response = await this.client.messages.parse({
      model: this.options.model,
      max_tokens: MAX_OUTPUT_TOKENS,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserMessage(posts, this.options.timezone, now) }],
      output_config: {
        format: extractionFormat,
        effort: this.options.effort ?? 'low',
      },
    });
    const inputTokens = response.usage.input_tokens;
    const outputTokens = response.usage.output_tokens;
    if (response.stop_reason === 'refusal') {
      throw new ExtractionError('Claude declined to process this batch');
    }
    if (response.stop_reason === 'max_tokens') {
      if (posts.length === 1) {
        throw new ExtractionError('Response was cut off (max_tokens) even for a single post');
      }
      const mid = Math.ceil(posts.length / 2);
      this.options.log?.(
        `Response was cut off (max_tokens) for ${posts.length} posts, splitting into ${mid} + ${posts.length - mid}`,
      );
      const first = await this.extractBatch(posts.slice(0, mid));
      const second = await this.extractBatch(posts.slice(mid));
      return {
        eventsByPost: [...first.eventsByPost, ...second.eventsByPost],
        inputTokens: inputTokens + first.inputTokens + second.inputTokens,
        outputTokens: outputTokens + first.outputTokens + second.outputTokens,
      };
    }
    if (!response.parsed_output) {
      throw new ExtractionError('Response did not match the expected format');
    }
    return {
      eventsByPost: toEventsByPost(
        response.parsed_output,
        posts.length,
        todayIn(this.options.timezone, now),
      ),
      inputTokens,
      outputTokens,
    };
  }
}
