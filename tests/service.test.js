import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startServer } from './helpers.js';

let api;
let originals;

const readData = async (file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8');
const DATA_FILES = ['students.json', 'parents.json', 'coaches.json', 'roadmaps.json', 'sessions.json', 'progress_logs.json', 'faqs.json', 'meta.json'];

before(async () => {
  originals = Object.fromEntries(await Promise.all(DATA_FILES.map(async (file) => [file, await readData(file)])));
  api = await startServer();
});

after(() => api.close());

test('GET /tools answers with the tool list under both readings of the brief', async () => {
  const { status, body } = await api.get('/tools');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.ok(Array.isArray(body.data.tools));
  assert.ok(Array.isArray(body.tools), 'the list is also available outside the envelope');
  assert.deepEqual(body.tools, body.data.tools);
  assert.equal(body.tools.length, 8);
  for (const tool of body.tools) {
    assert.equal(typeof tool.name, 'string');
    assert.equal(typeof tool.description, 'string');
    assert.equal(tool.parameters.type, 'object');
  }
});

test('POST /reset reports success and leaves the original data files untouched', async () => {
  const { body } = await api.reset();
  assert.equal(body.ok, true);
  for (const file of DATA_FILES) {
    assert.equal(await readData(file), originals[file], `${file} must not change`);
  }
});

test('an unknown tool is reported as not_found, not as a crash', async () => {
  const { status, body } = await api.call('delete_everything', 'ST001', 'teen');
  assert.equal(status, 200);
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'not_found');
  assert.equal(typeof body.error.message, 'string');
});

test('a missing role is rejected as invalid_request', async () => {
  const { body } = await api.post('/tools/list_students', { caller_id: 'ST001', args: {} });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'invalid_request');
});

test('a role outside teen/parent/coach is rejected as invalid_request', async () => {
  const { body } = await api.post('/tools/list_students', { caller_id: 'ST001', role: 'admin', args: {} });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'invalid_request');
});

test('args must be an object', async () => {
  const { body } = await api.post('/tools/list_students', { caller_id: 'ST001', role: 'teen', args: [] });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'invalid_request');
});

test('a body that is not JSON is rejected as invalid_request without a stack trace', async () => {
  const response = await api.raw('POST', '/tools/list_students', '{oops');
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'invalid_request');
  assert.equal(JSON.stringify(body).includes('at '), false);
});

test('an unknown route answers with the standard error envelope', async () => {
  const { status, body } = await api.get('/nope');
  assert.equal(status, 404);
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'not_found');
});

test('every error code used by the service is one the assignment allows', async () => {
  const allowed = new Set(['forbidden', 'not_found', 'invalid_request', 'needs_clarification']);
  const replies = [
    await api.call('delete_everything', 'ST001', 'teen'),
    await api.post('/tools/list_students', { caller_id: 'ST001', role: 'admin' }),
  ];
  for (const { body } of replies) {
    assert.ok(allowed.has(body.error.code), body.error.code);
  }
});
