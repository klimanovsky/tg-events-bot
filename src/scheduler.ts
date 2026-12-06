import type { CollectSummary } from './collector.js';
import type { Store } from './storage.js';

/** Meta key with the start time (ISO) of the last successful collection. */
export const LAST_COLLECT_KEY = 'last_collect_at';

/** After a failed run, try again this soon (or after the interval, if that is shorter). */
export const RETRY_AFTER_MS = 30 * 60 * 1000;

export type RunResult = { ok: true; summary: CollectSummary } | { ok: false; error: string };

export interface SchedulerOptions {
  store: Store;
  intervalMs: number;
  run: () => Promise<CollectSummary>;
  /** Told about a failed scheduled run, once per distinct error until a run succeeds again. */
  onFailure?: (error: string) => void | Promise<void>;
  log?: (message: string) => void;
  now?: () => number;
}

/**
 * Runs the collector every `intervalMs`. It checks once a minute whether a run is due rather
 * than sleeping for hours, so a laptop that slept through a run catches up when it wakes.
 * The time of the last successful run is kept in the database, so restarts do not trigger
 * an extra run. Only one run happens at a time.
 */
export class CollectScheduler {
  private current?: Promise<RunResult>;
  private timer?: NodeJS.Timeout;
  private lastFailureAt?: number;
  private lastErrorMessage?: string;
  private notifiedError?: string;
  private readonly now: () => number;
  private readonly log: (message: string) => void;

  constructor(private readonly opts: SchedulerOptions) {
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => {});
  }

  get running(): boolean {
    return this.current !== undefined;
  }

  /** The error of the last run, if it failed. */
  get lastError(): string | undefined {
    return this.lastErrorMessage;
  }

  lastSuccessAt(): Date | undefined {
    const value = this.opts.store.getMeta(LAST_COLLECT_KEY);
    return value ? new Date(value) : undefined;
  }

  /** When the next scheduled run is due (in the past if it is due now). */
  nextRunAt(): Date {
    const success = this.lastSuccessAt()?.getTime();
    if (
      this.lastFailureAt !== undefined &&
      (success === undefined || this.lastFailureAt > success)
    ) {
      return new Date(this.lastFailureAt + Math.min(RETRY_AFTER_MS, this.opts.intervalMs));
    }
    return new Date(success === undefined ? 0 : success + this.opts.intervalMs);
  }

  /** Start a run if one is due and none is in progress. */
  async tick(): Promise<void> {
    if (!this.current && this.now() >= this.nextRunAt().getTime()) await this.run(true);
  }

  /** Run now (e.g. on request). If a run is already in progress, wait for that one instead. */
  runNow(): Promise<RunResult> {
    return this.run(false);
  }

  private run(scheduled: boolean): Promise<RunResult> {
    this.current ??= this.execute(scheduled).finally(() => {
      this.current = undefined;
    });
    return this.current;
  }

  private async execute(scheduled: boolean): Promise<RunResult> {
    const startedAt = this.now();
    this.log(scheduled ? 'Scheduled collection started' : 'Collection started on request');
    try {
      const summary = await this.opts.run();
      this.opts.store.setMeta(LAST_COLLECT_KEY, new Date(startedAt).toISOString());
      this.lastFailureAt = undefined;
      this.lastErrorMessage = undefined;
      this.notifiedError = undefined;
      this.log(
        `Collection finished: ${summary.newPosts} new post(s), ${summary.eventsCreated} new event(s)`,
      );
      return { ok: true, summary };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.lastFailureAt = this.now();
      this.lastErrorMessage = message;
      this.log(`Collection failed: ${message}`);
      if (scheduled && message !== this.notifiedError) {
        this.notifiedError = message;
        try {
          await this.opts.onFailure?.(message);
        } catch (notifyErr) {
          this.log(`Could not report the failure: ${(notifyErr as Error).message}`);
        }
      }
      return { ok: false, error: message };
    }
  }

  start(checkEveryMs = 60_000): void {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), checkEveryMs);
  }

  /** Stop scheduling and wait for a run in progress to finish. */
  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    await this.current;
  }
}
