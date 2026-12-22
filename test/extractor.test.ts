import { describe, expect, it, vi } from 'vitest';
import {
  buildUserMessage,
  ExtractionError,
  Extractor,
  toEventsByPost,
  type ExtractionResult,
  type MessagesClient,
} from '../src/extract/extractor.js';
import { post } from './fixtures.js';

/** The day after the fixture posts were published. */
const now = () => new Date('2026-12-07T10:00:00Z');

const raw = (over: Partial<ExtractionResult['events'][number]> = {}) => ({
  post: 1,
  title: ' Джаз ',
  summary: '',
  category: 'концерт',
  start_date: '2026-12-12',
  end_date: null,
  start_time: '8:00',
  end_time: null,
  venue: 'Barby',
  address: null,
  city: 'Тель-Авив',
  is_online: false,
  price: '80 ₪',
  registration: null,
  website: null,
  ...over,
});

function fakeClient(response: object): MessagesClient & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    messages: {
      parse: vi.fn(async (params: unknown) => {
        calls.push(params);
        return response;
      }) as unknown as MessagesClient['messages']['parse'],
    },
  };
}

describe('buildUserMessage', () => {
  it('numbers posts and gives the local publication date and links', () => {
    const msg = buildUserMessage(
      [post({ links: ['https://barby.co.il'] }), post({ msgId: 2, text: 'второй пост' })],
      'Asia/Jerusalem',
      new Date('2026-12-22T23:30:00Z'),
    );
    expect(msg.startsWith('Today is 2026-12-23, Wednesday.\n\n<post number="1"')).toBe(true);
    expect(msg).toContain(
      '<post number="1" channel="Афиша ТА" published="2026-12-06 12:00, Sunday">',
    );
    expect(msg).toContain('Links in the post: https://barby.co.il');
    expect(msg).toContain('<post number="2"');
  });
});

describe('toEventsByPost', () => {
  it('cleans values and groups by post', () => {
    const byPost = toEventsByPost(
      { events: [raw(), raw({ post: 2, title: 'Лекция', start_time: 'evening' })] },
      2,
    );
    expect(byPost[0]![0]).toMatchObject({ title: 'Джаз', summary: null, startTime: '08:00' });
    expect(byPost[1]![0]).toMatchObject({ title: 'Лекция', startTime: null });
  });

  it('drops entries with a bad post number, empty title or bad date', () => {
    const byPost = toEventsByPost(
      { events: [raw({ post: 3 }), raw({ title: '  ' }), raw({ start_date: '12.12.2026' })] },
      2,
    );
    expect(byPost).toEqual([[], []]);
  });

  it('drops events that are over before today, keeps ones still running', () => {
    const byPost = toEventsByPost(
      {
        events: [
          raw({ title: 'вчера', start_date: '2026-12-21' }),
          raw({ title: 'сегодня', start_date: '2026-12-22' }),
          raw({ title: 'выставка', start_date: '2026-11-01', end_date: '2027-01-15' }),
          raw({ title: 'закрылась', start_date: '2026-11-01', end_date: '2026-12-20' }),
        ],
      },
      1,
      '2026-12-22',
    );
    expect(byPost[0]!.map((e) => e.title)).toEqual(['сегодня', 'выставка']);
  });

  it('ignores an end date that is not after the start', () => {
    const byPost = toEventsByPost({ events: [raw({ end_date: '2026-12-12' })] }, 1);
    expect(byPost[0]![0]!.endDate).toBeNull();
  });
});

describe('Extractor', () => {
  it('sends one request per batch with the configured model and low effort', async () => {
    const client = fakeClient({
      stop_reason: 'end_turn',
      parsed_output: { events: [raw()] },
      usage: { input_tokens: 1200, output_tokens: 300 },
    });
    const ex = new Extractor({
      model: 'claude-haiku-5-5',
      timezone: 'Asia/Jerusalem',
      now,
      client,
    });
    const result = await ex.extractBatch([post()]);
    expect(result.eventsByPost[0]).toHaveLength(1);
    expect(result.inputTokens).toBe(1200);
    const params = client.calls[0] as { model: string; output_config: { effort: string } };
    expect(params.model).toBe('claude-haiku-5-5');
    expect(params.output_config.effort).toBe('low');
  });

  it('raises on refusal or unparsable output', async () => {
    const refusal = fakeClient({ stop_reason: 'refusal', parsed_output: null, usage: {} });
    await expect(
      new Extractor({ model: 'm', timezone: 'UTC', now, client: refusal }).extractBatch([post()]),
    ).rejects.toThrow(ExtractionError);
    const bad = fakeClient({ stop_reason: 'end_turn', parsed_output: null, usage: {} });
    await expect(
      new Extractor({ model: 'm', timezone: 'UTC', now, client: bad }).extractBatch([post()]),
    ).rejects.toThrow(ExtractionError);
  });
  it('splits a batch whose reply was cut off at max_tokens', async () => {
    const calls: { posts: number }[] = [];
    const client: MessagesClient = {
      messages: {
        parse: vi.fn(async (params: { messages: { content: string }[] }) => {
          const posts = params.messages[0]!.content.match(/<post number=/g)!.length;
          calls.push({ posts });
          if (posts > 2) {
            return {
              stop_reason: 'max_tokens',
              parsed_output: null,
              usage: { input_tokens: 10, output_tokens: 16000 },
            };
          }
          return {
            stop_reason: 'end_turn',
            parsed_output: { events: [raw({ post: posts })] },
            usage: { input_tokens: 5, output_tokens: 100 },
          };
        }) as unknown as MessagesClient['messages']['parse'],
      },
    };
    const log = vi.fn();
    const posts = [1, 2, 3, 4, 5].map((msgId) => post({ msgId }));
    const result = await new Extractor({
      model: 'm',
      timezone: 'UTC',
      now,
      client,
      log,
    }).extractBatch(posts);
    // 5 -> 3 + 2, then 3 -> 2 + 1
    expect(calls.map((c) => c.posts)).toEqual([5, 3, 2, 1, 2]);
    expect(result.eventsByPost.map((e) => e.length)).toEqual([0, 1, 1, 0, 1]);
    expect(result.outputTokens).toBe(16000 * 2 + 100 * 3);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('raises when a single post is still cut off', async () => {
    const client = fakeClient({ stop_reason: 'max_tokens', parsed_output: null, usage: {} });
    await expect(
      new Extractor({ model: 'm', timezone: 'UTC', now, client }).extractBatch([post()]),
    ).rejects.toThrow(/cut off/);
  });

  it('passes an output format that returns null for cut-off JSON instead of throwing', async () => {
    const client = fakeClient({
      stop_reason: 'end_turn',
      parsed_output: { events: [] },
      usage: {},
    });
    await new Extractor({ model: 'm', timezone: 'UTC', now, client }).extractBatch([post()]);
    const params = client.calls[0] as {
      output_config: { format: { parse: (text: string) => unknown } };
    };
    expect(params.output_config.format.parse('{"events": [{"title": "Джаз')).toBeNull();
    expect(params.output_config.format.parse('{"events": []}')).toEqual({ events: [] });
  });
});
