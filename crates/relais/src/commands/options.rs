use crate::common::*;
use std::collections::BTreeMap;

const SWITCHES:&str="off help json read-only manual findings relais audit background retry auto-land review-all trusted sandbox high low all discover released ready start dedicated accept standard open stdin yes real apply bootstrap force no-run local dry-run auto-start no-auto-start take-offered no-take-offered plan verbose mine journal delegate fresh full chrome global experimental no-experimental no-patch no-deps patch exact debug";
const VALUES:&str="expected-rev max-decisions max-runs max-pressure tidy-after chain parallel questions commit project space name topic criteria scope proof priority depends deps assignee external title route summary base sensitive check regression prepare delivery model effort review-model review-effort instructions ttl agent-ttl subagent-ttl flow review review-lines review-turns generated merge deploy merge-command day-budget not-before approval timeout deploy-timeout turns budget max-chars lead-window worker-window lead-output worker-output mcp plugins tools profile account label port q limit offset state risk order path session save file report choice image sound recommendation audience days runs output only arms choices reason from url branch test-paths assumptions finding design mode agents commit-subject branch-name";

/// Strip global flags before any threads are started. Everything after a
/// literal '--' belongs to Claude or the positional argument list.
pub(crate) fn global(args: &mut Vec<String>, name: &str) -> Result<Option<String>> {
    let mut found = None;
    let key = format!("--{name}");
    let eq = format!("{key}=");
    let mut i = 0;
    while i < args.len() && args[i] != "--" {
        let item = &args[i];
        if item == &key || item.starts_with(&eq) {
            let next = if item == &key {
                args.remove(i);
                ensure!(i < args.len(), "Value required for --{name}");
                args.remove(i)
            } else {
                args.remove(i)[eq.len()..].to_string()
            };
            ensure!(
                found.is_none() && !next.is_empty() && !next.starts_with("--"),
                "Invalid value for --{name}"
            );
            found = Some(next);
        } else {
            i += 1
        }
    }
    Ok(found)
}
pub(crate) fn language(args: &mut Vec<String>) -> Result<()> {
    let err = "Use --lang en, fr or system.";
    if let Some(value) = global(args, "lang").map_err(|_| anyhow!(err))? {
        ensure!(matches!(value.as_str(), "en" | "fr" | "system"), err);
        env::set_var("RELAIS_LANG", value);
    }
    Ok(())
}
#[derive(Default, Clone)]
pub(crate) struct Opts {
    pub args: Vec<String>,
    pub fields: BTreeMap<String, Vec<String>>,
}
impl Opts {
    pub fn parse(args: Vec<String>) -> Result<Self> {
        let mut o = Self::default();
        let mut it = args.into_iter();
        while let Some(arg) = it.next() {
            if arg == "--" {
                o.args.extend(it);
                break;
            }
            let Some(flag) = arg.strip_prefix("--") else {
                o.args.push(arg);
                continue;
            };
            let (key, value) = flag
                .split_once('=')
                .map_or((flag, None), |(k, v)| (k, Some(v.to_owned())));
            let toggle = SWITCHES.split_ascii_whitespace().any(|k| k == key);
            ensure!(
                toggle || VALUES.split_ascii_whitespace().any(|k| k == key),
                "Unknown option --{key}"
            );
            let value = if toggle {
                ensure!(
                    value.is_none(),
                    "{}{key}{}",
                    tr("The --"),
                    tr(" flag takes no value")
                );
                "true".to_owned()
            } else {
                value
                    .or_else(|| it.next())
                    .filter(|v| !v.starts_with("--"))
                    .ok_or_else(|| anyhow!("Value required for --{key}"))?
            };
            o.fields.entry(key.into()).or_default().push(value)
        }
        Ok(o)
    }
    pub fn has(&self, k: &str) -> bool {
        self.fields.contains_key(k)
    }
    pub fn get(&self, k: &str) -> Option<&str> {
        self.fields
            .get(k)
            .and_then(|v| v.last())
            .map(String::as_str)
    }
    pub fn s(&self, k: &str) -> &str {
        self.get(k).unwrap_or_default()
    }
    pub fn set(&mut self, k: &str, v: &str) {
        self.fields.insert(k.into(), vec![v.into()]);
    }
    pub fn arg(&self, n: usize) -> &str {
        self.args.get(n).map_or("", String::as_str)
    }
    pub fn need(&self, n: usize, what: &str) -> Result<&str> {
        let s = self.arg(n);
        ensure!(!s.is_empty(), "{}{}", tr("Required argument · "), tr(what));
        Ok(s)
    }
    pub fn many(&self, k: &str) -> Vec<&str> {
        self.fields
            .get(k)
            .into_iter()
            .flatten()
            .flat_map(|s| s.split(','))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect()
    }
    pub fn list(&self, k: &str) -> V {
        if self.has(k) {
            json!(self.many(k))
        } else {
            V::Null
        }
    }
    pub fn num(&self, k: &str, fallback: f64, lo: f64, hi: f64) -> Result<f64> {
        let v = self
            .get(k)
            .map_or(fallback, |s| s.parse().unwrap_or(f64::NAN));
        ensure!((lo..=hi).contains(&v), "Invalid value for --{k}");
        Ok(v)
    }
    pub fn int(&self, k: &str, fallback: i64, lo: i64, hi: i64) -> Result<i64> {
        let v = self.num(k, fallback as f64, lo as f64, hi as f64)?;
        ensure!(v.fract() == 0., "Invalid value for --{k}");
        Ok(v as i64)
    }
    pub fn validate(&self, cmd: &str) -> Result<()> {
        let x = |k| self.has(k);
        if x("manual") || x("background") {
            check!(
                (matches!(cmd, "go" | "quick" | "ticket" | "answer" | "approve")
                    || (cmd == "review"
                        && x("manual")
                        && x("commit")
                        && x("summary") != x("reason")))
                    && (!matches!(cmd, "answer" | "approve") || x("start"))
                    && !(x("background") && (x("manual") || x("retry"))),
                400,
                "Manual and background modes require a compatible launch command."
            );
        }
        if cmd == "review" && !x("manual") {
            check!(
                !x("commit") && !x("summary") && !x("reason"),
                400,
                "Add --manual to submit a human review."
            )
        }
        if x("dry-run") {
            check!(
                matches!(cmd, "go" | "quick" | "ticket" | "tidy")
                    || (cmd == "store" && self.arg(0) == "deploy"),
                400,
                "Preview unavailable for this command. No job started."
            )
        }
        if x("no-run") {
            check!(
                matches!(cmd, "quick" | "ticket") && !x("start"),
                400,
                "Use --no-run only for new tickets without --start."
            )
        }
        if x("budget") {
            self.num("budget", 0., 0.01, 1000.)?;
        }
        check!(
            !x("start") || matches!(cmd, "ticket" | "quick" | "bundle" | "approve" | "answer"),
            400,
            "This command does not support --start"
        );
        Ok(())
    }
}
