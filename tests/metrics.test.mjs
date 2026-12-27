import test from 'node:test';
import { strict as assert } from 'node:assert';
import { appendFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

import { execFileSync, spawnSync } from 'node:child_process';
import { suite } from './fixtures/bridge.mjs';
import { bin } from './fixtures/native.mjs';
const { home, call, env } = suite('metrics');
const canResume = (last, size, ttl, small = 100000) => call('cache', { last, size, ttl, small });
const profile = (path, since, audit) => call('profile', { path, since, audit });
const report = (value) => {
  const path = join(home, 'measurements.json');
  writeFileSync(path, JSON.stringify(value));
  return JSON.parse(
    execFileSync(bin, ['report', path, '--json'], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: 'pipe',
    }),
  );
};
const guard = (data, base) =>
  execFileSync(bin, ['__hook', 'guard'], {
    input: JSON.stringify(data),
    env: { ...process.env, ...env, RELAIS_WORKDIR: base },
    stdio: 'pipe',
  });

// Three cases, three repetitions, four ways: `express` holds the price and the
// volume of the direct patch, as a share of the reference.
const measurements = ({ usd = 0.4, tokens = 0.2, reps = 3 } = {}) => {
  const share = { T: [1.02, 1], R: [1, 1], X: [usd, tokens], V: [1.7, 1.9] };
  const cases = ['singular', 'limits', 'routing'];
  const results = cases.flatMap((scenario, size) =>
    Array.from({ length: reps }, (_, i) => i + 1).flatMap((rep) =>
      Object.entries(share).map(([arm, [cost, volume]]) => ({
        arm,
        scenario,
        rep,
        usage: {
          requests: 5,
          input: 0,
          output: 0,
          read: Math.round(20000 * (size + 1) * volume),
          write5: 0,
          write60: 0,
          peak: 0,
          usd: 0.03 * (size + 1) * cost,
          seconds: 10,
        },
        passed: true,
        autonomous: true,
      })),
    ),
  );
  const spent = results.reduce((n, row) => n + row.usage.usd, 0);
  return { version: 1, model: 'claude-opus-5-6', budget: 5, spent, results };
};

test('Paired measurements keep the baseline, regressions and missing trials visible', () => {
  const express = (source) => report(source).find((row) => row.arm === 'X');
  const source = measurements();
  for (const row of report(source)) assert.equal(row.passed, 9);
  const row = express(source);
  assert.equal(row.costGainPct, 60);
  assert.equal(row.tokenGainPct, 80);
  assert.equal(row.verdict, 'savings in this benchmark');
  // A lower price with more tokens, or a price almost as high, is no saving.
  assert.equal(express(measurements({ tokens: 1.05 })).verdict, 'threshold not met');
  assert.equal(express(measurements({ usd: 0.9 })).verdict, 'threshold not met');
  const first = source.results.find((row) => row.arm === 'X');
  first.passed = first.autonomous = false;
  assert.equal(express(source).verdict, 'check failed');
  source.results.push(first);
  assert.throws(() => report(source), /duplicate/);
  assert.equal(express(measurements({ reps: 1 })).verdict, 'insufficient data');
});
test('The profiler deduplicates, includes subcontexts and separates 5 min from 1 h', async (t) => {
  const dir = mkdtempSync(join(home, 'relais-usage-'));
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
  assert.equal(call('size', { path: main }), 200);
  // Nothing was sent since a summary took the place of the rest.
  const compactMetadata = { trigger: 'manual', preTokens: 200, postTokens: 30 };
  const summed = JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata });
  appendFileSync(main, `\n${summed}\n`);
  assert.equal(call('size', { path: main }), 30);
  appendFileSync(main, rec('e', 95) + '\n');
  assert.equal(call('size', { path: main }), 200);
  assert.equal(canResume(Date.now() - 86400000, 120000, '1h'), false);
  assert.equal(canResume(Date.now() - 86400000, 90000, '1h'), true);
  assert.equal(canResume(Date.now() - 600000, 150000, '1h'), true);
  assert.equal(canResume(Date.now() - 600000, 150000, '5m'), false);
  assert.equal(canResume(Date.now() - 86400000, 140000, '5m', 150000), true);
});
test('File guards reject external paths, secrets, frozen tests and dangling symlinks', (t) => {
  const tmp = mkdtempSync(join(home, 'relais-guard-'));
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
  // The dossier and the thread of the ticket live outside the worktree and may be read.
  const handed = join(tmp, 'thread.txt');
  assert.throws(() => tool(handed));
  process.env.RELAIS_THREAD = handed;
  t.after(() => delete process.env.RELAIS_THREAD);
  tool(handed);
  assert.throws(() => tool(handed, 'Edit'));
  assert.throws(() => tool(join(tmp, 'other.txt')));
  assert.throws(() => tool('new.js', 'Write'), /[Rr]ead-only/);
  process.env.RELAIS_CHILD = 'worker';
  process.env.RELAIS_FROZEN = '["t.js"]';
  t.after(() => {
    delete process.env.RELAIS_CHILD;
    delete process.env.RELAIS_FROZEN;
    delete process.env.RELAIS_WRITE_SCOPE;
    delete process.env.RELAIS_PROTECTED_TESTS;
  });
  assert.throws(() => tool('t.js', 'Edit'), /frozen/);
  tool('src/new.js', 'Write');
  process.env.RELAIS_WRITE_SCOPE = '["src"]';
  process.env.RELAIS_PROTECTED_TESTS = '["src/verification"]';
  tool('src/new.js', 'Edit');
  assert.throws(() => tool('other.js', 'Write'), /outside ticket scope/);
  assert.throws(() => tool('src/new.test.js', 'Edit'), /[Rr]ead-only/);
  assert.throws(() => tool('src/verification/new.js', 'Write'), /[Rr]ead-only/);
});
test('Local audit covers context volume, reusable breaks and repeated text without publishing content', async (t) => {
  const dir = mkdtempSync(join(home, 'relais-audit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'session.jsonl'),
    sub = join(dir, 'session/subagents');
  mkdirSync(sub, { recursive: true });
  const data = 'private-fragments-to-exclude '.repeat(400);
  const turn = (id, name, content, minutes = 0) => {
    const timestamp = new Date(Date.UTC(2026, 1, 1, 0, minutes)).toISOString();
    return [
      {
        type: 'assistant',
        requestId: id,
        timestamp,
        message: {
          model: 'synthetic',
          usage: { input_tokens: 100000, output_tokens: 1 },
          content: [{ type: 'tool_use', name, id, input: { file_path: 'confidential-path' } }],
        },
      },
      {
        type: 'user',
        timestamp,
        message: { content: [{ type: 'tool_result', tool_use_id: id, content }] },
      },
    ]
      .map((row) => JSON.stringify(row))
      .join('\n');
  };
  writeFileSync(
    file,
    [
      turn('x', 'Read', data),
      turn('y', 'Read', data, 6),
      turn('y', 'Read', data, 6),
      turn(
        'z',
        'mcp__secretname__read',
        [
          { type: 'text', text: 'hello' },
          { type: 'image', source: { data: 'pixels' } },
        ],
        80,
      ),
    ].join('\n'),
  );
  writeFileSync(join(sub, 'agent.jsonl'), turn('w', 'Read', data, 3));
  const normal = await profile(file);
  assert.ok(!normal.outputs);
  const { outputs, ...base } = await profile(file, 0, true);
  assert.deepEqual(normal, base);
  assert.equal(base.total.requestsFrom100k, 4);
  assert.equal(base.total.tokensFrom100k, 400004);
  assert.equal(base.total.gapsFrom5mTo1h, 1);
  assert.equal(base.total.returnsOver1hFrom100k, 1);
  assert.equal(outputs.total.calls, 4);
  assert.equal(outputs.total.characters, 3 * data.length + 'hello'.length);
  assert.equal(outputs.total.nonText, 1);
  assert.equal(outputs.total.repeated, 1);
  assert.equal(outputs.total.repeatedCharacters, data.length);
  assert.equal(outputs.tools[0].tool, 'Read');
  assert.equal(outputs.tools[1].tool, 'MCP');
  assert.equal(outputs.total.over8000, 3);
  assert.doesNotMatch(
    JSON.stringify(outputs),
    /private-fragments|secretname|confidential-path|hello|pixels/,
  );
  const recent = await profile(file, Date.UTC(2026, 1, 1, 0, 5), true);
  assert.equal(recent.outputs.total.calls, 2);
  assert.equal(recent.outputs.total.repeated, 0);
});
test('An hour of cache is suggested where it costs less than five minutes', async (t) => {
  const dir = mkdtempSync(join(home, 'relais-ttl-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'ttl.jsonl');
  // A request every minute, but `waits` of them, and what each one adds. A
  // summary every so many requests leaves 50,000 tokens to write.
  const suggested = async (waits, minutes, added, summary = Infinity) => {
    let at = Date.UTC(2026, 1, 1);
    let held = 0;
    const rows = Array.from({ length: 41 }, (_, i) => {
      at += (i && i <= waits ? minutes : 1) * 60000;
      const whole = i % summary === 0;
      const usage = {
        cache_read_input_tokens: whole ? 0 : held,
        cache_creation_input_tokens: whole ? 50000 : added,
      };
      held = whole ? 50000 : held + added;
      const timestamp = new Date(at).toISOString();
      return {
        type: 'assistant',
        requestId: 'a' + i,
        timestamp,
        message: { model: 'synthetic', usage },
      };
    });
    writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n'));
    return (await profile(file)).total.suggestedTTL;
  };
  const said = () =>
    execFileSync(bin, ['usage', '--file', file], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: 'pipe',
    });
  assert.equal(await suggested(0, 0, 1000), '5m');
  assert.doesNotMatch(said(), /promptCacheTtl/);
  assert.equal(await suggested(3, 8, 1000), '1h');
  assert.match(said(), /"promptCacheTtl": "1h"/);
  // As many waits, but far more to write than what they would write again.
  assert.equal(await suggested(3, 8, 10000), '5m');
  assert.equal(await suggested(3, 8, 1000, 5), '5m');
  assert.equal(await suggested(40, 70, 1000), '5m');
});
test('The four interactive benchmark paths handle visible and hidden assertions and count planning', (t) => {
  const { status } = spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', '/bin/true']);
  if (status !== 0) return t.skip('Bubblewrap required');
  const dir = mkdtempSync(join(home, 'bench-'));
  symlinkSync(env.RELAIS_CLAUDE, join(dir, 'claude'));
  const book = JSON.parse(
    execFileSync(
      bin,
      ['bench', '--real', '--budget', '2', '--only', 'singular', '--arms', 'TRXV', '--json'],
      {
        cwd: dir,
        env: {
          ...env,
          PATH: dir + ':' + env.PATH,
          HOME: dir,
          RELAIS_LANG: 'en',
          ANTHROPIC_BASE_URL: 'http://127.0.0.1:1',
        },
        encoding: 'utf8',
        timeout: 45000,
        stdio: 'pipe',
      },
    ),
  );
  assert.equal(book.runtime, 'interactive');
  assert.equal(book.results.length, 4);
  for (const row of book.results) {
    assert.ok(row.passed, JSON.stringify(row));
    assert.equal(row.usage.requests, row.arm === 'V' ? 2 : 1, JSON.stringify(row));
  }
  assert.ok(Math.abs(book.spent - 0.1) < 1e-8);
});
