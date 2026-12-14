import test from 'node:test';
import { strict as assert } from 'node:assert';
import { writeFileSync, mkdtempSync, readFileSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { report } from '../dist/local/report.js';
import { canResume } from '../dist/local/model.js';
import { profile } from '../dist/local/usage.js';
import { guard } from '../dist/local/hooks.js';

test('Mesures appariées · la référence, les régressions et les essais manquants restent visibles', () => {
  const read = (n) => JSON.parse(readFileSync('docs/benchmarks/bench-v' + n + '.json', 'utf8'));
  const v = read(3),
    current = report(v);
  for (const row of current) assert.equal(row.passed, 9);
  const x = current.find((row) => row.arm === 'X');
  assert.equal(x.costGainPct, 64.07);
  assert.equal(x.tokenGainPct, 84.76);
  assert.equal(x.verdict, 'gain sur ce banc');
  assert.equal(report(read(2)).find((row) => row.arm === 'X').verdict, 'seuil non atteint');
  const first = v.results.find((row) => row.arm === 'X');
  first.passed = first.autonomous = false;
  assert.equal(report(v).find((row) => row.arm === 'X').verdict, 'preuve en échec');
  v.results.push(first);
  assert.throws(() => report(v), /dupliqué/);
  const short = read(3);
  short.results = short.results.filter((r) => r.rep === 1);
  short.spent = short.results.reduce((n, r) => n + r.usage.usd, 0);
  assert.equal(report(short).find((row) => row.arm === 'X').verdict, 'données insuffisantes');
});
test('Le profileur évite les doublons, tient compte des sous-contextes et sépare 5 min et 1 h', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'relais-usage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const main = join(dir, 'session.jsonl'),
    sub = join(dir, 'session/subagents');
  mkdirSync(sub, { recursive: true });
  const rec = (requestId, minutes, output_tokens = 20) =>
    JSON.stringify({
      type: 'assistant',
      requestId,
      timestamp: new Date(Date.UTC(2026, 1, 1, 0, minutes)).toISOString(),
      message: {
        model: 'synthetic',
        usage: {
          input_tokens: 10,
          output_tokens,
          cache_creation_input_tokens: 100,
          cache_creation: { ephemeral_1h_input_tokens: 60, ephemeral_5m_input_tokens: 40 },
          cache_read_input_tokens: 70,
        },
      },
    });
  writeFileSync(
    main,
    [rec('a', 0, 1), rec('a', 0), rec('b', 8), rec('c', 90), '{"assistant":"usage"'].join('\n'),
  );
  writeFileSync(join(sub, 'agent.jsonl'), [rec('b', 8), rec('d', 3)].join('\n'));
  const stats = await profile(main);
  assert.equal(stats.total.usage.requests, 4);
  assert.equal(stats.total.totalTokens, 800);
  assert.equal(stats.total.usage.write60, 240);
  assert.equal(stats.total.usage.write5, 160);
  assert.equal(stats.subagents.contexts, 1);
  assert.equal(stats.main.gapsOver5m, 2);
  assert.equal(stats.main.gapsOver1h, 1);
  assert.equal(stats.duplicates, 2);
  assert.equal(stats.ignored, 1);
  assert.equal(canResume(Date.now() - 86400000, 120000, '1h'), false);
  assert.equal(canResume(Date.now() - 86400000, 90000, '1h'), true);
  assert.equal(canResume(Date.now() - 600000, 150000, '1h'), true);
  assert.equal(canResume(Date.now() - 600000, 150000, '5m'), false);
});
test('Le garde des fichiers refuse un chemin extérieur, un secret, un test gelé et un lien cassé', (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'relais-guard-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const base = join(tmp, 'work');
  mkdirSync(base);
  symlinkSync(join(tmp, 'outside'), join(base, 'broken'));
  const tool = (file_path, tool_name = 'Read') => guard({ tool_name, tool_input: { file_path } }, base);
  for (const path of [
    '.git/config',
    '../env',
    '.env.local',
    'broken',
    'broken/secret',
    '.claude/settings.json',
    '/etc/passwd',
  ])
    assert.throws(() => tool(path));
  assert.throws(() => tool('new.js', 'Write'), /lecture seule/);
  process.env.RELAIS_CHILD = 'worker';
  process.env.RELAIS_FROZEN = '["t.js"]';
  t.after(() => {
    delete process.env.RELAIS_CHILD;
    delete process.env.RELAIS_FROZEN;
  });
  assert.throws(() => tool('t.js', 'Edit'), /gelé/);
  tool('src/new.js', 'Write');
});
