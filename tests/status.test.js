import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { effectiveStatus } from '../src/sessions.js';
import { reset } from '../src/store.js';

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

await reset();

const sessionOf = async (callerId, role, studentId, sessionId) => {
  const { body } = await api.call('list_sessions', callerId, role, { student_id: studentId });
  return body.data.sessions.find((session) => session.session_id === sessionId);
};

test('a session that started but was never updated is not presented as still scheduled', async () => {
  // S006 is marked scheduled in the data, started on 2026-12-15 and has a family summary.
  const s006 = await sessionOf('P002', 'parent', 'ST002', 'S006');
  assert.equal(s006.status, 'completed');

  const upcoming = await api.call('list_sessions', 'P002', 'parent', { student_id: 'ST002', status: 'upcoming' });
  assert.equal(upcoming.body.data.sessions.some((session) => session.session_id === 'S006'), false);
  const past = await api.call('list_sessions', 'P002', 'parent', { student_id: 'ST002', status: 'past' });
  assert.equal(past.body.data.sessions.find((session) => session.session_id === 'S006').status, 'completed');
});

test('a started session with no family summary is reported as unconfirmed, not completed', () => {
  const started = '2026-12-21T09:00:00+05:30';
  const later = '2027-01-05T17:00:00+05:30';
  assert.equal(effectiveStatus({ status: 'scheduled', start: started, summary_for_family: '' }), 'unconfirmed');
  assert.equal(effectiveStatus({ status: 'scheduled', start: started, summary_for_family: null }), 'unconfirmed');
  assert.equal(effectiveStatus({ status: 'scheduled', start: started, summary_for_family: 'Worked on it.' }), 'completed');
  assert.equal(effectiveStatus({ status: 'scheduled', start: later, summary_for_family: '' }), 'scheduled');
  assert.equal(effectiveStatus({ status: 'cancelled', start: started, summary_for_family: '' }), 'cancelled');
});

test('the roadmap warns when a newer progress log contradicts a milestone, without changing it', async () => {
  const { body } = await api.call('get_roadmap', 'P002', 'parent', { student_id: 'ST002' });
  assert.equal(body.ok, true);
  const milestone = body.data.goals
    .flatMap((goal) => goal.milestones)
    .find((row) => row.milestone_id === 'ST002-G1-M2');
  assert.equal(milestone.status, 'done', 'the roadmap itself is never rewritten');

  assert.equal(body.data.warnings.length, 1, JSON.stringify(body.data.warnings));
  const [warning] = body.data.warnings;
  assert.equal(warning.milestone_id, 'ST002-G1-M2');
  assert.equal(warning.milestone_title, 'Build the first prototype');
  assert.equal(warning.log_id, 'L057');
  assert.equal(warning.log_date, '2026-12-18');
  assert.match(warning.message, /Build the first prototype/);
  assert.match(warning.message, /L057|pending/);
});

test('a roadmap with nothing to warn about carries no warnings key at all', async () => {
  const { body } = await api.call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001' });
  assert.equal('warnings' in body.data, false);
});
