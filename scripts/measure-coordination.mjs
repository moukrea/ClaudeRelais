/** Local, opt-in observation. Do not copy prompts, filenames or agent names to reports. */
import { createReadStream } from 'node:fs';
import { readdir, lstat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const defaults = ['<teammate-message', 'Another Claude session sent a message:'];
const counters = [
  'input_tokens',
  'output_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
];
async function* logs(dir) {
  if ((await lstat(dir)).isSymbolicLink()) throw Error('Pass real log directories');
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* logs(path);
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield path;
  }
}
function totals(records, include) {
  const tally = counters.map(() => 0);
  let requests = 0;
  for (const row of records.values()) {
    if (!include(row)) continue;
    requests++;
    for (let i = 0; i < tally.length; i++) tally[i] += row.usage[i];
  }
  return {
    requests,
    tokens: tally.reduce((s, n) => s + n, 0),
    ...Object.fromEntries(counters.map((k, i) => [k, tally[i]])),
  };
}
export async function measure(dirs, from, to, { askCommand, sendTool, incomingPrefix } = {}) {
  const markers = incomingPrefix ? [...defaults, incomingPrefix] : defaults;
  if (!dirs.length || !(from < to)) throw Error('Supply log directories and an explicit time range');
  if (askCommand && !/^[\w.-]+(?: [\w.-]+)*$/.test(askCommand)) throw Error('Invalid command name');
  const ask =
    askCommand &&
    new RegExp('(?:^|[ |;&/])' + askCommand.replaceAll('.', '\\.').replaceAll(' ', '\\s+') + '\\b');
  const records = new Map(),
    sends = new Set(),
    messages = new Set();
  let files = 0,
    invalidLines = 0,
    missingUsage = 0;
  for (const dir of dirs)
    for await (const path of logs(dir)) {
      files++;
      let incoming = false;
      const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
      for await (const line of lines) {
        if (!line.includes('"assistant"') && !line.includes('"user"')) continue;
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          invalidLines++;
          continue;
        }
        const at = Date.parse(event?.timestamp);
        if (!(at >= from && at < to)) continue;
        const msg = event.message ?? {};
        const blocks = Array.isArray(msg.content) ? msg.content : [];
        if (event.type === 'user') {
          const text = (
            typeof msg.content === 'string'
              ? msg.content
              : blocks
                  .filter((b) => b?.type === 'text')
                  .map((b) => b.text)
                  .join(' ')
          ).trim();
          if (markers.some((prefix) => text.startsWith(prefix))) {
            incoming = true;
            if (event.uuid) messages.add(event.uuid);
          } else if (text && !event.isMeta) incoming = false;
          continue;
        }
        if (event.type !== 'assistant') continue;
        const id = event.requestId || msg.id;
        if (!id || !msg.usage) {
          missingUsage++;
          incoming = false;
          continue;
        }
        // A stream can have one record per content block and duplicate branches.
        // Keep high-water marks per request instead of charging each record.
        const row = records.get(id) ?? { usage: counters.map(() => 0) };
        row.usage = counters.map((key, i) => Math.max(row.usage[i], Number(msg.usage[key]) || 0));
        if (incoming) row.receive = true;
        incoming = false;
        for (const block of blocks) {
          if (block?.type !== 'tool_use') continue;
          if (
            block.name === 'SendMessage' ||
            (sendTool && typeof block.name === 'string' && block.name.endsWith(sendTool))
          ) {
            if (block.id) sends.add(block.id);
            row.send = true;
          } else row.other = true;
          if (
            block.name === 'AskUserQuestion' ||
            (ask && block.name === 'Bash' && ask.test(block.input?.command ?? ''))
          )
            row.ask = true;
        }
        records.set(id, row);
      }
    }
  return {
    from: new Date(from).toISOString(),
    toExclusive: new Date(to).toISOString(),
    files,
    invalidLines,
    missingUsage,
    uniqueSendTools: sends.size,
    uniqueIncomingMarkers: messages.size,
    all: totals(records, () => true),
    send: totals(records, (r) => r.send),
    sendWithoutOtherTools: totals(records, (r) => r.send && !r.other),
    afterIncoming: totals(records, (r) => r.receive),
    sendOrReceive: totals(records, (r) => r.send || r.receive),
    questions: totals(records, (r) => r.ask),
  };
}
if (
  process.argv[1] === '-' ||
  (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
) {
  const { values, positionals } = parseArgs({
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      'ask-command': { type: 'string' },
      'send-tool': { type: 'string' },
      'incoming-prefix': { type: 'string' },
    },
    allowPositionals: true,
  });
  console.log(
    JSON.stringify(
      await measure(positionals, Date.parse(values.from), Date.parse(values.to), {
        askCommand: values['ask-command'],
        sendTool: values['send-tool'],
        incomingPrefix: values['incoming-prefix'],
      }),
      null,
      2,
    ),
  );
}
