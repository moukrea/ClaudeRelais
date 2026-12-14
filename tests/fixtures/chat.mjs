import { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const home = mkdtempSync(join(tmpdir(), 'relais-chat-'));
const bin = resolve('bin/claude-relais.mjs');
Object.assign(process.env, {
  RELAIS_HOME: join(home, 'state'),
  RELAIS_PROFILE: 'local',
  RELAIS_DEVICE: 'PC',
  RELAIS_CLAUDE: resolve('tests/fixtures/fake-claude.mjs'),
  CLAUDE_CONFIG_DIR: join(home, 'config'),
});
const { connect } = await import('../../dist/local/client.js');
const { leadTools, detached } = await import('../../dist/local/lead.js');
const { topicDir, turnIntent } = await import('../../dist/local/hooks.js');
const { resolveScope } = await import('../../dist/local/scope.js');
const client = await connect('camille');
after(() => {
  client.close();
  rmSync(home, { recursive: true, force: true });
});
const cmd = (cwd, ...args) => spawnSync(bin, args, { cwd, encoding: 'utf8', timeout: 15000 });
function run(cwd, ...args) {
  const child = cmd(cwd, ...args);
  assert.equal(child.status, 0, child.stderr + ' ' + args);
  return JSON.parse(child.stdout);
}
const cli = (cwd, ...args) => run(cwd, ...args, '--json');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const sandbox = spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', '/bin/true']).status === 0;
function repo(cwd, mode = 'normal') {
  mkdirSync(join(cwd, 'src'), { recursive: true });
  git(cwd, 'init', '--initial-branch=main', '-q');
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 40\n');
  writeFileSync(join(cwd, 'mode.txt'), mode);
  git(cwd, 'add', '.');
  git(
    cwd,
    '-c',
    'user.name=Studio',
    '-c',
    'user.email=studio@example.invalid',
    'commit',
    '-qm',
    'Initial',
  );
}
const checks = [
  '--check',
  "node -e \"require('node:assert').equal(require('./answer.cjs'),42)\"",
  '--regression',
  'node --check answer.cjs',
  '--sensitive',
  'secret',
  ...(sandbox ? [] : ['--trusted', '--accept']),
];
function conversation(projects, cwd, delegate = true, scope) {
  const session = randomUUID(),
    topic = 'Tests',
    folder = topicDir(topic, cwd);
  const api = Object.fromEntries(
    leadTools(
      client,
      projects,
      topic,
      folder,
      delegate,
      session,
      (t, _cwd, budget, options) => detached(t, cwd, budget, options),
      scope,
    ).map((t) => [t.name, t.run]),
  );
  const say = (prompt, preview = '', from = cwd) =>
    execFileSync(bin, ['__hook', 'prompt'], {
      cwd,
      input: JSON.stringify({ session_id: session, prompt }),
      env: {
        ...process.env,
        RELAIS_TOPIC: topic,
        RELAIS_CWD: cwd,
        RELAIS_JOURNAL: '0',
        RELAIS_PREVIEW: preview,
        RELAIS_FROM: from,
      },
    });
  return { api, say, folder, session };
}
const draft = (project) => ({
  project,
  title: 'Fix the answer',
  criteria: 'Return 42',
  scope: ['answer.cjs'],
  proof: 'command',
  route: 'express',
  start: true,
});

export {
  bin,
  home,
  client,
  checks,
  sandbox,
  run,
  cli,
  cmd,
  git,
  conversation,
  draft,
  repo,
  topicDir,
  turnIntent,
  resolveScope,
  leadTools,
  detached,
};
