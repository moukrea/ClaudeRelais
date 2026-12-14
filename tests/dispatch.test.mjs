import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { leadTools } from '../dist/local/lead.js';
import { dispatchOrder, keyFor, promptFile } from '../dist/local/hooks.js';
import { write } from '../dist/local/config.js';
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
test('An order covers only one new draft in the same topic session', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'relais-orders-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const topic = 'test',
    session = 'sessionA',
    project = 'site';
  const home = join(dir, 'profiles', 'local', 'topics', keyFor(dir + '\n' + topic));
  const message = (id, prompt) => {
    const child = spawnSync(process.execPath, ['bin/claude-relais.mjs', '__hook', 'prompt'], {
      env: {
        ...process.env,
        RELAIS_HOME: dir,
        RELAIS_CWD: dir,
        RELAIS_PROFILE: 'local',
        RELAIS_TOPIC: topic,
        RELAIS_JOURNAL: '0',
      },
      input: JSON.stringify({ session_id: id, prompt }),
      encoding: 'utf8',
    });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(readFileSync(promptFile(home, id), 'utf8'));
  };
  const store = new Map(),
    launched = [];
  const client = {
    profile: { device: 'sample' },
    create: async (data) => {
      const id = 'R-' + String(store.size).padStart(10, '0');
      const ticket = { ...data, id, rev: 1, state: 'open' };
      store.set(id, ticket);
      return ticket;
    },
    get: async (id) => ({ ticket: store.get(id) }),
  };
  const tools = (who = session, enabled = true) =>
    Object.fromEntries(
      leadTools(client, [{ id: project, role: 'member' }], topic, home, enabled, who, (ticket) =>
        launched.push(ticket.id),
      ).map((tool) => [tool.name, tool.run]),
    );
  const api = tools();
  const draft = async (tool = api) => {
    const text = await tool.draft({
      project,
      title: 'Test',
      scope: ['index.js'],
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
  store.get(changed).rev++;
  await assert.rejects(api.dispatch({ id: changed }));
  write(promptFile(home, session), { ...m, at: Date.now() - 960000 });
  const stale = await draft();
  await assert.rejects(api.dispatch({ id: stale }));
  write(promptFile(home, session), m);
  assert.deepEqual(launched, []);
  await api.dispatch({ id });
  await assert.rejects(api.dispatch({ id }));
  await assert.rejects(api.dispatch({ id: other }));
  const later = message(session, 'ne confie surtout rien');
  assert.equal(later.delegate, false);
  await assert.rejects(api.dispatch({ id: await draft() }));
  assert.deepEqual(launched, [id]);
});
