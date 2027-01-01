use crate::{
    client::Client,
    common::*,
    ipc::{self, Socket},
    notify, process,
};
use std::os::unix::process::CommandExt;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
pub(super) fn path(c: &Client) -> Result<PathBuf> {
    let hash = digest(format!("{}\n{}", c.root.display(), c.device()));
    let suffix = &hash[..22];
    let local = c.root.join(format!("{suffix}.sock"));
    if local.as_os_str().len() < 104 {
        return Ok(local);
    }
    let temp = PathBuf::from(format!("/tmp/claude-relais-{suffix}"));
    private_dir(&temp)?;
    ipc::private(&temp)?;
    Ok(temp.join("channel"))
}
fn connect(file: &Path) -> Result<Socket> {
    check!(ipc::trusted(file), 403);
    let stream = Socket::connect(file)?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
    Ok(stream)
}
fn start(c: &Client) -> Result<Socket> {
    let file = path(c)?;
    if let Ok(stream) = connect(&file) {
        return Ok(stream);
    }
    let mut cmd = Command::new(current_exe()?);
    cmd.arg("__desk")
        .current_dir(&c.root)
        .env("RELAIS_PROFILE", &c.name)
        .env("RELAIS_HOME", &c.home)
        .env("RELAIS_DESK", "1")
        .env("RELAIS_ALERTS", "1")
        .env_remove("RELAIS_CHILD")
        .env_remove("RELAIS_MANAGED")
        .env_remove("RELAIS_ALERT_TTY")
        .env_remove("RELAIS_PORTAL")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    unsafe {
        cmd.pre_exec(|| {
            if libc::setsid() == -1 {
                Err(io::Error::last_os_error())
            } else {
                Ok(())
            }
        });
    }
    let mut child = cmd.spawn()?;
    let out = child.stdout.take().unwrap();
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut line = String::new();
        let _ = BufReader::new(out).read_line(&mut line);
        let _ = tx.send(line.trim() == "ready");
        let _ = child.wait();
    });
    ensure!(
        rx.recv_timeout(Duration::from_secs(7))?,
        "Could not open the question channel"
    );
    connect(&file)
}
fn mode() -> &'static str {
    match envvar("RELAIS_QUESTIONS").as_str() {
        "window" => "window",
        "terminal" => "terminal",
        "off" => "off",
        _ => match notify::mode().as_str() {
            "off" => "off",
            "terminal" => "terminal",
            _ if notify::gui() => "window",
            _ => "terminal",
        },
    }
}
pub(crate) fn retain(c: &Client, t: &V) -> Result<()> {
    if envvar("RELAIS_DESK") != "1" || t["claim"]["device"] != c.device() {
        return Ok(());
    }
    let mut stream = start(c)?;
    ipc::send(
        &mut stream,
        &json!({"hold":t["id"],"mode":mode(),"portal":envvar("RELAIS_PORTAL"),"notify":notify::mode()!="off"}),
    )?;
    check!(ipc::receive(&stream, 8)?["type"] == "held", 409);
    Ok(())
}
pub(crate) fn show(c: &Client, projects: &[V]) -> Result<V> {
    let ids = projects.iter().map(|p| p.s("id")).collect::<Vec<_>>();
    ipc::exchange(&path(c)?, &json!({"show":true,"projects":ids}), 8)
}
#[derive(Default)]
struct StateLine {
    stopped: bool,
    socket: Option<Socket>,
    prior: String,
}
struct Owner {
    folder: PathBuf,
    file: PathBuf,
    state: Mutex<StateLine>,
    delegate: bool,
    portal: Option<String>,
}
impl Owner {
    fn paint(&self, text: &str) {
        let mut status = self.state.lock().unwrap();
        if !self.file.as_os_str().is_empty()
            && !status.stopped
            && status.prior != text
            && atomic(&self.file, text).is_ok()
        {
            status.prior = text.to_owned()
        }
    }
    fn update(&self) -> Result<()> {
        let scope = read_json(self.folder.join("scope.json"), V::Null)?;
        let mut status = self.state.lock().unwrap();
        if let Some(s) = status.socket.as_mut() {
            ipc::send(s,&json!({"projects":scope["projects"],"space":scope["space"],"delegate":self.delegate,
                "mode":mode(),"notify":notify::mode()!="off","portal":self.portal,"jaunt":process::jaunt()}).compact())?;
        }
        Ok(())
    }
    fn run(&self, c: &Client, mut stream: Socket, stop: mpsc::Receiver<()>) {
        let mut failures = 0u32;
        loop {
            {
                let mut status = self.state.lock().unwrap();
                if status.stopped {
                    return;
                }
                status.socket = stream.try_clone().ok();
            }
            if self.update().is_ok() {
                let mut reader = BufReader::new(stream);
                while let Ok(message) = ipc::frame(&mut reader, 64000) {
                    match message.s("type") {
                        "line" => {
                            failures = 0;
                            self.paint(message.s("value"))
                        }
                        "alert" => {
                            notify::terminal_alert(message.s("title"), message.s("body"));
                        }
                        "revoked" => {
                            self.paint(l("Relais · Access expired\n", "Relais · Accès expiré\n"));
                            self.state.lock().unwrap().socket = None;
                            return;
                        }
                        _ => {}
                    }
                }
            }
            self.state.lock().unwrap().socket = None;
            self.paint(l("Relais · Reconnecting…\n", "Relais · Reconnexion…\n"));
            loop {
                if stop.recv_timeout(Duration::from_millis(30000.min(500 << failures.min(6))))
                    != Err(mpsc::RecvTimeoutError::Timeout)
                {
                    return;
                }
                if !current(c) {
                    self.paint(l("Relais · Access expired\n", "Relais · Accès expiré\n"));
                    return;
                }
                failures = failures.saturating_add(1);
                if let Ok(next) = start(c) {
                    stream = next;
                    break;
                }
            }
        }
    }
}
pub(super) fn current(c: &Client) -> bool {
    let Ok(data) = read_settings(c.profile_path(), V::Null) else {
        return false;
    };
    data["device"] == c.device() && data["token"] == c.token() && data.s("url") == c.url()
}
pub(crate) struct Link {
    owner: Arc<Owner>,
    _watch: ::notify::RecommendedWatcher,
    stop: mpsc::Sender<()>,
}
impl Drop for Link {
    fn drop(&mut self) {
        let mut status = self.owner.state.lock().unwrap();
        status.stopped = true;
        let _ = self.stop.send(());
        if let Some(s) = status.socket.take() {
            ipc::close(&s)
        }
        ipc::forget(&self.owner.file)
    }
}
pub(crate) fn attach(
    c: &Client,
    folder: &Path,
    file: &Path,
    delegate: bool,
    portal: Option<String>,
) -> Result<Link> {
    ipc::forget(file);
    let owner = Arc::new(Owner {
        folder: folder.into(),
        file: file.into(),
        delegate,
        portal,
        state: Mutex::default(),
    });
    let channel = owner.clone();
    let watch = ipc::listen(&folder.join("scope.json"), move || {
        let _ = channel.update();
    })?;
    let stream = start(c)?;
    let (stop, rx) = mpsc::channel();
    let watch_owner = owner.clone();
    let client = c.clone();
    thread::spawn(move || watch_owner.run(&client, stream, rx));
    Ok(Link {
        owner,
        _watch: watch,
        stop,
    })
}
