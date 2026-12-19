import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from './helpers.js';
import { hasNotice } from '../src/rules.js';
import { now } from '../src/time.js';
import { reset } from '../src/store.js';

const LOG = new URL('../actions_log.jsonl', import.meta.url);

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

await reset();

const logLines = async () =>
  (await readFile(LOG, 'utf8'))
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));

const reschedule = (callerId, role, sessionId, newDatetime) =>
  api.call('reschedule_session', callerId, role, { session_id: sessionId, new_datetime: newDatetime });

const startOf = async (callerId, role, studentId, sessionId) => {
  const { body } = await api.call('list_sessions', callerId, role, { student_id: studentId });
  return body.data.sessions.find((session) => session.session_id === sessionId).start;
};

const refused = (body, code, pattern) => {
  assert.equal(body.ok, false, JSON.stringify(body));
  assert.equal(body.error.code, code, body.error.message);
  if (pattern !== undefined) {
    assert.match(body.error.message, pattern);
  }
};

// --- 12 hours' notice -------------------------------------------------------

test('exactly 12 hours of notice is enough, 11 hours 59 minutes is not', () => {
  const at = now();
  assert.equal(hasNotice(new Date('2026-12-21T22:00:00+05:30'), at), true);
  assert.equal(hasNotice(new Date('2026-12-21T21:59:00+05:30'), at), false);
  assert.equal(hasNotice(new Date('2026-12-21T09:00:00+05:30'), at), false, 'a past time never has notice');
});

test('a session less than 12 hours away can no longer be moved', async () => {
  // S007 is 06:00Z on the same day: 11:30 IST, 11 hours 30 minutes before the end of today.
  const before = await startOf('P008', 'parent', 'ST007', 'S007');
  const { body } = await reschedule('P008', 'parent', 'S007', '2027-01-11T17:00:00+05:30');
  refused(body, 'invalid_request', /12 hours/);
  assert.match(body.error.message, /escalate_to_coach/, 'a refusal tells the model what to offer instead');
  assert.equal(await startOf('P008', 'parent', 'ST007', 'S007'), before);
  assert.deepEqual(await logLines(), []);
});

test('a new start 11 hours 59 minutes away is refused, and exactly 12 hours is past the notice rule', async () => {
  const tooSoon = await reschedule('P014', 'parent', 'S005', '2026-12-21T21:59:00+05:30');
  refused(tooSoon.body, 'invalid_request', /12 hours/);

  // 22:00 IST is exactly 12 hours away, so the notice rule passes; the working-hours
  // rule is what refuses it, which proves the boundary is inclusive.
  const boundary = await reschedule('P014', 'parent', 'S005', '2026-12-21T22:00:00+05:30');
  refused(boundary.body, 'needs_clarification', /07:00 to 21:00/);

  assert.deepEqual(await logLines(), []);
});

// --- winter break ------------------------------------------------------------

test('the winter break refuses two dates and allows the day after it', async () => {
  const firstDay = await reschedule('P014', 'parent', 'S005', '2026-12-30T11:00:00+05:30');
  refused(firstDay.body, 'invalid_request', /winter break/);
  const lastDay = await reschedule('P014', 'parent', 'S005', '2027-01-03T17:00:00+05:30');
  refused(lastDay.body, 'invalid_request', /winter break/);
  assert.deepEqual(await logLines(), []);

  const after = await reschedule('P014', 'parent', 'S005', '2027-01-04T17:00:00+05:30');
  assert.equal(after.body.ok, true, JSON.stringify(after.body));
  assert.equal(after.body.data.session.start, '2027-01-04T17:00:00+05:30');
});

test('29 December 20:00Z is already 30 December in India, so it is refused', async () => {
  const before = await startOf('P014', 'parent', 'ST014', 'S005');
  const { body } = await reschedule('P014', 'parent', 'S005', '2026-12-29T20:00:00Z');
  refused(body, 'invalid_request', /winter break/);
  assert.equal(await startOf('P014', 'parent', 'ST014', 'S005'), before);
  assert.deepEqual(await logLines(), []);
});

// --- working hours -----------------------------------------------------------

test('a time outside 07:00 to 21:00 India time asks for clarification instead of guessing', async () => {
  for (const value of ['2027-01-05T06:30:00+05:30', '2027-01-05T22:30:00+05:30', '2027-01-05T20:30:00+05:30']) {
    const { body } = await reschedule('P014', 'parent', 'S005', value);
    refused(body, 'needs_clarification', /07:00 to 21:00/, value);
  }
  assert.deepEqual(await logLines(), []);

  // 20:15 plus 45 minutes ends at exactly 21:00, which is allowed.
  const edge = await reschedule('P014', 'parent', 'S005', '2027-01-05T20:15:00+05:30');
  assert.equal(edge.body.ok, true, JSON.stringify(edge.body));
});

test('a date with no time of day asks for the time instead of reading it as midnight', async () => {
  const before = await startOf('P014', 'parent', 'ST014', 'S005');
  const { body } = await reschedule('P014', 'parent', 'S005', '2026-12-28');
  refused(body, 'needs_clarification', /no time of day/);
  assert.equal(await startOf('P014', 'parent', 'ST014', 'S005'), before);
  assert.deepEqual(await logLines(), []);
});

// --- three per calendar month ------------------------------------------------

test('a fourth reschedule in the same month is refused, and the limit counts the student, not the caller', async () => {
  for (const [callerId, role, day] of [
    ['P014', 'parent', '2027-01-05'],
    ['ST014', 'teen', '2027-01-06'],
    ['C02', 'coach', '2027-01-07'],
  ]) {
    const { body } = await reschedule(callerId, role, 'S005', `${day}T16:00:00+05:30`);
    assert.equal(body.ok, true, `${callerId} reschedule ${day}: ${JSON.stringify(body.error)}`);
  }
  assert.equal((await logLines()).length, 3);

  const fourth = await reschedule('P014', 'parent', 'S005', '2027-01-08T16:00:00+05:30');
  refused(fourth.body, 'invalid_request', /3|three/);
  assert.equal((await logLines()).length, 3, 'the refused call wrote nothing');

  // A different student still has their own allowance.
  const otherStudent = await reschedule('P001', 'parent', 'S001', '2027-01-08T16:00:00+05:30');
  assert.equal(otherStudent.body.ok, true, JSON.stringify(otherStudent.body));
});

// --- clashes -----------------------------------------------------------------

test('a time that clashes with the student\'s own session is refused without naming it', async () => {
  // S001 is ST001's session; S016 is another of ST001's sessions at 2027-01-05T17:30.
  const { body } = await reschedule('P001', 'parent', 'S001', '2027-01-05T17:30:00+05:30');
  refused(body, 'invalid_request', /already has a session/);
  const text = body.error.message;
  assert.equal(/S\d{3}/.test(text), false, `the message names a session: ${text}`);
  assert.equal(/Aditya|Rao/.test(text), false, 'the message names a mentor');
  assert.deepEqual(await logLines(), []);
});

test('a time that clashes with the mentor\'s other session leaks nothing about the other family', async () => {
  // S002 belongs to ST005 (Kabir Sethi) with the same mentor as S001, at 2026-12-26T16:00.
  const { body } = await reschedule('P001', 'parent', 'S001', '2026-12-26T16:00:00+05:30');
  refused(body, 'invalid_request', /mentor is not available/);
  const text = body.error.message;
  for (const fragment of ['S002', 'ST005', 'Kabir', 'Sethi', 'Karan']) {
    assert.equal(text.includes(fragment), false, `the message leaks ${fragment}: ${text}`);
  }
  assert.deepEqual(await logLines(), []);
});

// --- paused students ---------------------------------------------------------

test('a session of a paused student cannot be moved by anyone', async () => {
  for (const [callerId, role] of [['P013', 'parent'], ['ST013', 'teen'], ['C03', 'coach']]) {
    const { body } = await reschedule(callerId, role, 'S061', '2027-01-05T16:00:00+05:30');
    refused(body, 'invalid_request', /paused/);
  }
  assert.deepEqual(await logLines(), []);
});

// --- unknown arguments -------------------------------------------------------

test('an unknown argument name is invalid_request, so a caller cannot smuggle one in', async () => {
  const { body } = await api.call('reschedule_session', 'P014', 'parent', {
    session_id: 'S005',
    new_datetime: '2027-01-05T16:00:00+05:30',
    caller_id: 'P001',
    force: true,
  });
  refused(body, 'invalid_request', /force|caller_id|Unrecognized/);
  assert.deepEqual(await logLines(), []);
});
