import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, Store } from '../src/storage.js';
import { event, post } from './fixtures.js';

const channel = { key: '100', title: 'Афиша ТА', username: 'afisha_ta' };

describe('Store', () => {
  it('tracks the last read post and pending posts', () => {
    const s = new Store(':memory:');
    s.upsertChannel(channel);
    expect(s.lastMsgId('100')).toBeUndefined();
    expect(s.addPosts('100', [post({ msgId: 5 }), post({ msgId: 7 })])).toBe(2);
    expect(s.addPosts('100', [post({ msgId: 7 })])).toBe(0);
    expect(s.lastMsgId('100')).toBe(7);
    const pending = s.pendingPosts();
    expect(pending.map((p) => p.msgId)).toEqual([5, 7]);
    expect(pending[0]!.channelTitle).toBe('Афиша ТА');
    s.setPostStatus(pending[0]!, 'skipped');
    expect(s.pendingPosts().map((p) => p.msgId)).toEqual([7]);
  });

  it('returns recent processed posts for model comparison, oldest first', () => {
    const s = new Store(':memory:');
    s.upsertChannel(channel);
    const posts = [1, 2, 3].map((n) => post({ msgId: n, date: new Date(Date.UTC(2026, 11, n)) }));
    s.addPosts('100', posts);
    for (const p of posts) s.setPostStatus(p, 'extracted');
    expect(s.recentExtractedPosts(2).map((p) => p.msgId)).toEqual([2, 3]);
  });

  it('gives up on a post after repeated failures', () => {
    const s = new Store(':memory:');
    s.upsertChannel(channel);
    s.addPosts('100', [post()]);
    for (let i = 0; i < MAX_ATTEMPTS; i++) s.markAttemptFailed(post());
    expect(s.pendingPosts()).toEqual([]);
  });

  it('merges the same event from two channels and fills missing fields', () => {
    const s = new Store(':memory:');
    const a = s.saveEvent(
      event({ website: null }),
      post({ url: 'https://t.me/a/1', channelTitle: 'A' }),
    );
    const b = s.saveEvent(
      event({ title: 'Джазовый концерт!', website: 'https://barby.co.il' }),
      post({ url: 'https://t.me/b/9', channelTitle: 'B' }),
    );
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });
    const [e] = s.eventsBetween('2026-12-12');
    expect(e!.website).toBe('https://barby.co.il');
    expect(e!.price).toBe('80 ₪');
    expect(e!.sources.map((x) => x.channelTitle)).toEqual(['A', 'B']);
  });

  it('finds multi-day events on every day and hides online events', () => {
    const s = new Store(':memory:');
    s.saveEvent(
      event({ title: 'Выставка', startDate: '2026-12-01', endDate: '2026-12-31' }),
      post(),
    );
    s.saveEvent(event({ title: 'Вебинар', isOnline: true }), post());
    expect(s.eventsBetween('2026-12-12').map((e) => e.title)).toEqual(['Выставка']);
    expect(s.eventsBetween('2027-01-01')).toEqual([]);
    expect(s.eventsBetween('2026-11-25', '2026-12-02').map((e) => e.title)).toEqual(['Выставка']);
  });
});
