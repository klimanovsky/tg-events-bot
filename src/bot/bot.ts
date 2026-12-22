/**
 * The Telegram bot (grammY, bot token). It answers only the users in ALLOWED_USER_IDS,
 * in private chats. List commands read the local database and never call Claude.
 */
import { Bot, type BotConfig, type Context } from 'grammy';
import type { CollectSummary } from '../collector.js';
import type { Config } from '../config.js';
import { addDays, formatShortDateTime, listRange, parseUserDate, todayIn } from '../dates.js';
import { eventsByDay } from '../events.js';
import type { RunResult } from '../scheduler.js';
import type { Store } from '../storage.js';
import { renderDays } from './format.js';

/** What the bot needs from the collection scheduler. */
export interface Collector {
  readonly running: boolean;
  readonly lastError: string | undefined;
  lastSuccessAt(): Date | undefined;
  nextRunAt(): Date;
  runNow(): Promise<RunResult>;
}

export interface BotDeps {
  config: Config;
  store: Store;
  collector: Collector;
  now?: () => Date;
  log?: (message: string) => void;
  /** grammY options; tests pass botInfo here so no network call is made. */
  botConfig?: BotConfig<Context>;
}

export const COMMANDS = [
  { command: 'today', description: 'События сегодня' },
  { command: 'tomorrow', description: 'События завтра' },
  { command: 'weekend', description: 'Выходные (пятница и суббота)' },
  { command: 'week', description: 'Ближайшие 7 дней' },
  { command: 'date', description: 'События в дату: /date 20.12' },
  { command: 'collect', description: 'Проверить каналы сейчас' },
  { command: 'status', description: 'Когда проверялись каналы' },
  { command: 'help', description: 'Что умеет бот' },
] as const;

const HELP = [
  'Я собираю анонсы мероприятий из ваших Telegram-каналов.',
  '',
  ...COMMANDS.map((c) => `/${c.command} — ${c.description}`),
  '',
  'Можно просто прислать дату: 20.12 или 2026-12-20.',
].join('\n');

const NOT_ALLOWED = (id: number) =>
  `Это личный бот. Ваш Telegram id: ${id}. ` +
  'Если это ваш бот, добавьте id в ALLOWED_USER_IDS в .env и перезапустите его.';

export function formatCollectSummary(s: CollectSummary): string {
  return [
    `Каналов: ${s.channels}, новых постов: ${s.newPosts}` +
      (s.skippedAsOld ? `, пропущено старых: ${s.skippedAsOld}` : ''),
    `Отсеяно бесплатным фильтром: ${s.skippedByFilter}, отправлено в Claude: ${s.sentToClaude}` +
      (s.failed ? `, с ошибкой: ${s.failed} (повторю в следующий раз)` : ''),
    `Событий: ${s.eventsCreated} новых, ${s.eventsMerged} уже были`,
  ].join('\n');
}

export function createBot({
  config,
  store,
  collector,
  now = () => new Date(),
  log = () => {},
  botConfig,
}: BotDeps): Bot {
  const token = config.bot.token ?? '';
  const bot = new Bot(token, botConfig);
  const allowed = new Set(config.bot.allowedUserIds);
  const today = () => todayIn(config.timezone, now());
  const time = (d: Date) => formatShortDateTime(d, config.timezone);

  // Access: private chats with allowed users only. Groups and channels are ignored.
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type !== 'private' || !ctx.from) return;
    if (allowed.has(ctx.from.id)) return next();
    log(`Ignored a message from Telegram user ${ctx.from.id} (not in ALLOWED_USER_IDS)`);
    if (ctx.message) await ctx.reply(NOT_ALLOWED(ctx.from.id));
  });

  const sendList = async (ctx: Context, from: string, to: string, emptyText: string) => {
    const days = eventsByDay((d) => store.eventsBetween(d), from, to, config.primaryCities);
    for (const text of renderDays(days, today(), emptyText)) {
      await ctx.reply(text, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
    }
  };

  const listCommand = (option: string, emptyText: string) => async (ctx: Context) => {
    const { from, to } = listRange([option], today());
    await sendList(ctx, from, to, emptyText);
  };

  const sendDate = async (ctx: Context, text: string) => {
    const date = parseUserDate(text, today());
    if (!date) {
      await ctx.reply('Не понял дату. Примеры: /date 20.12, /date 20.12.2026, /date 2026-12-20');
      return;
    }
    await sendList(ctx, date, date, `На ${date.split('-').reverse().join('.')} ничего не нашёл.`);
  };

  bot.command(['start', 'help'], (ctx) => ctx.reply(HELP));
  bot.command('today', listCommand('--today', 'Сегодня ничего не нашёл.'));
  bot.command('tomorrow', listCommand('--tomorrow', 'Завтра ничего не нашёл.'));
  bot.command('weekend', listCommand('--weekend', 'На выходные ничего не нашёл.'));
  bot.command('week', listCommand('--week', 'На ближайшую неделю ничего не нашёл.'));
  bot.command('date', async (ctx) => {
    if (!ctx.match.trim()) {
      await ctx.reply('Напишите дату после команды: /date 20.12');
      return;
    }
    await sendDate(ctx, ctx.match);
  });

  bot.command('collect', async (ctx) => {
    const chatId = ctx.chat.id;
    await ctx.reply(
      collector.running
        ? 'Каналы уже проверяются, пришлю итог, когда закончу.'
        : 'Проверяю каналы, это может занять пару минут.',
    );
    // Not awaited: grammY handles updates one by one, and other commands should still work.
    void collector.runNow().then(async (result) => {
      const text = result.ok
        ? `Готово.\n${formatCollectSummary(result.summary)}`
        : `Не получилось: ${result.error}`;
      try {
        await bot.api.sendMessage(chatId, text);
      } catch (err) {
        log(`Could not send the collection result: ${(err as Error).message}`);
      }
    });
  });

  bot.command('status', async (ctx) => {
    const s = store.stats();
    const last = collector.lastSuccessAt();
    const next = collector.nextRunAt();
    const upcoming = store.eventsBetween(today(), addDays(today(), 6)).length;
    const lines = [
      `Последняя проверка каналов: ${last ? time(last) : 'ещё не было'}`,
      collector.running
        ? 'Сейчас идёт проверка.'
        : `Следующая: ${next.getTime() <= now().getTime() ? 'сейчас' : time(next)}`,
    ];
    if (collector.lastError) lines.push(`Последняя ошибка: ${collector.lastError}`);
    lines.push(
      '',
      `Каналов: ${s.channels}, постов: ${s.posts}, в очереди: ${s.pending}`,
      `Событий всего: ${s.events}, на ближайшие 7 дней: ${upcoming}`,
    );
    await ctx.reply(lines.join('\n'));
  });

  // A plain message: a date, or a hint.
  bot.on('message:text', async (ctx) => {
    if (parseUserDate(ctx.message.text, today())) {
      await sendDate(ctx, ctx.message.text);
      return;
    }
    await ctx.reply(
      `Пока я понимаю только команды и даты. Вопросы своими словами появятся позже.\n\n${HELP}`,
    );
  });

  bot.catch((err) => {
    log(`Bot error while handling update ${err.ctx.update.update_id}: ${err.message}`);
  });

  return bot;
}

/** Send a message from the bot to every allowed user (e.g. to report a failed collection). */
export async function notifyOwners(bot: Bot, config: Config, text: string): Promise<void> {
  for (const id of config.bot.allowedUserIds) {
    await bot.api.sendMessage(id, text);
  }
}
