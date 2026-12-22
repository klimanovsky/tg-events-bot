#!/usr/bin/env node
import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { GrammyError } from 'grammy';
import { COMMANDS, createBot, notifyOwners } from './bot/bot.js';
import { collect } from './collector.js';
import { ConfigError, loadConfig, requireValue, type Config } from './config.js';
import { listRange, todayIn } from './dates.js';
import { eventsByDay, formatEventPlain } from './events.js';
import { BATCH_SIZE, Extractor } from './extract/extractor.js';
import { login, TelegramSource } from './sources/telegram.js';
import { CollectScheduler } from './scheduler.js';
import { Store } from './storage.js';

const HELP = `tg-events: collect event announcements from Telegram channels

Usage: pnpm run <command> [options]   (or: pnpm cli <command> [options])

Commands:
  login     Log in to your Telegram account once
  collect   Read new posts and extract events
  list      Print events: --today (default), --tomorrow, --weekend, --week, or a date YYYY-MM-DD
  compare   Re-run extraction on recent posts with another model and print the result,
            without saving: compare --model claude-sonnet-5-5 --limit 16
  start     Run the bot and collect new posts every COLLECT_INTERVAL_HOURS
  config    Show the loaded configuration (secrets hidden)
  help      Show this message
`;

type Command = (args: string[]) => Promise<void> | void;

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

const loginCommand: Command = async () => {
  const config = loadConfig();
  console.log('Logging in to Telegram. The program will only read channels, never write.');
  const name = await login(config, {
    phoneNumber: () => ask('Phone number (international format, e.g. +972...): '),
    phoneCode: () => ask('Code from Telegram: '),
    password: (hint) => ask(`Two-step verification password${hint ? ` (hint: ${hint})` : ''}: `),
  });
  console.log(
    `Logged in as ${name}. Session saved to ${config.telegram.sessionFile} (keep it private).`,
  );
};

const collectCommand: Command = async () => {
  const config = loadConfig();
  const store = new Store(config.dbPath);
  const source = new TelegramSource(config);
  try {
    const s = await collect({
      config,
      source,
      store,
      extractor: new Extractor({
        model: config.claude.extractModel,
        timezone: config.timezone,
        log: (m) => console.log(m),
      }),
      log: (m) => console.log(m),
    });
    console.log(
      [
        '',
        `Channels: ${s.channels}`,
        `New posts: ${s.newPosts}`,
        `Skipped as older than ${config.maxPostAgeDays} days: ${s.skippedAsOld}`,
        `Skipped by the free filter: ${s.skippedByFilter}`,
        `Sent to Claude (${config.claude.extractModel}): ${s.sentToClaude}${s.failed ? `, failed: ${s.failed}` : ''}`,
        `Events: ${s.eventsCreated} new, ${s.eventsMerged} merged into existing`,
        `Tokens: ${s.inputTokens} in, ${s.outputTokens} out`,
      ].join('\n'),
    );
  } finally {
    await source.close();
    store.close();
  }
};

function printEvents(config: Config, store: Store, from: string, to: string): void {
  const days = eventsByDay((d) => store.eventsBetween(d), from, to, config.primaryCities);
  for (const { date, events } of days) {
    console.log(`\n=== ${date} (${events.length}) ===`);
    if (events.length === 0) console.log('No events found.');
    for (const e of events) console.log(`${formatEventPlain(e)}\n`);
  }
}

const listCommand: Command = (args) => {
  const config = loadConfig();
  const { from, to } = listRange(args, todayIn(config.timezone));
  const store = new Store(config.dbPath);
  try {
    printEvents(config, store, from, to);
  } finally {
    store.close();
  }
};

const option = (args: string[], name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const compareCommand: Command = async (args) => {
  const config = loadConfig();
  const model = option(args, '--model') ?? config.claude.extractModel;
  const limit = Number(option(args, '--limit') ?? BATCH_SIZE * 2);
  const store = new Store(config.dbPath);
  try {
    const posts = store.recentExtractedPosts(limit);
    if (posts.length === 0) {
      console.log('No processed posts yet. Run `pnpm run collect` first.');
      return;
    }
    const extractor = new Extractor({ model, timezone: config.timezone });
    let inTokens = 0;
    let outTokens = 0;
    for (let i = 0; i < posts.length; i += BATCH_SIZE) {
      const batch = posts.slice(i, i + BATCH_SIZE);
      const r = await extractor.extractBatch(batch);
      inTokens += r.inputTokens;
      outTokens += r.outputTokens;
      batch.forEach((p, idx) => {
        const events = r.eventsByPost[idx] ?? [];
        console.log(`\n--- ${p.url} (${events.length} event(s))`);
        for (const e of events) {
          console.log(formatEventPlain({ ...e, id: 0, sources: [] }).replace(/^/gm, '  '));
          console.log(`    Дата: ${e.startDate}${e.endDate ? ` – ${e.endDate}` : ''}`);
        }
      });
    }
    console.log(
      `\nModel ${model}: ${posts.length} posts, tokens ${inTokens} in, ${outTokens} out. Nothing was saved.`,
    );
  } finally {
    store.close();
  }
};

const startCommand: Command = async () => {
  const config = loadConfig();
  requireValue(config.bot.token, 'BOT_TOKEN');
  const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
  if (config.bot.allowedUserIds.length === 0) {
    log(
      'ALLOWED_USER_IDS is empty: the bot will show events to nobody. Send it any message to learn your id.',
    );
  }
  const store = new Store(config.dbPath);
  const extractor = new Extractor({
    model: config.claude.extractModel,
    timezone: config.timezone,
    log,
  });
  const scheduler = new CollectScheduler({
    store,
    intervalMs: config.collectIntervalHours * 60 * 60 * 1000,
    log,
    run: async () => {
      const source = new TelegramSource(config);
      try {
        return await collect({ config, source, store, extractor, log });
      } finally {
        await source.close();
      }
    },
    onFailure: (error) =>
      notifyOwners(bot, config, `Не получилось проверить каналы: ${error}\nПовторю позже.`),
  });
  const bot = createBot({ config, store, collector: scheduler, log });

  try {
    await bot.init();
  } catch (err) {
    store.close();
    if (err instanceof GrammyError && err.error_code === 401) {
      throw new ConfigError('BOT_TOKEN was rejected by Telegram. Check it with @BotFather.');
    }
    throw err;
  }
  await bot.api.setMyCommands(COMMANDS.map((c) => ({ ...c })));

  let stopping: Promise<void> | undefined;
  const stop = () =>
    (stopping ??= (async () => {
      log('Stopping...');
      if (bot.isRunning()) await bot.stop();
      await scheduler.stop();
      store.close();
    })());
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());

  scheduler.start();
  log(
    `Bot @${bot.botInfo.username} is running. Collecting every ${config.collectIntervalHours} h. Ctrl+C to stop.`,
  );
  try {
    await bot.start(); // resolves after bot.stop()
  } finally {
    await stop();
  }
};

const showConfig: Command = () => {
  const c = loadConfig();
  const hidden = (v: unknown) => (v ? 'set' : 'not set');
  console.log(
    JSON.stringify(
      {
        telegram: {
          apiId: hidden(c.telegram.apiId),
          apiHash: hidden(c.telegram.apiHash),
          sessionFile: c.telegram.sessionFile,
          folder: c.telegram.folder ?? null,
        },
        bot: { token: hidden(c.bot.token), allowedUserIds: c.bot.allowedUserIds },
        claude: {
          apiKey: hidden(c.claude.apiKey),
          extractModel: c.claude.extractModel,
          askModel: c.claude.askModel,
        },
        channelsFile: c.channelsFile,
        channels: c.channels.map((ch) => ch.title ?? ch.ref),
        dbPath: c.dbPath,
        collectIntervalHours: c.collectIntervalHours,
        timezone: c.timezone,
        primaryCities: c.primaryCities,
      },
      null,
      2,
    ),
  );
};

const commands: Record<string, Command> = {
  login: loginCommand,
  collect: collectCommand,
  list: listCommand,
  compare: compareCommand,
  start: startCommand,
  config: showConfig,
  help: () => console.log(HELP),
};

async function main(argv: string[]): Promise<number> {
  const [name = 'help', ...args] = argv;
  const command = commands[name];
  if (!command) {
    console.error(`Unknown command: ${name}\n`);
    console.log(HELP);
    return 1;
  }
  try {
    await command(args);
    return 0;
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`Configuration error: ${err.message}`);
      return 1;
    }
    throw err;
  }
}

process.exitCode = await main(process.argv.slice(2));
