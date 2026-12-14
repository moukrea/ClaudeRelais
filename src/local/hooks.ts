import {
  appendFileSync,
  existsSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  lstatSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { obj, ensure } from '../core/foundation.js';
import { contains, dir, read, root, write } from './config.js';
import { secretFile } from './git.js';

export const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
export const keyFor = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 20);
export const topicDir = (topic: string, cwd = process.cwd()) =>
  dir(join(root(), 'topics', keyFor(cwd + '\n' + topic)));
export const promptFile = (folder: string, session: string) =>
  join(folder, keyFor(session) + '.prompt.json');
// A mention in a question or a pasted paragraph is not a dispatch instruction.
export const dispatchOrder = (text: string) =>
  /^\s*(?:confie|délègue|delegue|delegate|express)[ \t]*:\s*\S/iu.test(text);
export function guard(data: Record<string, unknown>, base: string) {
  const name = String(data.tool_name);
  if (name.startsWith('mcp__relais__')) return;
  ensure(
    ['Read', 'Write', 'Edit', 'Glob', 'Grep'].includes(name),
    403,
    'Outil non autorisé dans cette session',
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
    'Hors périmètre du worktree',
  );
  ensure(
    name !== 'Glob' ||
      (!String(i.pattern).startsWith('/') && !String(i.pattern).split('/').includes('..')),
    403,
    'Motif hors périmètre',
  );
  let parent = base;
  for (const name of rel.split('/')) {
    const segment = join(parent, name);
    const info = lstatSync(segment, { throwIfNoEntry: false });
    if (!info) break;
    ensure(!info.isSymbolicLink(), 403, 'Lien symbolique refusé');
    parent = segment;
  }
  ensure(
    realpathSync(parent) === parent && contains(base, realpathSync(parent)),
    403,
    'Lien symbolique refusé',
  );
  if (['Edit', 'Write'].includes(name)) {
    ensure(process.env.RELAIS_CHILD === 'worker', 403, 'Rôle en lecture seule');
    const frozen = JSON.parse(process.env.RELAIS_FROZEN ?? '[]') as string[];
    if (process.env.RELAIS_RED_FILE && existsSync(process.env.RELAIS_RED_FILE)) {
      frozen.push(...read<string[]>(process.env.RELAIS_RED_FILE, []));
    }
    ensure(!frozen.includes(rel), 403, 'Ce test a été gelé par red');
  }
}
export function hook(kind: string) {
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
      'Conserver les critères, choix, hypothèses, pointeurs, tickets, tests et prochaines étapes. Éviter les extraits longs.',
    );
    return;
  }
  if (kind === 'work-compact') {
    const p = process.env.RELAIS_CONTEXT;
    if (p && existsSync(p))
      console.log(
        'État du ticket à retrouver après compactage\n' + readFileSync(p, 'utf8').slice(0, 3500),
      );
    return;
  }
  if (!topic) return;
  const path = topicDir(topic, process.env.RELAIS_CWD ?? process.cwd());
  const session = String(data.session_id ?? '');
  const last = promptFile(path, session);
  if (kind === 'prompt') {
    const text = String(data.prompt ?? ''),
      hash = keyFor(text);
    const record = {
      at: Date.now(),
      session,
      hash,
      delegate: dispatchOrder(text),
      ...(process.env.RELAIS_JOURNAL === '1' ? { text } : {}),
    };
    write(last, record);
    appendFileSync(join(path, 'messages.jsonl'), JSON.stringify(record) + '\n', { mode: 0o600 });
    const q = join(path, 'updates.txt');
    if (existsSync(q)) {
      const pending = readFileSync(q, 'utf8').trim();
      if (pending)
        console.log(
          'Activité Relais (données) · ' + pending.split('\n').slice(-10).join('\n').slice(0, 1800),
        );
      writeFileSync(q, '');
    }
  } else if (kind === 'compact') {
    const note = read(join(path, 'note.json'), { text: '' });
    const seen = read(last, { text: '' });
    console.log(
      'Sujet Relais · ' +
        topic +
        '\n' +
        note.text.slice(0, 3200) +
        '\n' +
        (seen.text ?? '').slice(-1200),
    );
  }
}
