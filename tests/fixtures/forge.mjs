#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
const path = process.env.RELAIS_FORGE_FILE;
const args = process.argv.slice(2);
// Several tickets may ask at the same time: none reads half a file.
const save = (data) => {
  const next = path + '.' + process.pid;
  writeFileSync(next, JSON.stringify(data));
  renameSync(next, path);
};
if (args.includes('--version')) {
  console.log('forge test');
  process.exit(0);
}
const gh = args[0] === 'pr';
if (!gh && args[0] !== 'mr') process.exit(1);
// How the host is, as a test says it in a file: slow to answer, green once the
// checks of every request have passed, unchecked before it reports the first
// one, or busy when it is asked for a merge. Any other word is all that it says.
const mood = () => {
  try {
    return readFileSync(path + '.host', 'utf8');
  } catch {
    return '';
  }
};
while (mood() === 'slow') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
const now = mood();
const count = (what) => appendFileSync(path + '.' + what, '.');
const refuse = (text) => {
  count('missed');
  console.error(text);
  process.exit(1);
};
if (now && !['green', 'unchecked', 'busy'].includes(now)) refuse(now);
if (now === 'busy' && args[1] === 'merge')
  refuse('GraphQL: Base branch was modified. Review and try the merge again. (mergePullRequest)');
if (now === 'unchecked') count(now);
if (args[1] === 'view') count('seen');
// The host is out of reach for the first looks at it.
const looks = path + '.looks';
const past = existsSync(looks) ? readFileSync(looks, 'utf8') : '';
if (['view', 'list'].includes(args[1]) && past.length < +(process.env.RELAIS_FORGE_SILENT || 0)) {
  writeFileSync(looks, past + '.');
  console.error('No answer from the host');
  process.exit(1);
}
// What there is to list tells nothing more than that it answers.
if (args[1] === 'list') process.exit(0);
const creating = args[1] === 'create';
if (!creating && !existsSync(path)) process.exit(1);
if (creating && process.env.RELAIS_FORGE_DOWN) {
  console.error('No answer from the host');
  process.exit(1);
}
// Only the requests whose text holds these words fail their checks, and each
// branch has its own.
const red = process.env.RELAIS_FORGE_RED;
const branch = creating ? args[args.indexOf(gh ? '--head' : '--source-branch') + 1] : args[2];
// A forge only knows what was pushed: read the branch where it keeps it, whatever
// this clone may reach.
const address = execFileSync('git', ['config', 'remote.origin.url'], { encoding: 'utf8' }).trim();
const kept = address.replace('git@forge.invalid:', '');
const current = execFileSync('git', ['ls-remote', kept, 'refs/heads/' + branch], {
  encoding: 'utf8',
}).split(/\s/)[0];
const data = creating
  ? {
      url: 'https://forge.invalid/team/repo/' + (gh ? 'pull' : '-/merge_requests') + '/12',
      base: args[args.indexOf(gh ? '--base' : '--target-branch') + 1],
      status: 'active',
      draft: args.includes('--draft'),
      title: args[args.indexOf('--title') + 1],
      body: args[args.indexOf(gh ? '--body' : '--description') + 1],
      pending: +(process.env.RELAIS_FORGE_PENDING || 0),
      ...(process.env.RELAIS_FORGE_STATUS ? { status: process.env.RELAIS_FORGE_STATUS } : {}),
      ...(red && args.join().includes(red) ? { status: 'red' } : {}),
      branch,
    }
  : JSON.parse(readFileSync(path, 'utf8'));
if (red && data.branch !== branch) process.exit(1);
// A merge puts the branch on its base, as one commit, the way a host squashes.
if (args[1] === 'merge') {
  if (process.env.RELAIS_FORGE_REFUSE) {
    console.error(process.env.RELAIS_FORGE_REFUSE);
    process.exit(1);
  }
  const head = args[args.indexOf(gh ? '--match-head-commit' : '--sha') + 1];
  if (head !== current) process.exit(1);
  const git = (...list) => execFileSync('git', list, { encoding: 'utf8' }).trim();
  const base = git('ls-remote', 'origin', 'refs/heads/' + data.base).split(/\s/)[0];
  const who = ['-c', 'user.name=Forge', '-c', 'user.email=forge@example.test'];
  const commit = git(...who, 'commit-tree', head + ':', '-p', base, '-m', 'Merged');
  git('push', '-q', 'origin', commit + ':refs/heads/' + data.base);
  save({ ...data, status: 'merged', sha: head, commit, how: args });
  // Its answer may be lost on the way: what is said then is of no help.
  if (process.env.RELAIS_FORGE_LOST) console.error(process.env.RELAIS_FORGE_LOST);
  process.exit(process.env.RELAIS_FORGE_LOST ? 1 : 0);
}
// The checks of a request take a moment: each look brings them closer.
const waiting = !creating && data.pending > 0 && !now;
if (waiting) data.pending--;
// So does the commit that its branch has just received.
const late = !creating && data.shown !== current && (data.late ?? +(process.env.RELAIS_FORGE_LATE || 0));
if (late) data.late = late - 1;
else Object.assign(data, { shown: current, late: undefined });
if (creating || waiting || process.env.RELAIS_FORGE_LATE) save(data);
if (creating) {
  console.log(data.url);
} else {
  const sha = data.sha || data.shown,
    merged = data.status === 'merged',
    failed = data.status === 'red';
  const info = gh
    ? {
        url: data.url,
        state: merged ? 'MERGED' : 'OPEN',
        baseRefName: data.base,
        headRefOid: sha,
        mergeCommit: data.commit ? { oid: data.commit } : null,
        statusCheckRollup: [
          waiting
            ? { status: 'IN_PROGRESS', conclusion: '' }
            : { status: 'COMPLETED', conclusion: failed ? 'FAILURE' : 'SUCCESS' },
        ].filter(() => now !== 'unchecked'),
      }
    : {
        web_url: data.url,
        state: merged ? 'merged' : 'opened',
        target_branch: data.base,
        sha,
        merge_commit_sha: data.commit,
        head_pipeline: { status: waiting ? 'running' : failed ? 'failed' : 'success' },
      };
  console.log(JSON.stringify(info));
}
