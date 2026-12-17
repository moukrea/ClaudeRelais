//! Follow append-only transcript events and count just the new requests of
//! this run. An updated usage block replaces the previous block for its ID.
use crate::{common::*, ipc, usage};
use std::collections::BTreeMap;
use std::io::{Seek, SeekFrom};
/// What tokens cost next to one another, whatever the model.
fn weight(u: &V) -> f64 {
    u.n("input")
        + 5. * u.n("output")
        + 0.1 * u.n("read")
        + 1.25 * u.n("write5")
        + 2. * u.n("write60")
}
#[derive(Default)]
pub(super) struct Meter {
    pub since: i64,
    pub path: PathBuf,
    offset: u64,
    tail: Vec<u8>,
    samples: BTreeMap<String, V>,
    tools: std::collections::BTreeSet<String>,
    watch: Option<notify::RecommendedWatcher>,
    pub resumed: bool,
    initial: Option<f64>,
    latest: Option<f64>,
    pub receipt: Option<usize>,
    /// What the last known cost paid for.
    paid: V,
    /// The totals Claude Code writes when it closes a session: at the end of an
    /// earlier run, then of this one with the requests it covers.
    before: Option<f64>,
    closed: Option<(f64, usize)>,
    queued: usize,
    started: usize,
}
impl Meter {
    pub fn new(since: i64, resumed: bool) -> Self {
        Self {
            since,
            resumed,
            ..Default::default()
        }
    }
    pub fn follow(&mut self, path: &str, id: &str, changed: impl Fn() + Send + 'static) {
        let dir = Path::new(path);
        if self.watch.is_some() || !dir.ends_with(format!("{id}.jsonl")) || !dir.is_absolute() {
            return;
        }
        let Ok(root) = usage::projects() else { return };
        if !dir.starts_with(&root)
            || dir
                .components()
                .any(|p| matches!(p, std::path::Component::ParentDir))
            || dir.is_symlink()
        {
            return;
        }
        self.path = dir.into();
        self.watch = ipc::listen(dir, changed).ok();
    }
    pub fn flush(&mut self) {
        if !self.path.is_file() || self.path.is_symlink() {
            return;
        }
        let Ok(mut file) = fs::File::open(&self.path) else {
            return;
        };
        let Ok(info) = file.metadata() else { return };
        if info.len() < self.offset {
            self.offset = 0;
            self.tail.clear()
        }
        if info.len() == self.offset || file.seek(SeekFrom::Start(self.offset)).is_err() {
            return;
        }
        let mut data = BufReader::new(file.take(info.len() - self.offset));
        while let Ok(size) = data.read_until(b'\n', &mut self.tail) {
            if size == 0 {
                break;
            }
            self.offset += size as u64;
            if self.tail.last() != Some(&b'\n') {
                break;
            }
            if let Ok(row) = serde_json::from_slice::<V>(&self.tail) {
                self.close(&row);
                if usage::timestamp(&row).is_some_and(|at| at >= self.since) {
                    self.queue(&row);
                    if let Some((key, value)) = usage::sample(&row) {
                        self.samples.insert(key.to_owned(), value);
                        for part in row["message"]["content"].list() {
                            if part["type"] == "tool_use" && part.has("id") {
                                self.tools.insert(part.s("id").to_owned());
                            }
                        }
                    }
                }
            }
            self.tail.clear()
        }
    }
    /// This line carries no date. The requests read so far tell which run wrote it.
    fn close(&mut self, row: &V) {
        let total = row["totalCostUSD"].as_f64();
        let Some(total) = total.filter(|x| row["type"] == "cost-state" && *x >= 0.) else {
            return;
        };
        if self.samples.is_empty() {
            self.before = Some(total)
        } else {
            self.closed = Some((total, self.requests()))
        }
    }
    /// Claude Code logs what it holds for the session: a message typed during
    /// a turn, or the notice of a background task. An entry is either slipped
    /// into the current turn, which has no Stop of its own, or opens the next.
    fn queue(&mut self, row: &V) {
        if row["type"] != "queue-operation" {
            return;
        }
        match row.s("operation") {
            "enqueue" => self.queued += 1,
            "remove" => self.queued = self.queued.saturating_sub(1),
            "dequeue" => {
                self.queued = self.queued.saturating_sub(1);
                self.started += 1
            }
            "popAll" => self.queued = 0,
            _ => {}
        }
    }
    /// Messages waiting for the end of the current turn.
    pub fn queued(&self) -> usize {
        self.queued
    }
    /// Turns Claude Code opened by itself from its queue.
    pub fn started(&self) -> usize {
        self.started
    }
    pub fn saw(&self, id: &str) -> bool {
        self.tools.contains(id)
    }
    pub fn requests(&self) -> usize {
        self.samples.len()
    }
    pub fn usage(&self) -> V {
        let mut value = empty_usage();
        for row in self.samples.values() {
            add_usage(&mut value, row)
        }
        value
    }
    pub fn cost(&mut self, value: &V, has_prompt: bool) -> bool {
        let Some(n) = value.as_f64().filter(|x| *x >= 0. && x.is_finite()) else {
            return false;
        };
        if self.initial.is_none() {
            if self.resumed && has_prompt {
                return false;
            }
            self.initial = Some(if self.resumed { n } else { 0. })
        }
        if n < self.initial.unwrap() {
            return false;
        }
        self.latest = Some(self.latest.unwrap_or(0.).max(n));
        self.paid = self.usage();
        true
    }
    pub fn delta(&self) -> Option<f64> {
        Some(((self.latest? - self.initial?).max(0.) * 1e9).round() / 1e9)
    }
    /// The cost of this run once the session is closed, and whether it covers
    /// every request. The status line may come too late for the last one: the
    /// total written at the end then counts. Without it, the requests left out
    /// are estimated from the cost of the others.
    pub fn bill(&self) -> (f64, bool) {
        let known = self.delta().unwrap_or(0.);
        let base = if self.resumed {
            self.initial.or(self.before)
        } else {
            Some(0.)
        };
        if let (Some((total, requests)), Some(base)) = (self.closed, base) {
            if requests == self.requests() && total - base >= known {
                return (((total - base) * 1e9).round() / 1e9, true);
            }
        }
        let (all, paid) = (weight(&self.usage()), weight(&self.paid));
        if self.priced() || paid <= 0. {
            return (known, self.priced());
        }
        ((known * (all / paid).max(1.) * 1e9).round() / 1e9, false)
    }
    pub fn priced(&self) -> bool {
        self.delta().is_some() && self.receipt == Some(self.requests()) && self.requests() > 0
    }
}
