//! Private line-oriented IPC between the CLI and its supervised children.
//! No listening TCP port, shell command or shared credential is involved.
use crate::common::*;
use std::os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt};
pub(crate) use std::os::unix::net::{UnixListener as Listener, UnixStream as Socket};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
pub(crate) fn temp(prefix: &str) -> Result<tempfile::TempDir> {
    Ok(tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .prefix(prefix)
        .rand_bytes(14)
        .tempdir_in("/tmp")?)
}
pub(crate) fn private(dir: &Path) -> Result<()> {
    let info = dir.symlink_metadata()?;
    check!(
        info.is_dir() && info.uid() == unsafe { libc::geteuid() } && info.mode() & 0o077 == 0,
        403
    );
    Ok(())
}
pub(crate) fn trusted(path: &Path) -> bool {
    path.symlink_metadata()
        .is_ok_and(|info| info.file_type().is_socket() && info.uid() == unsafe { libc::geteuid() })
        && path.parent().is_some_and(|p| private(p).is_ok())
}
pub(crate) fn send(socket: &mut Socket, data: &V) -> Result<()> {
    let mut line = serde_json::to_vec(data)?;
    line.push(b'\n');
    socket.write_all(&line)?;
    Ok(())
}
pub(crate) fn frame(reader: &mut impl BufRead, limit: usize) -> Result<V> {
    let mut line = Vec::new();
    let n = reader.take(limit as u64 + 1).read_until(b'\n', &mut line)?;
    ensure!(
        n > 0 && n <= limit && line.ends_with(b"\n"),
        "Disconnected or oversized message"
    );
    let v: V = serde_json::from_slice(&line)?;
    check!(v.is_object());
    Ok(v)
}
pub(crate) fn receive(socket: &Socket, sec: u64) -> Result<V> {
    socket.set_read_timeout(Some(Duration::from_secs(sec)))?;
    frame(&mut BufReader::new(socket), 8 * 1024 * 1024)
}
pub(crate) fn exchange(path: &Path, data: &V, sec: u64) -> Result<V> {
    check!(trusted(path), 403);
    let mut socket = Socket::connect(path)?;
    socket.set_write_timeout(Some(Duration::from_secs(sec)))?;
    send(&mut socket, data)?;
    receive(&socket, sec)
}
pub(crate) fn close(socket: &Socket) {
    let _ = socket.shutdown(std::net::Shutdown::Both);
}
pub(crate) fn forget(path: &Path) {
    if path.is_file()
        || path.is_symlink()
        || path
            .symlink_metadata()
            .is_ok_and(|m| m.file_type().is_socket())
    {
        let _ = fs::remove_file(path);
    }
}
pub(crate) struct Server {
    path: PathBuf,
    alive: Arc<AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
    peers: Arc<Mutex<Vec<Arc<Socket>>>>,
}
impl Server {
    pub fn bind(
        path: &Path,
        handle: impl Fn(Socket) -> Result<()> + Send + Sync + 'static,
    ) -> Result<Self> {
        private(path.parent().context("Missing connection directory")?)?;
        let listener = Listener::bind(path)?;
        let alive = Arc::new(AtomicBool::new(true));
        let peers = Arc::new(Mutex::new(Vec::<Arc<Socket>>::new()));
        let live = alive.clone();
        let connections = peers.clone();
        let handler = Arc::new(handle);
        let thread = std::thread::spawn(move || {
            for socket in listener.incoming() {
                if !live.load(Ordering::Acquire) {
                    break;
                }
                let Ok(socket) = socket else { break };
                let Ok(clone) = socket.try_clone() else {
                    continue;
                };
                let stream = Arc::new(clone);
                let mut sockets = connections.lock().unwrap();
                if sockets.len() >= 32 {
                    continue;
                }
                sockets.push(stream.clone());
                drop(sockets);
                let peers = connections.clone();
                let run = handler.clone();
                std::thread::spawn(move || {
                    if let Err(e) = run(socket) {
                        if envvar("RELAIS_DEBUG") == "ipc" {
                            eprintln!("Relais IPC · {e}")
                        }
                    }
                    peers.lock().unwrap().retain(|p| !Arc::ptr_eq(p, &stream))
                });
            }
        });
        Ok(Self {
            path: path.to_owned(),
            alive,
            thread: Some(thread),
            peers,
        })
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        self.alive.store(false, Ordering::Release);
        if Socket::connect(&self.path).is_ok() {
            if let Some(h) = self.thread.take() {
                let _ = h.join();
            }
        }
        for peer in self.peers.lock().unwrap().iter() {
            close(peer)
        }
        forget(&self.path)
    }
}
pub(crate) fn signal(file: &Path) {
    if let Some(dir) = file.parent() {
        let _ = private_dir(dir);
    }
    let _ = fs::write(file, b"");
}
pub(crate) fn listen(
    file: &Path,
    trigger: impl Fn() + Send + 'static,
) -> Result<notify::RecommendedWatcher> {
    use notify::{RecursiveMode, Watcher};
    let path = file.to_owned();
    let mut watch = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if res.map_or(true, |e| {
            !e.kind.is_access() && (e.paths.is_empty() || e.paths.contains(&path))
        }) {
            trigger()
        }
    })?;
    watch.watch(
        file.parent().context("Missing directory")?,
        RecursiveMode::NonRecursive,
    )?;
    Ok(watch)
}
