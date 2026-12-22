import type { BotConfig, Context } from 'grammy';
import { describe, expect, it } from 'vitest';
import { createBot, type Collector } from '../src/bot/bot.js';
import { loadConfig } from '../src/config.js';
import type { RunResult } from '../src/scheduler.js';
import { Store } from '../src/storage.js';
import { event, post } from './fixtures.js';

const OWNER = 42;
const STRANGER = 7;

const botInfo = {
  id: 1,
  is_bot: true,
  first_name: 'Events',
  username: 'events_test_bot',
} as unknown as NonNullable<BotConfig<Context>['botInfo']>;

interface Call {
  method: string;
  payload: Record<string, unknown>;
}

function setup(collector: Partial<Collector> = {}) {
  const config = loadConfig({
    CHANNELS_FILE: '/nonexistent.yaml',
    BOT_TOKEN: '123:test',
    ALLOWED_USER_IDS: String(OWNER),
  });
  const store = new Store(':memory:');
  const fullCollector: Collector = {
    running: false,
    lastError: undefined,
    lastSuccessAt: () => undefined,
    nextRunAt: () => new Date(0),
    runNow: async (): Promise<RunResult> => ({ ok: false, error: 'not used' }),
    ...collector,
  };
  const bot = createBot({
    config,
    store,
    collector: fullCollector,
    now: () => new Date('2026-12-10T09:00:00Z'), // Thursday
    botConfig: { botInfo },
  });
  const calls: Call[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return { ok: true, result: true } as never;
  });
  let updateId = 0;
  const send = (text: string, from = OWNER, chatType: 'private' | 'group' = 'private') => {
    const command = text.match(/^\/\w+/)?.[0];
    return bot.handleUpdate({
      update_id: ++updateId,
      message: {
        message_id: updateId,
        date: 0,
        chat:
          chatType === 'private'
            ? { id: from, type: 'private', first_name: 'U' }
            : { id: -100, type: 'group', title: 'G' },
        from: { id: from, is_bot: false, first_name: 'U' },
        text,
        entities: command ? [{ type: 'bot_command', offset: 0, length: command.length }] : [],
      },
    });
  };
  const texts = () => calls.map((c) => String(c.payload.text));
  return { store, calls, send, texts };
}

describe('bot', () => {
  it('lists events for the owner, in HTML, without link previews', async () => {
    const { store, send, calls } = setup();
    store.upsertChannel({ key: '100', title: 'Афиша ТА', username: 'afisha_ta' });
    store.saveEvent(event({ startDate: '2026-12-12', title: 'Джаз <live>' }), post());

    await send('/weekend');
    expect(calls).toHaveLength(1);
    const { payload } = calls[0]!;
    expect(payload.parse_mode).toBe('HTML');
    expect(payload.link_preview_options).toEqual({ is_disabled: true });
    expect(payload.text).toContain('<b>Джаз &lt;live&gt;</b>');
    expect(payload.text).toContain('Суббота, 12 декабря');
    expect(payload.text).toContain('<a href="https://t.me/afisha_ta/1">Афиша ТА</a>');
  });

  it('says so when there is nothing', async () => {
    const { send, texts } = setup();
    await send('/today');
    expect(texts()).toEqual(['Сегодня ничего не нашёл.']);
  });

  it('understands /date and a plain date', async () => {
    const { store, send, texts } = setup();
    store.saveEvent(event({ startDate: '2026-12-20', title: 'Лекция' }), post());
    await send('/date 20.12');
    await send('20.12');
    await send('/date 31.02');
    expect(texts()[0]).toContain('Лекция');
    expect(texts()[1]).toContain('Лекция');
    expect(texts()[2]).toContain('Не понял дату');
  });

  it('tells strangers their id and shows them nothing', async () => {
    const { store, send, texts } = setup();
    store.saveEvent(event({ startDate: '2026-12-10' }), post());
    await send('/today', STRANGER);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain(`Ваш Telegram id: ${STRANGER}`);
    expect(texts()[0]).not.toContain('концерт');
  });

  it('ignores group chats, even from the owner', async () => {
    const { send, calls } = setup();
    await send('/today', OWNER, 'group');
    expect(calls).toHaveLength(0);
  });

  it('runs a collection on /collect and reports the result', async () => {
    const { send, texts } = setup({
      runNow: async () => ({
        ok: true,
        summary: {
          channels: 3,
          newPosts: 10,
          skippedAsOld: 0,
          skippedByFilter: 6,
          sentToClaude: 4,
          failed: 0,
          eventsCreated: 2,
          eventsMerged: 1,
          inputTokens: 0,
          outputTokens: 0,
        },
      }),
    });
    await send('/collect');
    await new Promise((r) => setTimeout(r, 0));
    expect(texts()[0]).toContain('Проверяю каналы');
    expect(texts()[1]).toContain('Событий: 2 новых, 1 уже были');
  });

  it('shows the status', async () => {
    const { send, texts } = setup({
      lastSuccessAt: () => new Date('2026-12-10T06:00:00Z'),
      nextRunAt: () => new Date('2026-12-10T09:00:00Z'),
      lastError: 'Claude API key is missing or invalid',
    });
    await send('/status');
    expect(texts()[0]).toContain('Последняя проверка каналов: 10.12 08:00');
    expect(texts()[0]).toContain('Следующая: сейчас');
    expect(texts()[0]).toContain('Последняя ошибка: Claude API key');
  });
});
