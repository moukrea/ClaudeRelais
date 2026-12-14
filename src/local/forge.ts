import { execFileSync } from 'node:child_process';
import { ensure } from '../core/foundation.js';
import { type Ticket } from '../core/types.js';
import { type Recipe } from './config.js';
import { git, type Work } from './git.js';
function command(w: Work, name: string, args: string[]) {
  return execFileSync(name, args, {
    cwd: w.repo,
    encoding: 'utf8',
    timeout: 45000,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' },
  }).trim();
}
const sha = (t: Ticket) => t.evidence!.sha;
export function publish(w: Work, t: Ticket, r: Recipe) {
  const base = w.baseRef.slice('refs/heads/'.length);
  const github = r.delivery === 'github';
  ensure(github || r.delivery === 'gitlab', 409, 'Forge non configurée');
  const cli = github ? 'gh' : 'glab';
  command(w, cli, ['--version']);
  const body =
    t.id + '\n\n' + t.evidence!.summary + '\n\nCommit ' + sha(t) + '\n' + t.evidence!.gates.join(' · ');
  git(w.repo, ['push', 'origin', sha(t) + ':refs/heads/' + w.branch]);
  const existing = forgeInfo(w, r);
  if (existing?.url && existing.sha === sha(t) && !existing.closed) return existing.url;
  const result = github
    ? command(w, cli, [
        'pr',
        'create',
        '--base',
        base,
        '--head',
        w.branch,
        '--title',
        t.title,
        '--body',
        body,
      ])
    : command(w, cli, [
        'mr',
        'create',
        '--source-branch',
        w.branch,
        '--target-branch',
        base,
        '--title',
        t.title,
        '--description',
        body,
        '--yes',
      ]);
  const link = result.match(/https:\/\/\S+\/(?:pull|merge_requests)\/[0-9]+/)?.[0];
  ensure(link, 409, 'URL de la demande de fusion introuvable. Vérifier la forge.');
  return link;
}
export function forgeInfo(w: Work, r: Recipe) {
  try {
    if (r.delivery === 'github') {
      const v = JSON.parse(
        command(w, 'gh', [
          'pr',
          'view',
          w.branch,
          '--json',
          'url,state,headRefOid,baseRefName,mergeCommit,statusCheckRollup',
        ]),
      );
      return {
        url: String(v.url),
        sha: String(v.headRefOid),
        base: String(v.baseRefName),
        merged: v.state === 'MERGED',
        closed: v.state === 'CLOSED',
        mergeCommit: v.mergeCommit?.oid,
        pipeline: v.statusCheckRollup?.map(
          (row: { conclusion?: string; state?: string; status?: string }) =>
            row.conclusion || row.state || row.status,
        ),
      };
    }
    if (r.delivery === 'gitlab') {
      const v = JSON.parse(command(w, 'glab', ['mr', 'view', w.branch, '--output', 'json']));
      return {
        url: String(v.web_url),
        sha: String(v.sha),
        base: String(v.target_branch),
        merged: v.state === 'merged',
        closed: v.state === 'closed',
        mergeCommit: v.merge_commit_sha,
        pipeline: v.head_pipeline?.status,
      };
    }
  } catch {
    return;
  }
}
