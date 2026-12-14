import { ui } from './i18n.js';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { ensure, number } from '../core/foundation.js';
import { emptyUsage, type Usage } from '../core/types.js';
import { addUsage } from '../core/lifecycle.js';
import { type Scenario, scenarios } from './cases.js';
import { tokens } from './usage.js';
type Arm = 'T' | 'R' | 'X' | 'V';
export type Trial = {
  arm: Arm;
  scenario: string;
  rep: number;
  usage: Usage;
  passed: boolean;
  autonomous: boolean;
  error?: string;
};
function median(data: number[]) {
  const d = [...data].sort((a, b) => a - b),
    mid = Math.floor(d.length / 2);
  return d.length % 2 ? d[mid]! : (d[mid]! + d[mid - 1]!) / 2;
}
export function analyze(trials: Trial[]) {
  const grouped = (arm: Arm) => trials.filter((v) => v.arm === arm);
  return (['T', 'R', 'X', 'V'] as const).map((arm) => {
    const rows = grouped(arm);
    const pairs = rows
      .map((t) => [t, grouped('R').find((r) => r.scenario === t.scenario && r.rep === t.rep)] as const)
      .filter(([a, b]) => !!(a.passed && b?.passed && b.usage.usd));
    const costs = grouped('R')
      .map((r) => r.usage.usd)
      .filter((n) => n > 0);
    return {
      arm,
      trials: rows.length,
      passed: rows.filter((t) => t.passed).length,
      autonomous: rows.filter((t) => t.autonomous).length,
      medianTokens: rows.length ? median(rows.map((t) => tokens(t.usage))) : null,
      medianUsd: rows.length ? median(rows.map((t) => t.usage.usd)) : null,
      pairs: pairs.length,
      medianSavingsVsR:
        pairs.length && costs.length
          ? median(pairs.map(([a, b]) => 1 - a.usage.usd / b!.usage.usd))
          : null,
    };
  });
}
export async function bench(params: {
  budget: number;
  runs: number;
  destination: string;
  model: string;
  dedicated: boolean;
  only?: string;
  arms?: string;
}) {
  const { budget, runs, model } = params;
  number(budget, 1, 1000);
  number(runs, 1, 10);
  ensure(Number.isInteger(runs));
  const destination = resolve(params.destination);
  ensure(!existsSync(destination), 400, ui('Choose a new results file'));
  const subset = params.only ? scenarios.filter((x) => x.name === params.only) : scenarios;
  ensure(subset.length, 400, ui('Unknown scenario'));
  const arms: Arm[] = (['T', 'R', 'X', 'V'] as const).filter(
    (a) => !params.arms || params.arms.includes(a),
  );
  ensure(arms.length, 400, ui('Choose at least one benchmark arm from T R X V'));
  const tmp = mkdtempSync(join(tmpdir(), 'relais-bench-'));
  process.env.RELAIS_HOME = join(tmp, 'state');
  process.env.RELAIS_PROFILE = 'local';
  process.env.RELAIS_DEVICE = 'Bench';
  const { Client } = await import('./client.js');
  const { LocalStore } = await import('./store.js');
  const { serve } = await import('../core/api.js');
  const { defaults, bind, recipePath, write, home } = await import('./config.js');
  ensure(home === process.env.RELAIS_HOME, 500, ui('Start the benchmark in a new process.'));
  const { git, prepareTree, checkedWork } = await import('./git.js');
  const { execute, sandboxAvailable, check } = await import('./gates.js');
  const { runModel, support } = await import('./model.js');
  const { tool } = await import('./mcp.js');
  const { Runner } = await import('./runner.js');
  ensure(sandboxAvailable(), 409, ui('The benchmark uses Bubblewrap on Linux.'));
  support();
  const rows: Trial[] = [];
  const start = new Date().toISOString();
  write(join(home, 'machine.json'), { dedicated: params.dedicated });
  let total = 0;
  const flush = () =>
    write(destination, {
      version: 1,
      start,
      model,
      budget,
      spent: total,
      results: rows,
      summary: analyze(rows),
    });
  function repo(path: string, s: Scenario) {
    mkdirSync(path, { recursive: true });
    git(path, ['init', '-b', 'main']);
    for (const [file, text] of Object.entries({
      ...s.files,
      'tests/visible.cjs': "const assert=require('node:assert/strict');" + s.visible + '\n',
    })) {
      mkdirSync(dirname(join(path, file)), { recursive: true });
      writeFileSync(join(path, file), text);
    }
    git(path, ['add', '.']);
    git(path, ['-c', 'user.email=bench@localhost', '-c', 'user.name=Bench', 'commit', '-m', 'Fixture']);
  }
  async function trial(arm: Arm, s: Scenario, rep: number) {
    const key = 'trial' + String(rows.length).padStart(3, '0'),
      path = join(tmp, key);
    const user = s.title + '. ' + s.criteria;
    const limit = Math.min(1.25, budget - total - 0.18);
    const r = {
      ...defaults,
      model,
      maxTurns: 22,
      timeoutSeconds: 90,
      check: 'node tests/visible.cjs',
      regression: 'node tests/visible.cjs',
      base: 'main',
      sensitive: ['auth'],
      autoLand: true,
      budget: limit,
    };
    const usage = emptyUsage();
    let ok = false,
      autonomous = false,
      error: string | undefined;
    const db = new LocalStore(':memory:');
    const bootstrap = randomUUID();
    const profile = await (
      await serve(
        new Request('http://127.0.0.1/api/auth/bootstrap', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ account: 'bench', label: 'Synthetic', code: bootstrap }),
        }),
        { db, bootstrap },
      )
    ).json();
    const c = new Client(profile, db);
    try {
      repo(path, s);
      await c.admin('project', { project: key });
      bind(key, path);
      write(recipePath(key), r);
      let guidance = '';
      const signal = AbortSignal.timeout(240000);
      if (arm === 'V') {
        const lead = await runModel({
          session: randomUUID(),
          name: 'Specification',
          role: 'plan',
          cwd: path,
          prompt:
            'Give one implementer a concise design and verification brief in at most 60 words. Do not write code. ' +
            user,
          signal,
          r,
          maxTurns: 5,
          budget: Math.min(limit * 0.4, 0.4),
        });
        addUsage(usage, lead.usage);
        guidance = lead.response.slice(0, 800);
        if (lead.error || !lead.usage.usd)
          throw new Error(ui('Specification failed or cost unavailable. Benchmark stopped.'));
      }
      const t = await c.create({
        project: key,
        title: s.title,
        criteria: s.criteria,
        scope: s.scope,
        proof: 'regression',
        origin: 'bench',
        route: arm === 'V' ? 'delegated' : 'express',
        ...(guidance ? { design: guidance } : {}),
      });
      const started = Date.now();
      let w: import('./git.js').Work;
      if (arm === 'X' || arm === 'V') {
        try {
          const done = await new Runner(c, t, { budget: limit - usage.usd }).run();
          autonomous = done.state === 'delivered';
          ok = autonomous || done.state === 'approval';
          if (!autonomous) error = done.state;
        } catch (e) {
          error = 'runner';
          console.error(ui('Runner interrupted · ') + (e as Error).message.slice(0, 200));
        }
        const latest = (await c.get(t.id)).ticket;
        if (!latest.usage.usd || latest.calls?.partial)
          throw new Error(ui('Cost unavailable. Benchmark stopped.'));
        addUsage(usage, latest.usage);
        w = checkedWork(latest);
      } else {
        w = prepareTree(t, r);
        const result = await runModel({
          session: randomUUID(),
          role: 'worker',
          cwd: w.path,
          name: 'Implementation',
          signal,
          r,
          baseline: arm === 'T',
          prompt:
            user +
            ' Implement the change. The runner verifies the result on exit. Use check only if uncertain. Return only JSON {"summary":"specific result","assumptions":[]}.',
          tools: [
            tool(
              'check',
              'Check the code with the project commands. Report only failures.',
              {},
              [],
              async () => {
                await check(w, t, r, false, signal);
                return ui('Passed');
              },
            ),
          ],
          budget: limit,
        });
        addUsage(usage, result.usage);
        if (!usage.usd) throw new Error(ui('Cost unavailable. Benchmark stopped.'));
        try {
          if (!result.error) await check(w, t, r, true, signal);
          ok = !result.error;
          autonomous = ok;
        } catch {
          error = 'check';
        }
      }
      const visibleUnchanged =
        readFileSync(join(w.path, 'tests/visible.cjs'), 'utf8') ===
        readFileSync(join(path, 'tests/visible.cjs'), 'utf8');
      const outcome = await execute(
        w,
        r,
        "node - <<'RELAIS_HIDDEN'\nconst assert=require('node:assert/strict');" +
          s.hidden +
          '\nRELAIS_HIDDEN',
        'hidden',
        signal,
      );
      ok = ok && visibleUnchanged && outcome.ok;
      usage.seconds =
        (Date.now() - started) / 1000 +
        (arm === 'V' ? usage.seconds - (await c.get(t.id)).ticket.usage.seconds : 0);
      total += usage.usd;
      rows.push({
        arm,
        scenario: s.name,
        rep,
        usage,
        passed: ok,
        autonomous: autonomous && ok,
        ...(error ? { error } : {}),
      });
      flush();
      console.log(
        arm,
        rep,
        s.name,
        ok ? 'OK' : ui('FAILED'),
        tokens(usage),
        'tokens',
        usage.usd.toFixed(4),
        ui('USD · running total'),
        total.toFixed(4),
      );
      ensure(usage.usd <= limit + 0.12, 409, ui('Session limit exceeded. Benchmark stopped.'));
    } finally {
      c.close();
    }
  }
  try {
    flush();
    for (let rep = 1; rep <= runs; rep++)
      for (const [k, s] of subset.entries()) {
        for (let i = 0; i < arms.length; i++) {
          if (total + 0.75 > budget) {
            console.log(ui('Limit reached. No additional sessions started.'));
            return;
          }
          const arm = arms[(i + rep + k - 1) % arms.length]!;
          await trial(arm, s, rep);
        }
      }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    console.table(analyze(rows));
  }
}
