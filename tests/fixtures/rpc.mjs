import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';

// Use the same JSON-RPC endpoint as Claude Code. Every request gets a fresh
// connection so elicitation cannot accidentally accept another tool's reply.
export async function invoke(config, name, input, review) {
  const socket = createConnection(config.args.at(-1));
  socket.setTimeout(45000, () => socket.destroy(Error('Timed out waiting for ' + name)));
  await once(socket, 'connect');
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  const send = (message) => socket.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  const read = async () => JSON.parse((await lines.next()).value);
  try {
    if (review) {
      send({ id: 1, method: 'initialize', params: { capabilities: { elicitation: { form: {} } } } });
      await read();
    }
    const id = randomUUID();
    send({ id, method: 'tools/call', params: { name, arguments: input || {} } });
    for (;;) {
      const packet = await read();
      if (packet.method === 'elicitation/create') {
        const {
          message,
          requestedSchema: {
            required: [field],
          },
        } = packet.params;
        const decision = await review(message, packet.params.requestedSchema.properties[field]);
        send({
          id: packet.id,
          result: { action: 'accept', content: { [field]: decision === 'approved' } },
        });
        continue;
      }
      if (packet.id !== id || packet.error)
        throw Error(packet.error?.message || 'Unexpected JSON-RPC reply');
      const text = packet.result.content[0].text;
      if (packet.result.isError) throw Error(text);
      if (!['{', '['].includes(text[0])) return text;
      return JSON.parse(text);
    }
  } finally {
    socket.destroy();
  }
}
