pub(crate) use anyhow::{anyhow, bail, ensure, Context, Result};
use rand::RngCore;
pub(crate) use serde_json::{json, Value as V};
use sha2::{Digest, Sha256};
pub(crate) use std::{
    env, fs,
    io::{self, BufRead, BufReader, IsTerminal, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::OnceLock,
    time::{Duration, Instant},
};
pub(crate) use uuid::Uuid;

pub(crate) const DAY: i64 = 86_400_000;
/// What a ticket holds of a request, in characters, and how many files it names.
/// A conversation learns these limits from a refusal: it has then written the
/// request for nothing, and splits it in two tickets.
pub(crate) const REQUEST_CHARS: usize = 24000;
pub(crate) const SCOPE_PATHS: usize = 64;
pub(crate) fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
pub(crate) fn uid() -> String {
    Uuid::new_v4().to_string()
}
pub(crate) fn envvar(name: &str) -> String {
    env::var(name).unwrap_or_default()
}
pub(crate) fn current_exe() -> Result<PathBuf> {
    #[cfg(test)]
    if let Some(exe) = env::var_os("RELAIS_TEST_CLI") {
        return Ok(PathBuf::from(exe).canonicalize()?);
    }
    Ok(standing(env::current_exe()?))
}
/// An update replaces the binary under a conversation that is still open.
/// Linux then names the file this process came from "<path> (deleted)": what
/// stands at <path> now takes its place.
fn standing(exe: PathBuf) -> PathBuf {
    if exe.exists() {
        return exe;
    }
    match exe.to_str().and_then(|s| s.strip_suffix(" (deleted)")) {
        Some(path) if Path::new(path).is_file() => PathBuf::from(path),
        _ => exe,
    }
}
pub(crate) fn code(n: usize) -> String {
    let mut b = vec![0; n];
    rand::rng().fill_bytes(&mut b);
    hex::encode(b)
}
pub(crate) fn digest(value: impl AsRef<[u8]>) -> String {
    hex::encode(Sha256::digest(value.as_ref()))
}
pub(crate) fn cut(s: &str, n: usize) -> &str {
    &s[..s.char_indices().nth(n).map_or(s.len(), |x| x.0)]
}
pub(crate) fn one_line(s: &str, n: usize) -> String {
    cut(
        &s.chars()
            .map(|x| {
                if x.is_control() || matches!(x,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}') {
                    ' '
                } else {
                    x
                }
            })
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" "),
        n,
    )
    .into()
}
pub(crate) fn private_dir(path: &Path) -> Result<()> {
    use std::os::unix::fs::DirBuilderExt;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(path)?;
    Ok(())
}
/// Whether a file is there with nothing in it, or with zeros: a power cut leaves
/// so those that were written just before it. Neither Git nor Relais has any that
/// begins with one.
pub(crate) fn emptied(file: &Path) -> bool {
    let read = || -> io::Result<bool> {
        let mut first = [0];
        let there = file.metadata()?.is_file();
        Ok(there && fs::File::open(file)?.read(&mut first)? < 2 && first == [0])
    };
    read().unwrap_or(false)
}
/// What this machine keeps of its own work. A file that a power cut emptied says
/// nothing, and holds nothing back.
pub(crate) fn read_json(path: impl AsRef<Path>, otherwise: V) -> Result<V> {
    let path = path.as_ref();
    match fs::read(path) {
        Ok(buf) if matches!(buf.first(), None | Some(0)) => Ok(otherwise),
        Ok(buf) => serde_json::from_slice(&buf)
            .with_context(|| format!("{} · {}", tr("Invalid JSON"), path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(otherwise),
        Err(e) => Err(e.into()),
    }
}
/// The same for what someone wrote or set: emptied, it is no default.
pub(crate) fn read_settings(path: impl AsRef<Path>, otherwise: V) -> Result<V> {
    let path = path.as_ref();
    ensure!(
        !emptied(path),
        "{} · {}",
        tr("Invalid JSON"),
        path.display()
    );
    read_json(path, otherwise)
}
/// Notes what is forced to the disk, for a test: it has no power to cut.
pub(crate) fn forced(what: V) {
    if let Some(log) = env::var_os("RELAIS_TEST_DISK") {
        let log = fs::OpenOptions::new().append(true).create(true).open(log);
        let line = what.with(json!({"at":now()}));
        let _ = log.and_then(|mut log| writeln!(log, "{line}"));
    }
}
/// Puts on the disk what a file holds, and that alone.
#[cfg(target_os = "linux")]
fn settle(file: &fs::File, path: &Path) {
    use libc::{
        SYNC_FILE_RANGE_WAIT_AFTER as AFTER, SYNC_FILE_RANGE_WAIT_BEFORE as BEFORE,
        SYNC_FILE_RANGE_WRITE as WRITE,
    };
    let file = std::os::fd::AsRawFd::as_raw_fd(file);
    let done = unsafe { libc::sync_file_range(file, 0, 0, BEFORE | WRITE | AFTER) } == 0;
    forced(json!({"data":path,"done":done}));
}
/// Elsewhere, nothing does so without the rest.
#[cfg(not(target_os = "linux"))]
fn settle(_: &fs::File, _: &Path) {}
fn replace(path: &Path, data: &[u8], kept: bool) -> Result<()> {
    let dir = path.parent().context("Missing directory")?;
    private_dir(dir)?;
    // What is written first bears another name each time. Told with that of the
    // file, a reason that lasts stays the same.
    let named = |e: io::Error| {
        let text = e.to_string();
        let why = text.split(" at path ").next().unwrap_or(&text);
        io::Error::new(e.kind(), format!("{why} · {}", path.display()))
    };
    let mut f = tempfile::NamedTempFile::new_in(dir).map_err(named)?;
    f.write_all(data).map_err(named)?;
    if kept {
        settle(f.as_file(), path)
    }
    f.persist(path)?;
    Ok(())
}
pub(crate) fn atomic(path: impl AsRef<Path>, data: impl AsRef<[u8]>) -> Result<()> {
    replace(path.as_ref(), data.as_ref(), false)
}
fn pretty(data: &V) -> Result<Vec<u8>> {
    let mut buf = serde_json::to_vec_pretty(data)?;
    buf.push(b'\n');
    Ok(buf)
}
pub(crate) fn write_json(path: impl AsRef<Path>, data: &V) -> Result<()> {
    atomic(path, pretty(data)?)
}
/// The same for what nothing else tells, such as settings. On some disks, a file
/// has its new name before what it holds, and a power cut leaves it empty. The
/// name itself is not forced there: that of the record of a ticket would come
/// before its branch.
pub(crate) fn write_kept(path: impl AsRef<Path>, data: &V) -> Result<()> {
    replace(path.as_ref(), &pretty(data)?, true)
}
pub(crate) fn files(path: impl AsRef<Path>) -> Result<Vec<PathBuf>> {
    if !path.as_ref().exists() {
        return Ok(vec![]);
    }
    let mut out: Vec<PathBuf> = fs::read_dir(path)?
        .map(|e| e.map(|e| e.path()))
        .collect::<io::Result<_>>()?;
    out.sort();
    Ok(out)
}
pub(crate) fn env_home() -> Result<PathBuf> {
    Ok(PathBuf::from(env::var_os("HOME").context("Missing HOME")?))
}
pub(crate) fn absolute(path: impl AsRef<Path>) -> Result<PathBuf> {
    Ok(std::path::absolute(path)?)
}
pub(crate) fn stdin(limit: u64) -> Result<String> {
    let mut s = String::new();
    io::stdin().lock().take(limit + 1).read_to_string(&mut s)?;
    ensure!(s.len() as u64 <= limit, "Request too large");
    Ok(s.trim().to_owned())
}
pub(crate) fn ask(question: &str) -> Result<String> {
    eprint!("{question}");
    io::stderr().flush()?;
    let mut s = String::new();
    io::stdin().read_line(&mut s)?;
    Ok(s.trim().into())
}
pub(crate) fn fr() -> bool {
    match envvar("RELAIS_LANG").as_str() {
        "fr" => true,
        "en" => false,
        _ => ["LC_ALL", "LC_MESSAGES", "LANG"]
            .into_iter()
            .map(envvar)
            .find(|s| !s.is_empty())
            .is_some_and(|s| {
                s.split(['.', '@', '_', '-'])
                    .next()
                    .is_some_and(|lang| lang.eq_ignore_ascii_case("fr"))
            }),
    }
}
pub(crate) fn lang() -> &'static str {
    if fr() {
        "fr"
    } else {
        "en"
    }
}
pub(crate) fn l<'a>(en: &'a str, french: &'a str) -> &'a str {
    if fr() {
        french
    } else {
        en
    }
}
fn french(s: &str) -> Option<&'static str> {
    static CATALOG: OnceLock<V> = OnceLock::new();
    let catalog = CATALOG.get_or_init(|| {
        serde_json::from_str(include_str!("../resources/fr.json")).expect("French catalogue")
    });
    catalog.get(s).and_then(V::as_str)
}
pub(crate) fn tr(s: &str) -> &str {
    if fr() {
        french(s).unwrap_or(s)
    } else {
        s
    }
}
/// The same words in each language, to know them in what another device has written.
pub(crate) fn both(s: &'static str) -> [&'static str; 2] {
    [s, french(s).unwrap_or(s)]
}
pub(crate) fn local_error(s: &str) -> String {
    // The words of SQLite say neither what is going on nor what to do.
    let s = match s {
        "database is locked" => "Another Relais command is still saving. Run this one again.",
        _ => s,
    };
    if !fr() || tr(s) != s {
        return tr(s).to_owned();
    }
    for prefix in [
        "Choose a value from ",
        "Already tracked by ",
        "Another ticket changes the same files: ",
        "Invalid, used or expired code",
        "Unknown option --",
        "Invalid value for --",
        "Value required for --",
    ] {
        if let Some(tail) = s.strip_prefix(prefix) {
            return format!("{}{}", tr(prefix), tr(tail));
        }
    }
    if let Some(c) = re!(r"^Expected between (\d+) and (\d+) characters$").captures(s) {
        return format!(
            "{}{}{}{}{}",
            tr("Expected between "),
            &c[1],
            tr(" and "),
            &c[2],
            tr(" characters")
        );
    }
    s.to_owned()
}

/// The API accepts evolvable JSON documents. Keep all unrecognised fields on
/// edits. Strict validators below are used at trust boundaries, these views
/// are only for optional fields or data we have already checked.
pub(crate) trait JsonExt {
    fn text(&self) -> &str;
    fn s(&self, key: &str) -> &str;
    fn i(&self, key: &str) -> i64;
    fn n(&self, key: &str) -> f64;
    fn b(&self, key: &str) -> bool;
    fn list(&self) -> &[V];
    fn strings(&self) -> Vec<&str>;
    fn has(&self, k: &str) -> bool;
    fn merge(&mut self, values: V);
    fn without(&mut self, keys: &[&str]);
    fn with(self, other: V) -> V;
    fn compact(self) -> V;
}
impl JsonExt for V {
    fn text(&self) -> &str {
        self.as_str().unwrap_or("")
    }
    fn s(&self, k: &str) -> &str {
        self[k].text()
    }
    fn i(&self, k: &str) -> i64 {
        self[k].as_i64().unwrap_or_default()
    }
    fn n(&self, k: &str) -> f64 {
        self[k].as_f64().unwrap_or_default()
    }
    fn b(&self, k: &str) -> bool {
        self[k].as_bool().unwrap_or_default()
    }
    fn list(&self) -> &[V] {
        self.as_array().map_or(&[], Vec::as_slice)
    }
    fn strings(&self) -> Vec<&str> {
        self.list().iter().filter_map(V::as_str).collect()
    }
    fn has(&self, k: &str) -> bool {
        self.get(k).is_some()
    }
    fn merge(&mut self, values: V) {
        if let V::Object(m) = values {
            for (k, v) in m {
                self[k] = v
            }
        }
    }
    fn without(&mut self, keys: &[&str]) {
        if let Some(obj) = self.as_object_mut() {
            for k in keys {
                obj.shift_remove(*k);
            }
        }
    }
    fn with(mut self, other: V) -> V {
        self.merge(other);
        self
    }
    fn compact(mut self) -> V {
        if let Some(o) = self.as_object_mut() {
            o.retain(|_, v| !v.is_null())
        }
        self
    }
}

#[derive(Debug)]
pub(crate) struct Fault(pub u16, pub String);
impl std::fmt::Display for Fault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.1)
    }
}
impl std::error::Error for Fault {}
pub(crate) fn fault(status: u16, message: impl Into<String>) -> anyhow::Error {
    Fault(status, message.into()).into()
}
pub(crate) fn status(e: &anyhow::Error) -> u16 {
    e.downcast_ref::<Fault>().map_or(500, |f| f.0)
}
macro_rules! check {
    ($ok:expr, $code:expr, $msg:expr $(,)?) => {{
        let valid: bool = $ok;
        if !valid {
            return Err(crate::common::fault($code, $msg));
        }
    }};
    ($ok:expr, $code:expr $(,)?) => {
        check!($ok, $code, "Invalid request")
    };
    ($ok:expr $(,)?) => {
        check!($ok, 400)
    };
}
pub(crate) use check;
pub(crate) fn validate(s: &str, max: usize, min: usize) -> Result<&str> {
    check!(
        !s.chars()
            .any(|c| matches!(c,'\0'..='\u{8}'|'\u{b}'|'\u{c}'|'\u{e}'..='\u{1f}'|'\u{7f}')),
        400,
        "Expected text"
    );
    let s = s.trim();
    check!(
        (min..=max).contains(&s.encode_utf16().count()),
        400,
        format!("Expected between {min} and {max} characters")
    );
    Ok(s)
}
/// A text kept exactly as it was written: nothing is trimmed.
pub(crate) fn verbatim(v: &V, max: usize) -> Result<&str> {
    let s = v.as_str().ok_or_else(|| fault(400, "Expected text"))?;
    check!(
        !s.chars()
            .any(|c| matches!(c,'\0'..='\u{8}'|'\u{b}'|'\u{c}'|'\u{e}'..='\u{1f}'|'\u{7f}')),
        400,
        "Expected text"
    );
    check!(
        units(s) <= max,
        400,
        format!("Expected between 0 and {max} characters")
    );
    Ok(s)
}
pub(crate) fn field(v: &V, max: usize, min: usize) -> Result<&str> {
    validate(
        v.as_str().ok_or_else(|| fault(400, "Expected text"))?,
        max,
        min,
    )
}
pub(crate) fn slug(s: &str) -> Result<&str> {
    let s = validate(s, 48, 1)?;
    check!(
        re!("^[a-z0-9][a-z0-9._-]*$").is_match(s),
        400,
        "Use a lowercase ID without spaces"
    );
    Ok(s)
}
pub(crate) fn ticket_id(s: &str) -> Result<String> {
    let id = s.trim().to_ascii_uppercase();
    check!(
        re!("^R-[A-F0-9]{10}$").is_match(&id),
        400,
        "Invalid ticket ID"
    );
    Ok(id)
}
pub(crate) fn array(v: &V, limit: usize, max: usize) -> Result<Vec<String>> {
    check!(
        v.is_array() && v.list().len() <= limit,
        400,
        "Invalid or excessively long list"
    );
    let mut out = vec![];
    for e in v.list() {
        let value = field(e, max, 1)?.to_owned();
        if !out.contains(&value) {
            out.push(value)
        }
    }
    Ok(out)
}
/// How hard a session thinks, as Claude Code names it.
pub(crate) const EFFORTS: &[&str] = &["low", "medium", "high", "xhigh", "max"];
pub(crate) fn choice<'a>(v: &'a str, allowed: &[&str]) -> Result<&'a str> {
    check!(
        allowed.contains(&v),
        400,
        format!("Choose a value from {}", allowed.join(", "))
    );
    Ok(v)
}
pub(crate) fn number(v: &V, lo: f64, hi: f64) -> Result<f64> {
    let n = v.as_f64().unwrap_or(f64::NAN);
    check!((lo..=hi).contains(&n), 400, "Number out of range");
    Ok(n)
}
pub(crate) fn integer(v: &V, lo: i64, hi: i64) -> Result<i64> {
    let n = v
        .as_i64()
        .ok_or_else(|| fault(400, "Number out of range"))?;
    check!((lo..=hi).contains(&n), 400, "Number out of range");
    Ok(n)
}
pub(crate) fn path_spec(s: &str) -> Result<&str> {
    let s = validate(s, 300, 1)?;
    let file = strip_line(s);
    check!(
        !s.starts_with(['/', '\\'])
            && !s.starts_with("-/")
            && !s.contains(['\\', '\n', '\r', '*', '?'])
            && !file.contains(':')
            && !file.split('/').any(|p| matches!(p, ".." | "." | ".git")),
        400,
        "Expected a relative path (or file:line-end)"
    );
    Ok(s)
}
/// A scope as a model writes it: `src/**` is the folder `src`, and a pattern
/// for the whole project narrows nothing. What is no path stays to be refused.
pub(crate) fn folders(scope: &V) -> V {
    let mut plain: Vec<V> = vec![];
    for item in scope.list() {
        let path = item.as_str().map(|s| s.strip_prefix("./").unwrap_or(s));
        let item = match path {
            Some("" | ".") => continue,
            Some(p) if p.contains(['*', '?']) => {
                let kept = p.split('/').take_while(|part| !part.contains(['*', '?']));
                match kept.collect::<Vec<_>>().join("/") {
                    dir if dir.is_empty() && !p.starts_with('/') => continue,
                    dir => json!(dir),
                }
            }
            Some(p) => json!(p),
            None => item.clone(),
        };
        if !plain.contains(&item) {
            plain.push(item)
        }
    }
    json!(plain)
}
pub(crate) fn strip_line(s: &str) -> &str {
    &s[..re!(r":\d+(-\d+)?$").find(s).map_or(s.len(), |m| m.start())]
}
pub(crate) fn empty_usage() -> V {
    json!({"requests":0,"input":0,"output":0,"read":0,"write5":0,"write60":0,"peak":0,"usd":0,"seconds":0})
}
pub(crate) fn add_usage(u: &mut V, v: &V) {
    for k in ["requests", "input", "output", "read", "write5", "write60"] {
        u[k] = json!(u.i(k) + v.i(k))
    }
    u["peak"] = json!(u.i("peak").max(v.i("peak")));
    for k in ["usd", "seconds"] {
        u[k] = json!(u.n(k) + v.n(k))
    }
}
pub(crate) fn tokens(v: &V) -> i64 {
    ["input", "output", "read", "write5", "write60"]
        .iter()
        .map(|k| v.i(k))
        .sum()
}
pub(crate) fn reportable(s: &str) -> bool {
    matches!(
        s,
        "node --test"
            | "npm test"
            | "npm run test"
            | "pnpm test"
            | "yarn test"
            | "bun test"
            | "pytest"
            | "python -m pytest"
            | "python3 -m pytest"
            | "cargo test"
            | "go test ./..."
            | "make test"
            | "swift test"
            | "dotnet test"
    )
}
pub(crate) fn joint(t: &V) -> bool {
    let p = &t["workspacePlan"];
    p.is_object() && p["position"] == p["size"]
}

/// Whether the work on a ticket is done for this account: it holds it, or it
/// wrote or manages one that another took from the list everyone shares.
pub(crate) fn serves(t: &V, account: &V, manager: bool) -> bool {
    t["claim"]["account"] == *account || t.b("offered") && (manager || t["author"] == *account)
}
pub(crate) fn active(t: &V) -> bool {
    matches!(t.s("state"), "working" | "review" | "landing")
}
pub(crate) fn closed(t: &V) -> bool {
    matches!(t.s("state"), "delivered" | "retired")
}
pub(crate) fn intermediate(t: &V) -> bool {
    t.i("step") > 0 && t.i("step") != t.i("steps")
}
pub(crate) fn finale(t: &V) -> bool {
    t.i("step") > 0 && t.i("step") == t.i("steps")
}
/// A path names a file or a folder with all it holds. In the settings of a
/// project it may also be a pattern, read as Git reads its own: `*` stays in
/// one folder, `**` crosses them, and a pattern without a slash applies at any
/// depth.
pub(crate) fn in_scope(file: &str, scope: &V) -> bool {
    scope.strings().iter().any(|s| {
        let p = strip_line(s).trim_start_matches("./").trim_end_matches('/');
        if p.contains(['*', '?']) {
            return pattern(p).is_ok_and(|re| re.is_match(file));
        }
        file == p || file.strip_prefix(p).is_some_and(|x| x.starts_with('/'))
    })
}
fn pattern(p: &str) -> std::result::Result<regex::Regex, regex::Error> {
    let mut re = String::from(if p.contains('/') { "^" } else { "^(?:.*/)?" });
    let mut rest = p;
    while let Some(c) = rest.chars().next() {
        let (text, taken) = if rest.starts_with("**/") {
            ("(?:.*/)?".into(), 3)
        } else if rest.starts_with("**") {
            (".*".into(), 2)
        } else if c == '*' {
            ("[^/]*".into(), 1)
        } else if c == '?' {
            ("[^/]".into(), 1)
        } else {
            (regex::escape(c.encode_utf8(&mut [0; 4])), c.len_utf8())
        };
        re.push_str(&text);
        rest = &rest[taken..]
    }
    re.push_str("(?:/.*)?$");
    regex::Regex::new(&re)
}
pub(crate) fn high_risk(file: &str) -> bool {
    re!(r"(?i)(^|/)(\.github|\.gitlab|\.circleci|\.claude|\.husky|\.vscode|\.devcontainer|ci|deploy(?:ments?)?|infra|terraform|k8s|migrations?|auth|secrets?|security)(/|$)|(^|/)(Dockerfile[^/]*|Jenkinsfile|Makefile|Procfile|\.gitlab-ci\.ya?ml|\.npmrc|\.gitattributes|package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.(toml|lock)|go\.(mod|sum)|pyproject\.toml|requirements[^/]*\.txt|wrangler\..+|.*\.(tf|pem|key))$").is_match(file)
}
pub(crate) fn uuid(s: &str) -> Result<&str> {
    check!(re!("^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$").is_match(s));
    Ok(s)
}
pub(crate) fn sha(s: &str) -> Result<&str> {
    check!(
        re!("^(?:[a-f0-9]{40}|[a-f0-9]{64})$").is_match(s),
        400,
        "Invalid Git commit"
    );
    Ok(s)
}
pub(crate) fn value_str<'a>(v: &'a V, k: &str, fallback: &'a str) -> Result<&'a str> {
    if v[k].is_null() {
        return Ok(fallback);
    }
    v[k].as_str().ok_or_else(|| fault(400, "Expected text"))
}
pub(crate) fn opt_array(v: &V, limit: usize, max: usize) -> Result<Vec<String>> {
    if v.is_null() {
        Ok(vec![])
    } else {
        array(v, limit, max)
    }
}
/// Limits in the shared protocol count UTF-16 code units, as in Workers.
pub(crate) fn units(s: &str) -> usize {
    s.encode_utf16().count()
}
pub(crate) fn excerpt(s: &str, limit: usize) -> &str {
    if s.len() <= limit {
        return s;
    }
    let mut size = 0;
    for (offset, ch) in s.char_indices() {
        size += ch.len_utf16();
        if size > limit {
            return &s[..offset];
        }
    }
    s
}
pub(crate) fn strings(list: &V) -> Vec<String> {
    list.strings().into_iter().map(str::to_owned).collect()
}
pub(crate) fn append(path: impl AsRef<Path>, v: &V) -> Result<()> {
    let path = path.as_ref();
    private_dir(path.parent().context("Missing directory")?)?;
    let mut line = serde_json::to_vec(v)?;
    line.push(b'\n');
    fs::OpenOptions::new()
        .append(true)
        .create(true)
        .open(path)?
        .write_all(&line)?;
    Ok(())
}
pub(crate) fn key_for(text: &str) -> String {
    digest(text)[..20].to_owned()
}

/// The largest request an import may send: a long history weighs more than a ticket.
pub(crate) const IMPORT_BYTES: usize = 4194304;
/// The largest image or sound a question may show.
pub(crate) const MEDIA_BYTES: usize = 1048576;
/// The type of an attachment, read from its first bytes. A declared type is
/// never trusted.
pub(crate) fn sniff(b: &[u8]) -> Option<&'static str> {
    let at = |i: usize, s: &[u8]| b.get(i..i + s.len()) == Some(s);
    Some(if at(0, b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if at(0, b"\xff\xd8\xff") {
        "image/jpeg"
    } else if at(0, b"GIF87a") || at(0, b"GIF89a") {
        "image/gif"
    } else if at(0, b"RIFF") && at(8, b"WEBP") {
        "image/webp"
    } else if at(0, b"RIFF") && at(8, b"WAVE") {
        "audio/wav"
    } else if at(0, b"OggS") {
        "audio/ogg"
    } else if at(0, b"ID3") || (b.len() > 1 && b[0] == 0xff && b[1] & 0xe0 == 0xe0) {
        "audio/mpeg"
    } else {
        return None;
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_replaced_binary_is_found_again() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let new = dir.path().join("relais");
        let gone = dir.path().join("relais (deleted)");
        // Nothing stands there: the name is left as the system gave it.
        assert_eq!(standing(gone.clone()), gone);
        fs::write(&new, "")?;
        assert_eq!(standing(gone.clone()), new);
        assert_eq!(standing(new.clone()), new);
        // A file that really bears that name is itself.
        fs::write(&gone, "")?;
        assert_eq!(standing(gone.clone()), gone);
        Ok(())
    }
    #[test]
    fn a_file_that_cannot_be_written_is_named_the_same_way_each_time() -> Result<()> {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir()?;
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o500))?;
        let why = || atomic(dir.path().join("one.json"), "{}").unwrap_err();
        assert!(why().to_string().ends_with("/one.json"), "{}", why());
        assert_eq!(why().to_string(), why().to_string());
        let kind = why().downcast_ref().map(io::Error::kind);
        assert_eq!(kind, Some(io::ErrorKind::PermissionDenied));
        Ok(())
    }
    #[test]
    fn valid_paths() {
        for file in [
            "../src",
            "x/.git/HEAD",
            "/file",
            "file/*.js",
            "..:2-4",
            "a:b",
        ] {
            assert!(path_spec(file).is_err())
        }
        assert_eq!(strip_line(path_spec("a-b/c.ts:5-7").unwrap()), "a-b/c.ts");
    }
    #[test]
    fn a_folder_pattern_is_its_folder() {
        let given = json!([
            "README.md",
            "src/**",
            "test/*.mjs",
            "./src",
            "a/b/**/*.ts",
            "**",
            "."
        ]);
        assert_eq!(folders(&given), json!(["README.md", "src", "test", "a/b"]));
        for bad in ["/**", "../**", "/etc/*.conf"] {
            assert!(folders(&json!([bad]))
                .strings()
                .iter()
                .any(|s| path_spec(s).is_err()))
        }
    }
    #[test]
    fn a_path_or_a_pattern_names_files() {
        for (p, yes, no) in [
            ("worker", "worker/seal.js", "src/worker/seal.js"),
            ("worker/", "worker/a/b.js", "workers/a.js"),
            ("./worker", "worker/seal.js", "a.js"),
            ("worker/**", "worker/a/seal.js", "workers/seal.js"),
            ("worker/*", "worker/seal.js", "src/seal.js"),
            ("**/auth", "src/a/auth/x.ts", "src/author.ts"),
            ("**/auth", "auth/x.ts", "src/oauth/x.ts"),
            ("src/**/auth/*.ts", "src/auth/x.ts", "src/auth.ts"),
            (
                "packages/*/auth",
                "packages/a/auth/x",
                "packages/a/b/auth/x",
            ),
            ("*.sql", "db/a/1.sql", "db/a/1.sql.ts"),
            ("v?.js", "src/v1.js", "src/v12.js"),
            ("app/[id]/*.tsx", "app/[id]/page.tsx", "app/i/page.tsx"),
        ] {
            assert!(in_scope(yes, &json!([p])), "{p} · {yes}");
            assert!(!in_scope(no, &json!([p])), "{p} · {no}")
        }
    }
    #[test]
    fn a_store_that_stays_busy_says_so_in_words() {
        let code = rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY);
        let busy = rusqlite::Error::SqliteFailure(code, Some("database is locked".into()));
        assert!(local_error(&busy.to_string()).contains("Relais"));
    }
    #[test]
    fn catalogue() {
        let _: V = serde_json::from_str(include_str!("../resources/fr.json")).unwrap();
    }
}
