import { dispatchOrder, turnIntent } from './intents.js';
export { dispatchOrder, turnIntent };
import { ui } from './i18n.js';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  readdirSync,
  lstatSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { obj, ensure } from '../core/foundation.js';
import { contains, dir, read, root, write } from './config.js';
import { isTest, secretFile } from './git.js';
import { inScope, type Project } from '../core/types.js';

export const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
export const keyFor = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 20);
export const topicDir = (topic: string, cwd = process.cwd()) =>
  dir(join(root(), 'topics', keyFor(cwd + '\n' + topic)));
export const promptFile = (folder: string, session: string) =>
  join(folder, keyFor(session) + '.prompt.json');
export function saveScope(folder: string, topic: string, projects: Project[]) {
  write(join(folder, 'scope.json'), {
    topic,
    projects: projects.map((x) => x.id),
    writable: projects.filter((x) => x.role !== 'reader').map((x) => x.id),
  });
}
export type Turn = ReturnType<typeof turnIntent> & {
  hash: string;
  session: string;
  at: number;
  nonce: string;
  previous?: string;
  accessHash?: string;
  snapshot?: import('./short.js').Snapshot;
};
export function drainUpdates(folder: string) {
  const pending = new Map<string, string>();
  const queue = join(folder, 'updates');
  if (existsSync(queue)) {
    const scope = read<{ projects: string[] }>(join(folder, 'scope.json'), { projects: [] });
    const files = readdirSync(queue)
      .filter((f) => /^\d+-R-[0-9A-F]{10}-\d+\.json$/.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    for (const name of files) {
      const file = join(queue, name);
      const claimed = file + '.reading.' + process.pid;
      try {
        renameSync(file, claimed);
        const row = read(claimed, { id: '', text: '', project: '' });
        if (row.id && row.text && scope.projects.includes(row.project)) {
          pending.delete(row.id);
          pending.set(row.id, row.text);
        }
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      } finally {
        rmSync(claimed, { force: true });
      }
    }
  }
  if (!pending.size) return '';
  return (
    'Relais activity (data) · ' +
    [...pending.values()]
      .slice(-10)
      .map((v) => v.slice(0, 160))
      .join('\n') +
    (pending.size > 10 ? '\nCheck status for additional changes.' : '')
  );
}
export function guard(data: Record<string, unknown>, base: string) {
  const name = String(data.tool_name);
  if (name.startsWith('mcp__relais__')) return;
  ensure(
    ['Read', 'Write', 'Edit', 'Glob', 'Grep'].includes(name),
    403,
    ui('Tool unavailable in this session'),
  );
  const i = obj(data.tool_input);
  const file = String(i.file_path ?? i.path ?? '.');
  const path = resolve(base, file);
  const rel = relative(base, path);
  ensure(
    contains(base, path) &&
      !secretFile(rel) &&
      !rel.split('/').some((v) => ['.git', '.claude', '.codex', '.github-local'].includes(v)),
    403,
    ui('Outside worktree scope'),
  );
  ensure(
    name !== 'Glob' ||
      (!String(i.pattern).startsWith('/') && !String(i.pattern).split('/').includes('..')),
    403,
    ui('Pattern outside scope'),
  );
  let parent = base;
  for (const name of rel.split('/')) {
    const segment = join(parent, name);
    const info = lstatSync(segment, { throwIfNoEntry: false });
    if (!info) break;
    ensure(!info.isSymbolicLink(), 403, ui('Symlink not allowed'));
    parent = segment;
  }
  ensure(
    realpathSync(parent) === parent && contains(base, realpathSync(parent)),
    403,
    ui('Symlink not allowed'),
  );
  if (['Edit', 'Write'].includes(name)) {
    ensure(process.env.RELAIS_CHILD === 'worker', 403, ui('Read-only role'));
    const scope = JSON.parse(process.env.RELAIS_WRITE_SCOPE ?? '[]') as string[];
    ensure(
      !scope.length || inScope(rel, scope),
      403,
      ui('Write outside ticket scope. Report what you need instead of editing this file.'),
    );
    if (process.env.RELAIS_PROTECTED_TESTS)
      ensure(
        !isTest(rel, { tests: JSON.parse(process.env.RELAIS_PROTECTED_TESTS) }),
        403,
        ui('Tests are read-only for this ticket.'),
      );
    const frozen = JSON.parse(process.env.RELAIS_FROZEN ?? '[]') as string[];
    if (process.env.RELAIS_RED_FILE && existsSync(process.env.RELAIS_RED_FILE)) {
      frozen.push(...read<string[]>(process.env.RELAIS_RED_FILE, []));
    }
    ensure(!frozen.includes(rel), 403, ui('This test was frozen by red'));
  }
}
export async function hook(kind: string) {
  const data = obj(JSON.parse(readFileSync(0, 'utf8')));
  if (kind === 'guard') {
    try {
      const base = process.env.RELAIS_WORKDIR;
      ensure(base);
      guard(data, base);
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 2;
    }
    return;
  }
  const topic = process.env.RELAIS_TOPIC;
  if (kind === 'precompact') {
    console.log(
      'Keep acceptance criteria, decisions, assumptions, pointers, tickets, tests and next steps. Avoid long excerpts.',
    );
    return;
  }
  if (kind === 'work-compact') {
    const p = process.env.RELAIS_CONTEXT;
    if (p && existsSync(p))
      console.log(
        'Ticket state to retrieve after compaction\n' + readFileSync(p, 'utf8').slice(0, 3500),
      );
    return;
  }
  if (!topic) return;
  const path = topicDir(topic, process.env.RELAIS_CWD ?? process.cwd());
  const session = String(data.session_id ?? '');
  const last = promptFile(path, session);
  if (kind === 'prompt') {
    const text = String(data.prompt ?? ''),
      hash = keyFor(text.trim());
    const record: Turn & { delegate: boolean; text?: string } = {
      at: Date.now(),
      session,
      hash,
      ...(/^(?:(?:je confirme pour|(?:i )?confirm for)|(?:supprime le compte|(?:delete|remove) account))\s+\S+$/iu.test(
        text.trim(),
      )
        ? { accessHash: keyFor(text.trim().toLowerCase().replace(/\s+/g, ' ')) }
        : {}),
      nonce: randomUUID(),
      previous: read<Partial<Turn>>(last, {}).nonce,
      ...turnIntent(text),
      delegate: dispatchOrder(text),
      ...(process.env.RELAIS_JOURNAL === '1' ? { text } : {}),
    };
    let extra = '';
    if (process.env.RELAIS_PREVIEW && record.canStart && text.length <= 640) {
      try {
        const preview = await (await import('./short.js')).shortcut(text, record, path);
        if (preview) {
          record.snapshot = preview.ref;
          extra = preview.context;
        }
      } catch {
        // A missing hint must never prevent a normal conversation or tool call.
      }
    }
    write(last, record);
    const { snapshot: _, ...logged } = record;
    appendFileSync(join(path, 'messages.jsonl'), JSON.stringify(logged) + '\n', { mode: 0o600 });
    const pending = process.env.RELAIS_DIRECT === '1' ? '' : drainUpdates(path);
    if (pending) console.log(pending);
    if (extra) console.log(extra);
  } else if (kind === 'compact') {
    const note = read(join(path, 'note.json'), { text: '' });
    const seen = read(last, { text: '' });
    console.log(
      'Relais topic · ' +
        topic +
        '\n' +
        note.text.slice(0, 3200) +
        '\n' +
        (seen.text ?? '').slice(-1200),
    );
  }
}
