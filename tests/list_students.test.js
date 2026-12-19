import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

const idsOf = (body) => body.data.students.map((student) => student.student_id);

test('a parent sees only their own child, with exactly the public fields', async () => {
  const { body } = await api.call('list_students', 'P001', 'parent');
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.students, [
    { student_id: 'ST001', name: 'Ishaan Verma', grade: 8, coach_id: 'C01', status: 'active' },
  ]);
});

test('a teen sees only themself', async () => {
  const { body } = await api.call('list_students', 'ST010', 'teen');
  assert.deepEqual(idsOf(body), ['ST010']);
});

test('a parent with two children gets both, sorted by student_id', async () => {
  const { body } = await api.call('list_students', 'P004', 'parent');
  assert.deepEqual(idsOf(body), ['ST005', 'ST006']);
});

test('a coach gets every assigned student', async () => {
  const { body } = await api.call('list_students', 'C01', 'coach');
  assert.deepEqual(idsOf(body), ['ST001', 'ST002', 'ST005', 'ST008', 'ST012']);
});

test('the name filter ignores case and stray spaces in both sides', async () => {
  const { body } = await api.call('list_students', 'C02', 'coach', { name: '  aArAv ' });
  assert.deepEqual(idsOf(body), ['ST003', 'ST011']);
});

test('a name that matches nobody is an empty list, not an error and not somebody else', async () => {
  const { body } = await api.call('list_students', 'P012', 'parent', { name: 'Priyanka' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.students, []);
});

test('the name filter cannot reach outside the caller scope', async () => {
  const { body } = await api.call('list_students', 'P001', 'parent', { name: 'Diya' });
  assert.deepEqual(body.data.students, []);
});

test('a paused student is still listed, with the paused status', async () => {
  const { body } = await api.call('list_students', 'P013', 'parent');
  assert.deepEqual(body.data.students, [
    { student_id: 'ST013', name: 'Arjun Malhotra', grade: 10, coach_id: 'C03', status: 'paused' },
  ]);
});

test('phone numbers, emails, parent ids and join dates never appear', async () => {
  for (const [callerId, role] of [['P001', 'parent'], ['ST001', 'teen'], ['C01', 'coach']]) {
    const { body } = await api.call('list_students', callerId, role);
    const text = JSON.stringify(body);
    assert.equal(text.includes('90000'), false, `phone leaked to ${role}`);
    assert.equal(text.includes('@example.com'), false, `email leaked to ${role}`);
    assert.equal(text.includes('parent_ids'), false);
    assert.equal(text.includes('joined_on'), false);
  }
});

test('an unknown caller id is forbidden', async () => {
  const { body } = await api.call('list_students', 'P999', 'parent');
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
});

test('a caller id used with the wrong role is forbidden', async () => {
  const attempts = [
    ['P001', 'teen'],
    ['ST001', 'parent'],
    ['C01', 'teen'],
    ['ST001', 'coach'],
  ];
  for (const [callerId, role] of attempts) {
    const { body } = await api.call('list_students', callerId, role);
    assert.equal(body.ok, false, `${callerId} as ${role}`);
    assert.equal(body.error.code, 'forbidden', `${callerId} as ${role}`);
  }
});

test('a caller id in lower case is a different, unknown caller', async () => {
  const { body } = await api.call('list_students', 'st001', 'teen');
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
  assert.equal(body.data, undefined);
});
