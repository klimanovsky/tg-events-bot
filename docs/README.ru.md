# tg-events-bot — инструкция на русском

Бот читает Telegram-каналы, на которые вы подписаны, находит в них анонсы офлайн-мероприятий и
отвечает на вопросы вроде «что интересного сегодня?». Тель-Авив в ответах первым, другие города
после, онлайн-события пропускаются.

## Что понадобится

- Node.js 22 или новее (`node --version`) и pnpm (`brew install pnpm` или `npm i -g pnpm`)
- `api_id` и `api_hash` с <https://my.telegram.org> (раздел API development tools)
- Ключ Claude API из [Claude Console](https://platform.claude.com); оплачивается отдельно от подписки claude.ai
- Токен бота от [@BotFather](https://t.me/BotFather) и ваш Telegram id от [@userinfobot](https://t.me/userinfobot) (этап 2)

## Установка

```bash
cd ~/Projects/tg-events-bot
git pull
pnpm install
cp .env.example .env               # заполнить
cp channels.example.yaml channels.yaml
pnpm cli config                # проверить, что подхватилось (секреты скрыты)
```

`.env`, `channels.yaml` и папка `data/` в git не попадают.

## Каналы

Либо список в `channels.yaml` (`@имя`, ссылка `t.me/...`, ссылка-приглашение `t.me/+...` или
числовой id), либо папка в Telegram: создайте папку, например «Афиша», положите в неё каналы и
укажите `TG_FOLDER=Афиша` в `.env`. Можно и то и другое.

## Доступ к аккаунту

Программа заходит в ваш аккаунт как ещё одно устройство и только читает каналы. Подробно:
[telegram-account.md](telegram-account.md). Отключить её можно в Telegram: Настройки → Устройства.

## Первый запуск (этап 1)

1. Заполните в `.env`:
   - `TG_API_ID` и `TG_API_HASH` с <https://my.telegram.org> → API development tools;
   - `TG_FOLDER=Афиша` (имя папки в Telegram, с каналами);
   - `ANTHROPIC_API_KEY` из [Claude Console](https://platform.claude.com).
2. Войдите в Telegram: `pnpm run login`. Программа спросит номер телефона, код из Telegram и,
   если включена, пароль двухэтапной проверки. Сессия сохранится в `data/telegram.session`.
3. Соберите события: `pnpm run collect`. В первый раз читается по 30 последних постов из каждого
   канала. В конце выводится сводка: сколько постов отсеял бесплатный фильтр, сколько ушло в Claude,
   сколько найдено событий и сколько токенов потрачено.
4. Посмотрите результат: `pnpm run list` (сегодня), `pnpm run list --tomorrow`,
   `pnpm run list --weekend` (пятница и суббота), `pnpm run list --week`, `pnpm run list 2026-12-20`.
5. Сравнить модели: `pnpm cli compare --model claude-sonnet-5-5` повторно разбирает последние
   16 постов другой моделью и печатает результат, ничего не сохраняя. Если качество Haiku устраивает,
   оставляем её: это самый дешёвый вариант.

Повторный `pnpm run collect` читает только новые посты. Если Claude временно недоступен, посты
останутся в очереди и будут обработаны при следующем запуске.
