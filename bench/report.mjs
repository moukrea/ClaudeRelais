// Compares passes. Reads only what run.mjs wrote; runs nothing.
//
//   node bench/report.mjs <pass folder>… [--json]

import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { plan } from './lib/cases.mjs';

const sum = (list, pick) => list.reduce((s, x) => s + pick(x), 0);
const OPEN = 'not closed, so its suggested replies and compactions are missing from the total';

function closing(file) {
  const { account, steps } = file;
  if (!account || account.open) return OPEN;
  // Archived folders may include the closing totals of previous passes or
  // abandoned attempts. Their closing difference cannot be assigned by step.
  const recorded = sum(steps, (s) => s.usage.total.usd);
  const difference = account.usd - account.unseen - recorded;
  if (!Number.isFinite(difference) || Math.abs(difference) > 1e-7)
    return 'closing account does not match the completed steps, check the original session transcripts';
}

export function load(folder) {
  const files = fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(folder, e.name, 'pass.json')))
    .map((e) => JSON.parse(fs.readFileSync(path.join(folder, e.name, 'pass.json'), 'utf8')));
  if (!files.length) throw new Error(`no pass in ${folder}`);
  const setup = files[0].setup;
  if (!files.every((f) => isDeepStrictEqual(f.setup, setup)))
    throw new Error(`different setups in ${folder}`);
  if (setup.case !== 'scoped' && files.length !== 1)
    throw new Error(`expected one conversation in ${folder}`);
  // Only a later step of the same conversation can have a pause. Old archives
  // could charge the first step for the previous pass's context.
  const steps = files.flatMap((f) =>
    f.steps.map((s, i) => (i ? s : { ...s, usage: { ...s.usage, paused: 0 } })),
  );
  // The workspace alternates between subjects. Sorting would undo those switches.
  if (setup.case === 'scoped') steps.sort((a, b) => a.id.localeCompare(b.id));
  const issue = files.map(closing).find(Boolean);
  return {
    name: path.basename(path.resolve(folder)),
    setup,
    sessions: files.map((f) => f.session).filter(Boolean),
    incidents: files.flatMap((f) => f.incidents),
    issue,
    unseen: issue ? undefined : sum(files, (f) => f.account.unseen),
    steps,
  };
}

// Adds up counts by name. Undefined when no step holds any: older passes did not record them.
function tally(list) {
  const known = list.filter(Boolean);
  if (!known.length) return undefined;
  const all = {};
  for (const counts of known)
    for (const [name, n] of Object.entries(counts)) all[name] = (all[name] ?? 0) + n;
  return all;
}
const count = (counts) => counts && sum(Object.values(counts), (n) => n);

// What the cases of real use add to the totals.
function habits(steps) {
  const usage = steps.map((s) => s.usage);
  const woken = (pick) =>
    tally(
      usage.map(
        (u) => u.woken && Object.fromEntries(Object.entries(u.woken).map(([k, v]) => [k, v[pick]])),
      ),
    );
  const turns = steps.flatMap((s) => s.turns ?? []);
  const pushes = steps.filter((s) => s.push?.moved.length);
  return {
    compactions: count(tally(usage.map((u) => u.compactions))),
    unasked: woken('requests'),
    unaskedUsd: count(woken('usd')),
    insisted: sum(steps, (s) => s.messages.filter((m) => m.kind === 'fallback').length),
    unmet: turns.length
      ? turns.filter((turn) => turn.expects !== 'either' && turn.changed !== (turn.expects === 'change'))
          .length
      : undefined,
    pushes: steps.some((s) => s.push)
      ? pushes.map((s) => `${s.id.split('/').at(-1)}${s.push.complete ? '' : ' (in part)'}`)
      : undefined,
    away: sum(steps, (s) => (s.pause ?? 0) + (s.left ?? 0)) / 60000,
    models: usage.some((u) => u.models)
      ? tally(
          usage.flatMap((u) =>
            Object.entries(u.models ?? {}).map(([line, ran]) =>
              Object.fromEntries(Object.entries(ran).map(([key, n]) => [`${line} · ${key}`, n])),
            ),
          ),
        )
      : undefined,
  };
}

export function summary(pass) {
  const s = pass.steps;
  const usd = sum(s, (x) => x.usage.total.usd);
  const approvals = (x) => x.messages.filter((m) => m.kind === 'approval').length;
  const separated = s.every((x) => !approvals(x) || x.usage.lines.approval);
  return {
    name: pass.name,
    side: pass.setup.side,
    steps: s.length,
    passed: s.filter((x) => x.passed).length,
    corrections: sum(s, (x) => x.corrections),
    messages: sum(s, (x) => x.messages.length),
    requests: s.every((x) => Number.isInteger(x.usage.total.requests))
      ? sum(s, (x) => x.usage.total.requests)
      : undefined,
    approvalMessages: sum(s, approvals),
    approvalUsd: separated ? sum(s, (x) => x.usage.lines.approval?.usd ?? 0) : undefined,
    usd,
    closedUsd: pass.unseen === undefined ? undefined : usd + pass.unseen,
    // Computed: every step after the first preceded by a pause longer than the cache lasts.
    pausedUsd: usd + (pass.setup.case === 'scoped' ? 0 : sum(s.slice(1), (x) => x.usage.paused)),
    unseen: pass.unseen,
    incidents: pass.incidents.length,
    ...habits(s),
  };
}

export function compare(passes) {
  if (!passes.length) throw new Error('no passes to compare');
  const sessions = passes.flatMap((p) => p.sessions ?? []);
  if (new Set(sessions).size !== sessions.length)
    throw new Error('the same pass was supplied more than once');
  // Archived pairs often repeat the same two folder names.
  const names = new Map();
  passes = passes.map((p) => {
    if (passes.filter((other) => other.name === p.name).length === 1) return p;
    const n = (names.get(p.name) ?? 0) + 1;
    names.set(p.name, n);
    return { ...p, name: p.name + ' #' + n };
  });
  const cases = new Set(passes.map((p) => p.setup.case));
  if (cases.size > 1) throw new Error('these passes are not of the same case');
  for (const p of passes) {
    if (new Set(p.steps.map((x) => x.id)).size !== p.steps.length)
      throw new Error(`${p.name}: duplicate step`);
  }
  // Only steps every pass has done are compared: a missing step would flatter its side.
  const common = passes[0].steps
    .map((s) => s.id)
    .filter((id) => passes.every((p) => p.steps.some((s) => s.id === id)));
  if (!common.length) throw new Error('no completed step in common');
  const cut = passes.map((p) => {
    const steps = p.steps.filter((s) => common.includes(s.id));
    if (p.setup.case !== 'scoped' && steps.some((s, i) => s.id !== common[i] || p.steps[i].id !== s.id))
      throw new Error(`${p.name}: the conversations do not follow the same order`);
    // The closing account covers the whole conversation. Its difference cannot
    // be attributed to an arbitrary subset of steps.
    const unseen = steps.length === p.steps.length ? p.unseen : undefined;
    return { ...p, steps, unseen };
  });
  const warnings = [];
  const scenario = passes[0].setup.case;
  const expected = plan(scenario).flatMap(([, list]) => list.map((s) => s.id));
  if (common.length !== expected.length)
    warnings.push(`only ${common.length} of ${expected.length} steps compared for ${scenario}`);
  // Two runs can share the same omission or the same wrong sequence.
  const matches = (id, name) => id === name || id === name?.split('/').at(-1);
  if (
    common.some((id, i) =>
      scenario === 'scoped' ? !expected.some((name) => matches(id, name)) : !matches(id, expected[i]),
    )
  )
    warnings.push(`the common sequence differs from the current ${scenario} protocol`);
  for (const p of cut) {
    const failed = p.steps.filter((s) => !s.passed).map((s) => s.id);
    if (failed.length) warnings.push(`${p.name}: failed steps · ${failed.join(', ')}`);
  }
  for (const p of passes)
    if (p.steps.length > common.length)
      warnings.push(
        `${p.name}: ${p.steps.length - common.length} step(s) left out, not done by every pass`,
      );
  for (const p of passes)
    if (p.unseen === undefined) warnings.push(`${p.name}: ${p.issue ?? OPEN}`);
    else if (p.steps.length > common.length)
      warnings.push(`${p.name}: closing total omitted because it includes steps left out`);
  // What a pass does not say, it left as the published ones have it.
  const usual = { extensions: 'own', memory: 'own', approval: 'reviewed', config: 'own' };
  for (const key of [
    ...['model', 'effort', 'claude', 'settings'],
    ...['config', 'extensions', 'memory', 'approval', 'window', 'pause'],
  ])
    if (new Set(passes.map((p) => JSON.stringify(p.setup[key] ?? usual[key]))).size > 1)
      warnings.push(`the passes differ by ${key}`);
  for (const side of ['plain', 'relais']) {
    const n = passes.filter((p) => p.setup.side === side).length;
    if (n < 2) warnings.push(`${n} pass(es) for ${side}: two are needed to tell variation from change`);
  }
  if (new Set(passes.filter((p) => p.setup.relais).map((p) => p.setup.relais)).size > 1)
    warnings.push('the relais passes do not share one binary');
  // Relais starts without them in any case, so an equal setup is not an equal context.
  const loads = (p) => p.setup.side === 'plain' && (p.setup.extensions ?? usual.extensions) === 'own';
  if (passes.some(loads) && passes.some((p) => p.setup.side === 'relais'))
    warnings.push("only the plain passes could load the person's plugins: use --extensions none");
  for (const p of passes) {
    if (p.incidents.length)
      warnings.push(`${p.name}: ${p.incidents.length} incident(s), read pass.json`);
    if (p.steps.some((s) => s.usage.torn))
      warnings.push(`${p.name}: unreadable transcript lines, check the request counts`);
    if (p.steps.some((s) => s.usage.moves))
      warnings.push(`${p.name}: Claude Code changed account and wrote its whole context again`);
    if (p.steps.some((s) => s.usage.total.requests === 0))
      warnings.push(`${p.name}: at least one step has no recorded request`);
    if (summary(p).approvalUsd === undefined)
      warnings.push(`${p.name}: approval cost is included but cannot be separated`);
  }
  return { case: [...cases][0], steps: common, passes: cut, totals: cut.map(summary), warnings };
}

const money = (n) => `$${n.toFixed(2)}`;
export function render({ case: name, steps, passes, totals, warnings }) {
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const lines = [...new Set(passes.flatMap((p) => p.steps.flatMap((s) => Object.keys(s.usage.lines))))];
  const out = [`## ${name}`, ''];
  out.push(
    row(['Step', ...passes.map((p) => `${p.name} (${p.setup.side})`)]),
    row(['---', ...passes.map(() => '---:')]),
  );
  for (const id of steps)
    out.push(
      row([
        id,
        ...passes.map((p) => {
          const s = p.steps.find((x) => x.id === id);
          const notes = [
            s.corrections && `${s.corrections} corr.`,
            !s.passed && 'FAILED',
            s.push?.asked && !s.push.complete && 'NOT PUSHED',
          ].filter(Boolean);
          return money(s.usage.total.usd) + (notes.length ? ` · ${notes.join(' · ')}` : '');
        }),
      ]),
    );
  const total = (label, cell) => out.push(row([`**${label}**`, ...totals.map((t) => `**${cell(t)}**`)]));
  total('Total, measured', (t) => money(t.usd));
  total('Closing difference: suggested replies, compactions', (t) =>
    t.unseen === undefined ? '?' : money(t.unseen),
  );
  total('Total at close', (t) => (t.closedUsd === undefined ? '?' : money(t.closedUsd)));
  if (name !== 'scoped') total('With pauses between steps, computed', (t) => money(t.pausedUsd));
  total('Steps passed', (t) => `${t.passed} of ${t.steps}`);
  total('Corrections', (t) => t.corrections);
  total('Messages typed', (t) => t.messages);
  total('Of which approvals', (t) => t.approvalMessages);
  total('Requests across all roles', (t) => t.requests ?? '?');
  // Only what at least one of these passes has something to say about.
  const extra = (label, has, cell) => totals.some(has) && total(label, (t) => (has(t) ? cell(t) : '?'));
  const known = (key) => (t) => t[key] !== undefined;
  extra('Compactions', known('compactions'), (t) => t.compactions);
  extra('Requests of turns nobody typed for', known('unasked'), (t) =>
    [
      `${count(t.unasked)} · ${money(t.unaskedUsd)}`,
      ...Object.entries(t.unasked).map(([cause, n]) => `${cause} ${n}`),
    ].join(' · '),
  );
  if (totals.some((t) => t.insisted)) total('Asked twice for the same change', (t) => t.insisted);
  extra('Messages with another outcome than expected', known('unmet'), (t) => t.unmet);
  extra('Steps with a push', known('pushes'), (t) => t.pushes.join(', ') || 'none');
  if (totals.some((t) => t.away)) total('Minutes away, really waited for', (t) => Math.round(t.away));
  out.push('', 'Where it was spent, measured:', '');
  out.push(row(['Line', ...passes.map((p) => p.name)]), row(['---', ...passes.map(() => '---:')]));
  for (const line of lines)
    out.push(
      row([
        line,
        ...passes.map((p, i) =>
          line === 'approval' && totals[i].approvalUsd === undefined
            ? '?'
            : money(sum(p.steps, (s) => s.usage.lines[line]?.usd ?? 0)),
        ),
      ]),
    );
  const ran = [...new Set(totals.flatMap((t) => Object.keys(t.models ?? {})))].sort();
  if (ran.length) {
    out.push('', 'Which model and effort answered, in requests:', '');
    out.push(row(['Line', ...passes.map((p) => p.name)]), row(['---', ...passes.map(() => '---:')]));
    for (const key of ran) out.push(row([key, ...totals.map((t) => t.models?.[key] ?? 0)]));
  }
  if (warnings.length) out.push('', 'Read with care:', '', ...warnings.map((w) => `- ${w}`));
  return out.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { json: { type: 'boolean' } },
  });
  if (!positionals.length) {
    console.error('Usage: node bench/report.mjs <pass folder>… [--json]');
    process.exit(2);
  }
  const result = compare(positionals.map(load));
  console.log(values.json ? JSON.stringify({ ...result, passes: undefined }, null, 2) : render(result));
}
