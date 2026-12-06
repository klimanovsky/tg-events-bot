/**
 * Reads channels through the owner's Telegram user account (MTProto, via GramJS).
 *
 * READ-ONLY by design: this module must never send, forward, join, leave or mark anything.
 * It only resolves channels and reads their messages.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Api, TelegramClient } from 'telegram';
import { LogLevel } from 'telegram/extensions/Logger.js';
import { StringSession } from 'telegram/sessions/index.js';
import type { ChannelConfig, Config } from '../config.js';
import { ConfigError, requireValue } from '../config.js';
import type { ChannelInfo, Post } from '../types.js';

export interface PostSource {
  /** Channels to read: the configured folder plus the channels file. */
  listChannels(): Promise<ChannelInfo[]>;
  /** Posts with id > afterId, or the latest `limit` posts if afterId is undefined. Oldest first. */
  fetchPosts(channel: ChannelInfo, afterId: number | undefined, limit: number): Promise<Post[]>;
  close(): Promise<void>;
}

export interface LoginPrompts {
  phoneNumber: () => Promise<string>;
  phoneCode: () => Promise<string>;
  password: (hint?: string) => Promise<string>;
}

function readSession(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
}

function writeSession(file: string, session: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, session, { mode: 0o600 });
  chmodSync(file, 0o600);
}

function makeClient(config: Config): TelegramClient {
  const apiId = requireValue(config.telegram.apiId, 'TG_API_ID');
  const apiHash = requireValue(config.telegram.apiHash, 'TG_API_HASH');
  const client = new TelegramClient(
    new StringSession(readSession(config.telegram.sessionFile)),
    apiId,
    apiHash,
    { connectionRetries: 5 },
  );
  client.setLogLevel(LogLevel.ERROR);
  return client;
}

/** Interactive one-time login. Saves the session to TG_SESSION_FILE. */
export async function login(config: Config, prompts: LoginPrompts): Promise<string> {
  const client = makeClient(config);
  try {
    await client.start({
      phoneNumber: prompts.phoneNumber,
      phoneCode: prompts.phoneCode,
      password: prompts.password,
      onError: async (err) => {
        console.error(`Login error: ${err.message}`);
        return true; // stop; run `pnpm run login` again
      },
    });
    writeSession(config.telegram.sessionFile, String(client.session.save()));
    const me = await client.getMe();
    return [me.firstName, me.lastName].filter(Boolean).join(' ') || me.username || 'unknown';
  } finally {
    await client.disconnect();
  }
}

const textOf = (t: Api.TypeTextWithEntities | string): string =>
  typeof t === 'string' ? t : t.text;

/** Parse a channel reference from channels.yaml. */
export function parseChannelRef(
  ref: string,
):
  | { kind: 'username'; username: string }
  | { kind: 'invite'; hash: string }
  | { kind: 'id'; id: string } {
  const r = ref.trim();
  if (/^-?\d+$/.test(r)) return { kind: 'id', id: r };
  const invite = r.match(/(?:t\.me\/|telegram\.me\/)(?:\+|joinchat\/)([\w-]+)/);
  if (invite?.[1]) return { kind: 'invite', hash: invite[1] };
  const link = r.match(/(?:t\.me\/|telegram\.me\/)(?:s\/)?([A-Za-z0-9_]{4,})/);
  if (link?.[1]) return { kind: 'username', username: link[1] };
  const username = r.replace(/^@/, '');
  if (/^[A-Za-z0-9_]{4,}$/.test(username)) return { kind: 'username', username };
  throw new ConfigError(`Cannot understand channel reference "${ref}"`);
}

/** Link to a message: public channels get t.me/<username>/<id>, private ones t.me/c/<id>/<id>. */
export function postUrl(channel: ChannelInfo, msgId: number): string {
  return channel.username
    ? `https://t.me/${channel.username}/${msgId}`
    : `https://t.me/c/${channel.key}/${msgId}`;
}

/** URLs in a message: hidden text links, plain URLs and the link preview. */
export function extractLinks(m: Api.Message): string[] {
  const links: string[] = [];
  const add = (url: string | undefined) => {
    if (!url) return;
    const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    if (!links.includes(full)) links.push(full);
  };
  const text = m.message ?? '';
  for (const e of m.entities ?? []) {
    if (e instanceof Api.MessageEntityTextUrl) add(e.url);
    else if (e instanceof Api.MessageEntityUrl) add(text.substring(e.offset, e.offset + e.length));
  }
  if (m.media instanceof Api.MessageMediaWebPage && m.media.webpage instanceof Api.WebPage) {
    add(m.media.webpage.url);
  }
  return links;
}

export class TelegramSource implements PostSource {
  private client?: TelegramClient;
  /** Entities resolved by listChannels (private channels can't be looked up by id alone). */
  private readonly entities = new Map<string, Api.Channel>();

  constructor(private readonly config: Config) {}

  private async connect(): Promise<TelegramClient> {
    if (this.client) return this.client;
    if (!readSession(this.config.telegram.sessionFile)) {
      throw new ConfigError('Not logged in to Telegram. Run: pnpm run login');
    }
    const client = makeClient(this.config);
    await client.connect();
    if (!(await client.checkAuthorization())) {
      await client.disconnect();
      throw new ConfigError('The Telegram session has expired or was ended. Run: pnpm run login');
    }
    this.client = client;
    return client;
  }

  private static toInfo(entity: Api.Channel): ChannelInfo {
    return {
      key: entity.id.toString(),
      title: entity.title,
      username: entity.username ?? undefined,
    };
  }

  private async folderChannels(client: TelegramClient, folder: string): Promise<Api.Channel[]> {
    const result = await client.invoke(new Api.messages.GetDialogFilters());
    const filters = result instanceof Api.messages.DialogFilters ? result.filters : result;
    const names: string[] = [];
    for (const f of filters) {
      if (!(f instanceof Api.DialogFilter || f instanceof Api.DialogFilterChatlist)) continue;
      const title = textOf(f.title);
      names.push(title);
      if (title.trim().toLowerCase() !== folder.trim().toLowerCase()) continue;
      const peers = [...f.pinnedPeers, ...f.includePeers];
      const channels: Api.Channel[] = [];
      for (const peer of peers) {
        const entity = await client.getEntity(peer);
        if (entity instanceof Api.Channel) channels.push(entity);
      }
      if (f instanceof Api.DialogFilter && f.broadcasts) {
        console.warn(
          `Folder "${folder}" includes "all channels" by rule; only channels added to it by hand are read.`,
        );
      }
      return channels;
    }
    throw new ConfigError(
      `Telegram folder "${folder}" not found. Your folders: ${names.join(', ') || '(none)'}`,
    );
  }

  private async resolveRef(client: TelegramClient, ch: ChannelConfig): Promise<Api.Channel> {
    const ref = parseChannelRef(ch.ref);
    let entity: unknown;
    if (ref.kind === 'invite') {
      const info = await client.invoke(new Api.messages.CheckChatInvite({ hash: ref.hash }));
      if (info instanceof Api.ChatInviteAlready || info instanceof Api.ChatInvitePeek) {
        entity = info.chat;
      } else {
        throw new ConfigError(
          `You are not a member of the channel behind ${ch.ref}. Join it in Telegram first.`,
        );
      }
    } else if (ref.kind === 'id') {
      await client.getDialogs({}); // fills the entity cache so numeric ids can be resolved
      entity = await client.getEntity(ref.id);
    } else {
      entity = await client.getEntity(ref.username);
    }
    if (!(entity instanceof Api.Channel)) {
      throw new ConfigError(`${ch.ref} is not a channel`);
    }
    return entity;
  }

  async listChannels(): Promise<ChannelInfo[]> {
    const client = await this.connect();
    const resolved: Api.Channel[] = [];
    if (this.config.telegram.folder) {
      resolved.push(...(await this.folderChannels(client, this.config.telegram.folder)));
    }
    for (const ch of this.config.channels) resolved.push(await this.resolveRef(client, ch));
    if (resolved.length === 0) {
      throw new ConfigError(
        'No channels configured: set TG_FOLDER or list channels in channels.yaml',
      );
    }
    for (const c of resolved) this.entities.set(c.id.toString(), c);
    return [...this.entities.values()].map((c) => TelegramSource.toInfo(c));
  }

  async fetchPosts(
    channel: ChannelInfo,
    afterId: number | undefined,
    limit: number,
  ): Promise<Post[]> {
    const client = await this.connect();
    const entity = this.entities.get(channel.key);
    if (!entity)
      throw new Error(`Channel ${channel.title} was not resolved; call listChannels first`);
    const messages = await client.getMessages(
      entity,
      afterId === undefined ? { limit } : { minId: afterId, limit: 500 },
    );
    return messages
      .filter((m): m is Api.Message => m instanceof Api.Message && !!m.message?.trim())
      .map((m) => ({
        channelKey: channel.key,
        channelTitle: channel.title,
        msgId: m.id,
        date: new Date(m.date * 1000),
        text: m.message,
        url: postUrl(channel, m.id),
        links: extractLinks(m),
      }))
      .sort((a, b) => a.msgId - b.msgId);
  }

  async close(): Promise<void> {
    await this.client?.disconnect();
    this.client = undefined;
  }
}
