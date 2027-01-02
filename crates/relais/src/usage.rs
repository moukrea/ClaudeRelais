use crate::config::State;
use crate::{common::*, store::Query};
use std::collections::{BTreeMap, BTreeSet};
pub(crate) fn claude_root() -> Result<PathBuf> {
    if let Some(dir) = env::var_os("CLAUDE_CONFIG_DIR").filter(|s| !s.is_empty()) {
        absolute(dir)
    } else {
        Ok(env_home()?.join(".claude"))
    }
}
pub(crate) fn projects() -> Result<PathBuf> {
    Ok(claude_root()?.join("projects"))
}
/// Whether a person has told Claude Code to trust a repository, when its own
/// file says. It asks before anything else, once for the main folder of each,
/// and documents where it keeps the answer.
pub(crate) fn trusted(repo: &Path) -> Option<bool> {
    let root = claude_root().ok()?;
    let named = env::var_os("CLAUDE_CONFIG_DIR").is_some_and(|s| !s.is_empty());
    let file = if named {
        root.join(".claude.json")
    } else {
        root.with_file_name(".claude.json")
    };
    let known = read_json(file, V::Null).ok()?;
    let known = known["projects"].as_object()?;
    let common = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    let common = PathBuf::from(crate::git::git(repo, &common).ok()?);
    // A submodule keeps its data elsewhere, and is a main folder itself.
    let main = common.parent().filter(|_| common.ends_with(".git"));
    let own = known.get(main.unwrap_or(repo).to_str()?);
    Some(own.is_some_and(|p| p.b("hasTrustDialogAccepted")))
}
pub(crate) fn transcript(id: &str) -> Option<PathBuf> {
    if uuid(id).is_err() {
        return None;
    }
    let path = projects().ok()?;
    files(&path)
        .ok()?
        .into_iter()
        .filter(|d| !d.is_symlink())
        .map(|d| d.join(format!("{id}.jsonl")))
        .find(|p| p.is_file() && !p.is_symlink())
}
/// The end of a transcript, the last row first.
fn recent(path: &Path) -> Option<String> {
    tail(path, 4 << 20)
}
fn tail(path: &Path, bytes: u64) -> Option<String> {
    use std::io::{Seek, SeekFrom};
    let mut file = fs::File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(size.saturating_sub(bytes)))
        .ok()?;
    let mut text = vec![];
    file.read_to_end(&mut text).ok()?;
    Some(String::from_utf8_lossy(&text).into_owned())
}
/// The last request of a session, or the summary made since. Those of its
/// subagents do not count.
fn latest(text: &str, summed: bool) -> Option<V> {
    text.lines()
        .rev()
        .filter(|line| line.contains("\"assistant\"") || line.contains("\"compact_boundary\""))
        .filter_map(|line| serde_json::from_str::<V>(line).ok())
        .filter(|row| !row.b("isSidechain"))
        .find(|row| {
            if row["type"] == "system" {
                return summed && row["subtype"] == "compact_boundary";
            }
            row["type"] == "assistant"
                && row["message"].has("usage")
                && row["message"]["model"] != "<synthetic>"
        })
}
/// The last two messages of a session: the one that comes now may already be
/// there.
fn ending(path: &Path) -> Vec<V> {
    let text = recent(path).unwrap_or_default();
    text.lines()
        .rev()
        .filter(|line| line.contains("\"user\"") || line.contains("\"assistant\""))
        .filter_map(|line| serde_json::from_str::<V>(line).ok())
        .filter(|row| matches!(row.s("type"), "user" | "assistant") && !row.b("isSidechain"))
        .take(2)
        .collect()
}
/// Whether the person cut the last turn of a session short. They may have when
/// nothing tells.
pub(crate) fn interrupted(path: &Path) -> bool {
    let last = ending(path);
    let cut = |row: &V| {
        let said = row["message"]["content"].to_string();
        said.contains("[Request interrupted by user")
    };
    last.is_empty() || last.iter().any(cut)
}
/// Whether an error of the service ended the last turn: no Stop hook follows.
pub(crate) fn failed(path: &Path) -> bool {
    ending(path).iter().any(|row| row.b("isApiErrorMessage"))
}
/// Whether the message that comes now was typed a while before the end of a reply:
/// Claude Code held it until then, and notes what it holds. It came after the one
/// before it, and nobody typed a notice.
pub(crate) fn held(path: &Path, before: i64, end: i64) -> bool {
    let text = recent(path).unwrap_or_default();
    let mut waiting: Vec<(i64, bool)> = vec![];
    let rows = text
        .lines()
        .filter(|line| line.contains("\"queue-operation\""));
    for row in rows.filter_map(|line| serde_json::from_str::<V>(line).ok()) {
        let at = timestamp(&row).unwrap_or_default();
        let notice = row.s("content").starts_with("<task-notification>");
        match row.s("operation") {
            "enqueue" => waiting.push((at, notice)),
            "remove" => {
                if let Some(n) = waiting.iter().position(|one| one.1 == notice) {
                    waiting.remove(n);
                }
            }
            // The last one to leave is the message itself.
            "dequeue" if now() - at > 3000 && !waiting.is_empty() => {
                waiting.remove(0);
            }
            "popAll" => waiting.clear(),
            _ => {}
        }
    }
    let typed = waiting.iter().filter(|one| !one.1).map(|one| one.0).max();
    typed.is_some_and(|at| at > before && at < end - 2000)
}
/// How much of its context a session would write again: the peak also counts
/// what a summary has since replaced.
pub(crate) fn size(path: &Path) -> Option<i64> {
    let row = latest(&recent(path)?, true)?;
    // Nothing was sent since the summary took the place of the rest.
    let held = if row["type"] == "system" {
        row["compactMetadata"].i("postTokens")
    } else {
        tokens(&counts(&row["message"]["usage"]))
    };
    Some(held).filter(|n| *n > 0)
}
/// When the last request of a conversation was sent. 0 once a summary has
/// taken its place: nothing of it is read again.
pub(crate) fn asked(path: &Path) -> Option<i64> {
    let row = latest(&recent(path)?, true)?;
    if row["type"] == "system" {
        return Some(0);
    }
    timestamp(&row)
}
/// Whether the last subagents of a folder waited so often for more than five
/// minutes, on a build or on other agents, that an hour of cache would have
/// cost them less.
pub(crate) fn subagents_wait(folder: &Path) -> bool {
    let name = re!("[^A-Za-z0-9]")
        .replace_all(&folder.to_string_lossy(), "-")
        .into_owned();
    let Ok(root) = projects() else { return false };
    // Claude Code can remove an old session meanwhile.
    let mut last = files(root.join(name))
        .unwrap_or_default()
        .iter()
        .flat_map(|session| walkdir::WalkDir::new(session.join("subagents")))
        .filter_map(std::result::Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|x| x == "jsonl"))
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.into_path())))
        .collect::<Vec<_>>();
    last.sort_unstable();
    let last = &last[last.len().saturating_sub(24)..];
    // A person waits for this: twelve megabytes in all chose as well as eight
    // times more on weeks of real work.
    let share = (12 << 20) / last.len().max(3) as u64;
    let mut all = Stats::new();
    for (_, path) in last {
        let text = tail(path, share).unwrap_or_default();
        let rows = text
            .lines()
            .filter(|line| line.contains("\"assistant\"") && line.contains("\"usage\""))
            .filter_map(|line| serde_json::from_str::<V>(line).ok())
            .filter_map(|row| {
                let (key, u) = sample(&row)?;
                Some((key.to_owned(), (timestamp(&row)?, u, String::new())))
            })
            .collect::<BTreeMap<_, _>>();
        let mut series = rows.into_values().collect::<Vec<_>>();
        series.sort_by_key(|s| s.0);
        all.add(&series)
    }
    all.cheaper() == "1h"
}
/// The model and effort of the last request of a conversation, as the person
/// asked for them.
pub(crate) fn choice(path: &Path) -> Option<V> {
    let row = latest(&recent(path)?, false)?;
    let model = [row.s("requestedModel"), row["message"].s("model")]
        .into_iter()
        .find(|m| re!(r"^[A-Za-z0-9][A-Za-z0-9._:/@\[\]-]{0,127}$").is_match(m));
    let effort = Some(row.s("effort")).filter(|e| EFFORTS.contains(e));
    Some(json!({"model":model,"effort":effort}).compact())
}
pub(crate) fn counts(v: &V) -> V {
    let cache = &v["cache_creation"];
    let hour = cache.i("ephemeral_1h_input_tokens").max(0);
    let minutes = cache
        .i("ephemeral_5m_input_tokens")
        .max(v.i("cache_creation_input_tokens").saturating_sub(hour))
        .max(0);
    let mut u=empty_usage().with(json!({"requests":1,"write5":minutes,"write60":hour,"input":v.i("input_tokens").max(0),"read":v.i("cache_read_input_tokens").max(0),"output":v.i("output_tokens").max(0)}));
    u["peak"] = json!(tokens(&u));
    u
}
pub(crate) fn timestamp(row: &V) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(row.s("timestamp"))
        .ok()
        .map(|t| t.timestamp_millis())
}
pub(crate) fn sample(row: &V) -> Option<(&str, V)> {
    let m = &row["message"];
    if row["type"] != "assistant" || m["model"] == "<synthetic>" || !m.has("usage") {
        return None;
    }
    let key = [row.s("requestId"), m.s("id"), row.s("uuid")]
        .into_iter()
        .find(|s| !s.is_empty())?;
    let value = counts(&m["usage"]);
    if tokens(&value) == 0 {
        None
    } else {
        Some((key, value))
    }
}
pub(crate) fn median(values: &[i64]) -> f64 {
    if values.is_empty() {
        return 0.;
    }
    let mut s = values.to_vec();
    s.sort_unstable();
    (s[s.len() / 2] as f64 + s[(s.len() - 1) / 2] as f64) / 2.
}
struct Stats {
    sum: V,
    contexts: i64,
    gaps: i64,
    long: i64,
    cold: i64,
    heavy: i64,
    volume: i64,
    heavy_cold: i64,
    growth: Vec<i64>,
    first: Vec<i64>,
    /// The tokens both cache durations write, and those that five minutes write
    /// again where an hour still reads them.
    fresh: i64,
    again: i64,
}
type Sample = (i64, V, String);
impl Stats {
    fn new() -> Self {
        Self {
            sum: empty_usage(),
            contexts: 0,
            gaps: 0,
            long: 0,
            cold: 0,
            heavy: 0,
            volume: 0,
            heavy_cold: 0,
            growth: vec![],
            first: vec![],
            fresh: 0,
            again: 0,
        }
    }
    fn add(&mut self, series: &[Sample]) {
        if series.is_empty() {
            return;
        }
        self.contexts += 1;
        self.first.push(series[0].1.i("peak"));
        let mut previous: Option<(i64, i64)> = None;
        let mut before: Option<i64> = None;
        for (ts, u, _) in series {
            add_usage(&mut self.sum, u);
            let peak = u.i("peak");
            let written = u.i("write5") + u.i("write60");
            let held = written + u.i("read");
            let wait = previous.map_or(0, |(at, _)| ts - at);
            // Of what comes after a break, an hour only writes what was added,
            // unless a summary took the place of the rest.
            let new = before
                .filter(|n| wait > 300000 && held >= *n)
                .map_or(written, |n| held - n);
            if wait > 3600000 {
                self.fresh += held
            } else {
                self.fresh += new;
                if wait > 300000 {
                    self.again += held - new
                }
            }
            before = Some(held);
            if peak >= 100000 {
                self.heavy += 1;
                self.volume += tokens(u);
                if previous.is_some_and(|(at, _)| ts - at > 3600000) {
                    self.heavy_cold += 1
                }
            }
            if let Some((at, past)) = previous {
                self.gaps += 1;
                if ts - at > 300000 {
                    self.long += 1
                }
                if ts - at > 3600000 {
                    self.cold += 1
                }
                if peak >= past {
                    self.growth.push(peak - past)
                }
            }
            previous = Some((*ts, peak))
        }
    }
    /// The duration that costs less. A token costs 1.25 to write for five
    /// minutes, 2 for an hour, and at most 0.1 to read again. When both are
    /// close, only a trial can tell.
    fn cheaper(&self) -> &'static str {
        let dearer = 0.75 * self.fresh as f64;
        let spared = 1.15 * self.again as f64;
        if self.gaps < 30 {
            "insufficient"
        } else if spared > 1.25 * dearer {
            "1h"
        } else if spared <= dearer {
            "5m"
        } else {
            "measure"
        }
    }
    fn report(self) -> V {
        let cheaper = self.cheaper();
        json!({"usage":self.sum,"totalTokens":tokens(&self.sum),"contexts":self.contexts,"medianInitial":median(&self.first),
            "medianGrowth":median(&self.growth),"gaps":self.gaps,"gapsOver5m":self.long,"gapsOver1h":self.cold,"gapsFrom5mTo1h":self.long-self.cold,
            "requestsFrom100k":self.heavy,"tokensFrom100k":self.volume,"returnsOver1hFrom100k":self.heavy_cold,
            "suggestedTTL":cheaper})
    }
}
/// Audit retains counters and one-way signatures within each context only.
#[derive(Default)]
struct Audit {
    results: BTreeSet<String>,
    kinds: BTreeMap<String, String>,
    signatures: BTreeSet<String>,
    tools: BTreeMap<String, V>,
    total: V,
    contexts: i64,
    active: bool,
}
fn counters() -> V {
    json!({"calls":0,"failed":0,"characters":0,"largest":0,"over8000":0,"repeated":0,"repeatedCharacters":0,"nonText":0})
}
impl Audit {
    fn observe(&mut self, row: &V) {
        for item in row["message"]["content"].list() {
            if row["type"] == "assistant" && item["type"] == "tool_use" && item["id"].is_string() {
                let kind = match item.s("name") {
                    s if s.starts_with("mcp__") => "MCP",
                    "Agent" | "Task" => "Agent",
                    k @ ("Bash" | "Read" | "Glob" | "Grep" | "Edit" | "Write" | "WebSearch"
                    | "WebFetch") => k,
                    "" => tr("Unknown"),
                    _ => tr("Other"),
                };
                self.kinds.insert(item.s("id").into(), kind.into());
            }
            if row["type"] != "user"
                || item["type"] != "tool_result"
                || !item["tool_use_id"].is_string()
            {
                continue;
            }
            let id = item.s("tool_use_id");
            if !self.results.insert(id.to_owned()) {
                continue;
            }
            if !self.active {
                self.contexts += 1
            }
            self.active = true;
            let name = self.kinds.get(id).map_or(tr("Unknown"), String::as_str);
            let parts = item["content"].list();
            let text = item["content"].as_str().map_or_else(
                || {
                    parts
                        .iter()
                        .filter(|p| p["type"] == "text")
                        .filter_map(|p| p["text"].as_str())
                        .collect::<Vec<_>>()
                        .join("\n")
                },
                str::to_owned,
            );
            let len = units(&text) as i64;
            let repeat =
                len >= 1024 && !self.signatures.insert(format!("{name}:{}", digest(&text)));
            let stats = self.tools.entry(name.into()).or_insert_with(counters);
            for s in [&mut self.total, stats] {
                for (key, n) in [
                    ("calls", 1),
                    ("failed", i64::from(item.b("is_error"))),
                    ("characters", len),
                    ("over8000", i64::from(len > 8000)),
                    ("repeated", i64::from(repeat)),
                    ("repeatedCharacters", if repeat { len } else { 0 }),
                    (
                        "nonText",
                        i64::from(parts.iter().any(|p| p.is_object() && p["type"] != "text")),
                    ),
                ] {
                    s[key] = json!(s.i(key) + n)
                }
                s["largest"] = json!(s.i("largest").max(len))
            }
        }
    }
    fn report(self) -> V {
        let mut tools = self
            .tools
            .into_iter()
            .map(|(name, v)| json!({"tool":name}).with(v))
            .collect::<Vec<_>>();
        tools.sort_by_key(|x| std::cmp::Reverse(x.i("characters")));
        let mut tips = vec![];
        if self.total.i("repeated") > 0 {
            tips.push(tr("Long outputs repeated in the same context. Reuse excerpts until their sources change."))
        }
        tips.extend(tools.iter().filter(|t|t.i("over8000")>0).filter_map(|t|Some(tr(match t.s("tool"){
            "Bash"=>"Filter logs at the source. Run ticket checks through project commands and open detailed logs only on failure.",
            "Read"=>"Read only the relevant ranges with offset and limit. For tickets, use --scope src/file.js:80-120.",
            "Grep"=>"Restrict searches to relevant paths and extensions, then read the matching excerpts.",
            "Glob"=>"Try one directory and extension before listing the entire tree.",
            "Agent"=>"Ask scouts for findings, paths, line numbers and short excerpts to verify.",
            "MCP"=>"Reduce response fields and page sizes in MCP tool requests.",
            _=>return None,
        }))).take(2));
        json!({"contexts":self.contexts,"total":self.total,"tools":tools,"tips":tips})
    }
}
pub(crate) fn profile(path: &Path, since: i64, audit: bool) -> Result<V> {
    let mut outputs = audit.then(|| Audit {
        total: counters(),
        ..Default::default()
    });
    let (mut total, mut main, mut sub) = (Stats::new(), Stats::new(), Stats::new());
    let mut seen = BTreeSet::new();
    let mut models = BTreeMap::<String, V>::new();
    let (mut ignored, mut duplicates, mut latest) = (0, 0, 0);
    let mut sources = vec![path.to_owned()];
    if path.extension().is_some_and(|x| x == "jsonl") {
        sources.push(path.with_extension("").join("subagents"))
    }
    for base in sources {
        if !base.exists() {
            continue;
        }
        for entry in walkdir::WalkDir::new(base).sort_by_file_name() {
            let entry = entry?;
            let file = entry.path();
            if !entry.file_type().is_file() || file.extension().is_none_or(|x| x != "jsonl") {
                continue;
            }
            // Nothing new in it. The clock of a file system can lag behind by a
            // few milliseconds: each row then tells its own time.
            if entry
                .metadata()?
                .modified()?
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis()
                < ((since - 1000).max(0) as u128)
            {
                continue;
            }
            if let Some(a) = &mut outputs {
                a.kinds.clear();
                a.signatures.clear();
                a.active = false
            }
            let mut rows = BTreeMap::new();
            for line in BufReader::new(fs::File::open(file)?).lines() {
                let Ok(line) = line else {
                    ignored += 1;
                    continue;
                };
                if !(line.contains("\"assistant\"") && line.contains("\"usage\"")
                    || audit && (line.contains("\"tool_use\"") || line.contains("\"tool_result\"")))
                {
                    continue;
                }
                let Ok(row) = serde_json::from_str::<V>(&line) else {
                    ignored += 1;
                    continue;
                };
                let Some(ts) = timestamp(&row).filter(|x| *x >= since) else {
                    continue;
                };
                if let Some(a) = &mut outputs {
                    a.observe(&row)
                }
                if row["type"] == "assistant"
                    && row["message"].has("usage")
                    && row["message"]["model"] != "<synthetic>"
                    && [&row["requestId"], &row["message"]["id"], &row["uuid"]]
                        .iter()
                        .all(|v| !v.is_string())
                {
                    ignored += 1
                }
                let Some((k, u)) = sample(&row) else { continue };
                if seen.contains(k) {
                    duplicates += 1;
                    continue;
                }
                if rows
                    .insert(
                        k.to_owned(),
                        (
                            ts,
                            u,
                            row["message"]["model"]
                                .as_str()
                                .unwrap_or("unknown")
                                .to_owned(),
                        ),
                    )
                    .is_some()
                {
                    duplicates += 1
                }
                latest = latest.max(ts)
            }
            for (k, (_, u, m)) in &rows {
                seen.insert(k.clone());
                add_usage(models.entry(m.clone()).or_insert_with(empty_usage), u)
            }
            let mut series = rows.into_values().collect::<Vec<_>>();
            series.sort_by_key(|s| s.0);
            total.add(&series);
            if file.components().any(|p| p.as_os_str() == "subagents") {
                sub.add(&series)
            } else {
                main.add(&series)
            }
        }
    }
    Ok(json!({"total":total.report(),"main":main.report(),"subagents":sub.report(),"models":models,"duplicates":duplicates,"ignored":ignored,"latest":latest,"outputs":outputs.map(Audit::report)}).compact())
}
pub(crate) fn record_run(c: &State, id: &str, entry: &V) -> Result<()> {
    append(
        c.root.join("jobs").join(ticket_id(id)?).join("runs.jsonl"),
        entry,
    )
}
/// What the runs of a ticket have cost since a time, on this device.
pub(crate) fn spent(folder: &Path, project: &str, since: i64) -> Result<f64> {
    let file = folder.join("runs.jsonl");
    if !file.is_file() {
        return Ok(0.);
    }
    Ok(BufReader::new(fs::File::open(file)?)
        .lines()
        .map_while(std::result::Result::ok)
        .filter_map(|line| serde_json::from_str::<V>(&line).ok())
        .filter(|run| run["project"] == project && run.i("at") >= since)
        .map(|run| run["usage"].n("usd"))
        .sum())
}
const ROLES: [(&str, &str); 9] = [
    ("lead", "Conversation"),
    ("direct", "Direct"),
    ("full", "With integrations"),
    ("sub", "Conversation subcontexts"),
    ("patch", "Direct patch"),
    ("plan", "Plan"),
    ("worker", "Implementation"),
    ("review", "Review"),
    ("consult", "Consultation"),
];
struct Group {
    sum: V,
    counts: V,
    sessions: BTreeSet<String>,
}
impl Group {
    fn new() -> Self {
        Self {
            sum: empty_usage(),
            counts: json!({"launches":0,"failed":0,"partial":0,"knownCosts":0,"resumes":0}),
            sessions: BTreeSet::new(),
        }
    }
    fn add(&mut self, rec: &V, u: &V, priced: bool) {
        add_usage(&mut self.sum, u);
        self.sessions.insert(rec.s("session").into());
        for (k, v) in [
            ("launches", true),
            ("failed", rec["ok"] == false),
            ("partial", rec.b("partial")),
            ("knownCosts", priced),
            ("resumes", rec.b("resume")),
        ] {
            if v {
                self.counts[k] = json!(self.counts.i(k) + 1)
            }
        }
    }
    fn report(mut self) -> V {
        if self.counts.i("knownCosts") == 0 {
            self.sum["usd"] = V::Null
        }
        self.counts.with(
            json!({"sessions":self.sessions.len(),"tokens":tokens(&self.sum),"usage":self.sum}),
        )
    }
}
pub(crate) fn breakdown(
    c: &State,
    since: i64,
    project: Option<&str>,
    scope: &V,
    live: Option<&V>,
) -> Result<V> {
    let mut table = BTreeMap::<String, Group>::new();
    let mut total = Group::new();
    let mut unreadable = 0;
    let mut running = BTreeSet::new();
    let mut live_count = 0;
    if let Some(id) = project {
        slug(id)?;
    }
    let included = |id: &str, workspace: &str| {
        project.is_none_or(|p| p == id)
            && (!scope.is_object()
                || scope["ids"].strings().contains(&id)
                || (id.is_empty()
                    && !workspace.is_empty()
                    && (scope.s("workspace") == workspace
                        || scope["workspaces"].strings().contains(&workspace))))
    };
    for (kind, name) in [("topics", "usage.jsonl"), ("jobs", "runs.jsonl")] {
        for folder in files(c.root.join(kind))? {
            let path = folder.join(name);
            if !folder.is_dir() || folder.is_symlink() || !path.is_file() {
                continue;
            }
            let fallback = if (scope.is_object() || project.is_some()) && kind == "jobs" {
                read_json(folder.join("work.json"), V::Null)?
            } else {
                V::Null
            };
            for line in BufReader::new(fs::File::open(path)?).lines() {
                let Some(rec) = line.ok().and_then(|s| serde_json::from_str::<V>(&s).ok()) else {
                    unreadable += 1;
                    continue;
                };
                let id = rec["project"].as_str().unwrap_or(fallback.s("project"));
                if !rec["at"].is_u64() {
                    unreadable += 1;
                    continue;
                }
                if rec.i("at") < since || !included(id, rec.s("workspace")) {
                    continue;
                }
                let role = rec.s("role");
                if !ROLES.iter().any(|(k, _)| role == *k)
                    || !rec["session"].is_string()
                    || !rec["ok"].is_boolean()
                    || !rec["usage"].is_object()
                {
                    unreadable += 1;
                    continue;
                }
                if live.is_some_and(|x| x["session"] == rec["session"] && x["at"] == rec["at"]) {
                    running.insert(role.to_owned());
                }
                let priced = kind == "jobs" && !rec.b("partial") && rec["usage"]["usd"].is_number();
                let mut u = rec["usage"].clone();
                if !priced {
                    u["usd"] = json!(0)
                }
                table
                    .entry(role.into())
                    .or_insert_with(Group::new)
                    .add(&rec, &u, priced);
                total.add(&rec, &u, priced)
            }
        }
    }
    if let Some(chat) =
        live.filter(|x| x.i("at") >= since && included(x.s("project"), x.s("workspace")))
    {
        if let Some(path) = transcript(chat.s("session")) {
            if let Ok(data) = profile(&path, chat.i("at"), false) {
                for (role, u) in [
                    (chat.s("role"), &data["main"]["usage"]),
                    ("sub", &data["subagents"]["usage"]),
                ] {
                    if running.contains(role) || u.i("requests") == 0 {
                        continue;
                    }
                    live_count += u.i("requests");
                    table
                        .entry(role.to_owned())
                        .or_insert_with(Group::new)
                        .add(chat, u, false);
                    total.add(chat, u, false)
                }
            } else {
                unreadable += 1
            }
        }
    }
    let rows = ROLES
        .into_iter()
        .filter_map(|(role, label)| {
            table
                .remove(role)
                .map(|g| json!({"role":role,"label":tr(label)}).with(g.report()))
        })
        .collect::<Vec<_>>();
    let mut result = json!({"since":since,"project":project,"unreadable":unreadable,"rows":rows,"total":total.report()});
    if live_count > 0 {
        result["liveRequests"] = json!(live_count)
    }
    Ok(result)
}
pub(crate) fn device(ps: &[V], q: &Query, live: Option<&V>) -> Result<V> {
    let days = if q.get("days").is_empty() {
        0
    } else {
        q.get("days").parse::<i64>().unwrap_or(-1)
    };
    check!((0..=3650).contains(&days), 400, "Invalid date range");
    let c = State::named("local")?;
    let (space, id) = (q.get("space"), q.get("project"));
    let ids = ps
        .iter()
        .filter(|p| {
            (space.is_empty() || p["spaces"].strings().contains(&space))
                && (id.is_empty() || p["id"] == id)
        })
        .map(|p| p.s("id"))
        .collect::<Vec<_>>();
    let mut roots = vec![];
    if !space.is_empty() && id.is_empty() && !ids.is_empty() {
        for d in c.spaces()? {
            if d["name"] == space {
                roots.push(key_for(d.s("path")))
            }
        }
        if let Some(chat) = live.filter(|x| x["workspaceName"] == space && x.has("workspace")) {
            roots.push(chat.s("workspace").into())
        }
    }
    let scope = if !space.is_empty() || !id.is_empty() {
        json!({"ids":ids,"workspaces":roots})
    } else {
        V::Null
    };
    let data = breakdown(
        &c,
        if days == 0 { 0 } else { now() - days * DAY },
        None,
        &scope,
        live,
    )?;
    let count = |roles: &[&str]| {
        data["rows"]
            .list()
            .iter()
            .filter(|row| roles.contains(&row.s("role")))
            .map(|row| row.i("tokens"))
            .sum::<i64>()
    };
    Ok(
        json!({"tokens":data["total"]["tokens"],"requests":data["total"]["usage"]["requests"],"chat":count(&["lead","direct","full","sub"]),
        "implementation":count(&["worker","patch"]),"review":count(&["plan","review"]),"consultation":count(&["consult"]),
        "live":data.i("liveRequests")>0,"partial":data["total"].i("partial")>0||data.i("unreadable")>0}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_message_typed_during_a_reply_is_known_as_held_until_its_end() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("session.jsonl");
        // Their message a minute ago, a reply of thirty seconds, and another one now.
        let start = now() - 60_000;
        let row = |seconds: i64, operation: &str, content: &str| {
            let at = chrono::DateTime::from_timestamp_millis(start + seconds * 1000);
            json!({"type":"queue-operation","operation":operation,"content":content,
                "timestamp":at.map(|at| at.to_rfc3339())})
        };
        let notice = "<task-notification>The suite ended.</task-notification>";
        let typed = |seconds| row(seconds, "enqueue", "");
        for (rows, expected, why) in [
            (vec![typed(20)], true, "typed during the reply"),
            (
                vec![typed(20), row(60, "dequeue", "")],
                true,
                "and given just now",
            ),
            (
                vec![typed(29)],
                false,
                "typed as the last words were written",
            ),
            (vec![typed(50)], false, "typed after the end"),
            (vec![typed(-5)], false, "the message before"),
            (
                vec![row(20, "enqueue", notice)],
                false,
                "nobody typed a notice",
            ),
            (
                vec![typed(20), row(22, "remove", "From another agent")],
                false,
                "slipped into the reply",
            ),
            (
                vec![
                    row(10, "enqueue", notice),
                    typed(20),
                    row(21, "remove", notice),
                ],
                true,
                "only the notice left",
            ),
            (
                vec![typed(20), row(31, "dequeue", ""), typed(50)],
                false,
                "given long ago",
            ),
            (
                vec![typed(20), row(40, "popAll", ""), typed(50)],
                false,
                "taken back",
            ),
            (vec![], false, "nothing noted"),
        ] {
            let text = rows.iter().map(V::to_string).collect::<Vec<_>>().join("\n");
            fs::write(&path, text)?;
            assert_eq!(held(&path, start, start + 30_000), expected, "{why}");
        }
        assert!(!held(&dir.path().join("none.jsonl"), start, start + 30_000));
        Ok(())
    }
}
