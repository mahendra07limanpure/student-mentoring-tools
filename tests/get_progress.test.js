import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

const datesOf = (body) => body.data.entries.map((entry) => entry.date);
const idsOf = (body) => body.data.entries.map((entry) => entry.log_id);

test('a date range returns exactly the entries in sample_calls.json', async () => {
  const { body } = await api.call('get_progress', 'P012', 'parent', {
    student_id: 'ST012',
    from: '2026-11-01',
    to: '2026-12-21',
  });
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.entries, [
    { log_id: 'L045', student_id: 'ST012', date: '2026-11-06', text: 'Missed the weekly task; rescheduled for next week.' },
    { log_id: 'L046', student_id: 'ST012', date: '2026-12-05', text: 'Submitted the draft; waiting for mentor feedback.' },
    { log_id: 'L047', student_id: 'ST012', date: '2026-12-10', text: 'Completed this week\'s reading and shared notes.' },
    { log_id: 'L048', student_id: 'ST012', date: '2026-12-17', text: 'Submitted the draft; waiting for mentor feedback.' },
  ]);
});

test('a DD/MM/YYYY entry is read as a day-first date, shown as YYYY-MM-DD and sorted by its real date', async () => {
  const { body } = await api.call('get_progress', 'ST002', 'teen', {
    student_id: 'ST002',
    from: '2026-12-01',
    to: '2026-12-31',
  });
  assert.deepEqual(idsOf(body), ['L005', 'L006', 'L057']);
  assert.deepEqual(datesOf(body), ['2026-12-07', '2026-12-17', '2026-12-18']);
});

test('09/11/2026 is 9 November, not September 11', async () => {
  const { body } = await api.call('get_progress', 'ST011', 'teen', {
    student_id: 'ST011',
    from: '2026-11-01',
    to: '2026-11-30',
  });
  const l042 = body.data.entries.find((entry) => entry.log_id === 'L042');
  assert.equal(l042.date, '2026-11-09');
});

test('a log written against a lower-case student id still belongs to that student', async () => {
  const { body } = await api.call('get_progress', 'C02', 'coach', { student_id: 'ST003' });
  const l010 = body.data.entries.find((entry) => entry.log_id === 'L010');
  assert.equal(l010.student_id, 'ST003');
  assert.equal(l010.date, '2026-11-02');
});

test('both ends of the range are inclusive', async () => {
  const { body } = await api.call('get_progress', 'ST012', 'teen', {
    student_id: 'ST012',
    from: '2026-11-06',
    to: '2026-11-06',
  });
  assert.deepEqual(idsOf(body), ['L045']);
});

test('only one end given leaves the other end open', async () => {
  const onlyFrom = await api.call('get_progress', 'ST012', 'teen', { student_id: 'ST012', from: '2026-12-10' });
  assert.deepEqual(idsOf(onlyFrom.body), ['L047', 'L048']);
  const onlyTo = await api.call('get_progress', 'ST012', 'teen', { student_id: 'ST012', to: '2026-11-06' });
  assert.deepEqual(idsOf(onlyTo.body), ['L045']);
});

test('no range returns every entry for the student, oldest first', async () => {
  const { body } = await api.call('get_progress', 'ST001', 'teen', { student_id: 'ST001' });
  assert.deepEqual(datesOf(body), ['2026-10-30', '2026-11-17', '2026-11-22', '2026-11-25']);
});

test('a student with no entries gets an empty list, not an error', async () => {
  const { body } = await api.call('get_progress', 'P015', 'parent', { student_id: 'ST015' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.entries, []);
});

test('a range with no entries is an empty list, not a guess', async () => {
  const { body } = await api.call('get_progress', 'ST001', 'teen', {
    student_id: 'ST001',
    from: '2020-01-01',
    to: '2020-12-31',
  });
  assert.deepEqual(body.data.entries, []);
});

test('progress is never shown to another family', async () => {
  const { body } = await api.call('get_progress', 'P012', 'parent', { student_id: 'ST001' });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
  assert.equal(JSON.stringify(body).includes('L001'), false);
});

test('date arguments that cannot be understood are invalid_request', async () => {
  for (const args of [
    { student_id: 'ST001', from: 'yesterday' },
    { student_id: 'ST001', to: '2026-13-45' },
    { student_id: 'ST001', from: '2026/11/01' },
  ]) {
    const { body } = await api.call('get_progress', 'ST001', 'teen', args);
    assert.equal(body.ok, false, JSON.stringify(args));
    assert.equal(body.error.code, 'invalid_request', JSON.stringify(args));
  }
});

test('a range that runs backwards is invalid_request', async () => {
  const { body } = await api.call('get_progress', 'ST001', 'teen', {
    student_id: 'ST001',
    from: '2026-12-01',
    to: '2026-11-01',
  });
  assert.equal(body.error.code, 'invalid_request');
});

test('an unknown student is not_found', async () => {
  const { body } = await api.call('get_progress', 'ST001', 'teen', { student_id: 'ST999' });
  assert.equal(body.error.code, 'not_found');
});

test('logged_by is not part of the response', async () => {
  const { body } = await api.call('get_progress', 'ST001', 'teen', { student_id: 'ST001' });
  assert.equal(JSON.stringify(body).includes('logged_by'), false);
});
