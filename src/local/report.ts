import { ui } from './i18n.js';
import { ensure, number, obj, pick, str } from '../core/foundation.js';
import { emptyUsage } from '../core/types.js';
import { tokens } from './usage.js';
import type { Trial } from './bench.js';

const median = (values: number[]) => {
  const v = values.slice().sort((a, b) => a - b),
    mid = Math.floor(values.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
};
const percent = (value: number | null) => (value === null ? null : Math.round(10000 * value) / 100);
const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
function parse(value: unknown) {
  const source = obj(value),
    seen = new Set<string>();
  ensure(source.version === 1 && Array.isArray(source.results), 400, ui('Unknown benchmark format'));
  const results: Trial[] = source.results.map((raw) => {
    const row = obj(raw);
    const arm = pick(row.arm, ['T', 'R', 'X', 'V'] as const);
    const scenario = str(row.scenario, 90),
      rep = number(row.rep, 1, 1000);
    const key = JSON.stringify([arm, scenario, rep]);
    ensure(Number.isInteger(rep) && !seen.has(key), 400, ui('Invalid or duplicate trial'));
    seen.add(key);
    ensure(
      typeof row.passed === 'boolean' &&
        typeof row.autonomous === 'boolean' &&
        (row.passed || !row.autonomous),
      400,
      ui('Inconsistent verdict'),
    );
    const usage = emptyUsage(),
      data = obj(row.usage);
    for (const k of Object.keys(usage) as (keyof typeof usage)[]) usage[k] = number(data[k], 0, 1e12);
    return { arm, scenario, rep, usage, passed: row.passed, autonomous: row.autonomous };
  });
  const billed = total(results.map((r) => r.usage.usd));
  ensure(Math.abs(number(source.spent, 0, 1e9) - billed) < 1e-6, 400, ui('Inconsistent total cost'));
  return results;
}
export function report(source: unknown) {
  const results = parse(source);
  const reference = results.filter((a) => a.arm === 'R');
  const baseline = new Map(reference.map((row) => [JSON.stringify([row.scenario, row.rep]), row]));
  const scenarios = [...new Set(results.map((t) => t.scenario))];
  const dispersion = scenarios.map((name) => {
    const group = reference.filter((t) => t.scenario === name).map((t) => t.usage.usd);
    if (group.length < 3 || !median(group)) return undefined;
    return median(group.map((v) => Math.abs(v / median(group) - 1)));
  });
  const noise = dispersion.some((v) => v === undefined) ? null : Math.max(...(dispersion as number[]));
  return (['T', 'R', 'X', 'V'] as const).flatMap((arm) => {
    const items = results.filter((t) => t.arm === arm);
    if (!items.length) return [];
    const pairs: { item: Trial; ref: Trial }[] = [];
    for (const item of items) {
      const ref = baseline.get(JSON.stringify([item.scenario, item.rep]));
      if (ref && ref.passed && item.passed) pairs.push({ item, ref });
    }
    const gain = (fn: (t: Trial) => number) => {
      const values = pairs.filter((p) => fn(p.ref) > 0).map((p) => 1 - fn(p.item) / fn(p.ref));
      return values.length === pairs.length && values.length ? median(values) : null;
    };
    const byToken = gain((t) => tokens(t.usage)),
      byTime = gain((t) => t.usage.seconds),
      byCost = gain((t) => t.usage.usd);
    const passed = items.filter((t) => t.passed).length,
      unassisted = items.filter((t) => t.autonomous).length;
    const slowest = scenarios.some((name) => {
      const times = pairs
        .filter((p) => p.ref.scenario === name && p.ref.usage.seconds > 0)
        .map((p) => p.item.usage.seconds / p.ref.usage.seconds);
      return times.length > 0 && median(times) > 1.25;
    });
    const enough =
      pairs.length === items.length &&
      pairs.length === reference.length &&
      scenarios.length >= 3 &&
      noise !== null &&
      byCost !== null &&
      byTime !== null &&
      byToken !== null;
    const verdict =
      arm === 'R'
        ? ui('baseline')
        : passed !== items.length
          ? ui('check failed')
          : !enough
            ? ui('insufficient data')
            : unassisted !== items.length
              ? ui('intervention required')
              : slowest
                ? ui('slowdown')
                : byCost >= Math.max(0.15, 2 * noise) && byToken > 0
                  ? ui('savings in this benchmark')
                  : ui('threshold not met');
    return [
      {
        arm,
        trials: items.length,
        passed,
        autonomous: unassisted,
        pairs: pairs.length,
        medianTokens: median(items.map((x) => tokens(x.usage))),
        medianUsd: Number(median(items.map((x) => x.usage.usd)).toFixed(6)),
        medianSeconds: Number(median(items.map((x) => x.usage.seconds)).toFixed(3)),
        tokenGainPct: percent(byToken),
        costGainPct: percent(byCost),
        timeGainPct: percent(byTime),
        noisePct: percent(noise),
        verdict,
      },
    ];
  });
}
