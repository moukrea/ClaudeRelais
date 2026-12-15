// Real CLI clients, a loopback Worker, D1 and a Durable Object. A different
// device answers while the original lead is closed. No code on the second
// device should run as a result of that decision.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { connectDesk, until } from './fixtures/native.mjs';

export async function remoteReply(tmp, make) {
  const first = await make('Origin', 'alice'),
    other = await make('Other', 'alice');
  const project = 'shared-replies';
  const after = [],
    t = {
      after(cb) {
        after.unshift(cb);
      },
    };
  let ws;
  const root = (device) => join(device.env.RELAIS_HOME, 'profiles', 'collectif');
  const hidden = join(tmp, 'openers');
  mkdirSync(hidden);
  for (const name of ['open', 'xdg-open'])
    writeFileSync(join(hidden, name), '#!/bin/sh\nprintf "%s\\n" "$1" >> "$RELAIS_HOME/windows"\n', {
      mode: 0o700,
    });
  const connect = async (device, mode) => {
    Object.assign(device.env, {
      PATH: hidden + ':' + device.env.PATH,
      RELAIS_PROFILE: 'collectif',
      RELAIS_MANAGED: '1',
      RELAIS_DESK: '1',
      RELAIS_QUESTIONS: mode,
      RELAIS_LANG: 'en',
      RELAIS_NOTIFY: 'off',
    });
    return connectDesk(t, device.cwd, device.env, { device: device.device }, [project], {
      mode,
      notify: false,
    });
  };
  try {
    await first.cli('admin', 'project', project, '--space', 'Live');
    for (const device of [first, other]) {
      writeFileSync(join(device.cwd, 'mode.txt'), 'ask');
      device.git('add', 'mode.txt');
      device.git(
        '-c',
        'user.name=Demo',
        '-c',
        'user.email=demo@localhost',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'Mode',
      );
      await device.cli(
        'init',
        '--project',
        project,
        '--check',
        'node --check answer.cjs',
        '--sensitive',
        'auth',
        '--budget',
        '1',
      );
    }
    const original = await connect(first, 'terminal');
    await connect(other, 'window');
    const { id } = await first.cli(
      'ticket',
      'Two devices',
      '--scope',
      'answer.cjs',
      '--criteria',
      'Return 42',
      '--start',
      '--background',
    );
    const job = join(root(first), 'jobs', id),
      record = join(other.env.RELAIS_HOME, 'windows');
    await until(
      () =>
        existsSync(record) &&
        existsSync(join(job, 'question.json')) &&
        !existsSync(join(job, 'running.json')) &&
        original.line.includes('Which value?'),
      'a question on the other device',
    );
    const [href] = readFileSync(record, 'utf8').trim().split('\n');
    const url = new URL(href);
    assert.equal(url.hostname, '127.0.0.1');
    const key = new URLSearchParams(url.hash.slice(1)).get('join');
    ws = new WebSocket('ws://' + url.host + '/answers', { origin: url.origin });
    const messages = [];
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
    ws.on('open', () => ws.send(JSON.stringify({ type: 'join', key })));
    const shown = await until(
      () => messages.find((m) => m.type === 'state' && m.rows.length),
      'question detail',
    );
    assert.equal(shown.rows.length, 1);
    const item = shown.rows[0];
    assert.equal(item.id, id);
    assert.equal(item.question.machine, 'Origin');
    assert.equal(item.question.managed, true);
    assert.equal(item.question.own, true);
    assert.equal(item.question.choices[0], 'Choice forty-two');
    original.close();
    ws.send(JSON.stringify({ type: 'answer', id, rev: item.rev, choice: 0 }));
    await until(
      () => messages.some((m) => m.type === 'answered' && m.requested),
      'device request to resume',
    );
    await until(
      () => messages.some((m) => m.type === 'state' && m.rows.length === 0),
      'question closed',
    );
    await until(
      () =>
        existsSync(join(job, 'runs.jsonl')) &&
        readFileSync(join(job, 'runs.jsonl'), 'utf8').trim().split('\n').length === 2 &&
        !existsSync(join(job, 'running.json')),
      'event-triggered resumption in the original clone',
    );
    const final = (await other.cli('show', id)).ticket;
    assert.equal(final.state, 'approval');
    assert.equal(final.lastAnswer, item.question.choices[0]);
    assert.equal(final.afterReply.runs, 1);
    assert.equal(final.usage.requests, 2);
    assert.equal(existsSync(join(root(other), 'jobs', id, 'runs.jsonl')), false);
    assert.equal(first.git('status', '--porcelain'), '');
    assert.equal(other.git('status', '--porcelain'), '');
    console.log(
      'Live Worker · reply from another desktop after closing chat, single resumption on originating device',
    );
  } finally {
    ws?.terminate();
    for (const fn of after) await fn();
  }
}
