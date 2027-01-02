//! Tabs of its own in Jaunt, for the agents that no open conversation brings into
//! its own. The person allows them once, on a device of theirs. What Jaunt runs
//! there is a small launcher: it asks again about a file that changes, as every
//! update changes Relais. Whatever it refuses, the agent opens in tmux.
use crate::{common::*, config, desk, ipc, process};
use std::sync::atomic::{AtomicBool, Ordering};

const NAME: &str = "claude-relais";
/// Jaunt answers at once, whatever the person still has to decide.
const ANSWER: Duration = Duration::from_secs(8);
const LINE: usize = 1024 * 1024;
/// How long the startup files of the person's shell may take, before the launcher.
const START: u64 = 30_000;

fn file(name: &str) -> Result<PathBuf> {
    Ok(config::home()?.join("jaunt").join(name))
}
/// What Jaunt gave when the person allowed Relais. Never shown nor sent elsewhere.
fn key() -> Result<String> {
    let text = fs::read_to_string(file("key")?)?;
    Ok(text.trim().to_owned())
}
/// Whether the person asked for these tabs on this machine.
fn chosen() -> bool {
    key().is_ok_and(|key| !key.is_empty())
}
/// Jaunt opens nothing for what runs in one of its shells.
pub(super) fn ready() -> bool {
    envvar("RELAIS_TERMINAL") != "tmux" && process::jaunt().is_none() && chosen()
}
fn channel() -> Result<PathBuf> {
    let own = ["JAUNT_STATE", "jaunt_STATE"].map(envvar);
    let state = match own.iter().find(|dir| !dir.is_empty()) {
        Some(dir) => PathBuf::from(dir),
        None => env_home()?.join(".local/share/jaunt"),
    };
    Ok(state.join("control.sock"))
}
/// What Jaunt answers to one request. It names a refusal by a word that does not
/// change, whatever else it says.
fn ask(method: &str, params: V) -> Result<V> {
    let path = channel()?;
    check!(ipc::trusted(&path), 503, "absent");
    let mut socket = ipc::Socket::connect(&path)?;
    socket.set_write_timeout(Some(ANSWER))?;
    socket.set_read_timeout(Some(ANSWER))?;
    let mut lines = BufReader::new(socket.try_clone()?);
    let who = json!({"service":NAME,"token":key()?});
    ipc::send(
        &mut socket,
        &json!({"method":"service.connect","params":who}),
    )?;
    let welcome = ipc::frame(&mut lines, LINE)?;
    check!(welcome["type"] == "welcome", 403, welcome.s("code"));
    ipc::send(
        &mut socket,
        &json!({"type":"rpc","id":"1","method":method,"params":params}),
    )?;
    let until = Instant::now() + ANSWER;
    while Instant::now() < until {
        let said = ipc::frame(&mut lines, LINE)?;
        if said["id"] == "1" {
            check!(said.b("ok"), 403, said.s("code"));
            return Ok(said["result"].clone());
        }
    }
    Err(fault(503, "absent"))
}
fn wanted(name: &str, argument: &Path, cwd: &Path) -> V {
    let op = argument.file_name().unwrap_or_default().to_string_lossy();
    json!({"argument":argument,"cwd":cwd,"name":name,"op":op})
}
/// A tab for one session, and what it adds to its record. None when Jaunt gives
/// none, or when nothing comes out of the one it gave. `taken` once the session
/// has reached the launcher it waits for.
pub(super) fn open(name: &str, folder: &Path, cwd: &Path, taken: &AtomicBool) -> Option<V> {
    let made = ask("agents.tabs.open", wanted(name, folder, cwd)).ok()?;
    let tab = json!({"backend":"jaunt","jaunt":made["session"],"tab":name});
    let limit = envvar("RELAIS_TEST_TAB_MS").parse().unwrap_or(START);
    let until = Instant::now() + Duration::from_millis(limit);
    while Instant::now() < until && !taken.load(Ordering::SeqCst) {
        std::thread::sleep(Duration::from_millis(50))
    }
    // Held from here on: one that comes too late is turned away.
    if taken.swap(true, Ordering::SeqCst) {
        return Some(tab);
    }
    close(&tab);
    taken.store(false, Ordering::SeqCst);
    None
}
/// Ends what a tab of ours still runs. One that the person closed goes on without it.
pub(super) fn close(t: &V) {
    if t.has("tab") {
        let _ = ask("agents.tabs.close", json!({"session":t["jaunt"]}));
    }
}
/// Whether Jaunt itself has stopped, and every tab with it: nobody ended this one.
pub(super) fn gone(t: &V) -> bool {
    let answers = |e: &anyhow::Error| status(e) == 403 && e.to_string() != "stopping";
    t.has("tab") && ask("agents.tabs.state", json!({})).is_err_and(|e| !answers(&e))
}
/// Where these tabs stand, for the person. Nothing when they did not ask for them.
pub(crate) fn state() -> Option<&'static str> {
    if !chosen() {
        return None;
    }
    let said = match ask("agents.tabs.state", json!({})) {
        Ok(state) if state.has("problem") => "program".into(),
        // Typed in one of its shells, where it tells no program where it stands.
        Ok(state) if state["why"] == "shell" => "shell".into(),
        Ok(state) => state.s("right").to_owned(),
        Err(e) => e.to_string(),
    };
    Some(tr(match said.as_str() {
        "granted" => "Each agent opens in a Jaunt tab of its own.",
        "shell" => "Each agent asks Jaunt for a tab of its own. The first time, Jaunt asks you on your devices: trust it always.",
        "ask" => "Jaunt asks on your devices whether Claude Relais may open its own tabs: trust it always. Until then its agents open in tmux.",
        "refused" => "Jaunt refuses the tabs of Claude Relais, so its agents open in tmux. Allow them in its settings, under Programs.",
        "key" => "Jaunt no longer knows Claude Relais, so its agents open in tmux. Ask again with claude-relais service tabs.",
        "off" => "Jaunt lets no program in, so the agents open in tmux. Turn that on with jaunt agents enable services.",
        "program" => "Jaunt cannot run the launcher of Claude Relais, so the agents open in tmux. Write it again with claude-relais service tabs.",
        _ => "Jaunt does not answer, so the agents open in tmux until it does.",
    }))
}
/// Lets Relais open these tabs, for the person who types this. They answer twice on
/// a device of theirs: for Relais itself, then for its tabs.
fn enroll() -> Result<()> {
    check!(
        process::path_to("jaunt").is_some(),
        409,
        "Install Jaunt on this machine first."
    );
    let (launcher, manifest) = (file("claude-relais-tab")?, file("manifest.json")?);
    private_dir(launcher.parent().context("Missing directory")?)?;
    let relais = process::quote(&desk::service::entry()?.to_string_lossy());
    atomic(
        &launcher,
        format!("#!/bin/sh\n# Jaunt asks its person again once this file changes.\nexec {relais} __terminal \"$2\"\n"),
    )?;
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(&launcher, fs::Permissions::from_mode(0o700))?;
    let about = tr("Opens a tab for each agent at work on a ticket, with its title and its role. On a dedicated machine these agents ask for no permission.");
    write_json(
        &manifest,
        &json!({"title":"Claude Relais","description":about,"rights":["tabs"],"tabs":{"program":launcher,"argument":"agent"}}),
    )?;
    eprintln!("{}", tr("Jaunt now asks on your devices whether Claude Relais may link to it. It waits two minutes for your answer."));
    let mut cmd = Command::new("jaunt");
    cmd.args(["agents", "enroll", NAME, "--manifest"])
        .arg(&manifest);
    cmd.arg("--out").arg(file("key")?);
    let out = process::capture(&mut cmd, 200, 65536)?;
    check!(out.ok, 409, format!("Jaunt · {}", one_line(&out.err, 300)));
    // Asked now, while the person has that device at hand. Nothing opens before they answer.
    let state = ask("agents.tabs.state", json!({}));
    if state.is_ok_and(|state| state["right"] == "ask") {
        let dir = launcher.with_file_name("");
        let _ = ask(
            "agents.tabs.open",
            wanted("Relais", Path::new("check"), &dir),
        );
    }
    Ok(())
}
/// Takes all of it back, here and in Jaunt.
fn leave() -> Result<&'static str> {
    let revoke = ["agents", "revoke", "local:claude-relais"];
    let told = !chosen() || process::succeeds(Command::new("jaunt").args(revoke));
    for name in ["key", "manifest.json", "claude-relais-tab"] {
        ipc::forget(&file(name)?)
    }
    Ok(tr(if told {
        "The agents open in tmux again."
    } else {
        "The agents open in tmux again. Jaunt did not answer: remove Claude Relais in its settings, under Programs."
    }))
}
pub(crate) fn command(action: &str) -> Result<V> {
    let said = match action {
        "" | "on" => {
            enroll()?;
            state()
        }
        "off" => Some(leave()?),
        _ => bail!("claude-relais service tabs [off]"),
    };
    Ok(json!(said))
}
