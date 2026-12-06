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

> **Status:** early development. Stage 1 (reading channels and extracting events from the
> command line) is done; the bot arrives in stage 2. Русская инструкция:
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

## Requirements

- Node.js 22 or newer and [pnpm](https://pnpm.io) (`brew install pnpm` or `npm i -g pnpm`)
- A Telegram account subscribed to the channels you want to read
- A Claude API key from the [Claude Console](https://platform.claude.com) (billed separately from
  a claude.ai subscription)
- A bot token from [@BotFather](https://t.me/BotFather) (stage 2)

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
| `pnpm start`                   | Run the bot and the scheduled collector (stage 2)                        |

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
  bot/          # bot commands                                                       [stage 2]
test/
docs/
```

## Privacy and security

- `.env`, `channels.yaml`, `data/` and the Telegram session file are git-ignored. The session
  file gives full access to your Telegram account: keep it private.
- The program only reads: it never posts, joins or leaves channels, and does not read your
  private chats.
- You can end its session at any time in Telegram: Settings → Devices.
