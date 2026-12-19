import { z } from 'zod';
import { defineTool } from './registry.js';
import { db, logAction, nextSequence } from '../store.js';
import { requireStudent, resolveCaller } from '../identity.js';
import { requireActFor } from '../authorize.js';
import { notFound } from '../errors.js';
import { formatInIst } from '../time.js';
import { assertReschedulable } from '../rules.js';
import { studentIdSchema } from '../schemas.js';
import { toFeedback, toSession, toTask } from '../projections.js';

const findSession = (sessionId) => db().sessions.find((session) => session.session_id === sessionId);

defineTool({
  name: 'reschedule_session',
  description:
    'Move one existing session to a new date and time. This changes real data: the new time is what the family and the mentor will see afterwards. ' +
    'First agree the exact new date and time with the user in their own words, then call this tool once; never pick a time yourself and never shop for a time the rules will accept. ' +
    'new_datetime is an ISO date and time such as "2026-12-28T17:30:00+05:30"; a date and time without a zone is read as India time (Asia/Kolkata), ' +
    'and a date with no time of day is refused because it is not a real slot. ' +
    'The rules, all of which are enforced here: the session must still be scheduled, must not have started, and must be at least 12 hours away; ' +
    'the new time must be at least 12 hours ahead and between 07:00 and 21:00 India time; there are no sessions during the winter break (30 December to 3 January); ' +
    'a student may reschedule at most 3 sessions per calendar month; a paused or inactive student cannot be moved at all; ' +
    'and the new time must not overlap another scheduled session of the same student or of the same mentor. ' +
    'The response contains the updated session. "not_found" means no such session exists, "forbidden" means the caller is not allowed to act for that student. ' +
    'Every other refusal is "invalid_request" (a rule blocked it) or "needs_clarification" (the time is ambiguous or outside working hours), and its message says why. ' +
    'Nothing is changed on an error. When a call is refused, do not try other times on your own: explain the rule and offer to raise it with the coach using escalate_to_coach.',
  argsSchema: z
    .object({
      session_id: z
        .string()
        .trim()
        .min(1)
        .max(20)
        .describe('The session_id to move, e.g. "S005". Find it with list_sessions for the student first.'),
      new_datetime: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .describe('The new start the user agreed to, as an ISO date and time with the India offset, e.g. "2026-12-28T17:30:00+05:30". Must include a time of day.'),
    }),
  handler: async ({ callerId, role, args }) => {
    const caller = resolveCaller({ callerId, role });
    const session = findSession(args.session_id);
    if (session === undefined) {
      throw notFound(`There is no session with id "${args.session_id}".`);
    }
    requireActFor(caller, session.student_id);
    const { start } = assertReschedulable({ session, newDatetime: args.new_datetime });
    const previousStart = session.start;
    session.start = formatInIst(start);
    await logAction({
      action: 'reschedule_session',
      at: db().meta.now,
      caller_id: caller.id,
      role: caller.role,
      session_id: session.session_id,
      student_id: session.student_id,
      previous_start: previousStart,
      new_start: session.start,
    });
    return { session: toSession(session) };
  },
});

defineTool({
  name: 'escalate_to_coach',
  description:
    "Create a task for a student's own coach, for anything that needs a human follow-up: a request to change mentor, a scheduling clash, a wellbeing concern, a payment question, or a complaint nobody else can resolve. " +
    'Nothing is sent to the family or the coach automatically; the task is queued for the coach and a record is written. ' +
    'Use it when the user asks for something these tools cannot do themselves, or when they want the coach to get involved. Do not use it to answer a question you can answer from the roadmap, sessions or progress tools. ' +
    'reason is a short label such as "mentor_change", "scheduling", "wellbeing", "fees" or "other"; summary is a factual sentence or two in the user\'s own words, written so the coach understands the request without other context. ' +
    'The response gives the task_id and the coach_id the task went to. "forbidden" means the caller may not act for that student, and nothing is created.',
  argsSchema: z
    .object({
      student_id: studentIdSchema(),
      reason: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .describe('A short label for why this is being escalated, e.g. "mentor_change", "scheduling", "wellbeing", "fees", "other".'),
      summary: z
        .string()
        .trim()
        .min(1)
        .max(2000)
        .describe('A short factual description of the request in the user\'s own words, so the coach can act on it without asking again.'),
    }),
  handler: async ({ callerId, role, args }) => {
    const caller = resolveCaller({ callerId, role });
    const student = requireStudent(args.student_id);
    requireActFor(caller, student.student_id);
    const task = {
      task_id: `T-${String(nextSequence('task')).padStart(4, '0')}`,
      student_id: student.student_id,
      coach_id: student.coach_id,
      reason: args.reason,
    };
    await logAction({
      action: 'escalate_to_coach',
      at: db().meta.now,
      caller_id: caller.id,
      role: caller.role,
      task_id: task.task_id,
      student_id: task.student_id,
      coach_id: task.coach_id,
      reason: args.reason,
      summary: args.summary,
    });
    return { task: toTask(task) };
  },
});

defineTool({
  name: 'log_feedback',
  description:
    'Record feedback or a complaint from the user about the programme, a session, a mentor or a workshop. ' +
    'Use it when the user wants something noted down rather than answered or acted on; if they want the coach to do something about it, use escalate_to_coach instead. ' +
    'text is the feedback in the user\'s own words and is stored as written, so do not rewrite or summarise it and do not add anything the user did not say. ' +
    'The response confirms only the feedback_id and the student it was filed for. ' +
    '"forbidden" means the caller may not act for that student, and nothing is recorded.',
  argsSchema: z
    .object({
      student_id: studentIdSchema(),
      text: z
        .string()
        .trim()
        .min(1)
        .max(2000)
        .describe('The feedback or complaint exactly as the user said it, in their own words.'),
    }),
  handler: async ({ callerId, role, args }) => {
    const caller = resolveCaller({ callerId, role });
    const student = requireStudent(args.student_id);
    requireActFor(caller, student.student_id);
    const feedback = {
      feedback_id: `FB-${String(nextSequence('feedback')).padStart(4, '0')}`,
      student_id: student.student_id,
    };
    await logAction({
      action: 'log_feedback',
      at: db().meta.now,
      caller_id: caller.id,
      role: caller.role,
      feedback_id: feedback.feedback_id,
      student_id: student.student_id,
      text: args.text,
    });
    return { feedback: toFeedback(feedback) };
  },
});
