import { db } from './store.js';

const ZONE = 'Asia/Kolkata';
const OFFSET = '+05:30';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_FIRST_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T/;
const ZONED_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-](\d{2}):(\d{2}))$/;
const NAIVE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/;

const calendarFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const clockFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const minuteFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const now = () => new Date(db().meta.now);

const isValidCalendarDate = (year, month, day) => {
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
};

const isValidClockTime = (hour, minute, second = 0) =>
  hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59;

const parseNaive = (text) => {
  const withTime = text.includes('T') || text.includes(' ') ? text.replace(' ', 'T') : `${text}T00:00:00`;
  const padded = /T\d{2}:\d{2}$/.test(withTime) ? `${withTime}:00` : withTime;
  return new Date(`${padded}${OFFSET}`);
};

export function parseInstant(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  if (text === '') {
    return null;
  }

  const naive = NAIVE.exec(text);
  if (naive !== null) {
    const [, year, month, day, hour, minute, second] = naive;
    if (!isValidCalendarDate(Number(year), Number(month), Number(day))) {
      return null;
    }
    if (hour !== undefined && !isValidClockTime(Number(hour), Number(minute), Number(second ?? 0))) {
      return null;
    }
    const instant = parseNaive(text);
    return Number.isNaN(instant.getTime()) ? null : instant;
  }

  const zoned = ZONED_DATETIME.exec(text);
  if (zoned === null) {
    return null;
  }
  const [, year, month, day, hour, minute, second, , , offsetHour, offsetMinute] = zoned;
  if (!isValidCalendarDate(Number(year), Number(month), Number(day))) {
    return null;
  }
  if (!isValidClockTime(Number(hour), Number(minute), Number(second ?? 0))) {
    return null;
  }
  if (offsetHour !== undefined && (Number(offsetHour) > 23 || Number(offsetMinute) > 59)) {
    return null;
  }

  const instant = new Date(text);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

export const calendarDate = (instant) => calendarFormat.format(instant);

export const istMinutes = (instant) => {
  const parts = Object.fromEntries(minuteFormat.formatToParts(instant).map((part) => [part.type, part.value]));
  return Number(parts.hour) * 60 + Number(parts.minute);
};

const CLOCK = /[T ]\d{2}:\d{2}/;

/**
 * A date and time, plus whether the caller actually gave a time of day.
 * "2026-12-28" has a date but no time, so it must never be read as midnight.
 */
export function parseDateTime(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const instant = parseInstant(value);
  if (instant === null) {
    return null;
  }
  return { instant, hasTime: CLOCK.test(value.trim()) };
}

const isValidIsoDate = (text) => {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? [];
  return year !== undefined && isValidCalendarDate(Number(year), Number(month), Number(day));
};

export function toIsoDate(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  if (ISO_DATE.test(text)) {
    return isValidIsoDate(text) ? text : null;
  }
  const parts = DAY_FIRST_DATE.exec(text);
  if (parts !== null) {
    const [, day, month, year] = parts.map(Number);
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  if (!ISO_DATETIME.test(text)) {
    return null;
  }
  const instant = parseInstant(text);
  return instant === null ? null : calendarDate(instant);
}

export function formatInIst(instant) {
  const parts = Object.fromEntries(
    clockFormat.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${OFFSET}`;
}

export const isUpcoming = (session) => session.status === 'scheduled' && parseInstant(session.start) > now();

export const byInstant = (left, right) => {
  const difference = parseInstant(left.start) - parseInstant(right.start);
  return difference !== 0 ? difference : left.session_id.localeCompare(right.session_id);
};
