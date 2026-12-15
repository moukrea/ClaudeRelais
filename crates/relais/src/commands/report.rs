//! Compare only matched scenario/repetition pairs that passed both checks.
//! Missing baselines, noisy runs and slower scenarios remain visible.
use crate::common::*;
use std::collections::{BTreeMap, BTreeSet};

pub(super) const ARMS: [&str; 4] = ["T", "R", "X", "V"];
fn median(numbers: impl Iterator<Item = f64>) -> Option<f64> {
    let mut list = numbers.collect::<Vec<_>>();
    list.sort_by(f64::total_cmp);
    if list.is_empty() {
        return None;
    }
    let n = list.len() / 2;
    Some(if list.len() % 2 == 1 {
        list[n]
    } else {
        (list[n - 1] + list[n]) / 2.
    })
}
fn percentage(f: Option<f64>) -> Option<f64> {
    f.map(|n| (n * 10000.).round() / 100.)
}
fn parse(source: &V) -> Result<&[V]> {
    check!(
        source["version"] == 1 && source["results"].is_array(),
        400,
        "Unknown benchmark format"
    );
    let mut seen = BTreeSet::new();
    let mut spent = 0.;
    let results = source["results"].list();
    for row in results {
        let arm = choice(row.s("arm"), &ARMS)?;
        let scenario = field(&row["scenario"], 90, 1)?;
        let rep = integer(&row["rep"], 1, 1000)?;
        check!(
            seen.insert((arm, scenario, rep)),
            400,
            "Invalid or duplicate trial"
        );
        check!(
            row["passed"].is_boolean()
                && row["autonomous"].is_boolean()
                && (row.b("passed") || !row.b("autonomous")),
            400,
            "Inconsistent verdict"
        );
        for key in empty_usage().as_object().unwrap().keys() {
            let v = &row["usage"][key];
            if matches!(key.as_str(), "seconds" | "usd") {
                number(v, 0., 1e12)?;
            } else {
                integer(v, 0, 1_000_000_000_000)?;
            }
        }
        spent += row["usage"].n("usd")
    }
    check!(
        (number(&source["spent"], 0., 1e9)? - spent).abs() < 0.000001,
        400,
        "Inconsistent total cost"
    );
    Ok(results)
}
pub(super) fn analyze(source: &V) -> Result<V> {
    let results = parse(source)?;
    let scenarios = results
        .iter()
        .map(|t| t.s("scenario"))
        .collect::<BTreeSet<_>>();
    let reference = results
        .iter()
        .filter(|t| t["arm"] == "R")
        .map(|t| ((t.s("scenario"), t.i("rep")), t))
        .collect::<BTreeMap<_, _>>();
    let noise = scenarios
        .iter()
        .map(|name| {
            let group = reference
                .values()
                .filter(|r| r["scenario"] == *name)
                .map(|r| r["usage"].n("usd"))
                .collect::<Vec<_>>();
            let middle = median(group.iter().copied())?;
            if middle <= 0. || group.len() < 3 {
                return None;
            }
            median(group.iter().map(|n| (n / middle - 1.).abs()))
        })
        .collect::<Option<Vec<_>>>()
        .and_then(|values| values.into_iter().max_by(f64::total_cmp));
    let mut out = vec![];
    for arm in ARMS {
        let items = results
            .iter()
            .filter(|t| t["arm"] == arm)
            .collect::<Vec<_>>();
        let n = items.len();
        if n == 0 {
            continue;
        }
        let pairs = items
            .iter()
            .filter_map(|row| {
                let other = reference.get(&(row.s("scenario"), row.i("rep")))?;
                (other.b("passed") && row.b("passed")).then_some((*row, *other))
            })
            .collect::<Vec<_>>();
        let gain = |metric: fn(&V) -> f64| {
            if pairs.iter().any(|(_, b)| metric(&b["usage"]) <= 0.) {
                return None;
            }
            median(
                pairs
                    .iter()
                    .map(|(a, b)| 1. - metric(&a["usage"]) / metric(&b["usage"])),
            )
        };
        let by_tokens = gain(|u| tokens(u) as f64);
        let by_time = gain(|u| u.n("seconds"));
        let by_usd = gain(|u| u.n("usd"));
        let passed = items.iter().filter(|r| r.b("passed")).count();
        let alone = items.iter().filter(|r| r.b("autonomous")).count();
        let slow = scenarios.iter().any(|name| {
            median(
                pairs
                    .iter()
                    .filter(|(_, r)| r["scenario"] == *name && r["usage"].n("seconds") > 0.)
                    .map(|(a, b)| a["usage"].n("seconds") / b["usage"].n("seconds")),
            )
            .is_some_and(|x| x > 1.25)
        });
        let enough = pairs.len() == n
            && pairs.len() == reference.len()
            && scenarios.len() >= 3
            && noise.is_some()
            && by_usd.is_some()
            && by_time.is_some()
            && by_tokens.is_some();
        let verdict = if arm == "R" {
            "baseline"
        } else if passed < n {
            "check failed"
        } else if !enough {
            "insufficient data"
        } else if alone < n {
            "intervention required"
        } else if slow {
            "slowdown"
        } else if by_usd.unwrap_or_default() >= (2. * noise.unwrap_or_default()).max(0.15)
            && by_tokens.unwrap_or_default() > 0.
        {
            "savings in this benchmark"
        } else {
            "threshold not met"
        };
        let rounded = |k: &str, d: f64| {
            median(items.iter().map(|t| t["usage"].n(k))).map(|x| (x * d).round() / d)
        };
        out.push(json!({"arm":arm,"trials":n,"passed":passed,"autonomous":alone,"pairs":pairs.len(),
            "medianTokens":median(items.iter().map(|r|tokens(&r["usage"]) as f64)),"medianUsd":rounded("usd",1e6),"medianSeconds":rounded("seconds",1e3),
            "tokenGainPct":percentage(by_tokens),"costGainPct":percentage(by_usd),"timeGainPct":percentage(by_time),"noisePct":percentage(noise),"verdict":tr(verdict)}));
    }
    Ok(V::Array(out))
}
