//! Materialize committed peer inputs without a checkout, user filters or
//! metadata. A joint check receives only this short-lived, read-only view.
use crate::{common::*, config::State, git, jobs};
use std::os::unix::fs::OpenOptionsExt;
use wait_timeout::ChildExt;

pub(crate) fn available(c: &State, peer: &V) -> Result<PathBuf> {
    let dir = c.project_path(peer.s("project"))?;
    let hash = peer.s("sha");
    check!(
        sha(hash).is_ok()
            && git::repo(&dir)?.as_ref() == Some(&dir)
            && git::at(&dir, hash)? == hash,
        409,
        "Missing local dependency commit"
    );
    Ok(dir)
}
pub(crate) fn joint_check(command: &str) -> bool {
    re!(r#"(?:\$\{?|(?:process\.env|os\.environ|ENV|env)(?:\.|\[['"])|(?:getenv|env::var|System\.getenv)\(['"])RELAIS_PROJECTS\b"#).is_match(command)
}
struct Blob<'a> {
    path: &'a str,
    hash: &'a str,
    executable: bool,
    size: usize,
}
fn export(c: &State, peer: &V, folder: &Path) -> Result<()> {
    let cwd = available(c, peer)?;
    let listing = git::run(
        &cwd,
        &["--no-replace-objects", "ls-tree", "-rzl", peer.s("sha")],
        false,
        32 * 1024 * 1024,
    )?;
    let mut blobs = Vec::new();
    let mut total = 0usize;
    for entry in listing.split('\0') {
        let Some(m) =
            re!(r"(?s)^100(644|755) blob ([a-f0-9]{40,64})\s+(\d+)\t(.+)$").captures(entry)
        else {
            continue;
        };
        let path = m.get(4).unwrap().as_str();
        if git::secret_file(path) {
            continue;
        }
        check!(
            !path.chars().any(|c| c == '\u{fffd}' || c.is_control())
                && !path
                    .split('/')
                    .any(|p| matches!(p, "" | "." | "..") || p.eq_ignore_ascii_case(".git")),
            409,
            "Unsupported dependency path"
        );
        let size = m[3].parse::<usize>()?;
        check!(size <= 64 * 1024 * 1024, 409, "Dependency blob too large");
        total += size;
        check!(
            blobs.len() < 120000 && total <= 512 * 1024 * 1024,
            409,
            "Dependency snapshot missing or too large"
        );
        blobs.push(Blob {
            path,
            hash: m.get(2).unwrap().as_str(),
            executable: &m[1] == "755",
            size,
        });
    }
    check!(
        !blobs.is_empty(),
        409,
        "Dependency snapshot missing or too large"
    );
    let mut i = 0;
    while i < blobs.len() {
        let start = i;
        let mut bytes = 0;
        while i < blobs.len() && i - start < 1024 && bytes < 8 * 1024 * 1024 {
            bytes += blobs[i].size;
            i += 1
        }
        let batch = &blobs[start..i];
        let request = batch
            .iter()
            .map(|b| format!("{}\n", b.hash))
            .collect::<String>();
        let mut child = git::command(&cwd)
            .env("GIT_NO_LAZY_FETCH", "1")
            .args(["--no-replace-objects", "cat-file", "--batch"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let mut input = child.stdin.take().unwrap();
        let mut output = child.stdout.take().unwrap();
        let send = std::thread::spawn(move || input.write_all(request.as_bytes()));
        let read = std::thread::spawn(move || {
            let mut data = Vec::with_capacity(bytes);
            output
                .by_ref()
                .take((bytes + 256 * 1024) as u64)
                .read_to_end(&mut data)?;
            Ok::<_, io::Error>(data)
        });
        let Some(exit) = child.wait_timeout(Duration::from_secs(60))? else {
            let _ = child.kill();
            let _ = child.wait();
            bail!("Cannot read dependency snapshot")
        };
        check!(
            exit.success() && matches!(send.join(), Ok(Ok(()))),
            409,
            "Cannot read dependency snapshot"
        );
        let data = read
            .join()
            .map_err(|_| anyhow!("Cannot read dependency snapshot"))??;
        let mut rest = data.as_slice();
        for b in batch {
            let header = format!("{} blob {}\n", b.hash, b.size);
            check!(
                rest.starts_with(header.as_bytes())
                    && rest.get(header.len() + b.size) == Some(&b'\n'),
                409,
                "Invalid dependency snapshot"
            );
            let path = folder.join(b.path);
            private_dir(path.parent().unwrap())?;
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(if b.executable { 0o500 } else { 0o400 })
                .open(path)?
                .write_all(&rest[header.len()..header.len() + b.size])?;
            rest = &rest[header.len() + b.size + 1..];
        }
        check!(rest.is_empty(), 409, "Invalid dependency snapshot");
    }
    Ok(())
}
const JOINT: &str = "joint-";
/// Whether such a folder is there for a joint check that still runs: its command
/// works in another one.
pub(crate) fn reads(folder: &Path) -> bool {
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    let maker = name.strip_prefix(JOINT).and_then(|it| it.split_once('-'));
    let pid = maker.and_then(|(pid, _)| pid.parse::<i64>().ok());
    pid.is_some_and(|pid| jobs::alive(&json!({"pid":pid})))
}
pub(crate) fn snapshots(c: &State, peers: &V) -> Result<tempfile::TempDir> {
    let dir = c.root.join("verify");
    private_dir(&dir)?;
    let name = format!("{JOINT}{}-", std::process::id());
    let folder = tempfile::Builder::new().prefix(&name).tempdir_in(dir)?;
    for peer in peers.list() {
        export(c, peer, &folder.path().join(slug(peer.s("project"))?))?
    }
    Ok(folder)
}
