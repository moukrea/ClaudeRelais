//! Synchronous helpers for short, bounded external tools. Never concatenate
//! the arguments of a Git, terminal, browser or forge command into shell text.
use crate::common::*;
use std::os::unix::process::CommandExt;
use wait_timeout::ChildExt;

pub(crate) fn group_signal(id: u32, signal: i32) {
    if id <= 1 {
        return;
    }
    // Children in this module are spawned as group leaders. Kill their
    // helpers as well on cancellation, without signalling the caller.
    unsafe {
        libc::kill(-(id as i32), signal);
    }
}
pub(crate) fn terminate(child: &mut std::process::Child) {
    group_signal(child.id(), libc::SIGTERM);
    if !matches!(child.wait_timeout(Duration::from_millis(650)), Ok(Some(_))) {
        group_signal(child.id(), libc::SIGKILL);
        let _ = child.wait();
    }
}
pub(crate) struct Output {
    pub ok: bool,
    pub out: String,
    pub err: String,
    pub truncated: bool,
}
fn drain(mut pipe: impl Read, max: usize) -> io::Result<(String, bool)> {
    let mut buf = Vec::new();
    pipe.by_ref().take(max as u64 + 1).read_to_end(&mut buf)?;
    let over = buf.len() > max;
    if over {
        buf.truncate(max);
        io::copy(&mut pipe, &mut io::sink())?;
    }
    Ok((String::from_utf8_lossy(&buf).to_string(), over))
}
/// What ran, in two words, for whoever reads why it stopped: the program and
/// its first plain argument. Options and their values stay out.
fn label(cmd: &Command) -> String {
    let program = Path::new(cmd.get_program())
        .file_name()
        .unwrap_or(cmd.get_program())
        .to_string_lossy()
        .into_owned();
    let mut args = cmd.get_args().map(|a| a.to_string_lossy());
    while let Some(arg) = args.next() {
        if arg == "--" {
            break;
        }
        if arg.starts_with('-') {
            // A short option brings its value.
            if arg.len() == 2 {
                args.next();
            }
            continue;
        }
        return format!("{program} {}", arg.chars().take(40).collect::<String>());
    }
    program
}
pub(crate) fn capture(cmd: &mut Command, sec: u64, max: usize) -> Result<Output> {
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .spawn()?;
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let out = std::thread::spawn(move || drain(out, max));
    let err = std::thread::spawn(move || drain(err, max));
    let Some(status) = child.wait_timeout(Duration::from_secs(sec))? else {
        terminate(&mut child);
        bail!(
            "{} {sec} s{} {}.",
            l("Command timed out after", "Délai de commande dépassé après"),
            l(":", " :"),
            label(cmd)
        )
    };
    let (out, ov) = out.join().map_err(|_| anyhow!("Invalid output"))??;
    let (err, ev) = err.join().map_err(|_| anyhow!("Invalid output"))??;
    Ok(Output {
        ok: status.success(),
        out,
        err,
        truncated: ov || ev,
    })
}
pub(crate) fn succeeds(cmd: &mut Command) -> bool {
    capture(cmd, 6, 65536).is_ok_and(|r| r.ok)
}
pub(crate) fn version(tool: &str, flag: &str) -> String {
    match answer(Command::new(tool).arg(flag), 20, 65536) {
        Ok(Some(said)) => said.lines().next().unwrap_or_default().to_owned(),
        Ok(None) => l("missing", "absent").to_owned(),
        Err(e) => local_error(&e.to_string()),
    }
}
/// What a program answers, or nothing when it is not there or refuses. A busy
/// machine takes its time: what has not answered yet is an error of its own.
fn answer(cmd: &mut Command, sec: u64, max: usize) -> Result<Option<String>> {
    match capture(cmd, sec, max) {
        Ok(said) => Ok(said.ok.then_some(said.out)),
        Err(e) => {
            let cause = e.downcast_ref::<io::Error>().map(io::Error::kind);
            let absent = [io::ErrorKind::NotFound, io::ErrorKind::PermissionDenied];
            if cause.is_some_and(|kind| absent.contains(&kind)) {
                return Ok(None);
            }
            Err(e)
        }
    }
}
/// Whether a program is there and runs.
pub(crate) fn runs(cmd: &mut Command) -> Result<bool> {
    Ok(answer(cmd, 60, 65536)?.is_some())
}
pub(crate) fn detached(cmd: &mut Command) -> bool {
    let Ok(mut child) = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
    else {
        return false;
    };
    match child.wait_timeout(Duration::from_millis(400)) {
        Ok(Some(done)) => done.success(),
        Ok(None) => {
            std::thread::spawn(move || child.wait());
            true
        }
        _ => false,
    }
}
pub(crate) fn browser(url: &str) -> bool {
    detached(
        Command::new(if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        })
        .arg(url),
    )
}
pub(crate) fn guide() -> String {
    let url = "https://moukrea.github.io/ClaudeRelais/";
    if matches!(envvar("RELAIS_LANG").as_str(), "en" | "fr") {
        format!("{url}{}/", lang())
    } else {
        url.into()
    }
}
pub(crate) fn claude() -> String {
    env::var("RELAIS_CLAUDE")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "claude".into())
}
pub(crate) fn supports_claude() -> Result<()> {
    let said = answer(Command::new(claude()).arg("--help"), 60, 256 * 1024)?;
    let output = said.ok_or_else(|| {
        anyhow!("Claude Code not found. Install claude and check claude --version.")
    })?;
    let missing = [
        "--restricted",
        "--resume",
        "--mcp-config",
        "--permission-mode",
        "--strict-mcp-config",
        "--settings",
        "--session-id",
        "--tools",
        "--disallowedTools",
        "--effort",
    ]
    .into_iter()
    .filter(|s| !output.contains(s))
    .collect::<Vec<_>>();
    ensure!(
        missing.is_empty(),
        "{}{}",
        tr("Update Claude Code. Missing options "),
        missing.join(", ")
    );
    Ok(())
}
pub(crate) fn sandbox() -> Result<bool> {
    let mut cmd = Command::new("bwrap");
    cmd.args(["--die-with-parent", "--unshare-all", "--ro-bind", "/", "/"]);
    cmd.args(["/bin/sh", "-c", "true"]);
    Ok(cfg!(target_os = "linux") && runs(&mut cmd)?)
}
pub(crate) fn jaunt() -> Option<String> {
    ["JAUNT_SESSION_ID", "jaunt_SESSION_ID"]
        .into_iter()
        .map(envvar)
        .find(|s| re!("^[a-zA-Z0-9_-]{1,128}$").is_match(s))
}
pub(crate) fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
#[derive(Default)]
struct Interrupt {
    stopped: AtomicBool,
    subscribers: Mutex<Vec<Box<dyn FnOnce() + Send>>>,
}
#[derive(Clone, Default)]
pub(crate) struct Cancel(Arc<Interrupt>);
impl Cancel {
    pub fn stop(&self) {
        if !self.0.stopped.swap(true, Ordering::SeqCst) {
            let mut list = self.0.subscribers.lock().unwrap();
            let watchers = std::mem::take(&mut *list);
            drop(list);
            for f in watchers {
                f()
            }
        }
    }
    pub fn stopped(&self) -> bool {
        self.0.stopped.load(Ordering::SeqCst)
    }
    pub fn on_stop(&self, notify: impl FnOnce() + Send + 'static) {
        let mut list = self.0.subscribers.lock().unwrap();
        if self.stopped() {
            drop(list);
            notify()
        } else {
            list.push(Box::new(notify))
        }
    }
    pub fn signals(&self) -> Result<Signals> {
        let mut signals =
            signal_hook::iterator::Signals::new([libc::SIGINT, libc::SIGTERM, libc::SIGHUP])?;
        let handle = signals.handle();
        let token = self.clone();
        let thread = std::thread::spawn(move || {
            if signals.forever().next().is_some() {
                token.stop()
            }
        });
        Ok(Signals(handle, Some(thread)))
    }
}
pub(crate) struct Signals(
    signal_hook::iterator::Handle,
    Option<std::thread::JoinHandle<()>>,
);
impl Drop for Signals {
    fn drop(&mut self) {
        self.0.close();
        if let Some(h) = self.1.take() {
            let _ = h.join();
        }
    }
}
pub(crate) fn path_to(tool: &str) -> Option<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    env::split_paths(&env::var_os("PATH")?)
        .map(|dir| dir.join(tool))
        .find(|p| {
            p.is_absolute()
                && p.metadata()
                    .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        })
        .and_then(|p| p.canonicalize().ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_cut_short_is_named_with_its_limit() {
        let Err(cut) = capture(Command::new("sleep").arg("5"), 1, 64) else {
            panic!("a five-second sleep ended within one second")
        };
        let said = cut.to_string();
        assert!(said.contains("1 s") && said.ends_with("sleep 5."), "{said}");
        // Options and what they carry are left out.
        let mut git = Command::new("/usr/bin/git");
        git.args(["-c", "user.name=Someone", "commit", "-m", "A subject"]);
        assert_eq!(label(&git), "git commit");
        let mut note = Command::new("notify-send");
        note.args(["-t", "10000", "--", "Title", "Body"]);
        assert_eq!(label(&note), "notify-send");
    }
    #[test]
    fn a_program_that_is_slow_to_answer_is_not_missing() {
        let here = answer(Command::new("echo").arg("here"), 60, 64).unwrap();
        assert_eq!(here.as_deref(), Some("here\n"));
        for absent in ["relais-no-such-program", "/", "false"] {
            assert!(!runs(&mut Command::new(absent)).unwrap());
        }
        let late = answer(Command::new("sleep").arg("5"), 1, 64).unwrap_err();
        assert!(late.to_string().ends_with("sleep 5."), "{late}");
    }
}
