import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadChannels, loadConfig, requireValue } from '../src/config.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'tg-events-'));

describe('loadConfig', () => {
  it('uses defaults when nothing is set', () => {
    const c = loadConfig({ CHANNELS_FILE: join(tmp(), 'missing.yaml') });
    expect(c.claude.extractModel).toBe('claude-haiku-5-5');
    expect(c.claude.askModel).toBe('claude-sonnet-5-5');
    expect(c.collectIntervalHours).toBe(3);
    expect(c.timezone).toBe('Asia/Jerusalem');
    expect(c.primaryCities).toContain('Тель-Авив');
    expect(c.bot.allowedUserIds).toEqual([]);
    expect(c.channels).toEqual([]);
    expect(c.telegram.folder).toBeUndefined();
  });

  it('parses numbers and lists', () => {
    const c = loadConfig({
      CHANNELS_FILE: join(tmp(), 'missing.yaml'),
      TG_API_ID: '12345',
      ALLOWED_USER_IDS: '111, 222',
      COLLECT_INTERVAL_HOURS: '1.5',
      PRIMARY_CITIES: 'Haifa, Хайфа',
      TG_FOLDER: '  Афиша ',
    });
    expect(c.telegram.apiId).toBe(12345);
    expect(c.bot.allowedUserIds).toEqual([111, 222]);
    expect(c.collectIntervalHours).toBe(1.5);
    expect(c.primaryCities).toEqual(['Haifa', 'Хайфа']);
    expect(c.telegram.folder).toBe('Афиша');
  });

  it('treats empty values as not set', () => {
    const c = loadConfig({ CHANNELS_FILE: join(tmp(), 'x.yaml'), BOT_TOKEN: '', TG_API_ID: '' });
    expect(c.bot.token).toBeUndefined();
    expect(c.telegram.apiId).toBeUndefined();
  });

  it('rejects bad numbers', () => {
    expect(() => loadConfig({ TG_API_ID: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ ALLOWED_USER_IDS: '1,two' })).toThrow(ConfigError);
    expect(() => loadConfig({ COLLECT_INTERVAL_HOURS: '-1' })).toThrow(ConfigError);
  });
});

describe('loadChannels', () => {
  it('reads usernames, invite links and numeric ids', () => {
    const file = join(tmp(), 'channels.yaml');
    writeFileSync(
      file,
      [
        'channels:',
        "  - ref: '@events_tlv'",
        "  - ref: 'https://t.me/+AbCdEf'",
        '    title: Private one',
        '  - ref: -1001234567890',
      ].join('\n'),
    );
    expect(loadChannels(file)).toEqual([
      { ref: '@events_tlv' },
      { ref: 'https://t.me/+AbCdEf', title: 'Private one' },
      { ref: '-1001234567890' },
    ]);
  });

  it('returns an empty list for a missing file', () => {
    expect(loadChannels(join(tmp(), 'nope.yaml'))).toEqual([]);
  });

  it('rejects an invalid file', () => {
    const file = join(tmp(), 'channels.yaml');
    writeFileSync(file, 'channels:\n  - title: no ref\n');
    expect(() => loadChannels(file)).toThrow(ConfigError);
  });
});

describe('requireValue', () => {
  it('names the missing variable', () => {
    expect(() => requireValue(undefined, 'BOT_TOKEN')).toThrow(/BOT_TOKEN/);
    expect(requireValue('x', 'BOT_TOKEN')).toBe('x');
  });
});
