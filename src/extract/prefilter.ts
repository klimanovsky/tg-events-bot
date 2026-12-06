/**
 * Free pre-filter: decides whether a post is worth sending to Claude.
 * It errs on the side of letting posts through; it only drops posts with
 * no sign of a date, time, price or registration.
 */

const MONTHS = [
  // Russian (stems cover cases: января, январе ...)
  'январ',
  'феврал',
  'март',
  'апрел',
  'мая',
  'мае',
  'июн',
  'июл',
  'август',
  'сентябр',
  'октябр',
  'ноябр',
  'декабр',
  // English full names (abbreviations are matched by EN_MONTH_ABBR)
  'january',
  'february',
  'march',
  'april',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  // Hebrew
  'ינואר',
  'פברואר',
  'מרץ',
  'אפריל',
  'מאי',
  'יוני',
  'יולי',
  'אוגוסט',
  'ספטמבר',
  'אוקטובר',
  'נובמבר',
  'דצמבר',
];

const DAY_WORDS = [
  'сегодня',
  'завтра',
  'послезавтра',
  'понедельник',
  'вторник',
  'сред',
  'четверг',
  'пятниц',
  'суббот',
  'воскресень',
  'выходн',
  'today',
  'tonight',
  'tomorrow',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'weekend',
  'היום',
  'מחר',
  'ראשון',
  'שני',
  'שלישי',
  'רביעי',
  'חמישי',
  'שישי',
  'שבת',
];

const EVENT_WORDS = [
  'вход',
  'билет',
  'регистрац',
  'записат',
  'запись',
  'начало',
  'сбор',
  'ticket',
  'registration',
  'register',
  'rsvp',
  'entrance',
  'כרטיס',
  'הרשמה',
  'כניסה',
  '₪',
  'шек',
  'nis',
];

const EN_MONTH_ABBR = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\b/;

const NUMERIC_PATTERNS = [
  EN_MONTH_ABBR,
  /\b\d{1,2}[./]\d{1,2}\b/, // 12.12, 5/1
  /\b\d{1,2}:\d{2}\b/, // 19:30
  /\b\d{1,2}[-–]\d{1,2}\s*[a-zа-яё]/i, // 12-14 декабря
];

const MIN_LENGTH = 40;

export function looksLikeAnnouncement(text: string): boolean {
  if (text.trim().length < MIN_LENGTH) return false;
  const lower = text.toLowerCase();
  if (NUMERIC_PATTERNS.some((re) => re.test(lower))) return true;
  const words = [...MONTHS, ...DAY_WORDS, ...EVENT_WORDS];
  return words.some((w) => lower.includes(w));
}
