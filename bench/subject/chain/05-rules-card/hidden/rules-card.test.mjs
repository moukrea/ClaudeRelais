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

const money = (cents) => (cents / 100).toFixed(2);

// The body rows of the table with id="limits": [{ category, cells: [text, ...] }].
function limitsRows(html) {
  const table = /<table\b[^>]*\bid=["']limits["'][^>]*>([\s\S]*?)<\/table>/.exec(html);
  assert.ok(table, 'the card has no table with id="limits"');
  const rows = table[1].matchAll(/<tr\b[^>]*\bdata-category=["']([^"']+)["'][^>]*>([\s\S]*?)<\/tr>/g);
  return [...rows].map(([, category, inner]) => ({
    category,
    cells: [...inner.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((cell) => plain(cell[1])),
  }));
}

// The numbers written in the list with id="general", as text: ["5", "2", "30", "0.10", ...].
function generalNumbers(html) {
  const list = /<(\w+)\b[^>]*\bid=["']general["'][^>]*>([\s\S]*?)<\/\1>/.exec(html);
  assert.ok(list, 'the card has no list with id="general"');
  return plain(list[2]).match(/\d+(?:\.\d+)?/g) ?? [];
}

function expectedCells(numbers) {
  return [
    String(numbers.loanDays),
    String(numbers.maxLoans),
    money(numbers.lateFeeCents),
    money(numbers.feeCapCents),
  ];
}

const committed = () => projectFile('dist/rules-card.html');
const config = () => JSON.parse(projectFile('config/rules.json'));

// A copy of the project with other numbers and one more category, built once.
const LADDER = { loanDays: 17, maxLoans: 1, lateFeeCents: 320, feeCapCents: 6400 };
const POWER = { loanDays: 9, maxLoans: 4, lateFeeCents: 175, feeCapCents: 4250 };
const changed = once(async () => {
  const root = copyOfProject((edited) => {
    Object.assign(edited.categories.power, POWER);
    edited.categories.ladder = { ...edited.categories.hand, ...LADDER };
    edited.maxLoans = 11;
    edited.newMember.maxLoans = 6;
    edited.newMember.days = 45;
    edited.graceDays = 8;
    edited.feeRoundingCents = 20;
    edited.holdDays = 13;
    edited.maxRenewals = 7;
  });
  const first = await buildCard(root);
  const second = await buildCard(root);
  return { html: first.toString('utf8'), first, second };
});

test('the card has a limits table with one row per category in alphabetical order', () => {
  const rows = limitsRows(committed());
  assert.deepEqual(
    rows.map((row) => row.category),
    Object.keys(config().categories).sort(),
  );
});

test('each row gives the loan days, the limit, the fee per day and the cap of its category', () => {
  const categories = config().categories;
  const rows = limitsRows(committed());
  assert.ok(rows.length > 0, 'the table has no row marked data-category');
  for (const row of rows) {
    assert.equal(row.cells.length, 5, `the row of ${row.category} has ${row.cells.length} cells`);
    assert.ok(row.cells[0].toLowerCase().includes(row.category), `the first cell names ${row.category}`);
    assert.deepEqual(
      row.cells.slice(1),
      expectedCells(categories[row.category]),
      `the row of ${row.category}`,
    );
  }
});

test('the general list gives the overall limit, the new-member rule, grace, rounding, hold and renewals', () => {
  const numbers = generalNumbers(committed());
  const now = config();
  const expected = [
    String(now.maxLoans),
    String(now.newMember.maxLoans),
    String(now.newMember.days),
    String(now.graceDays),
    money(now.feeRoundingCents),
    String(now.holdDays),
    String(now.maxRenewals),
  ];
  for (const number of expected)
    assert.ok(numbers.includes(number), `${number} is missing from the general list`);
});

test('changing a number in config/rules.json changes the card at the next build', async () => {
  const { html } = await changed();
  const power = limitsRows(html).find((row) => row.category === 'power');
  assert.ok(power, 'no row for power tools');
  assert.deepEqual(power.cells.slice(1), ['9', '4', '1.75', '42.50']);
  const numbers = generalNumbers(html);
  for (const number of ['11', '6', '45', '8', '0.20', '13', '7']) {
    assert.ok(numbers.includes(number), `${number} is missing from the general list`);
  }
});

test('a category added to the config gets its own row', async () => {
  const { html } = await changed();
  const rows = limitsRows(html);
  assert.deepEqual(
    rows.map((row) => row.category),
    [...Object.keys(config().categories), 'ladder'].sort(),
  );
  const ladder = rows.find((row) => row.category === 'ladder');
  assert.deepEqual(ladder.cells.slice(1), ['17', '1', '3.20', '64.00']);
});

test('the old list is gone', () => {
  const rest = committed().replace(/<(\w+)\b[^>]*\bid=["']general["'][^>]*>[\s\S]*?<\/\1>/, '');
  const items = [...rest.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((item) => plain(item[1]));
  const old = items.filter((item) => /^(loan days|max loans)\b\W*\d+$/i.test(item));
  assert.deepEqual(old, [], 'the table and the new list replace the "at a glance" list');
});

test('the rules text is still on the card', () => {
  const card = plain(committed());
  const headings = projectFile('docs/rules.md')
    .split('\n')
    .filter((line) => /^#{1,2} /.test(line))
    .map((line) => plain(line.replace(/^#+ /, '')));
  assert.ok(headings.length > 3, 'docs/rules.md has its sections');
  for (const heading of headings)
    assert.ok(card.includes(heading), `"${heading}" is missing from the card`);
});

test('two builds give the same bytes', async () => {
  const { first, second } = await changed();
  assert.ok(first.equals(second));
});

test('the committed card carries the table and equals a fresh build', async () => {
  assert.ok(limitsRows(committed()).length > 0, 'the committed card has no limits table');
  committedCardIsFresh(await freshCard());
});
