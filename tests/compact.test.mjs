import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { reviewMessage } from '../dist/local/short.js';
import { mcp, tool } from '../dist/local/mcp.js';

test('A compact approval must fit both lines and the exact local destination', () => {
  const file = 'app/src/code.ts';
  const t = {
    risk: 'low',
    state: 'approval',
    scope: [file],
    evidence: {
      inline: true,
      files: [file],
      assumptions: [],
      gates: ['check'],
      commands: ['node --test'],
    },
  };
  const branch = 'relais/shop/integration';
  const diff = [
    'diff --git a/' + file + ' b/' + file,
    'index aaaa..bbbb 100644',
    '--- a/' + file,
    '+++ b/' + file,
    '@@ -23,3 +23,3 @@',
    ' function result() {',
    '-  return 40',
    '+  return 42',
    ' }',
  ].join('\n');
  const output = reviewMessage(t, branch, diff, 95);
  assert.deepEqual(output.split('\n'), [
    'app/src/code.ts:24 · ✓ node --test → ' + branch,
    '-  return 40',
    '+  return 42',
  ]);
  for (const change of [
    diff + '\n+new',
    diff + '\n\\ No newline at end of file',
    diff.replace('42', '\t42'),
    diff.replace('42', '\u202e42'),
    diff.replace('42', 'x'.repeat(100)),
    diff.replace('100644', '100644\nnew mode 100755'),
  ])
    assert.equal(reviewMessage(t, branch, change, 95), undefined);
  assert.equal(reviewMessage(t, branch, diff, 36), undefined);
  assert.equal(reviewMessage(t, 'main', diff, 96), undefined);
  assert.equal(reviewMessage({ ...t, risk: 'high' }, branch, diff), undefined);
  assert.equal(reviewMessage({ ...t, bundle: 'id' }, branch, diff), undefined);
  assert.equal(
    reviewMessage({ ...t, evidence: { ...t.evidence, assumptions: ['unknown'] } }, branch, diff),
    undefined,
  );
});

test(
  'Terminal forms require advertised capabilities and a fresh, affirmative response from that connection',
  { timeout: 10000 },
  async (t) => {
    const server = await mcp(
      [
        tool('test', 'Test', {}, [], async (_b, ask) =>
          ask ? ask('Change', 'Integrate commit abc') : 'plain',
        ),
      ],
      true,
    );
    t.after(() => server.close());
    const open = async (capabilities) => {
      const socket = connect(server.config.args.at(-1));
      await once(socket, 'connect');
      const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
      const next = async () => JSON.parse((await lines.next()).value);
      const send = (request) => socket.write(JSON.stringify({ jsonrpc: '2.0', ...request }) + '\n');
      send({ id: 1, method: 'initialize', params: { capabilities } });
      assert.equal((await next()).id, 1);
      const call = (id) => send({ method: 'tools/call', id, params: { name: 'test' } });
      return { next, send, call, socket };
    };
    const other = await open({ elicitation: { url: {} } });
    other.call(2);
    assert.equal((await other.next()).result.content[0].text, 'plain');
    const client = await open({ elicitation: { form: {} } });
    const start = async (id) => {
      client.call(id);
      const message = await client.next();
      assert.equal(message.method, 'elicitation/create');
      const [field] = message.params.requestedSchema.required;
      assert.equal(message.params.requestedSchema.properties[field].default, false);
      return { id: message.id, result: { action: 'accept', content: { [field]: true } } };
    };
    const first = await start(3);
    other.send(first);
    client.send({ ...first, id: 'unrelated' });
    const value = async () => (await client.next()).result.content[0].text;
    client.send({ id: first.id, result: { action: 'accept', content: { delivery: true } } });
    assert.equal(await value(), 'later');
    const second = await start(4);
    client.send(first);
    client.send({ ...second, result: { ...second.result, action: 'decline' } });
    assert.equal(await value(), 'later');
    const third = await start(5);
    client.send({ method: 'notifications/cancelled', params: { requestId: 5 } });
    client.send(third);
    assert.equal(await value(), 'unavailable');
    const fourth = await start(6);
    client.send(fourth);
    assert.equal(await value(), 'approved');
    await start(7);
    client.socket.destroy();
    other.socket.destroy();
  },
);
