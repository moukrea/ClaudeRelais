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

const statement = (api, memberId) => api.get(`/members/${memberId}/statement`);
const reserve = (api, toolId, memberId) => api.post(`/tools/${toolId}/reservations`, { memberId });

// Everybody joins and borrows on Monday 2 March 2026: garden tools are due on 12 March (0.50 a
// day late), hand tools on 23 March (0.25 a day late), power tools on 7 March (1.50 a day late).
const shed = once(async () => {
  const data = newDataFile();
  const seen = {};
  const who = {};
  const loan = {};
  const tools = {};

  await on(data, '2026-03-02', async (api) => {
    for (const name of ['mia', 'ned', 'owen', 'pat', 'quin', 'rex', 'sue', 'tess'])
      who[name] = await addMember(api, name);
    tools.spade = await addTool(api, 'Spade', 'garden');
    tools.chisel = await addTool(api, 'Chisel', 'hand');
    loan.miaSpade = await lend(api, who.mia, tools.spade);
    loan.miaChisel = await lend(api, who.mia, tools.chisel);
    loan.nedOne = await lend(api, who.ned, await addTool(api, 'Mallet', 'hand'));
    loan.nedTwo = await lend(api, who.ned, await addTool(api, 'Plane', 'hand'));
    tools.saw = await addTool(api, 'Tenon saw', 'hand');
    loan.owenSaw = await lend(api, who.owen, tools.saw);
    seen.patReserved = await reserve(api, tools.saw, who.pat);
    seen.quinReserved = await reserve(api, tools.saw, who.quin);
    seen.quinWaiting = await statement(api, who.quin);
    loan.rexDrill = await lend(api, who.rex, await addTool(api, 'Drill', 'power'));
    loan.sueRasp = await lend(api, who.sue, await addTool(api, 'Rasp', 'hand'));
    loan.tessRake = await lend(api, who.tess, await addTool(api, 'Rake', 'garden'));
    loan.tessHoe = await lend(api, who.tess, await addTool(api, 'Hoe', 'garden'));
    tools.auger = await addTool(api, 'Auger', 'hand');
    tools.file = await addTool(api, 'File', 'hand');
    seen.unknown = await statement(api, 'M999');
  });

  await on(data, '2026-03-16', async (api) => {
    // mia: the spade is 4 days late, the chisel is not due yet.
    seen.miaOut = await statement(api, who.mia);
    seen.miaSpade = await api.get(`/loans/${loan.miaSpade.body?.id}`);
    seen.miaChisel = await api.get(`/loans/${loan.miaChisel.body?.id}`);

    await giveBack(api, loan.miaSpade); // 2.00 charged
    seen.miaPayment = await api.post(`/members/${who.mia}/payments`, { amountCents: 50 });
    seen.miaCharged = await statement(api, who.mia);
    seen.miaMember = await api.get(`/members/${who.mia}`);
    seen.miaChiselOwing = await api.get(`/loans/${loan.miaChisel.body?.id}`);
    await giveBack(api, loan.miaChisel); // on time
    seen.miaAllBack = await statement(api, who.mia);

    await giveBack(api, loan.owenSaw); // held for pat through 19 March
    seen.patHolding = await statement(api, who.pat);

    await giveBack(api, loan.rexDrill); // 9 days late: 13.50
    seen.rex = await statement(api, who.rex);
    seen.rexMember = await api.get(`/members/${who.rex}`);

    // tess brings back first what she borrowed last, and borrows again.
    await giveBack(api, loan.tessHoe); // 4 days late: 2.00
    seen.tessFirst = await api.post(`/members/${who.tess}/payments`, { amountCents: 50 });
    loan.tessAuger = await lend(api, who.tess, tools.auger);
  });
  const monday = { data, now: '2026-03-16' };
  seen.cliJson = await cli(['statement', who.mia, '--json'], monday);
  seen.cliText = await cli(['statement', who.mia], monday);

  // ned's two hand tools are 3 days late: 0.75 each, rounded down to 0.70 each.
  await on(data, '2026-03-26', async (api) => {
    seen.ned = await statement(api, who.ned);
    await giveBack(api, loan.tessRake); // 14 days late: 7.00, and no suspension
    seen.tessSecond = await api.post(`/members/${who.tess}/payments`, { amountCents: 100 });
    loan.tessFile = await lend(api, who.tess, tools.file);
    seen.tess = await statement(api, who.tess);
  });

  // sue's rasp comes back 15 days late.
  await on(data, '2026-04-07', async (api) => {
    await giveBack(api, loan.sueRasp);
    seen.sue = await statement(api, who.sue);
    seen.sueMember = await api.get(`/members/${who.sue}`);
  });
  return { seen, who, tools, loan };
});

function pick(entry, keys) {
  return Object.fromEntries(keys.map((key) => [key, entry?.[key]]));
}

test('the statement lists the tools a member has out with days late, fee and renewable', async () => {
  const { seen, who, tools, loan } = await shed();
  const out = accepted(seen.miaOut);
  assert.deepEqual(out.member, { id: who.mia, name: 'mia' });
  assert.equal(out.asOf, '2026-03-16');
  const keys = ['loanId', 'toolId', 'toolName', 'dueOn', 'daysLate', 'feeCents', 'renewable'];
  assert.equal(out.loans.length, 2);
  // Both were borrowed the same day: either may come first.
  const entryOf = (answer) =>
    pick(
      out.loans.find((entry) => entry.loanId === answer.body.id),
      keys,
    );
  assert.deepEqual(entryOf(loan.miaSpade), {
    loanId: loan.miaSpade.body.id,
    toolId: tools.spade,
    toolName: 'Spade',
    dueOn: '2026-03-12',
    daysLate: 4,
    feeCents: 200,
    renewable: false,
  });
  assert.deepEqual(entryOf(loan.miaChisel), {
    loanId: loan.miaChisel.body.id,
    toolId: tools.chisel,
    toolName: 'Chisel',
    dueOn: '2026-03-23',
    daysLate: 0,
    feeCents: 0,
    renewable: true,
  });
  assert.deepEqual(out.fees, []);
  assert.deepEqual(out.payments, []);
  assert.deepEqual(out.reservations, []);
});

test('the tools a member has out are listed oldest first', async () => {
  const { seen, loan } = await shed();
  assert.deepEqual(
    accepted(seen.tess).loans.map((entry) => entry.loanId),
    [accepted(loan.tessAuger, 201).id, accepted(loan.tessFile, 201).id],
  );
});

test('the statement agrees with the loans themselves', async () => {
  const { seen } = await shed();
  const entries = accepted(seen.miaOut).loans;
  assert.equal(entries.length, 2);
  for (const answer of [seen.miaSpade, seen.miaChisel]) {
    const itself = accepted(answer);
    const entry = entries.find((candidate) => candidate.loanId === itself.id);
    assert.ok(entry, `loan ${itself.id} is missing from the statement`);
    assert.deepEqual(
      [entry.dueOn, entry.feeCents, entry.renewable],
      [itself.dueOn, itself.feeCents, itself.renewable],
    );
  }
  // Once mia owes a fee, her chisel cannot be renewed: the statement says so like the loan does.
  const owing = accepted(seen.miaCharged).loans;
  assert.equal(owing.length, 1);
  assert.equal(accepted(seen.miaChiselOwing).renewable, false);
  assert.equal(owing[0].renewable, false);
});

test('the statement lists the fees charged and the payments, and what is owed', async () => {
  const { seen, tools, loan } = await shed();
  const charged = accepted(seen.miaCharged);
  assert.deepEqual(
    charged.fees.map((entry) => pick(entry, ['loanId', 'toolId', 'toolName', 'returnedOn', 'feeCents'])),
    [
      {
        loanId: loan.miaSpade.body.id,
        toolId: tools.spade,
        toolName: 'Spade',
        returnedOn: '2026-03-16',
        feeCents: 200,
      },
    ],
  );
  assert.deepEqual(
    charged.payments.map((entry) => pick(entry, ['id', 'paidOn', 'amountCents'])),
    [{ id: accepted(seen.miaPayment, 201).id, paidOn: '2026-03-16', amountCents: 50 }],
  );
  assert.equal(charged.owedCents, 150);
  assert.equal(charged.owedCents, accepted(seen.miaMember).owedCents);
});

test('fees come in the order the tools came back, payments oldest first', async () => {
  const { seen, loan } = await shed();
  const tess = accepted(seen.tess);
  assert.deepEqual(
    tess.fees.map((entry) => [entry.loanId, entry.returnedOn, entry.feeCents]),
    [
      [loan.tessHoe.body.id, '2026-03-16', 200],
      [loan.tessRake.body.id, '2026-03-26', 700],
    ],
  );
  assert.deepEqual(
    tess.payments.map((entry) => entry.id),
    [accepted(seen.tessFirst, 201).id, accepted(seen.tessSecond, 201).id],
  );
  assert.equal(tess.owedCents, 750);
});

test('returned loans that cost nothing are not listed under fees', async () => {
  const { seen, loan } = await shed();
  const allBack = accepted(seen.miaAllBack);
  assert.deepEqual(allBack.loans, []);
  assert.deepEqual(
    allBack.fees.map((entry) => entry.loanId),
    [loan.miaSpade.body.id],
  );
});

test('accruing fees are the sum over the tools still out, each rounded on its own', async () => {
  const { seen } = await shed();
  const ned = accepted(seen.ned);
  assert.deepEqual(
    ned.loans.map((entry) => [entry.daysLate, entry.feeCents]),
    [
      [3, 70],
      [3, 70],
    ],
  );
  assert.equal(ned.accruingCents, 140);
  assert.equal(ned.owedCents, 0);
  assert.equal(accepted(seen.miaOut).accruingCents, 200);
});

test('the statement lists reservations with position and hold', async () => {
  const { seen, tools } = await shed();
  const keys = ['reservationId', 'toolId', 'toolName', 'position', 'holdUntil'];
  assert.deepEqual(
    accepted(seen.quinWaiting).reservations.map((entry) => pick(entry, keys)),
    [
      {
        reservationId: accepted(seen.quinReserved, 201).id,
        toolId: tools.saw,
        toolName: 'Tenon saw',
        position: 2,
        holdUntil: null,
      },
    ],
  );
  // The saw came back on 16 March: held for pat, first in the queue, through 19 March.
  assert.deepEqual(
    accepted(seen.patHolding).reservations.map((entry) => pick(entry, keys)),
    [
      {
        reservationId: accepted(seen.patReserved, 201).id,
        toolId: tools.saw,
        toolName: 'Tenon saw',
        position: 1,
        holdUntil: '2026-03-19',
      },
    ],
  );
});

test('the statement shows a suspension as the member does', async () => {
  const { seen } = await shed();
  const rex = accepted(seen.rex);
  assert.deepEqual([rex.owedCents, rex.suspended, rex.suspendedUntil], [1350, true, null]);
  const rexMember = accepted(seen.rexMember);
  assert.deepEqual([rex.suspended, rex.suspendedUntil], [rexMember.suspended, rexMember.suspendedUntil]);
  const sue = accepted(seen.sue);
  assert.deepEqual([sue.suspended, sue.suspendedUntil], [true, '2026-04-13']);
  const sueMember = accepted(seen.sueMember);
  assert.deepEqual([sue.suspended, sue.suspendedUntil], [sueMember.suspended, sueMember.suspendedUntil]);
  const mia = accepted(seen.miaOut);
  assert.deepEqual([mia.suspended, mia.suspendedUntil], [false, null]);
});

test('the statement of an unknown member is refused', async () => {
  const { seen } = await shed();
  refused(seen.unknown, 404, 'not_found');
});

test('the statement command prints the same JSON as the API with --json', async () => {
  const { seen } = await shed();
  assert.equal(seen.cliJson.code, 0, seen.cliJson.stderr);
  assert.deepEqual(printedJson(seen.cliJson), accepted(seen.miaAllBack));
});

test('the statement command ends with the amount owed', async () => {
  const { seen } = await shed();
  assert.equal(seen.cliText.code, 0, seen.cliText.stderr);
  const lines = seen.cliText.stdout.trimEnd().split('\n');
  assert.equal(lines.at(-1), 'Owed: 1.50');
});
