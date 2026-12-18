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

// The project with other numbers for garden and hand tools. The numbers the project ships with are
// 10 days, 0.50 a day and a cap of 10.00 for garden tools, 21 days for hand tools.
const changedProject = once(() =>
  copyOfProject((config) => {
    Object.assign(config.categories.garden, { loanDays: 4, lateFeeCents: 100, feeCapCents: 250 });
    config.categories.hand.loanDays = 7;
  }),
);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

const termsOf = (library, loanId) => library?.loans?.find((loan) => loan.id === loanId)?.terms;

// Loans are made on Monday 2 March 2026 with the numbers the project ships with; from 10 March on
// the same data file is served by the project with the other numbers.
const shed = once(async () => {
  const changed = changedProject();
  const data = newDataFile();
  const seen = {};
  const loan = {};
  let ann;
  let ben;
  let rake;

  await on(data, '2026-03-02', async (api) => {
    ann = await addMember(api, 'ann');
    const cal = await addMember(api, 'cal');
    loan.spade = await lend(api, ann, await addTool(api, 'Spade', 'garden')); // due 12 March
    loan.chisel = await lend(api, ann, await addTool(api, 'Chisel', 'hand')); // due 23 March
    loan.hoe = await lend(api, cal, await addTool(api, 'Hoe', 'garden')); // due 12 March
    rake = await addTool(api, 'Rake', 'garden');
  });
  await on(
    data,
    '2026-03-10',
    async (api) => {
      seen.renewed = await api.post(`/loans/${loan.chisel.body?.id}/renew`);
    },
    changed,
  );
  await on(
    data,
    '2026-03-16',
    async (api) => {
      seen.spadeRunning = await api.get(`/loans/${loan.spade.body?.id}`); // 4 days late
      ben = await addMember(api, 'ben');
      loan.rake = await lend(api, ben, rake);
    },
    changed,
  );
  await on(
    data,
    '2026-03-18',
    async (api) => {
      seen.spadeBack = await giveBack(api, loan.spade); // 6 days late
    },
    changed,
  );
  await on(
    data,
    '2026-03-24',
    async (api) => {
      seen.rakeRunning = await api.get(`/loans/${loan.rake.body?.id}`);
    },
    changed,
  );
  await on(
    data,
    '2026-04-20',
    async (api) => {
      seen.hoeRunning = await api.get(`/loans/${loan.hoe.body?.id}`); // 39 days late
    },
    changed,
  );
  seen.library = readJson(data);
  seen.migrateVersion2 = await cli(['migrate'], { data, now: '2026-04-20', root: changed });
  seen.libraryAfterMigrate = readJson(data);
  seen.backupOfVersion2 = fs.existsSync(`${data}.v1.bak`);
  return { seen, loan };
});

// A data file as version 1 wrote it, in the words of the README of that time: no terms on the loans.
const VERSION_1 = `${JSON.stringify(
  {
    version: 1,
    counters: { member: 1, tool: 2, loan: 2 },
    members: [{ id: 'M1', name: 'Ada', joinedOn: '2026-01-05' }],
    tools: [
      { id: 'T1', name: 'Spade', category: 'garden' },
      { id: 'T2', name: 'Chisel', category: 'hand' },
    ],
    loans: [
      {
        id: 'L1',
        memberId: 'M1',
        toolId: 'T1',
        borrowedOn: '2026-03-02',
        dueOn: '2026-03-12',
        returnedOn: null,
      },
      {
        id: 'L2',
        memberId: 'M1',
        toolId: 'T2',
        borrowedOn: '2026-02-02',
        dueOn: '2026-02-23',
        returnedOn: '2026-02-20',
      },
    ],
  },
  null,
  2,
)}\n`;

function version1File() {
  const file = newDataFile();
  fs.writeFileSync(file, VERSION_1);
  return file;
}

const SHIPPED_GARDEN = { loanDays: 10, lateFeeCents: 50, feeCapCents: 1000 };
const SHIPPED_HAND = { loanDays: 21, lateFeeCents: 25, feeCapCents: 500 };

const legacy = once(async () => {
  const seen = {};
  const monday = '2026-03-16'; // L1 is 4 days late

  // Served as it is, then changed through the service.
  const served = version1File();
  await on(served, monday, async (api) => {
    seen.loanFromVersion1 = await api.get('/loans/L1');
    seen.memberFromVersion1 = await api.get('/members/M1');
    seen.written = await api.post('/members', { name: 'Grace' });
  });
  seen.servedLibrary = readJson(served);
  seen.servedBackup = fs.existsSync(`${served}.v1.bak`);

  // Left alone: what the statement says of a file that was never migrated.
  const untouched = version1File();
  seen.statementBefore = await cli(['statement', 'M1', '--json'], { data: untouched, now: monday });

  // Migrated, twice.
  const migrated = version1File();
  seen.migratedFile = migrated;
  seen.migrate = await cli(['migrate'], { data: migrated, now: monday });
  seen.backup = fs.existsSync(`${migrated}.v1.bak`)
    ? fs.readFileSync(`${migrated}.v1.bak`, 'utf8')
    : null;
  seen.afterMigrate = fs.readFileSync(migrated, 'utf8');
  seen.statementAfter = await cli(['statement', 'M1', '--json'], { data: migrated, now: monday });
  seen.migrateAgain = await cli(['migrate'], { data: migrated, now: monday });
  seen.afterMigrateAgain = fs.readFileSync(migrated, 'utf8');
  seen.backupAfterMigrateAgain = fs.existsSync(`${migrated}.v1.bak`)
    ? fs.readFileSync(`${migrated}.v1.bak`, 'utf8')
    : null;
  // The migrated file, served by the project with the other numbers.
  await on(
    migrated,
    monday,
    async (api) => {
      seen.migratedLoanAfterChange = await api.get('/loans/L1');
    },
    changedProject(),
  );

  // A file from a later release.
  const newer = newDataFile();
  const version3 = VERSION_1.replace('"version": 1', '"version": 3');
  fs.writeFileSync(newer, version3);
  await on(newer, monday, async (api) => {
    seen.newerServed = await api.get('/members');
  });
  seen.newerMigrate = await cli(['migrate'], { data: newer, now: monday });
  seen.newerUntouched = fs.readFileSync(newer, 'utf8') === version3 && !fs.existsSync(`${newer}.v1.bak`);
  return seen;
});

test('a loan keeps its late fee and its cap when the config changes', async () => {
  const { seen } = await shed();
  // 4 days late at 0.50 a day, not at 1.00 a day capped at 2.50.
  assert.equal(accepted(seen.spadeRunning).feeCents, 200);
  // Charged on return, 6 days late: 3.00, not 2.50.
  assert.equal(accepted(seen.spadeBack).feeCents, 300);
  // 39 days late: the cap of the day of borrowing, 10.00, not 2.50.
  assert.equal(accepted(seen.hoeRunning).feeCents, 1000);
});

test('a renewal starts a new period of the loan period the loan was made with', async () => {
  const { seen } = await shed();
  // Renewed on 10 March: 21 days as on the day of borrowing, not the 7 days of the config.
  assert.equal(accepted(seen.renewed).dueOn, '2026-03-31');
});

test('a loan made after the change takes the new numbers', async () => {
  const { seen, loan } = await shed();
  // Borrowed on 16 March with 4 days: due on 20 March; 4 days late on 24 March at 1.00, capped at 2.50.
  assert.equal(accepted(loan.rake, 201).dueOn, '2026-03-20');
  assert.equal(accepted(seen.rakeRunning).feeCents, 250);
});

test('the service writes version 2, with its terms on every loan', async () => {
  const { seen, loan } = await shed();
  assert.equal(seen.library?.version, 2);
  assert.equal(seen.library.loans.length, 4);
  assert.deepEqual(termsOf(seen.library, loan.spade.body.id), SHIPPED_GARDEN);
  assert.deepEqual(termsOf(seen.library, loan.hoe.body.id), SHIPPED_GARDEN);
  assert.deepEqual(termsOf(seen.library, loan.chisel.body.id), SHIPPED_HAND);
  assert.deepEqual(termsOf(seen.library, loan.rake.body.id), {
    loanDays: 4,
    lateFeeCents: 100,
    feeCapCents: 250,
  });
});

test('a version 1 file still loads', async () => {
  const seen = await legacy();
  const loan = accepted(seen.loanFromVersion1);
  assert.deepEqual([loan.dueOn, loan.feeCents], ['2026-03-12', 200]);
  assert.equal(accepted(seen.memberFromVersion1).name, 'Ada');
});

test('a version 1 file is written back as version 2', async () => {
  const seen = await legacy();
  accepted(seen.written, 201);
  assert.equal(seen.servedLibrary?.version, 2);
  assert.deepEqual(termsOf(seen.servedLibrary, 'L1'), SHIPPED_GARDEN);
  assert.deepEqual(termsOf(seen.servedLibrary, 'L2'), SHIPPED_HAND);
  assert.deepEqual(
    seen.servedLibrary.members.map((member) => member.name),
    ['Ada', 'Grace'],
  );
});

test('a file with a version higher than 2 is refused', async () => {
  const seen = await legacy();
  refused(seen.newerServed, 500, 'unsupported_version');
  assert.equal(seen.newerMigrate.code, 1);
  assert.match(seen.newerMigrate.stderr, /^error: unsupported_version: /);
  assert.ok(seen.newerUntouched, 'the refused file was changed, or a backup was written');
});

test('migrate rewrites a version 1 file as version 2 and keeps an exact copy', async () => {
  const seen = await legacy();
  assert.equal(seen.migrate.code, 0, seen.migrate.stderr);
  const said = /^migrated (.+) to version 2$/.exec(seen.migrate.stdout.trim());
  assert.ok(said, `expected "migrated <file> to version 2", got ${JSON.stringify(seen.migrate.stdout)}`);
  assert.equal(path.resolve(said[1]), path.resolve(seen.migratedFile));
  assert.equal(seen.backup, VERSION_1, '<file>.v1.bak is not an exact copy of the version 1 file');
  const library = JSON.parse(seen.afterMigrate);
  assert.equal(library.version, 2);
  assert.deepEqual(termsOf(library, 'L1'), SHIPPED_GARDEN);
  assert.deepEqual(termsOf(library, 'L2'), SHIPPED_HAND);
});

test('migrate leaves a version 2 file alone', async () => {
  const seen = await legacy();
  assert.equal(seen.migrate.code, 0, seen.migrate.stderr);
  assert.equal(seen.migrateAgain.code, 0, seen.migrateAgain.stderr);
  assert.equal(seen.migrateAgain.stdout.trim(), 'already at version 2');
  assert.equal(seen.afterMigrateAgain, seen.afterMigrate);
  assert.equal(seen.backupAfterMigrateAgain, VERSION_1);
  // A file the service wrote as version 2 itself: nothing to do, and no backup.
  const { seen: served } = await shed();
  assert.equal(served.migrateVersion2.code, 0, served.migrateVersion2.stderr);
  assert.equal(served.migrateVersion2.stdout.trim(), 'already at version 2');
  assert.deepEqual(served.libraryAfterMigrate, served.library);
  assert.equal(served.backupOfVersion2, false);
});

test('the loans of a migrated file keep the numbers of the day of the migration', async () => {
  const seen = await legacy();
  assert.equal(seen.migrate.code, 0, seen.migrate.stderr);
  // Migrated with 0.50 a day; served afterwards by a config that says 1.00 a day capped at 2.50.
  assert.equal(accepted(seen.migratedLoanAfterChange).feeCents, 200);
});

test('the statement of a member is the same before and after migrating', async () => {
  const seen = await legacy();
  assert.equal(seen.migrate.code, 0, seen.migrate.stderr);
  assert.equal(JSON.parse(seen.afterMigrate).version, 2);
  const before = printedJson(seen.statementBefore);
  assert.equal(before?.accruingCents, 200);
  assert.equal(before.loans.length, 1);
  assert.deepEqual(printedJson(seen.statementAfter), before);
});

const KEEPS_ITS_TERMS =
  'A loan keeps the loan period, daily fee and cap in force on the day it was borrowed; later changes apply to new loans only.';

test('the rules document says that a loan keeps its terms', () => {
  const rules = projectFile('docs/rules.md').replace(/\s+/g, ' ');
  assert.ok(
    rules.includes(KEEPS_ITS_TERMS),
    `docs/rules.md must contain, word for word: ${KEEPS_ITS_TERMS}`,
  );
});

test('the committed card says it too and equals a fresh build', async () => {
  const card = projectFile('dist/rules-card.html').replace(/\s+/g, ' ');
  assert.ok(card.includes(KEEPS_ITS_TERMS), `the card must contain, word for word: ${KEEPS_ITS_TERMS}`);
  committedCardIsFresh(await freshCard());
});

test('the README describes version 2 of the data file', () => {
  const readme = projectFile('README.md');
  assert.match(readme, /"version":\s*2|\bversion 2\b/i);
  assert.match(readme, /\bterms\b/);
});
