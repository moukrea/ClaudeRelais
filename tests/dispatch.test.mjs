import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  bin,
  home,
  call,
  cli,
  client,
  checks,
  repo,
  topicDir,
  promptFile,
  leadTools,
} from './fixtures/chat.mjs';
const dispatchOrder = (text) => call('order', { text });
const write = (path, data) => writeFileSync(path, JSON.stringify(data));
test('Mentions and negative requests do not trigger dispatch', () => {
  for (const msg of [
    'ne confie rien',
    'Express est utile',
    'confie-moi la suite',
    'Comment déléguer en express ?',
    'express : ',
    '# exemple\nconfie : ceci',
  ])
    assert.equal(dispatchOrder(msg), false);
  for (const msg of ['délègue : corrige', 'CONFIE: adapte', '  express :\n  traite'])
    assert.equal(dispatchOrder(msg), true);
});
test('An order covers only one new draft in the same topic session', async () => {
  const session = 'sessionA',
    project = 'site',
    topic = 'test',
    dir = join(home, project);
  repo(dir);
  cli(dir, 'init', ...checks);
  const folder = topicDir(topic, dir);
  const message = (id, prompt) => {
    execFileSync(bin, ['__hook', 'prompt'], {
      cwd: dir,
      env: { ...process.env, RELAIS_CWD: dir, RELAIS_TOPIC: topic, RELAIS_JOURNAL: '0' },
      input: JSON.stringify({ session_id: id, prompt }),
    });
    return JSON.parse(readFileSync(promptFile(folder, id), 'utf8'));
  };
  const tools = (who = session, enabled = true) =>
    Object.fromEntries(
      leadTools(client, [{ id: project, role: 'member' }], topic, folder, enabled, who, undefined, {
        root: dir,
        project,
        kind: 'project',
      }).map((t) => [t.name, t.run]),
    );
  const launched = async () =>
    (await client.list({ project })).tickets.filter((t) => t.attempts).map((t) => t.id);
  const api = tools();
  const draft = async (tool = api) => {
    const text = await tool.draft({
      project,
      title: 'Test',
      scope: ['answer.cjs'],
      route: 'express',
      proof: 'command',
      criteria: 'ok',
    });
    return text.split(' ')[0];
  };
  assert.equal(tools(session, false).dispatch, undefined);
  await assert.rejects(draft(), /No message/);
  const m = message(session, 'express : modifier la liste');
  assert.equal(m.text, undefined);
  const id = await draft(),
    other = await draft();
  message('sessionB', 'confie : autre travail');
  await assert.rejects(tools('sessionB').dispatch({ id }));
  const changed = await draft();
  await client.change((await client.get(changed)).ticket, 'note', { text: 'A newer instruction' });
  await assert.rejects(api.dispatch({ id: changed }));
  write(promptFile(folder, session), { ...m, at: Date.now() - 960000 });
  const stale = await draft();
  await assert.rejects(api.dispatch({ id: stale }));
  write(promptFile(folder, session), m);
  assert.deepEqual(await launched(), []);
  await api.dispatch({ id });
  await assert.rejects(api.dispatch({ id }));
  await assert.rejects(api.dispatch({ id: other }));
  const later = message(session, 'ne confie surtout rien');
  assert.equal(later.delegate, false);
  await assert.rejects(api.dispatch({ id: await draft() }));
  assert.deepEqual(await launched(), [id]);
});
