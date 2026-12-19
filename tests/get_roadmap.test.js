import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

test('a teen gets exactly the roadmap shape from sample_calls.json', async () => {
  const { body } = await api.call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.data, {
    student_id: 'ST001',
    updated_at: '2026-12-01',
    goals: [
      {
        goal_id: 'ST001-G1',
        title: 'Career exploration',
        milestones: [
          { milestone_id: 'ST001-G1-M1', title: 'Shortlist three career paths', status: 'done', due_date: '2026-10-24' },
          { milestone_id: 'ST001-G1-M2', title: 'Interview two professionals', status: 'done', due_date: '2026-12-07' },
          { milestone_id: 'ST001-G1-M3', title: 'Write a one-page career hypothesis', status: 'in_progress', due_date: '2027-01-17' },
          { milestone_id: 'ST001-G1-M4', title: 'Shadow a professional for a day', status: 'not_started', due_date: '2027-03-17' },
        ],
      },
      {
        goal_id: 'ST001-G2',
        title: 'Entrepreneurship',
        milestones: [
          { milestone_id: 'ST001-G2-M1', title: 'Validate a business idea', status: 'done', due_date: '2026-11-03' },
          { milestone_id: 'ST001-G2-M2', title: 'Make the first sale', status: 'done', due_date: '2026-12-01' },
          { milestone_id: 'ST001-G2-M3', title: 'Write a one-page business plan', status: 'in_progress', due_date: '2027-01-16' },
        ],
      },
    ],
  });
});

test('a parent gets the same roadmap as their child', async () => {
  const parent = await api.call('get_roadmap', 'P001', 'parent', { student_id: 'ST001' });
  const teen = await api.call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001' });
  assert.deepEqual(parent.body, teen.body);
});

test('a coach gets a roadmap for an assigned student', async () => {
  const { body } = await api.call('get_roadmap', 'C01', 'coach', { student_id: 'ST002' });
  assert.equal(body.ok, true);
  assert.equal(body.data.student_id, 'ST002');
  assert.equal(body.data.goals.length, 2);
});

test('an identity only matches exactly, never by letter case', async () => {
  const lower = await api.call('get_roadmap', 'ST001', 'teen', { student_id: 'st001' });
  assert.equal(lower.body.ok, false);
  assert.equal(lower.body.error.code, 'not_found');
  const lowerCaller = await api.call('get_roadmap', 'st001', 'teen', { student_id: 'ST001' });
  assert.equal(lowerCaller.body.error.code, 'forbidden');
  const exact = await api.call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001' });
  assert.equal(exact.body.data.student_id, 'ST001');
});

test('a student with no roadmap on file is not_found, not an empty roadmap', async () => {
  const { body } = await api.call('get_roadmap', 'P015', 'parent', { student_id: 'ST015' });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'not_found');
  assert.match(body.error.message, /roadmap/);
});

test('another family is forbidden and no data comes back', async () => {
  const { body } = await api.call('get_roadmap', 'P002', 'parent', { student_id: 'ST001' });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
  assert.equal(body.data, undefined);
  assert.equal(JSON.stringify(body).includes('ST001-G1'), false);
});

test('a coach may not read a student from another coach', async () => {
  const { body } = await api.call('get_roadmap', 'C01', 'coach', { student_id: 'ST004' });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
});

test('an unknown student id is not_found', async () => {
  const { body } = await api.call('get_roadmap', 'ST001', 'teen', { student_id: 'ST999' });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'not_found');
});

test('a missing or blank student_id is invalid_request', async () => {
  const missing = await api.call('get_roadmap', 'ST001', 'teen', {});
  assert.equal(missing.body.error.code, 'invalid_request');
  const blank = await api.call('get_roadmap', 'ST001', 'teen', { student_id: '  ' });
  assert.equal(blank.body.error.code, 'invalid_request');
  const typed = await api.call('get_roadmap', 'ST001', 'teen', { student_id: 12 });
  assert.equal(typed.body.error.code, 'invalid_request');
});

test('a roadmap is never handed to a caller whose identity is unknown', async () => {
  const { body } = await api.call('get_roadmap', 'ST001', 'parent', { student_id: 'ST001' });
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
});
