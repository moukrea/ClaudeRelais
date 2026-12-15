//! Out-of-band notices contain only short routing information. Never insert
//! text into a prompt or make a model request to announce a transition.
use crate::{common::*, config, process};
pub(crate) fn clean(s: &str, n: usize) -> String {
    one_line(&s.replace(['<', '>', ';'], " "), n)
}
pub(crate) fn mode() -> String {
    env::var("RELAIS_NOTIFY")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "auto".into())
}
pub(crate) fn gui() -> bool {
    !envvar("DISPLAY").is_empty()
        || !envvar("WAYLAND_DISPLAY").is_empty()
        || cfg!(target_os = "macos")
}
pub(crate) fn tty() -> Option<i32> {
    if io::stderr().is_terminal() {
        Some(2)
    } else if envvar("RELAIS_ALERT_TTY") == "3" && unsafe { libc::isatty(3) } == 1 {
        Some(3)
    } else {
        None
    }
}
pub(crate) fn terminal_alert(title: &str, body: &str) -> bool {
    let Some(fd) = tty() else { return false };
    let msg = format!(
        "\x1b]9;{}\x1b\\\x07",
        clean(&format!("{title} · {body}"), 220)
    );
    unsafe { libc::write(fd, msg.as_ptr().cast(), msg.len()) == msg.len() as isize }
}
pub(crate) fn jaunt(session: &str, title: &str, body: &str) -> bool {
    if !re!("^[a-zA-Z0-9_-]{1,128}$").is_match(session) {
        return false;
    }
    process::capture(
        Command::new("jaunt").args(["notify", "--session", session, "--body", body, title]),
        4,
        4096,
    )
    .is_ok_and(|r| r.ok)
}
pub(crate) fn alert(title: &str, body: &str) -> bool {
    let mode = mode();
    if mode == "off" {
        return false;
    }
    if mode == "auto" && process::jaunt().is_some_and(|id| jaunt(&id, title, body)) {
        return true;
    }
    if mode != "terminal" && (!envvar("DBUS_SESSION_BUS_ADDRESS").is_empty() || mode == "desktop") {
        let mut cmd = Command::new("notify-send");
        cmd.args(["-a", "Claude Relais"]);
        if let Ok(root) = config::home() {
            let icon = root.join("icon-256.png");
            let png = include_bytes!("../../../build/web/icon-256.png");
            if icon.is_file() || atomic(&icon, png).is_ok() {
                cmd.arg("-i").arg(icon);
            }
        }
        if process::capture(cmd.args(["-t", "10000", "--", title, body]), 2, 4096)
            .is_ok_and(|out| out.ok)
        {
            return true;
        }
    }
    terminal_alert(title, body)
}
