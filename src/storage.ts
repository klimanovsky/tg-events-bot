import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { sameEvent } from './events.js';
import type { ChannelInfo, ExtractedEvent, Post, StoredEvent } from './types.js';

export type PostStatus = 'new' | 'skipped' | 'extracted';

/** Posts that failed extraction this many times are given up on. */
export const MAX_ATTEMPTS = 3;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS channels (
  key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  username TEXT,
  last_msg_id INTEGER
);
CREATE TABLE IF NOT EXISTS posts (
  channel_key TEXT NOT NULL,
  msg_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  url TEXT NOT NULL,
  text TEXT NOT NULL,
  links TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (channel_key, msg_id)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  summary TEXT,
  category TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT,
  start_time TEXT,
  end_time TEXT,
  venue TEXT,
  address TEXT,
  city TEXT,
  is_online INTEGER NOT NULL,
  price TEXT,
  registration TEXT,
  website TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_dates ON events (start_date, end_date);
CREATE TABLE IF NOT EXISTS event_sources (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  channel_title TEXT NOT NULL,
  UNIQUE (event_id, url)
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

interface EventRow {
  id: number;
  title: string;
  summary: string | null;
  category: string | null;
  start_date: string;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  venue: string | null;
  address: string | null;
  city: string | null;
  is_online: number;
  price: string | null;
  registration: string | null;
  website: string | null;
}

interface PostRow {
  channel_key: string;
  channel_title: string;
  msg_id: number;
  date: string;
  url: string;
  text: string;
  links: string;
}

const FILLABLE = [
  'summary',
  'category',
  'end_date',
  'start_time',
  'end_time',
  'venue',
  'address',
  'city',
  'price',
  'registration',
  'website',
] as const;

function rowToEvent(r: EventRow): Omit<StoredEvent, 'sources'> {
  return {
    id: r.id,
    title: r.title,
    summary: r.summary,
    category: r.category,
    startDate: r.start_date,
    endDate: r.end_date,
    startTime: r.start_time,
    endTime: r.end_time,
    venue: r.venue,
    address: r.address,
    city: r.city,
    isOnline: r.is_online === 1,
    price: r.price,
    registration: r.registration,
    website: r.website,
  };
}

function eventToRow(e: ExtractedEvent) {
  return {
    title: e.title,
    summary: e.summary,
    category: e.category,
    start_date: e.startDate,
    end_date: e.endDate,
    start_time: e.startTime,
    end_time: e.endTime,
    venue: e.venue,
    address: e.address,
    city: e.city,
    is_online: e.isOnline ? 1 : 0,
    price: e.price,
    registration: e.registration,
    website: e.website,
  };
}

export class Store {
  readonly db: Database.Database;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  upsertChannel(ch: ChannelInfo): void {
    this.db
      .prepare(
        `INSERT INTO channels (key, title, username) VALUES (@key, @title, @username)
         ON CONFLICT(key) DO UPDATE SET title = excluded.title, username = excluded.username`,
      )
      .run({ key: ch.key, title: ch.title, username: ch.username ?? null });
  }

  lastMsgId(channelKey: string): number | undefined {
    const row = this.db
      .prepare('SELECT last_msg_id FROM channels WHERE key = ?')
      .get(channelKey) as { last_msg_id: number | null } | undefined;
    return row?.last_msg_id ?? undefined;
  }

  /** Save posts as "new" (skips ones already stored) and move the channel's read marker. */
  addPosts(channelKey: string, posts: Post[]): number {
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO posts (channel_key, msg_id, date, url, text, links, status)
       VALUES (?, ?, ?, ?, ?, ?, 'new')`,
    );
    let added = 0;
    this.db.transaction(() => {
      for (const p of posts) {
        added += insert.run(
          channelKey,
          p.msgId,
          p.date.toISOString(),
          p.url,
          p.text,
          JSON.stringify(p.links),
        ).changes;
      }
      const maxId = Math.max(...posts.map((p) => p.msgId), this.lastMsgId(channelKey) ?? 0);
      this.db.prepare('UPDATE channels SET last_msg_id = ? WHERE key = ?').run(maxId, channelKey);
    })();
    return added;
  }

  /** Posts waiting for the pre-filter or for extraction, oldest first. */
  pendingPosts(): Post[] {
    const rows = this.db
      .prepare(
        `SELECT p.channel_key, c.title AS channel_title, p.msg_id, p.date, p.url, p.text, p.links
         FROM posts p JOIN channels c ON c.key = p.channel_key
         WHERE p.status = 'new' AND p.attempts < ?
         ORDER BY p.date`,
      )
      .all(MAX_ATTEMPTS) as PostRow[];
    return rows.map((r) => ({
      channelKey: r.channel_key,
      channelTitle: r.channel_title,
      msgId: r.msg_id,
      date: new Date(r.date),
      url: r.url,
      text: r.text,
      links: JSON.parse(r.links) as string[],
    }));
  }

  /** The most recent posts that passed the pre-filter (for trying another model). */
  recentExtractedPosts(limit: number): Post[] {
    const rows = this.db
      .prepare(
        `SELECT p.channel_key, c.title AS channel_title, p.msg_id, p.date, p.url, p.text, p.links
         FROM posts p JOIN channels c ON c.key = p.channel_key
         WHERE p.status = 'extracted'
         ORDER BY p.date DESC LIMIT ?`,
      )
      .all(limit) as PostRow[];
    return rows.reverse().map((r) => ({
      channelKey: r.channel_key,
      channelTitle: r.channel_title,
      msgId: r.msg_id,
      date: new Date(r.date),
      url: r.url,
      text: r.text,
      links: JSON.parse(r.links) as string[],
    }));
  }

  setPostStatus(post: Post, status: PostStatus): void {
    this.db
      .prepare('UPDATE posts SET status = ? WHERE channel_key = ? AND msg_id = ?')
      .run(status, post.channelKey, post.msgId);
  }

  markAttemptFailed(post: Post): void {
    this.db
      .prepare('UPDATE posts SET attempts = attempts + 1 WHERE channel_key = ? AND msg_id = ?')
      .run(post.channelKey, post.msgId);
  }

  /**
   * Store an event. If the same event is already stored (same date, similar title),
   * add this post as another source and fill in fields that were missing.
   * Returns the event id and whether it was new.
   */
  saveEvent(e: ExtractedEvent, source: Post): { id: number; created: boolean } {
    return this.db.transaction(() => {
      const candidates = (
        this.db.prepare('SELECT * FROM events WHERE start_date = ?').all(e.startDate) as EventRow[]
      ).map(rowToEvent);
      const existing = candidates.find((c) => sameEvent(c, e));
      let id: number;
      let created = false;
      if (existing) {
        id = existing.id;
        const row = eventToRow(e);
        for (const field of FILLABLE) {
          if (row[field] !== null) {
            this.db
              .prepare(`UPDATE events SET ${field} = ? WHERE id = ? AND ${field} IS NULL`)
              .run(row[field], id);
          }
        }
      } else {
        const result = this.db
          .prepare(
            `INSERT INTO events (title, summary, category, start_date, end_date, start_time, end_time,
               venue, address, city, is_online, price, registration, website, created_at)
             VALUES (@title, @summary, @category, @start_date, @end_date, @start_time, @end_time,
               @venue, @address, @city, @is_online, @price, @registration, @website, @created_at)`,
          )
          .run({ ...eventToRow(e), created_at: new Date().toISOString() });
        id = Number(result.lastInsertRowid);
        created = true;
      }
      this.db
        .prepare(
          'INSERT OR IGNORE INTO event_sources (event_id, url, channel_title) VALUES (?, ?, ?)',
        )
        .run(id, source.url, source.channelTitle);
      return { id, created };
    })();
  }

  /** Offline events happening on any day in [from, to] (inclusive, YYYY-MM-DD). */
  eventsBetween(from: string, to: string = from): StoredEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM events
         WHERE is_online = 0 AND start_date <= @to AND COALESCE(end_date, start_date) >= @from
         ORDER BY start_date, start_time`,
      )
      .all({ from, to }) as EventRow[];
    const sources = this.db.prepare(
      'SELECT url, channel_title FROM event_sources WHERE event_id = ? ORDER BY rowid',
    );
    return rows.map((r) => ({
      ...rowToEvent(r),
      sources: (sources.all(r.id) as { url: string; channel_title: string }[]).map((s) => ({
        url: s.url,
        channelTitle: s.channel_title,
      })),
    }));
  }

  /** A small persistent value, e.g. when the last collection finished. */
  getMeta(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      { value: string } | undefined;
    return row?.value;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  stats(): { channels: number; posts: number; pending: number; events: number } {
    const count = (sql: string) => (this.db.prepare(sql).get() as { n: number }).n;
    return {
      channels: count('SELECT COUNT(*) AS n FROM channels'),
      posts: count('SELECT COUNT(*) AS n FROM posts'),
      pending: count(`SELECT COUNT(*) AS n FROM posts WHERE status = 'new'`),
      events: count('SELECT COUNT(*) AS n FROM events'),
    };
  }
}
