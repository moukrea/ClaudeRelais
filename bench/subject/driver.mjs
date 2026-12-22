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
import { cases, plan, published } from '../lib/cases.mjs';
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
  process.argv.push('--real', '--bin', bin);
  await import('../run.mjs');
} else {
  for (const scenario of cases)
    test('Reconcile both full terminal sessions in ' + scenario, { timeout: 1800000 }, (t) => {
      const home = fs.mkdtempSync(join(tmpdir(), 'bench-tty-'));
      const env = {
        PATH: join(home, 'bin') + ':' + process.env.PATH,
        HOME: home,
        TMPDIR: home,
        SHELL: '/bin/bash',
        LANG: 'C.UTF-8',
        BENCH_FIXTURE: home,
        BENCH_SCENARIO: scenario,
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

      const groups = plan(scenario);
      const steps = groups.flatMap(([, list]) => list);
      const size = steps.length;
      const run = (side) => {
        const out = join(home, side);
        const start = (budget) => {
          const result = spawnSync(
            process.execPath,
            [
              fileURLToPath(import.meta.url),
              '--fixture',
              '--case',
              scenario,
              '--side',
              side,
              '--out',
              out,
              '--budget',
              String(budget),
              // A second away, leaving a delivery on the screen.
              ...(scenario === 'long' ? ['--pause', '0.02', '--pause-pending'] : []),
            ],
            { env, encoding: 'utf8', timeout: 900000 },
          );
          const errors = join(home, 'error.log');
          if (fs.existsSync(errors)) assert.fail(fs.readFileSync(errors, 'utf8'));
          return result;
        };
        // At step six the outside reader alone pushes the pass over budget.
        // Leave the conversation open and reattach with a larger allowance.
        if (scenario === 'chain') {
          const paused = start(0.025);
          assert.equal(paused.status, 1, paused.stderr);
          assert.match(paused.stderr, /budget.*chain\/07-statement was not started/);
          const partial = load(out);
          assert.equal(partial.steps.length, 6);
          assert.equal(partial.unseen, undefined);
        }
        const result = start(1);
        assert.equal(result.status, 0, String(result.error ?? '') + result.stderr + result.stdout);
        const pass = load(out);
        assert.equal(pass.setup.claude, 'Benchmark fixture');
        assert.equal(pass.incidents.length, scenario === 'chain' ? 1 : 0);
        assert.deepEqual(
          pass.steps.map((s) => s.id),
          steps.map((s) => s.id),
        );
        assert.ok(pass.steps.every((s) => s.passed && !s.corrections));
        for (const [name] of groups) {
          const saved = JSON.parse(fs.readFileSync(join(out, name, 'pass.json'), 'utf8'));
          const read = groups.some(([, list]) => list.some((s) => s.id === 'chain/06-suspensions'));
          const reader = read ? 0.005 : 0;
          assert.equal(saved.account.open, 0);
          assert.ok(Math.abs(saved.spentUsd - saved.account.usd - reader) < 1e-8, 'reader budget');
        }
        t.diagnostic(scenario + ' · ' + side + ' · ' + size + '/' + size + ' · all sessions closed');
        return pass;
      };
      const relais = run('relais');
      // The approvals Relais settled by itself: no request was sent for them.
      const silent = fs.readFileSync(join(home, 'silent.log'), 'utf8').trim().split('\n').length;
      const plain = run('plain');
      const pair = compare([plain, relais]);
      const typed = [plain, relais].map((pass) => pass.steps.flatMap((s) => s.messages));
      const approvals = typed.map((list) => list.filter((m) => m.kind === 'approval').length);
      const sent = [typed[0].length, typed[1].length - silent];
      assert.deepEqual(
        pair.totals.map((p) => p.requests),
        sent,
      );
      assert.deepEqual(
        pair.totals.map((p) => p.approvalMessages),
        approvals,
      );
      if (published.includes(scenario)) {
        assert.deepEqual(
          typed.map((list) => list.length),
          [size, 2 * size],
        );
        assert.deepEqual(approvals, [0, size]);
        assert.equal(silent, size);
      } else {
        const turns = steps.flatMap((s) => s.turns);
        assert.equal(typed[0].length, turns.length);
        for (const pass of [plain, relais]) {
          assert.equal(pass.setup.model, 'native');
          assert.equal(pass.setup.extensions, 'none');
          assert.deepEqual(
            pass.steps.flatMap((s) => s.turns ?? []).map((turn) => turn.changed),
            steps.flatMap((s) => {
              const some = s.turns.length > 1 || s.turns[0].expects !== 'change' ? s.turns : [];
              return some.map((turn) => turn.expects === 'change');
            }),
          );
          t.diagnostic(
            `${scenario} · ${pass.setup.side} · ` +
              pass.steps.map((s) => s.messages.map((m) => m.kind).join('+')).join(' · '),
          );
        }
        assert.equal(pair.totals.filter((p) => p.models).length, 2);
      }
      if (scenario === 'everyday') {
        const pushes = (pass) => pass.steps.map((s) => s.push);
        assert.deepEqual(pushes(plain)[5], { moved: ['main'], complete: true, asked: true });
        // Relais leaves the base alone: what the person asked to push is its integration branch.
        const branch = 'relais/toolshed/integration';
        assert.deepEqual(pushes(relais)[5], { moved: [branch], complete: true, asked: true });
        for (const pass of [plain, relais])
          assert.ok(pushes(pass).every((push, i) => i === 5 || push.moved.length === 0));
      }
      if (scenario === 'long') {
        assert.deepEqual(
          pair.totals.map((p) => p.compactions),
          [1, 1],
        );
        assert.deepEqual(
          relais.steps.filter((s) => s.left).map((s) => s.id),
          ['scoped/06-shared-add-days', 'chain/08-loan-terms'],
        );
      }
      // Each request costs four synthetic mills and each conversation adds one on closing.
      assert.deepEqual(
        pair.totals.map((p) => Math.round(p.closedUsd * 1000)),
        sent.map((n) => n * 4 + groups.length),
      );
      assert.deepEqual(
        pair.totals.map((p) => Math.round(p.approvalUsd * 1000)),
        [0, (approvals[1] - silent) * 4],
      );
    });
}
