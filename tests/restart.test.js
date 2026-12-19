import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from './helpers.js';
import { bootstrap } from '../src/store.js';

const LOG = new URL('../actions_log.jsonl', import.meta.url);
const ENTRY = new URL('../src/index.js', import.meta.url);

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

test('a restart replays the log, so earlier reschedules and id counters survive', async () => {
  const moved = await api.call('reschedule_session', 'P014', 'parent', {
    session_id: 'S005',
    new_datetime: '2027-01-05T16:00:00+05:30',
  });
  assert.equal(moved.body.ok, true);
  const task = await api.call('escalate_to_coach', 'P009', 'parent', {
    student_id: 'ST009',
    reason: 'mentor_change',
    summary: 'Please change the mentor.',
  });
  assert.equal(task.body.data.task.task_id, 'T-0001');
  assert.equal((await logLines()).length, 2);

  await bootstrap(); // what src/index.js does on startup

  const { body } = await api.call('list_sessions', 'P014', 'parent', { student_id: 'ST014' });
  const s005 = body.data.sessions.find((session) => session.session_id === 'S005');
  assert.equal(s005.start, '2027-01-05T16:00:00+05:30', 'the replayed reschedule is still there');

  const second = await api.call('escalate_to_coach', 'P009', 'parent', {
    student_id: 'ST009',
    reason: 'other',
    summary: 'A second request after the restart.',
  });
  assert.equal(second.body.data.task.task_id, 'T-0002', 'the counters do not start over');
  assert.equal((await logLines()).length, 3, 'the log itself is appended to, never truncated by a restart');
});

test('the startup path replays the log instead of wiping it', async () => {
  const source = await readFile(ENTRY, 'utf8');
  assert.match(source, /await bootstrap\(\)/);
  assert.equal(/await reset\(\)/.test(source), false, 'only POST /reset wipes the log');
});
