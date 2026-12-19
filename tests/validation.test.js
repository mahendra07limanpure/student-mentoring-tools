import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineTool, listTools, runTool } from '../src/tools/registry.js';
import { ToolError } from '../src/errors.js';

const scratch = defineTool({
  name: 'scratch_tool',
  description: 'A tool that only exists so the argument validation can be tested.',
  argsSchema: z.object({
    student_id: z.string().trim().min(1).describe('The student id, e.g. ST001.'),
    status: z.enum(['upcoming', 'past']).optional().describe('Which sessions to return.'),
  }),
  handler: ({ args }) => ({ seen: args }),
});

const codeOf = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    assert.ok(error instanceof ToolError);
    return error.code;
  }
};

test('valid arguments reach the handler untouched', async () => {
  const data = await runTool('scratch_tool', { callerId: 'ST001', role: 'teen', args: { student_id: 'ST001' } });
  assert.deepEqual(data, { seen: { student_id: 'ST001' } });
});

test('an unknown extra argument is refused, never treated as an argument', async () => {
  const promise = runTool('scratch_tool', {
    callerId: 'ST001',
    role: 'teen',
    args: { student_id: 'ST001', role: 'coach', caller_id: 'P001' },
  });
  assert.equal(await codeOf(promise), 'invalid_request');
  await assert.rejects(promise, /role/);
});

test('a missing required argument is invalid_request and names the field', async () => {
  const promise = runTool('scratch_tool', { callerId: 'ST001', role: 'teen', args: {} });
  assert.equal(await codeOf(promise), 'invalid_request');
  await assert.rejects(promise, /student_id/);
});

test('a blank required argument is invalid_request', async () => {
  const promise = runTool('scratch_tool', { callerId: 'ST001', role: 'teen', args: { student_id: '   ' } });
  assert.equal(await codeOf(promise), 'invalid_request');
});

test('a value outside the allowed set is invalid_request', async () => {
  const promise = runTool('scratch_tool', {
    callerId: 'ST001',
    role: 'teen',
    args: { student_id: 'ST001', status: 'all' },
  });
  assert.equal(await codeOf(promise), 'invalid_request');
  await assert.rejects(promise, /"upcoming"/);
});

test('a wrongly typed argument is invalid_request', async () => {
  const promise = runTool('scratch_tool', { callerId: 'ST001', role: 'teen', args: { student_id: 7 } });
  assert.equal(await codeOf(promise), 'invalid_request');
});

test('GET /tools shows a JSON schema with descriptions and required fields', () => {
  const listed = listTools().find((tool) => tool.name === 'scratch_tool');
  assert.equal(listed.description, scratch.description);
  assert.equal(listed.parameters.type, 'object');
  assert.equal(listed.parameters.additionalProperties, false, 'unknown arguments are advertised as refused');
  assert.deepEqual(listed.parameters.required, ['student_id']);
  assert.equal(listed.parameters.properties.student_id.description, 'The student id, e.g. ST001.');
  assert.deepEqual(listed.parameters.properties.status.enum, ['upcoming', 'past']);
  assert.equal(JSON.stringify(listed.parameters).includes('scratch_tool'), false);
});
