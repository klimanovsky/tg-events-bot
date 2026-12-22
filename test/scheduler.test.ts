import { describe, expect, it } from 'vitest';
import type { CollectSummary } from '../src/collector.js';
import { CollectScheduler, LAST_COLLECT_KEY, RETRY_AFTER_MS } from '../src/scheduler.js';
import { Store } from '../src/storage.js';

const HOUR = 60 * 60 * 1000;
const summary: CollectSummary = {
  channels: 1,
  newPosts: 2,
  skippedAsOld: 0,
  skippedByFilter: 1,
  sentToClaude: 1,
  failed: 0,
  eventsCreated: 1,
  eventsMerged: 0,
  inputTokens: 0,
  outputTokens: 0,
};

function setup(results: (CollectSummary | Error)[]) {
  const store = new Store(':memory:');
  let t = Date.parse('2026-12-06T10:00:00Z');
  const failures: string[] = [];
  let runs = 0;
  const scheduler = new CollectScheduler({
    store,
    intervalMs: 3 * HOUR,
    now: () => t,
    run: async () => {
      const r = results[runs++] ?? summary;
      if (r instanceof Error) throw r;
      return r;
    },
    onFailure: (e) => {
      failures.push(e);
    },
  });
  return {
    store,
    scheduler,
    failures,
    runs: () => runs,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('CollectScheduler', () => {
  it('runs at once on first start, then every interval', async () => {
    const s = setup([]);
    await s.scheduler.tick();
    expect(s.runs()).toBe(1);
    expect(s.store.getMeta(LAST_COLLECT_KEY)).toBe('2026-12-06T10:00:00.000Z');

    s.advance(3 * HOUR - 1);
    await s.scheduler.tick();
    expect(s.runs()).toBe(1);

    s.advance(1);
    await s.scheduler.tick();
    expect(s.runs()).toBe(2);
  });

  it('catches up after a long pause (e.g. the laptop slept) with a single run', async () => {
    const s = setup([]);
    await s.scheduler.tick();
    s.advance(10 * HOUR);
    await s.scheduler.tick();
    await s.scheduler.tick();
    expect(s.runs()).toBe(2);
  });

  it('remembers the last run across restarts', async () => {
    const s = setup([]);
    s.store.setMeta(LAST_COLLECT_KEY, '2026-12-06T09:00:00.000Z');
    await s.scheduler.tick();
    expect(s.runs()).toBe(0);
    expect(s.scheduler.nextRunAt().toISOString()).toBe('2026-12-06T12:00:00.000Z');
  });

  it('retries a failed run sooner and reports each distinct error once', async () => {
    const s = setup([new Error('session expired'), new Error('session expired'), summary]);
    await s.scheduler.tick();
    expect(s.scheduler.lastError).toBe('session expired');
    expect(s.store.getMeta(LAST_COLLECT_KEY)).toBeUndefined();

    s.advance(RETRY_AFTER_MS);
    await s.scheduler.tick();
    expect(s.runs()).toBe(2);
    expect(s.failures).toEqual(['session expired']);

    s.advance(RETRY_AFTER_MS);
    await s.scheduler.tick();
    expect(s.runs()).toBe(3);
    expect(s.scheduler.lastError).toBeUndefined();
  });

  it('does not start a second run while one is in progress', async () => {
    const store = new Store(':memory:');
    let release!: () => void;
    let runs = 0;
    const scheduler = new CollectScheduler({
      store,
      intervalMs: HOUR,
      run: () => {
        runs++;
        return new Promise((resolve) => {
          release = () => resolve(summary);
        });
      },
    });
    const first = scheduler.runNow();
    const second = scheduler.runNow();
    await scheduler.tick();
    expect(scheduler.running).toBe(true);
    expect(runs).toBe(1);
    release();
    expect(await first).toEqual({ ok: true, summary });
    expect(await second).toEqual({ ok: true, summary });
    expect(scheduler.running).toBe(false);
  });

  it('does not report failures of runs started on request', async () => {
    const s = setup([new Error('boom')]);
    expect(await s.scheduler.runNow()).toEqual({ ok: false, error: 'boom' });
    expect(s.failures).toEqual([]);
  });
});
