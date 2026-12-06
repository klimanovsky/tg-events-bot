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
