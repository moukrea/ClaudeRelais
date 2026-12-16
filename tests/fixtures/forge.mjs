#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const path = process.env.RELAIS_FORGE_FILE;
const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('forge test');
  process.exit(0);
}
const gh = args[0] === 'pr';
if (!gh && args[0] !== 'mr') process.exit(1);
const creating = args[1] === 'create';
if (!creating && !existsSync(path)) process.exit(1);
const branch = creating ? args[args.indexOf(gh ? '--head' : '--source-branch') + 1] : args[2];
// A forge only knows what was pushed: read the branch on the remote.
const current = execFileSync('git', ['ls-remote', 'origin', 'refs/heads/' + branch], {
  encoding: 'utf8',
}).split(/\s/)[0];
const data = creating
  ? {
      url: 'https://forge.invalid/team/repo/' + (gh ? 'pull' : '-/merge_requests') + '/12',
      base: args[args.indexOf(gh ? '--base' : '--target-branch') + 1],
      status: 'active',
      draft: args.includes('--draft'),
    }
  : JSON.parse(readFileSync(path, 'utf8'));
if (creating) {
  writeFileSync(path, JSON.stringify(data));
  console.log(data.url);
} else {
  const sha = data.sha || current,
    merged = data.status === 'merged',
    failed = data.status === 'red';
  const info = gh
    ? {
        url: data.url,
        state: merged ? 'MERGED' : 'OPEN',
        baseRefName: data.base,
        headRefOid: sha,
        statusCheckRollup: [{ conclusion: failed ? 'FAILURE' : 'SUCCESS' }],
      }
    : {
        web_url: data.url,
        state: merged ? 'merged' : 'opened',
        target_branch: data.base,
        sha,
        head_pipeline: { status: failed ? 'failed' : 'success' },
      };
  console.log(JSON.stringify(info));
}
