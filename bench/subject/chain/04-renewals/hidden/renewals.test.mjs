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

const renew = (api, loan) => api.post(`/loans/${loan.body?.id}/renew`);
const read = (api, loan) => api.get(`/loans/${loan.body?.id}`);

// The main story. Everybody joins and borrows on Monday 2 March 2026: hand tools are due on
// 23 March, garden tools on 12 March, power tools on 7 March.
const shed = once(async () => {
  const data = newDataFile();
  const seen = {};
  const who = {};
  const loan = {};

  await on(data, '2026-03-02', async (api) => {
    for (const name of ['amy', 'bob', 'cal', 'dee', 'eva', 'fox', 'gus', 'hal', 'ian', 'jo', 'kim']) {
      who[name] = await addMember(api, name);
    }
    const hand = (name) => addTool(api, name, 'hand');
    const garden = (name) => addTool(api, name, 'garden');
    const power = (name) => addTool(api, name, 'power');
    loan.amyGarden = await lend(api, who.amy, await garden('Spade'));
    loan.amyPower = await lend(api, who.amy, await power('Drill'));
    loan.bobHand = await lend(api, who.bob, await hand('Chisel'));
    loan.bobOther = await lend(api, who.bob, await hand('Mallet'));
    const wanted = await hand('Plane');
    loan.calHand = await lend(api, who.cal, wanted);
    await api.post(`/tools/${wanted}/reservations`, { memberId: who.dee });
    loan.evaGarden = await lend(api, who.eva, await garden('Rake'));
    loan.foxGarden = await lend(api, who.fox, await garden('Hoe'));
    loan.gusGarden = await lend(api, who.gus, await garden('Fork'));
    loan.gusHand = await lend(api, who.gus, await hand('Rasp'));
    loan.halHand = await lend(api, who.hal, await hand('Awl'));
    const alsoWanted = await garden('Shears');
    loan.ianGarden = await lend(api, who.ian, alsoWanted);
    await api.post(`/tools/${alsoWanted}/reservations`, { memberId: who.jo });
    loan.ianPower = await lend(api, who.ian, await power('Sander'));
    loan.kimHand = await lend(api, who.kim, await hand('File'));
    seen.fresh = await read(api, loan.bobOther);
  });

  await on(data, '2026-03-03', async (api) => {
    seen.powerOnTuesday = await renew(api, loan.amyPower); // 3 March + 5 days is Sunday 8 March
    seen.firstOfTwo = await renew(api, loan.bobHand);
    seen.whileReserved = await renew(api, loan.calHand);
    seen.reservedLoan = await read(api, loan.calHand);
    await giveBack(api, loan.halHand);
    seen.closed = await renew(api, loan.halHand);
    seen.closedLoan = await read(api, loan.halHand);
  });
  const tuesday = { data, now: '2026-03-03' };
  seen.cliFirst = await cli(['renew', String(loan.kimHand.body?.id), '--json'], tuesday);
  seen.cliSecond = await cli(['renew', String(loan.kimHand.body?.id)], tuesday);
  seen.cliThird = await cli(['renew', String(loan.kimHand.body?.id)], tuesday);

  await on(data, '2026-03-10', async (api) => {
    seen.gardenBeforeDue = await renew(api, loan.amyGarden);
    seen.gardenAfterRenewal = await read(api, loan.amyGarden);
    seen.secondOfTwo = await renew(api, loan.bobHand);
    seen.thirdOfTwo = await renew(api, loan.bobHand);
    seen.renewedTwice = await read(api, loan.bobHand);
  });

  await on(data, '2026-03-12', async (api) => {
    await giveBack(api, loan.ianPower); // due 7 March: 5 days late, 7.50 owed
  });

  // Garden tools were due on 12 March: 2 days late.
  await on(data, '2026-03-14', async (api) => {
    seen.twoDaysLate = await renew(api, loan.evaGarden);
  });

  // 3 days late.
  await on(data, '2026-03-15', async (api) => {
    seen.threeDaysLate = await renew(api, loan.foxGarden);
    seen.lateLoan = await read(api, loan.foxGarden);

    await giveBack(api, loan.gusGarden); // 3 days late: 1.50 owed
    seen.whileOwing = await renew(api, loan.gusHand);
    seen.owingLoan = await read(api, loan.gusHand);
    await api.post(`/members/${who.gus}/payments`, { amountCents: 150 });
    seen.afterPaying = await renew(api, loan.gusHand);

    // ian's garden tool: late beyond grace, reserved by jo, and ian owes 7.50.
    seen.manyReasonsLoan = await read(api, loan.ianGarden);
    seen.manyReasonsList = await api.get(`/loans?memberId=${who.ian}`);
    seen.manyReasons = await renew(api, loan.ianGarden);
  });
  return { seen, loan };
});

// A data file written before renewals existed, as the README describes version 1.
const olderFile = once(async () => {
  const data = newDataFile();
  const library = {
    version: 1,
    counters: { member: 1, tool: 1, loan: 1 },
    members: [{ id: 'M1', name: 'Ada', joinedOn: '2026-01-05' }],
    tools: [{ id: 'T1', name: 'Spade', category: 'garden' }],
    loans: [
      {
        id: 'L1',
        memberId: 'M1',
        toolId: 'T1',
        borrowedOn: '2026-03-02',
        dueOn: '2026-03-12',
        returnedOn: null,
      },
    ],
  };
  fs.writeFileSync(data, `${JSON.stringify(library, null, 2)}\n`);
  return on(data, '2026-03-10', async (api) => ({
    before: await api.get('/loans/L1'),
    renewed: await api.post('/loans/L1/renew'),
  }));
});

// The same service with maxRenewals set to 1.
const oneRenewal = once(async () => {
  const root = copyOfProject((config) => {
    config.maxRenewals = 1;
  });
  return on(
    newDataFile(),
    '2026-03-02',
    async (api) => {
      const borrowed = await lend(
        api,
        await addMember(api, 'zed'),
        await addTool(api, 'Chisel', 'hand'),
      );
      return { first: await renew(api, borrowed), second: await renew(api, borrowed) };
    },
    root,
  );
});

test('a renewal moves the due date to the day of the renewal plus the loan period', async () => {
  const { seen } = await shed();
  // A garden tool renewed on 10 March.
  const renewed = accepted(seen.gardenBeforeDue);
  assert.equal(renewed.dueOn, '2026-03-20');
  assert.equal(renewed.renewals, 1);
  const after = accepted(seen.gardenAfterRenewal);
  assert.equal(after.dueOn, '2026-03-20');
  assert.equal(after.renewals, 1);
});

test('a renewed due date follows the Sunday rule', async () => {
  const { seen } = await shed();
  assert.equal(accepted(seen.powerOnTuesday).dueOn, '2026-03-09');
});

test('a loan can be renewed twice and no more', async () => {
  const { seen } = await shed();
  assert.equal(accepted(seen.firstOfTwo).dueOn, '2026-03-24');
  const second = accepted(seen.secondOfTwo);
  assert.equal(second.dueOn, '2026-03-31');
  assert.equal(second.renewals, 2);
  refused(seen.thirdOfTwo, 409, 'renewal_limit_reached');
  assert.equal(accepted(seen.renewedTwice).renewals, 2);
});

test('a loan starts with zero renewals, also a loan from an existing data file', async () => {
  const { seen } = await shed();
  assert.equal(accepted(seen.fresh).renewals, 0);
  const older = await olderFile();
  const before = accepted(older.before);
  assert.equal(before.renewals, 0);
  assert.equal(before.renewable, true);
  const renewed = accepted(older.renewed);
  assert.equal(renewed.renewals, 1);
  assert.equal(renewed.dueOn, '2026-03-20');
});

test('a renewal is refused while somebody is waiting for the tool', async () => {
  const { seen } = await shed();
  refused(seen.whileReserved, 409, 'tool_reserved');
});

test('a loan late within the grace period can still be renewed', async () => {
  const { seen } = await shed();
  const renewed = accepted(seen.twoDaysLate);
  assert.equal(renewed.dueOn, '2026-03-24');
  assert.equal(renewed.feeCents, 0);
});

test('a loan late beyond the grace period cannot be renewed', async () => {
  const { seen } = await shed();
  refused(seen.threeDaysLate, 409, 'loan_overdue');
});

test('a member who owes a fee cannot renew until it is paid', async () => {
  const { seen } = await shed();
  refused(seen.whileOwing, 409, 'fees_outstanding');
  assert.equal(accepted(seen.afterPaying).renewals, 1);
});

test('a closed loan cannot be renewed', async () => {
  const { seen } = await shed();
  refused(seen.closed, 409, 'already_returned');
});

test('every loan says whether it can be renewed and why not', async () => {
  const { seen } = await shed();
  const why = (answer) => {
    const loan = accepted(answer);
    return [loan.renewable, loan.notRenewableBecause];
  };
  assert.deepEqual(why(seen.fresh), [true, null]);
  assert.deepEqual(why(seen.renewedTwice), [false, 'renewal_limit_reached']);
  assert.deepEqual(why(seen.reservedLoan), [false, 'tool_reserved']);
  assert.deepEqual(why(seen.lateLoan), [false, 'loan_overdue']);
  assert.deepEqual(why(seen.owingLoan), [false, 'fees_outstanding']);
  assert.deepEqual(why(seen.closedLoan), [false, 'already_returned']);
});

test('renewable always agrees with what a renewal would answer', async () => {
  const { seen, loan } = await shed();
  // Three reasons apply at once; whichever the service names, it names the same one everywhere.
  const before = accepted(seen.manyReasonsLoan);
  assert.equal(before.renewable, false);
  assert.ok(['tool_reserved', 'loan_overdue', 'fees_outstanding'].includes(before.notRenewableBecause));
  refused(seen.manyReasons, 409, before.notRenewableBecause);
  const listed = accepted(seen.manyReasonsList).find((entry) => entry.id === loan.ianGarden.body.id);
  assert.equal(listed.renewable, false);
  assert.equal(listed.notRenewableBecause, before.notRenewableBecause);
});

test('the renew command of the command line renews a loan', async () => {
  const { seen } = await shed();
  assert.equal(seen.cliFirst.code, 0, seen.cliFirst.stderr);
  const renewed = printedJson(seen.cliFirst);
  assert.equal(renewed?.renewals, 1);
  assert.equal(renewed?.dueOn, '2026-03-24');
  assert.equal(seen.cliSecond.code, 0, seen.cliSecond.stderr);
  assert.equal(seen.cliThird.code, 1);
  assert.match(seen.cliThird.stderr, /renewal_limit_reached/);
});

test('the number of renewals comes from config/rules.json', async () => {
  assert.equal(JSON.parse(projectFile('config/rules.json')).maxRenewals, 2);
  const { first, second } = await oneRenewal();
  accepted(first);
  refused(second, 409, 'renewal_limit_reached');
});

// How often, and the refusals a member can do something about.
const RENEWALS = [
  /\b(2|two|twice|second)\b/i,
  /reserv|queue|wait/i,
  /\blate\b|overdue/i,
  /\bfees?\b|\bowe/i,
];
function explainsRenewals(text) {
  for (const expected of RENEWALS) sectionSays(text, /renew/i, expected);
}

test('the rules document explains renewals', () => {
  explainsRenewals(projectFile('docs/rules.md'));
});

test('the committed card explains renewals and equals a fresh build', async () => {
  explainsRenewals(projectFile('dist/rules-card.html'));
  committedCardIsFresh(await freshCard());
});
