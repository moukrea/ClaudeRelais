// Errors the service reports to its callers.
//
// Every refusal carries an HTTP status, a stable machine-readable code and a
// message for people. The API sends them as { "error": { "code", "message" } };
// the command line prints "error: <code>: <message>".

export class ToolshedError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ToolshedError';
    this.status = status;
    this.code = code;
  }
}

export function invalidInput(message) {
  return new ToolshedError(400, 'invalid_input', message);
}

export function notFound(kind, id) {
  return new ToolshedError(404, 'not_found', `${kind} ${id} does not exist`);
}

export function conflict(code, message) {
  return new ToolshedError(409, code, message);
}

// What a caller gets to see of any error. Anything that is not one of ours is
// reported as a plain internal error: its details stay in the server log.
export function describeError(error) {
  if (error instanceof ToolshedError) {
    return { status: error.status, code: error.code, message: error.message };
  }
  return { status: 500, code: 'internal_error', message: 'Something went wrong' };
}
