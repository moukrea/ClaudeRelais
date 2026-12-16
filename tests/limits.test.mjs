import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  client,
  checks,
  home,
  repo,
  cli,
  cmd,
  conversation,
  resolveScope,
  draft,
} from './fixtures/chat.mjs';

test('Pending decisions pause new starts at the limit set for the project', async () => {
  const dir = join(home, 'busy');
  repo(dir);
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  for (let n = 0; n < 5; n++) {
    let t = await client.create({
      project: 'busy',
      origin: 'chat',
      title: 'Question ' + n,
      criteria: 'One answer',
      scope: ['src'],
      proof: 'command',
    });
    t = await client.change(t, 'claim', { session: randomUUID() });
    await client.change(t, 'ask', { text: 'Which one?', choices: ['A', 'B'], recommendation: 'A' });
  }
  const { say, api } = conversation(scope.projects, dir, true, scope);
  say('Fix the value.');
  // The lead learns why nothing started.
  const held = await api.draft({ ...draft('busy'), route: 'delegated' });
  assert.equal(held.state, 'open');
  assert.match(held.reason, /Too many decisions wait for a reply/);
  assert.match(cmd(dir, 'go', held.id).stderr, /Too many decisions/);
  cli(dir, 'init', '--max-decisions', '6');
  cli(dir, 'go', held.id);
  assert.equal((await client.get(held.id)).ticket.point.kind, 'delivery');
});
