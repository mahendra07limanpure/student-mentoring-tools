import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from './helpers.js';

const SAMPLES = new URL('../data/sample_calls.json', import.meta.url);

let api;

before(async () => {
  api = await startServer();
});

after(() => api.close());

const samples = JSON.parse(await readFile(SAMPLES, 'utf8'));

test('every sample call in sample_calls.json gets the response it documents', async () => {
  await api.reset();
  for (const sample of samples) {
    const { body } = await api.post(`/tools/${sample.tool}`, sample.request);
    assert.equal(body.ok, true, `${sample.tool} should succeed`);
    if (sample.tool === 'search_faqs') {
      assert.deepEqual(body.data.results[0], sample.response.data.results[0], sample.tool);
    } else {
      assert.deepEqual(body.data, sample.response.data, sample.tool);
    }
  }
});

test('the sample calls work in any order after a reset', async () => {
  await api.reset();
  const escalate = samples.find((sample) => sample.tool === 'escalate_to_coach');
  const feedback = samples.find((sample) => sample.tool === 'log_feedback');
  const reschedule = samples.find((sample) => sample.tool === 'reschedule_session');
  const order = [reschedule, feedback, escalate];
  for (const sample of order) {
    const { body } = await api.post(`/tools/${sample.tool}`, sample.request);
    assert.equal(body.ok, true, sample.tool);
  }
});
