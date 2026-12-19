import { z } from 'zod';
import { defineTool } from './registry.js';
import { db } from '../store.js';
import { normalizeId, requireStudent, resolveCaller } from '../identity.js';
import { requireActFor } from '../authorize.js';
import { toProgressEntry, toRoadmap, toSession, toStudentSummary } from '../projections.js';
import { byInstant, isUpcoming, toIsoDate } from '../time.js';
import { roadmapWarnings } from '../warnings.js';
import { invalidRequest, notFound } from '../errors.js';
import { studentIdSchema } from '../schemas.js';

const byStudentId = (a, b) => a.student_id.localeCompare(b.student_id);

const inRange = (date, from, to) => {
  if (date === null) {
    return from === null && to === null;
  }
  return (from === null || date >= from) && (to === null || date <= to);
};

const comparedByDate = (left, right) => {
  const order = (left.date ?? '').localeCompare(right.date ?? '');
  return order !== 0 ? order : left.entry.log_id.localeCompare(right.entry.log_id);
};


const matchesName = (student, name) => {
  if (name === undefined) {
    return true;
  }
  const wanted = name.trim().toLowerCase();
  return wanted === '' || student.name.trim().toLowerCase().includes(wanted);
};

defineTool({
  name: 'list_students',
  description:
    'List the students the caller is allowed to act for, with their grade, status and coach. ' +
    'Use it to find a student_id before calling any other tool, or to answer "which student are we talking about" for a parent with more than one child. ' +
    'A teen caller only ever gets themself. The optional "name" is a case-insensitive part of a student name; ' +
    'if several students match, several are returned, so ask the user which one they mean before acting. ' +
    'An empty list is a real answer: the caller has no matching student, and no other tool may be used for one.',
  argsSchema: z
    .object({
      name: z
        .string()
        .trim()
        .max(100)
        .optional()
        .describe('Optional part of the student name to filter by, e.g. "Aarav". Case-insensitive. Omit it to list every student the caller may act for.'),
    }),
  handler: ({ callerId, role, args }) => {
    const caller = resolveCaller({ callerId, role });
    const students = db()
      .students.filter((student) => caller.scope.includes(student.student_id))
      .filter((student) => matchesName(student, args.name))
      .map(toStudentSummary)
      .sort(byStudentId);
    return { students };
  },
});

const scopedStudent = ({ callerId, role, args }) => {
  const caller = resolveCaller({ callerId, role });
  const student = requireStudent(args.student_id);
  requireActFor(caller, student.student_id);
  return student;
};

defineTool({
  name: 'get_roadmap',
  description:
    "Read a student's roadmap: their goals and, under each goal, the milestones with a status (done, in_progress, not_started) and a due date. " +
    'Use it for questions like "what is on my roadmap", "what is left", "which milestone is in progress" or "what is due next". ' +
    'It returns the whole roadmap; filter the milestones yourself when the user asks about one goal. ' +
    'Only the student themself, one of their parents and their own coach may read it. ' +
    'When the progress log disagrees with a milestone, the response also carries a "warnings" array (absent when there is nothing to warn about): ' +
    'each warning names a milestone and the log entry that contradicts it. Report the disagreement to the user, do not pick a side. ' +
    '"not_found" means either the student id does not exist or that student has no roadmap on file: say that there is nothing on file, do not invent goals. ' +
    '"forbidden" means the caller is not allowed to see this student and nothing was returned.',
  argsSchema: z.object({ student_id: studentIdSchema() }),
  handler: (request) => {
    const student = scopedStudent(request);
    const roadmap = db().roadmaps.find((row) => normalizeId(row.student_id) === student.student_id);
    if (roadmap === undefined) {
      throw notFound(`There is no roadmap on file for student ${student.student_id}.`);
    }
    const entries = db()
      .progressLogs.filter((entry) => normalizeId(entry.student_id) === student.student_id)
      .map((entry) => ({ log_id: entry.log_id, date: toIsoDate(entry.date), text: entry.text }))
      .sort((left, right) => (left.date ?? '').localeCompare(right.date ?? ''));
    const warnings = roadmapWarnings(roadmap, entries);
    return { ...toRoadmap(roadmap, student.student_id), ...(warnings.length === 0 ? {} : { warnings }) };
  },
});

const uniqueById = (sessions) => {
  const seen = new Set();
  return sessions.filter((session) => (seen.has(session.session_id) ? false : seen.add(session.session_id)));
};

defineTool({
  name: 'list_sessions',
  description:
    "List a student's sessions with their mentor: mentor name, start time, length, status and the note shared with the family. " +
    'Use it for "when is my next session", "what sessions has my child had", "did we meet last week". ' +
    'status "upcoming" returns only sessions that are still scheduled and start after the current date and time; status "past" returns everything else, ' +
    'including completed sessions, cancelled sessions and sessions still marked scheduled whose start time has already passed. ' +
    'Leave status out to get the whole history. Results are sorted by start time, earliest first; the next session is simply the first of the upcoming list. ' +
    'status "completed" means the session happened and the mentor wrote a summary; status "unconfirmed" means its start time has passed and nobody has ' +
    'written the summary yet, so do not tell the user it definitely took place. ' +
    'Internal mentor notes are never included. "not_found" means the student id does not exist, "forbidden" means the caller may not see that student.',
  argsSchema: z
    .object({
      student_id: studentIdSchema(),
      status: z
        .enum(['upcoming', 'past'])
        .optional()
        .describe('Optional filter: "upcoming" for sessions that will still happen, "past" for everything else. Omit for the full history.'),
    }),
  handler: (request) => {
    const student = scopedStudent(request);
    const phases = { upcoming: isUpcoming, past: (session) => !isUpcoming(session) };
    const sessions = uniqueById(db().sessions.filter((session) => normalizeId(session.student_id) === student.student_id))
      .filter((session) => (request.args.status === undefined ? true : phases[request.args.status](session)))
      .sort(byInstant)
      .map(toSession);
    return { sessions };
  },
});

const readBound = (value, field) => {
  if (value === undefined) {
    return null;
  }
  const date = toIsoDate(value);
  if (date === null) {
    throw invalidRequest(`"${field}" must be a date like 2026-11-01, or a timestamp.`);
  }
  return date;
};

defineTool({
  name: 'get_progress',
  description:
    "Read a student's progress log entries: one line per dated entry written by the coach. " +
    'Use it for "how is my child doing", "what happened in November", "did they finish the task". ' +
    '"from" and "to" are inclusive calendar dates (YYYY-MM-DD) that limit the range; leave both out to get every entry, or pass just one to leave the other end open. ' +
    'Entries are sorted by date, earliest first, and returned as {log_id, student_id, date, text} with the date normalised to YYYY-MM-DD. ' +
    'An empty list means this student has no entries in that range; it does not mean the student is doing badly. ' +
    '"not_found" means the student id does not exist, "forbidden" means the caller may not see that student, ' +
    '"invalid_request" means a date could not be understood or "from" is later than "to".',
  argsSchema: z
    .object({
      student_id: studentIdSchema(),
      from: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .optional()
        .describe('First date to include, inclusive, as YYYY-MM-DD, e.g. "2026-11-01". Optional.'),
      to: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .optional()
        .describe('Last date to include, inclusive, as YYYY-MM-DD, e.g. "2026-12-21". Optional.'),
    }),
  handler: (request) => {
    const student = scopedStudent(request);
    const from = readBound(request.args.from, 'from');
    const to = readBound(request.args.to, 'to');
    if (from !== null && to !== null && from > to) {
      throw invalidRequest('"from" must not be later than "to".');
    }
    const entries = db()
      .progressLogs.filter((entry) => normalizeId(entry.student_id) === student.student_id)
      .map((entry) => ({ entry, date: toIsoDate(entry.date) }))
      .filter(({ date }) => inRange(date, from, to))
      .sort((left, right) => comparedByDate(left, right))
      .map(({ entry, date }) => toProgressEntry(entry, student.student_id, date ?? entry.date));
    return { entries };
  },
});
