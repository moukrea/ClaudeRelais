//! The worktrees of delivered tickets. Each one is a whole copy of its project,
//! and its branch has all that it brought. Nothing goes that Git does not keep.
use crate::{client::Client, common::*, config::State, git, jobs, peers, process::Cancel};
use std::{
    collections::BTreeMap,
    os::unix::{
        ffi::OsStrExt,
        fs::{MetadataExt, PermissionsExt},
        process::CommandExt,
    },
    sync::atomic::{AtomicI64, Ordering},
};

/// The least time between two looks that nobody asked for.
const EVERY: i64 = 6 * 3_600_000;
/// When this process last began one. A full disk may keep no trace of it.
static BEGUN: AtomicI64 = AtomicI64::new(0);

/// A folder under the name that the system gives it, past any link.
fn real(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_owned())
}
/// Whether a program of this machine has its current folder in this one.
fn occupied(path: &Path) -> bool {
    let (path, all) = (real(path), files("/proc").unwrap_or_default());
    let at = |one: &PathBuf| fs::read_link(one.join("cwd")).ok();
    all.iter().filter_map(at).any(|at| at.starts_with(&path))
}
/// Whether a disk of this machine is mounted in a folder: what it holds is not
/// of that folder.
pub(crate) fn mounted(path: &Path) -> bool {
    let all = match fs::read("/proc/self/mountinfo") {
        Ok(all) => all,
        // Only Linux has this list. Unread, it may name one.
        Err(e) => return e.kind() != io::ErrorKind::NotFound,
    };
    let (all, path) = (String::from_utf8_lossy(&all), real(path));
    let named = |line: &str| {
        let name = line.split(' ').nth(4)?.replace("\\040", " ");
        Some(PathBuf::from(name.replace("\\134", "\\")))
    };
    all.lines()
        .filter_map(named)
        .any(|at| at.starts_with(&path))
}
/// Whether the disk had no room for what was to be written.
fn full(e: &anyhow::Error) -> bool {
    use io::ErrorKind::{QuotaExceeded, StorageFull};
    let file = |e: &io::Error| matches!(e.kind(), StorageFull | QuotaExceeded);
    let base = |e: &rusqlite::Error| e.sqlite_error_code() == Some(rusqlite::ErrorCode::DiskFull);
    e.downcast_ref().is_some_and(file) || e.downcast_ref().is_some_and(base)
}
/// Deletes a folder, past what resists: nobody has a use for the rest of it.
pub(crate) fn clear(path: &Path, stop: &Cancel) -> io::Result<()> {
    // Some package managers leave folders that nothing can be taken out of.
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        if stop.stopped() {
            break;
        }
        let at = entry.path();
        let _ = if entry.file_type()?.is_dir() {
            fs::remove_dir_all(&at).or_else(|_| clear(&at, stop))
        } else {
            fs::remove_file(at)
        };
    }
    fs::remove_dir(path)
}
/// When this device last wrote what it knows of a worktree.
fn noted(c: &State, id: &str) -> Result<i64> {
    let at = fs::metadata(git::work_path(c, id)?)?.modified()?;
    let at = at.duration_since(std::time::UNIX_EPOCH)?;
    Ok(at.as_millis() as i64)
}
/// What a folder takes on the disk. A file that has another name elsewhere, as
/// some package managers make them, would free nothing.
fn weight(path: &Path) -> u64 {
    let Ok(all) = fs::read_dir(path) else {
        return 0;
    };
    let each = all.flatten().map(|entry| match entry.metadata() {
        Ok(it) if it.is_dir() => weight(&entry.path()),
        Ok(it) if it.nlink() == 1 => it.blocks() * 512,
        _ => 0,
    });
    each.sum()
}
fn size(bytes: u64) -> String {
    format!("{:.1} {}", bytes as f64 / 1e9, l("GB", "Go"))
}
/// The room left on the disk where a folder is.
fn free(path: &Path) -> Option<u64> {
    let path = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut disk = std::mem::MaybeUninit::<libc::statvfs>::zeroed();
    let read = unsafe { libc::statvfs(path.as_ptr(), disk.as_mut_ptr()) } == 0;
    read.then(|| {
        let disk = unsafe { disk.assume_init() };
        // Some systems count them in shorter numbers.
        #[allow(clippy::unnecessary_cast)]
        let (blocks, size) = (disk.f_bavail as u64, disk.f_frsize as u64);
        blocks * size
    })
}
/// The branch that has the work of a delivered ticket, when Git finds it there.
fn home(t: &V, w: &V) -> Option<String> {
    let dir = git::source(w);
    [w.s("baseRef"), w.s("target")]
        .into_iter()
        .find_map(|name| {
            let tip = git::tip(dir, name, w).ok().filter(|tip| !tip.is_empty())?;
            let there = git::landed(dir, t, &tip).unwrap_or(false);
            there.then(|| name.trim_start_matches("refs/heads/").to_owned())
        })
}
/// The same for a person, who may take a worktree that goes for lost work.
fn landed(row: &V) -> String {
    match row.s("landed") {
        "" => String::new(),
        branch => format!("{}{branch}", tr("its work is in ")),
    }
}
fn told(c: &State) -> PathBuf {
    c.root.join("tidied.json")
}
/// How many worktrees this device keeps, the room left where they are, how many
/// have gone, and how many the last look has left there.
pub(crate) fn kept(c: &State) -> Result<String> {
    let mut all = vec![git::worktrees(c)?.len().to_string()];
    if let Some(left) = free(&c.root) {
        all.push(format!("{} {}", size(left), tr("free on their disk")))
    }
    let gone = git::dismissed(c)?;
    if gone > 0 {
        all.push(format!("{gone} {}", tr("removed after their delivery")))
    }
    let last = read_json(told(c), V::Null).unwrap_or_default();
    let stay = last["left"].as_object().map_or(0, |left| left.len());
    if stay > 0 {
        let text = tr("stay after their delivery: claude-relais tidy --dry-run says why");
        all.push(format!("{stay} {text}"))
    }
    Ok(all.join(" · "))
}
/// One look at the worktrees of this device.
struct Look<'a> {
    c: &'a Client,
    /// Nothing goes: it only says what would.
    dry: bool,
    /// Nobody waits for the end: it says each thing as it comes, and not twice
    /// what the last look has said already.
    alone: bool,
    said: V,
    stop: Cancel,
    bundles: BTreeMap<String, bool>,
    gone: Vec<V>,
    left: Vec<V>,
    heavy: Vec<PathBuf>,
}
impl Look<'_> {
    /// A step is proven again with the tests of those before it, read where they
    /// were written.
    fn whole(&mut self, t: &V) -> Result<bool> {
        let id = t.s("bundle");
        if id.is_empty() {
            return Ok(true);
        }
        if let Some(done) = self.bundles.get(id) {
            return Ok(*done);
        }
        let page = self.c.list(json!({"bundle":id}))?;
        let done = page["tickets"].list().iter().all(closed);
        self.bundles.insert(id.to_owned(), done);
        Ok(done)
    }
    /// Why the worktree of a delivered ticket stays, if it does.
    fn stays(&mut self, t: &V, w: &V) -> Result<Option<&'static str>> {
        let path = git::tree(w);
        Ok(if !self.whole(t)? {
            Some("its bundle is not delivered yet")
        } else if jobs::taken(self.c, t.s("id"))? || occupied(path) {
            Some(git::BUSY)
        } else if mounted(path) {
            Some("a disk is mounted inside it")
        } else {
            git::unsaved(w)?
        })
    }
    /// Holds a ticket while its folder changes name: nobody goes on with it then.
    fn hold(&self, t: &V) -> Result<Option<jobs::Lock>> {
        if jobs::marker(self.c, t.s("id"))?.exists() {
            // A process that was killed once all was delivered may have left it.
            let _ = jobs::unmark(self.c, t.s("id"));
        }
        match jobs::Lock::take(self.c, t, false) {
            // A full disk has no room for that mark, and needs this all the more.
            Err(e) if full(&e) => Ok(None),
            lock => lock.map(Some),
        }
    }
    fn removed(&mut self, row: V) {
        if self.alone {
            let text = tr("Ticket delivered, its worktree is deleted · ");
            let all = [row.s("id"), row.s("project"), &landed(&row)];
            println!("{text}{}", joined(&all))
        }
        self.gone.push(row)
    }
    fn stayed(&mut self, row: &V, why: &str) {
        let why = one_line(why, 300);
        if self.alone && self.said[row.s("id")] != why {
            let text = tr("Ticket delivered, its worktree is kept · ");
            println!("{text}{} · {} · {why}", row.s("id"), row.s("project"))
        }
        self.left.push(row.clone().with(json!({ "why": why })))
    }
    /// Deletes a folder that is nobody's any more.
    fn delete(&mut self, row: &V, folder: &Path) {
        if clear(folder, &self.stop).is_err() && !self.stop.stopped() {
            let text = tr("these files of it cannot be deleted: ");
            self.stayed(row, &format!("{text}{}", folder.display()))
        }
    }
    /// What an earlier look could not finish.
    fn finish(&mut self) -> Result<()> {
        for (id, folder) in git::aside(self.c)? {
            if self.stop.stopped() {
                break;
            }
            let project = folder.parent().and_then(Path::file_name);
            let row = json!({"id":id,"project":project.and_then(|name| name.to_str())});
            if self.dry {
                // What could not be deleted would not be this time either.
                match self.said[&id].as_str() {
                    Some(why) => self.left.push(row.with(json!({ "why": why }))),
                    None => self.gone.push(row),
                }
                self.heavy.push(folder);
                continue;
            }
            let back = self
                .hold(&row)
                .and_then(|_lock| git::restore(self.c, &id, &folder));
            match back {
                Ok(true) => {}
                Ok(false) if folder.join(".git").exists() => {
                    let text =
                        tr("Git no longer knows this folder, look at it before you delete it: ");
                    self.stayed(&row, &format!("{text}{}", folder.display()))
                }
                Ok(false) => self.delete(&row, &folder),
                Err(e) => self.stayed(&row, &local_error(&e.to_string())),
            }
        }
        Ok(())
    }
    /// Deletes the copies of a commit that a job had no time to remove. No command
    /// runs on one for a whole day, unless the machine was asleep.
    fn copies(&self) -> Result<()> {
        for path in files(self.c.root.join("verify"))? {
            let old = fs::symlink_metadata(&path)
                .ok()
                .filter(|it| it.is_dir())
                .and_then(|it| it.modified().ok()?.elapsed().ok())
                .is_some_and(|age| age > Duration::from_secs(86_400));
            let used = || peers::reads(&path) || occupied(&path) || mounted(&path);
            if !old || self.stop.stopped() || used() {
                continue;
            }
            let at = path.to_string_lossy();
            let _ = git::try_git(&path, &["worktree", "remove", "--force", "--force", &at]);
            if path.exists() {
                let _ = clear(&path, &self.stop);
            }
        }
        Ok(())
    }
    fn remove(&mut self, t: &V, w: &mut V, row: V) -> Result<()> {
        let held = self.hold(t)?;
        let folder = git::dismiss(self.c, w, occupied)?;
        drop(held);
        self.removed(row.clone());
        self.delete(&row, &folder);
        // There is room by now for what a full disk has refused.
        if !git::tree(w).exists() && !git::read(self.c, t.s("id"))?.has("tidied") {
            git::save(self.c, w)?
        }
        Ok(())
    }
    /// Goes through the tickets that were delivered on this device and that
    /// nothing has touched since then.
    fn each(&mut self, hours: i64) -> Result<()> {
        self.finish()?;
        if !self.dry {
            self.copies()?
        }
        let before = now() - hours * 3_600_000;
        for (id, mut w) in git::worktrees(self.c)? {
            if self.stop.stopped() {
                break;
            }
            if noted(self.c, &id)? > before {
                continue;
            }
            let t = match self.c.ticket(&id) {
                Err(e) if matches!(status(&e), 403 | 404) => continue,
                t => t?,
            };
            if t["state"] != "delivered" || t.i("updated") > before {
                continue;
            }
            let mut row = json!({"id":id,"project":t["project"],"title":t["title"]});
            let stays = self.stays(&t, &w);
            if matches!(stays, Ok(None)) {
                if let Some(branch) = home(&t, &w) {
                    row["landed"] = json!(branch)
                }
            }
            let done = match stays {
                Ok(Some(why)) => {
                    self.stayed(&row, tr(why));
                    continue;
                }
                Ok(None) if self.dry => {
                    self.heavy.push(git::tree(&w).to_owned());
                    self.gone.push(row);
                    continue;
                }
                Ok(None) => self.remove(&t, &mut w, row.clone()),
                Err(e) => Err(e),
            };
            if let Err(e) = done {
                self.stayed(&row, &local_error(&e.to_string()))
            }
        }
        git::forget_names(self.c)
    }
}
/// Takes away the worktrees of the tickets delivered on this device that nothing
/// has touched for so many hours, and says which ones stay, and why.
pub(crate) fn pass(c: &Client, hours: i64, dry: bool, alone: bool) -> Result<V> {
    // One at a time. A full disk has no room for a file made for that.
    let trees = c.root.join("trees");
    private_dir(&trees)?;
    let (trees, from) = (fs::File::open(trees)?, Instant::now());
    while let Err(fs::TryLockError::WouldBlock) = trees.try_lock() {
        check!(
            from.elapsed() < Duration::from_secs(2),
            409,
            "Another command already removes them."
        );
        std::thread::sleep(Duration::from_millis(50));
    }
    let stop = Cancel::default();
    // What only looks has nothing to end in good order.
    let _signals = if dry { None } else { Some(stop.signals()?) };
    let last = read_json(told(c), V::Null).unwrap_or_default();
    let mut look = Look {
        c,
        dry,
        alone,
        said: last["left"].clone(),
        stop: stop.clone(),
        bundles: BTreeMap::new(),
        gone: vec![],
        left: vec![],
        heavy: vec![],
    };
    let ended = look.each(hours);
    let (gone, left, heavy) = (look.gone, look.left, look.heavy);
    let mut done = json!({"removed":gone,"left":left});
    if let Err(e) = ended {
        // What has gone already is said all the same.
        if gone.is_empty() && left.is_empty() {
            return Err(e);
        }
        done["stopped"] = json!(local_error(&e.to_string()))
    } else if stop.stopped() {
        done["stopped"] = json!("")
    } else if !dry {
        let why = left
            .iter()
            .map(|t| (t.s("id").to_owned(), t["why"].clone()));
        let why = why.collect::<serde_json::Map<_, _>>();
        let _ = write_json(told(c), &json!({"at":now(),"left":why}));
    }
    if !dry {
        return Ok(done);
    }
    // Several are read at once: there may be hundreds of thousands of files.
    let bytes = std::thread::scope(|all| {
        let read = |some: &[PathBuf]| some.iter().map(|path| weight(path)).sum::<u64>();
        let each = heavy.chunks(heavy.len().div_ceil(4).max(1));
        let each = each.map(|some| all.spawn(move || read(some)));
        let each = each.collect::<Vec<_>>();
        each.into_iter()
            .filter_map(|one| one.join().ok())
            .sum::<u64>()
    });
    Ok(done.with(json!({"preview":true,"bytes":bytes})))
}
fn joined(all: &[&str]) -> String {
    let all = all.iter().filter(|part| !part.is_empty()).copied();
    all.collect::<Vec<_>>().join(" · ")
}
/// What a person reads of it.
pub(crate) fn said(done: &V) -> String {
    let line = |t: &V| {
        let title = one_line(t.s("title"), 120);
        let all = [t.s("id"), t.s("project"), &title, t.s("why"), &landed(t)];
        format!("  {}", joined(&all))
    };
    let (gone, left) = (done["removed"].list(), done["left"].list());
    let mut rows = vec![];
    if !gone.is_empty() {
        rows.push(if done["preview"] == true {
            let text = tr("Tickets delivered whose worktree goes, their branches stay · ");
            format!(
                "{text}{} · {}",
                gone.len(),
                size(done["bytes"].as_u64().unwrap_or(0))
            )
        } else {
            let text = tr("Tickets delivered whose worktree is deleted, their branches stay · ");
            format!("{text}{}", gone.len())
        });
        rows.extend(gone.iter().map(line))
    }
    if !left.is_empty() {
        rows.push(format!("{}{}", tr("Left as they are · "), left.len()));
        rows.extend(left.iter().map(line))
    }
    if done.has("stopped") {
        let all = [tr("Stopped before the end"), done.s("stopped")];
        rows.push(all.join(" · ").trim_end_matches(" · ").into())
    } else if rows.is_empty() {
        rows.push(tr("No worktree of a delivered ticket to remove.").into())
    }
    rows.join("\n")
}
/// Looks for them now and then, in a process of its own: neither the service nor
/// a conversation waits for it. The service says what comes of it, and has to
/// come back at the time that this gives.
pub(crate) fn begin(c: &State, out: Stdio) -> Result<Option<i64>> {
    if c.recipe("")?.i("tidyAfter") == 0 {
        return Ok(None);
    }
    let mut last = read_json(told(c), V::Null).unwrap_or_default();
    let (at, now) = (last.i("at").max(BEGUN.load(Ordering::Relaxed)), now());
    if (0..EVERY).contains(&(now - at)) {
        return Ok(Some(at + EVERY));
    }
    BEGUN.store(now, Ordering::Relaxed);
    last["at"] = json!(now);
    let _ = write_json(told(c), &last);
    let mut cmd = Command::new(current_exe()?);
    cmd.arg("__tidy")
        .env_remove("RELAIS_CHILD")
        .env("RELAIS_PROFILE", &c.name)
        .env("RELAIS_HOME", &c.home)
        .stdin(Stdio::null())
        .stdout(out)
        .stderr(Stdio::null())
        .process_group(0);
    let mut child = cmd.spawn()?;
    std::thread::spawn(move || child.wait());
    Ok(Some(now + EVERY))
}
/// That process. It leaves the disk and the processor to the others.
pub(crate) fn run(c: &Client) -> Result<()> {
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, 0, 10);
    }
    let hours = c.recipe("")?.i("tidyAfter");
    if hours == 0 {
        return Ok(());
    }
    let why = match pass(c, hours, false, true) {
        Ok(done) => done.s("stopped").to_owned(),
        Err(e) => local_error(&e.to_string()),
    };
    if !why.is_empty() {
        let text = tr("The worktrees of delivered tickets were not all looked at · ");
        println!("{text}{}", one_line(&why, 300))
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_folder_goes_with_what_was_made_read_only_in_it() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let (gone, kept) = (tmp.path().join("gone"), tmp.path().join("kept"));
        let (deep, other) = (gone.join("cache/module"), kept.join("other"));
        fs::create_dir_all(&deep)?;
        fs::create_dir_all(&other)?;
        fs::write(deep.join("code.js"), "1")?;
        fs::write(other.join("mine.txt"), "Mine")?;
        // What a link leads to is not in the folder.
        std::os::unix::fs::symlink(&other, gone.join("cache/link"))?;
        for folder in [deep.as_path(), &gone.join("cache")] {
            fs::set_permissions(folder, fs::Permissions::from_mode(0o500))?
        }
        // Stopped, it leaves the rest for the next time.
        let stop = Cancel::default();
        stop.stop();
        assert!(clear(&gone, &stop).is_err() && deep.join("code.js").exists());
        clear(&gone, &Cancel::default())?;
        assert!(!gone.exists() && other.join("mine.txt").exists());
        Ok(())
    }
    #[test]
    fn a_folder_in_use_is_told_from_the_others() -> Result<()> {
        let here = env::current_dir()?;
        let tmp = tempfile::tempdir()?;
        let link = tmp.path().join("link");
        std::os::unix::fs::symlink(&here, &link)?;
        assert!(occupied(&here) && occupied(here.parent().unwrap()) && occupied(&link));
        assert!(!occupied(&here.join("nowhere")) && !occupied(tmp.path()));
        // Something is always mounted there.
        assert!(mounted(Path::new("/")) && mounted(Path::new("/proc")));
        assert!(!mounted(&here.join("nowhere")));
        Ok(())
    }
    #[test]
    fn only_a_full_disk_lets_it_go_without_its_mark() {
        let full_up = io::Error::from(io::ErrorKind::StorageFull);
        assert!(full(&full_up.into()));
        assert!(!full(&io::Error::from(io::ErrorKind::NotFound).into()));
        assert!(!full(&fault(409, "This ticket is already running here.")));
    }
}
