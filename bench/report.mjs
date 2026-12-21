// Compares passes. Reads only what run.mjs wrote; runs nothing.
//
//   node bench/report.mjs <pass folder>… [--json]

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export function load(folder) {
  const files = fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(folder, e.name, 'pass.json')))
    .map((e) => JSON.parse(fs.readFileSync(path.join(folder, e.name, 'pass.json'), 'utf8')));
  if (!files.length) throw new Error(`no pass in ${folder}`);
  return {
    name: path.basename(path.resolve(folder)),
    setup: files[0].setup,
    incidents: files.flatMap((f) => f.incidents),
    // What Claude Code counted and no transcript shows. Unknown as long as one session is open.
    unseen: files.every((f) => f.account && !f.account.open)
      ? files.reduce((s, f) => s + f.account.unseen, 0)
      : undefined,
    // Older passes could charge the first step for the previous pass's context.
    // Only the following steps of this same conversation can have a pause.
    steps: files
      .flatMap((f) => f.steps.map((s, i) => (i ? s : { ...s, usage: { ...s.usage, paused: 0 } })))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

const sum = (list, pick) => list.reduce((s, x) => s + pick(x), 0);
export function summary(pass) {
  const s = pass.steps;
  return {
    name: pass.name,
    side: pass.setup.side,
    steps: s.length,
    passed: s.filter((x) => x.passed).length,
    corrections: sum(s, (x) => x.corrections),
    messages: sum(s, (x) => x.messages.length),
    usd: sum(s, (x) => x.usage.total.usd),
    // Computed: every step after the first preceded by a pause longer than the cache lasts.
    pausedUsd: sum(s, (x) => x.usage.total.usd) + sum(s.slice(1), (x) => x.usage.paused),
    unseen: pass.unseen,
    incidents: pass.incidents.length,
  };
}

export function compare(passes) {
  const cases = new Set(passes.map((p) => p.setup.case));
  if (cases.size > 1) throw new Error('these passes are not of the same case');
  // Only steps every pass has done are compared: a missing step would flatter its side.
  const common = passes[0].steps
    .map((s) => s.id)
    .filter((id) => passes.every((p) => p.steps.some((s) => s.id === id)));
  const cut = passes.map((p) => ({ ...p, steps: p.steps.filter((s) => common.includes(s.id)) }));
  const warnings = [];
  for (const p of passes)
    if (p.steps.length > common.length)
      warnings.push(
        `${p.name}: ${p.steps.length - common.length} step(s) left out, not done by every pass`,
      );
  for (const p of passes)
    if (p.unseen === undefined)
      warnings.push(`${p.name}: not closed, so what its compactions cost is not known`);
    else if (p.steps.length > common.length && p.unseen > 0.005)
      warnings.push(`${p.name}: its compactions are those of every step it did, left out ones included`);
  for (const key of ['model', 'effort', 'claude'])
    if (new Set(passes.map((p) => p.setup[key])).size > 1) warnings.push(`the passes differ by ${key}`);
  for (const side of ['plain', 'relais']) {
    const n = passes.filter((p) => p.setup.side === side).length;
    if (n < 2) warnings.push(`${n} pass(es) for ${side}: two are needed to tell variation from change`);
  }
  if (new Set(passes.filter((p) => p.setup.relais).map((p) => p.setup.relais)).size > 1)
    warnings.push('the relais passes do not share one binary');
  for (const p of passes)
    if (p.incidents.length)
      warnings.push(`${p.name}: ${p.incidents.length} incident(s), read pass.json`);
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
          const notes = [s.corrections && `${s.corrections} corr.`, !s.passed && 'FAILED'].filter(
            Boolean,
          );
          return money(s.usage.total.usd) + (notes.length ? ` · ${notes.join(' · ')}` : '');
        }),
      ]),
    );
  const total = (label, cell) => out.push(row([`**${label}**`, ...totals.map((t) => `**${cell(t)}**`)]));
  total('Total, measured', (t) => money(t.usd));
  total("Compactions, in Claude Code's own account only", (t) =>
    t.unseen === undefined ? '?' : money(t.unseen),
  );
  total('Total with compactions', (t) => (t.unseen === undefined ? '?' : money(t.usd + t.unseen)));
  if (name === 'chain') total('With pauses between steps, computed', (t) => money(t.pausedUsd));
  total('Steps passed', (t) => `${t.passed} of ${t.steps}`);
  total('Corrections', (t) => t.corrections);
  total('Messages typed', (t) => t.messages);
  out.push('', 'Where it was spent, measured:', '');
  out.push(row(['Line', ...passes.map((p) => p.name)]), row(['---', ...passes.map(() => '---:')]));
  for (const line of lines)
    out.push(
      row([line, ...passes.map((p) => money(sum(p.steps, (s) => s.usage.lines[line]?.usd ?? 0)))]),
    );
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
