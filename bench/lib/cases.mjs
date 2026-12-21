// Fixed order, repositories and wording for both sides of each comparison.
// The runner can preview a plan without preparing files or starting a session.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DEPOT, SEED, copyProject, includeStock, listSteps } from '../subject/project.mjs';

export const cases = ['chain', 'scoped', 'project', 'multi'];

export function plan(scenario, only = []) {
  if (!cases.includes(scenario)) throw Error('unknown case: ' + scenario);
  const loans = listSteps('chain');
  const stock = listSteps('stock');
  // One project changes subject once. The workspace switches back and forth
  // between the same two subjects without changing order within either one.
  const sequence =
    scenario === 'multi'
      ? loans.flatMap((step, i) =>
          i % 2 === 1 && stock[(i - 1) / 2] ? [step, stock[(i - 1) / 2]] : [step],
        )
      : scenario === 'project'
        ? [...loans, ...stock]
        : scenario === 'chain'
          ? loans
          : listSteps('scoped');
  const unknown = only.find((id) => !sequence.some((step) => step.id === id));
  if (unknown !== undefined) throw Error('no such step: ' + unknown);
  const steps = sequence
    .filter((step) => !only.length || only.includes(step.id))
    .map((step) => {
      const target = scenario === 'multi' && step.kind === 'stock' ? 'depot' : 'toolshed';
      const prefix =
        scenario === 'multi' ? 'Work only in the ' + target + '/ repository for this request.\n\n' : '';
      const request = prefix + fs.readFileSync(path.join(step.root, 'request.md'), 'utf8').trim();
      return { id: step.id, target, request, root: step.root };
    });
  if (scenario === 'scoped') return steps.map((step) => [path.basename(step.id), [step]]);
  return [[scenario, steps]];
}

export function remaining(scenario, list, state) {
  const pending = list.filter((step) => !state.steps.some((done) => done.id === step.id));
  if (scenario !== 'scoped') {
    const sequence = plan(scenario)[0][1];
    const actual = [...state.steps, ...pending];
    const gap = actual.findIndex((s, i) => s.id !== sequence[i]?.id);
    if (gap !== -1)
      throw Error(
        'expected ' + (sequence[gap]?.id ?? 'the end of the case') + ' before ' + actual[gap].id,
      );
  }
  return pending;
}

export function repositories(root, scenario) {
  const project = path.join(root, 'project');
  return scenario === 'multi'
    ? { toolshed: path.join(project, 'toolshed'), depot: path.join(project, 'depot') }
    : { toolshed: project };
}

export function prepare(root, scenario) {
  const dirs = repositories(root, scenario);
  const base = path.join(root, 'project');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const project = fs.lstatSync(base, { throwIfNoEntry: false });
  if (project && (!project.isDirectory() || fs.readdirSync(base).length))
    throw Error('expected an empty project directory at ' + base);
  if (fs.readdirSync(root).some((name) => name !== 'project'))
    throw Error('expected a new pass directory at ' + root);
  // The runner creates a private local store, stop hooks and reader copies
  // next to the checkouts. Keep them out of any surrounding repository.
  fs.writeFileSync(path.join(root, '.gitignore'), '*\n', { flag: 'wx' });
  for (const [name, dir] of Object.entries(dirs)) {
    copyProject(name === 'toolshed' ? SEED : DEPOT, dir);
    if (scenario === 'project') includeStock(dir);
    const git = (...args) => execFileSync('git', args, { cwd: dir });
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Toolshed');
    git('config', 'user.email', 'toolshed@example.invalid');
    git('add', '-A');
    git('-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '-qm', name);
  }
  return dirs;
}
