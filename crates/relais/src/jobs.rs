//! Machine-wide admission and cancellation. A stale PID never authorizes a
//! signal. Jobs survive the foreground terminal, preserving an explicit
//! handoff to the user's Questions companion.
use crate::{agent, client::Client, common::*, config::State, ipc, process::Cancel};
use rusqlite::{params, Connection, TransactionBehavior};
use std::os::{
    fd::{AsRawFd, BorrowedFd},
    unix::process::CommandExt,
};
use std::sync::{mpsc, Arc, Condvar, Mutex};

/// How long a claim gives no sign before another ticket may take its place. The
/// stores count the same.
pub(crate) const SILENCE: Duration = Duration::from_secs(600);
pub(crate) fn dir(c: &State, id: &str) -> Result<PathBuf> {
    let path = c.root.join("jobs").join(ticket_id(id)?);
    private_dir(&path)?;
    Ok(path)
}
pub(crate) fn marker(c: &State, id: &str) -> Result<PathBuf> {
    Ok(dir(c, id)?.join("running.json"))
}
pub(crate) fn stamp(pid: i64) -> Option<String> {
    fs::read_to_string(format!("/proc/{pid}/stat"))
        .ok()?
        .rsplit(") ")
        .next()?
        .split_whitespace()
        .nth(19)
        .map(str::to_owned)
}
pub(crate) fn alive(record: &V) -> bool {
    let pid = record.i("pid");
    (2..=i32::MAX as i64).contains(&pid)
        && unsafe { libc::kill(pid as i32, 0) } == 0
        && (!record["stamp"].is_string() || stamp(pid).as_deref() == record["stamp"].as_str())
}
fn active(path: &Path) -> Result<V> {
    let data = read_json(path, V::Null)?;
    Ok(if alive(&data) { data } else { V::Null })
}
pub(crate) fn running(c: &State, id: &str) -> Result<V> {
    active(&marker(c, id)?)
}
pub(crate) fn wait_idle(c: &State, id: &str, limit: Duration) -> Result<()> {
    let path = marker(c, id)?;
    let (tx, rx) = mpsc::channel();
    let _watch = ipc::listen(&path, move || {
        let _ = tx.send(());
    })?;
    let timer = Instant::now();
    while timer.elapsed() < limit && active(&path)?.is_object() {
        if rx
            .recv_timeout(limit.saturating_sub(timer.elapsed()))
            .is_err()
        {
            break;
        }
    }
    Ok(())
}
pub(crate) fn slots<T>(c: &State, run: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
    private_dir(&c.home)?;
    let mut db = Connection::open(c.home.join("runtime.sqlite"))?;
    db.busy_timeout(Duration::from_secs(5))?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS slots(path TEXT PRIMARY KEY NOT NULL); CREATE TABLE IF NOT EXISTS starting(path TEXT PRIMARY KEY NOT NULL,pid INTEGER NOT NULL,stamp TEXT);")?;
    let out = run(&tx)?;
    tx.commit()?;
    Ok(out)
}
/// Runs allowed at once on this machine, from the profile settings.
fn limit(c: &State) -> Result<i64> {
    Ok(c.recipe("")?.i("maxRuns"))
}
fn available(db: &Connection, path: &str, limit: i64) -> Result<bool> {
    let mut n = 0;
    for row in crate::store::all(db, "SELECT path FROM slots", [])? {
        if active(Path::new(row.s("path")))?.is_object() {
            n += 1
        } else {
            db.execute("DELETE FROM slots WHERE path=?", [row.s("path")])?;
        }
    }
    for row in crate::store::all(db, "SELECT path,pid,stamp FROM starting", [])? {
        if alive(&row) {
            if row["path"] == path {
                return Ok(false);
            }
            n += 1
        } else {
            db.execute("DELETE FROM starting WHERE path=?", [row.s("path")])?;
        }
    }
    Ok(n < limit)
}
/// The process that was started for this ticket and has not taken its place yet.
fn starting(db: &Connection, path: &str) -> Result<bool> {
    let rows = crate::store::all(db, "SELECT path,pid,stamp FROM starting", [])?;
    Ok(rows.iter().any(|row| row["path"] == path && alive(row)))
}
/// Another process works on this ticket here, or is about to.
pub(crate) fn taken(c: &State, id: &str) -> Result<bool> {
    let path = marker(c, id)?;
    slots(c, |db| {
        Ok(active(&path)?.is_object() || starting(db, &path.to_string_lossy())?)
    })
}
/// How many launches of a kind a ticket has had: each leaves its permit.
pub(crate) fn permits(c: &State, id: &str, kind: &str) -> Result<usize> {
    let kind = format!("{kind}-");
    let named = |p: &PathBuf| {
        p.file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with(&kind))
    };
    Ok(files(dir(c, id)?)?.iter().filter(|p| named(p)).count())
}
pub(crate) fn can_launch(c: &State, id: &str) -> Result<bool> {
    let path = marker(c, id)?;
    let most = limit(c)?;
    slots(c, |db| {
        Ok(!path.exists() && available(db, &path.to_string_lossy(), most)?)
    })
}
pub(crate) fn interrupt(c: &State, id: &str) -> Result<bool> {
    let record = running(c, id)?;
    if record.is_null() {
        return Ok(false);
    }
    let pid = record.i("pid");
    check!(
        record["stamp"].is_string() && stamp(pid).as_deref() == record["stamp"].as_str(),
        409,
        "Stop the process in its terminal"
    );
    check!(
        unsafe { libc::kill(pid as i32, libc::SIGTERM) } == 0,
        409,
        "Stop the process in its terminal"
    );
    Ok(true)
}
fn free(c: &State, path: &Path, manual: bool) -> Result<()> {
    slots(c, |db| {
        if manual {
            check!(active(path)?.is_null(), 409, "The job is still active")
        }
        db.execute(
            "DELETE FROM slots WHERE path=?",
            [path.to_string_lossy().as_ref()],
        )?;
        ipc::forget(path);
        Ok(())
    })?;
    ipc::signal(&c.home.join("capacity.changed"));
    Ok(())
}
pub(crate) fn unmark(c: &State, id: &str) -> Result<()> {
    free(c, &marker(c, id)?, true)
}
/// Jobs that died without a word: a reboot, a crash, a kill. Their tickets
/// would hold a place until someone noticed. This device only speaks for what
/// it has claimed itself, and the work of a person has no process to look for.
/// The review and the delivery of that work have one.
pub(crate) fn sweep(c: &Client) -> Result<Vec<String>> {
    let mut found = vec![];
    for folder in files(c.root.join("jobs"))? {
        let path = folder.join("running.json");
        let id = folder.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if !path.exists() || ticket_id(id).is_err() || taken(c, id)? {
            continue;
        }
        let Ok(t) = c.ticket(id) else { continue };
        if !crate::common::active(&t)
            || t["claim"]["device"] != c.device()
            || t["claim"].b("manual") && t["state"] == "working"
        {
            let _ = unmark(c, id);
            continue;
        }
        // Its worktree may be gone too: the ticket is freed all the same.
        let freed = agent::recover(c, &t).or_else(|_| {
            let text = tr("Process stopped. Inspect the worktree and use go.");
            c.change(&t, "incident", json!({"text":text}))
        });
        if freed.is_ok() {
            found.push(id.to_owned())
        }
    }
    Ok(found)
}
pub(crate) struct Lock {
    state: State,
    path: PathBuf,
    pub token: Cancel,
    _signals: crate::process::Signals,
}
impl Lock {
    pub fn take(c: &State, t: &V) -> Result<Self> {
        let id = t.s("id");
        let path = marker(c, id)?;
        let pid = std::process::id() as i64;
        let token = Cancel::default();
        let signals = token.signals()?;
        let most = limit(c)?;
        slots(c, |db| {
            if path.exists() {
                check!(
                    active(&path)?.is_null(),
                    409,
                    "This ticket is already running here."
                );
                return Err(fault(
                    409,
                    format!("{}{id}", tr("Execution interrupted. Use recover ")),
                ));
            }
            let name = path.to_string_lossy();
            db.execute(
                "DELETE FROM starting WHERE path=? AND pid=?",
                params![name.as_ref(), pid],
            )?;
            check!(
                !starting(db, &name)?,
                409,
                "This ticket is already running here."
            );
            check!(
                available(db, &name, most)?,
                409,
                "This machine already runs as many jobs as its settings allow"
            );
            db.execute("INSERT INTO slots(path) VALUES(?)", [name.as_ref()])?;
            write_json(
                &path,
                &json!({"pid":pid,"stamp":stamp(pid),"project":t["project"]}).compact(),
            )
        })?;
        Ok(Self {
            state: c.clone(),
            path,
            token,
            _signals: signals,
        })
    }
}
impl Drop for Lock {
    fn drop(&mut self) {
        let _ = free(&self.state, &self.path, false);
    }
}

#[derive(Clone, Default)]
pub(crate) struct Done(Arc<(Mutex<Option<i32>>, Condvar)>);
impl Done {
    pub fn wait(&self, limit: Duration) -> Option<i32> {
        *self
            .0
             .1
            .wait_timeout_while(self.0 .0.lock().unwrap(), limit, |v| v.is_none())
            .unwrap()
            .0
    }
}
pub(crate) struct Task {
    pub data: V,
    pub done: Done,
}
pub(crate) fn detached(c: &State, t: &V, cwd: Option<&Path>, options: &V) -> Result<Task> {
    let id = ticket_id(t.s("id"))?;
    check!(running(c, &id)?.is_null(), 409, "Work already in progress");
    let file = dir(c, &id)?.join("launcher.log");
    let log = fs::OpenOptions::new()
        .append(true)
        .create(true)
        .open(&file)?;
    let mut cmd = Command::new(current_exe()?);
    if options.b("land") {
        cmd.args(["land", &id]);
    } else if options.b("sync") {
        cmd.args(["sync", &id]);
    } else if options.b("bundle") && t.has("bundle") {
        cmd.args(["bundle", t.s("bundle"), "--start", "--from", &id]);
    } else {
        cmd.args(["go", &id]);
    }
    if options.b("retry") {
        cmd.arg("--retry");
    }
    cmd.arg("--expected-rev").arg(t.i("rev").to_string());
    if let Some(b) = options["budget"].as_f64() {
        cmd.arg("--budget").arg(b.to_string());
    }
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    cmd.env_remove("RELAIS_CHILD")
        .env("RELAIS_MANAGED", "1")
        .env("RELAIS_PROFILE", &c.name)
        .env("RELAIS_HOME", &c.home)
        .env_remove("RELAIS_INLINE_REV")
        .env_remove("RELAIS_ALERT_TTY");
    if let Some(portal) = crate::session::LEAD_PORTAL.get() {
        cmd.env("RELAIS_PORTAL", portal);
    }
    if let Some(name) = options["portal"].as_str() {
        cmd.env("RELAIS_PORTAL", name);
    }
    let inline = options["edit"].is_object();
    if inline {
        cmd.env("RELAIS_INLINE_REV", format!("{id}:{}", t.i("rev")));
    }
    cmd.stdin(if inline {
        Stdio::piped()
    } else {
        Stdio::null()
    })
    .stdout(log.try_clone()?)
    .stderr(log);
    let tty = if io::stderr().is_terminal() {
        cmd.env("RELAIS_ALERT_TTY", "3").env("RELAIS_ALERTS", "1");
        if env::var_os("RELAIS_DESK").is_none() {
            cmd.env("RELAIS_DESK", "1");
        }
        Some(unsafe { BorrowedFd::borrow_raw(2) }.try_clone_to_owned()?)
    } else {
        None
    };
    let raw = tty.as_ref().map(AsRawFd::as_raw_fd);
    // Only async-signal-safe syscalls are allowed between fork and exec.
    unsafe {
        cmd.pre_exec(move || {
            if libc::setsid() == -1 {
                return Err(io::Error::last_os_error());
            }
            if let Some(fd) = raw {
                if libc::dup2(fd, 3) < 0 || libc::fcntl(3, libc::F_SETFD, 0) < 0 {
                    return Err(io::Error::last_os_error());
                }
            }
            Ok(())
        });
    }
    let mut child = cmd.spawn()?;
    let pid = child.id() as i64;
    if inline {
        if let Some(mut input) = child.stdin.take() {
            let _ = input.write_all(options["edit"].to_string().as_bytes());
        }
    }
    let done = Done::default();
    let marker = done.clone();
    std::thread::spawn(move || {
        let code = child.wait().ok().and_then(|s| s.code()).unwrap_or(1);
        *marker.0 .0.lock().unwrap() = Some(code);
        marker.0 .1.notify_all();
    });
    Ok(Task {
        data: json!({"id":id,"pid":pid,"file":file}),
        done,
    })
}
/// Acquire capacity before consuming a single-use resume grant.
pub(crate) fn when_free(c: &State, t: &V, permit: &Path, options: &V) -> Result<Option<Task>> {
    let path = marker(c, t.s("id"))?;
    let most = limit(c)?;
    slots(c, |db| {
        let name = path.to_string_lossy();
        if path.exists() || !available(db, &name, most)? {
            return Ok(None);
        }
        let _file = fs::File::create_new(permit)?;
        let task = match detached(c, t, None, options) {
            Ok(task) => task,
            Err(e) => {
                ipc::forget(permit);
                return Err(e);
            }
        };
        let pid = task.data.i("pid");
        db.execute(
            "INSERT INTO starting(path,pid,stamp) VALUES(?,?,?)",
            params![name.as_ref(), pid, stamp(pid)],
        )?;
        Ok(Some(task))
    })
}
