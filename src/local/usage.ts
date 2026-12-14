import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { emptyUsage, type Usage } from '../core/types.js';
import { addUsage } from '../core/lifecycle.js';
const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
export const tokens = (u: Usage) => u.input + u.output + u.read + u.write5 + u.write60;
export function counts(raw: unknown): Usage {
  const v = (raw ?? {}) as Record<string, unknown>,
    cache = v.cache_creation as Record<string, number> | undefined;
  const write60 = n(cache?.ephemeral_1h_input_tokens);
  const write5 = Math.max(
    n(cache?.ephemeral_5m_input_tokens),
    n(v.cache_creation_input_tokens) - write60,
  );
  const input = n(v.input_tokens),
    read = n(v.cache_read_input_tokens),
    output = n(v.output_tokens);
  return {
    ...emptyUsage(),
    requests: 1,
    write5,
    write60,
    input,
    output,
    read,
    peak: write5 + write60 + input + read + output,
  };
}
export const claudeDir = () =>
  resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
function jsonls(path: string, deep = true): string[] {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return path.endsWith('.jsonl') ? [path] : [];
  const all: string[] = [];
  for (const f of readdirSync(path, { withFileTypes: true })) {
    const p = join(path, f.name);
    if (f.isFile() && f.name.endsWith('.jsonl')) all.push(p);
    else if (deep && f.isDirectory()) all.push(...jsonls(p));
  }
  return all;
}
export function transcript(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id) || !existsSync(claudeDir())) return;
  for (const d of readdirSync(claudeDir())) {
    const path = join(claudeDir(), d, id + '.jsonl');
    if (existsSync(path)) return path;
  }
}
function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = values.sort((a, b) => a - b),
    mid = Math.floor(values.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
type Stats = {
  usage: Usage;
  contexts: number;
  gaps: number;
  longGaps: number;
  growth: number[];
  cold: number;
  first: number[];
};
function stats(): Stats {
  return { usage: emptyUsage(), contexts: 0, gaps: 0, longGaps: 0, growth: [], cold: 0, first: [] };
}
type Sample = { u: Usage; ts: number; model: string };
function analyze(s: Stats, series: Sample[]) {
  if (!series.length) return;
  s.contexts++;
  s.first.push(series[0]!.u.peak);
  let previous: Sample | undefined;
  for (const x of series) {
    addUsage(s.usage, x.u);
    if (previous) {
      s.gaps++;
      if (x.ts - previous.ts > 300000) s.longGaps++;
      if (x.ts - previous.ts > 3600000) s.cold++;
      const delta = x.u.peak - previous.u.peak;
      if (delta >= 0) s.growth.push(delta);
    }
    previous = x;
  }
}
function report(s: Stats) {
  const longPercent = s.gaps ? (100 * s.longGaps) / s.gaps : 0;
  return {
    usage: s.usage,
    totalTokens: tokens(s.usage),
    contexts: s.contexts,
    medianInitial: median(s.first),
    medianGrowth: median(s.growth),
    gaps: s.gaps,
    gapsOver5m: s.longGaps,
    gapsOver1h: s.cold,
    suggestedTTL:
      s.gaps < 30 ? 'insufficient' : longPercent > 3 ? '1h' : longPercent < 2 ? '5m' : 'measure',
  };
}
export async function profile(path: string, since = 0) {
  const total = stats(),
    main = stats(),
    subs = stats(),
    seen = new Set<string>(),
    models = new Map<string, Usage>();
  const files = jsonls(path);
  if (path.endsWith('.jsonl')) files.push(...jsonls(join(path.slice(0, -6), 'subagents')));
  let ignored = 0,
    duplicates = 0,
    latest = 0;
  for (const file of files) {
    if (statSync(file).mtimeMs < since) continue;
    const samples = new Map<string, Sample>();
    for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      if (!line.includes('"assistant"') || !line.includes('"usage"')) continue;
      try {
        const o = JSON.parse(line);
        if (o.type !== 'assistant' || !o.message?.usage || o.message.model === '<synthetic>') continue;
        const ts = Date.parse(o.timestamp);
        if (!Number.isFinite(ts) || ts < since) continue;
        const key = o.requestId || o.message.id || o.uuid;
        if (typeof key !== 'string') {
          ignored++;
          continue;
        }
        if (seen.has(key)) {
          duplicates++;
          continue;
        }
        const u = counts(o.message.usage);
        if (!tokens(u)) continue;
        if (samples.has(key)) duplicates++;
        samples.set(key, { u, ts, model: o.message.model ?? 'unknown' });
        latest = Math.max(latest, ts);
      } catch {
        ignored++;
      }
    }
    for (const [k, { u, model }] of samples) {
      seen.add(k);
      const sum = models.get(model) ?? emptyUsage();
      addUsage(sum, u);
      models.set(model, sum);
    }
    const ordered = [...samples.values()].sort((a, b) => a.ts - b.ts);
    analyze(total, ordered);
    analyze(file.includes('/subagents/') ? subs : main, ordered);
  }
  return {
    total: report(total),
    main: report(main),
    subagents: report(subs),
    models: Object.fromEntries(models),
    duplicates,
    ignored,
    latest,
  };
}
