// Exercise the benchmark adapter against the CLI built by CI. The conversation
// is a stub and the only worker is the deterministic test fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bin, claude } from './fixtures/native.mjs';
import { prepare } from '../bench/lib/cases.mjs';
import { Relais, APPROVE } from '../bench/lib/sides.mjs';

for (const scenario of ['project', 'multi']) {
  test('The benchmark judges the same commit the CLI integrates in ' + scenario, async (t) => {
    const root = fs.mkdtempSync(join(tmpdir(), 'bench-integration-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    const repos = prepare(root, scenario);
    for (const dir of Object.values(repos)) {
      const git = (...args) => execFileSync('git', args, { cwd: dir });
      fs.writeFileSync(join(dir, 'answer.cjs'), 'module.exports = 40\n');
      git('add', 'answer.cjs');
      git(
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        'commit',
        '-qm',
        'Initial answer',
      );
    }
    const side = new Relais({
      root,
      sockets: root,
      scenario,
      bin,
      model: 'claude-opus-5-5',
      effort: 'high',
    });
    Object.assign(side.env, { RELAIS_CLAUDE: claude, CLAUDE_CONFIG_DIR: join(root, 'config') });
    delete side.env.NODE_TEST_CONTEXT;
    side.terminal.start = (command, flag) => assert.deepEqual([command, flag], [bin, '--fresh']);
    side.start();
    assert.deepEqual(side.cli('--dry-run').projects.sort(), Object.keys(repos).sort());
    side.mark();
    for (const target of Object.keys(repos)) {
      side.select({ target });
      const ticket = side.cli('quick', 'Return 42', '--scope', 'answer.cjs', '--project', target);
      assert.equal(ticket.state, 'approval');
      assert.deepEqual(
        side.pending().map((t) => t.id),
        [ticket.id],
      );
      const copy = join(root, 'copy-' + target);
      await side.delivered(copy);
      assert.equal(fs.readFileSync(join(copy, 'answer.cjs'), 'utf8').trim(), 'module.exports = 42');
      assert.equal(fs.existsSync(join(copy, 'stock.md')), target === 'depot' || scenario === 'project');
      const dir = join(side.home, 'profiles', 'local', 'topics', 'test');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        join(dir, 'test.decision.json'),
        JSON.stringify({
          kind: 'delivery',
          id: ticket.id,
          rev: ticket.rev,
          sha: ticket.evidence.sha,
          at: Date.now(),
          delivery: 'integration',
          localCommit: true,
        }),
      );
      side.terminal.say = async (text) => {
        assert.equal(text, APPROVE);
        side.cli('approve', ticket.id, '--commit', ticket.evidence.sha);
        side.cli('land', ticket.id);
      };
      side.terminal.idle = async () => {};
      assert.equal(await side.accept(), 1);
      assert.equal(side.integration(), ticket.evidence.sha);
      assert.equal(side.pending().length, 0);
    }
  });
}
