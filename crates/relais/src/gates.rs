//! Machine-local verification against isolated worktrees. Never accept a
//! model's description of passing tests as evidence.
use crate::{
    common::*,
    config::State,
    git::*,
    peers,
    process::{self, Cancel},
};
use std::os::fd::OwnedFd;
use std::os::unix::{net::UnixStream, process::CommandExt};
use wait_timeout::ChildExt;

fn dependencies(w: &V, r: &V) -> Result<Vec<String>> {
    let mut args = Vec::new();
    for name in r["deps"].strings() {
        check!(
            r["sandbox"] == "linux" && matches!(name, "node_modules" | "vendor"),
            400,
            "Dependency mount denied"
        );
        let from = source(w).join(name);
        let to = tree(w).join(name);
        check!(
            !to.is_symlink() && (!to.exists() || (to.is_dir() && files(&to)?.is_empty())),
            409,
            format!(
                "{}{name}",
                tr("The worktree directory must be empty or absent to mount ")
            )
        );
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
        let (manifest, locks): (&str, &[&str]) = if name == "node_modules" {
            (
                "package.json",
                &[
                    "package-lock.json",
                    "npm-shrinkwrap.json",
                    "pnpm-lock.yaml",
                    "yarn.lock",
                    "bun.lock",
                    "bun.lockb",
                ],
            )
        } else {
            ("composer.json", &["composer.lock"])
        };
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
        for f in std::iter::once(manifest).chain(selected) {
            let a = source(w).join(f);
            let b = tree(w).join(f);
            check!(
                a.is_file()
                    && b.is_file()
                    && !a.is_symlink()
                    && !b.is_symlink()
                    && try_git(tree(w), &["ls-files", "--error-unmatch", "--", f])? == f
                    && fs::read(a)? == fs::read(b)?,
                409,
                format!("{}{f}", tr("Dependencies do not match the check · verify "))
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
    for folder in [
        "/usr",
        "/bin",
        "/lib",
        "/lib64",
        "/sbin",
        "/etc/ld.so.cache",
        "/etc/alternatives",
        "/home/linuxbrew/.linuxbrew",
        "/opt/homebrew",
    ] {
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
    bins.push("/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:/usr/bin:/bin".into());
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
    cmd.args(dependencies(w, r)?).arg("/bin/sh");
    Ok(cmd)
}
pub(crate) struct Outcome {
    pub ok: bool,
    pub exit: i32,
    pub tail: String,
    pub ms: i64,
}
fn tail(s: &str, n: usize) -> &str {
    &s[s.char_indices()
        .rev()
        .nth(n.saturating_sub(1))
        .map_or(0, |(i, _)| i)..]
}
fn collect(mut stream: UnixStream) -> io::Result<String> {
    let mut bytes = Vec::new();
    let mut block = [0; 8192];
    loop {
        let n = stream.read(&mut block)?;
        if n == 0 {
            break;
        }
        bytes.extend_from_slice(&block[..n]);
        if bytes.len() > 64000 {
            bytes.drain(..bytes.len() - 64000);
        }
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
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
        !sandbox || process::sandbox(),
        409,
        "Bubblewrap unavailable. Install bwrap and enable Linux user namespaces."
    );
    let mut cmd = if sandbox {
        confined(c, w, r, peers)?
    } else {
        Command::new("/bin/sh")
    };
    cmd.current_dir(tree(w))
        .args(["-eu", "-c", command])
        .env_clear()
        .env("PATH", envvar("PATH"))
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
    let limit = Duration::from_secs(r.i("timeoutSeconds") as u64);
    let (read, write) = UnixStream::pair()?;
    let wake = read.try_clone()?;
    let interrupted = "Check interrupted or timed out";
    check!(!stop.stopped(), 409, interrupted);
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(OwnedFd::from(write.try_clone()?))
        .stderr(OwnedFd::from(write))
        .spawn()?;
    drop(cmd);
    let thread = std::thread::spawn(move || collect(read));
    let exit = loop {
        if stop.stopped() || timer.elapsed() >= limit {
            process::group_signal(child.id(), libc::SIGKILL);
            let _ = child.wait();
            let _ = wake.shutdown(std::net::Shutdown::Read);
            bail!(interrupted)
        }
        if let Some(status) = child.wait_timeout(Duration::from_millis(100))? {
            break status.code();
        }
    };
    // A daemon spawned by a check may still hold the output pipe open.
    process::group_signal(child.id(), libc::SIGKILL);
    if !thread.is_finished() {
        let _ = wake.shutdown(std::net::Shutdown::Read);
    }
    let output = thread.join().map_err(|_| anyhow!(interrupted))??;
    let logs = c.root.join("jobs").join(w.s("id")).join("logs");
    atomic(logs.join(format!("{start}-{name}.log")), &output)?;
    let detail = if peers.is_some() {
        tr("Inspect the joint check log on this device.")
    } else {
        tail(output.trim(), 1600)
    };
    check!(
        !output.lines().any(|s| s.starts_with("bwrap:")) && !matches!(exit, None | Some(126 | 127)),
        409,
        format!("{}{detail}", tr("Check command unavailable · "))
    );
    Ok(Outcome {
        ok: exit == Some(0),
        exit: exit.unwrap(),
        tail: detail.into(),
        ms: now() - start,
    })
}
pub(crate) fn verify_recipe(c: &State, project: &str, r: &V) -> Result<V> {
    check!(
        !r.s("check").is_empty() || !r.s("regression").is_empty(),
        400,
        "No check command. Use init with --check or --regression."
    );
    let live = current_base(c, project, r, &V::Null)?;
    let id = format!("verify-{}", uid());
    let dir = c.root.join("verify");
    private_dir(&dir)?;
    let path = dir.join(&id);
    let logs = c.root.join("jobs").join(&id).join("logs");
    let w = json!({"id":id,"path":path,"repo":live["repo"]});
    let stop = Cancel::default();
    let _signals = stop.signals()?;
    git(
        source(&live),
        &["worktree", "add", "--detach", w.s("path"), live.s("start")],
    )?;
    let result = (|| -> Result<V> {
        let mut controls = vec![];
        for name in ["prepare", "check", "regression"] {
            let command = r.s(name);
            if command.is_empty() || (name == "regression" && command == r.s("check")) {
                continue;
            }
            let res = execute(c, &w, r, command, name, &stop, None)?;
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
                at(&path, "HEAD")? == live.s("start") && !dirty(&path)?,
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
    })();
    git(
        source(&live),
        &["worktree", "remove", "--force", w.s("path")],
    )?;
    result
}
pub(crate) fn setup(c: &State, w: &mut V, r: &V, stop: &Cancel) -> Result<()> {
    dependencies(w, r)?;
    if !r.s("prepare").is_empty() && !w.b("prepared") {
        let out = execute(c, w, r, r.s("prepare"), "prepare", stop, None)?;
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
pub(crate) fn frozen(w: &V) -> Result<()> {
    if w.has("red") {
        let mut args = vec!["diff", "--name-only", "-z", w["red"].s("sha"), "--"];
        args.extend(w["red"]["files"].strings());
        check!(
            git(tree(w), &args)?.is_empty(),
            409,
            "A frozen test changed. Restore it or revise the ticket."
        );
    }
    Ok(())
}
pub(crate) fn red(c: &State, w: &mut V, t: &V, r: &V, stop: &Cancel) -> Result<String> {
    check!(
        t["proof"] == "tests" && !w.has("red"),
        409,
        "Failing test step missing or already done"
    );
    check!(!r.s("check").is_empty(), 409, "Set check to run the test");
    let path = tree(w);
    let files = stage(path)?;
    check!(
        !files.is_empty() && files.iter().all(|f| is_test(f, r)),
        409,
        "Only test changes are allowed at this step"
    );
    check!(
        changes(path, w.s("base"))?.iter().all(|f| is_test(f, r)),
        409,
        "Keep the code identical to the base until the test fails"
    );
    let before = git(path, &["write-tree"])?;
    let res = execute(c, w, r, r.s("check"), "red", stop, None)?;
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
    let regression = !r.s("regression").is_empty()
        && (full || r.s("check").is_empty() || t["proof"] == "regression");
    let mut commands = vec![];
    if !r.s("check").is_empty() && (!regression || r["check"] != r["regression"]) {
        commands.push("check")
    }
    if regression {
        commands.push("regression")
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
    let commit = snapshot(c, w, "Work to verify")?;
    check!(
        !changes(tree(w), w.s("base"))?.is_empty(),
        409,
        "No changes to verify"
    );
    w.without(&["last"]);
    save(c, w)?;
    let mut gates = vec![];
    let mut failures = vec![];
    for name in commands {
        let dir = if joint(t) && name == "regression" {
            Some(peers::snapshots(c, &w["peers"])?)
        } else {
            None
        };
        let res = execute(
            c,
            w,
            r,
            r.s(name),
            name,
            stop,
            dir.as_ref().map(|d| d.path()),
        )?;
        assert_clean(c, w, &commit)?;
        if res.ok {
            gates.push(name)
        } else {
            failures.push(format!("{name} ({}) · {}", res.exit, res.tail))
        }
    }
    frozen(w)?;
    if !failures.is_empty() {
        w["checks"] = json!(w.i("checks") + 1);
        save(c, w)?;
        bail!(
            "{}{}/8) · {}",
            tr("Failed check ("),
            w.i("checks"),
            tail(&failures.join("\n"), 2600)
        )
    }
    w["checks"] = json!(0);
    w["last"] = json!({"sha":commit,"gates":gates,"peers":joint(t).then(||&w["peers"])}).compact();
    save(c, w)?;
    Ok(w["last"].clone())
}
