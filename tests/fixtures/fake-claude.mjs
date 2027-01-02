#!/usr/bin/env node
import {
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  appendFileSync,
  rmSync,
  utimesSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { invoke } from './rpc.mjs';
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log(
    '--restricted --resume --mcp-config --permission-mode --strict-mcp-config --settings --session-id --tools --disallowedTools --effort',
  );
  process.exit();
}
if (args.includes('--version')) {
  console.log('Claude simulator');
  process.exit();
}
// Who is signed in, for the tests that name an account.
const signed = join(process.env.CLAUDE_CONFIG_DIR ?? '.', '.credentials.json');
const account = existsSync(signed) ? JSON.parse(readFileSync(signed, 'utf8')).account : undefined;
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: !!account, storedLoginOrganizationUuid: account }));
  process.exit(account ? 0 : 1);
}
const val = (k) => args[args.indexOf(k) + 1];
const caches = [
  process.env.CLAUDE_CODE_PROMPT_CACHE_TTL,
  process.env.CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL,
  process.env.ENABLE_PROMPT_CACHING_1H,
];
if (!process.env.RELAIS_TTY) {
  const settings = args.includes('--settings')
    ? JSON.parse(readFileSync(val('--settings'), 'utf8'))
    : {};
  const stops = (settings.hooks?.Stop ?? []).flatMap((group) => group.hooks);
  // The person goes on in other sessions of the same window: each opens as the
  // one before it closes, and answers once.
  const moves = [val(args.includes('--resume') ? '--resume' : '--session-id')];
  if (existsSync('moves.txt')) {
    const folder = join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'synthetic');
    mkdirSync(folder, { recursive: true });
    const fire = (event, word) => {
      const input = { session_id: moves.at(-1), hook_event_name: event, source: word, reason: word };
      for (const group of settings.hooks[event] ?? [])
        if (new RegExp('^(?:' + (group.matcher ?? '.*') + ')$').test(word))
          for (const { command } of group.hooks)
            execFileSync('/bin/sh', ['-c', command], { input: JSON.stringify(input) });
    };
    const speak = () => {
      const usage = { input_tokens: 100, output_tokens: 6, cache_read_input_tokens: 400 };
      const message = { model: 'synthetic-local', usage, content: [] };
      const timestamp = new Date().toISOString();
      const row = { type: 'assistant', requestId: randomUUID(), timestamp, message };
      const file = join(folder, moves.at(-1) + '.jsonl');
      appendFileSync(file, JSON.stringify(row) + '\n');
      // The clock of a file system can lag behind.
      const lag = Date.now() / 1000 - 0.05;
      utimesSync(file, lag, lag);
    };
    speak();
    for (const source of readFileSync('moves.txt', 'utf8').trim().split(' ')) {
      fire('SessionEnd', source === 'clear' ? 'clear' : 'resume');
      moves.push(randomUUID());
      fire('SessionStart', source);
      speak();
    }
  }
  console.log(
    JSON.stringify({
      args: args.filter((v) => !v.startsWith('{')),
      context: args.includes('--append-system-prompt-file')
        ? readFileSync(val('--append-system-prompt-file'), 'utf8')
        : '',
      ttl: process.env.CLAUDE_CODE_PROMPT_CACHE_TTL,
      caches,
      moves,
      stop: stops.find((h) => h.asyncRewake),
      end: stops.find((h) => !h.asyncRewake),
      before: settings.hooks?.PreToolUse,
      window: process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW,
      windows: [settings.autoCompactWindow, settings.modelSettings],
      worktree: settings.worktree,
      cap: process.env.BASH_MAX_OUTPUT_LENGTH,
      code: process.env.CLAUDE_CODE_EXPERIMENTAL_CODE_MODE,
    }),
  );
  process.exit();
}
const channel = process.env.RELAIS_TTY;
assert.ok(process.stdin.isTTY && process.stdout.isTTY);
// Before anything else, Claude Code asks whether a repository it does not know
// is trusted, and keeps the answer in its own file. Only the tests that write
// that file meet the question.
const own = join(process.env.CLAUDE_CONFIG_DIR ?? '.', '.claude.json');
if (existsSync(own)) {
  const where = ['rev-parse', '--path-format=absolute', '--git-common-dir'];
  const root = dirname(execFileSync('git', where, { encoding: 'utf8' }).trim());
  if (!JSON.parse(readFileSync(own, 'utf8')).projects[root]?.hasTrustDialogAccepted) {
    console.log('Trust this repository?');
    setInterval(() => {}, 60_000);
    await new Promise(() => {});
  }
}
for (const flag of ['--max-budget-usd', '-p', '--print', '--max-turns']) assert.ok(!args.includes(flag));
function exchange(data) {
  return new Promise((resolve, reject) => {
    const stream = createConnection(channel);
    stream.setEncoding('utf8');
    stream.once('error', reject);
    let response = '';
    stream.on('data', (chunk) => {
      response += chunk;
      if (response.includes('\n')) {
        stream.destroy();
        resolve(JSON.parse(response));
      }
    });
    stream.write(JSON.stringify(data) + '\n');
  });
}
const session = val(args.includes('--resume') ? '--resume' : '--session-id');
const role = process.env.RELAIS_CHILD;
const folder = join(
  process.env.CLAUDE_CONFIG_DIR || join(dirname(channel), 'config'),
  'projects',
  'synthetic',
);
mkdirSync(folder, { recursive: true });
const transcript = join(folder, session + '.jsonl');
// Claude Code opens no new session under an id already used.
if (args.includes('--session-id') && existsSync(transcript)) process.exit(1);
const previous = existsSync(transcript)
  ? readFileSync(transcript, 'utf8').trim().split('\n').length * 0.02
  : 0;
const pulse = (type, detail = {}) => exchange({ type, session, transcript, ...detail });
await pulse('SessionStart');
await pulse('Status', { usd: previous });
const prompt = randomUUID();
const { text: opening } = await pulse('UserPromptSubmit', { prompt });
assert.ok(opening);
// Tests can inspect exactly what a delegate was started with.
if (process.env.FAKE_CLAUDE_RECORD)
  writeFileSync(
    process.env.FAKE_CLAUDE_RECORD + '.' + role + '.json',
    JSON.stringify({
      args,
      opening,
      agents: process.env.RELAIS_AGENTS ?? null,
      source: process.env.RELAIS_SOURCE ?? null,
      context: process.env.RELAIS_CONTEXT ?? null,
      rules: process.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS ?? null,
      caches,
    }),
  );
// A long dossier arrives as a file the session reads itself.
const handed = /(?:The ticket|Your request) is in the file (.+?)\. Read it whole/.exec(opening);
const input = handed ? opening + '\n' + readFileSync(handed[1], 'utf8') : opening;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// An ordinary session on the plain path ends on a message, not on JSON. It
// remembers so when it is resumed with nothing but the next thing to do.
const ordinary = join(folder, session + '.plain');
if (/Once you stop, Relais runs|asks for a written result/.test(input)) writeFileSync(ordinary, '');
const plain = role === 'worker' && existsSync(ordinary);
const file = join(process.cwd(), 'answer.cjs');
const mode = existsSync('mode.txt') ? readFileSync('mode.txt', 'utf8').trim() : 'normal';
let result;
if (role === 'consult') result = { answer: 'I checked the calculation.' };
if (role === 'plan') result = { plan: 'Check the calculation and fix the answer.' };
if (role === 'review') {
  // Every time, or the first one only.
  const said = join(folder, 'refused');
  const once = ['reject-once', 'tries'].includes(mode);
  const refused = mode === 'reject' || (once && !existsSync(said));
  if (refused) writeFileSync(said, '');
  result = { ok: !refused, text: refused ? 'Case to fix' : 'No defects found' };
}
if (role === 'patch') {
  result =
    mode === 'fallback'
      ? { changes: [{ path: '../unexpected', before: '40', after: '42' }], summary: 'Error' }
      : { changes: [{ path: 'answer.cjs', before: '40', after: '42' }], summary: '42', assumptions: [] };
}
if (mode.startsWith('overnight-') && role === 'worker') {
  const fr = mode.endsWith('-fr');
  if (existsSync('fee.js')) {
    const choice = fr
      ? 'Après remise. À 48 €, on paie 5 € de port.'
      : 'After discounts. At $48, charge $5 for shipping.';
    if (!input.includes(choice)) {
      result = {
        question: fr
          ? '52 € avant remise, 48 € après. Le port est offert ?'
          : '$52 before the coupon, $48 after. Is shipping free?',
        choices: [choice, fr ? 'Avant remise.' : 'Before discounts.'],
        recommendation: choice,
      };
    } else {
      writeFileSync('fee.js', 'module.exports = afterDiscount => afterDiscount >= 50 ? 0 : 5\n');
      appendFileSync('checks.cjs', 'assert.equal(fee(50), 0)\nassert.equal(fee(52 - 4), 5)\n');
      result = {
        plan: 'Check discounts',
        summary: 'Compute shipping on the discounted total',
        assumptions: [],
      };
    }
  } else {
    const previous = readFileSync('cart.js', 'utf8');
    // The local suite covers a missing fee and paid shipping. Only the joint
    // check exposes the first implementation's treatment of zero.
    const retry = previous.includes('shipping || 5');
    assert.ok(retry || input.includes('shipping: 0'), 'API contract missing');
    if (retry) {
      assert.match(input, /Fix this failure without weakening the checks/);
      // Cross-project logs stay on the runner. Only the failure and the
      // published contract go back to the agent.
      assert.match(input, /regression \(1\)/);
      assert.doesNotMatch(input, /Expected 50 with free shipping/);
    }
    const fallback = retry ? '??' : '||';
    writeFileSync(
      'cart.js',
      'module.exports = (sum, shipping) => sum + (shipping ' + fallback + ' 5)\n',
    );
    result = { plan: 'Use the API fee', summary: 'Show the cart total', assumptions: [] };
  }
} else if (mode === 'shipping') {
  const fr = existsSync('panier.js');
  const file = fr ? 'panier.js' : 'cart.js';
  const tests = fr ? 'panier.test.js' : 'cart.test.js';
  const amount = fr ? 'apresRemise' : 'afterDiscount';
  const rule = `return ${amount} >= 50 ? 0 : 5`;
  const choice = fr ? 'Utilise le montant après remise.' : 'Use the discounted amount.';
  if (role === 'plan') result = { plan: `Edit ${file} and test 49, 50 and a coupon.` };
  if (role === 'consult') {
    assert.ok(input.includes(file));
    assert.ok(existsSync(tests));
    result = { answer: `Only ${file} and ${tests} need to change.` };
  }
  if (role === 'worker' && !input.includes(choice)) {
    result = {
      question: fr
        ? 'Un panier de 52 € passe à 48 € après remise. Le port est offert ?'
        : 'A coupon cuts a $52 order to $48. Does it still ship free?',
      choices: [choice, fr ? 'Utilise le montant initial.' : 'Use the original amount.'],
      recommendation: choice,
    };
  } else if (role === 'worker') {
    writeFileSync(file, readFileSync(file, 'utf8').replace('return 5', rule));
    appendFileSync(tests, 'assert.equal(cost(50), 0)\nassert.equal(cost(52 - 4), 5)\n');
    result = {
      plan: 'Test the threshold',
      summary: 'Apply the cutoff after discounts',
      assumptions: [],
    };
  } else if (role === 'review') {
    assert.ok(readFileSync(file, 'utf8').includes(rule));
    assert.ok(readFileSync(tests, 'utf8').includes('52 - 4'));
    result = { ok: true, text: 'Threshold checked after discounts.' };
  }
} else if (role === 'worker' && !existsSync('src/format.cjs')) {
  if (
    (['ask', 'server-ask'].includes(mode) && !input.includes('Choice forty-two')) ||
    // In a bundle, the second step asks.
    (mode === 'series-ask' && readFileSync(file, 'utf8').includes('42')) ||
    (mode === 'dependent' && !input.includes('Calculation fixed'))
  )
    result = {
      question: 'Which value?',
      choices: ['Choice forty-two', 'Zero'],
      recommendation: 'Choice forty-two',
    };
  else if (mode === 'ask-image' && !input.includes('The second screen')) {
    // The session shows two screens, kept outside the project. One path is wrong.
    const dir = mkdtempSync(join(tmpdir(), 'relais-shots-'));
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    writeFileSync(join(dir, 'first.png'), png);
    writeFileSync(join(dir, 'second.png'), png);
    writeFileSync(join(dir, 'notes.txt'), 'Not an image');
    result = {
      question: 'Which screen should ship?',
      choices: ['The first screen', 'The second screen'],
      recommendation: 'The second screen',
      images: [join(dir, 'first.png'), join(dir, 'second.png'), join(dir, 'notes.txt')],
    };
  } else if (mode.startsWith('report')) {
    // A ticket that asks for a text. One variant breaks the rule and edits a file.
    if (!args.includes('--resume')) assert.match(input, /written result, not a change/);
    if (mode === 'report-edit') writeFileSync(file, 'module.exports = 42\n');
    result = {
      plan: 'Read then compare',
      summary: 'Forty-two is the better value',
      report:
        '# Comparison\n\nForty-two passes the check. Read in answer.cjs.' +
        (mode === 'report-long' ? '\n' + 'One more line of evidence.\n'.repeat(240) : '') +
        (mode === 'report-huge' ? '\n' + 'One more line of evidence.\n'.repeat(600) : ''),
      assumptions: [],
    };
  } else if (mode === 'idle') {
    result = { summary: 'The answer is already right: nothing to change.' };
  } else if (mode === 'halt') {
    writeFileSync(file, 'module.exports = 41\n');
    process.exit(1);
  } else if (mode === 'wait') {
    writeFileSync(file, 'module.exports = 41\n');
    await new Promise((r) => setTimeout(r, 120000));
  } else {
    const next = mode.startsWith('series') && readFileSync(file, 'utf8').includes('42');
    // A resumed session has written its file, and is not told its name again.
    if (['queue', 'apart'].includes(mode))
      for (const name of input.match(/note[1-9]\.txt/) ?? [])
        writeFileSync(name, input.includes('better') ? 'Better\n' : 'OK\n');
    // Each session keeps to the file its ticket names.
    if (mode !== 'apart')
      writeFileSync(next ? 'notes.txt' : file, next ? '42\n' : 'module.exports = 42\n');
    // Each time it is called, a session adds a line.
    if (mode === 'tries') appendFileSync('tries.txt', 'x\n');
    if (mode === 'big')
      writeFileSync(file, 'module.exports = 42\n' + '// <script>alert("unsafe")</script>\n'.repeat(220));
    if (mode === 'binary') writeFileSync(join(process.cwd(), 'sample.bin'), Buffer.alloc(500, 0));
    // A test, with the data it reads and the page it is compared with.
    if (mode === 'test-data') {
      mkdirSync('test/fixtures', { recursive: true });
      writeFileSync('test/answer.test.cjs', "require('assert').equal(require('../answer.cjs'), 42)\n");
      writeFileSync('test/values.json', '[42]\n');
      writeFileSync('test/fixtures/page.md', '# Forty-two\n');
      writeFileSync('test/fixtures/page.test.cjs', 'throw Error("read by a test, never run")\n');
    }
    // A change that goes past its scope and edits a line of an existing test.
    if (mode === 'spread') {
      writeFileSync('other.txt', 'Changed too\n');
      writeFileSync('answer.test.cjs', "require('assert').equal(require('./answer.cjs'), 42)\n");
    }
    if (mode === 'long-docs')
      for (const name of ['GUIDE.md', 'answer.test.cjs', 'bundle.cjs'])
        writeFileSync(name, '// One more line\n'.repeat(500));
    // What no reviewer could read whole.
    if (mode === 'huge-build') writeFileSync('bundle.cjs', '// One more line\n'.repeat(20000));
    // Generated files, two of them in places that call for a look.
    if (mode === 'locks') {
      mkdirSync('vendor/auth', { recursive: true });
      writeFileSync('vendor/auth/login.js', 'module.exports = () => true\n');
      writeFileSync('package-lock.json', '{"line": 1}\n'.repeat(2500));
      writeFileSync('bundle.min.js', 'x\n');
    }
    // The first attempt breaks something else. Told so, the session repairs it.
    if (mode === 'breaks')
      writeFileSync('broken.txt', /these fail with the change/.test(input) ? 'no\n' : 'yes\n');
    // Told of a failure, the session leaves its work as it is and says why.
    if (mode === 'stubborn') writeFileSync('broken.txt', 'yes\n');
    result = {
      plan: 'Fix then test',
      summary:
        mode === 'stubborn' && /these fail with the change/.test(input)
          ? 'This failure is not mine'
          : 'Calculation fixed',
      ...(mode === 'finding' ? { findings: ['The notification omits the deadline.'] } : {}),
      assumptions: mode === 'assumption' || (mode.startsWith('series') && !next) ? ['Integer'] : [],
    };
  }
}
if (input.includes('label(1)') || existsSync('src/format.cjs')) {
  const path = 'src/format.cjs',
    before = "n + ' files'",
    after = "n + (n===1?' file':' files')";
  if (role === 'patch')
    result = { changes: [{ path, before, after }], summary: 'Check the singular form', assumptions: [] };
  if (role === 'worker') {
    writeFileSync(path, readFileSync(path, 'utf8').replace(before, after));
    result = { plan: 'Handle singular count', summary: 'Check the singular form', assumptions: [] };
  }
}
// A session that commits its work itself, as the project's rules ask.
if (role === 'worker' && process.env.FAKE_CLAUDE_COMMIT) {
  const who = ['-c', 'user.name=Agent', '-c', 'user.email=agent@example.test'];
  execFileSync('git', ['add', '-A']);
  execFileSync('git', [...who, 'commit', '-qm', process.env.FAKE_CLAUDE_COMMIT]);
}
// Names a session would derive from the project's rules. A list has what each turn
// of an agent says, and the last one stands for those that follow.
if (role === 'worker' && process.env.FAKE_CLAUDE_NAMES && result && !result.question) {
  const all = [JSON.parse(process.env.FAKE_CLAUDE_NAMES)].flat();
  const turns = join(folder, 'turns');
  const nth = existsSync(turns) ? readFileSync(turns, 'utf8').length : 0;
  appendFileSync(turns, 'x');
  Object.assign(result, all[Math.min(nth, all.length - 1)]);
}
// A session that writes more than its fields hold: the work is done all the same.
if (mode === 'wordy' && result && !result.question) {
  if (result.plan) result.plan = 'One more step of the plan. '.repeat(90);
  if (result.summary) result.summary = 'One more word on the result. '.repeat(90);
  if (role === 'review') result.text = 'One more remark on the diff. '.repeat(90);
}
// How the answer is written. A real session often says a word around its
// JSON, and sometimes ends on that word alone until it is asked again.
let answer = JSON.stringify(result);
if (plain && result && !result.question) answer = result.report ?? result.summary;
if (mode === 'prose')
  answer = 'The checks pass, here is my result:\n\n```json\n' + answer + '\n```\nDone.';
if (mode === 'mute' && !/did not end with the JSON object/.test(opening))
  answer = 'The calculation is fixed and the checks pass.';
const usage = { input_tokens: 100, output_tokens: 6, cache_read_input_tokens: 400 };
const row = (value) =>
  appendFileSync(transcript, JSON.stringify({ timestamp: new Date().toISOString(), ...value }) + '\n');
const spoke = (content = []) =>
  row({
    type: 'assistant',
    requestId: randomUUID(),
    message: { model: 'synthetic-local', usage, content },
  });
const queue = (operation) => row({ type: 'queue-operation', operation });
// A reviewer that reads what it is given, then each part of a long diff, one
// request at a time.
const parts = /Remaining diff chunks · (\d+)/.exec(opening)?.[1];
if (mode === 'huge-build' && parts) {
  const { relais } = JSON.parse(val('--mcp-config')).mcpServers;
  const names = [...(handed ? ['Read'] : []), ...Array(+parts).fill('next_diff')];
  for (const name of names) {
    const toolId = randomUUID();
    spoke([{ type: 'tool_use', id: toolId, name, input: {} }]);
    if ((await pulse('PreToolUse', { toolId })).deny) break;
    if (name === 'next_diff') await invoke(relais, name);
  }
}
// On the guided path, a session that has its work checked before it answers.
if (mode === 'checks' && role === 'worker') {
  const { relais } = JSON.parse(val('--mcp-config')).mcpServers;
  const toolId = randomUUID();
  spoke([{ type: 'tool_use', id: toolId, name: 'check', input: {} }]);
  await pulse('PreToolUse', { toolId });
  const said = await invoke(relais, 'check').catch((e) => e.message);
  writeFileSync(process.env.FAKE_CLAUDE_RECORD + '.check', said);
  const [, left] = /^In the worktree since then: (\S+)\. Remove/m.exec(said) ?? [];
  if (left) rmSync(left);
}
// A reviewer that never stops reading, until it is told to answer or is cut.
if (mode === 'long-review' && role === 'review')
  for (;;) {
    const toolId = randomUUID();
    spoke([{ type: 'tool_use', id: toolId, name: 'Read', input: {} }]);
    const reply = await pulse('PreToolUse', { toolId });
    if (reply.deny) {
      assert.match(reply.deny, /one request left/);
      break;
    }
    if (reply.stop) await wait(20000);
  }
// The first session does its work and hangs. Resumed, it works for longer than
// a silent one is waited for.
if (mode === 'hang' && role === 'worker') {
  const again = args.includes('--resume');
  for (let step = 0; step < (again ? 9 : 1); step++) {
    const toolId = randomUUID();
    spoke([{ type: 'tool_use', id: toolId, name: 'Read', input: {} }]);
    await pulse('PreToolUse', { toolId });
    await pulse('Status', { usd: previous + 0.02, prompt });
    await wait(again ? 400 : 60000);
  }
}
// The first session hangs before it sends anything.
if (mode === 'hang-mute' && role === 'worker' && !existsSync(join(folder, 'mute'))) {
  writeFileSync(join(folder, 'mute'), '');
  row({ type: 'user', message: { role: 'user', content: opening } });
  await wait(60000);
}
if (mode === 'wait' && role === 'review') await wait(120000);
// The first review is cut by an error of the service. The next one ends.
if (mode === 'cut-review' && role === 'review' && !existsSync(join(folder, 'cut'))) {
  writeFileSync(join(folder, 'cut'), '');
  spoke();
  await pulse('Status', { usd: previous + 0.02, prompt });
  await pulse('StopFailure', { error: 'server_error' });
  await wait(20000);
}
// The quota runs out while the first session works. Or nothing answers the
// first two, which have sent nothing. Or the session taken up again closes.
const outages = join(folder, 'outages');
const failures = existsSync(outages) ? readFileSync(outages, 'utf8').length : 0;
// In a bundle, the quota runs out during the second step.
const second = mode === 'series-quota' && existsSync('notes.txt');
const cuts = { 'report-quota': 1, 'report-gone': 1, 'report-down': 2 }[mode] ?? Number(second);
if (role === 'worker' && mode === 'report-gone' && failures) process.exit(1);
if (role === 'worker' && failures < cuts) {
  appendFileSync(outages, 'x');
  if (mode !== 'report-down') {
    spoke();
    const resets_at = Math.ceil(Date.now() / 1000) + 4;
    const limits = {
      five_hour: { used_percentage: 97, resets_at },
      seven_day: { used_percentage: 98, resets_at: resets_at + 90000 },
    };
    await pulse('Status', { usd: previous + 0.02, prompt, limits });
  }
  await pulse('StopFailure', { error: mode === 'report-down' ? 'server_error' : 'rate_limit' });
  await wait(20000);
}
// Every account but the third has no quota left before tomorrow. The person
// moves to the first of them while the first session works.
if (mode === 'report-accounts' && role === 'worker' && account !== 'three') {
  const moves = account === 'zero';
  if (moves) {
    spoke();
    writeFileSync(signed, JSON.stringify({ account: 'one' }));
  }
  const seven_day = { used_percentage: 100, resets_at: Math.ceil(Date.now() / 1000) + 86400 };
  const usd = previous + (moves ? 0.02 : 0);
  await pulse('Status', { usd, prompt, limits: { seven_day } });
  await pulse('StopFailure', { error: 'rate_limit' });
  await wait(20000);
}
// A background task ends during the turn. Claude Code announces its notice as
// a prompt, slips it into the turn and gives it no end of its own.
if (mode === 'notice' && role === 'worker') {
  queue('enqueue');
  const reply = await pulse('UserPromptSubmit', { prompt });
  assert.equal(reply.text, '');
  queue('remove');
}
// The turn ends on a word while tests run in the background. Their notice
// opens the next turn, which carries the answer.
let turn = prompt;
let spent = 0.02;
if (mode.startsWith('background') && role === 'worker')
  for (const [i, ms] of (mode === 'background' ? [1800] : [3200, 3200]).entries()) {
    // Told of the first result, the session works, then waits for another.
    if (i) {
      const toolId = randomUUID();
      spoke([{ type: 'tool_use', id: toolId, name: 'Read', input: {} }]);
      await pulse('PreToolUse', { toolId });
    }
    spoke();
    const said = i ? 'Waiting.' : 'The tests are running. I report when they end.';
    await pulse('Stop', { answer: said, prompt: turn, tasks: 1 });
    await pulse('Status', { usd: previous + spent, prompt: turn });
    await wait(ms);
    turn = randomUUID();
    spent += 0.02;
    queue('enqueue');
    queue('dequeue');
    await pulse('UserPromptSubmit', { prompt: turn });
  }
// Its work done, a session waits there for as long as a test holds its role, or
// that role for the note its ticket is about.
const held = `${process.env.FAKE_CLAUDE_GATE}.${role}`;
const gate = [held, held + '.' + /note[1-9]/.exec(input)?.[0]].find((file) => existsSync(file));
if (process.env.FAKE_CLAUDE_GATE && gate) {
  writeFileSync(gate + '.open', '');
  while (existsSync(gate)) await wait(50);
}
// A server left running holds the end of the session. Relais wakes it now and
// then to keep its cache, and it has nothing to add.
if (mode.startsWith('server') && role === 'worker') {
  const over = async (answer) => {
    spoke();
    await pulse('Stop', { answer, prompt: turn, tasks: 1 });
    await pulse('Status', { usd: previous + spent, prompt: turn });
  };
  await over(answer);
  while ((await pulse('Wake')).wake) {
    turn = randomUUID();
    spent += 0.02;
    await pulse('UserPromptSubmit', { prompt: turn });
    await over(mode === 'server-chatty' ? 'The server still runs.' : 'Waiting.');
  }
  await wait(20000);
}
// Claude Code writes the total of a session when it closes.
if (mode === 'cost-late')
  process.on('SIGTERM', () => {
    appendFileSync(
      transcript,
      JSON.stringify({ type: 'cost-state', totalCostUSD: previous + 0.05 }) + '\n',
    );
    process.exit();
  });
// On a busy machine, the last request is read after the end of the turn and
// the status line never gives its cost.
const late = ['cost-late', 'cost-stale'].includes(mode);
if (late) {
  spoke();
  await pulse('Status', { usd: previous + spent, prompt: turn });
} else spoke();
await pulse('Stop', { answer, prompt: turn });
if (late) {
  await wait(300);
  spoke();
} else if (mode !== 'cost-missing')
  await pulse('Status', { usd: previous + (mode === 'over-budget' ? 100 : spent), prompt: turn });
// The machine stalls: what should end this session does not answer for a while.
// tmux would wake its own child, so it is held too.
if (mode === 'stuck') {
  const tmux = execFileSync('ps', ['-o', 'ppid=', '-p', String(process.ppid)], { encoding: 'utf8' });
  const held = [Number(tmux), process.ppid];
  for (const pid of held) process.kill(pid, 'SIGSTOP');
  await wait(11000);
  for (const pid of held) process.kill(pid, 'SIGCONT');
}
await new Promise((r) => setTimeout(r, 20000));
