# tg-events-bot

A Telegram bot that reads the Telegram channels you follow, finds announcements of
offline events in them, and answers questions like "what's on today?".

- **Reads channels through your own Telegram account** (like another device of yours),
  so public and private channels both work and posts are read in full. Read-only.
- **Extracts events with Claude**: what, where, when, price, registration, website and a
  link to the original post. Russian, English and Hebrew posts.
- **Answers in a Telegram bot**: `/today`, `/tomorrow`, `/weekend`, `/week`, `/date`.
  Events in your primary city (Tel Aviv by default) come first; online events are skipped.
- **Cheap to run**: list commands are answered from a local SQLite database without calling
  Claude; a free pre-filter skips posts that are clearly not announcements; extraction
  uses a small model. Expected cost is about $1–3 per month for 10–15 channels.

> **Status:** early development. Stages 1–2 are done: channels are read on a schedule and the
> bot answers list commands. Free-form questions arrive in stage 3. Русская инструкция:
> [docs/README.ru.md](docs/README.ru.md).

## Roadmap

| Stage | What                                                                      |
| ----- | ------------------------------------------------------------------------- |
| 0     | Project skeleton, config, CI                                              |
| 1     | Log in to Telegram, read channels, extract events, `collect` / `list` CLI |
| 2     | The bot: list commands, access only for you, scheduled collection         |
| 3     | Free-form questions and personal recommendations                          |
| 4     | Poster images, autostart, cloud hosting, open-source release              |

## How it works

```
your channels ──► collector (every 3 h) ──► pre-filter ──► Claude ──► SQLite ──► Telegram bot ◄──► you
(GramJS, your account)                                   (extract)
```

Only posts from the last `MAX_POST_AGE_DAYS` (7 by default) are extracted, so after a long pause
the bot does not spend tokens on old announcements. Claude is told today's date and leaves out
events that are already over; an exhibition or festival that started earlier but still runs is kept.

## Requirements

- Node.js 22 or newer and [pnpm](https://pnpm.io) (`brew install pnpm` or `npm i -g pnpm`)
- A Telegram account subscribed to the channels you want to read
- A Claude API key from the [Claude Console](https://platform.claude.com) (billed separately from
  a claude.ai subscription)
- A bot token from [@BotFather](https://t.me/BotFather) and your numeric Telegram user id

## Setup

```bash
git clone https://github.com/klimanovsky/tg-events-bot.git
cd tg-events-bot
pnpm install
cp .env.example .env               # then fill it in
cp channels.example.yaml channels.yaml
pnpm cli config                # check what was loaded (secrets are hidden)
```

- Telegram account access: [docs/telegram-account.md](docs/telegram-account.md)
- Where to run it: [docs/hosting.md](docs/hosting.md)

## Commands

| Command                        | What it does                                                             |
| ------------------------------ | ------------------------------------------------------------------------ |
| `pnpm run login`               | Log in to your Telegram account once                                     |
| `pnpm run collect`             | Read new posts and extract events                                        |
| `pnpm run list`                | Events for today; also `--tomorrow`, `--weekend`, `--week`, `YYYY-MM-DD` |
| `pnpm cli compare --model <m>` | Re-run extraction on recent posts with another model, without saving     |
| `pnpm cli config`              | Show the loaded configuration (secrets hidden)                           |
| `pnpm start`                   | Run the bot and collect new posts every `COLLECT_INTERVAL_HOURS`         |

## The bot

1. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and put its token in
   `BOT_TOKEN` in `.env`.
2. Run `pnpm start` and send the bot any message. It replies with your Telegram id; put it in
   `ALLOWED_USER_IDS` (comma-separated for several people) and restart. The bot answers only
   these users, and only in private chats.
3. Commands:

| Command               | What it shows                                                 |
| --------------------- | ------------------------------------------------------------- |
| `/today`, `/tomorrow` | Events today or tomorrow                                      |
| `/weekend`            | Friday and Saturday                                           |
| `/week`               | The next 7 days                                               |
| `/date 20.12`         | Events on a date (`20.12`, `20.12.2026`, `2026-12-20`)        |
| `/collect`            | Read the channels now instead of waiting for the next run     |
| `/status`             | When channels were last read, the next run, errors and counts |

A plain date sent as a message works like `/date`. While `pnpm start` runs, channels are read
every `COLLECT_INTERVAL_HOURS` (3 by default). The time of the last run is kept in the database,
so a restart does not trigger an extra run, and a laptop that slept through a run catches up when
it wakes. If a run fails (for example the Telegram session was ended), the bot tells you and tries
again in 30 minutes.

## Development

```bash
pnpm typecheck
pnpm test
pnpm format
```

Code layout:

```
src/
  config.ts     # .env + channels.yaml
  cli.ts        # command-line entry point
  sources/      # where posts come from (Telegram via GramJS; add RSS etc. here)
  extract/      # free pre-filter, and post -> events with Claude
  collector.ts  # read new posts, filter, extract, store
  storage.ts    # SQLite: channels, posts, events and their sources
  events.ts     # duplicate detection, ordering, formatting
  scheduler.ts  # runs the collector every few hours, catches up after sleep
  bot/          # Telegram bot: commands, access check, message formatting
test/
docs/
```

## Privacy and security

- `.env`, `channels.yaml`, `data/` and the Telegram session file are git-ignored. The session
  file gives full access to your Telegram account: keep it private.
- The program only reads: it never posts, joins or leaves channels, and does not read your
  private chats.
- You can end its session at any time in Telegram: Settings → Devices.
