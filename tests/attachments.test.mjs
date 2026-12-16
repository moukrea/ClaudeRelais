import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const wav = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([40, 0, 0, 0]),
  Buffer.from('WAVEfmt '),
  Buffer.alloc(32),
]);

test('An agent shows images with its question, and the person opens them before answering', async () => {
  const dir = join(home, 'ask-image');
  repo(dir, 'ask-image');
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  const { say, api } = conversation(scope.projects, dir);
  say('Pick the screen that ships.');
  const asked = await api.draft({ ...draft('ask-image'), route: 'delegated' });
  assert.equal(asked.point.kind, 'question');
  // Two images arrived. The third file was not an image: the person is told.
  assert.deepEqual(
    asked.point.media.map((m) => [m.n, m.type, m.name]),
    [
      [1, 'image/png', 'first.png'],
      [2, 'image/png', 'second.png'],
    ],
  );
  assert.match(
    asked.point.text,
    /^Which screen should ship\?\n\nAn attachment of this question could not/,
  );
  assert.equal(asked.attachments.length, 2);
  for (const file of asked.attachments) assert.deepEqual(readFileSync(file), png);
  assert.match(asked.reply, /name each attached file/);
  assert.match(cmd(dir, 'show', asked.id).stdout, /Attached · first\.png, second\.png · save them with/);
  say('2');
  const done = await api.respond({ id: asked.id, text: '2' });
  assert.equal(done.point.kind, 'delivery');
  // The attachments left with the question.
  assert.equal(cmd(dir, 'media', asked.id).status, 1);
});

test('A question asked by hand takes its images and its sound from files', async () => {
  const dir = join(home, 'shown');
  repo(dir);
  cli(dir, 'init', ...checks);
  const files = join(home, 'shown-files');
  mkdirSync(files);
  writeFileSync(join(files, 'before.png'), png);
  writeFileSync(join(files, 'tone.wav'), wav);
  writeFileSync(join(files, 'notes.txt'), 'Not an image');
  const { id } = cli(
    dir,
    'ticket',
    'Pick the screen',
    '--criteria',
    'answer.cjs exports 42',
    '--scope',
    'answer.cjs',
    '--proof',
    'command',
    '--no-run',
  );
  cli(dir, 'go', id, '--manual');
  const ask = (...extra) =>
    cmd(
      dir,
      'ask',
      id,
      'Which screen ships?',
      '--choice',
      'Before, as today',
      '--choice',
      'After',
      ...extra,
    );
  assert.match(
    ask('--image', join(files, 'notes.txt')).stderr,
    /An image is a PNG, JPEG, WebP or GIF file/,
  );
  assert.match(ask('--sound', join(files, 'before.png')).stderr, /A sound is an MP3, OGG or WAV file/);
  assert.match(cmd(dir, 'ask', id, 'Which?', '--choice', 'Only one').stderr, /at least two answers/);
  const asked = JSON.parse(
    ask('--image', join(files, 'before.png'), '--sound', join(files, 'tone.wav'), '--json').stdout,
  );
  assert.deepEqual(
    [asked.state, asked.point.choices, asked.point.recommendation],
    ['waiting', ['Before, as today', 'After'], 'Before, as today'],
  );
  assert.deepEqual(
    asked.point.media.map((m) => [m.n, m.type, m.name, m.size]),
    [
      [1, 'image/png', 'before.png', png.length],
      [7, 'audio/wav', 'tone.wav', wav.length],
    ],
  );
  const out = join(home, 'shown-out');
  const saved = cmd(dir, 'media', id, '--output', out).stdout.trim().split('\n');
  assert.deepEqual(saved, [join(out, '1-before.png'), join(out, '7-tone.wav')]);
  assert.deepEqual(readFileSync(saved[0]), png);
  assert.deepEqual(readFileSync(saved[1]), wav);
  assert.equal(cli(dir, 'answer', id, '2').lastAnswer, 'After');
});
