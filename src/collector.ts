import Anthropic from '@anthropic-ai/sdk';
import type { Config } from './config.js';
import { BATCH_SIZE, type Extractor } from './extract/extractor.js';
import { looksLikeAnnouncement } from './extract/prefilter.js';
import type { PostSource } from './sources/telegram.js';
import type { Store } from './storage.js';
import type { Post } from './types.js';

export interface CollectSummary {
  channels: number;
  newPosts: number;
  /** Posts older than MAX_POST_AGE_DAYS, not sent anywhere. */
  skippedAsOld: number;
  skippedByFilter: number;
  sentToClaude: number;
  failed: number;
  eventsCreated: number;
  eventsMerged: number;
  inputTokens: number;
  outputTokens: number;
}

export interface CollectDeps {
  config: Config;
  source: PostSource;
  store: Store;
  extractor: Extractor;
  log?: (message: string) => void;
  now?: () => Date;
}

const textKey = (p: Post) => p.text.replace(/\s+/g, ' ').trim().toLowerCase();

/** Read new posts from every channel, then extract events from posts not processed yet. */
export async function collect({
  config,
  source,
  store,
  extractor,
  log = () => {},
  now = () => new Date(),
}: CollectDeps): Promise<CollectSummary> {
  const summary: CollectSummary = {
    channels: 0,
    newPosts: 0,
    skippedAsOld: 0,
    skippedByFilter: 0,
    sentToClaude: 0,
    failed: 0,
    eventsCreated: 0,
    eventsMerged: 0,
    inputTokens: 0,
    outputTokens: 0,
  };

  // 1. Read new posts.
  const channels = await source.listChannels();
  summary.channels = channels.length;
  for (const ch of channels) {
    store.upsertChannel(ch);
    const after = store.lastMsgId(ch.key);
    try {
      const posts = await source.fetchPosts(ch, after, config.initialPostsPerChannel);
      const added = posts.length ? store.addPosts(ch.key, posts) : 0;
      summary.newPosts += added;
      log(`${ch.title}: ${added} new post(s)`);
    } catch (err) {
      log(`${ch.title}: could not read (${(err as Error).message})`);
    }
  }

  // 2. Posts older than the window (after a long pause, or retried for days) are dropped:
  // their events are mostly over. Then the free pre-filter.
  const cutoff = new Date(now().getTime() - config.maxPostAgeDays * 24 * 60 * 60 * 1000);
  const pending = store.pendingPosts();
  const candidates: Post[] = [];
  for (const p of pending) {
    if (p.date < cutoff) {
      store.setPostStatus(p, 'skipped');
      summary.skippedAsOld++;
    } else if (looksLikeAnnouncement(p.text)) candidates.push(p);
    else {
      store.setPostStatus(p, 'skipped');
      summary.skippedByFilter++;
    }
  }

  // 3. The same text reposted in several channels is sent to Claude once.
  const groups = new Map<string, Post[]>();
  for (const p of candidates) {
    const key = textKey(p);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const unique = [...groups.values()].map((g) => g[0]!);

  if (summary.skippedAsOld) {
    log(`Skipped ${summary.skippedAsOld} post(s) older than ${config.maxPostAgeDays} days`);
  }

  // 4. Extract in batches.
  if (unique.length) {
    log(
      `Pre-filter: ${candidates.length} of ${pending.length} post(s) look like announcements, ` +
        `${unique.length} unique. Sending to Claude in batches of ${BATCH_SIZE}...`,
    );
  }
  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const batch = unique.slice(i, i + BATCH_SIZE);
    log(`Claude: posts ${i + 1}-${i + batch.length} of ${unique.length}`);
    summary.sentToClaude += batch.length;
    try {
      const result = await extractor.extractBatch(batch);
      summary.inputTokens += result.inputTokens;
      summary.outputTokens += result.outputTokens;
      batch.forEach((post, idx) => {
        const copies = groups.get(textKey(post)) ?? [post];
        for (const event of result.eventsByPost[idx] ?? []) {
          for (const copy of copies) {
            const { created } = store.saveEvent(event, copy);
            if (copy === post) {
              if (created) summary.eventsCreated++;
              else summary.eventsMerged++;
            }
          }
        }
        for (const copy of copies) store.setPostStatus(copy, 'extracted');
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new Error('Claude API key is missing or invalid (ANTHROPIC_API_KEY)', { cause: err });
      }
      summary.failed += batch.length;
      log(
        `Extraction failed for ${batch.length} post(s), will retry next time: ${(err as Error).message}`,
      );
      for (const post of batch) {
        for (const copy of groups.get(textKey(post)) ?? [post]) store.markAttemptFailed(copy);
      }
    }
  }
  return summary;
}
