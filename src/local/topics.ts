import { ui } from './i18n.js';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { str, ensure } from '../core/foundation.js';
import { root, read, write, topicRoot } from './config.js';
import { keyFor, topicDir } from './hooks.js';

export type LeadState = {
  topic: string;
  session: string;
  peak?: number;
  last?: number;
  started?: number;
};
type Note = { topic?: string; text: string; at: number };
export const noteIn = (folder: string) => read<Note>(join(folder, 'note.json'), { text: '', at: 0 });
export function saveNote(folder: string, topic: string, value: unknown) {
  const text = str(value, 3800);
  ensure(text.split('\n').length <= 60, 400, ui('Note too long. Keep at most 60 lines.'));
  write(join(folder, 'note.json'), { topic, text, at: Date.now() });
}
export function archived(folder: string, topic: string, session: string) {
  ensure(/^[0-9a-f-]{36}$/.test(session), 400, ui('Invalid session ID'));
  const last = read<LeadState | undefined>(join(folder, session + '.json'), undefined);
  ensure(
    last?.topic === topic && last.session === session,
    404,
    ui('This session does not belong to this topic in this folder.'),
  );
  return last;
}
export function topics(name?: string, value?: string) {
  const base = join(root(), 'topics'),
    cwd = topicRoot();
  if (name === undefined) {
    ensure(value === undefined, 400, ui('Enter the topic name'));
    if (!existsSync(base)) return [];
    const out = [];
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{20}$/.test(entry.name)) continue;
      const folder = join(base, entry.name);
      const state = read<LeadState | undefined>(join(folder, 'lead.json'), undefined);
      const note = noteIn(folder);
      const topic = state?.topic ?? note.topic;
      if (!topic || keyFor(cwd + '\n' + topic) !== entry.name) continue;
      out.push({
        topic,
        session: state?.session ?? null,
        peak: state?.peak ?? null,
        hasNote: !!note.text,
        updated: Math.max(note.at, state?.last ?? state?.started ?? 0),
      });
    }
    return out.sort((a, b) => b.updated - a.updated);
  }
  const topic = str(name, 100),
    folder = topicDir(topic, cwd);
  if (value !== undefined) saveNote(folder, topic, value);
  const note = noteIn(folder);
  const latest = read<LeadState | undefined>(join(folder, 'lead.json'), undefined);
  ensure(note.text || latest, 404, ui('Topic not found in this folder.'));
  const sessions = readdirSync(folder)
    .filter((file) => /^[0-9a-f-]{36}\.json$/.test(file))
    .map((file) => archived(folder, topic, file.slice(0, -5)));
  if (latest && !sessions.some((s) => s.session === latest.session)) sessions.push(latest);
  sessions.sort((a, b) => (b.last ?? b.started ?? 0) - (a.last ?? a.started ?? 0));
  return { topic, latest: latest?.session ?? null, note: note.text, noteAt: note.at || null, sessions };
}
