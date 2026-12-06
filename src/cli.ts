#!/usr/bin/env node
import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { collect } from './collector.js';
import { ConfigError, loadConfig, type Config } from './config.js';
import { addDays, listRange, todayIn } from './dates.js';
import { formatEventPlain, sortEvents } from './events.js';
import { BATCH_SIZE, Extractor } from './extract/extractor.js';
import { login, TelegramSource } from './sources/telegram.js';
import { Store } from './storage.js';

const HELP = `tg-events: collect event announcements from Telegram channels

Usage: pnpm run <command> [options]   (or: pnpm cli <command> [options])

Commands:
  login     Log in to your Telegram account once
  collect   Read new posts and extract events
  list      Print events: --today (default), --tomorrow, --weekend, --week, or a date YYYY-MM-DD
  compare   Re-run extraction on recent posts with another model and print the result,
            without saving: compare --model claude-sonnet-5-5 --limit 16
  start     Run the bot and the scheduled collector (stage 2)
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
      extractor: new Extractor({ model: config.claude.extractModel, timezone: config.timezone }),
      log: (m) => console.log(m),
    });
    console.log(
      [
        '',
        `Channels: ${s.channels}`,
        `New posts: ${s.newPosts}`,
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
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const events = sortEvents(store.eventsBetween(day), config.primaryCities);
    console.log(`\n=== ${day} (${events.length}) ===`);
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
  start: () => console.log('Not implemented yet: the bot arrives in stage 2.'),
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
