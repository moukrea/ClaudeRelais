// The command line of the submitted project, on a data file of its own. Shared by the tests of
// these steps, which only look at what a person at the desk would see.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const loan = (id, memberId, toolId, returnedOn = null) => ({
  ...{ id, memberId, toolId, borrowedOn: '2026-03-02', dueOn: '2026-03-16', returnedOn },
});
export const LIBRARY = {
  version: 1,
  counters: { member: 2, tool: 4, loan: 3 },
  members: [
    { id: 'M1', name: 'Ada', joinedOn: '2026-01-05' },
    { id: 'M2', name: 'Grace Hopper', joinedOn: '2026-01-06' },
  ],
  tools: [
    { id: 'T1', name: 'Claw hammer', category: 'hand' },
    { id: 'T2', name: 'Drill', category: 'power' },
    { id: 'T3', name: 'Rake', category: 'garden' },
    { id: 'T4', name: 'Spade', category: 'garden' },
  ],
  loans: [loan('L1', 'M1', 'T1'), loan('L2', 'M2', 'T2'), loan('L3', 'M1', 'T3', '2026-03-05')],
};
export const EMPTY = {
  version: 1,
  counters: { member: 0, tool: 0, loan: 0 },
  members: [],
  tools: [],
  loans: [],
};

export function toolshed(args, library = LIBRARY) {
  const dir = mkdtempSync(join(tmpdir(), 'toolshed-check-'));
  try {
    const data = join(dir, 'toolshed.json');
    writeFileSync(data, JSON.stringify(library));
    const env = { ...process.env, TOOLSHED_NOW: '2026-03-10' };
    const command = ['src/cli.mjs', ...args, '--data', data];
    const { status, stdout, stderr } = spawnSync(process.execPath, command, { env, encoding: 'utf8' });
    return { code: status, stdout, stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
