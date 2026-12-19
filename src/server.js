import express from 'express';
import { ToolError, invalidRequest } from './errors.js';
import { reset } from './store.js';
import { listTools, runTool } from './tools/index.js';

const ROLES = ['teen', 'parent', 'coach'];

function readEnvelope(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidRequest('The request body must be a JSON object with "caller_id", "role" and "args".');
  }
  const { caller_id: callerId, role, args = {} } = body;
  if (typeof callerId !== 'string' || callerId.trim() === '') {
    throw invalidRequest('"caller_id" is required and must be a non-empty string.');
  }
  if (!ROLES.includes(role)) {
    throw invalidRequest(`"role" is required and must be one of: ${ROLES.join(', ')}.`);
  }
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw invalidRequest('"args" must be a JSON object.');
  }
  return { callerId, role, args };
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb', type: () => true }));

  app.get('/tools', (req, res) => {
    const tools = listTools();
    // The same list under both readings of the brief: inside the envelope and beside it.
    res.json({ ok: true, data: { tools }, tools });
  });

  app.post('/tools/:name', async (req, res) => {
    const { callerId, role, args } = readEnvelope(req.body);
    const data = await runTool(req.params.name, { callerId, role, args });
    res.json({ ok: true, data });
  });

  app.post('/reset', async (req, res) => {
    await reset();
    res.json({ ok: true, data: { reset: true } });
  });

  app.use((req, res) => {
    res.status(404).json({ ok: false, error: { code: 'not_found', message: `No route for ${req.method} ${req.path}.` } });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }
    if (error instanceof ToolError) {
      return res.json({ ok: false, error: { code: error.code, message: error.message } });
    }
    if (error instanceof SyntaxError || error.type === 'entity.parse.failed') {
      return res.json({ ok: false, error: { code: 'invalid_request', message: 'The request body is not valid JSON.' } });
    }
    if (error.type === 'entity.too.large') {
      return res.json({ ok: false, error: { code: 'invalid_request', message: 'The request body is too large.' } });
    }
    console.error(error);
    return res.status(500).json({
      ok: false,
      error: { code: 'invalid_request', message: 'The request could not be processed. Please try again.' },
    });
  });

  return app;
}
