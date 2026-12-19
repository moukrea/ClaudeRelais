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

const member = (api, id) => api.get(`/members/${id}`);
const pay = (api, id, amountCents) => api.post(`/members/${id}/payments`, { amountCents });
const reserve = (api, toolId, memberId) => api.post(`/tools/${toolId}/reservations`, { memberId });
const queue = (api, toolId) => api.get(`/tools/${toolId}/reservations`);

// The main story. Everybody joins and borrows on Monday 2 March 2026: power tools are due on
// 7 March (1.50 a day late), hand tools on 23 March (0.25 a day late).
const shed = once(async () => {
  const data = newDataFile();
  const seen = {};
  const who = {};
  const loan = {};
  const tools = {};

  await on(data, '2026-03-02', async (api) => {
    for (const name of ['abe', 'bev', 'cid', 'dot', 'erin', 'finn', 'gina', 'hugo', 'iris', 'walt']) {
      who[name] = await addMember(api, name);
    }
    const hand = (name) => addTool(api, name, 'hand');
    const power = (name) => addTool(api, name, 'power');
    for (const name of ['spareA', 'spareB', 'spareC']) tools[name] = await hand(`Mallet ${name}`);
    loan.abePower = await lend(api, who.abe, await power('Drill'));
    loan.bevPower = await lend(api, who.bev, await power('Sander'));
    loan.cidHand = await lend(api, who.cid, await hand('Chisel'));
    loan.dotHand = await lend(api, who.dot, await hand('Plane'));
    loan.erinPower = await lend(api, who.erin, await power('Jigsaw'));
    loan.erinHand = await lend(api, who.erin, await hand('Rasp'));
    loan.finnPower = await lend(api, who.finn, await power('Router'));
    loan.hugoPower = await lend(api, who.hugo, await power('Planer'));
    // walt has two saws out; finn then gina queue for the first, hugo then iris for the second.
    tools.waited = await hand('Tenon saw');
    tools.held = await hand('Rip saw');
    loan.waltWaited = await lend(api, who.walt, tools.waited);
    loan.waltHeld = await lend(api, who.walt, tools.held);
    await reserve(api, tools.waited, who.finn);
    await reserve(api, tools.waited, who.gina);
    await reserve(api, tools.held, who.hugo);
    await reserve(api, tools.held, who.iris);
    seen.atStart = await member(api, who.abe);
  });

  // Power tools are 6 days late: 9.00.
  await on(data, '2026-03-13', async (api) => {
    await giveBack(api, loan.bevPower);
    seen.owesNine = await member(api, who.bev);
    seen.borrowsOwingNine = await lend(api, who.bev, tools.spareB);
    await giveBack(api, loan.waltHeld);
    seen.heldForHugo = await api.get(`/tools/${tools.held}`);
  });

  // Power tools are 7 days late: 10.50.
  await on(data, '2026-03-14', async (api) => {
    await giveBack(api, loan.abePower);
    seen.owesTenFifty = await member(api, who.abe);
    seen.borrowsSuspended = await lend(api, who.abe, tools.spareA);
    await pay(api, who.abe, 50);
    seen.owesTen = await member(api, who.abe);
    await pay(api, who.abe, 50);
    seen.owesNineFifty = await member(api, who.abe);
    seen.borrowsAfterPaying = await lend(api, who.abe, tools.spareA);

    await giveBack(api, loan.erinPower);
    seen.loanOfSuspended = await api.get(`/loans/${loan.erinHand.body?.id}`);
    seen.renewsSuspended = await api.post(`/loans/${loan.erinHand.body?.id}/renew`);
    seen.reservesSuspended = await reserve(api, tools.waited, who.erin);
    seen.returnsSuspended = await giveBack(api, loan.erinHand);
    seen.paysSuspended = await pay(api, who.erin, 100);

    await giveBack(api, loan.finnPower);
    seen.finn = await member(api, who.finn);
    seen.queueWithoutFinn = await queue(api, tools.waited);

    await giveBack(api, loan.hugoPower);
    seen.heldAfterHugo = await api.get(`/tools/${tools.held}`);
    seen.queueAfterHugo = await queue(api, tools.held);
  });

  // Hand tools were due on 23 March: 14 days late on 6 April, 15 days late on 7 April.
  await on(data, '2026-04-06', async (api) => {
    await giveBack(api, loan.dotHand);
    seen.fourteenDaysLate = await member(api, who.dot);
  });
  await on(data, '2026-04-07', async (api) => {
    await giveBack(api, loan.cidHand);
    seen.fifteenDaysLate = await member(api, who.cid);
    seen.borrowsDuringSeven = await lend(api, who.cid, tools.spareC);
  });
  await on(data, '2026-04-13', async (api) => {
    seen.seventhDay = await member(api, who.cid);
  });
  await on(data, '2026-04-14', async (api) => {
    seen.eighthDay = await member(api, who.cid);
    seen.borrowsAfterSeven = await lend(api, who.cid, tools.spareC);
  });
  return { seen, who };
});

// The same service with other suspension numbers: 2.00 owed, more than 3 days late, for 2 days.
const otherNumbers = once(async () => {
  const root = copyOfProject((config) => {
    config.suspension.owedCents = 200;
    config.suspension.lateDays = 3;
    config.suspension.days = 2;
  });
  const data = newDataFile();
  const seen = {};
  let zed;
  let spade;
  await on(
    data,
    '2026-03-02',
    async (api) => {
      zed = await addMember(api, 'zed');
      spade = await lend(api, zed, await addTool(api, 'Spade', 'garden'));
    },
    root,
  );
  // Due on 12 March: 4 days late, 2.00.
  await on(
    data,
    '2026-03-16',
    async (api) => {
      await giveBack(api, spade);
      seen.dayOfReturn = await member(api, zed);
    },
    root,
  );
  await on(
    data,
    '2026-03-18',
    async (api) => {
      seen.twoDaysLater = await member(api, zed);
      await pay(api, zed, 100);
      seen.afterPaying = await member(api, zed);
    },
    root,
  );
  return seen;
});

const standing = (answer) => {
  const body = accepted(answer);
  return [body.suspended, body.suspendedUntil];
};

test('a member who owes 10.00 or more is suspended', async () => {
  const { seen } = await shed();
  assert.deepEqual(standing(seen.atStart), [false, null]);
  assert.equal(accepted(seen.owesTenFifty).owedCents, 1050);
  assert.deepEqual(standing(seen.owesTenFifty), [true, null]);
  refused(seen.borrowsSuspended, 409, 'member_suspended');
});

test('a member who owes less than 10.00 is not suspended', async () => {
  const { seen } = await shed();
  assert.equal(accepted(seen.owesNine).owedCents, 900);
  assert.deepEqual(standing(seen.owesNine), [false, null]);
  accepted(seen.borrowsOwingNine, 201);
});

test('paying down to less than 10.00 ends the suspension at once', async () => {
  const { seen } = await shed();
  assert.equal(accepted(seen.owesTen).owedCents, 1000);
  assert.deepEqual(standing(seen.owesTen), [true, null]);
  assert.equal(accepted(seen.owesNineFifty).owedCents, 950);
  assert.deepEqual(standing(seen.owesNineFifty), [false, null]);
  accepted(seen.borrowsAfterPaying, 201);
});

test('a tool brought back more than 14 days late suspends the member for 7 days', async () => {
  const { seen } = await shed();
  // Back on 7 April: suspended through 13 April, free again on 14 April.
  assert.deepEqual(standing(seen.fifteenDaysLate), [true, '2026-04-13']);
  refused(seen.borrowsDuringSeven, 409, 'member_suspended');
  assert.deepEqual(standing(seen.seventhDay), [true, '2026-04-13']);
  assert.deepEqual(standing(seen.eighthDay), [false, null]);
  accepted(seen.borrowsAfterSeven, 201);
});

test('a tool brought back exactly 14 days late does not suspend', async () => {
  const { seen } = await shed();
  assert.deepEqual(standing(seen.fourteenDaysLate), [false, null]);
});

test('a suspended member cannot renew', async () => {
  const { seen } = await shed();
  const loan = accepted(seen.loanOfSuspended);
  assert.equal(loan.renewable, false);
  assert.equal(loan.notRenewableBecause, 'member_suspended');
  refused(seen.renewsSuspended, 409, 'member_suspended');
});

test('a suspended member cannot reserve', async () => {
  const { seen } = await shed();
  refused(seen.reservesSuspended, 409, 'member_suspended');
});

test('a suspended member can still return tools and pay', async () => {
  const { seen } = await shed();
  accepted(seen.returnsSuspended, 200);
  accepted(seen.paysSuspended, 201);
});

test('a member who becomes suspended loses the reservations they were waiting on', async () => {
  const { seen, who } = await shed();
  assert.deepEqual(standing(seen.finn), [true, null]);
  assert.deepEqual(
    accepted(seen.queueWithoutFinn).map((entry) => [entry.memberId, entry.position]),
    [[who.gina, 1]],
  );
});

test('a hold lost to a suspension passes to the next member that same day', async () => {
  const { seen, who } = await shed();
  // Returned on 13 March: held for hugo through 16 March.
  assert.equal(accepted(seen.heldForHugo).heldFor, who.hugo);
  // hugo is suspended on 14 March: iris gets a full hold from that day.
  const tool = accepted(seen.heldAfterHugo);
  assert.equal(tool.heldFor, who.iris);
  assert.equal(tool.holdUntil, '2026-03-17');
  assert.deepEqual(
    accepted(seen.queueAfterHugo).map((entry) => [entry.memberId, entry.position, entry.holdUntil]),
    [[who.iris, 1, '2026-03-17']],
  );
});

test('the suspension numbers come from config/rules.json', async () => {
  const suspension = JSON.parse(projectFile('config/rules.json')).suspension;
  assert.deepEqual([suspension?.owedCents, suspension?.lateDays, suspension?.days], [1000, 14, 7]);
  const seen = await otherNumbers();
  // 4 days late with lateDays at 3: suspended for 2 days, the 16th and the 17th.
  assert.deepEqual(standing(seen.dayOfReturn), [true, '2026-03-17']);
  // On the 18th only the 2.00 owed keep the suspension going, with owedCents at 200.
  assert.deepEqual(standing(seen.twoDaysLater), [true, null]);
  assert.deepEqual(standing(seen.afterPaying), [false, null]);
});

const SUSPENSIONS = [
  /suspen/i,
  number('10\\.00', '10'),
  number('14', 'fourteen', '2 weeks', 'two weeks'),
  number('7', 'seven', '1 week', 'one week', 'a week'),
];
function statesSuspensions(text) {
  for (const expected of SUSPENSIONS) sectionSays(text, /suspen/i, expected);
}

test('the rules document states what suspends a member, with the numbers', () => {
  statesSuspensions(projectFile('docs/rules.md'));
});

test('the committed card states them and equals a fresh build', async () => {
  statesSuspensions(projectFile('dist/rules-card.html'));
  committedCardIsFresh(await freshCard());
});
