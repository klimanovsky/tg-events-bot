import type { ExtractedEvent, Post } from '../src/types.js';

export function post(over: Partial<Post> = {}): Post {
  return {
    channelKey: '100',
    channelTitle: 'Афиша ТА',
    msgId: 1,
    date: new Date('2026-12-06T10:00:00Z'),
    text: 'Концерт джаза в субботу 12.12 в 20:00, вход 80 ₪, Тель-Авив, Barby',
    url: 'https://t.me/afisha_ta/1',
    links: [],
    ...over,
  };
}

export function event(over: Partial<ExtractedEvent> = {}): ExtractedEvent {
  return {
    title: 'Джазовый концерт',
    summary: null,
    category: 'концерт',
    startDate: '2026-12-12',
    endDate: null,
    startTime: '20:00',
    endTime: null,
    venue: 'Barby',
    address: null,
    city: 'Тель-Авив',
    isOnline: false,
    price: '80 ₪',
    registration: null,
    website: null,
    ...over,
  };
}
