# Notes for Claude

- TypeScript, ESM, Node 22+, pnpm (not npm). Run `pnpm typecheck`, `pnpm test` and `pnpm format:check` before pushing.
  `login` and `list` clash with built-in pnpm commands: use `pnpm run login` / `pnpm run list`.
- Telegram channels are read with GramJS (package `telegram`) through the owner's user account, read-only.
  The bot side uses grammY. Never add code that sends messages from the user account.
- Keep running cost low: list commands must not call Claude; pre-filter posts before extraction;
  models come from `EXTRACT_MODEL` / `ASK_MODEL`.
- Secrets live only in `.env` and `data/` (git-ignored). Never commit them or print them.
- User-facing docs: README.md in English (the project may be open-sourced), docs/README.ru.md in Russian.
