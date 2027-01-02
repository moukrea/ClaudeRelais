//! Machine-local verification against isolated worktrees. Never accept a
//! model's description of passing tests as evidence.
use crate::{
    backlog,
    common::*,
    config::State,
    failures, forge,
    git::*,
    peers,
    process::{self, Cancel},
    tidy,
};
use std::os::fd::OwnedFd;
use std::os::unix::{
    net::UnixStream,
    process::{CommandExt, ExitStatusExt},
};
use wait_timeout::ChildExt;

/// The files that say which packages a folder holds, the manifest first.
fn manifests(name: &str) -> &'static [&'static str] {
    if name == "node_modules" {
        &[
            "package.json",
            "package-lock.json",
            "npm-shrinkwrap.json",
            "pnpm-lock.yaml",
            "yarn.lock",
            "bun.lock",
            "bun.lockb",
        ]
    } else {
        &["composer.json", "composer.lock"]
    }
}
/// What decides the installed packages in package.json.
const PACKAGES: [&str; 9] = [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
    "overrides",
    "resolutions",
    "workspaces",
    "packageManager",
    "pnpm",
];
/// Whether two versions of such a file ask for the same packages. The rest of
/// package.json, a script or the version of the project, says nothing of them,
/// nor does the copy npm keeps of it in its lock file.
fn alike(file: &str, a: &[u8], b: &[u8]) -> bool {
    fn own(manifest: &mut V) {
        if let Some(fields) = manifest.as_object_mut() {
            fields.retain(|k, _| PACKAGES.contains(&k.as_str()))
        }
    }
    let asked = |text: &[u8]| {
        let mut v: V = serde_json::from_slice(text).ok()?;
        match file {
            "package.json" => own(&mut v),
            "package-lock.json" | "npm-shrinkwrap.json" => {
                v.without(&["name", "version"]);
                let all = v.get_mut("packages").and_then(V::as_object_mut);
                for (path, entry) in all.into_iter().flatten() {
                    // The project itself, or one of its workspaces.
                    if !path.contains("node_modules/") {
                        own(entry)
                    }
                }
            }
            _ => return None,
        }
        Some(v)
    };
    a == b || asked(a).is_some_and(|v| asked(b) == Some(v))
}
/// Nothing may be where the checks mount a folder of dependencies: the mount
/// would hide it. Whoever put it there can still remove it.
pub(crate) fn free(w: &V, r: &V) -> Result<()> {
    for name in r["deps"].strings() {
        let to = tree(w).join(name);
        check!(
            !to.is_symlink() && (!to.exists() || (to.is_dir() && files(&to)?.is_empty())),
            409,
            format!(
                "{} · {}{name}. {}",
                tr("Failed check"),
                tr("The worktree directory must be empty or absent to mount "),
                tr("Remove it: the checks use the one of the project.")
            )
        );
    }
    Ok(())
}
pub(crate) fn dependencies(w: &V, r: &V) -> Result<Vec<String>> {
    let mut args = Vec::new();
    for name in r["deps"].strings() {
        check!(
            r["sandbox"] == "linux" && matches!(name, "node_modules" | "vendor"),
            400,
            "Dependency mount denied"
        );
        let from = source(w).join(name);
        let sub = format!("{name}/");
        check!(
            from.is_dir()
                && from.canonicalize()? == from
                && git(
                    source(w),
                    &[
                        "ls-files",
                        "--others",
                        "--ignored",
                        "--exclude-standard",
                        "--directory",
                        "--",
                        &sub
                    ]
                )? == sub,
            409,
            format!(
                "{}{name}",
                tr("Install dependencies in an ignored directory without symlinks · ")
            )
        );
        let (manifest, locks) = manifests(name).split_first().unwrap();
        let selected = locks
            .iter()
            .copied()
            .filter(|file| source(w).join(file).exists() || tree(w).join(file).exists())
            .collect::<Vec<_>>();
        check!(
            !selected.is_empty(),
            409,
            format!("{}{name}", tr("A lock file is required for "))
        );
        for f in std::iter::once(*manifest).chain(selected) {
            let a = source(w).join(f);
            let b = tree(w).join(f);
            check!(
                a.is_file()
                    && b.is_file()
                    && !a.is_symlink()
                    && !b.is_symlink()
                    && try_git(tree(w), &["ls-files", "--error-unmatch", "--", f])? == f
                    && alike(f, &fs::read(a)?, &fs::read(b)?),
                409,
                format!(
                    "{}{f}. {}",
                    tr("Dependencies do not match the check · verify "),
                    tr("The checks use the packages of the project folder: install the same ones there, or stop mounting them with claude-relais init --no-deps.")
                )
            );
        }
        args.extend([
            "--ro-bind".to_owned(),
            from.to_string_lossy().to_string(),
            format!("/work/{name}"),
        ]);
    }
    Ok(args)
}
/// The sandbox has no network beyond its own loopback, and an empty `/etc`.
/// These two files let a check reach a server it starts itself by the name
/// `localhost`, without showing it the names known to the machine.
const HOSTS: [(&str, &str); 2] = [
    (
        "hosts",
        "127.0.0.1 localhost\n::1 localhost ip6-localhost ip6-loopback\n",
    ),
    ("nsswitch.conf", "hosts: files\n"),
];
/// What the sandbox shows of this machine, besides Node and npm, and where it
/// looks for programs there.
const SHOWN: [&str; 9] = [
    "/usr",
    "/bin",
    "/lib",
    "/lib64",
    "/sbin",
    "/etc/ld.so.cache",
    "/etc/alternatives",
    "/home/linuxbrew/.linuxbrew",
    "/opt/homebrew",
];
const PROGRAMS: [&str; 4] = [
    "/home/linuxbrew/.linuxbrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
];
/// The folders of dependencies a project has ready for its checks.
pub(crate) fn mountable(repo: &Path) -> Vec<&'static str> {
    let ready = |name: &&str| {
        let own = json!({"repo":repo,"path":repo});
        dependencies(&own, &json!({"sandbox":"linux","deps":[name]})).is_ok()
    };
    ["node_modules", "vendor"]
        .into_iter()
        .filter(ready)
        .collect()
}
/// Said of a command whose program is installed on this machine, but not where
/// the sandbox looks: a version manager keeps its own in the home folder.
pub(crate) fn hidden(command: &str) -> Option<String> {
    let name = command.split_whitespace().find(|s| !s.contains('='))?;
    let seen = |dir: &&str| {
        let file = Path::new(dir).join(name).canonicalize();
        file.is_ok_and(|p| SHOWN.iter().any(|d| p.starts_with(d)))
    };
    let known = name.contains('/') || matches!(name, "node" | "npm" | "npx");
    (!known && process::path_to(name).is_some() && !PROGRAMS.iter().any(seen)).then(|| {
        format!("{name}{}", tr(" is installed where the sandbox does not look. Install it for the whole machine, or run the checks outside with claude-relais init --trusted --no-deps --accept."))
    })
}
/// What to do about a command that found a program missing in the sandbox.
fn remedy(w: &V, r: &V, command: &str) -> Option<String> {
    if r["sandbox"] != "linux" {
        return None;
    }
    hidden(command).or_else(|| {
        let ready = mountable(source(w));
        (!ready.is_empty() && r["deps"].list().is_empty()).then(|| {
            format!("{}{}", tr("The checks do not see the installed dependencies. Mount them with claude-relais init --deps "), ready.join(","))
        })
    })
}
fn confined(c: &State, w: &V, r: &V, peers: Option<&Path>) -> Result<Command> {
    let mut cmd = Command::new("bwrap");
    cmd.args([
        "--die-with-parent",
        "--unshare-all",
        "--new-session",
        "--clearenv",
        "--tmpfs",
        "/tmp",
        "--dev",
        "/dev",
        "--proc",
        "/proc",
        "--dir",
        "/etc",
    ]);
    for folder in SHOWN {
        let path = Path::new(folder);
        if !path.exists() {
            continue;
        }
        let real = path.canonicalize()?;
        cmd.arg(if real != path {
            "--symlink"
        } else {
            "--ro-bind"
        })
        .arg(real)
        .arg(path);
    }
    for (name, text) in HOSTS {
        let file = c.root.join("sandbox").join(name);
        if fs::read_to_string(&file).ok().as_deref() != Some(text) {
            atomic(&file, text)?
        }
        cmd.arg("--ro-bind").arg(file).arg(format!("/etc/{name}"));
    }
    let mut bins = vec![];
    // Node is optional and is only needed when the project itself uses it.
    if let Some(node) = process::path_to("node") {
        let bin = node.parent().unwrap();
        if ["/usr", "/home/linuxbrew/.linuxbrew", "/opt/homebrew"]
            .iter()
            .any(|d| bin.starts_with(d))
        {
            bins.push(bin.display().to_string())
        } else if !node.starts_with(source(w)) && !node.starts_with(tree(w)) {
            cmd.args(["--ro-bind"])
                .arg(node.as_path())
                .arg("/opt/relais/node");
            let npm = bin.join("../lib/node_modules/npm");
            if npm.join("bin/npm-cli.js").exists() {
                cmd.arg("--ro-bind").arg(npm.canonicalize()?).args([
                    "/opt/npm",
                    "--symlink",
                    "/opt/npm/bin/npm-cli.js",
                    "/opt/relais/npm",
                ]);
                if npm.join("bin/npx-cli.js").exists() {
                    cmd.args(["--symlink", "/opt/npm/bin/npx-cli.js", "/opt/relais/npx"]);
                }
            }
            bins.push("/opt/relais".into())
        }
    }
    bins.push(PROGRAMS.join(":"));
    cmd.arg("--bind").arg(tree(w)).args([
        "/work",
        "--chdir",
        "/work",
        "--setenv",
        "HOME",
        "/tmp",
        "--setenv",
        "PATH",
        &bins.join(":"),
        "--setenv",
        "CI",
        "true",
        "--setenv",
        "LANG",
        "C.UTF-8",
    ]);
    if tree(w).join(".git").is_file() {
        cmd.args(["--ro-bind", "/dev/null", "/work/.git"]);
    }
    if let Some(dir) = peers {
        cmd.arg("--ro-bind")
            .arg(dir)
            .args(["/relais", "--setenv", "RELAIS_PROJECTS", "/relais"]);
    }
    free(w, r)?;
    cmd.args(dependencies(w, r)?).arg("/bin/sh");
    Ok(cmd)
}
pub(crate) struct Outcome {
    pub ok: bool,
    pub exit: i32,
    pub tail: String,
    pub ms: i64,
    /// What the output says has failed, when the check failed.
    failed: failures::Report,
    log: PathBuf,
}
impl Outcome {
    /// Killed, or stopped after some failures without the count a runner ends
    /// on: the machine or a test that hangs, as much as the work.
    fn short(&self) -> bool {
        !self.ok && (self.exit > 128 || !self.failed.complete && !self.failed.names.is_empty())
    }
}
/// The code by which a command says that it could not answer, as the system
/// names a failure that may pass: what it needs is away, or busy.
const AWAY: i32 = 75;
/// A command of the project that says nothing of the work, neither good nor bad:
/// the same one may answer later.
#[derive(Debug)]
pub(crate) struct Silence {
    pub name: String,
    pub text: String,
    pub log: PathBuf,
    /// The command itself asks for another time. Otherwise it was cut, and the
    /// work may be what hangs it.
    pub asked: bool,
    /// The commit that holds all the work, when it was saved before the command:
    /// whatever else is in the worktree came after it.
    pub saved: Option<String>,
}
impl std::fmt::Display for Silence {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.text)
    }
}
impl std::error::Error for Silence {}
impl Silence {
    fn of(name: &str, text: String, log: &Path, asked: bool) -> anyhow::Error {
        let (name, log) = (name.to_owned(), log.to_owned());
        Self {
            name,
            text,
            log,
            asked,
            saved: None,
        }
        .into()
    }
    /// The same error, with the commit that had all the work before that command.
    fn after(e: anyhow::Error, saved: Option<String>) -> anyhow::Error {
        match e.downcast::<Self>() {
            Ok(said) => Self { saved, ..said }.into(),
            Err(e) => e,
        }
    }
}
pub(crate) fn silence(e: &anyhow::Error) -> Option<&Silence> {
    e.downcast_ref()
}
/// What is kept of an output to look for failures, and what its log holds.
const OUTPUT: usize = 2_000_000;
const LOG: usize = 64_000;
/// The end of a text, from the start of a line where there is one.
fn tail(s: &str, n: usize) -> &str {
    let from = s
        .char_indices()
        .rev()
        .nth(n.saturating_sub(1))
        .map_or(0, |(i, _)| i);
    let end = &s[from..];
    match end.find('\n') {
        Some(line) if from > 0 && line < end.len() / 2 => &end[line + 1..],
        _ => end,
    }
}
/// Reads to the end, and copies what comes to the log as it comes: a check
/// that hangs can be read before it ends, and its silence measured.
fn collect(mut stream: UnixStream, mut live: Option<std::fs::File>) -> io::Result<String> {
    let mut sent = 0;
    let mut bytes = Vec::new();
    let mut block = [0; 8192];
    loop {
        let n = stream.read(&mut block)?;
        if n == 0 {
            break;
        }
        bytes.extend_from_slice(&block[..n]);
        sent += n;
        if let Some(file) = live.as_mut().filter(|_| sent <= OUTPUT) {
            let _ = file.write_all(&block[..n]);
        }
        if bytes.len() > OUTPUT {
            bytes.drain(..bytes.len() - OUTPUT);
        }
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}
/// The check of a ticket that runs now, for whoever looks at the ticket.
pub(crate) struct Current(PathBuf);
impl Drop for Current {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}
/// The same for one that had no answer, until it is played again.
pub(crate) fn awaits(c: &State, id: &str, said: &Silence, at: i64) -> Result<Current> {
    let file = crate::jobs::dir(c, id)?.join("check.json");
    write_json(
        &file,
        &json!({"name":said.name,"since":now(),"log":said.log,"again":at}),
    )?;
    Ok(Current(file))
}
/// What a ticket at work waits for then, if it does.
pub(crate) fn awaited(check: &V) -> Option<String> {
    let (name, at) = (check.s("name"), check["again"].as_i64()?);
    Some(if at > now() {
        let text = tr(" gave no answer · tried again at ");
        format!("{name}{text}{}", backlog::clock(at))
    } else {
        // Others took its place meanwhile, or its turn to deliver.
        let text = tr(" gave no answer · tried again as soon as there is a place");
        format!("{name}{text}")
    })
}
/// Whether the job of a ticket played the checks of a whole work when it was cut: none
/// that ends leaves this record.
pub(crate) fn midst(c: &State, id: &str) -> bool {
    let check = crate::jobs::dir(c, id).and_then(|dir| read_json(dir.join("check.json"), V::Null));
    check
        .is_ok_and(|check| matches!(check.s("name"), "check" | "regression") && !check.has("again"))
}
pub(crate) fn current(c: &State, id: &str) -> Result<V> {
    if crate::jobs::running(c, id)?.is_null() {
        return Ok(V::Null);
    }
    let mut check = read_json(crate::jobs::dir(c, id)?.join("check.json"), V::Null)?;
    if check.is_object() {
        let heard = std::fs::metadata(check.s("log")).and_then(|m| m.modified());
        if let Ok(age) = heard.map(|t| t.elapsed().unwrap_or_default()) {
            check["heard"] = json!(now() - age.as_millis() as i64)
        }
    }
    Ok(check)
}
pub(crate) fn execute(
    c: &State,
    w: &V,
    r: &V,
    command: &str,
    name: &str,
    stop: &Cancel,
    peers: Option<&Path>,
) -> Result<Outcome> {
    check!(
        !command.trim().is_empty(),
        400,
        "Check command missing from project settings"
    );
    let sandbox = r["sandbox"] == "linux";
    check!(
        !sandbox || process::sandbox()?,
        409,
        "Bubblewrap unavailable. Install bwrap and enable Linux user namespaces."
    );
    let mut cmd = if sandbox {
        confined(c, w, r, peers)?
    } else {
        Command::new("/bin/sh")
    };
    cmd.current_dir(tree(w)).args(["-eu", "-c", command]);
    if matches!(name, "merge" | "deploy") {
        for (k, _) in env::vars_os() {
            if k.to_string_lossy().starts_with("RELAIS_") {
                cmd.env_remove(k);
            }
        }
    } else {
        cmd.env_clear();
    }
    cmd.env("PATH", envvar("PATH"))
        .env(
            "HOME",
            if sandbox {
                PathBuf::from("/tmp")
            } else {
                env_home()?
            },
        )
        .env("LANG", "C.UTF-8")
        .env("CI", "true")
        .process_group(0);
    if !sandbox {
        if let Some(dir) = peers {
            cmd.env("RELAIS_PROJECTS", dir);
        }
    }
    let start = now();
    let timer = Instant::now();
    let folder = c.root.join("jobs").join(w.s("id"));
    let log = folder.join("logs").join(format!("{start}-{name}.log"));
    atomic(&log, "")?;
    let current = folder.join("check.json");
    write_json(&current, &json!({"name":name,"since":start,"log":log}))?;
    let _done = Current(current);
    let limit = Duration::from_secs(patience(r, name) as u64);
    let (read, write) = UnixStream::pair()?;
    let wake = read.try_clone()?;
    let interrupted = "Check interrupted";
    check!(!stop.stopped(), 409, interrupted);
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(OwnedFd::from(write.try_clone()?))
        .stderr(OwnedFd::from(write))
        .spawn()?;
    drop(cmd);
    let live = std::fs::OpenOptions::new().append(true).open(&log).ok();
    let thread = std::thread::spawn(move || collect(read, live));
    let exit = loop {
        let late = timer.elapsed() >= limit;
        if stop.stopped() || late {
            process::group_signal(child.id(), libc::SIGKILL);
            let _ = child.wait();
            let _ = wake.shutdown(std::net::Shutdown::Read);
            check!(late && !stop.stopped(), 409, interrupted);
            let output = thread.join().map_err(|_| anyhow!(interrupted))??;
            let text = outlasted(name, limit, &output, &log);
            // Cut in the middle, these may have done a part of it.
            if matches!(name, "merge" | "deploy") {
                bail!(text)
            }
            return Err(Silence::of(name, text, &log, false));
        }
        if let Some(status) = child.wait_timeout(Duration::from_millis(100))? {
            // As a shell reports a command killed by a signal.
            break status
                .code()
                .unwrap_or_else(|| 128 + status.signal().unwrap_or_default());
        }
    };
    // A daemon spawned by a check may still hold the output pipe open.
    process::group_signal(child.id(), libc::SIGKILL);
    if !thread.is_finished() {
        let _ = wake.shutdown(std::net::Shutdown::Read);
    }
    let output = thread.join().map_err(|_| anyhow!(interrupted))??;
    let mut from = output.len().saturating_sub(LOG);
    while !output.is_char_boundary(from) {
        from += 1
    }
    atomic(&log, &output[from..])?;
    let ok = exit == 0;
    let mut failed = if ok {
        Default::default()
    } else {
        failures::report(&output)
    };
    if exit == AWAY && failed.names.is_empty() {
        let away = tr(" could not answer (exit 75).");
        let text = format!("{name}{away}{}", stood(&output, &log));
        return Err(Silence::of(name, text, &log, true));
    }
    let detail = if peers.is_some() {
        tr("Inspect the joint check log on this device.")
    } else {
        tail(output.trim(), 1600)
    };
    check!(
        !output.lines().any(|s| s.starts_with("bwrap:")) && !matches!(exit, 126 | 127),
        409,
        format!(
            "{}{detail}{}",
            tr("Check command unavailable · "),
            remedy(w, r, command)
                .map(|text| format!(" · {text}"))
                .unwrap_or_default()
        )
    );
    failed.complete &= exit <= 128;
    Ok(Outcome {
        ok,
        exit,
        tail: detail.into(),
        ms: now() - start,
        failed,
        log,
    })
}
/// How many seconds a command of the project may take. A deployment has the time
/// of a check, unless the project gives it its own.
pub(crate) fn patience(r: &V, name: &str) -> i64 {
    let own = r["deploySeconds"].as_i64().filter(|_| name == "deploy");
    own.unwrap_or_else(|| r.i("timeoutSeconds"))
}
/// Where a command stood when it ended, and the file that holds the rest.
fn stood(output: &str, log: &Path) -> String {
    let last = output.lines().rev().find(|s| !s.trim().is_empty());
    let last = last.map(|s| format!(" {}{}", tr("Last line · "), cut(s.trim(), 300)));
    let last = last.unwrap_or_default();
    format!("{last} · {}{}", tr("Log: "), log.display())
}
/// What the person reads when a command reaches its limit: which one, how long
/// it was given and where it stood.
fn outlasted(name: &str, limit: Duration, output: &str, log: &Path) -> String {
    let mut text = format!(
        "{name}{}{} s.{}",
        tr(" was stopped at its limit of "),
        limit.as_secs(),
        stood(output, log)
    );
    if name == "deploy" {
        // Twelve hours are the most it can be given.
        let more = (limit.as_secs() * 2).min(43_200);
        if more > limit.as_secs() {
            text += &format!(" · claude-relais init --deploy-timeout {more}")
        }
    }
    text
}
/// A detached copy of a commit, removed once the commands have run on it.
fn on_copy<T>(
    c: &State,
    repo: &Path,
    commit: &str,
    work: impl FnOnce(&V) -> Result<T>,
) -> Result<T> {
    let id = format!("verify-{}", uid());
    let dir = c.root.join("verify");
    private_dir(&dir)?;
    let w = json!({"id":id,"path":dir.join(&id),"repo":repo});
    add_worktree(repo, &["--detach", w.s("path"), commit])?;
    let result = work(&w);
    // What the commands have left there may resist, and says nothing of what they
    // did. A disk that they left mounted there is not to be emptied.
    let stays = tidy::mounted(tree(&w));
    if !stays && git(repo, &["worktree", "remove", "--force", w.s("path")]).is_err() {
        let _ = tidy::clear(tree(&w), &Cancel::default());
    }
    result
}
/// Run the merge or the deployment of a project on a clean copy of a commit,
/// with the access of the person: outside the sandbox, in their environment.
pub(crate) fn outside(
    c: &State,
    w: &V,
    r: &V,
    t: &V,
    (name, command): (&str, &str),
    commit: &str,
    stop: &Cancel,
) -> Result<()> {
    on_copy(c, source(w), commit, |copy| {
        // The log stays with the ticket, not with the copy.
        let copy = &copy.clone().with(json!({"id":w["id"]}));
        if !r.s("prepare").is_empty() {
            let out = execute(c, copy, r, r.s("prepare"), "prepare", stop, None)?;
            check!(
                out.ok,
                409,
                format!("{}{}", tr("Preparation failed · "), out.tail)
            )
        }
        let open = r.clone().with(json!({"sandbox":"trusted"}));
        let repo = source(w).to_string_lossy();
        let with = w["stack"].list().iter().map(|one| one.s("id"));
        let with = with.collect::<Vec<_>>().join(" ");
        let given = [
            ("TICKET", t.s("id")),
            ("COMMIT", commit),
            ("BASE", w.s("baseRef").trim_start_matches("refs/heads/")),
            ("BRANCH", w.s("branch").trim_start_matches("refs/heads/")),
            ("REQUEST", t.s("link")),
            ("REPO", &repo),
            // The other tickets that this commit delivers.
            ("WITH", &with),
        ]
        .map(|(k, v)| format!("RELAIS_{k}={}", process::quote(v)))
        .join(" ");
        let command = format!("export {given}\n{command}");
        let out = execute(c, copy, &open, &command, name, stop, None)?;
        let failed = if name == "merge" {
            tr("Merge command failed · ")
        } else {
            tr("Deployment failed · ")
        };
        check!(out.ok, 409, format!("{failed}{}", out.tail));
        Ok(())
    })
}
/// Where a check takes the test files it is given, and only those.
const TESTS: &str = "{tests}";
/// The most files played again alone.
const ALONE: usize = 8;
/// The same once the suite has stopped before its end twice: it gives no
/// better answer.
const PARTIAL: usize = 40;
/// What a session reads of a failed check.
const REPORT: usize = 2400;
/// A check this short is played again whole, or on the base, without a second
/// thought. A longer one has to earn it.
const SHORT: i64 = 120_000;
/// The check runs on the test files a change touches: a few seconds where the
/// whole suite, kept for the regression, takes minutes.
pub(crate) fn targeted(command: &str) -> bool {
    command.contains(TESTS)
}
fn aimed(command: &str, files: &[String]) -> String {
    let files = files
        .iter()
        .map(|f| {
            let dot = if f.starts_with('-') { "./" } else { "" };
            format!("'{dot}{}'", f.replace('\'', "'\\''"))
        })
        .collect::<Vec<_>>();
    command.replace(TESTS, &files.join(" "))
}
/// What a command says on the commit the work started from. Kept for this
/// commit and this command: every ticket of the same base reads it.
fn on_base(c: &State, w: &V, r: &V, name: &str, command: &str, stop: &Cancel) -> Result<V> {
    let base = ground(w);
    let key = digest(
        json!([
            w["repo"],
            base,
            command,
            r["prepare"],
            r["sandbox"],
            r["deps"]
        ])
        .to_string(),
    );
    let file = c.root.join("bases").join(format!("{key}.json"));
    let kept = read_json(&file, V::Null)?;
    if kept.is_object() {
        return Ok(kept);
    }
    let found = on_copy(c, source(w), base, |copy| {
        if !r.s("prepare").is_empty() {
            let out = execute(c, copy, r, r.s("prepare"), "prepare", stop, None)?;
            check!(
                out.ok,
                409,
                format!("{}{}", tr("Preparation failed · "), out.tail)
            )
        }
        let out = execute(c, copy, r, command, name, stop, None)?;
        Ok(
            json!({"ok":out.ok,"failed":out.failed.names,"complete":out.failed.complete,"short":out.short()}),
        )
    })?;
    // A run cut short says something of the machine, not of the commit.
    if !found.b("short") {
        write_json(&file, &found)?
    }
    Ok(found)
}
/// What is said of a run that stops before its end and that proves nothing.
fn stuck(name: &str, out: &Outcome) -> anyhow::Error {
    let last = out.tail.trim().lines().last().unwrap_or_default();
    let text = format!(
        "{name}{}{} · {}{}",
        tr(" stops before its end, and no new failure is confirmed. Last line · "),
        cut(last, 300),
        tr("Log: "),
        out.log.display()
    );
    Silence::of(name, text, &out.log, false)
}
/// A failed check, read against the base and against chance, without a model.
/// A test that already failed before the change, or that passes twice when it
/// is played again, is not this ticket's business: such names are returned
/// when nothing else fails. Otherwise the text for the session is. A run that
/// stops before its end is never the session's business by itself.
fn judge(
    c: &State,
    w: &V,
    r: &V,
    (name, command): (&str, &str),
    out: &Outcome,
    stop: &Cancel,
) -> Result<std::result::Result<Vec<String>, String>> {
    let mut out = out;
    let mut names = out.failed.names.keys().cloned().collect::<Vec<_>>();
    let mut places = out.failed.files.clone();
    let mut twice = names.clone();
    let second;
    let mut short = out.short();
    if short {
        second = execute(c, w, r, command, name, stop, None)?;
        if second.ok {
            let once = tr(" · stopped before its end once, then passed");
            return Ok(Ok(vec![format!("{name}{once}")]));
        }
        short = second.short();
        out = &second;
        let found = &second.failed;
        twice.retain(|n| found.names.contains_key(n));
        if short {
            names.extend(found.names.keys().cloned());
            names.sort();
            names.dedup();
            places.extend(found.files.clone())
        } else {
            names = found.names.keys().cloned().collect();
            places = found.files.clone()
        }
    }
    let whole = format!("{name} ({}) · {}", out.exit, out.tail);
    if names.is_empty() {
        // A check that fails on the base may be the very defect to repair.
        let same = (short || out.ms < SHORT) && !on_base(c, w, r, name, command, stop)?.b("ok");
        if same && short {
            return Err(stuck(name, out));
        }
        let note = if same {
            "\n(This check also fails without the change, and no list of failed tests tells them apart.)"
        } else {
            ""
        };
        return Ok(Err(format!("{whole}{note}")));
    }
    let files = names
        .iter()
        .map(|n| places.get(n).cloned())
        .filter(|file| !short || file.is_some())
        .collect::<Option<std::collections::BTreeSet<_>>>()
        .unwrap_or_default()
        .into_iter()
        .filter(|f| tree(w).join(f).is_file())
        .collect::<Vec<_>>();
    let check = r.s("check");
    // The names of this run that a new one gives again. All of them when it
    // does not go to its end: it proves nothing. After a suite that does not
    // either, nothing is held against the work without a proof.
    let again = |command: &str, names: &[String]| -> Result<Vec<String>> {
        let out = execute(c, w, r, command, name, stop, None)?;
        Ok(names
            .iter()
            .filter(|n| {
                !out.ok && (out.failed.names.contains_key(*n) || !out.failed.complete && !short)
            })
            .cloned()
            .collect())
    };
    let most = if short { PARTIAL } else { ALONE };
    let (new, before, chance);
    if targeted(check) && !files.is_empty() && files.len() <= most {
        // The files that fail, alone: seconds, where the suite takes minutes.
        let alone = aimed(check, &files);
        let mut still = again(&alone, &names)?;
        if still.len() < names.len() && !short {
            let twice = again(&alone, &names)?;
            still.extend(twice);
            still.sort();
            still.dedup()
        }
        let mut args = vec!["ls-tree", "-r", "--name-only", "-z", ground(w), "--"];
        args.extend(files.iter().map(String::as_str));
        let there = git(tree(w), &args)?
            .split('\0')
            .filter(|f| !f.is_empty())
            .map(str::to_owned)
            .collect::<Vec<_>>();
        let found = if still.is_empty() || there.is_empty() {
            V::Null
        } else {
            on_base(c, w, r, name, &aimed(check, &there), stop)?
        };
        if short && found.b("short") {
            return Err(stuck(name, out));
        }
        let old = |n: &&String| found.b("complete") && found["failed"].i(n) > 0;
        before = still.iter().filter(old).cloned().collect::<Vec<_>>();
        new = still
            .iter()
            .filter(|n| !old(n))
            .cloned()
            .collect::<Vec<_>>();
        chance = names
            .iter()
            .filter(|n| !still.contains(n))
            .cloned()
            .collect::<Vec<_>>();
    } else {
        let found = on_base(c, w, r, name, command, stop)?;
        let mut left = if found.b("ok") {
            names.clone()
        } else if found.b("complete") {
            failures::added(&out.failed.names, &found["failed"])
        } else if short {
            return Err(stuck(name, out));
        } else {
            return Ok(Err(whole));
        };
        if short {
            left.retain(|n| twice.contains(n))
        }
        before = names
            .iter()
            .filter(|n| !left.contains(n))
            .cloned()
            .collect::<Vec<_>>();
        let first = left.clone();
        if !left.is_empty() && out.ms < SHORT && !short {
            left = again(command, &first)?;
            if left.is_empty() {
                left = again(command, &first)?
            }
        }
        chance = first
            .iter()
            .filter(|n| !left.contains(n))
            .cloned()
            .collect::<Vec<_>>();
        new = left
    }
    if new.is_empty() {
        if short {
            return Err(stuck(name, out));
        }
        let mut known = before;
        known.extend(
            chance
                .iter()
                .map(|n| format!("{}{}", cut(n, 240), tr(" · unstable, passes alone"))),
        );
        return Ok(Ok(known));
    }
    let mut text = format!(
        "{name} ({}) · these fail with the change and not before it:\n{}",
        out.exit,
        new.iter()
            .take(12)
            .map(|s| cut(s, 160))
            .collect::<Vec<_>>()
            .join("\n")
    );
    if new.len() > 12 {
        text.push_str(&format!("\nand {} more", new.len() - 12))
    }
    if before.is_empty() && chance.is_empty() {
        let room = REPORT.saturating_sub(text.chars().count() + 2);
        text.push_str(&format!("\n\n{}", tail(&out.tail, room)))
    }
    Ok(Err(text))
}
pub(crate) fn verify_recipe(c: &State, project: &str, r: &V) -> Result<V> {
    check!(
        !r.s("check").is_empty() || !r.s("regression").is_empty(),
        400,
        "No check command. Use init with --check or --regression."
    );
    let live = current_base(c, project, r, &V::Null)?;
    let stop = Cancel::default();
    let _signals = stop.signals()?;
    on_copy(c, source(&live), live.s("start"), |w| {
        let path = tree(w);
        let logs = c.root.join("jobs").join(w.s("id")).join("logs");
        let mut controls = vec![];
        for name in ["prepare", "check", "regression"] {
            let command = r.s(name);
            // Nothing has changed yet: a check on the files a change touches
            // has none to run on. The regression covers it.
            if command.is_empty()
                || (name == "regression" && command == r.s("check"))
                || (name == "check" && targeted(command))
            {
                continue;
            }
            let res = execute(c, w, r, command, name, &stop, None)?;
            check!(
                res.ok,
                409,
                format!(
                    "{}{name}{}{}\n{}",
                    tr("Base checks failed · "),
                    tr(" · logs in "),
                    logs.display(),
                    res.tail
                )
            );
            check!(
                at(path, "HEAD")? == live.s("start") && !dirty(path)?,
                409,
                format!(
                    "{}{name}",
                    tr("Project commands modified the verification checkout · ")
                )
            );
            controls.push(json!({"name":name,"ms":res.ms}))
        }
        Ok(
            json!({"project":project,"base":live["start"],"controls":controls,"logs":logs,"dependencies":r["deps"],"sandbox":r["sandbox"],"modelRequests":0}),
        )
    })
}
pub(crate) fn setup(c: &State, w: &mut V, r: &V, stop: &Cancel) -> Result<()> {
    // Work that changes the packages can still be taken up again: its checks say
    // what to install.
    let mut args = vec!["diff", "--name-only", ground(w), "--"];
    for name in r["deps"].strings() {
        args.extend(manifests(name))
    }
    if git(tree(w), &args)?.is_empty() {
        dependencies(w, r)?;
    }
    // The session settles an open merge first, or one that was saved with its
    // marks when it stopped. The checks then come back here.
    let settled = conflicted(w).is_empty() && !midway(tree(w))?;
    if !r.s("prepare").is_empty() && !w.b("prepared") && settled {
        // What it leaves there is only its own if nothing waited for a commit.
        let path = tree(w);
        let saved = (!dirty(path)?).then(|| at(path, "HEAD")).transpose()?;
        let out = execute(c, w, r, r.s("prepare"), "prepare", stop, None);
        let out = out.map_err(|e| Silence::after(e, saved))?;
        check!(
            out.ok,
            409,
            format!("{}{}", tr("Preparation failed · "), out.tail)
        );
        check!(!dirty(tree(w))?, 409, "Preparation modified tracked files.");
        w["prepared"] = json!(true);
        save(c, w)?
    }
    Ok(())
}
/// The frozen tests that differ from the version to keep: the one that failed
/// first, or the one the holder has accepted since.
pub(crate) fn thawed(path: &Path, red: &V, at: Option<&str>) -> Result<Vec<String>> {
    let kept = red.s(if red.has("revised") { "revised" } else { "sha" });
    let mut args = vec!["diff", "--name-only", "-z", kept];
    args.extend(at);
    args.push("--");
    args.extend(red["files"].strings());
    Ok(git(path, &args)?
        .split('\0')
        .filter(|f| !f.is_empty())
        .map(str::to_owned)
        .collect())
}
pub(crate) fn frozen(w: &V) -> Result<()> {
    check!(
        !w.has("red") || thawed(tree(w), &w["red"], None)?.is_empty(),
        409,
        "A frozen test changed. Restore it, or let its holder accept a new one with claude-relais red ID --commit SHA."
    );
    Ok(())
}
/// The holder accepts a commit of the ticket as the new frozen test. The first
/// failure stays as the proof that the test once caught the defect.
pub(crate) fn revise(c: &State, w: &mut V, commit: &str) -> Result<String> {
    check!(w.has("red"), 409, "This ticket has no frozen test yet.");
    let path = tree(w).to_owned();
    let commit = crate::git::at(&path, commit)?;
    check!(
        crate::git::ancestor(&path, w["red"].s("sha"), &commit)?
            && crate::git::ancestor(&path, &commit, "HEAD")?,
        409,
        "This commit is not on the branch of the ticket, after its failing test."
    );
    let files = thawed(&path, &w["red"], Some(&commit))?;
    check!(
        !files.is_empty(),
        409,
        "The frozen test is the same in this commit."
    );
    w["red"]["revised"] = json!(commit);
    save(c, w)?;
    Ok(format!(
        "{}{} · {}",
        tr("Frozen test replaced by the one of "),
        &commit[..12],
        files.join(", ")
    ))
}
pub(crate) fn red(c: &State, w: &mut V, t: &V, r: &V, stop: &Cancel) -> Result<String> {
    check!(
        t["proof"] == "tests" && !w.has("red"),
        409,
        "Failing test step missing or already done"
    );
    check!(!r.s("check").is_empty(), 409, "Set check to run the test");
    let path = tree(w);
    let (mut files, known) = (stage(path)?, changes(path, w.s("base"))?);
    check!(
        known.iter().all(|f| is_test(f, r)),
        409,
        "Keep the code identical to the base until the test fails"
    );
    // Whoever wrote the tests may have put some in a commit. So does this step,
    // and a power cut can then take what it notes next.
    files.extend(known);
    files.sort();
    files.dedup();
    check!(
        !files.is_empty() && files.iter().all(|f| is_test(f, r)),
        409,
        "Only test changes are allowed at this step"
    );
    let mut run = files.clone();
    run.retain(|f| runs_as_test(f, r) && path.join(f).exists());
    let command = if targeted(r.s("check")) && run.is_empty() {
        // Only the whole suite says which tests read these files.
        r.s("regression").to_owned()
    } else {
        aimed(r.s("check"), &run)
    };
    let before = git(path, &["write-tree"])?;
    let res = execute(c, w, r, &command, "red", stop, None)?;
    check!(
        !res.ok,
        409,
        "Test already passes. Demonstrate the bug before changing code."
    );
    stage(path)?;
    check!(
        git(path, &["write-tree"])? == before,
        409,
        "Evidence changed while running tests"
    );
    let commit = snapshot(c, w, "Failing test")?;
    w["red"] = json!({"sha":commit,"files":files,"command":r["check"]});
    save(c, w)?;
    // Without this record, that commit would keep the step from being done again.
    crate::jobs::flush(c, w);
    Ok(format!(
        "{}{} · {}",
        tr("Confirmed failing test at "),
        &commit[..12],
        tail(&res.tail, 600)
    ))
}
pub(crate) fn check_work(
    c: &State,
    w: &mut V,
    t: &V,
    r: &V,
    full: bool,
    stop: &Cancel,
) -> Result<V> {
    if joint(t) {
        check!(
            w["peers"].list().len() as i64 == t["workspacePlan"].i("size") - 1
                && peers::joint_check(r.s("regression")),
            409,
            "The joint regression must use RELAIS_PROJECTS."
        )
    }
    if t["proof"] == "tests" {
        check!(
            w.has("red") && w["red"]["command"] == r["check"],
            409,
            "Use red before implementing the fix"
        )
    }
    let touched = if targeted(r.s("check")) {
        let mut files = changes(tree(w), w.s("base"))?;
        files.extend(stage(tree(w))?);
        files.sort();
        files.dedup();
        files.retain(|f| runs_as_test(f, r) && tree(w).join(f).is_file());
        files
    } else {
        vec![]
    };
    let check = !r.s("check").is_empty() && (!targeted(r.s("check")) || !touched.is_empty());
    let regression =
        !r.s("regression").is_empty() && (full || !check || t["proof"] == "regression");
    let mut commands = vec![];
    if check && (!regression || r["check"] != r["regression"]) {
        commands.push(("check", aimed(r.s("check"), &touched)))
    }
    if regression {
        commands.push(("regression", r.s("regression").to_owned()))
    }
    check!(
        !commands.is_empty(),
        409,
        "Configure local checks for this project"
    );
    check!(
        w.i("checks") < 8,
        409,
        "Eight failed checks. Intervention required."
    );
    frozen(w)?;
    free(w, r)?;
    let commit = record(c, w, t, &forge::subject(w, t, r))?;
    // One that has its commit was handed in before: what a person has done since
    // is not part of it.
    if w["handed"].is_object() && !w["handed"].has("sha") {
        w["handed"]["sha"] = json!(commit);
        save(c, w)?
    }
    // What follows may last. Cut from here on, even with the machine, the work
    // that a session handed in goes on without another one.
    crate::jobs::flush(c, w);
    let done = played(c, w, t, r, &commands, &commit, stop);
    done.map_err(|e| Silence::after(e, Some(commit)))
}
/// Plays the checks of a work that was just saved on this commit.
fn played(
    c: &State,
    w: &mut V,
    t: &V,
    r: &V,
    commands: &[(&str, String)],
    commit: &str,
    stop: &Cancel,
) -> Result<V> {
    let regression = commands.iter().any(|(name, _)| *name == "regression");
    // The base may have moved since the last preparation.
    setup(c, w, r, stop)?;
    if changes(tree(w), w.s("base"))?.is_empty() {
        // Checked again, it would stop here each time: a session goes on instead.
        w.without(&["handed"]);
        save(c, w)?;
        return Err(fault(409, "No changes to verify"));
    }
    // Left for later, the full check of this commit does not run the other again.
    let last = &w["last"];
    let left = last["sha"] == commit && !last["gates"].strings().contains(&"regression");
    let passed = if left && !joint(t) {
        last.clone()
    } else {
        V::Null
    };
    w.without(&["last"]);
    save(c, w)?;
    let mut gates = vec![];
    let mut known = vec![];
    let mut failed = vec![];
    for (name, command) in commands {
        let (name, command) = (*name, command.as_str());
        if regression && name == "check" && passed["gates"].strings().contains(&name) {
            gates.push(name);
            known.extend(strings(&passed["known"]));
            continue;
        }
        let dir = if joint(t) && name == "regression" {
            Some(peers::snapshots(c, &w["peers"])?)
        } else {
            None
        };
        let res = execute(c, w, r, command, name, stop, dir.as_ref().map(|d| d.path()))?;
        if res.short() && dir.is_none() && dirty(tree(w))? {
            // Killed before it could take away what it had written there.
            return Err(stuck(name, &res));
        }
        assert_clean(c, w, commit)?;
        let counts = |passed: bool| {
            if name == "regression" {
                crate::chain::checked(c, w.s("project"), passed)
            }
        };
        if res.ok {
            counts(true);
            gates.push(name);
            continue;
        }
        // A joint check runs on several projects: no single base compares.
        let judged = if dir.is_some() {
            Err(format!("{name} ({}) · {}", res.exit, res.tail))
        } else {
            judge(c, w, r, (name, command), &res, stop)?
        };
        assert_clean(c, w, commit)?;
        counts(judged.is_ok());
        match judged {
            Ok(before) => {
                gates.push(name);
                known.extend(before)
            }
            Err(text) => {
                // The session hears of it now, while its cache is warm: the
                // longer check that follows would find the same.
                let text = cut(&text, REPORT);
                failed.push(format!("{text}\n{}{}", tr("Log: "), res.log.display()));
                break;
            }
        }
    }
    frozen(w)?;
    if !failed.is_empty() {
        w["checks"] = json!(w.i("checks") + 1);
        save(c, w)?;
        bail!(
            "{}{}/8) · {}",
            tr("Failed check ("),
            w.i("checks"),
            failed.join("\n")
        )
    }
    w["checks"] = json!(0);
    known.sort();
    known.dedup();
    let known = known
        .iter()
        .take(20)
        .map(|s| cut(s, 300))
        .collect::<Vec<_>>();
    w["last"] = json!({"sha":commit,"gates":gates,"known":(!known.is_empty()).then_some(known),"peers":joint(t).then(||&w["peers"])}).compact();
    save(c, w)?;
    Ok(w["last"].clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_deployment_that_has_the_most_time_is_told_of_no_more() {
        let said = |seconds| {
            let limit = Duration::from_secs(seconds);
            outlasted("deploy", limit, "", Path::new("deploy.log"))
        };
        assert!(said(600).ends_with("claude-relais init --deploy-timeout 1200"));
        assert!(said(30_000).ends_with("claude-relais init --deploy-timeout 43200"));
        assert!(!said(43_200).contains("--deploy-timeout"));
    }
}
