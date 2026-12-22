//! Starts the tickets that were asked for, with no session open. It wakes on
//! an event of the store, on a place that frees up and on the time a ticket
//! waits for. It never ticks, and spends nothing while it waits.
use super::{events, Event};
use crate::{alerts, client::Client, common::*, config, continuation, jobs, usage};
use chrono::{Local, NaiveTime, TimeZone};
use std::collections::BTreeMap;
use std::sync::mpsc::RecvTimeoutError;

const UNIT: &str = "claude-relais.service";
/// The least a ticket is started with, as a share of its usual budget. Less
/// would stop it halfway, and cost without a result.
const SHARE: f64 = 0.25;

fn log(text: &str) {
    println!("{text}")
}
/// Today and the next midnight, on the clock of this machine.
fn day() -> (String, i64, i64) {
    let today = Local::now().date_naive();
    let at = |d: chrono::NaiveDate| {
        Local
            .from_local_datetime(&d.and_time(NaiveTime::MIN))
            .earliest()
            .map_or_else(now, |t| t.timestamp_millis())
    };
    let next = today.succ_opt().unwrap_or(today);
    (today.to_string(), at(today), at(next))
}
/// What the agents of a project have cost on this device since a time.
fn spent(c: &Client, project: &str, since: i64) -> Result<f64> {
    files(c.root.join("jobs"))?
        .iter()
        .map(|dir| usage::spent(dir, project, since))
        .sum()
}
struct Service {
    c: Client,
    since: i64,
    cursor: String,
    rows: Vec<V>,
    /// When to look again without an event: a date on a ticket, a new day.
    next: Option<i64>,
    said: BTreeMap<String, String>,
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
    /// What was granted today to tickets that still run: their cost is known
    /// only once their session has ended.
    fn reserved(&self, ledger: &V, project: &str, since: i64) -> Result<f64> {
        let mut sum = 0.;
        let Some(grants) = ledger[project].as_object() else {
            return Ok(0.);
        };
        for grant in grants.values() {
            // A bundle runs its steps in turn, on one grant.
            let steps = grant["steps"].strings();
            let mut runs = false;
            for id in &steps {
                runs |= jobs::taken(&self.c, id)?
            }
            if runs {
                sum += (grant.n("usd") - self.used(&steps, project, since)?).max(0.)
            }
        }
        Ok(sum)
    }
    fn used(&self, ids: &[&str], project: &str, since: i64) -> Result<f64> {
        let mut sum = 0.;
        for id in ids {
            sum += usage::spent(&jobs::dir(&self.c, id)?, project, since)?
        }
        Ok(sum)
    }
    /// No quota left, or no answer from Claude: every start would fail, each
    /// time with one more ticket for the person to look at.
    fn held(&mut self) -> Result<bool> {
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
    /// The tickets one launch works through: a bundle runs its steps in turn.
    fn steps(&self, t: &V) -> Result<Vec<V>> {
        if !t.has("bundle") {
            return Ok(vec![t.clone()]);
        }
        let page = self.c.list(json!({"bundle":t["bundle"]}))?;
        Ok(page["tickets"].list().to_vec())
    }
    /// This service has started the ticket once: a person had asked for it. A
    /// bundle leaves its permit on the step it was started from.
    fn granted(&self, t: &V) -> Result<bool> {
        for step in self.steps(t)? {
            if jobs::permits(&self.c, step.s("id"), "start")? > 0 {
                return Ok(true);
            }
        }
        Ok(false)
    }
    fn start(&mut self, project: &str, r: &V, account: &str) -> Result<()> {
        let (today, since, midnight) = day();
        let file = self.c.root.join("service.json");
        let rows = |state: &str| {
            self.c.list(json!({"project":project,"state":state,"assignee":account,"order":"priority","limit":100}))
        };
        let (open, paused) = (rows("open")?, rows("paused")?);
        for t in open["tickets"].list() {
            if t.b("started") && t.i("notBefore") > now() {
                self.wake(t.i("notBefore"))
            }
        }
        // What an outage has cut comes before anything new.
        let mut due = vec![];
        for t in paused["tickets"].list() {
            if continuation::interrupted(&self.c, t)? && self.granted(t)? {
                due.push((t, "again"))
            }
        }
        let ready = open["tickets"].list().iter().filter(|t| t.b("ready"));
        due.extend(ready.map(|t| (t, "start")));
        // A run just launched has not claimed its ticket yet, and takes a place.
        for (t, _) in &due {
            if jobs::taken(&self.c, t.s("id"))? && self.full(project, &due)? {
                return Ok(());
            }
        }
        let asked = self
            .c
            .list(json!({"inbox":1,"mine":account,"limit":1}))?
            .i("total");
        for &(t, kind) in &due {
            let id = t.s("id");
            // The launch would be refused, and its permit spent for nothing.
            if kind == "start" && asked >= r.i("maxDecisions") {
                self.say(
                    project,
                    format!(
                        "{project}{}",
                        tr(" · too many decisions wait for a reply. Tickets wait for them.")
                    ),
                );
                return Ok(());
            }
            let mut ledger = read_json(&file, json!({}))?;
            if ledger["day"] != today {
                ledger = json!({"day":today})
            }
            let left = r.n("dayBudget")
                - spent(&self.c, project, since)?
                - self.reserved(&ledger, project, since)?;
            let usual = r.n("budget");
            if left < usual * SHARE {
                self.wake(midnight);
                self.say(
                    project,
                    format!(
                        "{project}{}",
                        tr(" · the budget of the day is used up. Tickets wait for tomorrow.")
                    ),
                );
                return Ok(());
            }
            // One start per revision of a ticket: a launch that fails at once
            // is not tried again until something changes on it.
            let permit = jobs::dir(&self.c, id)?.join(format!("{kind}-{}", t.i("rev")));
            if permit.exists() {
                continue;
            }
            // What the ticket, or the bundle, has cost so far counts in its limit.
            let steps = self.steps(t)?;
            let past = steps.iter().map(|s| s["usage"].n("usd")).sum::<f64>();
            let limit = usual.min(past + left);
            let options = json!({"budget":limit,"bundle":t.has("bundle")});
            match jobs::when_free(&self.c, t, &permit, &options) {
                Ok(Some(_)) => {
                    // What it spent today before an outage comes on top.
                    let ids = steps.iter().map(|s| s.s("id")).collect::<Vec<_>>();
                    let before = self.used(&ids, project, since)?;
                    // Taken up again from another step, a bundle keeps one grant.
                    let key = if t.has("bundle") { t.s("bundle") } else { id };
                    ledger[project][key] = json!({"usd":before+(limit-past).max(0.),"steps":ids});
                    write_json(&file, &ledger)?;
                    self.said.remove(project);
                    log(&format!(
                        "{}{id} · {project} · {}",
                        tr(if kind == "again" {
                            "Resumed "
                        } else {
                            "Started "
                        }),
                        one_line(t.s("title"), 120)
                    ));
                    // The place it takes shows on the next event.
                    if self.full(project, &due)? {
                        break;
                    }
                }
                // No place on this machine. The end of a run is an event.
                Ok(None) => break,
                Err(e) => log(&format!("{id} · {}", local_error(&e.to_string()))),
            }
        }
        Ok(())
    }
    /// A request whose watch ended with the machine is watched again, once for
    /// each start of the service. One that a person has to settle is left alone.
    fn merge(&self) -> Result<()> {
        let page = self.c.list(json!({"state":"approval","limit":100}))?;
        for t in page["tickets"].list() {
            let id = t.s("id");
            if t["point"]["kind"] != "forge"
                || !t["point"].has("until")
                || t["claim"]["device"] != self.c.device()
                || !jobs::running(&self.c, id)?.is_null()
                || self
                    .c
                    .recipe(t.s("project"))
                    .map_or(true, |r| r["merge"] == "person")
            {
                continue;
            }
            let permit =
                jobs::dir(&self.c, id)?.join(format!("merge-{}-{}", t.i("rev"), self.since));
            if permit.exists() {
                continue;
            }
            if jobs::when_free(&self.c, t, &permit, &json!({"sync":true}))?.is_some() {
                log(&format!("{}{id}", tr("Merging ")))
            }
        }
        Ok(())
    }
    /// Whether nothing more can start. `due` holds the tickets that wait for a
    /// place: one that runs has not claimed its own yet.
    fn full(&self, project: &str, due: &[(&V, &str)]) -> Result<bool> {
        let me = self.c.me()?;
        let places = me["projects"]
            .list()
            .iter()
            .find(|p| p["id"] == project)
            .map_or(1, |p| p["parallel"].as_i64().unwrap_or(1));
        let page = self
            .c
            .list(json!({"project":project,"state":"working,review,landing","limit":60}))?;
        // What a person does by hand takes no place.
        let claimed = page["tickets"].list();
        let mut busy = claimed.iter().filter(|t| !t["claim"].b("manual")).count() as i64;
        for (t, _) in due {
            if !claimed.iter().any(|c| c["id"] == t["id"]) && jobs::taken(&self.c, t.s("id"))? {
                busy += 1
            }
        }
        Ok(busy >= places)
    }
    fn pass(&mut self) -> Result<()> {
        self.next = None;
        for id in jobs::sweep(&self.c)? {
            log(&format!("{}{id}", tr("Interrupted, freed ")))
        }
        let me = self.c.me()?;
        if me.b("paused") {
            self.say("", tr("Launches are paused.").into());
            return Ok(());
        }
        self.said.remove("");
        let account = me["actor"].s("account").to_owned();
        let data = alerts::feed(&self.c, &self.cursor, 4500, &V::Null, false)?;
        if data.has("rows") {
            self.rows = data["rows"].list().to_vec();
            self.cursor = data.s("cursor").to_owned()
        }
        // Work a person has already allowed: an answer, then an approval given
        // while no session was open on this machine.
        let held = self.held()?;
        if !held {
            for task in continuation::resume(&self.c, &self.rows, None)? {
                log(&format!("{}{}", tr("Resumed "), task.s("id")))
            }
        }
        for task in continuation::deliver(&self.c, |_| true, |_| None)? {
            log(&format!("{}{}", tr("Delivering "), task.s("id")))
        }
        self.merge()?;
        if held {
            return Ok(());
        }
        for project in self.c.links()?.into_keys() {
            if !me["projects"]
                .list()
                .iter()
                .any(|p| p["id"] == project && p["role"] != "reader")
            {
                continue;
            }
            match self.c.recipe(&project) {
                Ok(r) if r.b("autoStart") => self.start(&project, &r, &account)?,
                Ok(_) => {}
                Err(e) => self.say(
                    &project,
                    format!("{project} · {}", local_error(&e.to_string())),
                ),
            }
        }
        Ok(())
    }
}
/// The binary was replaced by an update: the next one starts in its place.
fn replaced() -> bool {
    fs::read_link("/proc/self/exe").is_ok_and(|p| p.to_string_lossy().ends_with(" (deleted)"))
}
pub(crate) fn run(c: Client) -> Result<()> {
    let lease = rusqlite::Connection::open(c.root.join("service.sqlite"))?;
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
        said: BTreeMap::new(),
    };
    let mut failures = 0u32;
    loop {
        let event = match s.next {
            Some(at) => match rx.recv_timeout(Duration::from_millis((at - now()).max(0) as u64)) {
                Ok(e) => e,
                Err(RecvTimeoutError::Timeout) => Event::Refresh,
                Err(e) => return Err(e.into()),
            },
            None => rx.recv()?,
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
        match s.pass() {
            Ok(()) => failures = 0,
            Err(e) => {
                s.say("error", local_error(&e.to_string()));
                failures = (failures + 1).min(6);
                s.wake(now() + (1000 << failures))
            }
        }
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
    let exe = current_exe()?;
    // The tickets it starts are processes of their own: they outlive a
    // restart of the service.
    Ok(format!(
        "[Unit]\nDescription=Claude Relais, starts the tickets that were asked for\nStartLimitIntervalSec=300\nStartLimitBurst=5\n\n[Service]\nExecStart={} service run\n{vars}Restart=always\nRestartSec=5\nKillMode=process\n\n[Install]\nWantedBy=default.target\n",
        quoted(&exe.to_string_lossy())?
    ))
}
fn automatic(c: &Client) -> Result<Vec<String>> {
    let mut on = vec![];
    for id in c.links()?.into_keys() {
        if c.recipe(&id).is_ok_and(|r| r.b("autoStart")) {
            on.push(id)
        }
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
            let projects = automatic(c)?;
            let mut hints = vec![];
            if projects.is_empty() {
                hints.push(tr("No project starts its tickets alone yet: claude-relais init --auto-start --day-budget 20").to_owned())
            }
            if installed && !lingers {
                hints.push(format!(
                    "{}loginctl enable-linger",
                    tr("To keep it running with no session open, and after a restart: ")
                ))
            }
            if !config::machine()?.b("dedicated") {
                hints.push(tr("On a device that is not dedicated, an agent waits for you at its first permission.").to_owned())
            }
            Ok(
                json!({"installed":installed,"active":active,"lingers":lingers,"profile":c.name,"projects":projects,"hints":hints}),
            )
        }
        _ => bail!("claude-relais service install | status | remove | run"),
    }
}
