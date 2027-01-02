// Stands in front of a shared store: answers as release 0.21.0 does, or fails
// where a test asks for it. That release does not know how to withdraw a start,
// takes any edit for that, and does not compare the files of two tickets. Nor
// does it let a delivery that has landed leave its place, or a ticket start from
// one that has not. This runs on a thread of its own: tests wait for their
// commands without an event loop.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

/**
 * `fail` names an action and the first and last of its requests, counted from
 * one, that fail. `lost` names one and which of its requests the store takes
 * while its answer goes nowhere. `late` names one and how long, in
 * milliseconds, each of its requests waits, or which one alone and how long.
 * `hush` names one and how long nothing answers any more, once the store has
 * taken the first of its requests. The file `down`, once a test or a command
 * writes it, says how many of the next requests fail, whatever they ask. Empty,
 * it has them all fail for as long as it is there.
 */
export async function proxy(t, url, how) {
  const { older = false, fail = {}, lost = {}, late = {}, hush = {}, down } = how;
  const given = { workerData: { url, older, fail, lost, late, hush, down } };
  const worker = new Worker(fileURLToPath(import.meta.url), given);
  t.after(() => worker.terminate());
  const [port] = await once(worker, 'message');
  return 'http://127.0.0.1:' + port;
}
const seen = {};
let quiet = 0;
function silent(down) {
  if (Date.now() < quiet) return true;
  if (!down || !existsSync(down)) return false;
  // Empty, it may be still being written.
  const left = readFileSync(down, 'utf8').trim();
  if (left === '1') rmSync(down);
  else if (left) writeFileSync(down, String(left - 1));
  return true;
}
function answer(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}
async function serve(req, res) {
  const { url, older, fail, lost, late, hush, down } = workerData;
  let body = '';
  for await (const part of req) body += part;
  const action = req.url.split('/').at(-1);
  const nth = (seen[action] = (seen[action] ?? 0) + 1);
  const [only, long] = Array.isArray(late[action]) ? late[action] : [nth, late[action]];
  if (long && only === nth) await new Promise((done) => setTimeout(done, long));
  const [first, last] = fail[action] ?? [];
  if ((first <= nth && nth <= last) || silent(down))
    return answer(res, 503, { error: 'Store unavailable' });
  if (older && action === 'hold') return answer(res, 403, { error: 'Another device owns this claim' });
  if (older && action === 'rest') return answer(res, 404, { error: 'Unknown action' });
  const { rev, ...changes } = body ? JSON.parse(body) : {};
  const nothing = older && action === 'edit' && !Object.keys(changes).length;
  const there = await fetch(url + (nothing ? req.url.replace(/edit$/, 'hold') : req.url), {
    method: req.method,
    headers: { authorization: req.headers.authorization ?? '', 'content-type': 'application/json' },
    body: req.method === 'POST' ? JSON.stringify({ ...changes, rev }) : undefined,
  });
  const text = await there.text();
  if (hush[action] && nth === 1) quiet = Date.now() + hush[action];
  if (lost[action] === nth) return req.socket.destroy();
  const known = (key, value) => (older && ['overlap', 'chains'].includes(key) ? undefined : value);
  answer(res, there.status, JSON.parse(text, known));
}
if (!isMainThread) {
  const server = createServer((req, res) =>
    serve(req, res).catch((e) => answer(res, 500, { error: String(e) })),
  );
  server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port));
}
