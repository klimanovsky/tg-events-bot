# Notes for Claude

- TypeScript, ESM, Node 22+. Run `npm run typecheck`, `npm test` and `npm run format:check` before pushing.
- Telegram channels are read with GramJS (package `telegram`) through the owner's user account, read-only.
  The bot side uses grammY. Never add code that sends messages from the user account.
- Keep running cost low: list commands must not call Claude; pre-filter posts before extraction;
  models come from `EXTRACT_MODEL` / `ASK_MODEL`.
- Secrets live only in `.env` and `data/` (git-ignored). Never commit them or print them.
- User-facing docs: README.md in English (the project may be open-sourced), docs/README.ru.md in Russian.
