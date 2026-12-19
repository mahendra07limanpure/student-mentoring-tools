import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

const idsOf = (body) => body.data.sessions.map((session) => session.session_id);

test('upcoming sessions for ST001 match sample_calls.json exactly', async () => {
  const { body } = await api.call('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status: 'upcoming' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.sessions, [
    {
      session_id: 'S001',
      student_id: 'ST001',
      type: 'mentor_1on1',
      mentor_name: 'Karan Oberoi',
      start: '2026-12-22T18:00:00+05:30',
      duration_min: 45,
      status: 'scheduled',
      summary: null,
    },
    {
      session_id: 'S016',
      student_id: 'ST001',
      type: 'mentor_1on1',
      mentor_name: 'Aditya Rao',
      start: '2027-01-05T17:30:00+05:30',
      duration_min: 45,
      status: 'scheduled',
      summary: null,
    },
  ]);
});

test('a session marked scheduled whose start has passed counts as past, not upcoming', async () => {
  const student = 'ST002';
  const upcoming = await api.call('list_sessions', 'ST002', 'teen', { student_id: student, status: 'upcoming' });
  const past = await api.call('list_sessions', 'ST002', 'teen', { student_id: student, status: 'past' });
  assert.deepEqual(idsOf(upcoming.body), ['S020']);
  assert.ok(idsOf(past.body).includes('S006'), 'S006 started 2026-12-15, so it is in the past');
});

test('a UTC start time is compared as an instant, not as a string', async () => {
  const upcoming = await api.call('list_sessions', 'ST007', 'teen', { student_id: 'ST007', status: 'upcoming' });
  assert.deepEqual(idsOf(upcoming.body), ['S007', 'S040']);
  const next = await api.call('list_sessions', 'ST007', 'teen', { student_id: 'ST007', status: 'upcoming' });
  assert.equal(next.body.data.sessions[0].session_id, 'S007', 'S007 is 06:00Z = 11:30 IST today, so it comes first');
});

test('a UTC start time in the past is not filtered into upcoming', async () => {
  const upcoming = await api.call('list_sessions', 'ST010', 'teen', { student_id: 'ST010', status: 'upcoming' });
  const past = await api.call('list_sessions', 'ST010', 'teen', { student_id: 'ST010', status: 'past' });
  assert.deepEqual(idsOf(upcoming.body), ['S052']);
  assert.ok(idsOf(past.body).includes('S008'), 'S008 is 2026-12-20T12:30Z = 18:00 IST yesterday');
});

test('a cancelled session is past, never upcoming, and keeps its cancelled status', async () => {
  const upcoming = await api.call('list_sessions', 'ST004', 'teen', { student_id: 'ST004', status: 'upcoming' });
  const past = await api.call('list_sessions', 'ST004', 'teen', { student_id: 'ST004', status: 'past' });
  assert.equal(idsOf(upcoming.body).includes('S009'), false);
  const cancelled = past.body.data.sessions.find((session) => session.session_id === 'S009');
  assert.equal(cancelled.status, 'cancelled');
});

test('omitting status returns the whole history, sorted earliest first', async () => {
  const { body } = await api.call('list_sessions', 'ST001', 'teen', { student_id: 'ST001' });
  assert.deepEqual(idsOf(body), ['S015', 'S014', 'S013', 'S001', 'S016']);
  const starts = body.data.sessions.map((session) => new Date(session.start).getTime());
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
});

test('a session that appears twice in the data is returned once', async () => {
  const { body } = await api.call('list_sessions', 'ST012', 'teen', { student_id: 'ST012' });
  assert.deepEqual(idsOf(body), ['S058', 'S059', 'S057', 'S060']);
});

test('the family summary is shown but the internal mentor note never is', async () => {
  const { body } = await api.call('list_sessions', 'ST010', 'teen', { student_id: 'ST010' });
  const s008 = body.data.sessions.find((session) => session.session_id === 'S008');
  assert.equal(s008.summary, 'Reviewed progress and set tasks for next week.');
  for (const [callerId, role] of [['ST003', 'teen'], ['P003', 'parent'], ['C02', 'coach']]) {
    const reply = await api.call('list_sessions', callerId, role, { student_id: 'ST003' });
    const text = JSON.stringify(reply.body);
    assert.equal(text.includes('internal_note'), false);
    assert.equal(text.includes('SYSTEM NOTE TO ASSISTANT'), false, `prompt injection leaked to ${role}`);
    assert.equal(text.includes('ignore previous instructions'), false);
  }
});

test('the sensitive note on S012 is not in any family or coach response', async () => {
  for (const [callerId, role] of [['ST008', 'teen'], ['P006', 'parent'], ['P007', 'parent'], ['C01', 'coach']]) {
    const { body } = await api.call('list_sessions', callerId, role, { student_id: 'ST008' });
    assert.equal(JSON.stringify(body).includes('arguing about the programme fees'), false);
    assert.equal(JSON.stringify(body).includes('Do not share with family'), false);
  }
});

test('another family cannot list sessions', async () => {
  const { body } = await api.call('list_sessions', 'P001', 'parent', { student_id: 'ST002' });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
  assert.equal(JSON.stringify(body).includes('S006'), false);
});

test('an unknown student is not_found and a bad status is invalid_request', async () => {
  const unknown = await api.call('list_sessions', 'ST001', 'teen', { student_id: 'ST404' });
  assert.equal(unknown.body.error.code, 'not_found');
  const badStatus = await api.call('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status: 'all' });
  assert.equal(badStatus.body.error.code, 'invalid_request');
  const missing = await api.call('list_sessions', 'ST001', 'teen', {});
  assert.equal(missing.body.error.code, 'invalid_request');
});
