import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from './helpers.js';

const LOG = new URL('../actions_log.jsonl', import.meta.url);

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

const logLines = async () =>
  (await readFile(LOG, 'utf8'))
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));

test('GET /tools lists all eight tools with a usable description and schema', async () => {
  const { body } = await api.get('/tools');
  const tools = body.data.tools;
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    [
      'escalate_to_coach',
      'get_progress',
      'get_roadmap',
      'list_sessions',
      'list_students',
      'log_feedback',
      'reschedule_session',
      'search_faqs',
    ],
  );
  for (const tool of tools) {
    assert.ok(tool.description.length > 120, `${tool.name} needs a description a model can act on`);
    assert.equal(tool.parameters.type, 'object');
    assert.deepEqual(tool.input_schema, tool.parameters, `${tool.name} publishes one schema under both names`);
    assert.equal(tool.parameters.additionalProperties, false, `${tool.name} refuses unknown arguments`);
    const required = tool.parameters.required ?? [];
    assert.ok(Array.isArray(required), `${tool.name} lists its required fields`);
    assert.ok(required.length > 0 || tool.name === 'list_students', `${tool.name} requires its arguments, none of which are optional`);
    for (const field of required) {
      assert.ok(field in tool.parameters.properties, `${tool.name}.${field} is required but not described`);
    }
    for (const [field, schema] of Object.entries(tool.parameters.properties)) {
      assert.ok(schema.description && schema.description.length > 10, `${tool.name}.${field} needs a description`);
    }
  }
});

test('tool errors answer with the error envelope and a 200 status', async () => {
  const replies = [
    await api.call('get_roadmap', 'P002', 'parent', { student_id: 'ST001' }),
    await api.call('get_roadmap', 'ST001', 'teen', { student_id: 'ST999' }),
    await api.call('get_roadmap', 'ST001', 'teen', {}),
    await api.call('search_faqs', 'ST001', 'teen', { query: '   ' }),
  ];
  for (const { status, body } of replies) {
    assert.equal(status, 200);
    assert.equal(body.ok, false);
    assert.equal(typeof body.error.message, 'string');
    assert.deepEqual(Object.keys(body).sort(), ['error', 'ok']);
    assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message']);
  }
});

test('a body sent without a JSON content type is still read', async () => {
  const raw = await api.rawTyped('POST', '/tools/list_students', 'text/plain', JSON.stringify({ caller_id: 'ST001', role: 'teen' }));
  const body = await raw.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.students.map((student) => student.student_id), ['ST001']);
});

test('an oversized body is refused without a stack trace', async () => {
  const raw = await api.rawTyped(
    'POST',
    '/tools/log_feedback',
    'application/json',
    JSON.stringify({ caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', text: 'x'.repeat(100_000) } }),
  );
  const body = await raw.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'invalid_request');
  assert.equal(JSON.stringify(body).includes('at node:'), false);
});

test('a refused action does not consume a task or feedback id', async () => {
  await api.call('escalate_to_coach', 'P001', 'parent', { student_id: 'ST009', reason: 'other', summary: 'Not my student.' });
  await api.call('log_feedback', 'P001', 'parent', { student_id: 'ST009', text: 'Not my student.' });
  const task = await api.call('escalate_to_coach', 'P009', 'parent', { student_id: 'ST009', reason: 'other', summary: 'Real request.' });
  const feedback = await api.call('log_feedback', 'ST009', 'teen', { student_id: 'ST009', text: 'Real feedback.' });
  assert.equal(task.body.data.task.task_id, 'T-0001');
  assert.equal(feedback.body.data.feedback.feedback_id, 'FB-0001');
});

test('reset restores every session, empties the log and rewinds the counters', async () => {
  const before = await api.call('list_sessions', 'C01', 'coach', { student_id: 'ST001' });
  await api.call('reschedule_session', 'ST001', 'teen', { session_id: 'S001', new_datetime: '2027-02-02T10:00:00+05:30' });
  await api.call('escalate_to_coach', 'ST001', 'teen', { student_id: 'ST001', reason: 'other', summary: 'Something.' });
  await api.call('log_feedback', 'ST001', 'teen', { student_id: 'ST001', text: 'Something.' });
  assert.equal((await logLines()).length, 3);
  await api.reset();
  const after = await api.call('list_sessions', 'C01', 'coach', { student_id: 'ST001' });
  assert.deepEqual(after.body, before.body);
  assert.deepEqual(await logLines(), []);
  const task = await api.call('escalate_to_coach', 'ST001', 'teen', { student_id: 'ST001', reason: 'other', summary: 'Again.' });
  assert.equal(task.body.data.task.task_id, 'T-0001');
});

test('a second reset is still a clean reset', async () => {
  await api.call('log_feedback', 'ST001', 'teen', { student_id: 'ST001', text: 'First.' });
  await api.reset();
  await api.reset();
  assert.deepEqual(await logLines(), []);
  const feedback = await api.call('log_feedback', 'ST001', 'teen', { student_id: 'ST001', text: 'Second.' });
  assert.equal(feedback.body.data.feedback.feedback_id, 'FB-0001');
});

test('rescheduling does not change the session status, mentor or duration', async () => {
  const before = await api.call('list_sessions', 'P014', 'parent', { student_id: 'ST014' });
  const original = before.body.data.sessions.find((session) => session.session_id === 'S005');
  const { body } = await api.call('reschedule_session', 'P014', 'parent', {
    session_id: 'S005',
    new_datetime: '2026-12-28T17:30:00+05:30',
  });
  assert.equal(body.data.session.status, original.status);
  assert.equal(body.data.session.mentor_name, original.mentor_name);
  assert.equal(body.data.session.duration_min, original.duration_min);
  assert.equal(body.data.session.type, original.type);
  assert.equal(body.data.session.session_id, original.session_id);
});

test('extra keys inside args, including identity and prototype keys, are refused', async () => {
  const { body } = await api.call('log_feedback', 'ST010', 'teen', {
    student_id: 'ST010',
    text: 'Normal feedback.',
    role: 'coach',
    caller_id: 'P001',
    __proto__: { polluted: true },
    constructor: { prototype: { polluted: true } },
  });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'invalid_request');
  assert.equal({}.polluted, undefined);
  // Nothing was recorded and the caller is still only themself.
  assert.deepEqual(await logLines(), []);
  const listed = await api.call('list_students', 'ST010', 'teen');
  assert.deepEqual(listed.body.data.students.map((student) => student.student_id), ['ST010']);
});
