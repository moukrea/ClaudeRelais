//! Jaunt runs the fixed supervisor in a new tab, through a portal owned
//! by the lead's genuine Claude Code stdio integration. With none open, it
//! may be a tab that Jaunt gives to Relais itself. Otherwise we create an
//! independent, attachable tmux session per delegated role.
use super::{tabs, Run};
use crate::{common::*, config::State, ipc, notify, process};
use std::collections::BTreeMap;
use std::os::unix::fs::FileTypeExt;
use std::sync::atomic::AtomicBool;
const SERVER: &str = "claude-relais";

pub(crate) fn role_title(role: &str) -> &'static str {
    match role {
        "worker" => l("Implementer", "Implémenteur"),
        "review" => l("Reviewer", "Relecteur"),
        "plan" => l("Planner", "Planificateur"),
        "patch" => "Express",
        _ => "Consultant",
    }
}
pub(super) fn private_run(dir: &Path) -> Result<()> {
    check!(
        re!("^/tmp/cr-run-[a-zA-Z0-9]{14}$").is_match(&dir.to_string_lossy()),
        403
    );
    ipc::private(dir)
}
pub(crate) fn native() -> bool {
    process::jaunt().is_some() && envvar("RELAIS_TERMINAL") != "tmux"
}
// Never publish raw shell diagnostics. They can contain the host name, the
// invocation, or an absolute path. Keep a useful reason for the local user.
fn launch_error(cause: &str) -> &'static str {
    let c = cause.to_ascii_lowercase();
    if c.contains("not running") || c.contains("control socket") {
        l("Could not reach the Jaunt host. Check that the host is running and open a fresh Jaunt tab.",
          "Le service Jaunt est inaccessible. Vérifie qu’il fonctionne et ouvre un nouvel onglet Jaunt.")
    } else if c.contains("runtime") || c.contains("jaunt shell") {
        l("Open claude-relais directly in a new Jaunt shell. This terminal is associated with another session.",
          "Ouvre claude-relais directement dans un nouvel onglet Jaunt. Ce terminal est associé à une autre session.")
    } else if c.contains("shells a minute") {
        l(
            "Jaunt reached its tab limit. Wait before resuming the ticket.",
            "La limite d’ouverture de Jaunt est atteinte. Attends avant de reprendre le ticket.",
        )
    } else if c.contains("refused") || c.contains("denied") || c.contains("blocked") {
        l(
            "Jaunt refused to open a tab. Check the Open shells permission on this host.",
            "Jaunt a refusé l’ouverture d’un onglet. Vérifie le droit d’ouverture sur le poste.",
        )
    } else if c.contains("no such folder") || c.contains("not a folder") {
        l(
            "Jaunt could not find the ticket worktree.",
            "Jaunt ne trouve pas le dossier de travail du ticket.",
        )
    } else if c.contains("agents and machines") {
        l(
            "Agents and machines is disabled in Jaunt.",
            "Agents et machines est désactivé dans Jaunt.",
        )
    } else {
        l(
            "Jaunt did not open the tab. Check the host and its Open shells permission.",
            "Jaunt n’a pas ouvert l’onglet. Vérifie le poste et le droit d’ouverture.",
        )
    }
}
pub(crate) fn portal(path: &Path) -> Result<Option<ipc::Server>> {
    if envvar("RELAIS_CHILD") != "lead"
        || !native()
        || envvar("CLAUDECODE") != "1"
        || process::path_to("jaunt").is_none()
    {
        return Ok(None);
    }
    let file = path.with_file_name("terminals.sock");
    if file.exists() {
        if ipc::Socket::connect(&file).is_ok() {
            return Ok(None);
        }
        ipc::forget(&file)
    }
    let server = ipc::Server::bind(&file, |mut sock| {
        let result = (|| -> Result<()> {
            let data = ipc::receive(&sock, 9)?;
            let folder = Path::new(field(&data["folder"], 128, 1)?);
            private_run(folder)?;
            check!(
                folder
                    .join("control")
                    .symlink_metadata()?
                    .file_type()
                    .is_socket(),
                403
            );
            let name = field(&data["name"], 78, 1)?;
            let cwd = field(&data["cwd"], 4096, 1)?;
            check!(
                !name.chars().chain(cwd.chars()).any(char::is_control)
                    && Path::new(cwd).is_absolute(),
                403
            );
            // The product owns approval for opening shells on this host.
            // Never fabricate a runtime identity or retry after a refusal.
            let result = process::capture(
                Command::new("jaunt")
                    .args(["open", "--name", name, "--cwd", cwd, "--", "exec"])
                    .arg(current_exe()?)
                    .arg("__terminal")
                    .arg(folder),
                193,
                16384,
            )?;
            check!(result.ok, 403, launch_error(&result.err));
            Ok(())
        })();
        let error = result.as_ref().err().map(|e| {
            if status(e) == 403 && e.to_string() != "Invalid request" {
                e.to_string()
            } else {
                launch_error("").to_owned()
            }
        });
        ipc::send(&mut sock, &json!({"ok":result.is_ok(),"error":error}))
    })?;
    Ok(Some(server))
}
fn tmux() -> Command {
    let mut cmd = Command::new("tmux");
    cmd.env_clear();
    for k in [
        "PATH",
        "HOME",
        "USER",
        "LANG",
        "LC_ALL",
        "TERM",
        "TMUX_TMPDIR",
    ] {
        if let Some(value) = env::var_os(k) {
            cmd.env(k, value);
        }
    }
    cmd.env("SHELL", "/bin/sh").args(["-L", SERVER]);
    cmd
}
fn backend(portal: &Path) -> Result<&'static str> {
    if envvar("RELAIS_TERMINAL") != "tmux" && ipc::trusted(portal) {
        return Ok("jaunt");
    }
    check!(
        envvar("RELAIS_TERMINAL") != "jaunt",
        409,
        l(
            "Open claude-relais in Jaunt with permission to open tabs.",
            "Ouvre claude-relais dans un terminal Jaunt avec le droit d’ouvrir des onglets."
        )
    );
    check!(process::path_to("tmux").is_some(), 409, missing());
    Ok("tmux")
}
fn missing() -> &'static str {
    l(
        "Install tmux or open claude-relais in Jaunt.",
        "Installe tmux ou ouvre claude-relais dans Jaunt.",
    )
}
/// What an agent needs to open, before its ticket is taken.
pub(crate) fn support() -> Result<()> {
    process::supports_claude()?;
    if backend(&super::portal_path())? == "tmux" {
        // It may be there and lack what it needs to run.
        check!(
            process::runs(Command::new("tmux").arg("-V"))?,
            409,
            missing()
        )
    }
    Ok(())
}
fn valid(key: &str) -> bool {
    re!("^(R-[A-F0-9]{10}|relais)-(worker|plan|review|patch|consult)-[a-zA-Z0-9]{10}$")
        .is_match(key)
}
fn file(c: &State, key: &str) -> PathBuf {
    c.root.join("terminals").join(format!("{key}.json"))
}
pub(super) fn track(c: &State, t: &V, folder: &Path) -> Result<()> {
    check!(valid(t.s("key")));
    write_json(
        file(c, t.s("key")),
        &t.clone().with(json!({"folder":folder})),
    )?;
    ipc::signal(&c.root.join("agents.changed"));
    Ok(())
}
pub(crate) fn terminals(c: &State, projects: &[&str]) -> Result<Vec<V>> {
    let mut items = vec![];
    for path in files(c.root.join("terminals"))? {
        let Some(key) = path
            .file_stem()
            .and_then(|v| v.to_str())
            .filter(|s| valid(s))
        else {
            continue;
        };
        let Ok(mut t) = read_json(&path, V::Null) else {
            continue;
        };
        if t["key"] != key || !projects.contains(&t.s("project")) || !t.has("project") {
            continue;
        }
        let folder = Path::new(t.s("folder"));
        if private_run(folder).is_err() || !ipc::trusted(&folder.join("control")) {
            continue;
        }
        t.without(&["folder"]);
        items.push(t)
    }
    Ok(items)
}
/// What each ticket whose session waits for a person on this device asks them,
/// and where they answer.
pub(crate) fn asking(c: &State, projects: &[&str]) -> BTreeMap<String, String> {
    let open = terminals(c, projects).unwrap_or_default();
    let asking = open.iter().filter(|t| t.has("permission"));
    let said = |t: &V| {
        let text = tr("waits for your answer: ");
        format!("{text}{} · {}", t.s("permission"), describe(t))
    };
    asking
        .map(|t| (t.s("ticket").to_owned(), said(t)))
        .collect()
}
pub(super) fn identity(run: &Run, folder: &Path) -> Result<V> {
    let ticket = re!("^R-[0-9A-F]{10}").find(&run.name).map(|m| m.as_str());
    let tail = folder.file_name().unwrap().to_string_lossy();
    let key = format!(
        "{}-{}-{}",
        ticket.unwrap_or("relais"),
        run.role,
        &tail[tail.len() - 10..]
    );
    let title = format!("{} · {}", ticket.unwrap_or("Relais"), role_title(run.role));
    Ok(json!({"ticket":ticket,"role":run.role,"project":run.project,"backend":backend(&run.portal)?,"key":key,"title":title}).compact())
}
/// What the person reads on a tab of Relais: the ticket by its title, and the role.
pub(super) fn label(run: &Run) -> String {
    let title = one_line(&run.title, 44);
    let parts = ["Relais", &title, role_title(run.role)];
    let named = parts.into_iter().filter(|part| !part.is_empty());
    named.collect::<Vec<_>>().join(" · ")
}
fn leaving(err: &str) -> bool {
    ["server exited", "lost server", "no server running"]
        .iter()
        .any(|s| err.contains(s))
}
/// Opens the terminal of a session, and gives what this adds to its record.
/// `taken` once the session has reached what it was opened with.
pub(super) fn open(
    t: &V,
    label: &str,
    (folder, cwd, portal): (&Path, &Path, &Path),
    taken: &AtomicBool,
) -> Result<V> {
    private_run(folder)?;
    check!(valid(t.s("key")));
    if t["backend"] == "tmux" && tabs::ready() {
        if let Some(tab) = tabs::open(label, folder, cwd, taken) {
            return Ok(tab);
        }
    }
    if t["backend"] == "jaunt" {
        let answer = ipc::exchange(
            portal,
            &json!({"folder":folder,"cwd":cwd,"name":t["title"]}),
            197,
        )
        .map_err(|_| {
            fault(
                409,
                l(
                    "The Jaunt session closed before the tab opened.",
                    "La session Jaunt s’est fermée avant l’ouverture de l’onglet.",
                ),
            )
        })?;
        check!(
            answer.b("ok"),
            409,
            answer["error"].as_str().unwrap_or_else(|| launch_error(""))
        );
    } else {
        let mut tries = 5;
        let out = loop {
            let out = process::capture(
                tmux()
                    .args([
                        "-f",
                        "/dev/null",
                        "new-session",
                        "-d",
                        "-x",
                        "126",
                        "-y",
                        "38",
                        "-c",
                    ])
                    .arg(cwd)
                    .args(["-s", t.s("key"), "--"])
                    .arg(current_exe()?)
                    .arg("__terminal")
                    .arg(folder),
                // A machine short of memory can take more than ten seconds.
                30,
                8192,
            );
            tries -= 1;
            // The server leaves with its last session. A start at that very
            // moment reaches it on its way out, and the next one gets a new one.
            if tries > 0 && out.as_ref().is_ok_and(|o| !o.ok && leaving(&o.err)) {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            }
            break out;
        };
        let cause = match out {
            Ok(o) if o.ok => return Ok(json!({})),
            Ok(o) => o.err,
            Err(e) => e.to_string(),
        };
        return Err(fault(
            409,
            format!(
                "{} {}",
                l("Could not start tmux.", "Impossible de lancer tmux."),
                one_line(&cause, 200)
            ),
        ));
    }
    Ok(json!({}))
}
pub(super) fn finish(c: &State, t: &V, attached: bool) {
    let key = t.s("key");
    if !valid(key) {
        return;
    }
    ipc::forget(&file(c, key));
    ipc::signal(&c.root.join("agents.changed"));
    if !attached {
        tabs::close(t)
    }
    if !attached && t["backend"] == "tmux" {
        let _ = process::capture(
            tmux().args(["kill-session", "-t", &format!("={key}")]),
            3,
            4096,
        );
    }
}
fn attach(t: &V) -> Vec<String> {
    vec![
        "tmux".into(),
        "-L".into(),
        SERVER.into(),
        "attach-session".into(),
        "-t".into(),
        format!("={}", t.s("key")),
    ]
}
/// What Jaunt shows on the tab of a session.
fn tab(t: &V) -> &str {
    t["tab"].as_str().unwrap_or(t.s("title"))
}
pub(crate) fn describe(t: &V) -> String {
    if t["backend"] == "jaunt" {
        format!("Jaunt · {}", tab(t))
    } else {
        attach(t).join(" ")
    }
}
pub(crate) fn show(t: &V) -> Result<V> {
    check!(valid(t.s("key")), 403);
    if t["backend"] == "jaunt" {
        return Ok(json!({"tab":tab(t),"backend":"jaunt"}));
    }
    let args = attach(t);
    if notify::gui() {
        for (app, opt) in [
            ("x-terminal-emulator", "-e"),
            ("gnome-terminal", "--"),
            ("konsole", "-e"),
        ] {
            if process::detached(Command::new(app).arg(opt).args(&args)) {
                return Ok(json!({"opened":true,"session":t["key"]}));
            }
        }
    }
    Ok(json!({"session":t["key"],"attach":args.join(" ")}))
}
pub(super) fn attention(t: V) {
    if notify::mode() == "off" {
        return;
    }
    let name = l("Claude Relais · Permission", "Claude Relais · Autorisation");
    let message = notify::clean(&format!("{} · {}", t.s("title"), t.s("permission")), 125);
    if t["backend"] == "jaunt"
        && t.has("jaunt")
        && notify::mode() != "terminal"
        && notify::jaunt(t.s("jaunt"), name, &message)
    {
        return;
    }
    if t["backend"] == "tmux" && notify::mode() != "terminal" {
        let _ = show(&t);
    }
    notify::alert(name, &format!("{message} · {}", describe(&t)));
}
