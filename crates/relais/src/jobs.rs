//! Machine-wide admission and cancellation. A stale PID never authorizes a
//! signal. Jobs survive the foreground terminal, preserving an explicit
//! handoff to the user's Questions companion.
use crate::{
    agent, backlog, client::Client, common::*, config::State, continuation, desk::service,
    dossier::unheard, git, halt, ipc, process::Cancel,
};
use rusqlite::{params, Connection, TransactionBehavior};
use std::collections::BTreeSet;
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
/// What the system says of a process, from its state on.
fn standing(pid: i64) -> Option<String> {
    let all = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    Some(all.rsplit(") ").next()?.to_owned())
}
pub(crate) fn stamp(pid: i64) -> Option<String> {
    let said = standing(pid)?;
    said.split_whitespace().nth(19).map(str::to_owned)
}
/// A process that was killed stays on the list until the one it belongs to has
/// read how it ended. In some containers nobody ever does.
fn ended(pid: i64) -> bool {
    standing(pid).is_some_and(|said| said.starts_with(['Z', 'X']))
}
/// What tells this run of the machine from the one before, where it says so.
fn boot() -> Option<String> {
    let id = fs::read_to_string("/proc/sys/kernel/random/boot_id").ok()?;
    Some(id.trim().to_owned())
}
/// Whether the machine has started again since. An earlier release does not say
/// in its marks which run of it they date from.
fn older(mark: &V) -> bool {
    mark["boot"].is_string() && boot().is_some_and(|id| mark["boot"] != id)
}
/// Whether the machine itself went down under the job that held this ticket.
pub(crate) fn unplugged(c: &State, id: &str) -> Result<bool> {
    let path = marker(c, id)?;
    let mark = read_json(&path, V::Null)?;
    Ok(path.exists() && (mark.is_null() || older(&mark)))
}
pub(crate) fn alive(record: &V) -> bool {
    let pid = record.i("pid");
    (2..=i32::MAX as i64).contains(&pid)
        && unsafe { libc::kill(pid as i32, 0) } == 0
        && (!record["stamp"].is_string() || stamp(pid).as_deref() == record["stamp"].as_str())
        && !ended(pid)
        && !older(record)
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
    db.busy_timeout(crate::store::PATIENCE)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS slots(path TEXT PRIMARY KEY NOT NULL); CREATE TABLE IF NOT EXISTS starting(path TEXT PRIMARY KEY NOT NULL,pid INTEGER NOT NULL,stamp TEXT); CREATE TABLE IF NOT EXISTS delivering(path TEXT PRIMARY KEY NOT NULL,pid INTEGER NOT NULL,stamp TEXT); CREATE TABLE IF NOT EXISTS waiting(path TEXT PRIMARY KEY NOT NULL,pid INTEGER NOT NULL,stamp TEXT);")?;
    let out = run(&tx)?;
    tx.commit()?;
    Ok(out)
}
/// Runs allowed at once on this machine, from the profile settings.
fn limit(c: &State) -> Result<i64> {
    Ok(c.recipe("")?.i("maxRuns"))
}
/// How many processes wait in one of these lists: those that were started and
/// have not taken their ticket yet, or those that want their place back.
fn launched(db: &Connection, table: &str) -> Result<i64> {
    let mut n = 0;
    for row in crate::store::all(db, &format!("SELECT path,pid,stamp FROM {table}"), [])? {
        if alive(&row) {
            n += 1
        } else {
            db.execute(
                &format!("DELETE FROM {table} WHERE path=?"),
                [row.s("path")],
            )?;
        }
    }
    Ok(n)
}
/// The agents of this machine, those that are starting included.
fn used(db: &Connection) -> Result<i64> {
    let mut n = launched(db, "starting")?;
    for row in crate::store::all(db, "SELECT path FROM slots", [])? {
        if active(Path::new(row.s("path")))?.is_object() {
            n += 1
        } else {
            db.execute("DELETE FROM slots WHERE path=?", [row.s("path")])?;
        }
    }
    Ok(n)
}
/// How many requests a device begins to ask about at once: they wait for no
/// place, and a service that starts may have many to catch up with.
const LOOKS: i64 = 3;
/// How many more agents may start now. The work under way goes before them: a
/// place that one of its jobs wants back is not for a new one.
fn free_places(db: &Connection, limit: i64) -> Result<i64> {
    Ok(limit - used(db)? - launched(db, "waiting")?)
}
/// Gives one of the places of this machine to the agent of a ticket.
fn place(db: &Connection, path: &str, limit: i64) -> Result<()> {
    check!(
        !starting(db, path)? && used(db)? < limit,
        409,
        "This machine already runs as many jobs as its settings allow"
    );
    db.execute("INSERT INTO slots(path) VALUES(?)", [path])?;
    Ok(())
}
/// Takes a place for a session, in a process that has none or has left its own.
pub(crate) fn seat(c: &State, id: &str) -> Result<()> {
    let path = marker(c, id)?;
    let most = limit(c)?;
    slots(c, |db| {
        let name = path.to_string_lossy();
        if crate::store::exists(db, "SELECT 1 FROM slots WHERE path=?", [name.as_ref()])? {
            return Ok(());
        }
        place(db, &name, most)
    })
}
/// Takes a place again for the agent of a ticket that had left its own, as soon as
/// there is one: no new agent starts by itself before that.
pub(crate) fn back(c: &State, id: &str, stop: &Cancel) -> Result<()> {
    let path = marker(c, id)?;
    let name = path.to_string_lossy();
    let pid = std::process::id() as i64;
    let done = loop {
        match seat(c, id) {
            Err(e) if status(&e) == 409 => {}
            done => break done,
        }
        let asked = slots(c, |db| enlist(db, "waiting", &name, pid));
        let waits = || crate::forge::rest(stop, Duration::from_secs(2));
        if let Err(e) = asked.and_then(|_| waits()) {
            break Err(e);
        }
    };
    slots(c, |db| {
        Ok(db.execute("DELETE FROM waiting WHERE path=?", [name.as_ref()])?)
    })?;
    done
}
/// Leaves the place of an agent whose work is approved: another one may start
/// while it is merged, then deployed.
pub(crate) fn leave(c: &State, id: &str) -> Result<()> {
    let path = marker(c, id)?;
    let left = slots(c, |db| {
        let name = path.to_string_lossy();
        Ok(db.execute("DELETE FROM slots WHERE path=?", [name.as_ref()])?)
    })?;
    if left > 0 {
        ipc::signal(&c.home.join("capacity.changed"))
    }
    Ok(())
}
/// Whether the agent of a ticket has one.
pub(crate) fn seated(c: &State, id: &str) -> Result<bool> {
    let path = marker(c, id)?;
    slots(c, |db| {
        let name = path.to_string_lossy();
        crate::store::exists(db, "SELECT 1 FROM slots WHERE path=?", [name.as_ref()])
    })
}
/// How many more agents this machine takes now.
pub(crate) fn room(c: &State) -> Result<i64> {
    let most = limit(c)?;
    slots(c, |db| free_places(db, most))
}
/// The process that was started for this ticket and has not taken its place yet.
fn starting(db: &Connection, path: &str) -> Result<bool> {
    let rows = crate::store::all(
        db,
        "SELECT path,pid,stamp FROM starting UNION ALL SELECT path,pid,stamp FROM delivering",
        [],
    )?;
    Ok(rows.iter().any(|row| row["path"] == path && alive(row)))
}
/// Another process works on this ticket here, or is about to.
pub(crate) fn taken(c: &State, id: &str) -> Result<bool> {
    let path = marker(c, id)?;
    slots(c, |db| {
        Ok(active(&path)?.is_object() || starting(db, &path.to_string_lossy())?)
    })
}
/// The same, or the mark of one that is gone: nothing else starts it before that
/// is cleared.
pub(crate) fn held(c: &State, id: &str) -> Result<bool> {
    Ok(marker(c, id)?.exists() || taken(c, id)?)
}
/// Whether that process may still spend something, if there is one. What only
/// waits for a host does not, unless its agent goes on after a conflict, nor does
/// a deployment.
pub(crate) fn engaged(c: &State, id: &str) -> Result<Option<bool>> {
    let path = marker(c, id)?;
    slots(c, |db| {
        if starting(db, &path.to_string_lossy())? {
            return Ok(Some(true));
        }
        let now = active(&path)?;
        let spends = || !now.b("paid") && (now.b("agent") || !now.b("idle"));
        Ok(now.is_object().then(spends))
    })
}
/// Says something of this process to the others.
fn tell(c: &State, id: &str, key: &str, now: V) -> Result<()> {
    let own = running(c, id)?;
    if own.i("pid") == std::process::id() as i64 && own[key] != now {
        write_json(marker(c, id)?, &own.with(json!({(key):now})).compact())?;
        ipc::signal(&c.home.join("capacity.changed"))
    }
    Ok(())
}
/// Says of this process whether it only waits for a host. Nothing is lost then
/// if someone cuts it short, and what was set aside for it may go to another
/// ticket.
pub(crate) fn idle(c: &State, id: &str, now: bool) -> Result<()> {
    tell(c, id, "idle", json!(now.then_some(true)))
}
/// The same for a deployment, which may last for hours: its agent has ended. It
/// is not cut short for all that.
pub(crate) fn paid(c: &State, id: &str) -> Result<()> {
    tell(c, id, "paid", json!(true))
}
/// Says of this process that it only plays the checks of a finished work again. What
/// is said of its ticket after the revision `since` is for a session.
pub(crate) fn checks(c: &State, id: &str, since: i64) -> Result<()> {
    tell(c, id, "checks", json!(since))
}
/// Says of this process that it has taken a delivery back to work: whoever did that
/// work by hand counts on it, and would not know that it is gone.
pub(crate) fn reopens(c: &State, id: &str) -> Result<()> {
    tell(c, id, "reopens", json!(true))
}
/// Ends the process that only waits for the host of a request, once nothing is
/// left to do with that request. One that has begun to merge or to deploy goes
/// on, and so does any other work on the ticket.
pub(crate) fn unwatch(c: &State, id: &str) -> Result<()> {
    let record = running(c, id)?;
    if record.b("idle") {
        terminate(&record)?;
        wait_idle(c, id, Duration::from_secs(10))?
    }
    Ok(())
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
fn steps(c: &State, bundle: &str) -> PathBuf {
    c.root.join("jobs").join(bundle).join("steps.json")
}
/// What tells this process from any other.
fn own() -> V {
    let pid = std::process::id() as i64;
    json!({"pid":pid,"stamp":stamp(pid)})
}
/// This process works through the steps of a bundle. Between two of them it
/// holds no ticket, and nothing else would show it.
pub(crate) fn walks(c: &State, bundle: &str) -> Result<()> {
    write_json(steps(c, bundle), &own())
}
pub(crate) fn walked(c: &State, bundle: &str) -> Result<bool> {
    Ok(alive(&read_json(steps(c, bundle), V::Null)?))
}
/// Whether this release has worked on a bundle here. An earlier one asked for
/// its first step alone, then went on with the others all the same.
pub(crate) fn begun(c: &State, bundle: &str) -> bool {
    steps(c, bundle).exists()
}
/// One of its steps was started on its own.
pub(crate) fn begins(c: &State, bundle: &str) -> Result<()> {
    if begun(c, bundle) {
        return Ok(());
    }
    write_json(steps(c, bundle), &json!({}))
}
const ON: &str = "RELAIS_ON";
/// The ticket that this process was launched to build on, if it was for this one.
pub(crate) fn built_on(id: &str) -> Option<String> {
    let on = envvar(ON);
    let on = on.strip_prefix(id)?.strip_prefix('/')?;
    ticket_id(on).ok()
}
const PERMIT: &str = "RELAIS_PERMIT";
/// The permit that this process was launched with, if it was for this ticket.
pub(crate) fn permit(c: &State, id: &str) -> Result<Option<PathBuf>> {
    let own = envvar(PERMIT);
    let name = own.strip_prefix(id).and_then(|name| name.strip_prefix('/'));
    let name = name.filter(|name| re!("^[a-zA-Z0-9.-]+$").is_match(name));
    name.map(|name| Ok(dir(c, id)?.join(name))).transpose()
}
/// How long a launch that did nothing waits before the next one, at first.
pub(crate) fn pause() -> i64 {
    envvar("RELAIS_TEST_RETRY_MS").parse().unwrap_or(60_000)
}
const REFUSED: &str = "refused.json";
/// What a launch says when another one took its place or its files.
const FASTER: [&str; 3] = [
    "This project already runs as many tickets as it allows",
    "Another ticket changes the same files: ",
    "This machine already runs as many jobs as its settings allow",
];
/// Whether these words say that no place is left, on this machine or in a project.
pub(crate) fn full(why: &str) -> bool {
    [FASTER[0], FASTER[2]].iter().any(|text| why.contains(text))
}
/// When a launch that did nothing may be tried again, and why it was refused:
/// the ticket had just been taken, a place had gone, a network was down. Its
/// permit is given back once its process has ended with the ticket as it was.
/// The wait grows each time.
pub(crate) fn retry(c: &Client, t: &V, launch: &str) -> Result<V> {
    let id = t.s("id");
    let folder = dir(c, id)?;
    let (file, permit) = (folder.join(REFUSED), folder.join(launch));
    let mut before = read_json(&file, V::Null)?;
    if before["launch"] != launch {
        before = V::Null
    }
    if !permit.exists() || taken(c, id)? {
        return Ok(before);
    }
    // Nobody writes it any more. An earlier release may have left it empty.
    let owner = read_json(&permit, V::Null).unwrap_or_default();
    if alive(&owner) || c.ticket(id)?["rev"] != t["rev"] {
        return Ok(before);
    }
    if !owner.has("pid") && !alive(&owner["by"]) {
        // Whoever began it was cut short before it had a process: nothing failed.
        ipc::forget(&permit);
        return Ok(before);
    }
    // What this launch wrote, and nothing of those before it.
    let log = fs::read(folder.join("launcher.log")).unwrap_or_default();
    let said = String::from_utf8_lossy(log.get(owner.i("log") as usize..).unwrap_or(&[]));
    // Its own last words, which may quote several lines of git.
    let last = said.rsplit("Relais · ").next().unwrap_or_default().trim();
    let why = if last.is_empty() {
        tr("stopped without a word").to_owned()
    } else {
        one_line(last, 300)
    };
    // Someone else was faster, which is no failure: the list says when its turn
    // comes again.
    let raced = FASTER.iter().any(|text| why.contains(tr(text)));
    let races = if raced { before.i("races") + 1 } else { 0 };
    let tries = before.i("tries") + i64::from(!raced);
    let wait = match races {
        0 => pause() * [1, 5, 30][(tries - 1).clamp(0, 2) as usize],
        1 => 0,
        _ => pause(),
    };
    let refused = json!({"launch":launch,"tries":tries,"races":races,"at":now()+wait,"why":why});
    write_json(&file, &refused)?;
    ipc::forget(&permit);
    Ok(refused)
}
/// The launches that were refused and wait to be tried again.
pub(crate) fn refused(c: &State) -> Result<Vec<(String, V)>> {
    let mut all = vec![];
    for folder in files(c.root.join("jobs"))? {
        let refused = read_json(folder.join(REFUSED), V::Null)?;
        let id = folder.file_name().unwrap_or_default().to_string_lossy();
        if refused.i("at") > now() {
            all.push((id.into_owned(), refused))
        }
    }
    Ok(all)
}
/// Has a ticket tried again at once, and its request watched again: what stopped
/// its launches is settled.
pub(crate) fn forgive(c: &State, id: &str) -> Result<()> {
    for file in files(dir(c, id)?)? {
        let name = file.file_name().unwrap_or_default().to_string_lossy();
        if name == REFUSED || name.starts_with("merge-") {
            ipc::forget(&file)
        }
    }
    Ok(())
}
pub(crate) fn can_launch(c: &State, id: &str) -> Result<bool> {
    let path = marker(c, id)?;
    let most = limit(c)?;
    slots(c, |db| {
        let name = path.to_string_lossy();
        Ok(!path.exists() && !starting(db, &name)? && free_places(db, most)? > 0)
    })
}
pub(crate) fn interrupt(c: &State, id: &str) -> Result<bool> {
    let record = running(c, id)?;
    if record.is_null() {
        return Ok(false);
    }
    terminate(&record)?;
    Ok(true)
}
fn terminate(record: &V) -> Result<()> {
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
    Ok(())
}
fn free(c: &State, path: &Path, manual: bool) -> Result<()> {
    let freed = slots(c, |db| {
        if manual {
            check!(active(path)?.is_null(), 409, "The job is still active")
        }
        let places = db.execute(
            "DELETE FROM slots WHERE path=?",
            [path.to_string_lossy().as_ref()],
        )?;
        let marked = path.exists();
        ipc::forget(path);
        Ok(marked || places > 0)
    })?;
    // Said when nothing has changed, it would have the service look again at once,
    // for as long as the store refuses what it does then.
    if freed {
        ipc::signal(&c.home.join("capacity.changed"))
    }
    Ok(())
}
/// Leaves the mark of a job that ends here, as if it had been cut: `sweep` frees its
/// ticket once the store answers.
fn abandon(c: &State, path: &Path) -> Result<()> {
    slots(c, |db| {
        let name = path.to_string_lossy();
        db.execute("DELETE FROM slots WHERE path=?", [name.as_ref()])?;
        write_json(path, &read_json(path, V::Null)?.with(json!({"pid":0})))
    })?;
    ipc::signal(&c.home.join("capacity.changed"));
    Ok(())
}
pub(crate) fn unmark(c: &State, id: &str) -> Result<()> {
    free(c, &marker(c, id)?, true)
}
/// The folder of a ticket, held by the one process that works on it there.
pub(crate) struct Alone(fs::File);
impl Drop for Alone {
    /// A process that was just being started has a copy of it, which would hold it
    /// for a moment more.
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}
/// Has this process alone put right what a job that is gone has left of a ticket:
/// two at once would undo each other in its worktree. Nothing when another one
/// still does after that long. A full disk has no room for a file made for that.
fn alone(c: &State, id: &str, limit: Duration) -> Result<Option<Alone>> {
    let (folder, from) = (fs::File::open(dir(c, id)?)?, Instant::now());
    while let Err(fs::TryLockError::WouldBlock) = folder.try_lock() {
        if from.elapsed() >= limit {
            return Ok(None);
        }
        std::thread::sleep(Duration::from_millis(50))
    }
    Ok(Some(Alone(folder)))
}
fn busy() -> anyhow::Error {
    fault(409, "Another command already frees this ticket.")
}
/// The same for a person, who waits for the other one.
pub(crate) fn settle(c: &State, id: &str) -> Result<Alone> {
    alone(c, id, Duration::from_secs(60))?.ok_or_else(busy)
}
/// The tickets that hold the mark of a job which is gone.
pub(crate) fn gone(c: &State) -> Result<BTreeSet<String>> {
    let mut all = BTreeSet::new();
    for folder in files(c.root.join("jobs"))? {
        let (id, mark) = (folder.file_name(), folder.join("running.json"));
        let id = id.and_then(|name| name.to_str()).unwrap_or("");
        // One that cannot be read is no reason to miss the others.
        let over = || active(&mark).map_or(true, |job| job.is_null());
        if ticket_id(id).is_ok() && mark.exists() && over() {
            all.insert(id.to_owned());
        }
    }
    Ok(all)
}
/// Jobs that died without a word: a reboot, a crash, a kill. Their tickets
/// would hold a place until someone noticed. This device only speaks for what
/// it has claimed itself, and the work of a person has no process to look for.
/// The review and the delivery of that work have one. What is left of a delivery
/// that had landed is for the service to take up, where it was. One that could
/// not be looked at comes with the reason.
pub(crate) fn sweep(c: &Client) -> Result<Vec<V>> {
    let mut found = vec![];
    for id in gone(c)? {
        match freed(c, &id) {
            Ok(Some(true)) => found.push(json!({"id":id})),
            Ok(Some(false)) => {}
            // Cut short, the other one would say nothing.
            Ok(None) => found.push(json!({"id":id,"at":now()+pause()})),
            // It is for others now, or they have just changed it.
            Err(e) if matches!(status(&e), 403 | 404 | 409) => {}
            Err(e) => found.push(json!({"id":id,"why":e.to_string()})),
        }
    }
    Ok(found)
}
/// Whether a person has the work of this ticket in hand, and may write in its worktree:
/// no job has taken back what they had finished.
pub(crate) fn in_hand(c: &State, t: &V) -> Result<bool> {
    let job = read_json(marker(c, t.s("id"))?, V::Null).unwrap_or_default();
    Ok(t["claim"].b("manual") && t["state"] == "working" && !job.b("reopens"))
}
/// Whether it was. Nothing when another process does so.
fn freed(c: &Client, id: &str) -> Result<Option<bool>> {
    let Some(_alone) = alone(c, id, Duration::ZERO)? else {
        return Ok(None);
    };
    if !marker(c, id)?.exists() || taken(c, id)? {
        return Ok(Some(false));
    }
    let t = c.ticket(id)?;
    if !crate::common::active(&t)
        || t["claim"]["device"] != c.device()
        || in_hand(c, &t)?
        || continuation::delivers(c, &t)? && service::runs(c)
    {
        unmark(c, id)?;
        return Ok(Some(false));
    }
    interrupted(c, &t).map(Some)
}
/// Frees a ticket whose process is gone, and marks that nothing else stopped it. One
/// that only had its checks played has them played again: the mark of that job says
/// so, or its claim where that mark is lost. A note that came meanwhile is for a
/// session, which reads it first.
fn interrupted(c: &Client, t: &V) -> Result<bool> {
    let id = t.s("id");
    let job = read_json(marker(c, id)?, V::Null).unwrap_or_default();
    // On this machine, a start typed in a terminal leaves no more on its claim.
    let bare = !c.local() && backlog::bare(&t["claim"]);
    let since = job["checks"].as_i64();
    let checks = t["state"] == "working" && (since.is_some() || bare);
    let checks = checks && unheard(&c.get(id)?, since) == 0;
    let freed = match agent::free(c, t) {
        // Someone else has just changed it, which is an event.
        Err(e) if status(&e) == 409 => return Ok(false),
        freed => freed?,
    };
    if freed["state"] == "paused" {
        let stands = || git::read(c, id).and_then(|w| git::stands(&w));
        continuation::cut(c, &freed, checks && stands().unwrap_or(false))?
    }
    unmark(c, id)?;
    Ok(true)
}
/// When the store takes the silence of a claim for a doubt, as `stale` says it.
pub(crate) fn doubted(t: &V) -> i64 {
    t.i("lastSeen") + 121_000
}
/// The same for a claim of this device that no process holds, and that nothing
/// says here: its job had lost the store when it stopped, or the machine what
/// the job had just written. A delivery that was approved goes on by itself.
/// `sweep` has those that a mark tells of.
pub(crate) fn lost(c: &Client, t: &V) -> Result<bool> {
    let (id, claim) = (t.s("id"), &t["claim"]);
    // A store on this machine hears nothing of a job while it lasts, and no store
    // hears of one that only plays the checks again.
    let silent = if c.local() {
        claim.b("managed")
    } else {
        claim.b("watched") && t.b("stale")
    };
    let lands = t["state"] == "landing" && !t["evidence"].has("approval");
    let silent = silent || (lands || t["state"] == "working") && backlog::bare(claim);
    let agent = silent && !claim.b("manual") && !t.has("point");
    let begun = lands || matches!(t.s("state"), "working" | "review");
    if !begun || claim["device"] != c.device() || !agent || held(c, id)? {
        return Ok(false);
    }
    let Some(_alone) = alone(c, id, Duration::ZERO)? else {
        return Ok(false);
    };
    // Its job may have ended since this was read.
    Ok(c.ticket(id)?["rev"] == t["rev"] && !held(c, id)? && interrupted(c, t)?)
}
/// Opens what goes to the disk.
fn opened(paths: &[PathBuf]) -> Vec<fs::File> {
    forced(json!({"paths":paths}));
    let open = |path: &PathBuf| fs::File::open(path).ok();
    paths.iter().filter_map(open).collect()
}
/// Puts on the disk a file that has just taken its name: that name goes there
/// with it. Its folder must not. The branch of another ticket would then be there
/// before what it says, and a power cut would empty it.
pub(crate) fn keep(file: &Path) {
    for file in opened(&[file.to_owned()]) {
        let _ = file.sync_all();
    }
}
/// The program that asks a disk for all it has, where systems keep it: the
/// folders of a person or of a project may have another one of that name.
fn syncs() -> Option<PathBuf> {
    let test = std::env::var_os("RELAIS_TEST_SYNC").map(PathBuf::from);
    let known = ["/usr/bin/sync", "/bin/sync"].map(PathBuf::from);
    test.into_iter().chain(known).find(|file| file.exists())
}
/// Puts on the disk all that was written for a ticket, here and in its
/// repository: a power cut empties what the machine has still to put there. A
/// busy one takes its time, and no job waits long for it.
pub(crate) fn flush(c: &State, t: &V) {
    let folders = [dir(c, t.s("id")), c.project_path(t.s("project"))];
    let folders: Vec<_> = folders.into_iter().flatten().collect();
    let files = opened(&folders);
    let (done, ended) = mpsc::channel();
    std::thread::spawn(move || {
        // A command that ends is held until the disk has answered its own threads,
        // but not those of another process.
        let asked = syncs().filter(|_| cfg!(target_os = "linux"));
        let asked = asked.is_some_and(|program| {
            let mut sync = Command::new(program);
            sync.arg("-f").args(&folders).process_group(0);
            sync.stdin(Stdio::null()).stdout(Stdio::null());
            sync.stderr(Stdio::null());
            sync.status().is_ok_and(|end| end.success())
        });
        if asked {
            let _ = done.send(());
            return;
        }
        for file in &files {
            #[cfg(target_os = "linux")]
            unsafe {
                libc::syncfs(file.as_raw_fd());
            }
            #[cfg(not(target_os = "linux"))]
            unsafe {
                libc::sync();
                libc::fsync(file.as_raw_fd());
            }
        }
        let _ = done.send(());
    });
    let _ = ended.recv_timeout(Duration::from_secs(2));
}
pub(crate) struct Lock {
    state: State,
    path: PathBuf,
    /// The ticket of an agent: the store counts on what it leaves here.
    agent: Option<V>,
    /// The store has not heard how this job ends, and nothing but its mark tells that
    /// its ticket is to be freed.
    pub unheard: bool,
    pub token: Cancel,
    _signals: crate::process::Signals,
}
impl Lock {
    /// Holds a ticket for this process. The places of the machine are for
    /// agents, as those of a project are: what a person or their conversation
    /// does by hand takes none, nor does the delivery of approved work, unless
    /// it has to open a review.
    pub fn take(c: &State, t: &V, agent: bool) -> Result<Self> {
        let id = t.s("id");
        let path = marker(c, id)?;
        let pid = std::process::id() as i64;
        let token = Cancel::default();
        let signals = token.signals()?;
        let most = limit(c)?;
        // What another job has left of it is put right first.
        let alone = alone(c, id, Duration::ZERO)?.ok_or_else(busy)?;
        let begun = slots(c, |db| {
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
            let leaves = |table: &str| {
                let row = format!("DELETE FROM {table} WHERE path=? AND pid=?");
                db.execute(&row, params![name.as_ref(), pid])
            };
            leaves("starting")?;
            let begun = leaves("delivering")? > 0;
            check!(
                !starting(db, &name)?,
                409,
                "This ticket is already running here."
            );
            if agent {
                place(db, &name, most)?
            }
            let agent = agent.then_some(true);
            write_json(
                &path,
                &json!({"pid":pid,"stamp":stamp(pid),"boot":boot(),"project":t["project"],"agent":agent})
                    .compact(),
            )?;
            Ok(begun)
        })?;
        drop(alone);
        if begun {
            // Another request may have waited for this one to begin.
            ipc::signal(&c.home.join("capacity.changed"))
        }
        let agent = agent.then(|| json!({"id":id,"project":t["project"]}));
        if let Some(t) = &agent {
            // The store will say that this machine has the ticket: only this
            // mark, and the permit of its launch, tell that it was cut.
            flush(c, t)
        }
        Ok(Self {
            state: c.clone(),
            path,
            agent,
            unheard: false,
            token,
            _signals: signals,
        })
    }
}
impl Drop for Lock {
    fn drop(&mut self) {
        let _ = if self.unheard {
            abandon(&self.state, &self.path)
        } else {
            free(&self.state, &self.path, false)
        };
        // The store already counts on what this job has left in its worktree.
        if let Some(t) = &self.agent {
            flush(&self.state, t)
        }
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
fn detached(c: &State, t: &V, cwd: Option<&Path>, options: &V) -> Result<Task> {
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
    } else if options.b("recheck") {
        cmd.args(["recheck", &id]);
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
        .env_remove("RELAIS_ALERT_TTY")
        .env(PERMIT, options.s("permit"));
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
    // Started by nobody in person, it takes no files that another one changes,
    // but those of the ticket at rest that it is built on.
    cmd.env("RELAIS_AUTO", if options.b("auto") { "1" } else { "" });
    let on = options["on"].as_str().map(|on| format!("{id}/{on}"));
    cmd.env(ON, on.unwrap_or_default());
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
    let ended = c.home.join("capacity.changed");
    std::thread::spawn(move || {
        let code = child.wait().ok().and_then(|s| s.code()).unwrap_or(1);
        *marker.0 .0.lock().unwrap() = Some(code);
        marker.0 .1.notify_all();
        // A launch refused before any work changes nothing in the store.
        ipc::signal(&ended)
    });
    Ok(Task {
        data: json!({"id":id,"pid":pid,"file":file}),
        done,
    })
}
/// Adds the process of a ticket to one of the lists of those that wait.
fn enlist(db: &Connection, table: &str, path: &str, pid: i64) -> Result<V> {
    let stamp = stamp(pid);
    db.execute(
        &format!("INSERT OR REPLACE INTO {table}(path,pid,stamp) VALUES(?,?,?)"),
        params![path, pid, stamp],
    )?;
    Ok(json!({"pid":pid,"stamp":stamp}))
}
/// Starts an agent for someone who waits for the answer: a machine that is full
/// refuses here, not in a process that nobody listens to.
pub(crate) fn launch(c: &State, t: &V, cwd: Option<&Path>, options: &V) -> Result<Task> {
    let path = marker(c, t.s("id"))?;
    let most = limit(c)?;
    slots(c, |db| {
        let name = path.to_string_lossy();
        check!(
            !starting(db, &name)?,
            409,
            "This ticket is already running here."
        );
        check!(
            free_places(db, most)? > 0,
            409,
            "This machine already runs as many jobs as its settings allow"
        );
        let task = detached(c, t, cwd, options)?;
        // Its place is kept until it takes its ticket.
        enlist(db, "starting", &name, task.data.i("pid"))?;
        Ok(task)
    })
}
/// Acquire capacity before consuming a single-use resume grant. A delivery
/// waits for no place, nor for what keeps the tickets of its project from
/// starting.
pub(crate) fn when_free(c: &State, t: &V, permit: &Path, options: &V) -> Result<Option<Task>> {
    let id = t.s("id");
    let path = marker(c, id)?;
    let most = limit(c)?;
    let delivers = options.b("land") || options.b("sync");
    let name = permit.file_name().unwrap_or_default().to_string_lossy();
    let options = &options
        .clone()
        .with(json!({"permit":format!("{id}/{name}")}));
    slots(c, |db| {
        let name = path.to_string_lossy();
        let free = if options.b("sync") {
            !starting(db, &name)? && launched(db, "delivering")? < LOOKS
        } else if delivers {
            !starting(db, &name)?
        } else {
            !starting(db, &name)? && free_places(db, most)? > 0
        };
        let checks = options.b("recheck");
        if path.exists() || !free || !delivers && halt::wait(c, t, checks)?.is_object() {
            return Ok(None);
        }
        let log = fs::metadata(dir(c, id)?.join("launcher.log")).map_or(0, |m| m.len());
        let launch = json!({"log":log,"at":now(),"by":own()});
        let _file = fs::File::create_new(permit)?;
        // Written before it has a process, so that a full disk starts none.
        let begun = write_json(permit, &launch).and_then(|()| detached(c, t, None, options));
        let task = match begun {
            Ok(task) => task,
            Err(e) => {
                ipc::forget(permit);
                return Err(e);
            }
        };
        let table = if delivers { "delivering" } else { "starting" };
        let own = enlist(db, table, &name, task.data.i("pid"))?;
        let launch = launch.with(own).compact();
        write_json(permit, &launch)?;
        if !delivers {
            halt::probe(c, t, checks, &launch)?
        }
        Ok(Some(task))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::process::ExitStatusExt;

    #[test]
    fn a_killed_process_is_over_before_anyone_has_read_how_it_ended() -> Result<()> {
        let mut child = Command::new("sleep").arg("60").spawn()?;
        let pid = child.id();
        let record = json!({"pid":pid,"stamp":stamp(pid.into())});
        assert!(alive(&record));
        child.kill()?;
        unsafe {
            let mut how = std::mem::zeroed();
            libc::waitid(libc::P_PID, pid, &mut how, libc::WEXITED | libc::WNOWAIT);
        }
        assert!(stamp(pid.into()).is_some() && !alive(&record));
        child.wait()?;
        Ok(())
    }
    #[test]
    fn a_mark_that_was_not_there_is_no_news_once_it_is_removed() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let (id, news) = ("R-AAAAAAAAAA", c.home.join("capacity.changed"));
        unmark(&c, id)?;
        assert!(!news.exists());
        let mark = marker(&c, id)?;
        write_json(&mark, &json!({"pid":1,"stamp":"gone"}))?;
        assert_eq!(gone(&c)?, BTreeSet::from([id.to_owned()]));
        unmark(&c, id)?;
        assert!(news.exists() && !mark.exists() && gone(&c)?.is_empty());
        Ok(())
    }
    #[test]
    fn a_place_is_left_to_another_agent_and_asked_for_again() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let ids = [
            "R-AAAAAAAAAA",
            "R-BBBBBBBBBB",
            "R-CCCCCCCCCC",
            "R-DDDDDDDDDD",
        ];
        let take = |id: &str| Lock::take(&c, &json!({"id":id,"project":"demo"}), true);
        let _held = ids[..3]
            .iter()
            .map(|id| take(id))
            .collect::<Result<Vec<_>>>()?;
        assert_eq!(room(&c)?, 0);
        // One that holds its place asks for no other.
        seat(&c, ids[0])?;
        leave(&c, ids[0])?;
        assert_eq!(room(&c)?, 1);
        let next = take(ids[3])?;
        assert!(seat(&c, ids[0]).is_err());
        drop(next);
        seat(&c, ids[0])?;
        assert_eq!(room(&c)?, 0);
        Ok(())
    }
    #[test]
    fn only_what_waits_for_a_host_is_cut_short() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let id = "R-AAAAAAAAAA";
        let path = marker(&c, id)?;
        for (idle, signal) in [(false, libc::SIGKILL), (true, libc::SIGTERM)] {
            let mut child = Command::new("sleep").arg("60").spawn()?;
            let pid = child.id() as i64;
            write_json(&path, &json!({"pid":pid,"stamp":stamp(pid),"idle":idle}))?;
            let file = path.clone();
            let end = std::thread::spawn(move || {
                let end = child.wait();
                ipc::forget(&file);
                end.map(|status| status.signal())
            });
            unwatch(&c, id)?;
            // Whatever was left alone ends here.
            unsafe { libc::kill(pid as i32, libc::SIGKILL) };
            assert_eq!(end.join().unwrap()?, Some(signal));
        }
        Ok(())
    }
    #[test]
    fn no_new_agent_has_the_place_that_another_one_wants_back() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let ids = ["R-AAAAAAAAAA", "R-BBBBBBBBBB", "R-CCCCCCCCCC"];
        let take = |id: &str| Lock::take(&c, &json!({"id":id,"project":"demo"}), true);
        let _held = ids.map(take).into_iter().collect::<Result<Vec<_>>>()?;
        leave(&c, ids[0])?;
        let other = take("R-DDDDDDDDDD")?;
        let (state, stop) = (State::clone(&c), Cancel::default());
        let token = stop.clone();
        let waits = std::thread::spawn(move || back(&state, "R-AAAAAAAAAA", &token).is_ok());
        // It asks for it once it has seen that there is none.
        let timer = Instant::now();
        while room(&c)? == 0 && timer.elapsed() < Duration::from_secs(10) {
            std::thread::sleep(Duration::from_millis(20))
        }
        assert_eq!(room(&c)?, -1);
        drop(other);
        assert!(room(&c)? <= 0 && !can_launch(&c, "R-DDDDDDDDDD")?);
        assert!(waits.join().unwrap() && seated(&c, ids[0])?);
        assert_eq!(room(&c)?, 0);
        // Stopped while it waits, it wants nothing any more.
        leave(&c, ids[0])?;
        let other = take("R-DDDDDDDDDD")?;
        stop.stop();
        assert!(back(&c, ids[0], &stop).is_err());
        drop(other);
        assert_eq!(room(&c)?, 1);
        Ok(())
    }
    /// A ticket in a store of its own.
    fn noted() -> Result<(tempfile::TempDir, Client, V)> {
        let (tmp, state) = crate::tests::isolated()?;
        let c = Client::connect(state, None)?;
        c.admin("project", json!({"project":"demo"}))?;
        let t = c.create(json!({"project":"demo","title":"One","criteria":"Say one",
            "scope":["one.txt"],"proof":"command","origin":"test"}))?;
        Ok((tmp, c, t))
    }
    #[test]
    fn a_dead_job_is_not_passed_over_in_silence() -> Result<()> {
        let (_tmp, c, t) = noted()?;
        let gone = json!({"pid":i32::MAX,"stamp":"0"});
        let own = marker(&c, t.s("id"))?;
        write_json(&own, &gone)?;
        // The store does not know this one, and never will.
        write_json(marker(&c, "R-AAAAAAAAAA")?, &gone)?;
        let (file, aside) = (c.db(), c.root.join("aside"));
        fs::rename(&file, &aside)?;
        let found = sweep(&c)?;
        assert_eq!(found.iter().filter(|row| row.has("why")).count(), 2);
        assert!(own.exists());
        fs::rename(&aside, &file)?;
        assert!(sweep(&c)?.is_empty() && !own.exists());
        Ok(())
    }
    #[test]
    fn a_ticket_is_put_right_by_one_process_at_a_time() -> Result<()> {
        let (_tmp, c, t) = noted()?;
        let id = t.s("id");
        let other = alone(&c, id, Duration::ZERO)?;
        // Nothing starts there meanwhile.
        assert!(Lock::take(&c, &t, true).is_err());
        let mark = marker(&c, id)?;
        write_json(&mark, &json!({"pid":i32::MAX,"stamp":"0"}))?;
        assert!(sweep(&c)?[0].i("at") > now() && mark.exists());
        // A person waits for it.
        let (state, name) = (State::clone(&c), id.to_owned());
        let waits = std::thread::spawn(move || settle(&state, &name).is_ok());
        std::thread::sleep(Duration::from_millis(200));
        assert!(other.is_some() && !waits.is_finished());
        drop(other);
        assert!(waits.join().unwrap());
        assert!(sweep(&c)?.is_empty() && !mark.exists());
        drop(Lock::take(&c, &t, true)?);
        Ok(())
    }
    #[test]
    fn a_lost_race_is_no_failure() -> Result<()> {
        let (_tmp, c, t) = noted()?;
        let folder = dir(&c, t.s("id"))?;
        // Its process has ended and left its permit and its last words. How many
        // times it has failed, and in how many minutes it is tried again.
        let refuse = |words: &str| -> Result<(i64, i64)> {
            let owner = json!({"pid":i32::MAX,"stamp":"0","log":0});
            write_json(folder.join("start-1"), &owner)?;
            fs::write(folder.join("launcher.log"), format!("Relais · {words}"))?;
            let refused = retry(&c, &t, "start-1")?;
            Ok((
                refused.i("tries"),
                (refused.i("at") - now() + 30_000) / 60_000,
            ))
        };
        let faster = tr(FASTER[0]);
        assert_eq!(refuse(faster)?, (0, 0));
        assert_eq!(refuse(faster)?, (0, 1));
        assert_eq!(refuse("No network")?, (1, 1));
        assert_eq!(refuse("No network")?, (2, 5));
        assert_eq!(refuse(faster)?, (2, 0));
        Ok(())
    }
    #[test]
    fn a_launch_cut_before_it_had_a_process_is_no_failure() -> Result<()> {
        let (_tmp, c, t) = noted()?;
        let permit = dir(&c, t.s("id"))?.join("start-1");
        fs::write(&permit, "")?;
        assert!(retry(&c, &t, "start-1")?.is_null() && !permit.exists());
        Ok(())
    }
}
