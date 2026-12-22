import { readFileSync, existsSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

/** A channel to read. `ref` is a @username, t.me link, invite link or numeric id. */
export const ChannelSchema = z.object({
  ref: z.union([z.string().min(1), z.number().int()]).transform(String),
  title: z.string().optional(),
});
export type ChannelConfig = z.infer<typeof ChannelSchema>;

const ChannelsFileSchema = z.object({
  channels: z.array(ChannelSchema).default([]),
});

const list = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const EnvSchema = z.object({
  TG_API_ID: optionalString.transform((v) => (v ? Number(v) : undefined)),
  TG_API_HASH: optionalString,
  TG_SESSION_FILE: z.string().default('data/telegram.session'),
  CHANNELS_FILE: z.string().default('channels.yaml'),
  TG_FOLDER: optionalString,
  BOT_TOKEN: optionalString,
  ALLOWED_USER_IDS: z
    .string()
    .optional()
    .transform((v) => list(v).map(Number)),
  ANTHROPIC_API_KEY: optionalString,
  EXTRACT_MODEL: z.string().default('claude-haiku-5-5'),
  ASK_MODEL: z.string().default('claude-sonnet-5-5'),
  DB_PATH: z.string().default('data/events.db'),
  COLLECT_INTERVAL_HOURS: z.coerce.number().positive().default(3),
  INITIAL_POSTS_PER_CHANNEL: z.coerce.number().int().positive().default(30),
  MAX_POST_AGE_DAYS: z.coerce.number().int().positive().default(7),
  TIMEZONE: z.string().default('Asia/Jerusalem'),
  PRIMARY_CITIES: z
    .string()
    .optional()
    .transform((v) => (v ? list(v) : ['Тель-Авив', 'Tel Aviv', 'Яффо', 'Jaffa'])),
});

export interface Config {
  telegram: {
    apiId?: number;
    apiHash?: string;
    sessionFile: string;
    folder?: string;
  };
  bot: {
    token?: string;
    allowedUserIds: number[];
  };
  claude: {
    apiKey?: string;
    extractModel: string;
    askModel: string;
  };
  channels: ChannelConfig[];
  channelsFile: string;
  dbPath: string;
  collectIntervalHours: number;
  initialPostsPerChannel: number;
  /** Posts older than this are not extracted: their events are mostly over. */
  maxPostAgeDays: number;
  timezone: string;
  primaryCities: string[];
}

export class ConfigError extends Error {}

export function loadChannels(path: string): ChannelConfig[] {
  if (!existsSync(path)) return [];
  const raw: unknown = parseYaml(readFileSync(path, 'utf8')) ?? {};
  const result = ChannelsFileSchema.safeParse(raw);
  if (!result.success) {
    throw new ConfigError(
      `Invalid ${path}: ${result.error.issues.map((i) => i.message).join('; ')}`,
    );
  }
  return result.data.channels;
}

/** Build the config from environment variables (already loaded from .env) and the channels file. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`Invalid environment: ${details}`);
  }
  const e = result.data;
  if (Number.isNaN(e.TG_API_ID)) throw new ConfigError('TG_API_ID must be a number');
  if (e.ALLOWED_USER_IDS.some(Number.isNaN)) {
    throw new ConfigError('ALLOWED_USER_IDS must be comma-separated numbers');
  }
  return {
    telegram: {
      apiId: e.TG_API_ID,
      apiHash: e.TG_API_HASH,
      sessionFile: e.TG_SESSION_FILE,
      folder: e.TG_FOLDER,
    },
    bot: { token: e.BOT_TOKEN, allowedUserIds: e.ALLOWED_USER_IDS },
    claude: { apiKey: e.ANTHROPIC_API_KEY, extractModel: e.EXTRACT_MODEL, askModel: e.ASK_MODEL },
    channels: loadChannels(e.CHANNELS_FILE),
    channelsFile: e.CHANNELS_FILE,
    dbPath: e.DB_PATH,
    collectIntervalHours: e.COLLECT_INTERVAL_HOURS,
    initialPostsPerChannel: e.INITIAL_POSTS_PER_CHANNEL,
    maxPostAgeDays: e.MAX_POST_AGE_DAYS,
    timezone: e.TIMEZONE,
    primaryCities: e.PRIMARY_CITIES,
  };
}

/** Throw a readable error if a value the current command needs is missing. */
export function requireValue<T>(value: T | undefined, envName: string): T {
  if (value === undefined) {
    throw new ConfigError(`${envName} is not set. Add it to .env (see .env.example).`);
  }
  return value;
}
