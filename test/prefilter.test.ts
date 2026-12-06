import { describe, expect, it } from 'vitest';
import { looksLikeAnnouncement } from '../src/extract/prefilter.js';

describe('looksLikeAnnouncement', () => {
  it.each([
    'Концерт в субботу, начало в 20:00. Приходите все, будет очень интересно!',
    'Лекция об искусстве 14.12 в галерее на Дизенгоф, вход свободный, ждём вас',
    'Выставка открыта до 20 января в музее Тель-Авива, приходите посмотреть',
    'Jazz night this Friday at the port, tickets on the website, see you there',
    'Workshop on Dec 18, bring your own laptop and a good mood, limited places',
    'הופעה ביום חמישי בתל אביב, כרטיסים בקישור, מחכים לכם בהופעה הזאת',
  ])('lets through: %s', (text) => {
    expect(looksLikeAnnouncement(text)).toBe(true);
  });

  it.each([
    'Доброе утро!',
    'Друзья, спасибо всем, кто был с нами вчера, это было прекрасно и душевно',
    'Подписывайтесь на наш второй канал о кулинарии и рецептах с фото',
    'A new market report about the economy is out, read it on our blog page',
  ])('skips: %s', (text) => {
    expect(looksLikeAnnouncement(text)).toBe(false);
  });
});
