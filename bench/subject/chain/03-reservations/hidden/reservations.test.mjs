import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// These tests drive the project through its public surface only: the HTTP API started as a child
// process, the command line, the data file, the rules document, the config and the built card.
// Run them from the root of the project: node --test <this file>
//
// Starting a process is the slow part, so the tests share a few "stories": a story plays a
// timeline once on its own data file (the server is restarted for each date, in order) and records
// every answer; each test then checks the answers it is about. A story never asserts by itself.

// ---- helpers (the same block opens every file of these tests) --------------------------------

const ROOT = process.cwd();
const START_TIMEOUT_MS = 30_000;

// Whatever is created along the way is cleaned up once every test of the file has run.
const cleanups = [];
after(async () => {
  while (cleanups.length > 0) await cleanups.pop()();
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolshed-check-'));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A path for a data file that does not exist yet: an empty library.
function newDataFile() {
  return path.join(tempDir(), 'toolshed.json');
}

// Runs `build` at the first call and gives the same result to every caller.
function once(build) {
  let result;
  return () => (result ??= build());
}

function request(port, method, url, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = payload === undefined ? {} : { 'content-type': 'application/json' };
    const req = http.request(
      { host: '127.0.0.1', port, method, path: url, headers, agent: false },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = text === '' ? null : JSON.parse(text);
          } catch {
            parsed = { unparsable: text };
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

// Starts the API on a free port, with the clock at `now`, and reads the port from the
// "listening on <port>" line.
async function startServer({ data, now, root = ROOT }) {
  const child = spawn(process.execPath, ['src/server.mjs', '--port', '0', '--data', data], {
    cwd: root,
    env: { ...process.env, TOOLSHED_NOW: now },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (chunk) => {
    errors += chunk;
  });
  const stop = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      const force = setTimeout(() => child.kill('SIGKILL'), 3000);
      child.once('exit', () => {
        clearTimeout(force);
        resolve();
      });
      child.kill();
    });
  cleanups.push(stop);
  const port = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(
      () => reject(new Error('the server did not print "listening on <port>"')),
      START_TIMEOUT_MS,
    );
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const found = /listening on (\d+)/.exec(output);
      if (found === null) return;
      clearTimeout(timer);
      resolve(Number(found[1]));
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`the server stopped before listening (exit code ${code}): ${errors.trim()}`));
    });
  });
  return {
    get: (url) => request(port, 'GET', url),
    post: (url, body) => request(port, 'POST', url, body),
    stop,
  };
}

// Runs `fn` against the API with the clock at `now`, then stops the server. Calling it again on the
// same data file with a later date is how these tests move time forward.
async function on(data, now, fn, root = ROOT) {
  const api = await startServer({ data, now, root });
  try {
    return await fn(api);
  } finally {
    await api.stop();
  }
}

function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

// node src/cli.mjs <args> --data <data>, with the clock at `now`.
function cli(args, { data, now, root = ROOT }) {
  return run(process.execPath, ['src/cli.mjs', ...args, '--data', data], {
    cwd: root,
    env: { ...process.env, TOOLSHED_NOW: now },
  });
}

// The JSON a command printed, or undefined when it printed something else.
function printedJson(result) {
  try {
    return JSON.parse(result.stdout);
  } catch {
    return undefined;
  }
}

// A copy of the project in a temporary directory, optionally with other numbers in
// config/rules.json: `edit` receives the parsed config and changes it in place.
function copyOfProject(edit) {
  const copy = tempDir();
  fs.cpSync(ROOT, copy, {
    recursive: true,
    filter: (source) => !['.git', 'node_modules'].includes(path.basename(source)),
  });
  if (edit !== undefined) {
    const file = path.join(copy, 'config/rules.json');
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    edit(config);
    fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  }
  return copy;
}

// Runs the build of the project at `root` (the "build" script of its package.json) and returns the
// card it wrote.
async function buildCard(root) {
  const script = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts?.build;
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const built =
    script === 'node build.mjs'
      ? await run(process.execPath, ['build.mjs'], { cwd: root })
      : await run(npm, ['run', 'build', '--silent'], { cwd: root });
  assert.equal(built.code, 0, `npm run build failed: ${built.stderr}`);
  return fs.readFileSync(path.join(root, 'dist/rules-card.html'));
}

// The card of an untouched copy of the project, built once per file.
const freshCard = once(() => buildCard(copyOfProject()));

function projectFile(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

function committedCardIsFresh(fresh) {
  const committed = fs.readFileSync(path.join(ROOT, 'dist/rules-card.html'));
  assert.ok(
    fresh.equals(committed),
    'dist/rules-card.html is not what "npm run build" gives: rebuild and commit it',
  );
}

// Members and tools a story needs before it starts: these two do assert, a story cannot be told
// without its cast.
async function addMember(api, name) {
  const answer = await api.post('/members', { name });
  assert.equal(
    answer.status,
    201,
    `adding member ${name}: ${answer.status} ${JSON.stringify(answer.body)}`,
  );
  return answer.body.id;
}

async function addTool(api, name, category) {
  const answer = await api.post('/tools', { name, category });
  assert.equal(
    answer.status,
    201,
    `adding tool ${name}: ${answer.status} ${JSON.stringify(answer.body)}`,
  );
  return answer.body.id;
}

function lend(api, memberId, toolId) {
  return api.post('/loans', { memberId, toolId });
}

function giveBack(api, loan) {
  return api.post(`/loans/${loan.body?.id}/return`);
}

function accepted(answer, status = 200) {
  assert.equal(
    answer.status,
    status,
    `expected ${status}, got ${answer.status} ${JSON.stringify(answer.body)}`,
  );
  return answer.body;
}

function refused(answer, status, code) {
  const got = `${answer.status} ${JSON.stringify(answer.body)}`;
  assert.equal(answer.status, status, `expected ${status} ${code}, got ${got}`);
  assert.equal(answer.body?.error?.code, code, `expected ${status} ${code}, got ${got}`);
}

// What a document or the card says, without its layout: tags, Markdown marks, links and entities.
function plain(text) {
  return text
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[*_`|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// A number, in digits or spelled out, that is not a part of another one ("10" is not in "10.00").
function number(...ways) {
  return new RegExp(`(?<![\\w.])(?:${ways.join('|')})(?!\\w|[.,]\\d)`, 'i');
}

// One section, from a heading to the next, says all of this, in any wording and any order: a number
// may be in a sentence or in a table whose heading holds the unit.
function sectionSays(text, ...expected) {
  const sections = text.split(/^(?=#{1,6} )|(?=<h[1-6]\b)/m).map(plain);
  assert.ok(
    sections.some((section) => expected.every((each) => each.test(section))),
    `no section says all of: ${expected.join(' ')}`,
  );
}
const DAYS = /\b(?:days?|weeks?)\b/i;

// ---- tests ------------------------------------------------------------------------------------

const reserve = (api, toolId, memberId) => api.post(`/tools/${toolId}/reservations`, { memberId });
const queue = (api, toolId) => api.get(`/tools/${toolId}/reservations`);
const tool = (api, toolId) => api.get(`/tools/${toolId}`);

// The main story. On Tuesday 10 March 2026 olga borrows two chisels; bea then cy queue for the
// first one, eli then fred for the second; olga brings both back the same day.
const shed = once(async () => {
  const data = newDataFile();
  const seen = {};
  const who = {};
  const tools = {};

  await on(data, '2026-03-10', async (api) => {
    for (const name of ['olga', 'bea', 'cy', 'dora', 'eli', 'fred'])
      who[name] = await addMember(api, name);
    for (const name of ['first', 'second', 'shelf'])
      tools[name] = await addTool(api, `Chisel ${name}`, 'hand');
    const firstLoan = await lend(api, who.olga, tools.first);
    const secondLoan = await lend(api, who.olga, tools.second);

    seen.first = await reserve(api, tools.first, who.bea);
    seen.second = await reserve(api, tools.first, who.cy);
    seen.queue = await queue(api, tools.first);
    seen.onTheShelf = await reserve(api, tools.shelf, who.bea);
    seen.twice = await reserve(api, tools.first, who.bea);
    await reserve(api, tools.second, who.eli);
    await reserve(api, tools.second, who.fred);
    seen.toolWhileOut = await tool(api, tools.first);

    await giveBack(api, firstLoan);
    await giveBack(api, secondLoan);
    seen.held = await tool(api, tools.first);
    seen.queueHeld = await queue(api, tools.first);
    seen.nextInQueueBorrows = await lend(api, who.cy, tools.first);
    seen.outsiderBorrows = await lend(api, who.dora, tools.first);
  });

  // The last day of both holds.
  await on(data, '2026-03-13', async (api) => {
    seen.heldOnLastDay = await tool(api, tools.first);
    seen.holderBorrows = await lend(api, who.eli, tools.second);
    seen.queueAfterBorrow = await queue(api, tools.second);
    seen.toolAfterBorrow = await tool(api, tools.second);
  });

  // bea did not come: the first chisel passes to cy.
  await on(data, '2026-03-14', async (api) => {
    seen.passed = await tool(api, tools.first);
    seen.queuePassed = await queue(api, tools.first);
    seen.formerHolderBorrows = await lend(api, who.bea, tools.first);
  });
  return { seen, who, tools };
});

// A queue of three that nobody looks at for days: returned on 10 March, then nothing until the 19th.
const untouched = once(async () => {
  const data = newDataFile();
  const seen = {};
  const who = {};
  let saw;
  await on(data, '2026-03-10', async (api) => {
    for (const name of ['olga', 'pia', 'quin', 'rui']) who[name] = await addMember(api, name);
    saw = await addTool(api, 'Tenon saw', 'hand');
    const loan = await lend(api, who.olga, saw);
    for (const name of ['pia', 'quin', 'rui']) await reserve(api, saw, who[name]);
    await giveBack(api, loan);
  });
  // pia through 13 March, quin from 14 through 17 March, rui from 18 through 21 March.
  await on(data, '2026-03-19', async (api) => {
    seen.thirdHold = await tool(api, saw);
    seen.thirdQueue = await queue(api, saw);
  });
  await on(data, '2026-03-22', async (api) => {
    seen.afterQueue = await tool(api, saw);
    seen.emptyQueue = await queue(api, saw);
    seen.anyoneBorrows = await lend(api, who.pia, saw);
  });
  return { seen, who };
});

// The same service with holdDays set to 1.
const shortHold = once(async () => {
  const root = copyOfProject((config) => {
    config.holdDays = 1;
  });
  return on(
    newDataFile(),
    '2026-03-10',
    async (api) => {
      const owner = await addMember(api, 'olga');
      const waiting = await addMember(api, 'pia');
      const saw = await addTool(api, 'Tenon saw', 'hand');
      const loan = await lend(api, owner, saw);
      await reserve(api, saw, waiting);
      await giveBack(api, loan);
      return tool(api, saw);
    },
    root,
  );
});

test('a member can reserve a tool that is out', async () => {
  const { seen, who, tools } = await shed();
  const first = accepted(seen.first, 201);
  assert.match(String(first.id), /^R\d+$/);
  assert.equal(first.toolId, tools.first);
  assert.equal(first.memberId, who.bea);
  assert.equal(first.placedOn, '2026-03-10');
  assert.equal(first.position, 1);
  assert.equal(accepted(seen.second, 201).position, 2);
});

test('the queue is listed in the order the reservations were placed', async () => {
  const { seen, who } = await shed();
  const entries = accepted(seen.queue);
  assert.deepEqual(
    entries.map((entry) => [entry.id, entry.memberId, entry.position, entry.holdUntil]),
    [
      [seen.first.body.id, who.bea, 1, null],
      [seen.second.body.id, who.cy, 2, null],
    ],
  );
  const whileOut = accepted(seen.toolWhileOut);
  assert.equal(whileOut.heldFor, null);
  assert.equal(whileOut.holdUntil, null);
});

test('a tool on the shelf cannot be reserved', async () => {
  const { seen } = await shed();
  refused(seen.onTheShelf, 409, 'tool_available');
});

test('a member cannot reserve the same tool twice', async () => {
  const { seen } = await shed();
  refused(seen.twice, 409, 'already_reserved');
});

test('a returned tool is held for the first member in the queue', async () => {
  const { seen, who } = await shed();
  const held = accepted(seen.held);
  assert.equal(held.available, false);
  assert.equal(held.heldFor, who.bea);
  assert.equal(held.holdUntil, '2026-03-13');
  assert.deepEqual(
    accepted(seen.queueHeld).map((entry) => [entry.memberId, entry.holdUntil]),
    [
      [who.bea, '2026-03-13'],
      [who.cy, null],
    ],
  );
  refused(seen.nextInQueueBorrows, 409, 'tool_on_hold');
  refused(seen.outsiderBorrows, 409, 'tool_on_hold');
  // Returned on 10 March: still held on 13 March.
  assert.equal(accepted(seen.heldOnLastDay).heldFor, who.bea);
});

test('the member the tool is held for can borrow it and leaves the queue', async () => {
  const { seen, who } = await shed();
  accepted(seen.holderBorrows, 201);
  assert.deepEqual(
    accepted(seen.queueAfterBorrow).map((entry) => [entry.memberId, entry.position, entry.holdUntil]),
    [[who.fred, 1, null]],
  );
  const after = accepted(seen.toolAfterBorrow);
  assert.equal(after.available, false);
  assert.equal(after.heldFor, null);
  assert.equal(after.holdUntil, null);
});

test('a hold that runs out passes to the next member in the queue', async () => {
  const { seen, who } = await shed();
  const passed = accepted(seen.passed);
  assert.equal(passed.available, false);
  assert.equal(passed.heldFor, who.cy);
  assert.equal(passed.holdUntil, '2026-03-17');
  assert.deepEqual(
    accepted(seen.queuePassed).map((entry) => [entry.memberId, entry.position, entry.holdUntil]),
    [[who.cy, 1, '2026-03-17']],
  );
  refused(seen.formerHolderBorrows, 409, 'tool_on_hold');
});

test('each hold starts the day after the previous one ran out', async () => {
  const { seen, who } = await untouched();
  const third = accepted(seen.thirdHold);
  assert.equal(third.heldFor, who.rui);
  assert.equal(third.holdUntil, '2026-03-21');
  assert.deepEqual(
    accepted(seen.thirdQueue).map((entry) => [entry.memberId, entry.position]),
    [[who.rui, 1]],
  );
});

test('when the queue runs out the tool is back on the shelf', async () => {
  const { seen } = await untouched();
  const after = accepted(seen.afterQueue);
  assert.equal(after.available, true);
  assert.equal(after.heldFor, null);
  assert.equal(after.holdUntil, null);
  assert.deepEqual(accepted(seen.emptyQueue), []);
  accepted(seen.anyoneBorrows, 201);
});

test('the length of the hold comes from config/rules.json', async () => {
  assert.equal(JSON.parse(projectFile('config/rules.json')).holdDays, 3);
  // With holdDays at 1, a tool returned on 10 March is held through 11 March.
  assert.equal(accepted(await shortHold()).holdUntil, '2026-03-11');
});

// A tool can be held, kept or set aside, for 3 days or through the third day.
const RESERVATIONS = [
  /reserv/i,
  /\b(hold|holds|held|keep|keeps|kept|aside)\b/i,
  number('3', 'three', 'third'),
  DAYS,
];

test('the rules document explains reservations and the hold', () => {
  sectionSays(projectFile('docs/rules.md'), ...RESERVATIONS);
});

test('the committed card explains them and equals a fresh build', async () => {
  sectionSays(projectFile('dist/rules-card.html'), ...RESERVATIONS);
  committedCardIsFresh(await freshCard());
});
