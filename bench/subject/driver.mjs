// Exercise the actual command, terminal, hooks, ticket tools and accounting.
// No credentials are passed. The private PATH and both launch paths point at
// the same local stand-in, including the independent reader.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Terminal } from '../lib/terminal.mjs';
import { compare, load } from '../report.mjs';

const fixture = fileURLToPath(new URL('./fixture.mjs', import.meta.url));
const bin = resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais');
if (process.argv[2] === '--fixture') {
  const local = join(process.env.BENCH_FIXTURE, 'bin', 'claude');
  assert.equal(fs.realpathSync(local), fixture);
  assert.equal(execFileSync('which', ['claude'], { encoding: 'utf8' }).trim(), local);
  const start = Terminal.prototype.start;
  Terminal.prototype.start = function (command, ...args) {
    assert.ok(command === 'claude' || command === fs.realpathSync(bin));
    this.env.RELAIS_CLAUDE = local;
    this.quiet = 50;
    this.limit = 90000;
    return start.call(this, command === 'claude' ? local : command, ...args);
  };
  process.argv.splice(2, 1);
  process.argv.push('--real', '--budget', '1', '--bin', bin);
  await import('../run.mjs');
} else {
  test(
    'Type both full chains, review the document and reconcile the closing accounts',
    { timeout: 600000 },
    (t) => {
      const home = fs.mkdtempSync(join(tmpdir(), 'bench-tty-'));
      const env = {
        PATH: join(home, 'bin') + ':' + process.env.PATH,
        HOME: home,
        TMPDIR: home,
        SHELL: '/bin/bash',
        LANG: 'C.UTF-8',
        BENCH_FIXTURE: home,
        CLAUDE_CONFIG_DIR: join(home, 'config'),
        RELAIS_TEST_CLI: bin,
      };
      fs.mkdirSync(join(home, 'bin'));
      fs.symlinkSync(fixture, join(home, 'bin', 'claude'));
      t.after(() => {
        for (const dir of fs.readdirSync(home).filter((d) => d.startsWith('bench-')))
          spawnSync('tmux', ['kill-server'], { env: { ...env, TMUX_TMPDIR: join(home, dir) } });
        fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      });
      const run = (side) => {
        const out = join(home, side);
        const result = spawnSync(
          process.execPath,
          [fileURLToPath(import.meta.url), '--fixture', '--case', 'chain', '--side', side, '--out', out],
          { env, encoding: 'utf8', timeout: 285000 },
        );
        const errors = join(home, 'error.log');
        if (fs.existsSync(errors)) assert.fail(fs.readFileSync(errors, 'utf8'));
        assert.equal(result.status, 0, String(result.error ?? '') + result.stderr + result.stdout);
        const pass = load(out);
        const saved = JSON.parse(fs.readFileSync(join(out, 'chain', 'pass.json'), 'utf8'));
        assert.equal(pass.setup.claude, 'Benchmark fixture');
        assert.equal(pass.incidents.length, 0);
        assert.equal(pass.steps.length, 8);
        assert.ok(pass.steps.every((s) => s.passed && !s.corrections));
        assert.ok(Math.abs(saved.spentUsd - saved.account.usd - 0.005) < 1e-8, 'reader budget');
        t.diagnostic(side + ' · 8/8 · all sessions closed');
        return pass;
      };
      const relais = run('relais');
      const plain = run('plain');
      const pair = compare([plain, relais]);
      assert.deepEqual(
        pair.totals.map((p) => p.requests),
        [8, 16],
      );
      assert.deepEqual(
        pair.totals.map((p) => p.approvalMessages),
        [0, 8],
      );
      assert.deepEqual(
        pair.totals.map((p) => +p.closedUsd.toFixed(3)),
        [0.033, 0.065],
      );
      assert.deepEqual(
        pair.totals.map((p) => +p.approvalUsd.toFixed(3)),
        [0, 0.032],
      );
    },
  );
}
