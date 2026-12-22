import { describe, expect, it } from 'vitest';
import { collect } from '../src/collector.js';
import { loadConfig } from '../src/config.js';
import type { BatchResult, Extractor } from '../src/extract/extractor.js';
import type { PostSource } from '../src/sources/telegram.js';
import { Store } from '../src/storage.js';
import type { ChannelInfo, Post } from '../src/types.js';
import { event, post } from './fixtures.js';

const channels: ChannelInfo[] = [
  { key: '1', title: 'A', username: 'a' },
  { key: '2', title: 'B', username: 'b' },
];

function fakeSource(postsByChannel: Record<string, Post[]>): PostSource & { afterIds: unknown[] } {
  const afterIds: unknown[] = [];
  return {
    afterIds,
    listChannels: async () => channels,
    fetchPosts: async (ch, afterId) => {
      afterIds.push([ch.key, afterId]);
      return (postsByChannel[ch.key] ?? []).filter(
        (p) => afterId === undefined || p.msgId > afterId,
      );
    },
    close: async () => {},
  };
}

function fakeExtractor(fail = false): Extractor & { batches: Post[][] } {
  const batches: Post[][] = [];
  return {
    batches,
    extractBatch: async (posts: Post[]): Promise<BatchResult> => {
      batches.push(posts);
      if (fail) throw new Error('boom');
      return {
        eventsByPost: posts.map((p) => (p.text.includes('Концерт') ? [event()] : [])),
        inputTokens: 100,
        outputTokens: 10,
      };
    },
  } as unknown as Extractor & { batches: Post[][] };
}

const config = loadConfig({ CHANNELS_FILE: '/nonexistent.yaml' });
/** The day after the fixture posts were published. */
const now = () => new Date('2026-12-07T10:00:00Z');

describe('collect', () => {
  it('filters, deduplicates reposts and stores events with every source', async () => {
    const concert = 'Концерт в субботу 12.12 в 20:00, вход 80 ₪, Тель-Авив, Barby, ждём!';
    const source = fakeSource({
      '1': [
        post({
          channelKey: '1',
          channelTitle: 'A',
          msgId: 10,
          text: concert,
          url: 'https://t.me/a/10',
        }),
        post({ channelKey: '1', channelTitle: 'A', msgId: 11, text: 'Доброе утро!' }),
      ],
      '2': [
        post({
          channelKey: '2',
          channelTitle: 'B',
          msgId: 3,
          text: concert,
          url: 'https://t.me/b/3',
        }),
      ],
    });
    const extractor = fakeExtractor();
    const store = new Store(':memory:');
    const s = await collect({ config, source, store, extractor, now });

    expect(s).toMatchObject({
      channels: 2,
      newPosts: 3,
      skippedByFilter: 1,
      sentToClaude: 1,
      eventsCreated: 1,
    });
    expect(extractor.batches).toHaveLength(1);
    const [e] = store.eventsBetween('2026-12-12');
    expect(e!.sources.map((x) => x.url)).toEqual(['https://t.me/a/10', 'https://t.me/b/3']);
    expect(store.stats().pending).toBe(0);

    // Second run reads only newer posts and sends nothing.
    const again = await collect({ config, source, store, extractor, now });
    expect(again.newPosts).toBe(0);
    expect(source.afterIds.slice(-2)).toEqual([
      ['1', 11],
      ['2', 3],
    ]);
    expect(extractor.batches).toHaveLength(1);
  });

  it('keeps posts for a retry when extraction fails', async () => {
    const source = fakeSource({
      '1': [
        post({
          channelKey: '1',
          msgId: 1,
          text: 'Концерт 12.12 в 20:00 в Тель-Авиве, вход свободный',
        }),
      ],
    });
    const store = new Store(':memory:');
    const s = await collect({ config, source, store, extractor: fakeExtractor(true), now });
    expect(s.failed).toBe(1);
    expect(store.pendingPosts()).toHaveLength(1);
  });

  it('skips posts older than MAX_POST_AGE_DAYS without sending them to Claude', async () => {
    const text = 'Концерт 12.12 в 20:00 в Тель-Авиве, вход свободный';
    const source = fakeSource({
      '1': [
        post({ channelKey: '1', msgId: 1, text, date: new Date('2026-11-29T09:00:00Z') }),
        post({
          channelKey: '1',
          msgId: 2,
          text: `${text}!`,
          date: new Date('2026-11-30T11:00:00Z'),
        }),
      ],
    });
    const extractor = fakeExtractor();
    const store = new Store(':memory:');
    const s = await collect({ config, source, store, extractor, now });
    expect(s).toMatchObject({ newPosts: 2, skippedAsOld: 1, sentToClaude: 1 });
    expect(extractor.batches.flat().map((p) => p.msgId)).toEqual([2]);
    expect(store.stats().pending).toBe(0);
  });

  it('drops a post left for a retry once it is older than the window', async () => {
    const source = fakeSource({ '1': [post({ channelKey: '1', msgId: 1 })] });
    const store = new Store(':memory:');
    await collect({ config, source, store, extractor: fakeExtractor(true), now });
    expect(store.pendingPosts()).toHaveLength(1);
    const later = () => new Date('2026-12-20T10:00:00Z');
    const s = await collect({ config, source, store, extractor: fakeExtractor(), now: later });
    expect(s).toMatchObject({ skippedAsOld: 1, sentToClaude: 0 });
    expect(store.pendingPosts()).toHaveLength(0);
  });
});
