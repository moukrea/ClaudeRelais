// Two people share one list of tickets, one store and one Git remote, each on
// their own device. Nobody sits at either keyboard: their services take what
// was asked for, and what one of them delivers is there for the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { bin, until } from './fixtures/native.mjs';
import { suite, invoke } from './fixtures/bridge.mjs';
import { Client } from './fixtures/http.mjs';
import { proxy } from './fixtures/proxy.mjs';

const { home, env, call, serve } = suite('team');
const {
  value: { url, profile },
} = await serve('board');
const store = new Client(profile, url);

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const identity = ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.test'];

/** A project with its remote, a manager on one device and a member on another. */
async function team(t, project, options = {}) {
  const { places = 2, approval = 'checks', mode = 'apart', regression = 'true' } = options;
  const { at = url, bobAt = at, more = {} } = options;
  const root = join(home, project),
    origin = join(root, 'origin.git'),
    seed = join(root, 'seed');
  const services = [];
  const end = async (child) => {
    if (child.exitCode !== null || child.signalCode) return;
    child.kill();
    await once(child, 'exit');
  };
  t.after(async () => {
    for (const child of services) await end(child);
  });
  mkdirSync(seed, { recursive: true });
  git(seed, 'init', '-q', '-b', 'main');
  writeFileSync(join(seed, 'answer.cjs'), 'module.exports = 40\n');
  // Each session keeps to the file its ticket names, unless told otherwise.
  writeFileSync(join(seed, 'mode.txt'), mode);
  git(seed, 'add', '.');
  git(seed, ...identity, 'commit', '-qm', 'Initial');
  git(root, 'clone', '-q', '--bare', seed, origin);
  await store.admin('project', { project });
  await store.admin('update-project', { project, approval, parallel: places });
  const device = async (account, role, ...options) => {
    const { code } = await store.admin('invite', { account });
    await store.admin('grant', { account, project, role });
    const own = join(root, account),
      cwd = join(own, 'repo');
    mkdirSync(own);
    git(own, 'clone', '-q', origin, cwd);
    git(cwd, 'config', 'user.name', account);
    git(cwd, 'config', 'user.email', account + '@example.test');
    const vars = {
      ...process.env,
      ...env,
      RELAIS_HOME: join(own, 'state'),
      RELAIS_PROFILE: 'team',
      RELAIS_DEVICE: account + ' PC',
      RELAIS_TEST_RETRY_MS: '500',
      RELAIS_TEST_PRESSURE: join(own, 'pressure'),
      CLAUDE_CONFIG_DIR: join(own, 'config'),
      ...more,
    };
    const run = (args, input = '', from = cwd) =>
      spawnSync(bin, args, { cwd: from, env: vars, input, encoding: 'utf8', timeout: 30000 });
    const cli = (...args) => {
      const out = run([...args, '--json']);
      assert.equal(out.status, 0, out.stderr + ' · ' + args);
      return JSON.parse(out.stdout);
    };
    const address = account === 'bob' ? bobAt : at;
    const login = run(['login', address, '--profile', 'team'], code);
    assert.equal(login.status, 0, login.stderr);
    // One ticket at a time on each: two at once are on two devices.
    cli('tune', '--max-runs', '1');
    const checks = ['--check', 'node --check answer.cjs', '--regression', regression];
    const alone = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
    cli('init', '--project', project, '--merge', 'push', ...checks, ...alone, ...options);
    const service = () => {
      const child = spawn(bin, ['service', 'run'], { cwd, env: vars });
      services.push(child);
      let log = '';
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (log += d));
      return Object.assign(() => account + '\n' + log, { stop: () => end(child) });
    };
    // The same person in a conversation of Claude Code, on this device, where
    // the end of a reply may deliver.
    const talk = async (atEnd = false) => {
      const [topic, session] = ['Team', randomUUID()];
      const key = createHash('sha256').update(cwd + '\n' + topic);
      const folder = join(own, 'state', 'profiles', 'team', 'topics', key.digest('hex').slice(0, 20));
      mkdirSync(folder, { recursive: true });
      const scope = { ...call('scope', {}, cwd, vars), root: cwd };
      const { value } = await serve(
        'chat',
        { topic, folder, session, scope, delegate: true, atEnd },
        cwd,
        vars,
      );
      const hook = { ...vars, RELAIS_TOPIC: topic, RELAIS_CWD: cwd, RELAIS_FROM: cwd };
      const say = (prompt) =>
        execFileSync(bin, ['__hook', 'prompt', value.args.at(-1)], {
          cwd,
          input: JSON.stringify({ session_id: session, prompt }),
          env: { ...hook, RELAIS_JOURNAL: '0', RELAIS_PREVIEW: '', RELAIS_TICKET_HINTS: '1' },
        });
      // Claude Code has finished its reply. What its Stop hook prints, if anything.
      const end = (text, active = false) => {
        const stop = { hook_event_name: 'Stop', stop_hook_active: active, background_tasks: [] };
        const input = JSON.stringify({ session_id: session, last_assistant_message: text, ...stop });
        const rpc = value.args.at(-1);
        const out = execFileSync(bin, ['__turn-end', rpc], { cwd, input, env: hook, encoding: 'utf8' });
        return out ? JSON.parse(out) : undefined;
      };
      return { say, end, use: (name, input) => invoke(value, name, input) };
    };
    const from = (folder, ...args) => run(args, '', folder);
    return { cwd, cli, run: (...args) => run(args), from, service, talk };
  };
  const alice = await device('alice', 'manager', '--take-offered');
  const bob = await device('bob', 'member', '--take-offered');
  const note = (n, ...args) =>
    alice.cli('ticket', 'Note ' + n, '--criteria', `Write note${n}.txt`, ...args).id;
  const events = async (id, action) => (await store.get(id)).events.filter((e) => e.action === action);
  const get = async (id) => (await store.get(id)).ticket;
  // What the last job of a ticket said on a device, and the end of that job.
  const kept = (id, account, file) => join(root, account, 'state', 'profiles', 'team', 'jobs', id, file);
  const said = (id, account = 'alice') => {
    const log = kept(id, account, 'launcher.log');
    return existsSync(log) ? readFileSync(log, 'utf8') : 'nothing said';
  };
  const reaches = (id, state, account) =>
    until(
      async () => (await get(id)).state === state,
      () => state + ' · ' + said(id, account),
      40000,
    );
  const over = (id, account = 'alice') =>
    until(
      () => !existsSync(kept(id, account, 'running.json')),
      () => 'the end of its job · ' + said(id, account),
    );
  const delivered = (ids, logs) =>
    until(
      async () => {
        const all = await Promise.all(ids.map(get));
        return all.every((ticket) => ticket.state === 'delivered');
      },
      () => 'the deliveries · ' + logs.map((log) => log()).join('\n'),
      60000,
    );
  const main = (file) => {
    git(seed, 'fetch', '-q', origin, 'main');
    return git(seed, 'show', 'FETCH_HEAD:' + file);
  };
  const push = (file, text) => {
    const there = join(root, 'colleague');
    git(root, 'clone', '-q', origin, there);
    writeFileSync(join(there, file), text + '\n');
    git(there, 'add', '.');
    git(there, ...identity, 'commit', '-qm', 'Theirs');
    git(there, 'push', '-q', 'origin', 'HEAD:main');
  };
  return { alice, bob, note, events, get, said, reaches, over, delivered, main, push };
}
// The turn of each ticket, as this device shows it.
const turns = (device) =>
  device.cli('status', '--plan').plans[0].tickets.map((row) => [row.id, row.turn, row.why]);

test('Two devices share what is offered to everyone, and none of it is taken twice', async (t) => {
  const tmp = join(home, 'offers');
  // Neither check ends before the other ticket has begun its own.
  const meet = [
    `for f in note*.txt; do : > '${tmp}/met-'"$f"; done`,
    'n=0',
    `while [ $(ls '${tmp}' | grep -c '^met-note[12]') -lt 2 ] && [ $n -lt 200 ]`,
    'do sleep 0.1; n=$((n+1)); done',
    'node --check answer.cjs',
  ].join('; ');
  const f = await team(t, 'offers', { regression: meet });
  const ids = [1, 2].map((n) => f.note(n, '--scope', `note${n}.txt`, '--assignee', '*'));
  // A member may take what a manager offers. Only the manager asks for its start.
  assert.match(f.bob.run('launch', ids[0]).stderr, /Only its assignee or a manager/);
  assert.equal(f.alice.cli('launch', ...ids).tickets.length, 2);
  assert.deepEqual(
    turns(f.bob).map(([, turn]) => turn),
    ['next', 'waits'],
  );
  const logs = [f.alice.service(), f.bob.service()];
  // After a sleep of the machine, only the system can tell that the store is no
  // longer at the other end: it asks once a minute, once nothing is said.
  const port = Number(new URL(url).port).toString(16).toUpperCase().padStart(4, '0');
  const asked = (line) => {
    const [, , far, state, , timer] = line.trim().split(/\s+/);
    const [kind, left] = timer.split(':').map((part) => parseInt(part, 16));
    return far.endsWith(':' + port) && state === '01' && kind === 2 && left > 2000;
  };
  const sockets = () => readFileSync('/proc/net/tcp', 'utf8').trim().split('\n').slice(1);
  await until(() => sockets().filter(asked).length >= 2, 'the watch on both connections');
  await f.delivered(ids, logs);
  const all = await Promise.all(ids.map(f.get));
  assert.deepEqual(all.map((ticket) => ticket.assignee).sort(), ['alice', 'bob']);
  for (const { id, offered, attempts } of all) {
    assert.deepEqual([offered, attempts], [true, 1]);
    assert.equal((await f.events(id, 'claim')).length, 1);
    assert.equal((await f.events(id, 'incident')).length, 0);
  }
  for (const n of [1, 2]) assert.equal(f.main(`note${n}.txt`), 'OK');
});

test('A device only says that it started what it was the first to take', async (t) => {
  const gate = join(home, 'faster-gate');
  writeFileSync(gate, '');
  const f = await team(t, 'faster', {
    bobAt: await proxy(t, url, { late: { claim: 5000 } }),
    regression: `while [ -e '${gate}' ]; do sleep 0.1; done`,
  });
  const id = f.note(1, '--scope', 'note1.txt', '--assignee', '*');
  f.alice.cli('launch', id);
  const bob = f.bob.service();
  const job = join(home, 'faster/bob/state/profiles/team/jobs', id, 'launcher.log');
  await until(() => existsSync(job), 'its launch by bob');
  const alice = f.alice.service();
  await until(() => alice().includes('Started ' + id), 'its start by alice');
  rmSync(gate);
  await f.delivered([id], [alice, bob]);
  assert.equal((await f.get(id)).assignee, 'alice');
  assert.doesNotMatch(bob(), /Started/);
});

test('A ticket that changes the same files waits for the other device', async (t) => {
  const gate = join(home, 'files.gate');
  writeFileSync(gate, '');
  const regression = `while [ -e '${gate}' ]; do sleep 0.1; done; node --check answer.cjs`;
  const f = await team(t, 'files', { regression });
  const first = f.note(1, '--scope', 'note1.txt', '--assignee', 'alice');
  const next = f.note(2, '--scope', 'note2.txt,note1.txt', '--assignee', 'bob');
  f.alice.cli('launch', first, next);
  const logs = [f.alice.service()];
  await until(async () => (await f.get(first)).state === 'working', 'the first one');
  logs.push(f.bob.service());
  await until(() => /Service ready/.test(logs[1]()), 'the other device');
  assert.deepEqual(turns(f.bob), [
    [first, 'runs', 'alice on alice PC'],
    [next, 'waits', 'same files as ' + first],
  ]);
  rmSync(gate);
  await f.delivered([first, next], logs);
  const [landed] = await f.events(first, 'land'),
    [taken] = await f.events(next, 'claim');
  assert.ok(taken.at >= landed.at);
  assert.equal(taken.actor, 'bob');
  // It started from what the other device has delivered.
  assert.deepEqual((await f.get(next)).evidence.files, ['note2.txt']);
  for (const n of [1, 2]) assert.equal(f.main(`note${n}.txt`), 'OK');
});

// How many lines the full check of a project has left.
const counted = (project) => {
  const file = join(home, project, 'full');
  const regression = `echo x >> '${file}'; node --check answer.cjs`;
  return { regression, fulls: () => readFileSync(file, 'utf8').split('\n').length - 1 };
};
test('Tickets that change the same files land together from the device that has them', async (t) => {
  const { regression, fulls } = counted('together');
  const f = await team(t, 'together', { regression });
  const scope = (n) => ['--scope', `note${n}.txt,shared.txt`, '--assignee', '*'];
  const ids = [1, 2, 3].map((n) => f.note(n, ...scope(n)));
  f.alice.cli('launch', ...ids);
  const logs = [f.alice.service(), f.bob.service()];
  await f.delivered(ids, logs);
  const all = await Promise.all(ids.map(f.get));
  assert.deepEqual(
    all.map((ticket) => ticket.on),
    [undefined, [ids[0]], undefined],
  );
  assert.equal(all[0].assignee, all[1].assignee);
  assert.equal(all[0].delivery, all[1].delivery);
  assert.equal(fulls(), 2);
  for (const id of ids) {
    assert.equal((await f.events(id, 'claim')).length, 1);
    assert.equal((await f.events(id, 'incident')).length, 0);
  }
  for (const n of [1, 2, 3]) assert.equal(f.main(`note${n}.txt`), 'OK');
});

test('With a shared store that is not updated yet, each of them lands by itself', async (t) => {
  const { regression, fulls } = counted('one-by-one');
  const f = await team(t, 'one-by-one', { regression, at: await proxy(t, url, { older: true }) });
  const ids = [1, 2].map((n) => f.note(n, '--scope', `note${n}.txt,shared.txt`));
  f.alice.cli('launch', ...ids);
  await f.delivered(ids, [f.alice.service()]);
  assert.equal(fulls(), 2);
  assert.deepEqual((await f.get(ids[1])).evidence.files, ['note2.txt']);
});

test('What follows the work of another device starts once that work has landed', async (t) => {
  const f = await team(t, 'follow');
  // This device has delivered before: its own branch is where it left it.
  const before = f.note(3, '--scope', 'note3.txt', '--assignee', 'bob');
  assert.equal(f.bob.cli('go', before).state, 'delivered');
  const first = f.note(1, '--scope', 'note1.txt', '--assignee', 'alice');
  const next = f.note(2, '--scope', 'note2.txt', '--assignee', 'bob', '--depends', first);
  f.alice.cli('launch', next, first);
  const logs = [f.bob.service()];
  await until(() => /Service ready/.test(logs[0]()), 'the device that waits');
  assert.deepEqual(turns(f.bob), [
    [first, 'waits', 'for alice'],
    [next, 'waits', 'after ' + first],
  ]);
  logs.push(f.alice.service());
  await f.delivered([first, next], logs);
  assert.equal((await f.events(next, 'claim')).length, 1);
  for (const n of [1, 2]) assert.equal(f.main(`note${n}.txt`), 'OK');
});

test('A yes given from elsewhere covers the commit it was given to, and no other', async (t) => {
  const f = await team(t, 'yes', { approval: 'person' });
  const id = f.note(1, '--scope', 'note1.txt', '--assignee', 'alice');
  f.alice.cli('launch', id);
  const log = f.alice.service();
  const asked = async (but) => {
    const ticket = await f.get(id);
    return ticket.state === 'approval' && ticket.evidence.sha !== but && ticket;
  };
  const before = await until(asked, 'the decision', 40000);
  f.push('other.txt', 'theirs');
  await store.change(before, 'approve', { sha: before.evidence.sha });
  // What landed first is taken in and checked. It is another commit.
  const after = await until(() => asked(before.evidence.sha), 'the new decision · ' + log(), 40000);
  assert.throws(() => f.main('note1.txt'));
  await store.change(after, 'approve', { sha: after.evidence.sha });
  await f.delivered([id], [log]);
  assert.deepEqual([f.main('note1.txt'), f.main('other.txt')], ['OK', 'theirs']);
  assert.equal((await f.events(id, 'incident')).length, 0);
});

test('A device that keeps its work to itself is not given what is offered to everyone', async (t) => {
  const f = await team(t, 'apart');
  const id = f.note(1, '--scope', 'note1.txt', '--assignee', '*');
  f.alice.cli('launch', id);
  // Its branch would stay here, where nobody else would find it.
  const init = (...args) => f.bob.run('init', '--project', 'apart', ...args);
  assert.match(init('--merge', 'person').stderr, /must reach its repository: add --merge push/);
  assert.equal(init('--merge', 'person', '--no-take-offered').status, 0);
  assert.match(init('--take-offered').stderr, /Confirm with --accept/);
  assert.deepEqual(turns(f.bob), [
    [id, 'waits', 'offered to everyone, and this device does not take them'],
  ]);
  // Told so alone, that would be refused: its result has to reach the others.
  const told = () => f.bob.run('status', '--plan').stdout;
  assert.match(told(), /init --take-offered --merge push --accept/);
  assert.deepEqual(turns(f.alice), [[id, 'next', '']]);
  // Nor does it come next there when asked by hand. Named, it belongs to
  // whoever took it.
  assert.match(f.bob.run('go').stderr, /and this device does not take them/);
  const { state, assignee } = f.bob.cli('go', id);
  assert.deepEqual([state, assignee], ['delivered', 'bob']);
  assert.equal(init('--merge', 'push').status, 0);
  const next = f.note(2, '--scope', 'note2.txt', '--assignee', '*');
  f.alice.cli('launch', next);
  assert.match(told(), /init --take-offered --accept/);
  // What only this device has is no part of what was offered to everyone.
  writeFileSync(join(f.bob.cwd, 'mine.txt'), 'Not pushed\n');
  git(f.bob.cwd, 'add', '.');
  git(f.bob.cwd, 'commit', '-qm', 'Mine');
  assert.equal(f.bob.cli('go', next).state, 'delivered');
  assert.equal(f.main('note2.txt'), 'OK');
  assert.throws(() => f.main('mine.txt'));
  assert.equal(git(f.bob.cwd, 'log', '-1', '--format=%s'), 'Mine');
});

test('A step whose delivery the store did not hear of goes on from there', async (t) => {
  // The first step lands, and the store is then away for longer than a moment.
  const at = await proxy(t, url, { fail: { land: [2, 6] } });
  const f = await team(t, 'unheard', { at, more: { RELAIS_TEST_FORGE_MS: '30' } });
  const tasks = [1, 2, 3].map((n) => ({
    title: 'Note ' + n,
    criteria: `Write note${n}.txt`,
    scope: [`note${n}.txt`],
  }));
  const file = join(home, 'unheard.json');
  writeFileSync(file, JSON.stringify({ topic: 'Notes', design: 'One after the other', tasks }));
  const steps = f.alice.cli('bundle', file).tickets;
  const last = steps.at(-1).id;
  assert.match(f.alice.run('bundle', last, '--start').stderr, /Store unavailable/);
  const states = async () => (await Promise.all(steps.map((s) => f.get(s.id)))).map((s) => s.state);
  assert.deepEqual(await states(), ['delivered', 'paused', 'open']);
  f.alice.cli('bundle', last, '--start');
  assert.deepEqual(await states(), ['delivered', 'delivered', 'delivered']);
  assert.equal((await f.get(steps[1].id)).calls.worker, 1);
  for (const n of [1, 2, 3]) assert.equal(f.main(`note${n}.txt`), 'OK');
});

test('A conversation writes the tickets of a team, and each one goes in its turn', async (t) => {
  const f = await team(t, 'spoken');
  const { say, use } = await f.alice.talk();
  say('Write a ticket for each of the three notes, offer them to everyone and launch them.');
  const write = (n, more) =>
    use('draft', {
      project: 'spoken',
      title: 'Note ' + n,
      criteria: `Write note${n}.txt`,
      scope: [`note${n}.txt`],
      proof: 'command',
      ...{ assignee: '*', start: true, background: true },
      ...more,
    });
  const one = await write(1),
    two = await write(2),
    three = await write(3, { depends: [one.split(' ')[0]] });
  // The model reads once how to see them all.
  assert.match(one, /Start asked for: it goes in its turn.*read workspace queue/);
  for (const text of [two, three]) assert.match(text, /Start asked for\.$/);
  // What it tells them of the deliveries is what the project has settled.
  const { projects } = await use('workspace', { action: 'projects' });
  assert.equal(projects[0].automatic, true);
  assert.match(await use('workspace', { action: 'queue' }), /is delivered without waiting for anyone/);
  const ids = [one, two, three].map((text) => text.split(' ')[0]);
  for (const id of ids) {
    const { state, started, attempts } = await f.get(id);
    assert.deepEqual([state, started, attempts], ['open', true, 0]);
  }
  // To ask for all of them again takes no other word from the person.
  const { asked, refused } = await use('manage', { action: 'launch', id: ids[0], ids: ids.slice(1) });
  assert.deepEqual([asked.length, refused], [3, undefined]);
  assert.match(asked[2], new RegExp(`${ids[2]} · Waits · after ${ids[0]}`));
  // One of them may still start here at once, and only one.
  assert.equal((await use('dispatch', { id: ids[0], background: true })).pending, true);
  await assert.rejects(use('dispatch', { id: ids[1], background: true }), /already started a job/);
  await f.delivered(ids, [f.alice.service(), f.bob.service()]);
  for (const id of ids) assert.equal((await f.get(id)).attempts, 1);
  for (const n of [1, 2, 3]) assert.equal(f.main(`note${n}.txt`), 'OK');
});

test('A ticket its own message corrects keeps the start that was asked for', async (t) => {
  const f = await team(t, 'mended');
  const { say, use } = await f.alice.talk();
  const started = async (id) => (await f.get(id)).started;
  const write = async (n, more) => {
    const note = { project: 'mended', title: 'Note ' + n, scope: [`note${n}.txt`], proof: 'command' };
    const line = { criteria: `Write note${n}.txt`, assignee: '*', start: true };
    return (await use('draft', { ...note, ...line, ...more })).split(' ')[0];
  };
  say('Write a ticket for each of the two notes, offer them to everyone and launch them.');
  const one = await write(1),
    two = await write(2, { depends: [one] });
  // They may be gone for the day, and the rest of the list waits for this one.
  const mended = await use('edit', { id: one, criteria: 'Write note1.txt, on one line' });
  assert.match(mended, /Start asked for\.$/);
  assert.equal(await started(one), true);
  // To ask for both again takes no other word either, whatever it changed.
  await use('edit', { id: two, priority: 1 });
  await use('manage', { action: 'comment', id: two, text: 'Before the others' });
  const { asked } = await use('manage', { action: 'launch', id: one, ids: [two] });
  assert.equal(asked?.length, 2);
  // What was changed elsewhere in the meantime is shown first.
  f.alice.cli('edit', two, '--criteria', 'Write something else');
  const { jobs } = await use('manage', { action: 'launch', id: two });
  assert.deepEqual([jobs.map((job) => job.id), await started(two)], [[two], false]);
  say('yes');
  await use('respond', { id: two });
  assert.equal(await started(two), true);
  // Changed on a later word, a ticket waits for a new start, and the model knows.
  say('Add a title to the second note.');
  const titled = await use('edit', { id: two, criteria: 'Write note2.txt, with a title' });
  assert.match(titled, /The change withdrew its start/);
  assert.equal(await started(two), false);
});

test('An order carried out for a team is not left to the next message', async (t) => {
  const f = await team(t, 'carried');
  const { say, use } = await f.alice.talk();
  const note = {
    project: 'carried',
    criteria: 'Write note1.txt',
    scope: ['note1.txt'],
    proof: 'command',
  };
  say('Offer the first note to everyone and launch it.');
  await use('draft', { ...note, title: 'Note 1', assignee: '*', start: true });
  // Typed while the model still answers, a question orders nothing itself.
  say('Why only the first one?');
  const more = use('draft', { ...note, title: 'Note 2', start: true });
  await assert.rejects(more, /does not authorise a run/);
});

test('An answer given from another device takes the work up again where it is', async (t) => {
  const f = await team(t, 'asked', { mode: 'ask' });
  const ticket = ['Expected result', '--criteria', 'Return 42', '--scope', 'answer.cjs'];
  const { id } = f.alice.cli('ticket', ...ticket, '--assignee', '*');
  f.alice.cli('launch', id);
  const log = f.bob.service();
  await until(async () => (await f.get(id)).state === 'waiting', 'the question · ' + log(), 40000);
  // Its author answers from their own terminal: nothing can start there.
  assert.equal(f.alice.cli('answer', id, '1', '--start').resumeRequested, true);
  await f.delivered([id], [log]);
  const { assignee, attempts } = await f.get(id);
  assert.deepEqual([assignee, attempts], ['bob', 2]);
});

test('Notes added before an answer leave it the right to take the work up again', async (t) => {
  const f = await team(t, 'noted', { mode: 'ask' });
  const ticket = ['Expected result', '--criteria', 'Return 42', '--scope', 'answer.cjs'];
  const { id } = f.alice.cli('ticket', ...ticket, '--assignee', '*');
  f.alice.cli('launch', id);
  const log = f.bob.service();
  await until(async () => (await f.get(id)).state === 'waiting', 'the question · ' + log(), 40000);
  // A long answer is written in several parts, the last ones first.
  for (const text of ['The second part of the answer', 'The third one']) f.alice.cli('note', id, text);
  assert.equal(f.alice.cli('answer', id, '1', '--start').resumeRequested, true);
  await f.delivered([id], [log]);
  assert.equal((await f.get(id)).attempts, 2);
});

test('Work answered before its date goes on at once, or in its time if it was put off since', async (t) => {
  for (const [project, put] of [
    ['early', false],
    ['later', true],
  ]) {
    const f = await team(t, project, { mode: 'ask' });
    const ticket = ['Expected result', '--criteria', 'Return 42', '--scope', 'answer.cjs'];
    const { id } = f.alice.cli('ticket', ...ticket, '--assignee', '*', '--not-before', '+2h');
    // Named by hand, it starts whatever its date.
    f.bob.cli('go', id, '--background');
    const log = f.bob.service();
    await until(async () => (await f.get(id)).state === 'waiting', 'the question · ' + log(), 40000);
    if (put) {
      // Nothing goes on before the answer is put off.
      await store.admin('pause', {});
      f.alice.cli('answer', id, '1', '--start');
      assert.equal(f.alice.cli('edit', id, '--not-before', '+3h').resumeRequested, true);
      await store.admin('pause', { on: false });
      // Its device looks at the store every five seconds.
      await pause(7000);
      assert.deepEqual([(await f.get(id)).state, (await f.get(id)).attempts], ['paused', 1]);
      // Nothing else than its time tells the service.
      f.alice.cli('edit', id, '--not-before', new Date(Date.now() + 3000).toISOString());
    } else f.alice.cli('answer', id, '1', '--start');
    await f.delivered([id], [log]);
    assert.equal((await f.get(id)).attempts, 2);
  }
});

const each = (value) =>
  Object.fromEntries(['claim', 'usage', 'submit', 'review', 'land'].map((step) => [step, value]));
for (const [project, name, how] of [
  ['refused', 'does not take', { fail: each([1, 2]) }],
  ['unsaid', 'takes without a word', { lost: each(1) }],
])
  test(`A step that the store ${name} is recorded once it answers again, and once only`, async (t) => {
    const at = await proxy(t, url, how);
    const f = await team(t, project, { at, more: { RELAIS_TEST_FORGE_MS: '30' } });
    f.alice.cli('init', '--project', project, '--sensitive', '*.txt');
    const id = f.note(1, '--scope', 'note1.txt');
    assert.equal(f.alice.cli('go', id).state, 'delivered');
    const { usage, attempts } = await f.get(id);
    assert.deepEqual([usage.requests, attempts], [2, 1]);
    assert.deepEqual(await f.events(id, 'incident'), []);
    assert.deepEqual(
      f.alice.cli('runs', id).map((r) => r.role),
      ['worker', 'review'],
    );
    assert.equal(f.main('note1.txt'), 'OK');
  });

test('A store that fails for longer leaves no ticket at work with nobody on it', async (t) => {
  // The cost of a session cannot be recorded, or its note cannot be given back.
  for (const [action, step] of [
    ['usage', undefined],
    ['refresh', 'landing'],
  ]) {
    const project = 'brief-' + action,
      gate = join(home, project + '-agent');
    const at = await proxy(t, url, { fail: { [action]: [1, 5] } });
    const more = { FAKE_CLAUDE_GATE: gate, RELAIS_TEST_FORGE_MS: '30' };
    const f = await team(t, project, { at, more });
    f.alice.cli('init', '--project', project, '--sensitive', '*.txt');
    writeFileSync(gate + '.review', '');
    const id = f.note(1, '--scope', 'note1.txt');
    f.alice.cli('go', id, '--background');
    if (step) {
      await until(() => existsSync(gate + '.review.open'), 'the review', 40000);
      f.alice.cli('note', id, 'Also say why');
    }
    rmSync(gate + '.review');
    await f.reaches(id, 'paused');
    assert.deepEqual([(await f.get(id)).point.kind, (await f.get(id)).point.step], ['machine', step]);
    await f.over(id);
    f.alice.cli('go', id);
    const { state, calls } = await f.get(id);
    assert.deepEqual([state, calls.worker], ['delivered', step ? 2 : 1], action);
  }
});

test('What a ticket hands over to another project is written once the store answers', async (t) => {
  const at = await proxy(t, url, { fail: { note: [1, 1] } });
  const title = 'Read the new field on the price page';
  const names = JSON.stringify({ summary: `Done\n\n→ takes-over: ${title}` });
  const more = { FAKE_CLAUDE_NAMES: names, RELAIS_TEST_FORGE_MS: '30' };
  const f = await team(t, 'hands-over', { at, more });
  await store.admin('project', { project: 'takes-over' });
  await store.admin('grant', { account: 'alice', project: 'takes-over', role: 'member' });
  const id = f.note(1, '--scope', 'note1.txt');
  assert.equal(f.alice.cli('go', id).state, 'delivered');
  const [made, ...rest] = f.alice.cli('status', '--project', 'takes-over').tickets;
  assert.deepEqual([made.title, made.started, rest], [title, false, []]);
  const went = `Handed over to other projects: ${made.id} (takes-over), proposed.`;
  assert.deepEqual(
    (await f.events(id, 'note')).map(({ detail }) => detail),
    [went],
  );
});

test('So is what a ticket says that lands with another one, if the store closes it without a word', async (t) => {
  const at = await proxy(t, url, { lost: { land: 1 } });
  const title = 'Read the new field on the price page';
  const names = JSON.stringify({ summary: `Done\n\n→ takes-both: ${title}` });
  const more = { FAKE_CLAUDE_NAMES: names, RELAIS_TEST_FORGE_MS: '30' };
  const f = await team(t, 'gives-both', { at, more });
  await store.admin('project', { project: 'takes-both' });
  await store.admin('grant', { account: 'alice', project: 'takes-both', role: 'member' });
  const ids = [1, 2].map((n) => f.note(n, '--scope', `note${n}.txt,shared.txt`));
  f.alice.cli('launch', ...ids);
  await f.delivered(ids, [f.alice.service()]);
  assert.deepEqual((await f.get(ids[1])).on, [ids[0]]);
  const went = async (id) => (await f.events(id, 'note')).map(({ detail }) => detail);
  await until(async () => (await went(ids[1])).length, 'what the last one hands over');
  const [made, ...rest] = f.alice.cli('status', '--project', 'takes-both').tickets;
  assert.deepEqual(rest, []);
  const said = (how) => [`Handed over to other projects: ${made.id} (takes-both), ${how}.`];
  assert.deepEqual([await went(ids[0]), await went(ids[1])], [said('proposed'), said('noted')]);
});

test('Nor does a store that took the last step without a word', async (t) => {
  // Its plan accepted, the ticket moves to a new session.
  const at = await proxy(t, url, { lost: { session: 1 }, fail: { session: [2, 5] } });
  const f = await team(t, 'wordless', { at, more: { RELAIS_TEST_FORGE_MS: '30' } });
  f.alice.cli('init', '--project', 'wordless', '--flow', 'guided', '--sensitive', '*.txt');
  const id = f.note(1, '--scope', 'note1.txt');
  assert.match(f.alice.run('go', id).stderr, /Store unavailable/);
  assert.equal((await f.get(id)).state, 'paused');
  assert.equal(f.alice.cli('go', id).state, 'delivered');
  assert.deepEqual(
    f.alice.cli('runs', id).map((r) => r.role),
    ['plan', 'worker', 'review'],
  );
});

test('Work that a silent store stopped goes on by itself once it answers', async (t) => {
  // It misses a result, a base that moved during the review, or a delivery. It
  // is still out when the job says that it stops.
  for (const action of ['submit', 'refresh', 'land']) {
    const project = 'again-' + action,
      gate = join(home, project + '-agent');
    const at = await proxy(t, url, { fail: { [action]: [1, 5], incident: [1, 1] } });
    const more = { FAKE_CLAUDE_GATE: gate, RELAIS_TEST_FORGE_MS: '30' };
    const f = await team(t, project, { at, more });
    f.alice.cli('init', '--project', project, '--sensitive', '*.txt');
    writeFileSync(gate + '.review', '');
    const id = f.note(1, '--scope', 'note1.txt');
    f.alice.cli('launch', id);
    const log = f.alice.service();
    await until(() => existsSync(gate + '.review.open'), 'the review · ' + action + log(), 40000);
    if (action === 'refresh') f.push('other.txt', 'Theirs');
    rmSync(gate + '.review');
    await f.delivered([id], [log]);
    const { calls } = await f.get(id);
    assert.deepEqual([calls.worker, calls.review], [1, 1], action);
    assert.equal((await f.events(id, 'incident')).length, 1, action);
  }
});

test('So does work that its review sends back just before the store falls silent', async (t) => {
  const at = await proxy(t, url, { hush: { review: 2000 } });
  const more = { RELAIS_TEST_FORGE_MS: '30' };
  const f = await team(t, 'hushed', { at, more, mode: 'reject-once' });
  f.alice.cli('init', '--project', 'hushed', '--sensitive', '*.cjs');
  const { id } = f.alice.cli('ticket', 'Answer', '--criteria', 'Return 42', '--scope', 'answer.cjs');
  f.alice.cli('launch', id);
  await f.delivered([id], [f.alice.service()]);
  const { calls } = await f.get(id);
  assert.deepEqual([calls.worker, calls.review], [2, 2]);
});

test('A step that the store refuses alone is left to a person', async (t) => {
  const at = await proxy(t, url, { fail: { submit: [1, 5] } });
  const f = await team(t, 'stubborn', { at, more: { RELAIS_TEST_FORGE_MS: '30' } });
  const [id, next] = [1, 2].map((n) => f.note(n, '--scope', `note${n}.txt`));
  for (const one of [id, next]) f.alice.cli('launch', one);
  // Work that was cut would go before what has not begun.
  await f.delivered([next], [f.alice.service()]);
  const { state, calls } = await f.get(id);
  assert.deepEqual([state, calls.worker], ['paused', 1]);
  // Only so many tickets may wait for the same person, in all these tests.
  f.alice.cli('retire', id);
});

const turn = (device) => turns(device).map((row) => row.slice(0, 2));
test('Work that a person has taken by hand since is not taken up by the service', async (t) => {
  const at = await proxy(t, url, { fail: { submit: [1, 5], incident: [1, 1] } });
  const f = await team(t, 'inhand', { at, more: { RELAIS_TEST_FORGE_MS: '30' } });
  const id = f.note(1, '--scope', 'note1.txt');
  f.alice.cli('launch', id);
  const log = f.alice.service();
  await f.reaches(id, 'working');
  await log.stop();
  await f.reaches(id, 'paused');
  await f.over(id);
  assert.deepEqual(turn(f.alice), [[id, 'next']]);
  f.alice.cli('go', id, '--manual');
  // Something else than the store stops it this time.
  f.alice.cli('init', '--project', 'inhand', '--check', 'true');
  assert.match(f.alice.run('finish', id, 'Write the note').stderr, /Project commands/);
  assert.equal((await f.get(id)).point.kind, 'machine');
  assert.deepEqual(turn(f.alice), [[id, 'waits']]);
  f.alice.cli('retire', id);
});

test('Nor are the checks that they asked for again, without a session', async (t) => {
  const at = await proxy(t, url, { fail: { submit: [2, 6], incident: [1, 1] } });
  const more = { RELAIS_TEST_FORGE_MS: '30' };
  const f = await team(t, 'rechecked', { at, more, approval: 'person' });
  const id = f.note(1, '--scope', 'note1.txt');
  f.alice.cli('launch', id);
  const log = f.alice.service();
  await f.reaches(id, 'approval');
  await log.stop();
  assert.match(f.alice.run('recheck', id).stderr, /Store unavailable/);
  assert.equal((await f.get(id)).point.kind, 'machine');
  assert.deepEqual(turn(f.alice), [[id, 'waits']]);
  f.alice.cli('retire', id);
});

for (const [step, state] of [
  ['submit', 'working'],
  ['review', 'review'],
])
  test(`Nothing changes for a person whose ${step} the store does not take: they ask again`, async (t) => {
    const at = await proxy(t, url, { fail: { [step]: [1, 5] } });
    const project = 'byhand-' + step;
    const f = await team(t, project, { at, more: { RELAIS_TEST_FORGE_MS: '30' } });
    f.alice.cli('init', '--project', project, '--sensitive', '*.txt');
    const id = f.note(1, '--scope', 'note1.txt');
    const { worktree } = f.alice.cli('go', id, '--manual');
    writeFileSync(join(worktree, 'note1.txt'), 'OK\n');
    const refused = async (...args) => {
      assert.match(f.alice.run(...args).stderr, /Store unavailable/);
      assert.equal((await f.get(id)).state, state);
    };
    const finish = ['finish', id, 'Write the note'];
    if (step === 'submit') await refused(...finish);
    const { evidence } = f.alice.cli(...finish);
    const read = ['review', id, '--manual', '--commit', evidence.sha, '--summary', 'Read'];
    if (step === 'review') await refused(...read);
    assert.equal(f.alice.cli(...read).state, 'delivered');
  });

for (const [project, heard, more] of [
  ['approved', 'once the store answers', {}],
  ['unheard', 'even if the store hears nothing of it', { incident: [1, 5] }],
])
  test(`What they did and approved is not left at work with nobody on it, ${heard}`, async (t) => {
    const at = await proxy(t, url, { fail: { submit: [2, 6], ...more } });
    const pace = { RELAIS_TEST_FORGE_MS: '30' };
    const f = await team(t, project, { at, more: pace, approval: 'person' });
    const id = f.note(1, '--scope', 'note1.txt');
    const { worktree } = f.alice.cli('go', id, '--manual');
    writeFileSync(join(worktree, 'note1.txt'), 'OK\n');
    const { evidence } = f.alice.cli('finish', id, 'Write the note');
    // Its new base asks for other checks, which nobody hands in.
    f.push('other.txt', 'Theirs\n');
    await store.change(await f.get(id), 'approve', { sha: evidence.sha });
    f.alice.service();
    await f.reaches(id, 'paused');
    await f.over(id);
    assert.equal(f.alice.cli('go', id).state, 'approval');
    assert.deepEqual(await f.events(id, 'usage'), []);
  });

test('Nor is a delivery that needs no yes, once its checks were asked for again', async (t) => {
  const fail = { submit: [1, 5], land: [1, 5], incident: [2, 6] };
  const at = await proxy(t, url, { fail });
  const more = { RELAIS_TEST_FORGE_MS: '30' };
  const f = await team(t, 'unasked', { at, more, approval: 'person' });
  f.alice.cli('init', '--project', 'unasked', '--auto-land', '--sensitive', 'secrets');
  const id = f.note(1, '--scope', 'note1.txt');
  for (const [how, state] of [
    ['go', 'paused'],
    ['recheck', 'landing'],
  ]) {
    assert.match(f.alice.run(how, id).stderr, /Store unavailable/);
    assert.equal((await f.get(id)).state, state);
  }
  f.alice.service();
  await f.reaches(id, 'paused');
  await f.over(id);
  assert.equal(f.alice.cli('go', id).state, 'delivered');
  assert.equal((await f.events(id, 'usage')).length, 1);
});

// A conversation does a ticket itself, and its answer is now 42.
async function replied(t, project, faults, ...options) {
  const at = await proxy(t, url, faults);
  const more = { RELAIS_TEST_FORGE_MS: '30' };
  const f = await team(t, project, { at, more, approval: 'person' });
  if (options.length) f.alice.cli('init', '--project', project, ...options);
  const { say, use, end } = await f.alice.talk(true);
  say('Fix the value in answer.cjs.');
  const asked = { title: 'Fix the answer', criteria: 'Return 42', scope: ['answer.cjs'] };
  const here = { proof: 'command', route: 'here', start: true };
  const { id, worktree } = await use('draft', { project, ...asked, ...here });
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  return { f, id, say, end };
}

test('A reply whose delivery the store does not take is delivered after a later one', async (t) => {
  const down = join(home, 'again.down');
  const check = `mkdir '${down}.once' && echo 1000 > '${down}' || true`;
  const { f, id, say, end } = await replied(t, 'again', { down }, '--check', check);
  const { decision, reason } = end('It returns 42.');
  assert.equal(decision, 'block');
  assert.match(reason, /Store unavailable\s+Nothing is delivered yet/);
  // The model tells them, and nothing is tried again before they speak.
  assert.equal(end('The store does not answer.', true), undefined);
  rmSync(down);
  assert.equal((await f.get(id)).state, 'working');
  say('What happened?');
  assert.match(end('The store was away. Shall I go on?').systemMessage, new RegExp(id));
  assert.equal((await f.get(id)).state, 'working');
  say('Yes.');
  end('Here it is.');
  const { state, evidence } = await f.get(id);
  assert.deepEqual([state, evidence.summary], ['approval', 'It returns 42.']);
});

test('A store that is silent for a moment stops no delivery at the end of a reply', async (t) => {
  const down = join(home, 'moment.down');
  const { f, id, end } = await replied(t, 'moment', { down }, '--check', `echo 3 > '${down}'`);
  assert.equal(end('It returns 42.').decision, undefined);
  assert.equal((await f.get(id)).state, 'approval');
});

test('A store that a deployment restarts hears of that delivery all the same', async (t) => {
  const down = join(home, 'restart.down');
  const at = await proxy(t, url, { down });
  const f = await team(t, 'restart', { at, more: { RELAIS_TEST_FORGE_MS: '30' } });
  f.alice.cli('init', '--project', 'restart', '--deploy', `echo 3 > '${down}'`, '--accept');
  const id = f.note(1, '--scope', 'note1.txt');
  const { state, milestones } = f.alice.cli('go', id);
  assert.deepEqual([state, milestones.at(-1).stage], ['delivered', 'deployed']);
  assert.deepEqual(await f.events(id, 'incident'), []);
});

// Checks without an answer that a person has asked for again: the service plays them
// until `answers` is called. `then` is what they do once they have one.
async function replaying(t, project, faults, then = ':') {
  const phone = join(home, project + '.phone');
  const more = { RELAIS_TEST_FORGE_MS: '30' };
  const f = await team(t, project, { at: await proxy(t, url, faults), more });
  const check = `[ -e '${phone}' ] || exit 75; ${then}`;
  f.alice.cli('init', '--project', project, '--check', check, '--accept');
  const id = f.note(1, '--scope', 'note1.txt');
  f.alice.cli('launch', id);
  const log = f.alice.service();
  const plan = () => f.alice.run('status', '--plan').stdout;
  const waits = () =>
    until(
      () => /check gave no answer · tried again at \d/.test(plan()),
      () => 'the wait of its check · ' + plan() + log(),
      40000,
    );
  await waits();
  f.alice.cli('stop', id);
  await f.over(id);
  assert.equal(f.alice.run('recheck', id).status, 1);
  await waits();
  return { f, id, log, answers: () => writeFileSync(phone, '') };
}

for (const [project, how, sessions] of [
  ['replayed', 'are played once more', 1],
  ['renoted', 'leave a note to a session', 2],
])
  test(`Checks asked for again ${how} if the store does not hear what they found`, async (t) => {
    const down = join(home, project + '.down');
    const leaves = `mkdir '${down}.once' && : > '${down}' || true`;
    const { f, id, log, answers } = await replaying(t, project, { down }, leaves);
    if (sessions > 1) f.alice.cli('note', id, 'Say it in English');
    answers();
    await until(() => existsSync(down + '.once'), 'an answer that the store does not hear', 40000);
    await f.over(id);
    rmSync(down);
    await until(
      () => /Interrupted, freed/.test(log()),
      () => 'the end of that job, seen · ' + log(),
      40000,
    );
    // The store tells of this change on a connection that the proxy does not carry.
    writeFileSync(join(home, project, 'alice', 'state', 'capacity.changed'), '');
    await f.delivered([id], [log]);
    // Nobody is paid only to find out.
    assert.equal((await f.events(id, 'usage')).length, sessions);
  });

test('So does a job that stops because the store has missed its result', async (t) => {
  const fail = { submit: [1, 5], incident: [2, 2] };
  const { f, id, log, answers } = await replaying(t, 'resaid', { fail });
  f.alice.cli('note', id, 'Say it in English');
  answers();
  await f.delivered([id], [log]);
  const all = await Promise.all(['incident', 'usage'].map((action) => f.events(id, action)));
  assert.deepEqual(
    all.map((events) => events.length),
    [2, 2],
  );
});

// Its requests are merged on a host that these tests imitate.
async function host(t, project, how, vars, ...rules) {
  const programs = join(home, project + '.bin');
  mkdirSync(programs);
  symlinkSync(resolve('tests/fixtures/forge.mjs'), join(programs, 'gh'));
  const request = join(home, project + '.request.json');
  const more = {
    PATH: programs + ':' + env.PATH,
    RELAIS_FORGE_FILE: request,
    RELAIS_TEST_FORGE_MS: '30',
    ...vars,
  };
  const f = await team(t, project, { at: await proxy(t, url, how), more });
  const ship = ['--delivery', 'github', '--merge', 'squash', '--accept', ...rules];
  f.alice.cli('init', '--project', project, ...ship);
  return { f, request };
}
async function hosted(...given) {
  const { f, request } = await host(...given);
  const id = f.note(1, '--scope', 'note1.txt');
  f.alice.cli('launch', id);
  return { f, id, request, log: f.alice.service() };
}

test('A request is merged only once the store says that its ticket still waits for it', async (t) => {
  const down = join(home, 'heard.down');
  const { f, id, request, log } = await hosted(t, 'heard', { down }, { RELAIS_FORGE_PENDING: '100000' });
  await until(
    async () => (await f.get(id)).link,
    () => 'a published request · ' + f.said(id),
    40000,
  );
  // The checks of its host pass while the store is silent.
  writeFileSync(down, '40');
  writeFileSync(request + '.host', 'green');
  const seen = new Set();
  await until(
    () => {
      const { status } = JSON.parse(readFileSync(request, 'utf8'));
      if (existsSync(down)) seen.add(status);
      return seen.has('merged') || !existsSync(down);
    },
    'the end of its silence',
    40000,
  );
  assert.deepEqual([...seen], ['active']);
  await f.delivered([id], [log]);
  assert.deepEqual(await f.events(id, 'note'), []);
});

test('A store that is silent once a project has merged its request is waited for', async (t) => {
  const [down, proof] = ['merged.down', 'merged.proof'].map((name) => join(home, name));
  const push = 'git push -q origin "$RELAIS_COMMIT:refs/heads/$RELAIS_BASE"';
  const merge = ['--merge-command', `${push} && echo 40 > '${down}'`];
  const rules = [...merge, '--deploy', `: > '${proof}'`];
  const { f, id, log } = await hosted(t, 'merged', { down }, {}, ...rules);
  await f.delivered([id], [log]);
  assert.deepEqual([existsSync(proof), existsSync(down)], [true, false]);
  const notes = (await f.events(id, 'note')).map(({ detail }) => detail);
  assert.deepEqual(notes, ['Merged. Deployment under way.']);
});

test('A request whose ticket is given up from elsewhere is not merged', async (t) => {
  const { f, id, request } = await hosted(t, 'given', {}, { RELAIS_FORGE_PENDING: '100000' });
  await until(
    async () => (await f.get(id)).link,
    () => 'a published request · ' + f.said(id),
    40000,
  );
  await store.change(await f.get(id), 'retire', { text: 'No longer needed' });
  writeFileSync(request + '.host', 'green');
  await f.over(id);
  assert.equal(JSON.parse(readFileSync(request, 'utf8')).status, 'active');
  assert.equal((await f.get(id)).state, 'retired');
});

test('A request merged while the store is silent closes its ticket later', async (t) => {
  // Nor does it hear that its silence has stopped that merge.
  const { f, id, log } = await hosted(t, 'hosted', { fail: { merged: [1, 5], note: [1, 1] } });
  await f.delivered([id], [log]);
  assert.deepEqual(await f.events(id, 'note'), []);
  assert.equal((await f.get(id)).calls.worker, 1);
});

test('A correction asked for as its request is sent back goes to a session', async (t) => {
  // The job that sends it back as well is refused, or cannot tell which of the
  // two the store has taken.
  for (const [project, fail] of [
    ['crossed', {}],
    ['misheard', { revision: [1, 1] }],
  ]) {
    const vars = { RELAIS_FORGE_PENDING: '1000000' };
    const { f, request } = await host(t, project, { late: { revision: [1, 5000] }, fail }, vars);
    const [first, last] = [1, 2].map((n) => f.note(n, '--scope', `note${n}.txt,shared.txt`));
    f.alice.cli('launch', first, last);
    const log = f.alice.service();
    const sent = async () => (await f.get(first)).point?.with === last;
    await until(sent, () => 'the request · ' + log() + f.said(last), 60000);
    f.alice.cli('stop', first);
    writeFileSync(request + '.host', 'green');
    f.alice.cli('retire', first);
    const own = join(home, project, 'alice', 'state', 'profiles', 'team', 'jobs', last, 'work.json');
    await until(
      () => JSON.parse(readFileSync(own, 'utf8')).handed,
      () => 'what the job says of it · ' + f.said(last),
    );
    f.alice.cli('sync', last, '--retry', '--reason', 'Write note2.txt again, better.');
    await f.over(last);
    f.alice.cli('go', last);
    const { state, calls } = await f.get(last);
    assert.deepEqual([state, calls.worker, f.main('note2.txt')], ['delivered', 2, 'Better'], project);
  }
});

test('A merge that the store refuses alone says so and waits for a person', async (t) => {
  const { f, id } = await hosted(t, 'unmerged', { fail: { merged: [1, 5] } });
  const told = async () => (await f.events(id, 'note')).length;
  await until(told, () => 'the reason · ' + f.said(id), 40000);
  await f.over(id);
  const { state, point } = await f.get(id);
  assert.deepEqual([state, point.text, point.until], ['approval', 'Store unavailable', undefined]);
  assert.equal(f.alice.cli('sync', id).state, 'delivered');
});

// The store takes a step of a job, which does not hear the answer: another
// device stops its ticket meanwhile.
async function stoppedAfter(t, project, mode, action, nth) {
  const bobAt = await proxy(t, url, { lost: { [action]: nth } });
  const more = { RELAIS_TEST_FORGE_MS: '30000' };
  const f = await team(t, project, { bobAt, more, mode });
  f.bob.cli('init', '--project', project, '--sensitive', '*.cjs');
  const asked = ['--criteria', 'Return 42', '--scope', 'answer.cjs', '--assignee', '*'];
  const { id } = f.alice.cli('ticket', 'Answer', ...asked);
  f.bob.cli('go', id, '--background');
  const taken = async () => (await f.events(id, action)).length;
  await until(async () => (await taken()) === nth, 'the step · ' + action, 40000);
  assert.equal(f.alice.cli('stop', id).state, 'paused');
  await f.over(id, 'bob');
  const { state, calls } = await f.get(id);
  assert.equal(state, 'paused');
  return { f, id, calls: [calls.worker, calls.review] };
}

test('A ticket stopped while its job waits for the store is not taken up by that job', async (t) => {
  // Its first review has sent it back.
  const { calls } = await stoppedAfter(t, 'meanwhile', 'reject', 'submit', 2);
  assert.deepEqual(calls, [2, 1]);
});

test('Nor is the cost of its session counted twice, nor its work left without a commit', async (t) => {
  const { f, id, calls } = await stoppedAfter(t, 'once', 'normal', 'usage', 1);
  assert.deepEqual(calls, [1, 0]);
  // Something else lands before it is taken up again.
  f.push('other.txt', 'Theirs');
  assert.equal(f.bob.cli('go', id).state, 'delivered');
  assert.match(f.main('answer.cjs'), /42/);
});

test('What a session cost stays on a ticket that another device has stopped', async (t) => {
  const gate = join(home, 'stopped-agent');
  const f = await team(t, 'stopped', { more: { FAKE_CLAUDE_GATE: gate } });
  writeFileSync(gate + '.worker', '');
  const id = f.note(1, '--scope', 'note1.txt', '--assignee', '*');
  f.alice.cli('launch', id);
  const log = f.bob.service();
  await until(() => existsSync(gate + '.worker.open'), 'the session · ' + log(), 40000);
  assert.equal(f.alice.cli('stop', id).state, 'paused');
  rmSync(gate + '.worker');
  await until(async () => (await f.get(id)).usage.requests === 1, 'its cost · ' + log());
  assert.equal((await f.get(id)).state, 'paused');
  // The session is known: what it has read is not paid for again.
  await f.over(id, 'bob');
  f.bob.cli('go', id);
  assert.equal((await f.get(id)).state, 'delivered');
  const runs = f.bob.cli('runs', id);
  assert.deepEqual(
    runs.map((r) => r.resume),
    [false, true],
  );
});

test('A delivery sent back from another device is corrected and landed where it is', async (t) => {
  const f = await team(t, 'reread', { approval: 'person' });
  const id = f.note(1, '--scope', 'note1.txt,note2.txt', '--assignee', '*');
  f.alice.cli('launch', id);
  const log = f.bob.service();
  const read = async (attempts) => {
    const there = async () => {
      const now = await f.get(id);
      return now.state === 'approval' && now.attempts === attempts;
    };
    await until(there, 'the delivery to read · ' + log(), 40000);
    return f.get(id);
  };
  await read(1);
  assert.equal(f.alice.cli('correct', id, 'Write note2.txt as well').resumeRequested, true);
  const { evidence } = await read(2);
  f.alice.cli('approve', id, '--commit', evidence.sha);
  await f.delivered([id], [log]);
  for (const n of [1, 2]) assert.equal(f.main(`note${n}.txt`), 'OK');
  assert.deepEqual((await f.events(id, 'claim')).length, 1);
});

// Why a device does not go on as it was asked to.
const SPENT = /^Cannot go on as asked · its budget is used up · \d+\.\d\d\/0\.01 USD$/;

test('A ticket that has stopped goes on where its work is, asked for from another device', async (t) => {
  const gate = join(home, 'recalled-agent');
  const f = await team(t, 'recalled', { more: { FAKE_CLAUDE_GATE: gate } });
  writeFileSync(gate + '.worker', '');
  const id = f.note(1, '--scope', 'note1.txt', '--assignee', '*');
  // Started by hand, it is left to whoever did so when it stops.
  f.bob.cli('go', id, '--background');
  const opened = () => existsSync(gate + '.worker.open');
  await until(opened, () => 'the session · ' + f.said(id, 'bob'), 40000);
  assert.equal(f.alice.cli('stop', id).state, 'paused');
  rmSync(gate + '.worker');
  await f.over(id, 'bob');
  // Only that device has the work.
  const there = f.alice.run('go', id);
  assert.notEqual(there.status, 0);
  const where = `Its work is on bob PC\\. To have it go on there, .*claude-relais launch ${id}`;
  assert.match(there.stderr, new RegExp(where));
  // What keeps it from going on comes back to whoever asked.
  f.bob.cli('init', '--project', 'recalled', '--budget', '0.01');
  const log = f.bob.service();
  assert.equal(f.alice.cli('launch', id).resumeRequested, true);
  const left = async () => SPENT.test((await f.get(id)).point.text);
  await until(left, () => 'the reason · ' + log(), 40000);
  assert.equal((await f.get(id)).resumeRequested, undefined);
  f.bob.cli('init', '--project', 'recalled', '--budget', '2');
  await store.admin('pause', {});
  f.alice.cli('launch', id);
  assert.deepEqual(turns(f.alice), [[id, 'waits', 'goes on in its turn on bob PC']]);
  await store.admin('pause', { on: false });
  await f.delivered([id], [log]);
  assert.equal(f.main('note1.txt'), 'OK');
  assert.equal((await f.get(id)).attempts, 2);
});

test('So does one that was answered and left there', async (t) => {
  const f = await team(t, 'told', { mode: 'ask' });
  const ticket = ['Expected result', '--criteria', 'Return 42', '--scope', 'answer.cjs'];
  const { id } = f.alice.cli('ticket', ...ticket, '--assignee', '*');
  f.bob.cli('go', id, '--background');
  await f.reaches(id, 'waiting', 'bob');
  await f.over(id, 'bob');
  const log = f.bob.service();
  // On the device that has the work, a person says when it goes on.
  assert.equal(f.bob.cli('answer', id, '1').resumeRequested, undefined);
  f.bob.cli('init', '--project', 'told', '--budget', '0.01');
  f.alice.cli('launch', id);
  const left = async () => SPENT.test((await f.get(id)).point?.text);
  await until(left, () => 'the reason · ' + log(), 40000);
  f.bob.cli('init', '--project', 'told', '--budget', '2');
  f.alice.cli('launch', id);
  await f.delivered([id], [log]);
  assert.equal((await f.get(id)).attempts, 2);
});

test('A shared store that is not updated yet still lets a start be withdrawn', async (t) => {
  const f = await team(t, 'older', { at: await proxy(t, url, { older: true }) });
  const id = f.note(1, '--scope', 'note1.txt', '--assignee', '*');
  f.alice.cli('launch', id);
  assert.deepEqual(turns(f.alice), [
    [id, 'waits', 'offered to everyone, once the shared store is updated'],
  ]);
  assert.equal(f.alice.cli('launch', id, '--off').started, false);
  assert.deepEqual(turns(f.alice), [[id, 'waits', 'not launched']]);
});

for (const [why, how] of [
  ['updated', { older: true }],
  ['reached', { fail: { rest: [1, 9] } }],
])
  test(`A deployment ends as before, in its place, with a shared store that is not ${why}`, async (t) => {
    const project = 'not-' + why;
    const f = await team(t, project, {
      at: await proxy(t, url, how),
      more: { RELAIS_TEST_FORGE_MS: '30' },
    });
    f.alice.cli('init', '--project', project, '--deploy', 'true', '--accept');
    const id = f.note(1);
    f.alice.cli('launch', id);
    await f.delivered([id], [f.alice.service()]);
    const { milestones } = await f.get(id);
    assert.deepEqual(
      milestones.map(({ stage }) => stage),
      ['merged', 'deployed'],
    );
  });

test('A clone that has moved can serve another project once its person has left the first', async (t) => {
  const f = await team(t, 'former');
  f.bob.cli('go', f.note(1, '--assignee', '*'), '--manual');
  await store.admin('project', { project: 'latter' });
  await store.admin('grant', { account: 'bob', project: 'latter', role: 'member' });
  const moved = f.bob.cwd + ' elsewhere';
  renameSync(f.bob.cwd, moved);
  const init = () => f.bob.from(moved, 'init', '--project', 'latter', '--check', 'true');
  const hint = () => JSON.parse(f.bob.from(moved, 'where', '--json').stdout).hint;
  // As long as they belong to it, its tickets follow its clone.
  const told = /former was linked at .* is here now\./;
  assert.match(init().stderr, told);
  assert.match(hint(), told);
  await store.admin('revoke', { account: 'bob', project: 'former' });
  assert.doesNotMatch(hint(), told);
  const out = init();
  assert.equal(out.status, 0, out.stderr);
});

test('A device keeps the name given when it signs in', async () => {
  const { code } = await store.admin('invite', { account: 'dana' });
  const own = { RELAIS_HOME: join(home, 'dana'), RELAIS_PROFILE: 'team', RELAIS_DEVICE: 'dana PC' };
  const login = spawnSync(
    bin,
    ['login', url, '--profile', 'team', '--label', 'Office desktop', '--json'],
    { env: { ...process.env, ...env, ...own }, input: code, encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(login.status, 0, login.stderr);
  const { device } = JSON.parse(login.stdout);
  const named = (await store.admin('devices')).find(({ id }) => id === device);
  assert.equal(named.label, 'Office desktop');
});
