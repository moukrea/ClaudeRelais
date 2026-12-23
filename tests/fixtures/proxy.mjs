// Stands in front of a shared store: answers as release 0.21.0 does, or fails
// where a test asks for it. That release does not know how to withdraw a start,
// takes any edit for that, and does not compare the files of two tickets. This
// runs on a thread of its own: tests wait for their commands without an event
// loop.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

/**
 * `fail` names an action and which of its requests, counted from one, fails.
 * `late` names one and how long, in milliseconds, each of its requests waits.
 */
export async function proxy(t, url, { older = false, fail = {}, late = {} }) {
  const given = { workerData: { url, older, fail, late } };
  const worker = new Worker(fileURLToPath(import.meta.url), given);
  t.after(() => worker.terminate());
  const [port] = await once(worker, 'message');
  return 'http://127.0.0.1:' + port;
}
const seen = {};
function answer(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}
async function serve(req, res) {
  const { url, older, fail, late } = workerData;
  let body = '';
  for await (const part of req) body += part;
  const action = req.url.split('/').at(-1);
  seen[action] = (seen[action] ?? 0) + 1;
  if (fail[action] === seen[action]) return answer(res, 503, { error: 'Store unavailable' });
  if (late[action]) await new Promise((done) => setTimeout(done, late[action]));
  if (older && action === 'hold') return answer(res, 403, { error: 'Another device owns this claim' });
  const { rev, ...changes } = body ? JSON.parse(body) : {};
  const nothing = older && action === 'edit' && !Object.keys(changes).length;
  const there = await fetch(url + (nothing ? req.url.replace(/edit$/, 'hold') : req.url), {
    method: req.method,
    headers: { authorization: req.headers.authorization ?? '', 'content-type': 'application/json' },
    body: req.method === 'POST' ? JSON.stringify({ ...changes, rev }) : undefined,
  });
  const text = await there.text();
  const known = (key, value) => (older && key === 'overlap' ? undefined : value);
  answer(res, there.status, JSON.parse(text, known));
}
if (!isMainThread) {
  const server = createServer((req, res) =>
    serve(req, res).catch((e) => answer(res, 500, { error: String(e) })),
  );
  server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port));
}
