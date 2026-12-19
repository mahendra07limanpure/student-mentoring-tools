import { createApp } from '../src/server.js';
import { reset } from '../src/store.js';

export async function startServer() {
  await reset();
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();

  const rawTyped = (method, path, contentType, text) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'content-type': contentType },
      body: text,
    });

  const request = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  return {
    base: `http://127.0.0.1:${port}`,
    post: (path, body) => request('POST', path, body),
    get: (path) => request('GET', path),
    raw: (method, path, text) => rawTyped(method, path, 'application/json', text),
    rawTyped: (method, path, contentType, text) => rawTyped(method, path, contentType, text),
    call: (tool, callerId, role, args = {}) =>
      request('POST', `/tools/${tool}`, { caller_id: callerId, role, args }),
    reset: () => request('POST', '/reset'),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
