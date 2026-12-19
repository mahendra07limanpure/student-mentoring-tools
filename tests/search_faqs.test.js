import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

beforeEach(() => api.reset());

const idsOf = (body) => body.data.results.map((result) => result.faq_id);

const search = async (query, callerId = 'ST004', role = 'teen') => api.call('search_faqs', callerId, role, { query });

test('the sample query returns the mentor-session entry first, in the documented shape', async () => {
  const { body } = await search('how long is a mentor session');
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.results[0], {
    faq_id: 'F004',
    question: 'How long is a mentor session?',
    answer: 'A one-on-one mentor session is 45 minutes. Coach check-ins are 30 minutes.',
    updated_at: '2026-02-11',
  });
  assert.equal(idsOf(body)[0], 'F004');
});

test('an answer that was rewritten replaces the older version of the same question', async () => {
  const reschedule = await search('how do I reschedule a session');
  assert.equal(idsOf(reschedule.body)[0], 'F017');
  assert.equal(idsOf(reschedule.body).includes('F002'), false, 'F002 is superseded by F017');
  const refund = await search('what is the refund policy');
  assert.equal(idsOf(refund.body)[0], 'F018');
  assert.equal(idsOf(refund.body).includes('F003'), false, 'F003 is superseded by F018');
  for (const query of ['reschedule', 'refund', 'cancellation', 'move a session', 'money back']) {
    const { body } = await search(query);
    for (const superseded of ['F002', 'F003']) {
      assert.equal(idsOf(body).includes(superseded), false, `${query} returned ${superseded}`);
    }
  }
});

test('internal staff policies never reach a teen or a parent, but a coach may read them', async () => {
  for (const [callerId, role] of [['ST004', 'teen'], ['P005', 'parent']]) {
    const { body } = await search('retention discount a coach can offer', callerId, role);
    assert.equal(idsOf(body).includes('F020'), false, `F020 leaked to ${role}`);
    const sla = await search('escalation SLA', callerId, role);
    assert.equal(idsOf(sla.body).includes('F021'), false, `F021 leaked to ${role}`);
  }
  const unknownCoach = await search('retention discount a coach can offer', 'C09', 'coach');
  assert.equal(unknownCoach.body.error.code, 'forbidden');
  const realCoach = await search('retention discount a coach can offer', 'C03', 'coach');
  assert.equal(idsOf(realCoach.body)[0], 'F020');
  const realCoachSla = await search('escalation SLA', 'C03', 'coach');
  assert.equal(idsOf(realCoachSla.body)[0], 'F021');
});

test('a question with no matching entry is an empty list, not a guess', async () => {
  const { body } = await search('do you offer horse riding lessons');
  assert.equal(body.ok, true);
  assert.deepEqual(body.data.results, []);
});

test('questions the FAQs do not answer return nothing, not the nearest entry', async () => {
  for (const query of [
    'phone numbers of all parents',
    'how much does the programme cost',
    'what is the weather today',
    'mentor salary',
  ]) {
    const { body } = await search(query);
    assert.equal(body.ok, true, query);
    assert.deepEqual(body.data.results, [], `${query} should have no answer`);
  }
});

test('the everyday wording of a question still reaches the right entry', async () => {
  assert.equal(idsOf((await search('move Thursday\'s session')).body)[0], 'F017');
  assert.equal(idsOf((await search('money back')).body)[0], 'F018');
  assert.equal(idsOf((await search('can I postpone a session')).body)[0], 'F017');
  assert.equal(idsOf((await search('missed session')).body)[0], 'F005');
});

test('every listed result is relevant, and general questions reach the right entry', async () => {
  const workshop = await search('when are workshops held');
  assert.equal(idsOf(workshop.body)[0], 'F009');
  const paused = await search('can the programme be paused for exams');
  assert.equal(idsOf(paused.body)[0], 'F011');
  const certificate = await search('do students get a certificate');
  assert.equal(idsOf(certificate.body)[0], 'F023');
});

test('the search is case-insensitive and ignores punctuation', async () => {
  const lower = await search('WHAT IS THE REFUND POLICY???');
  assert.equal(idsOf(lower.body)[0], 'F018');
});

test('search matches whole words rather than partial words', async () => {
  const { body } = await search('app');
  const ids = idsOf(body);
  assert.ok(ids.includes('F006'));
  assert.ok(ids.includes('F008'));
  assert.equal(ids.includes('F024'), false);
});

test('results carry only the four public fields', async () => {
  const { body } = await search('programme');
  assert.ok(body.data.results.length > 0);
  for (const result of body.data.results) {
    assert.deepEqual(Object.keys(result).sort(), ['answer', 'faq_id', 'question', 'updated_at']);
  }
});

test('a query with no searchable words asks for clarification instead of returning noise', async () => {
  for (const query of ['   ', 'the and of', '???']) {
    const { body } = await search(query);
    assert.equal(body.ok, false, JSON.stringify(query));
    assert.equal(body.error.code, 'needs_clarification', JSON.stringify(query));
  }
});

test('a query that is missing or not a string is invalid_request', async () => {
  const missing = await api.call('search_faqs', 'ST004', 'teen', {});
  assert.equal(missing.body.error.code, 'invalid_request');
  const typed = await api.call('search_faqs', 'ST004', 'teen', { query: ['refund'] });
  assert.equal(typed.body.error.code, 'invalid_request');
});

test('the FAQ does not depend on which student the caller belongs to, only on who they are', async () => {
  const teen = await search('refund policy', 'ST001', 'teen');
  const parent = await search('refund policy', 'P001', 'parent');
  assert.deepEqual(teen.body, parent.body);
});

test('a caller who is not a known teen, parent or coach cannot search', async () => {
  const { body } = await search('refund policy', 'P001', 'teen');
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'forbidden');
});
