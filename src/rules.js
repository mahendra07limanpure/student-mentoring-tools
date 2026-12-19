import { db } from './store.js';
import { calendarDate, formatInIst, istMinutes, now, parseDateTime, parseInstant } from './time.js';
import { invalidRequest, needsClarification } from './errors.js';

// Every rule that decides whether a session may be moved lives here, so the
// tool, the tests and the README cannot drift apart.

const HOUR_MS = 60 * 60 * 1000;
const NOTICE_MS = 12 * HOUR_MS;
const MAX_RESCHEDULES_PER_MONTH = 3;
const WINTER_BREAK_START = '2026-12-30';
const WINTER_BREAK_END = '2027-01-03';
const DAY_OPENS_MINUTES = 7 * 60;
const DAY_CLOSES_MINUTES = 21 * 60;
const DEFAULT_DURATION_MIN = 45;

const ESCALATE = ' Nothing has been changed. Do not offer another time yourself: offer to raise it with the coach using escalate_to_coach.';

const refuse = (message) => invalidRequest(`${message}${ESCALATE}`);

const isScheduled = (session) => session.status === 'scheduled';

const durationOf = (session) =>
  Number.isFinite(session.duration_min) ? session.duration_min : DEFAULT_DURATION_MIN;

/** A session's [start, end) as instants, or null when its start cannot be read. */
export const spanOf = (session) => {
  const start = parseInstant(session.start);
  return start === null ? null : { start, end: new Date(start.getTime() + durationOf(session) * 60000) };
};

export const overlaps = (left, right) => left.start < right.end && right.start < left.end;

/** 12 hours or more of notice. Exactly 12 hours counts as enough. */
export const hasNotice = (from, at) => from.getTime() - at.getTime() >= NOTICE_MS;

const studentOf = (studentId) => db().students.find((row) => row.student_id === studentId);

const reschedulesThisMonth = (studentId) => {
  const month = calendarDate(now()).slice(0, 7);
  return db().actions.filter(
    (action) =>
      action.action === 'reschedule_session' &&
      action.student_id === studentId &&
      typeof action.at === 'string' &&
      calendarDate(new Date(action.at)).slice(0, 7) === month,
  ).length;
};

const scheduledSpans = (session, other) => {
  if (other === session || !isScheduled(other)) {
    return null;
  }
  const span = spanOf(other);
  return span === null ? null : { ...span, session: other };
};

/**
 * Applies every reschedule rule to one request and returns the new start instant.
 * Permissions are checked by the caller before this runs. Nothing is mutated here.
 */
export function assertReschedulable({ session, newDatetime }) {
  const at = now();
  const student = studentOf(session.student_id);

  if (student === undefined || student.status !== 'active') {
    throw refuse(
      `Student ${session.student_id} is ${student === undefined ? 'not on the programme' : student.status}, so their sessions cannot be moved.`,
    );
  }
  if (!isScheduled(session)) {
    throw refuse(
      `Session ${session.session_id} is ${session.status}, so it cannot be moved; only sessions that are still scheduled can be rescheduled.`,
    );
  }

  const current = spanOf(session);
  if (current === null) {
    throw invalidRequest(`Session ${session.session_id} has a start time that cannot be read, so it cannot be moved.`);
  }
  if (current.start <= at) {
    throw refuse(
      `Session ${session.session_id} already started at ${formatInIst(current.start)}, so it cannot be moved.`,
    );
  }
  if (!hasNotice(current.start, at)) {
    throw refuse(
      `Session ${session.session_id} starts at ${formatInIst(current.start)}, less than 12 hours from now, so it can no longer be moved. A session needs at least 12 hours' notice.`,
    );
  }

  const parsed = parseDateTime(newDatetime);
  if (parsed === null) {
    throw invalidRequest(
      `"new_datetime" must be a date and time such as "2026-12-28T17:30:00+05:30". Received "${newDatetime}".`,
    );
  }
  if (!parsed.hasTime) {
    throw needsClarification(
      `"new_datetime" is a date with no time of day ("${newDatetime}"). Ask the user for the exact start time, in India time, before trying again.`,
    );
  }

  const start = parsed.instant;
  if (!hasNotice(start, at)) {
    throw refuse(
      `The new time ${formatInIst(start)} is less than 12 hours from the current date and time (${formatInIst(at)}). A session can only be moved to a time at least 12 hours ahead.`,
    );
  }

  const day = calendarDate(start);
  if (day >= WINTER_BREAK_START && day <= WINTER_BREAK_END) {
    throw refuse(
      `The new time falls on ${day}, inside the winter break from 30 December to 3 January, when there are no sessions.`,
    );
  }

  const numberOfReschedules = reschedulesThisMonth(session.student_id);
  if (numberOfReschedules >= MAX_RESCHEDULES_PER_MONTH) {
    throw refuse(
      `Student ${session.student_id} has already rescheduled ${numberOfReschedules} sessions this calendar month, and the limit is ${MAX_RESCHEDULES_PER_MONTH}.`,
    );
  }

  if (start.getTime() === current.start.getTime()) {
    throw refuse(
      `The new time is the same as the session's current time (${formatInIst(current.start)}), so there is nothing to change.`,
    );
  }

  const requested = { start, end: new Date(start.getTime() + durationOf(session) * 60000) };

  const studentClash = db()
    .sessions.filter((other) => other.student_id === session.student_id)
    .map((other) => scheduledSpans(session, other))
    .some((span) => span !== null && overlaps(requested, span));
  if (studentClash) {
    throw refuse('The student already has a session at that time. Tell the user about the clash.');
  }

  const mentorClash = db()
    .sessions.filter((other) => other.mentor_id !== undefined && other.mentor_id === session.mentor_id)
    .map((other) => scheduledSpans(session, other))
    .some((span) => span !== null && overlaps(requested, span));
  if (mentorClash) {
    throw refuse('The mentor is not available at that time. Tell the user about the clash.');
  }

  const opens = istMinutes(start);
  const closes = opens + durationOf(session);
  if (opens < DAY_OPENS_MINUTES || closes > DAY_CLOSES_MINUTES) {
    throw needsClarification(
      `The new time ${formatInIst(start)} is outside the 07:00 to 21:00 window that sessions are scheduled in (India time), which usually means a mistaken AM/PM. Confirm the exact start time with the user before rescheduling.`,
    );
  }

  return { start };
}
