# Where to run it

The bot is one Node.js process with a local SQLite file, so it runs anywhere Node 22 runs.

| Option                                    | Cost              | Bot answers                 | Notes                                                    |
| ----------------------------------------- | ----------------- | --------------------------- | -------------------------------------------------------- |
| Your laptop                               | free              | only while the laptop is on | Missed hours are caught up on the next run. Start here.  |
| A small VPS (e.g. Hetzner Cloud)          | a few euros/month | always                      | The Telegram session file must live on the server.       |
| A free cloud VM (e.g. Oracle Always Free) | free              | always                      | Same as a VPS; free-tier terms change, check them first. |

Because the program reads Telegram through your account, a server would hold your account's
session file. Keeping it on your own laptop is the safer default.

Moving to a server later: copy the project folder with `.env`, `channels.yaml` and `data/`, then
run `pnpm start` under a process manager (systemd, pm2). Autostart on macOS (launchd) is planned
for stage 4.
