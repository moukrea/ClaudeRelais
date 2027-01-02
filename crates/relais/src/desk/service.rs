//! Starts the tickets that were asked for, with no session open. It wakes on
//! an event of the store, on a place that frees up and on the time a ticket
//! waits for. It asks nothing of the store while it waits, and spends nothing.
use super::{events, Event, Patience};
use crate::{
    alerts,
    backlog::{self, Purse, Turn},
    chain,
    client::Client,
    commands::{init, update},
    common::*,
    config::{self, State},
    continuation, forge, halt, ipc, jobs,
    session::tabs,
    strain, tidy, usage,
};
use chrono::{Local, TimeZone};
use std::collections::{BTreeMap, BTreeSet};
use std::os::unix::fs::MetadataExt;
use std::sync::mpsc::RecvTimeoutError;

const UNIT: &str = "claude-relais.service";

fn log(text: &str) {
    println!("{text}")
}
/// How long until the next look at a request that a person merges: five minutes
/// while it is recent, an hour at most.
fn pause(age: i64) -> i64 {
    let first = envvar("RELAIS_TEST_LOOK_MS").parse().unwrap_or(300_000);
    (age / 12).clamp(first, 3_600_000)
}
/// When a file was last written.
fn looked(path: &Path) -> i64 {
    let at = fs::metadata(path).and_then(|m| m.modified()).ok();
    at.and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64)
}
/// When Claude Code last wrote what tells who is signed in: its tokens, and the
/// name that goes with them, kept beside its folder or in it.
fn signed() -> [i64; 3] {
    let root = usage::claude_root().unwrap_or_default();
    [".credentials.json", ".claude.json", "../.claude.json"].map(|file| looked(&root.join(file)))
}
/// What waits with a ticket that could not be launched.
enum Held {
    Nothing,
    Project,
    Everything,
}
struct Service {
    c: Client,
    since: i64,
    cursor: String,
    rows: Vec<V>,
    /// When to look again without an event: a date on a ticket, a new day.
    next: Option<i64>,
    /// What `signed` said when it was last asked who that is.
    signed: [i64; 3],
    said: BTreeMap<String, String>,
    /// What the last pass could not do, as `said` names it.
    stopped: BTreeSet<String>,
    patience: Patience,
    /// The jobs that were dead when they were last looked at.
    gone: BTreeSet<String>,
    /// What was launched here for a shared store, and the line to log once this
    /// device holds it: another one may be faster.
    launched: BTreeMap<String, String>,
}
impl Service {
    fn say(&mut self, key: &str, text: String) {
        if self.said.get(key) != Some(&text) {
            log(&text);
            self.said.insert(key.to_owned(), text);
        }
    }
    fn wake(&mut self, at: i64) {
        self.next = Some(self.next.map_or(at, |n| n.min(at)))
    }
    /// What no event tells. A job that was killed says nothing if what launched
    /// it has ended before. This machine may have room again. Another account may
    /// be signed in since a limit began to hold: the files of Claude Code are
    /// looked at, and it is asked who that is once they have changed.
    fn recheck(&mut self) {
        let gone = jobs::gone(&self.c).unwrap_or_default();
        if !gone.is_subset(&self.gone) {
            self.wake(now())
        }
        self.gone = gone;
        let strained = self.said.contains_key("strain");
        if strained && strain::short(&self.c).is_ok_and(|short| short.is_none()) {
            self.said.remove("strain");
            self.wake(now())
        }
        let before = std::mem::replace(&mut self.signed, signed());
        if self.said.contains_key("hold") && before != self.signed {
            if let Ok(until) = continuation::hold(&self.c) {
                self.wake(until)
            }
        }
    }
    /// No quota left, or no answer from Claude: every start would fail, each
    /// time with one more ticket for the person to look at.
    fn held(&mut self) -> Result<bool> {
        self.signed = signed();
        let until = continuation::hold(&self.c)?;
        if until <= now() {
            self.said.remove("hold");
            return Ok(false);
        }
        self.wake(until);
        let at = Local
            .timestamp_millis_opt(until)
            .earliest()
            .map_or_else(String::new, |t| t.format("%Y-%m-%d %H:%M").to_string());
        self.say(
            "hold",
            format!(
                "{}{at}",
                tr("No quota left or no answer from Claude. Launches wait until ")
            ),
        );
        Ok(true)
    }
    /// A new ticket would slow those under way on a machine that has no room
    /// left: it waits. This machine is looked at again every minute, and the
    /// store is asked nothing for that.
    fn strained(&mut self) -> Result<bool> {
        let Some(short) = strain::short(&self.c)? else {
            self.said.remove("strain");
            return Ok(false);
        };
        self.wake(now() + 3_600_000);
        if !self.said.contains_key("strain") {
            self.say("strain", format!("{}{short}", tr(backlog::STRAINED)))
        }
        Ok(true)
    }
    /// The tickets of a project that may start now, in their order.
    fn due<'a>(
        &mut self,
        project: &str,
        r: &V,
        me: &V,
        tickets: &'a [V],
    ) -> Result<Vec<backlog::Row<'a>>> {
        for t in tickets {
            let (id, claim) = (t.s("id"), &t["claim"]);
            if claim.is_object() {
                let line = self.launched.remove(id);
                if let Some(line) = line.filter(|_| claim["device"] == self.c.device()) {
                    log(&line)
                }
            }
            // The change it makes in the store is an event.
            match jobs::lost(&self.c, t) {
                Ok(true) => log(&format!("{}{id}", tr("Interrupted, freed "))),
                Ok(false) => {}
                Err(e) => self.stops(id, &e.to_string()),
            }
        }
        let mut rows = backlog::plan(&self.c, project, r, me, tickets, false)?;
        for row in rows.iter().filter(|row| row.until > 0) {
            self.wake(row.until.max(now() + 1000))
        }
        // Whoever wants one to go on may be far from this device: the ticket
        // tells them why it does not.
        for row in &rows {
            let Some(why) = &row.stuck else { continue };
            if backlog::launched(&self.c, row.t)? {
                let text = format!("{}{why}", tr("Cannot go on as asked · "));
                self.c
                    .change(row.t, "note", json!({"text":text,"stuck":true}))?;
            }
        }
        rows.retain(|row| matches!(row.turn, Turn::Again | Turn::Start));
        if let Some(why) = backlog::unanswered(&self.c, tickets) {
            self.say(project, format!("{project} · {why}"));
            rows.retain(|row| row.checks)
        }
        Ok(rows)
    }
    /// Launches one of them, or says what holds it back. `asked` counts the
    /// decisions that wait for this person, once for each pass.
    fn start(
        &mut self,
        project: &str,
        r: &V,
        me: &V,
        row: &backlog::Row,
        asked: &mut Option<i64>,
    ) -> Result<Held> {
        let (t, id) = (row.t, row.t.s("id"));
        // The next step of a bundle is no new work.
        if row.turn == Turn::Start && t.i("step") < 2 && self.strained()? {
            return Ok(Held::Nothing);
        }
        // The launch would be refused.
        if row.turn == Turn::Start {
            if asked.is_none() {
                *asked = Some(backlog::asked(&self.c, me["actor"].s("account"))?)
            }
            if *asked >= Some(r.i("maxDecisions")) {
                let text = tr(" · too many decisions wait for a reply. Tickets wait for them.");
                self.say(project, format!("{project}{text}"));
                return Ok(Held::Project);
            }
        }
        let mut purse = Purse::open(&self.c)?;
        let (left, spent) = purse.left(&self.c, project, r)?;
        if let Some(why) = backlog::dry(r, left, spent).filter(|_| !row.checks) {
            self.wake(purse.midnight);
            self.say(project, format!("{project} · {}", tr(why)));
            return Ok(Held::Project);
        }
        // What the ticket, or the bundle, has cost so far counts in its limit.
        let past = row.past();
        let limit = r.n("budget").min(past + left);
        let options = if row.checks {
            json!({"recheck":true})
        } else {
            // A person who wants it to go on has seen the checks that had failed.
            json!({"budget":limit,"bundle":t.has("bundle"),"auto":true,
                "on":row.on.map(|on| &on["id"]),"retry":backlog::launched(&self.c, t)?})
        };
        // One launch for each revision of a ticket. Refused before any work, it
        // leaves no permit and is tried again later.
        let permit = jobs::dir(&self.c, id)?.join(row.launch());
        if permit.exists() {
            return Ok(Held::Nothing);
        }
        // This pass may have begun before a session met a limit, and read the
        // list after.
        if !row.checks && self.held()? {
            return Ok(Held::Everything);
        }
        match jobs::when_free(&self.c, t, &permit, &options) {
            Ok(Some(_)) => {
                if !row.checks {
                    purse.grant(&self.c, project, row, limit - past)?
                }
                self.said.remove(project);
                let line = format!(
                    "{}{id} · {project} · {}",
                    tr(if row.turn == Turn::Again {
                        "Resumed "
                    } else {
                        "Started "
                    }),
                    one_line(t.s("title"), 120)
                );
                if self.c.local() || t["claim"].is_object() {
                    log(&line)
                } else {
                    self.launched.insert(id.to_owned(), line);
                }
            }
            // No place on this machine, or nothing starts in this project for
            // now. The end of a run is an event.
            Ok(None) => {
                return Ok(if jobs::room(&self.c)? > 0 {
                    Held::Project
                } else {
                    Held::Everything
                })
            }
            Err(e) => self.stops(id, &e.to_string()),
        }
        Ok(Held::Nothing)
    }
    /// A request whose watch ended with the machine is watched again, once for
    /// each start of the service. One that a person merges on its host is looked
    /// at now and then, so that what waits for it goes on. One that a person has
    /// to settle is left alone.
    fn merge(&mut self) -> Result<()> {
        let mut rows = vec![];
        let page = self.c.list(json!({"state":"approval","limit":100}))?;
        for t in page["tickets"].list() {
            let id = t.s("id");
            if t["point"]["kind"] != "forge"
                || t["claim"]["device"] != self.c.device()
                || !jobs::running(&self.c, id)?.is_null()
            {
                continue;
            }
            let Ok(r) = self.c.recipe(t.s("project")) else {
                continue;
            };
            // It is watched again once its project is linked to its new folder.
            if self.c.project_path(t.s("project")).is_err() {
                continue;
            }
            let folder = jobs::dir(&self.c, id)?;
            let sync = json!({"sync":true});
            // Its host alone has stopped it, or its machine during a deployment:
            // nothing of it is left to a person.
            let said = t["point"].s("text");
            let kept = forge::kept(said) || said == forge::DEPLOYS;
            if r["merge"] == "person" {
                // Any other text is what stopped it, and waits for a person.
                if kept || said == "Check the merge on the Git host" {
                    let permit = folder.join("look");
                    let at = looked(&permit) + pause(now() - t.i("updated"));
                    if at > now() {
                        self.wake(at);
                        continue;
                    }
                    ipc::forget(&permit);
                    if let Err(e) = jobs::when_free(&self.c, t, &permit, &sync) {
                        self.stops(id, &e.to_string())
                    }
                    self.wake(now() + pause(0))
                }
                continue;
            }
            // Stopped again, it waits for the next start.
            let rev = if kept { 0 } else { t.i("rev") };
            let permit = folder.join(format!("merge-{rev}-{}", self.since));
            if (kept || t["point"].has("until")) && !permit.exists() {
                let tried = jobs::when_free(&self.c, t, &permit, &sync);
                rows.push(continuation::launched(t, tried))
            }
        }
        self.told(&rows, tr("Merging "));
        Ok(())
    }
    /// What stops one project, or one ticket, does not stop the others.
    fn stops(&mut self, what: &str, why: &str) {
        let key = format!("error {what}");
        self.say(&key, format!("{what} · {}", local_error(why)));
        self.stopped.insert(key);
    }
    /// Says what was done for those tickets, and comes back in time to the others.
    fn told(&mut self, rows: &[V], what: &str) {
        for row in rows {
            let id = row.s("id");
            if row.has("why") {
                self.stops(id, row.s("why"))
            } else if row.has("at") {
                self.wake(row.i("at"))
            } else {
                log(&format!("{what}{id}"))
            }
        }
    }
    /// Delivers what is approved, among the tickets that this takes.
    fn deliver(&mut self, may: impl Fn(&V) -> bool) -> Result<()> {
        let rows = continuation::deliver(&self.c, may, |_| None)?;
        self.told(&rows, tr("Delivering "));
        Ok(())
    }
    /// The launches that were refused before any work, and when each one is
    /// tried again.
    fn refused(&mut self) -> Result<()> {
        for (id, launch) in jobs::refused(&self.c)? {
            self.wake(launch.i("at"));
            self.say(&id, format!("{id} · {}", backlog::refusal(&launch)))
        }
        for (file, launch) in halt::waiting(&self.c)? {
            self.wake(launch.i("at"));
            let (project, why) = (launch.s("project"), backlog::refusal(&launch));
            self.say(&file.to_string_lossy(), format!("{project} · {why}"))
        }
        Ok(())
    }
    /// Looks at everything. What could not be done is said, and tried again before
    /// long, then less and less often as long as nothing else stops.
    fn pass(&mut self) {
        let before = std::mem::take(&mut self.stopped);
        if let Err(e) = self.look() {
            self.say("error", local_error(&e.to_string()));
            // The rest was not looked at.
            self.stopped.extend(before.iter().cloned());
            self.stopped.insert("error".to_owned());
        }
        // It is said again if it comes back.
        for key in before.difference(&self.stopped) {
            self.said.remove(key);
        }
        // The return of the store is an event.
        let stopped = self.stopped.clone();
        if let Some(at) = self.patience.next(stopped, now(), 2000, 8) {
            self.wake(at)
        }
    }
    fn look(&mut self) -> Result<()> {
        self.next = None;
        let me = self.c.me()?;
        let rows = jobs::sweep(&self.c)?;
        self.told(&rows, tr("Interrupted, freed "));
        if let Ok(Some(at)) = tidy::begin(&self.c, Stdio::inherit()) {
            self.wake(at)
        }
        if me.b("paused") {
            self.say("", tr("Launches are paused.").into());
            return Ok(());
        }
        self.said.remove("");
        let data = alerts::feed(&self.c, &self.cursor, 4500, &V::Null, false)?;
        if data.has("rows") {
            self.rows = data["rows"].list().to_vec();
            self.cursor = data.s("cursor").to_owned()
        }
        // Work a person has already allowed: an answer, then an approval given
        // while no session was open on this machine.
        let held = self.held()?;
        if !held {
            let rows = continuation::resume(&self.c, &self.rows, None)?;
            self.told(&rows, tr("Resumed "))
        }
        self.deliver(|t| !chain::linked(t))?;
        self.merge()?;
        if held {
            self.deliver(chain::linked)?
        }
        let mut lists = vec![];
        for project in self.c.links()?.into_keys() {
            let member = |p: &V| p["id"] == project && p["role"] != "reader";
            if !me["projects"].list().iter().any(member) {
                continue;
            }
            let list = self.c.recipe(&project).and_then(|r| {
                let tickets = if r.b("autoStart") {
                    self.c.project_path(&project)?;
                    Some(backlog::open(&self.c, &json!(project))?)
                } else {
                    None
                };
                Ok((r, tickets))
            });
            match list {
                Ok((r, Some(tickets))) => lists.push((project, r, tickets)),
                Ok((_, None)) => {}
                Err(e) => self.stops(&project, &e.to_string()),
            }
        }
        let mut due = vec![];
        for (project, r, tickets) in &lists {
            match self.due(project, r, &me, tickets) {
                Ok(rows) => due.extend(rows.into_iter().map(|row| (project, r, row))),
                Err(e) => self.stops(project, &e.to_string()),
            }
        }
        // What nothing goes on from after the launches below is not to wait any
        // longer. Left at rest since these lists were read, or by a job that has
        // not ended yet, it has its turn at the next look.
        let mut seen = BTreeSet::new();
        for t in lists.iter().flat_map(|(.., tickets)| tickets) {
            if chain::linked(t) && t["claim"]["device"] == self.c.device() {
                if chain::holds(t) {
                    self.wake(t["point"].i("until"))
                }
                if jobs::running(&self.c, t.s("id"))?.is_null() {
                    seen.insert(t.s("id"));
                }
            }
        }
        // The projects share the places of this machine: whose turn it is goes
        // by the tickets, not by the project.
        due.sort_by_key(|(.., row)| row.rank);
        let (mut asked, mut closed, mut full) = (None, BTreeSet::new(), held);
        for (project, r, row) in &due {
            // The checks of a finished work open no session, and cost nothing.
            if (full || closed.contains(project)) && !row.checks {
                continue;
            }
            match self.start(project, r, &me, row, &mut asked) {
                Ok(Held::Nothing) => continue,
                Ok(Held::Project) => {}
                Ok(Held::Everything) => full = true,
                Err(e) => self.stops(project, &e.to_string()),
            }
            closed.insert(project);
        }
        if !held {
            let listed = |t: &V| lists.iter().any(|(project, ..)| t["project"] == **project);
            self.deliver(|t| chain::linked(t) && (!listed(t) || seen.contains(t.s("id"))))?
        }
        self.refused()
    }
}
fn lease(c: &State) -> PathBuf {
    c.root.join("service.sqlite")
}
/// Whether the service of this profile runs, however it was started.
pub(crate) fn runs(c: &State) -> bool {
    let file = lease(c);
    let held = || -> Result<bool> {
        let db = rusqlite::Connection::open(&file)?;
        db.busy_timeout(Duration::ZERO)?;
        Ok(db.execute_batch("BEGIN IMMEDIATE; ROLLBACK;").is_err())
    };
    file.exists() && held().unwrap_or(false)
}
/// The binary was replaced, or the command it was started with leads to another
/// one since an update: the next one starts in its place.
fn replaced() -> bool {
    let own = Path::new("/proc/self/exe");
    let deleted = fs::read_link(own).is_ok_and(|p| p.to_string_lossy().ends_with(" (deleted)"));
    let file = |p: &Path| fs::metadata(p).ok().map(|m| (m.dev(), m.ino()));
    let called = env::args_os().next().map(PathBuf::from);
    let next = called.filter(|p| p.is_absolute()).and_then(|p| file(&p));
    deleted || next.is_some() && next != file(own)
}
pub(crate) fn run(c: Client) -> Result<()> {
    let lease = rusqlite::Connection::open(lease(&c))?;
    lease.busy_timeout(Duration::from_secs(2))?;
    check!(
        lease.execute_batch("BEGIN IMMEDIATE").is_ok(),
        409,
        "The service already runs for this profile."
    );
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()?;
    let (tx, rx) = std::sync::mpsc::channel();
    let _watchers = events::watch(&c, &tx, &rt)?;
    let _ = tx.send(Event::Refresh);
    log(&format!("{}{}", tr("Service ready · "), c.name));
    let mut s = Service {
        c,
        since: now(),
        cursor: String::new(),
        rows: vec![],
        next: None,
        signed: [0; 3],
        said: BTreeMap::new(),
        stopped: BTreeSet::new(),
        patience: Patience::default(),
        gone: BTreeSet::new(),
        launched: BTreeMap::new(),
    };
    let minute = envvar("RELAIS_TEST_MINUTE_MS").parse().unwrap_or(60_000);
    loop {
        // Such a wait stops with the machine when it sleeps: the time of day is
        // read again every minute, and what no event tells is looked at.
        let wait = s.next.map_or(minute, |at| (at - now()).clamp(0, minute));
        let event = match rx.recv_timeout(Duration::from_millis(wait as u64)) {
            Ok(e) => e,
            Err(RecvTimeoutError::Timeout) if s.next.is_none_or(|at| now() < at) => {
                s.recheck();
                continue;
            }
            Err(RecvTimeoutError::Timeout) => Event::Refresh,
            Err(e) => return Err(e.into()),
        };
        let mut look = false;
        for event in std::iter::once(event).chain(rx.try_iter()) {
            match event {
                Event::Refresh | Event::Profile => look = true,
                Event::Offline(true) => bail!(tr("Access revoked. Sign in again.")),
                _ => {}
            }
        }
        if !look {
            continue;
        }
        if replaced() {
            return Ok(());
        }
        s.pass()
    }
}
fn systemctl(args: &[&str]) -> Result<String> {
    let out = Command::new("systemctl")
        .arg("--user")
        .args(args)
        .output()?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    check!(
        out.status.success(),
        409,
        format!(
            "systemctl --user {} · {}",
            args.join(" "),
            String::from_utf8_lossy(&out.stderr).trim()
        )
    );
    Ok(text)
}
fn unit() -> Result<PathBuf> {
    let base = env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .map_or_else(|| env_home().map(|h| h.join(".config")), Ok)?;
    Ok(base.join("systemd/user").join(UNIT))
}
/// A value of the unit file: quoted, its specifiers and quotes escaped.
fn quoted(s: &str) -> Result<String> {
    check!(!s.contains(['\n', '\r']), 400, "Invalid path");
    Ok(format!(
        "\"{}\"",
        s.replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('%', "%%")
    ))
}
/// What the unit starts: the command as the installer links it, which leads to
/// every later build. The folder of one build stays as it was installed.
pub(crate) fn entry() -> Result<PathBuf> {
    let link = update::managed().map(|dir| dir.join("claude-relais"));
    link.filter(|p| p.is_file()).map_or_else(current_exe, Ok)
}
/// The unit once it starts the command of this installation, if it started that
/// command or one of its builds. Nothing else of it changes.
fn renewed(old: &str, dir: &Path) -> Result<Option<String>> {
    let start = |name: &str| -> Result<String> {
        let path = quoted(&dir.join(name).to_string_lossy())?;
        Ok(format!("ExecStart={path}"))
    };
    let (command, builds) = (start("claude-relais")?, start(".claude-relais")?);
    // Without the quote that ends it: the folder of a build follows.
    let build = format!("{}/", builds.trim_end_matches('"'));
    let ours = |line: &str| line.starts_with(&command) || line.starts_with(&build);
    if !old.lines().any(ours) {
        return Ok(None);
    }
    let line = |l: &str| {
        if ours(l) {
            format!("{command} service run\n")
        } else {
            format!("{l}\n")
        }
    };
    Ok(Some(old.lines().map(line).collect()))
}
/// Run by the installer once the command leads to another build. A service goes
/// on with the one it was started with, and an earlier release wrote the folder
/// of that build in the unit. The tickets it has started outlive its restart.
pub(crate) fn renew() -> Result<V> {
    let file = unit()?;
    let old = fs::read_to_string(&file).unwrap_or_default();
    let Some(dir) = update::managed() else {
        return Ok(V::Null);
    };
    let Some(new) = renewed(&old, &dir)? else {
        return Ok(V::Null);
    };
    if new != old {
        atomic(&file, new)?
    }
    systemctl(&["daemon-reload"])?;
    systemctl(&["try-restart", UNIT])?;
    Ok(json!(tr("The service starts this version from now on.")))
}
fn text(c: &Client) -> Result<String> {
    let mut vars = vec![("PATH", envvar("PATH")), ("RELAIS_PROFILE", c.name.clone())];
    for name in [
        "RELAIS_HOME",
        "RELAIS_LANG",
        "LANG",
        "CLAUDE_CONFIG_DIR",
        "RELAIS_CA_CERT",
    ] {
        if !envvar(name).is_empty() {
            vars.push((name, envvar(name)))
        }
    }
    let vars = vars
        .iter()
        .map(|(k, v)| Ok(format!("Environment={}\n", quoted(&format!("{k}={v}"))?)))
        .collect::<Result<String>>()?;
    let exe = entry()?;
    // The tickets it starts are processes of their own: they outlive a
    // restart of the service.
    Ok(format!(
        "[Unit]\nDescription=Claude Relais, starts the tickets that were asked for\nStartLimitIntervalSec=300\nStartLimitBurst=5\n\n[Service]\nExecStart={} service run\n{vars}Restart=always\nRestartSec=5\nKillMode=process\n\n[Install]\nWantedBy=default.target\n",
        quoted(&exe.to_string_lossy())?
    ))
}
/// The projects that start their tickets alone here, and what becomes of them.
fn automatic(c: &Client) -> Result<Vec<V>> {
    // Said all the same when the store does not answer.
    let me = c.me().unwrap_or_default();
    let mut on = vec![];
    for (id, path) in c.links()? {
        let Ok(r) = c.recipe(&id) else { continue };
        if !r.b("autoStart") {
            continue;
        }
        on.push(
            json!({"id":id,"dayBudget":r["dayBudget"],"places":backlog::places(&me,&id),
            "offered":backlog::takes_offered(c,&r,false),"alone":init::unattended(|| c.me(),&id,&r).unwrap_or(false),
            "missing":backlog::unchecked(c,&id,&r)?,"untrusted":backlog::untrusted(&id,&path,&r),
            "delivery":r["delivery"],"merge":r["merge"],"deploy":!r.s("deploy").is_empty()}),
        )
    }
    Ok(on)
}
pub(crate) fn command(c: &Client, action: &str) -> Result<V> {
    let file = unit()?;
    match action {
        "install" => {
            let content = text(c)?;
            if let Some(dir) = file.parent() {
                fs::create_dir_all(dir)?
            }
            atomic(&file, content)?;
            systemctl(&["daemon-reload"])?;
            systemctl(&["enable", UNIT])?;
            systemctl(&["restart", UNIT])?;
            command(c, "status")
        }
        "remove" => {
            if file.is_file() {
                systemctl(&["disable", "--now", UNIT])?;
                fs::remove_file(&file)?;
                systemctl(&["daemon-reload"])?;
            }
            Ok(json!({"installed":false}))
        }
        "status" => {
            let installed = file.is_file();
            let active = installed && systemctl(&["is-active", UNIT]).is_ok();
            let user = envvar("USER");
            // Without it, the service of a user stops with their last session.
            let lingers = Path::new("/var/lib/systemd/linger").join(&user).exists();
            let ways = automatic(c)?;
            let projects = ways.iter().map(|p| p.s("id")).collect::<Vec<_>>();
            let mut hints = vec![];
            if projects.is_empty() {
                hints.push(tr("No project starts its tickets alone yet: claude-relais init --auto-start --day-budget 20").to_owned())
            }
            for p in &ways {
                hints.extend(
                    ["missing", "untrusted"]
                        .into_iter()
                        .filter_map(|k| Some(p[k].as_str()?.to_owned())),
                )
            }
            if installed && !lingers {
                hints.push(format!(
                    "{}loginctl enable-linger",
                    tr("To keep it running with no session open, and after a restart: ")
                ))
            }
            hints.extend(tabs::state().map(str::to_owned));
            if !config::machine()?.b("dedicated") {
                hints.push(tr("On a device that is not dedicated, an agent waits for you at its first permission. For a machine that serves only this: claude-relais setup --dedicated").to_owned())
            }
            Ok(
                json!({"installed":installed,"active":active,"lingers":lingers,"profile":c.name,"projects":projects,"ways":ways,"hints":hints}),
            )
        }
        _ => bail!("claude-relais service install | status | tabs | remove | run"),
    }
}
