import { describeError, invalidInput } from '../errors.mjs';

// Reading requests and writing answers. Everything is JSON, in and out.

const MAX_BODY_BYTES = 64 * 1024;

export function sendJson(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  });
  response.end(text);
}

export function sendError(response, error) {
  const { status, code, message } = describeError(error);
  sendJson(response, status, { error: { code, message } });
}

// Resolves to the parsed body, or to undefined when the request has none.
export function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(invalidInput('The request body is too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('error', reject);
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (text === '') {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(invalidInput('The request body is not valid JSON'));
      }
    });
  });
}
