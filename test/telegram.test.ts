import { describe, expect, it } from 'vitest';
import { parseChannelRef, postUrl } from '../src/sources/telegram.js';

describe('parseChannelRef', () => {
  it.each([
    ['@events_tlv', { kind: 'username', username: 'events_tlv' }],
    ['events_tlv', { kind: 'username', username: 'events_tlv' }],
    ['https://t.me/events_tlv', { kind: 'username', username: 'events_tlv' }],
    ['https://t.me/s/events_tlv', { kind: 'username', username: 'events_tlv' }],
    ['https://t.me/+AbCd-Ef_1', { kind: 'invite', hash: 'AbCd-Ef_1' }],
    ['https://t.me/joinchat/AbCdEf', { kind: 'invite', hash: 'AbCdEf' }],
    ['-1001234567890', { kind: 'id', id: '-1001234567890' }],
  ])('%s', (ref, expected) => {
    expect(parseChannelRef(ref)).toEqual(expected);
  });

  it('rejects garbage', () => {
    expect(() => parseChannelRef('hello world')).toThrow();
  });
});

describe('postUrl', () => {
  it('uses the username for public channels and t.me/c for private ones', () => {
    expect(postUrl({ key: '1', title: 'A', username: 'events' }, 5)).toBe('https://t.me/events/5');
    expect(postUrl({ key: '123456', title: 'B' }, 5)).toBe('https://t.me/c/123456/5');
  });
});
