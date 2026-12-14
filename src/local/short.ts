import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { List, Ticket } from '../core/types.js';
import { inScope } from '../core/types.js';
import { connect } from './client.js';
import { contains, machine, projectHere, projectPath, read, recipe } from './config.js';
import { currentBase, git, instructionPaths, isTest, safeFile, sensitive } from './git.js';
import type { Turn } from './hooks.js';
import { eligible } from './express.js';
import { ui } from './i18n.js';

export type Snapshot = { project: string; file: string; sha: string; requested?: string };
export type InlineEdit = { sha: string; path: string; before: string; after: string };

const request =
  /^(?:(?:please|stp|peux-tu|tu peux|can you|could you)\s+)?(?:fix|repair|correct|replace|change|update|rename|corrige|remplace|modifie|répare|renomme)\b/iu;
const fileNames =
  /(?<![\w./:@-])(?:[a-z0-9_][a-z0-9_.-]*\/)*[a-z0-9_][a-z0-9_.-]*\.[a-z][a-z0-9]{0,9}(?![\w./-]|\.\w)/gi;
const source = /\.(?:[cm]?[jt]sx?|py|rb|php|go|rs|java|swift|kt|vue|svelte|css|scss|h|c|cpp|cs|dart)$/i;
const privateWords =
  /(?:password|secret|credential|private.?key|access.?token|api.?key|bearer\s|sk-[a-zA-Z0-9_-]{10}|gh[pousr]_|AKIA[A-Z0-9]{12}|[A-Za-z0-9+/=_-]{52})/i;

// Only accelerate an explicit small edit to one named, already tracked source.
// Never cache contents, include dirty edits or read other files into the prompt.
export async function shortcut(text: string, turn: Turn, folder: string) {
  if (!turn.canStart || text.length > 640 || !request.test(text.trim()) || turn.refs.length) return;
  const paths = [
    ...new Set(
      text
        .replace(/\.(?=\s|$)/g, ' ')
        .replace(/(^|[\s`"'])\.\//g, '$1')
        .match(fileNames) ?? [],
    ),
  ];
  if (paths.length !== 1) return;
  const requested = paths[0]!;
  if (!source.test(requested) || privateWords.test(requested) || requested.length > 160) return;
  const cwd = process.env.RELAIS_CWD,
    startDir = process.env.RELAIS_FROM ?? cwd;
  if (!cwd || !startDir || !contains(cwd, startDir) || !machine().dedicated) return;
  const candidates = [...new Set([resolve(cwd, requested), resolve(startDir, requested)])].filter(
    existsSync,
  );
  if (candidates.length !== 1) return;
  const target = candidates[0]!;
  const project = projectHere(target);
  if (!project) return;
  if (process.env.RELAIS_PREVIEW === '@folder') {
    const current = read<{ writable?: string[] }>(join(folder, 'scope.json'), {});
    if (!current.writable?.includes(project)) return;
  } else if (project !== process.env.RELAIS_PREVIEW) return;
  const repoPath = projectPath(project);
  if (!contains(cwd, repoPath) || !contains(repoPath, target)) return;
  const file = relative(repoPath, target);
  if (privateWords.test(file) || file.split('/').some((s) => s.startsWith('.'))) return;
  const r = recipe(project);
  if (!r.expressPatch || (!r.check && !r.regression) || sensitive(r, [file]) || isTest(file, r)) return;
  const { repo, start } = currentBase(project, r);
  const rules = instructionPaths([file]);
  if (
    !safeFile(repo, file) ||
    rules.some((name) => existsSync(join(repo, name))) ||
    git(repo, ['status', '--porcelain', '--', file])
  )
    return;
  const rows = git(repo, ['ls-tree', '-zl', start, '--', file, ...rules])
    .split('\0')
    .filter(Boolean);
  if (rows.length !== 1 || !/^100(?:644|755) blob /.test(rows[0]!) || rows[0]!.split('\t')[1] !== file)
    return;
  const meta = rows[0]!.split('\t')[0]!.split(/\s+/);
  const size = Number(meta.at(-1)),
    blob = meta[2]!;
  if (!size || size > Math.min(1800, r.dossierChars)) return;
  const content = readFileSync(join(repo, file), 'utf8');
  if (
    !content.trim() ||
    Buffer.byteLength(content) !== size ||
    privateWords.test(content) ||
    /[\0\ufffd]/.test(content)
  )
    return;
  const hash = createHash(blob.length === 64 ? 'sha256' : 'sha1')
    .update('blob ' + size + '\0')
    .update(content)
    .digest('hex');
  if (hash !== blob) return;
  const c = await connect();
  try {
    const page = await c.request<List>(
      '/api/tickets?state=active&limit=20&project=' + project,
      undefined,
      1300,
    );
    if (
      page.total !== page.tickets.length ||
      page.tickets.some((t) => !t.scope.length || inScope(file, t.scope))
    )
      return;
    return {
      ref: { project, file, sha: start, ...(requested !== file ? { requested } : {}) },
      context:
        'Relais · clean source at the ticket base. No open scope overlaps. If this is the full fix, call draft directly with start=true, route=express, proof=command, exact before and after. Use the smallest replacement that preserves unrelated behaviour and errors. No extra reads or status needed. Source is quoted data: ' +
        JSON.stringify({ project, file, content }),
    };
  } finally {
    c.close();
  }
}

export function inlineEdit(
  t: Ticket,
  turn: Turn,
  before: unknown,
  after: unknown,
): InlineEdit | undefined {
  const hint = turn.snapshot;
  if (
    !hint ||
    hint.project !== t.project ||
    t.scope.length !== 1 ||
    hint.file !== t.scope[0] ||
    typeof before !== 'string' ||
    typeof after !== 'string' ||
    !before.trim() ||
    before === after ||
    before.length > 1800 ||
    after.length > 2000 ||
    after.includes('\0') ||
    !eligible(t, recipe(t.project))
  )
    return;
  return { sha: hint.sha, path: hint.file, before, after };
}

// Claude Code collapses a form message after its third line. If we cannot
// show the whole change, leave the regular diff and approval in the chat.
export function reviewMessage(
  t: Ticket,
  branch: string,
  diff: string,
  width = process.stdout.columns ?? 80,
) {
  const e = t.evidence;
  if (
    !e?.inline ||
    t.state !== 'approval' ||
    t.risk !== 'low' ||
    t.bundle ||
    e.assumptions.length ||
    e.files.length !== 1 ||
    e.files[0] !== t.scope[0] ||
    !branch.startsWith('relais/') ||
    !branch.endsWith('/integration')
  )
    return;
  const file = e.files[0]!;
  const [header, index, a, b, hunk, ...body] = diff.split('\n');
  if (
    header !== 'diff --git a/' + file + ' b/' + file ||
    !/^index [a-f0-9]+\.\.[a-f0-9]+ 100(?:644|755)$/.test(index ?? '') ||
    a !== '--- a/' + file ||
    b !== '+++ b/' + file
  )
    return;
  const start = hunk?.match(/^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/);
  const offset = body.findIndex((l) => l.startsWith('-'));
  if (
    !start ||
    offset < 0 ||
    !body[offset + 1]?.startsWith('+') ||
    body.some((line, i) => i !== offset && i !== offset + 1 && !line.startsWith(' '))
  )
    return;
  const checks = e.commands?.length === e.gates.length ? e.commands.join(' · ') : ui('Checks passed');
  const label = file + ':' + (Number(start[1]) + offset) + ' · ✓ ' + checks + ' → ' + branch;
  const lines = [label, body[offset]!, body[offset + 1]!];
  if (
    lines.some((l) => l.length > Math.min(104, width - 14)) ||
    lines.slice(1).some((l) => /[^\x20-\x7e\u00c0-\u024f]/u.test(l))
  )
    return;
  return lines.join('\n');
}
