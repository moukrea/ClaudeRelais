//! This process runs inside the supervised interactive terminal. Only the
//! original job can supply the executable, environment and worktree.
use super::terminals::private_run;
use crate::{common::*, ipc, process};
use signal_hook::iterator::Signals;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub(crate) fn host(folder: &Path) -> Result<()> {
    check!(
        io::stdin().is_terminal()
            && io::stdout().is_terminal()
            && envvar("RELAIS_CHILD").is_empty(),
        403
    );
    private_run(folder)?;
    let channel = folder.join("control");
    check!(ipc::trusted(&channel), 403);
    let mut socket = ipc::Socket::connect(&channel)?;
    ipc::send(
        &mut socket,
        &json!({"type":"host","jaunt":process::jaunt()}).compact(),
    )?;
    let mut input = BufReader::new(socket.try_clone()?);
    input
        .get_ref()
        .set_read_timeout(Some(Duration::from_secs(12)))?;
    let start = ipc::frame(&mut input, 8 * 1024 * 1024)?;
    input.get_ref().set_read_timeout(None)?;
    let child_env = &start["env"];
    check!(
        start["type"] == "start"
            && start["command"].is_string()
            && start["cwd"].is_string()
            && start["args"].is_array()
            && Path::new(child_env.s("RELAIS_TTY")) == channel
            && matches!(
                child_env.s("RELAIS_CHILD"),
                "worker" | "review" | "consult" | "plan" | "patch"
            ),
        403
    );
    let mut cmd = Command::new(start.s("command"));
    cmd.current_dir(start.s("cwd"))
        .env_clear()
        .args(start["args"].strings());
    for (k, v) in child_env.as_object().unwrap() {
        if let Some(value) = v.as_str() {
            cmd.env(k, value);
        }
    }
    // Preserve this terminal's own dimensions and Jaunt session. Never
    // inherit unrelated variables or credentials from the login shell.
    for (k, v) in env::vars_os() {
        if k.to_str().is_some_and(|s| {
            re!(r"^(TERM(_.*)?|COLORTERM|TMUX(_PANE)?|JAUNT_SESSION_ID|jaunt_SESSION_ID)$")
                .is_match(s)
        }) {
            cmd.env(k, v);
        }
    }
    // A Jaunt tab has its own rich-view plugin and socket. Never forward the
    // lead's registration or other login-shell plugins to a delegated agent.
    if process::jaunt().is_some() {
        if let (Some(dir), Some(plugins), Some(socket), Some(token)) = (
            env::var_os("JAUNT_MOD_DIR"),
            env::var_os("CLAUDE_CODE_PLUGIN_DIRS"),
            env::var_os("JAUNT_MOD_SOCKET"),
            env::var_os("JAUNT_MOD_TOKEN"),
        ) {
            if Path::new(&dir).is_absolute()
                && env::split_paths(&plugins).any(|p| p == dir)
                && !socket.is_empty()
                && !token.is_empty()
            {
                cmd.env("CLAUDE_CODE_PLUGIN_DIRS", dir)
                    .env("JAUNT_MOD_SOCKET", socket)
                    .env("JAUNT_MOD_TOKEN", token);
            }
        }
    }
    let mut signals = Signals::new([libc::SIGTERM, libc::SIGHUP, libc::SIGINT])?;
    let child = super::Interactive::spawn(&mut cmd)?;
    let pid = child.id();
    let done = Arc::new(AtomicBool::new(false));
    let finished = done.clone();
    let (control, ended) = (socket.try_clone()?, socket.try_clone()?);
    std::thread::spawn(move || {
        for sig in signals.forever() {
            // Ctrl+C belongs to the interactive Claude Code terminal.
            if sig == libc::SIGINT {
                continue;
            }
            ipc::close(&control);
            break;
        }
    });
    std::thread::spawn(move || {
        let _ = ipc::frame(&mut input, 1024);
        if !finished.load(Ordering::Acquire) {
            unsafe {
                libc::kill(pid, libc::SIGTERM);
            }
            std::thread::sleep(Duration::from_millis(2900));
            if !finished.load(Ordering::Acquire) {
                unsafe {
                    libc::kill(pid, libc::SIGKILL);
                }
                // It runs nothing more, even if a stalled disk delays its end.
                ipc::close(&ended);
            }
        }
    });
    let _ = child.wait()?;
    done.store(true, Ordering::Release);
    // Keep the control connection until Claude has released the worktree.
    ipc::close(&socket);
    Ok(())
}
pub(crate) fn pulse() -> Result<()> {
    let path = PathBuf::from(envvar("RELAIS_TTY"));
    check!(
        matches!(
            envvar("RELAIS_CHILD").as_str(),
            "patch" | "plan" | "consult" | "review" | "worker"
        ),
        403
    );
    private_run(path.parent().context("Missing connection directory")?)?;
    let raw: V = serde_json::from_str(&stdin(16 * 1024 * 1024)?)?;
    let kind = raw["hook_event_name"].as_str().unwrap_or("Status");
    let mut out=json!({"type":kind,"session":raw["session_id"],"transcript":raw["transcript_path"],"prompt":raw["prompt_id"]}).compact();
    match kind {
        "PreToolUse" => {
            out["toolId"] = raw["tool_use_id"].clone();
            out["agent"] = raw["agent_id"].clone()
        }
        "Status" => {
            out["usd"] = raw["cost"]["total_cost_usd"].clone();
            out["limits"] = raw["rate_limits"].clone()
        }
        "Stop" => {
            out["answer"] = raw["last_assistant_message"].clone();
            out["tasks"] = json!(raw["background_tasks"].list().len())
        }
        "StopFailure" => out["error"] = raw["error"].clone(),
        "PermissionRequest" => out["tool"] = raw["tool_name"].clone(),
        "Notification" => out["notification"] = raw["notification_type"].clone(),
        _ => {}
    }
    let reply = ipc::exchange(&path, &out, 9)?;
    if reply.b("stop") {
        println!("{}", json!({"continue":false,"stopReason":reply["text"]}))
    } else if let Some(reason) = reply["deny"].as_str() {
        println!(
            "{}",
            json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":reason}})
        )
    } else if let Some(text) = reply["text"].as_str() {
        println!("{text}")
    }
    Ok(())
}
const STILL_RUNS: &str = "Relais: what you left in the background still runs. If you need its result, answer with the single word Waiting: you will be told when it ends. If you do not, stop it and give your last message again.";
/// Runs beside a session whose turn has ended while its commands still run.
/// Leaving with 2 opens a turn with the text below.
pub(crate) fn wake() -> Result<()> {
    let raw: V = serde_json::from_str(&stdin(16 * 1024 * 1024)?)?;
    let path = PathBuf::from(envvar("RELAIS_TTY"));
    if raw["background_tasks"].list().is_empty() || path.as_os_str().is_empty() {
        return Ok(());
    }
    let ask = json!({"type":"Wake","session":raw["session_id"]});
    // The session may have moved on or ended meanwhile: there is no one to wake.
    let wait = super::warm() / 1000 + 30;
    if ipc::exchange(&path, &ask, wait).is_ok_and(|reply| reply.b("wake")) {
        eprintln!("{STILL_RUNS}");
        std::process::exit(2)
    }
    Ok(())
}
