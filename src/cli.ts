#!/usr/bin/env node
import 'dotenv/config';
import { ConfigError, loadConfig } from './config.js';

const HELP = `tg-events: collect event announcements from Telegram channels

Usage: npm run <command>   (or: npx tsx src/cli.ts <command>)

Commands:
  login     Log in to your Telegram account once (stage 1)
  collect   Read new posts and extract events (stage 1)
  list      Print events for a day, e.g. "list --today" (stage 1)
  start     Run the bot and the scheduled collector (stage 2)
  config    Show the loaded configuration (secrets hidden)
  help      Show this message
`;

type Command = (args: string[]) => Promise<void> | void;

const notYet =
  (stage: number): Command =>
  () => {
    console.log(`Not implemented yet: this command arrives in stage ${stage}.`);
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
  login: notYet(1),
  collect: notYet(1),
  list: notYet(1),
  start: notYet(2),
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
