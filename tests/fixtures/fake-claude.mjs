#!/usr/bin/env node
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log(
    '--restricted --max-budget-usd --mcp-config --permission-mode --strict-mcp-config --settings --session-id --tools --effort',
  );
  process.exit();
}
if (args.includes('--version')) {
  console.log('Claude simulator');
  process.exit();
}
const val = (k) => args[args.indexOf(k) + 1];
if (!args.includes('-p')) {
  console.log(
    JSON.stringify({
      args: args.filter((v) => !v.startsWith('{')),
      ttl: process.env.CLAUDE_CODE_PROMPT_CACHE_TTL,
      window: process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW,
      cap: process.env.BASH_MAX_OUTPUT_LENGTH,
      code: process.env.CLAUDE_CODE_EXPERIMENTAL_CODE_MODE,
    }),
  );
  process.exit();
}
const input = readFileSync(0, 'utf8');
const session = val(args.includes('--resume') ? '--resume' : '--session-id');
const role = process.env.RELAIS_CHILD;
const file = join(process.cwd(), 'answer.cjs');
const mode = existsSync('mode.txt') ? readFileSync('mode.txt', 'utf8').trim() : 'normal';
let result;
if (role === 'consult') result = { answer: 'I checked the calculation.' };
if (role === 'plan') result = { plan: 'Check the calculation and fix the answer.' };
if (role === 'review')
  result = {
    ok: mode !== 'reject',
    text: mode === 'reject' ? 'Case to fix' : 'No defects found',
  };
if (role === 'patch') {
  result =
    mode === 'fallback'
      ? { changes: [{ path: '../unexpected', before: '40', after: '42' }], summary: 'Error' }
      : { changes: [{ path: 'answer.cjs', before: '40', after: '42' }], summary: '42', assumptions: [] };
}
if (role === 'worker') {
  if (
    (mode === 'ask' && !input.includes('Choice forty-two')) ||
    (mode === 'dependent' && !input.includes('Calculation fixed'))
  )
    result = {
      question: 'Which value?',
      choices: ['Choice forty-two', 'Zero'],
      recommendation: 'Choice forty-two',
    };
  else if (mode === 'halt') {
    writeFileSync(file, 'module.exports = 41\n');
    process.exit(1);
  } else if (mode === 'wait') {
    writeFileSync(file, 'module.exports = 41\n');
    await new Promise((r) => setTimeout(r, 120000));
  } else {
    const next = mode === 'series' && readFileSync(file, 'utf8').includes('42');
    if (mode === 'queue') writeFileSync(input.match(/note[1-3]\.txt/)[0], 'OK\n');
    writeFileSync(next ? 'notes.txt' : file, next ? '42\n' : 'module.exports = 42\n');
    if (mode === 'big')
      writeFileSync(file, 'module.exports = 42\n' + '// <script>alert("unsafe")</script>\n'.repeat(220));
    if (mode === 'binary') writeFileSync(join(process.cwd(), 'sample.bin'), Buffer.alloc(500, 0));
    result = {
      plan: 'Fix then test',
      summary: 'Calculation fixed',
      ...(mode === 'finding' ? { findings: ['The notification omits the deadline.'] } : {}),
      assumptions: mode === 'assumption' || (mode === 'series' && !next) ? ['Integer'] : [],
    };
  }
}
console.log(
  JSON.stringify({
    result: JSON.stringify(result),
    session_id: session,
    is_error: false,
    subtype: 'success',
    total_cost_usd: 0.02,
    num_turns: 1,
    usage: { input_tokens: 100, output_tokens: 6, cache_read_input_tokens: 400 },
  }),
);
