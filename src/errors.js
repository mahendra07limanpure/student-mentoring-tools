const CODES = ['forbidden', 'not_found', 'invalid_request', 'needs_clarification'];

export class ToolError extends Error {
  constructor(code, message) {
    if (!CODES.includes(code)) {
      throw new Error(`unknown error code: ${code}`);
    }
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

export const forbidden = (message) => new ToolError('forbidden', message);
export const notFound = (message) => new ToolError('not_found', message);
export const invalidRequest = (message) => new ToolError('invalid_request', message);
export const needsClarification = (message) => new ToolError('needs_clarification', message);
