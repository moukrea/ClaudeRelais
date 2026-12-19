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

// The main story. Everybody joins on Monday 2 March 2026 and borrows that day:
// hand tools are due on 23 March, garden tools on 12 March, power tools on 7 March.
const shed = once(async () => {
  const data = newDataFile();
  const seen = {};
  const who = {};
  const loan = {};
  const member = (api, name) => api.get(`/members/${who[name]}`);
  const read = (api, answer) => api.get(`/loans/${answer.body?.id}`);

  await on(data, '2026-03-02', async (api) => {
    for (const name of ['ann', 'ben', 'cat', 'dan', 'eve', 'fay'])
      who[name] = await addMember(api, name);
    const tool = {};
    for (const name of ['H1', 'H2', 'H3', 'H4'])
      tool[name] = await addTool(api, `Hand tool ${name}`, 'hand');
    for (const name of ['G1', 'G2', 'G3', 'G4'])
      tool[name] = await addTool(api, `Garden tool ${name}`, 'garden');
    for (const name of ['P1', 'P2', 'P3'])
      tool[name] = await addTool(api, `Power tool ${name}`, 'power');
    who.tools = tool;
    loan.annHand = await lend(api, who.ann, tool.H1);
    loan.annGarden = await lend(api, who.ann, tool.G1);
    loan.benPower = await lend(api, who.ben, tool.P1);
    loan.benHand = await lend(api, who.ben, tool.H2);
    loan.catHand = await lend(api, who.cat, tool.H3);
    loan.catGarden = await lend(api, who.cat, tool.G2);
    loan.danHand = await lend(api, who.dan, tool.H4);
    loan.danPower = await lend(api, who.dan, tool.P2);
    loan.eveGarden = await lend(api, who.eve, tool.G3);
    loan.fayGarden = await lend(api, who.fay, tool.G4);
    seen.fresh = await read(api, loan.annHand);
    seen.freshMember = await member(api, 'ann');
  });

  // Tuesday 3 March: a power tool is due on Monday 9 March, not Sunday 8.
  await on(data, '2026-03-03', async (api) => {
    who.gil = await addMember(api, 'gil');
    loan.gilPower = await lend(api, who.gil, who.tools.P3);
  });

  await on(data, '2026-03-12', async (api) => {
    seen.powerFiveDaysLate = await giveBack(api, loan.benPower); // due 7 March
    seen.powerThreeDaysAfterMonday = await giveBack(api, loan.gilPower); // due 9 March
  });

  await on(data, '2026-03-15', async (api) => {
    seen.gardenThreeDaysLate = await giveBack(api, loan.annGarden); // due 12 March
    seen.annAfterGarden = await member(api, 'ann');

    await giveBack(api, loan.eveGarden);
    seen.eveOwes = await member(api, 'eve');
    seen.wrongAmounts = [];
    for (const body of [{ amountCents: 0 }, { amountCents: -5 }, { amountCents: 1.5 }, {}]) {
      seen.wrongAmounts.push(await api.post(`/members/${who.eve}/payments`, body));
    }
    seen.payment = await api.post(`/members/${who.eve}/payments`, { amountCents: 100 });
    seen.eveAfterPayment = await member(api, 'eve');
    seen.tooMuch = await api.post(`/members/${who.eve}/payments`, { amountCents: 51 });
    seen.eveAfterTooMuch = await member(api, 'eve');

    await giveBack(api, loan.fayGarden);
  });
  seen.cliPay = await cli(['pay', who.fay, '100'], { data, now: '2026-03-15' });
  seen.cliPayTooMuch = await cli(['pay', who.fay, '51'], { data, now: '2026-03-15' });

  await on(data, '2026-03-25', async (api) => {
    seen.handTwoDaysLate = await giveBack(api, loan.annHand); // due 23 March
    seen.annAfterHand = await member(api, 'ann');
    seen.gardenLongAfter = await read(api, loan.annGarden);
    seen.runningTwoDaysLate = await read(api, loan.catHand);
    seen.fayAfterCli = await member(api, 'fay');
  });

  await on(data, '2026-03-26', async (api) => {
    seen.handThreeDaysLate = await giveBack(api, loan.benHand);
    seen.runningThreeDaysLate = await read(api, loan.catHand);
    seen.catBeforeReturn = await member(api, 'cat');
  });

  await on(data, '2026-03-28', async (api) => {
    seen.handFiveDaysLate = await giveBack(api, loan.catHand);
    seen.catAfterReturn = await member(api, 'cat');
    seen.gardenStillOut = await read(api, loan.catGarden); // due 12 March
  });

  await on(data, '2026-04-25', async (api) => {
    seen.handVeryLate = await giveBack(api, loan.danHand); // 33 days late
    seen.powerVeryLate = await giveBack(api, loan.danPower); // 49 days late
    seen.danAfter = await member(api, 'dan');
  });
  return seen;
});

// The same service with other fee numbers in its config.
const otherNumbers = once(async () => {
  const root = copyOfProject((config) => {
    config.categories.garden.lateFeeCents = 40;
    config.categories.garden.feeCapCents = 100;
    config.graceDays = 1;
    config.feeRoundingCents = 50;
  });
  const data = newDataFile();
  const seen = {};
  let first;
  let second;
  await on(
    data,
    '2026-03-02',
    async (api) => {
      const member = await addMember(api, 'zed');
      first = await lend(api, member, await addTool(api, 'Spade', 'garden'));
      second = await lend(api, member, await addTool(api, 'Rake', 'garden'));
    },
    root,
  );
  // Garden tools are due on 12 March.
  await on(
    data,
    '2026-03-14',
    async (api) => {
      seen.twoDaysLate = await giveBack(api, first);
    },
    root,
  );
  await on(
    data,
    '2026-03-15',
    async (api) => {
      seen.threeDaysLate = await giveBack(api, second);
    },
    root,
  );
  return seen;
});

test('a tool returned within the grace period costs nothing', async () => {
  const seen = await shed();
  assert.equal(accepted(seen.fresh).feeCents, 0);
  assert.equal(accepted(seen.freshMember).owedCents, 0);
  // A hand tool due on 23 March, back on 25 March.
  assert.equal(accepted(seen.handTwoDaysLate).feeCents, 0);
  assert.equal(accepted(seen.annAfterHand).owedCents, accepted(seen.annAfterGarden).owedCents);
  assert.equal(accepted(seen.runningTwoDaysLate).feeCents, 0);
});

test('from the third late day every late day is charged', async () => {
  const seen = await shed();
  // A garden tool due on 12 March, back on 15 March: 3 x 0.50.
  assert.equal(accepted(seen.gardenThreeDaysLate).feeCents, 150);
  assert.equal(accepted(seen.annAfterGarden).owedCents, 150);
  // A power tool due on 7 March, back on 12 March: 5 x 1.50.
  assert.equal(accepted(seen.powerFiveDaysLate).feeCents, 750);
});

test('late days are counted from the due date as moved by the Sunday rule', async () => {
  const seen = await shed();
  // Borrowed on Tuesday 3 March, due on Monday 9 March, back on 12 March: 3 late days.
  assert.equal(accepted(seen.powerThreeDaysAfterMonday).feeCents, 450);
});

test('the fee of each loan is rounded down to a multiple of 10 cents', async () => {
  const seen = await shed();
  // Hand tools due on 23 March: 3 days late makes 0.75, 5 days late makes 1.25.
  assert.equal(accepted(seen.handThreeDaysLate).feeCents, 70);
  assert.equal(accepted(seen.handFiveDaysLate).feeCents, 120);
});

test('the fee of a loan never exceeds the cap of its category', async () => {
  const seen = await shed();
  assert.equal(accepted(seen.handVeryLate).feeCents, 500);
  assert.equal(accepted(seen.powerVeryLate).feeCents, 3000);
  assert.equal(accepted(seen.danAfter).owedCents, 3500);
});

test('a loan still out shows what it would cost today, a returned loan what was charged', async () => {
  const seen = await shed();
  const running = accepted(seen.runningThreeDaysLate);
  assert.equal(running.returnedOn, null);
  assert.equal(running.feeCents, 70);
  // A garden tool due on 12 March and still out on 28 March: 16 x 0.50.
  assert.equal(accepted(seen.gardenStillOut).feeCents, 800);
  // Returned on 15 March with 1.50 charged, read again on 25 March.
  assert.equal(accepted(seen.gardenLongAfter).feeCents, 150);
});

test('a member owes the fees charged on returned loans, not the running ones', async () => {
  const seen = await shed();
  // On 26 March both tools are late and still out.
  assert.equal(accepted(seen.catBeforeReturn).owedCents, 0);
  // On 28 March the hand tool is back (1.20 charged), the garden tool is still out.
  assert.equal(accepted(seen.catAfterReturn).owedCents, 120);
});

test('a payment reduces what the member owes', async () => {
  const seen = await shed();
  assert.equal(accepted(seen.eveOwes).owedCents, 150);
  const payment = accepted(seen.payment, 201);
  assert.match(String(payment.id), /^P\d+$/);
  assert.equal(payment.memberId, seen.eveOwes.body.id);
  assert.equal(payment.amountCents, 100);
  assert.equal(payment.paidOn, '2026-03-15');
  assert.equal(accepted(seen.eveAfterPayment).owedCents, 50);
});

test('a payment that is not a positive whole number of cents is refused', async () => {
  const seen = await shed();
  assert.equal(seen.wrongAmounts.length, 4);
  for (const answer of seen.wrongAmounts) refused(answer, 400, 'invalid_input');
});

test('paying more than is owed is refused with overpayment', async () => {
  const seen = await shed();
  refused(seen.tooMuch, 409, 'overpayment');
  assert.equal(accepted(seen.eveAfterTooMuch).owedCents, 50);
});

test('the pay command of the command line records a payment', async () => {
  const seen = await shed();
  assert.equal(seen.cliPay.code, 0, seen.cliPay.stderr);
  assert.equal(accepted(seen.fayAfterCli).owedCents, 50);
  assert.equal(seen.cliPayTooMuch.code, 1);
  assert.match(seen.cliPayTooMuch.stderr, /overpayment/);
});

test('the service reads the fee numbers from config/rules.json', async () => {
  const seen = await otherNumbers();
  // 0.40 a day, one day of grace, rounded down to 0.50, capped at 1.00.
  assert.equal(accepted(seen.twoDaysLate).feeCents, 50);
  assert.equal(accepted(seen.threeDaysLate).feeCents, 100);
});

test('config/rules.json holds the fee numbers under the agreed keys', () => {
  const config = JSON.parse(projectFile('config/rules.json'));
  assert.equal(config.categories?.hand?.lateFeeCents, 25);
  assert.equal(config.categories?.garden?.lateFeeCents, 50);
  assert.equal(config.categories?.power?.lateFeeCents, 150);
  assert.equal(config.categories?.hand?.feeCapCents, 500);
  assert.equal(config.categories?.garden?.feeCapCents, 1000);
  assert.equal(config.categories?.power?.feeCapCents, 3000);
  assert.equal(config.graceDays, 2);
  assert.equal(config.feeRoundingCents, 10);
});

// Amounts are written like 0.25.
const AMOUNTS = [
  /\b0\.25\b/,
  /\b0\.50\b/,
  /\b1\.50\b/,
  /\b5\.00\b/,
  /\b10\.00\b/,
  /\b30\.00\b/,
  /\b0\.10\b/,
];
const GRACE = [number('2', 'two'), DAYS, /grace|late/i];

test('the rules document states the fees, the grace period, the caps and the rounding', () => {
  const rules = projectFile('docs/rules.md');
  for (const amount of AMOUNTS) assert.match(rules, amount);
  sectionSays(rules, ...GRACE);
});

test('the committed card states the fees and equals a fresh build', async () => {
  const card = projectFile('dist/rules-card.html');
  for (const amount of AMOUNTS) assert.match(card, amount);
  sectionSays(card, ...GRACE);
  committedCardIsFresh(await freshCard());
});
