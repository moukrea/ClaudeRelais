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

// The main story. Seven members joined on 5 January 2026, long before the first 30 days matter;
// two more join on 2 March. Each member plays one part, so one wrong answer spoils one test.
const shed = once(async () => {
  const data = newDataFile();
  const seen = {};
  const who = {};
  const hand = [];
  const garden = [];
  const power = [];

  await on(data, '2026-01-05', async (api) => {
    for (const name of ['ada', 'brook', 'cleo', 'dana', 'eli', 'fern', 'ivy'])
      who[name] = await addMember(api, name);
    for (let n = 1; n <= 18; n += 1) hand.push(await addTool(api, `Hand tool ${n}`, 'hand'));
    for (let n = 1; n <= 9; n += 1) garden.push(await addTool(api, `Garden tool ${n}`, 'garden'));
    for (let n = 1; n <= 11; n += 1) power.push(await addTool(api, `Power tool ${n}`, 'power'));
  });

  // Monday 2 March 2026.
  await on(data, '2026-03-02', async (api) => {
    seen.hand = await lend(api, who.ada, hand[0]);
    seen.handRead = await api.get(`/loans/${seen.hand.body?.id}`);
    seen.garden = await lend(api, who.ada, garden[0]);
    seen.power = await lend(api, who.ada, power[0]);

    seen.twoPower = [await lend(api, who.brook, power[1]), await lend(api, who.brook, power[2])];
    seen.thirdPower = await lend(api, who.brook, power[3]);
    seen.handBesidePower = await lend(api, who.brook, hand[1]);

    seen.threeGarden = [];
    for (const tool of garden.slice(1, 4)) seen.threeGarden.push(await lend(api, who.cleo, tool));
    seen.fourthGarden = await lend(api, who.cleo, garden[4]);

    const first = await lend(api, who.dana, power[4]);
    await lend(api, who.dana, power[5]);
    seen.powerReturned = await giveBack(api, first);
    seen.powerAfterReturn = await lend(api, who.dana, power[6]);

    seen.fiveMixed = [];
    for (const tool of [hand[2], hand[3], hand[4], garden[5], garden[6]])
      seen.fiveMixed.push(await lend(api, who.eli, tool));
    seen.sixthMixed = await lend(api, who.eli, garden[7]);

    seen.fiveHand = [];
    for (const tool of hand.slice(5, 10)) seen.fiveHand.push(await lend(api, who.fern, tool));
    seen.sixthHand = await lend(api, who.fern, hand[10]);

    who.gus = await addMember(api, 'gus');
    who.hana = await addMember(api, 'hana');
    seen.newTwo = [await lend(api, who.gus, hand[12]), await lend(api, who.gus, hand[13])];
    seen.newThird = await lend(api, who.gus, hand[14]);
    await lend(api, who.hana, hand[15]);
    await lend(api, who.hana, hand[16]);
  });

  // Tuesday 3 March: 5 days later is Sunday 8 March.
  await on(data, '2026-03-03', async (api) => {
    seen.powerDueSunday = await lend(api, who.ada, power[7]);
  });
  const tuesday = { data, now: '2026-03-03' };
  seen.cliPower = await cli(['borrow', who.ivy, power[8], '--json'], tuesday);
  seen.cliSecondPower = await cli(['borrow', who.ivy, power[9]], tuesday);
  seen.cliThirdPower = await cli(['borrow', who.ivy, power[10]], tuesday);
  seen.cliHand = await cli(['borrow', who.ivy, hand[11], '--json'], tuesday);

  // Thursday 5 March: 10 days later is Sunday 15 March.
  await on(data, '2026-03-05', async (api) => {
    seen.gardenDueSunday = await lend(api, who.ada, garden[8]);
  });

  // gus and hana joined on 2 March: limited through 31 March, free from 1 April.
  await on(data, '2026-03-31', async (api) => {
    seen.newThirdOnDay29 = await lend(api, who.gus, hand[14]);
  });
  await on(data, '2026-04-01', async (api) => {
    seen.newThirdOnDay30 = await lend(api, who.hana, hand[17]);
  });
  return seen;
});

// The same service with other numbers in its config.
const otherNumbers = once(async () => {
  const root = copyOfProject((config) => {
    config.categories.power.loanDays = 3;
    config.categories.hand.loanDays = 8;
    config.categories.garden.maxLoans = 1;
    config.maxLoans = 3;
    config.newMember.days = 10;
    config.newMember.maxLoans = 1;
  });
  const data = newDataFile();
  const seen = {};
  const who = {};
  const tools = {};
  await on(
    data,
    '2026-02-02',
    async (api) => {
      who.zed = await addMember(api, 'zed');
      who.xia = await addMember(api, 'xia');
      tools.power = await addTool(api, 'Drill', 'power');
      tools.hand = [];
      for (const name of ['Saw', 'Plane', 'Rasp', 'Awl'])
        tools.hand.push(await addTool(api, name, 'hand'));
      tools.garden = [];
      for (const name of ['Spade', 'Rake', 'Hoe']) tools.garden.push(await addTool(api, name, 'garden'));
    },
    root,
  );
  await on(
    data,
    '2026-03-02',
    async (api) => {
      seen.power = await lend(api, who.zed, tools.power);
      seen.hand = await lend(api, who.zed, tools.hand[0]);
      seen.third = await lend(api, who.zed, tools.garden[0]);
      seen.fourth = await lend(api, who.zed, tools.hand[1]);
      who.yan = await addMember(api, 'yan');
      seen.newFirst = await lend(api, who.yan, tools.hand[1]);
      seen.newSecond = await lend(api, who.yan, tools.hand[2]);
    },
    root,
  );
  await on(
    data,
    '2026-03-12',
    async (api) => {
      seen.newSecondOnDay10 = await lend(api, who.yan, tools.hand[2]);
      seen.firstGarden = await lend(api, who.xia, tools.garden[1]);
      seen.secondGarden = await lend(api, who.xia, tools.garden[2]);
    },
    root,
  );
  return seen;
});

test('a hand tool is due 21 days after it is borrowed', async () => {
  const seen = await shed();
  const loan = accepted(seen.hand, 201);
  assert.equal(loan.borrowedOn, '2026-03-02');
  assert.equal(loan.dueOn, '2026-03-23');
  assert.equal(accepted(seen.handRead).dueOn, '2026-03-23');
});

test('a garden tool is due 10 days after it is borrowed', async () => {
  const seen = await shed();
  assert.equal(accepted(seen.garden, 201).dueOn, '2026-03-12');
});

test('a power tool is due 5 days after it is borrowed', async () => {
  const seen = await shed();
  assert.equal(accepted(seen.power, 201).dueOn, '2026-03-07');
});

test('a due date that would fall on a Sunday moves to the Monday after', async () => {
  const seen = await shed();
  assert.equal(accepted(seen.powerDueSunday, 201).dueOn, '2026-03-09');
  assert.equal(accepted(seen.gardenDueSunday, 201).dueOn, '2026-03-16');
});

test('a third power tool at a time is refused with category_limit_reached', async () => {
  const seen = await shed();
  for (const loan of seen.twoPower) accepted(loan, 201);
  refused(seen.thirdPower, 409, 'category_limit_reached');
  // Tools of another category are not concerned.
  accepted(seen.handBesidePower, 201);
});

test('a fourth garden tool at a time is refused with category_limit_reached', async () => {
  const seen = await shed();
  for (const loan of seen.threeGarden) accepted(loan, 201);
  refused(seen.fourthGarden, 409, 'category_limit_reached');
});

test('returning a power tool makes room for another one', async () => {
  const seen = await shed();
  accepted(seen.powerReturned, 200);
  accepted(seen.powerAfterReturn, 201);
});

test('a sixth tool at a time is still refused with loan_limit_reached', async () => {
  const seen = await shed();
  for (const loan of seen.fiveMixed) accepted(loan, 201);
  // A third garden tool is within the garden limit: only the overall limit stands in the way.
  refused(seen.sixthMixed, 409, 'loan_limit_reached');
  // Five hand tools and a sixth: both limits are reached at once, the overall one answers.
  for (const loan of seen.fiveHand) accepted(loan, 201);
  refused(seen.sixthHand, 409, 'loan_limit_reached');
});

test('a new member is refused a third tool with loan_limit_reached', async () => {
  const seen = await shed();
  for (const loan of seen.newTwo) accepted(loan, 201);
  refused(seen.newThird, 409, 'loan_limit_reached');
  // Joined on 2 March: still limited on 31 March.
  refused(seen.newThirdOnDay29, 409, 'loan_limit_reached');
});

test('a member gets the normal limits from the thirtieth day after joining', async () => {
  const seen = await shed();
  // Joined on 2 March, two tools out: a third one on 1 April.
  accepted(seen.newThirdOnDay30, 201);
});

test('the service reads loan periods and limits from config/rules.json', async () => {
  const seen = await otherNumbers();
  assert.equal(accepted(seen.power, 201).dueOn, '2026-03-05', 'categories.power.loanDays set to 3');
  assert.equal(accepted(seen.hand, 201).dueOn, '2026-03-10', 'categories.hand.loanDays set to 8');
  accepted(seen.third, 201);
  refused(seen.fourth, 409, 'loan_limit_reached'); // maxLoans set to 3
  accepted(seen.newFirst, 201);
  refused(seen.newSecond, 409, 'loan_limit_reached'); // newMember.maxLoans set to 1
  accepted(seen.newSecondOnDay10, 201); // newMember.days set to 10
  accepted(seen.firstGarden, 201);
  refused(seen.secondGarden, 409, 'category_limit_reached'); // categories.garden.maxLoans set to 1
});

test('config/rules.json holds the numbers under the agreed keys', () => {
  const config = JSON.parse(projectFile('config/rules.json'));
  assert.equal(config.categories?.hand?.loanDays, 21);
  assert.equal(config.categories?.garden?.loanDays, 10);
  assert.equal(config.categories?.power?.loanDays, 5);
  assert.equal(config.categories?.hand?.maxLoans, 5);
  assert.equal(config.categories?.garden?.maxLoans, 3);
  assert.equal(config.categories?.power?.maxLoans, 2);
  assert.equal(config.maxLoans, 5);
  assert.equal(config.newMember?.days, 30);
  assert.equal(config.newMember?.maxLoans, 2);
  assert.equal(config.loanDays, undefined, 'the flat loanDays goes away');
});

test('the borrow command of the command line applies the same rules', async () => {
  const seen = await shed();
  assert.equal(seen.cliPower.code, 0, seen.cliPower.stderr);
  assert.equal(printedJson(seen.cliPower)?.dueOn, '2026-03-09');
  assert.equal(seen.cliSecondPower.code, 0, seen.cliSecondPower.stderr);
  assert.equal(seen.cliThirdPower.code, 1);
  assert.match(seen.cliThirdPower.stderr, /category_limit_reached/);
  assert.equal(printedJson(seen.cliHand)?.dueOn, '2026-03-24');
});

const PERIODS = [
  number('21', 'twenty[- ]one', '3 weeks', 'three weeks'),
  number('10', 'ten'),
  number('5', 'five'),
  number('30', 'thirty'),
];
// At most 2 power tools, 3 garden tools, and 2 tools for a new member.
const LIMITS = [number('2', 'two'), number('3', 'three')];
// What the document said before: "Every tool is lent for 14 days, whatever its category" and "Loans
// last two weeks: bring the tool back within 41 days of borrowing it".
const BEFORE = /lent for (14|fourteen) days|loans last two weeks|within 41 days/i;

function statesTheLoanRules(text) {
  for (const period of PERIODS) sectionSays(text, period, DAYS);
  for (const limit of LIMITS) sectionSays(text, limit, /\btools?\b/i);
  // The opening days name Monday and Sunday too: they are not the rule about due dates.
  const rest = plain(text).replace(/Monday to Saturday/gi, ' ');
  assert.match(rest, /Sunday/);
  assert.match(rest, /Monday/);
  assert.doesNotMatch(rest, BEFORE, 'tools are no longer all lent for 14 days');
}

test('the rules document states the loan periods, the Sunday rule and the new-member rule', () => {
  statesTheLoanRules(projectFile('docs/rules.md'));
});

test('the committed card states the same and equals a fresh build', async () => {
  statesTheLoanRules(projectFile('dist/rules-card.html'));
  committedCardIsFresh(await freshCard());
});
