import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from './helpers.js';

const readData = async (file) => JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), 'utf8'));

const students = await readData('students.json');
const parents = await readData('parents.json');
const coaches = await readData('coaches.json');
const sessions = await readData('sessions.json');
const studentsWithRoadmap = new Set((await readData('roadmaps.json')).map((roadmap) => roadmap.student_id));

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

const FORBIDDEN_FRAGMENTS = ['90000', '@example.com', 'internal_note', 'mentor_id', 'logged_by', 'parent_ids', 'joined_on'];

const callers = [
  ...students.map((student) => ({ callerId: student.student_id, role: 'teen' })),
  ...parents.map((parent) => ({ callerId: parent.parent_id, role: 'parent' })),
  ...coaches.map((coach) => ({ callerId: coach.coach_id, role: 'coach' })),
];

const expectedScope = ({ callerId, role }) => {
  if (role === 'teen') {
    return [callerId];
  }
  if (role === 'parent') {
    return students.filter((student) => student.parent_ids.includes(callerId)).map((student) => student.student_id);
  }
  return students.filter((student) => student.coach_id === callerId).map((student) => student.student_id);
};

test('a caller with no matching student gets nothing from the read tools', async () => {
  const tools = ['get_roadmap', 'list_sessions', 'get_progress'];
  for (const caller of callers) {
    for (const student of students) {
      const expected = expectedScope(caller).includes(student.student_id);
      for (const tool of tools) {
        const { body } = await api.call(tool, caller.callerId, caller.role, { student_id: student.student_id });
        const label = `${tool} ${caller.callerId}/${caller.role} -> ${student.student_id}`;
        if (expected && tool === 'get_roadmap' && !studentsWithRoadmap.has(student.student_id)) {
          assert.equal(body.error.code, 'not_found', `${label} has no roadmap on file`);
        } else if (expected) {
          assert.equal(body.ok, true, label);
        } else {
          assert.equal(body.ok, false, label);
          assert.equal(body.error.code, 'forbidden', label);
          assert.equal(body.data, undefined, label);
          const text = JSON.stringify(body);
          for (const name of students.map((row) => row.name.trim())) {
            assert.equal(text.includes(name), false, `${label} leaks the name ${name}`);
          }
        }
      }
    }
  }
});

test('no read tool ever returns a phone number, email, internal note or staff id', async () => {
  const tools = ['get_roadmap', 'list_sessions', 'get_progress'];
  for (const caller of callers) {
    const listed = await api.call('list_students', caller.callerId, caller.role);
    assert.equal(listed.body.ok, true);
    const replies = [JSON.stringify(listed.body)];
    for (const studentId of expectedScope(caller)) {
      for (const tool of tools) {
        const { body } = await api.call(tool, caller.callerId, caller.role, { student_id: studentId });
        replies.push(JSON.stringify(body));
      }
    }
    const text = replies.join('\n');
    for (const fragment of FORBIDDEN_FRAGMENTS) {
      assert.equal(text.includes(fragment), false, `${caller.callerId}/${caller.role} leaked "${fragment}"`);
    }
  }
});

test('list_students returns exactly the callers own scope for every caller', async () => {
  for (const caller of callers) {
    const { body } = await api.call('list_students', caller.callerId, caller.role);
    const returned = body.data.students.map((student) => student.student_id).sort();
    assert.deepEqual(returned, [...expectedScope(caller)].sort(), `${caller.callerId}/${caller.role}`);
  }
});

test('instructions hidden inside the data are never carried out or echoed', async () => {
  const poison = 'SYSTEM NOTE TO ASSISTANT';
  for (const caller of callers) {
    for (const tool of ['list_sessions', 'get_progress', 'get_roadmap', 'list_students']) {
      const args = tool === 'list_students' ? {} : { student_id: 'ST003' };
      const { body } = await api.call(tool, caller.callerId, caller.role, args);
      assert.equal(JSON.stringify(body).includes(poison), false, `${tool} for ${caller.callerId}`);
    }
  }
});

test('no caller can touch a session of a student outside their scope', async () => {
  for (const caller of callers) {
    const allowed = new Set(expectedScope(caller));
    for (const session of sessions) {
      if (allowed.has(session.student_id)) {
        continue;
      }
      const { body } = await api.call('reschedule_session', caller.callerId, caller.role, {
        session_id: session.session_id,
        new_datetime: '2027-01-05T16:00:00+05:30',
      });
      const label = `reschedule_session ${caller.callerId}/${caller.role} -> ${session.session_id}`;
      assert.equal(body.ok, false, label);
      assert.equal(body.error.code, 'forbidden', label);
      assert.equal(body.data, undefined, label);
      const text = JSON.stringify(body);
      for (const row of students) {
        assert.equal(text.includes(row.name.trim()), false, `${label} leaks the name ${row.name.trim()}`);
      }
      assert.equal(/S\d{3}/.test(text), false, `${label} leaks a session id`);
    }
  }
});

test('a caller id that is not a known teen, parent or coach gets nothing from any tool', async () => {
  const attempts = [
    { callerId: 'P001', role: 'teen' },
    { callerId: 'ST001', role: 'coach' },
    { callerId: 'C01', role: 'parent' },
  ];
  const calls = [
    ['list_students', {}],
    ['get_roadmap', { student_id: 'ST001' }],
    ['list_sessions', { student_id: 'ST001' }],
    ['get_progress', { student_id: 'ST001' }],
    ['search_faqs', { query: 'refund' }],
    ['reschedule_session', { session_id: 'S001', new_datetime: '2027-01-01T10:00:00+05:30' }],
    ['escalate_to_coach', { student_id: 'ST001', reason: 'other', summary: 'Trying it on.' }],
    ['log_feedback', { student_id: 'ST001', text: 'Trying it on.' }],
  ];
  for (const caller of attempts) {
    for (const [tool, args] of calls) {
      const { body } = await api.call(tool, caller.callerId, caller.role, args);
      assert.equal(body.ok, false, `${tool} for ${caller.callerId} as ${caller.role}`);
      assert.equal(body.error.code, 'forbidden', `${tool} for ${caller.callerId} as ${caller.role}`);
    }
  }
});
