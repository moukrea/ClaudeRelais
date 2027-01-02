//! Git operations always target explicit worktrees. Never inherit a caller's
//! alternate index, work tree or hook directory.
use crate::{
    common::*,
    config::State,
    jobs,
    process::{capture, Output},
};
pub(crate) fn command(cwd: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.current_dir(cwd)
        .args([
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.quotePath=false",
            // Git leaves it to the machine to put a new commit on the disk. A
            // power cut would empty it, and the branch with it. The branch itself
            // is not forced there alone: ahead of the files, it would take what
            // they lack for removed.
            "-c",
            "core.fsync=loose-object",
        ])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_LITERAL_PATHSPECS", "1");
    for key in [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
        "GIT_NAMESPACE",
        "GIT_QUARANTINE_PATH",
        "GIT_GLOB_PATHSPECS",
        "GIT_NOGLOB_PATHSPECS",
        "GIT_ICASE_PATHSPECS",
        "GIT_CONFIG_COUNT",
        "GIT_CONFIG_PARAMETERS",
    ] {
        cmd.env_remove(key);
    }
    cmd
}
/// Seconds a Git command may take. Long enough for a loaded machine with a
/// stalling disk: a command cut short there stops work that had finished.
const LIMIT: u64 = 300;
pub(crate) fn run(cwd: &Path, args: &[&str], allow: bool, max: usize) -> Result<String> {
    let mut cmd = command(cwd);
    if matches!(args[0], "fetch" | "push" | "ls-remote" | "worktree") {
        // Why it did not succeed is read here, not only shown.
        cmd.env("LC_ALL", "C");
    }
    let out = capture(cmd.args(args), LIMIT, max).map_err(|e| anyhow!("Git {} · {e}", args[0]))?;
    check!(
        !out.truncated,
        413,
        l(
            "Git output exceeds the size limit.",
            "La sortie Git dépasse la taille maximale."
        )
    );
    if !out.ok {
        if allow {
            return Ok(String::new());
        }
        let message = if !out.err.is_empty() {
            out.err
        } else if !out.out.is_empty() {
            out.out
        } else {
            tr("operation denied").into()
        };
        bail!("Git {} · {}", args[0], one_line(&message, 800))
    }
    Ok(out.out.strip_suffix('\n').unwrap_or(&out.out).into())
}
pub(crate) fn git(cwd: &Path, args: &[&str]) -> Result<String> {
    run(cwd, args, false, 8 * 1024 * 1024)
}
pub(crate) fn try_git(cwd: &Path, args: &[&str]) -> Result<String> {
    run(cwd, args, true, 8 * 1024 * 1024)
}
pub(crate) fn repo(cwd: &Path) -> Result<Option<PathBuf>> {
    let path = try_git(cwd, &["rev-parse", "--show-toplevel"])?;
    if path.is_empty() {
        Ok(None)
    } else {
        Ok(Some(Path::new(&path).canonicalize()?))
    }
}
/// The repository a folder belongs to as a project. A repository that also
/// holds the Relais state is a versioned home directory or a similar catch-all:
/// its sub-folders are not one project.
pub(crate) fn project(cwd: &Path) -> Result<Option<PathBuf>> {
    let home = crate::config::home()?;
    Ok(repo(cwd)?.filter(|top| !home.starts_with(top)))
}
/// Commits carry the person's Git identity. The neutral one is only a
/// fallback for machines where Git has none.
pub(crate) fn identity(cwd: &Path) -> Vec<&'static str> {
    let known = |key| try_git(cwd, &["config", key]).is_ok_and(|v| !v.is_empty());
    if (known("user.email") || env::var_os("GIT_AUTHOR_EMAIL").is_some())
        && (known("user.name") || env::var_os("GIT_AUTHOR_NAME").is_some())
    {
        vec![]
    } else {
        vec![
            "-c",
            "user.name=Claude Relais",
            "-c",
            "user.email=relais@localhost",
        ]
    }
}
/// One commit holding the verified tree on top of the delivery base.
pub(crate) fn delivery_commit(
    dir: &Path,
    commit: &str,
    parent: &str,
    subject: &str,
) -> Result<String> {
    let tree = git(dir, &["rev-parse", &format!("{commit}:")])?;
    dated(dir, &tree, &[parent], subject, commit)
}
/// A commit that holds a tree, on top of these parents. Its dates come from
/// another commit, so that the same work always yields the same one.
fn dated(dir: &Path, tree: &str, parents: &[&str], subject: &str, like: &str) -> Result<String> {
    let date = git(dir, &["show", "-s", "--format=%cI", like])?;
    let mut cmd = command(dir);
    cmd.args(identity(dir)).args(["commit-tree", tree]);
    for parent in parents {
        cmd.args(["-p", *parent]);
    }
    cmd.args(["-m", subject])
        .env("GIT_AUTHOR_DATE", &date)
        .env("GIT_COMMITTER_DATE", &date);
    let out = capture(&mut cmd, LIMIT, 4096)?;
    ensure!(out.ok, "Git commit-tree · {}", one_line(&out.err, 400));
    sha(out.out.trim()).map(str::to_owned)
}
pub(crate) fn rev(cwd: &Path, name: &str) -> Result<String> {
    try_git(
        cwd,
        &[
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("{name}^{{commit}}"),
        ],
    )
}
pub(crate) fn at(cwd: &Path, name: &str) -> Result<String> {
    let sha = rev(cwd, name)?;
    check!(
        !sha.is_empty(),
        409,
        format!("{}{name}", tr("Commit not found. Check the branch "))
    );
    Ok(sha)
}
pub(crate) fn ancestor(cwd: &Path, older: &str, newer: &str) -> Result<bool> {
    Ok(!older.is_empty() && try_git(cwd, &["merge-base", older, newer])? == older)
}
/// What a clean checkout holds, whatever its commits. One with changes still
/// to commit is never equal to another.
pub(crate) fn content(cwd: &Path) -> Result<String> {
    if dirty(cwd)? {
        return Ok(uid());
    }
    git(cwd, &["log", "-1", "--format=%T"])
}
/// Whether a branch holds the work of a commit, be it under another one:
/// merging it again would change nothing.
pub(crate) fn carried(cwd: &Path, commit: &str, branch: &str) -> Result<bool> {
    if ancestor(cwd, commit, branch)? {
        return Ok(true);
    }
    let again = try_git(cwd, &["merge-tree", "--write-tree", branch, commit])?;
    let tree = try_git(cwd, &["log", "-1", "--format=%T", branch])?;
    Ok(!again.is_empty() && again == tree)
}
/// Whether a branch has what a delivered ticket brought. Squashed by the command
/// that merged it on another device, it goes by the commit recorded there.
pub(crate) fn landed(cwd: &Path, t: &V, branch: &str) -> Result<bool> {
    let (base, sha) = (t["evidence"].s("base"), t["evidence"].s("sha"));
    if carried(cwd, sha, branch)? {
        return Ok(true);
    }
    for mark in t["milestones"].list() {
        let name = mark.s("reference");
        if mark["stage"] == "merged" && re!("^[0-9a-f]{12,40}$").is_match(name) {
            let commit = rev(cwd, name)?;
            if !commit.is_empty() && ancestor(cwd, &commit, branch)? {
                return Ok(true);
            }
        }
    }
    // Another change may have rewritten it there since. The commit that brought
    // it still holds it whole, and is one of those that touched its files.
    let names = ["diff", "--no-renames", "--name-only", "-z", base, sha, "--"];
    let files = paths(&try_git(cwd, &names)?);
    if files.is_empty() {
        return Ok(false);
    }
    let range = format!("{base}..{branch}");
    let mut since = vec![
        "rev-list",
        "--first-parent",
        "--max-count=200",
        &range,
        "--",
    ];
    since.extend(files.iter().take(200).map(String::as_str));
    for commit in try_git(cwd, &since)?.lines() {
        if carried(cwd, sha, commit)? {
            return Ok(true);
        }
    }
    Ok(false)
}
/// The tree that the merge of two commits gives, and whether nothing is left to
/// settle in it. Conflicts keep their marks in its files.
fn merged(cwd: &Path, one: &str, other: &str) -> Result<(String, bool)> {
    let args = ["merge-tree", "--write-tree", one, other];
    let out = capture(command(cwd).args(args), LIMIT, 8 * 1024 * 1024)?;
    // It prints that tree first, and nothing on any other failure.
    let tree = out.out.lines().next().filter(|line| sha(line).is_ok());
    Ok((tree.unwrap_or_default().to_owned(), out.ok))
}
/// One commit that holds all of these, for a ticket built on others that have
/// not landed: what it changes is told from there. None when they do not merge
/// by themselves.
pub(crate) fn stacked(dir: &Path, all: &[&str]) -> Result<Option<String>> {
    let mut base = String::new();
    for one in all.iter().filter(|one| !one.is_empty()) {
        if base.is_empty() || ancestor(dir, &base, one)? {
            base = (*one).to_owned();
            continue;
        }
        if ancestor(dir, one, &base)? {
            continue;
        }
        let (tree, settled) = merged(dir, &base, one)?;
        if !settled || tree.is_empty() {
            return Ok(None);
        }
        let note = format!("Merge commit '{one}'");
        base = dated(dir, &tree, &[&base, one], &note, one)?
    }
    Ok(Some(base).filter(|base| !base.is_empty()))
}
/// The commits that go out for tickets built on each other, one for each and on
/// top of this one: each holds what the base would have with its ticket and
/// those under it. One that does not merge there alone goes out with the next.
pub(crate) fn piled(dir: &Path, base: &str, all: &[(&str, &str)]) -> Result<String> {
    let held = |commit: &str| git(dir, &["rev-parse", &format!("{commit}:")]);
    let mut top = base.to_owned();
    for (commit, subject) in all {
        let Some(whole) = stacked(dir, &[commit, base])? else {
            continue;
        };
        let tree = held(&whole)?;
        if tree != held(&top)? {
            top = dated(dir, &tree, &[&top], subject, commit)?
        }
    }
    Ok(top)
}
/// What brings the work done since `base` onto another commit, once it is merged
/// there: it has what that commit has, and nothing else. A ticket under this work
/// may have landed in another form, or its change may not be wanted any more.
fn onto(dir: &Path, base: &str, other: &str) -> Result<String> {
    if ancestor(dir, base, other)? {
        return Ok(other.to_owned());
    }
    let tree = git(dir, &["rev-parse", &format!("{other}:")])?;
    let note = format!("Merge commit '{other}'");
    dated(dir, &tree, &[base, other], &note, other)
}
/// What a ticket is built on while that has not landed: the commit of the
/// nearest of those tickets, which has the work of the others, then all of them,
/// that one first.
#[derive(Clone, Default, Debug, PartialEq)]
pub(crate) struct Under {
    pub sha: String,
    pub ids: Vec<String>,
    /// Those that were withdrawn since, or landed in another form: what they
    /// changed is not to land as this work has it.
    pub gone: Vec<String>,
}
impl Under {
    /// As its worktree has it.
    pub fn of(w: &V) -> Self {
        let on = &w["on"];
        Self {
            sha: on.s("sha").into(),
            ids: strings(&on["ids"]),
            gone: vec![],
        }
    }
}
/// The commit of the project itself that the work of a ticket goes by. What it
/// is built on, when that has not landed, comes on top: no full check has passed
/// on it.
pub(crate) fn ground(w: &V) -> &str {
    w["on"]["ground"].as_str().unwrap_or(w.s("base"))
}
/// Where the work that a session has handed in stands: on its commit, or on the
/// merge of a base that came in by itself since.
pub(crate) fn handed(w: &V) -> &str {
    let handed = &w["handed"];
    handed["at"].as_str().unwrap_or(handed.s("sha"))
}
/// Whether it still is as it was handed in.
pub(crate) fn stands(w: &V) -> Result<bool> {
    holds(w, handed(w))
}
/// Whether a worktree has what this commit has, and nothing else.
pub(crate) fn holds(w: &V, commit: &str) -> Result<bool> {
    let path = tree(w);
    Ok(!commit.is_empty() && !dirty(path)? && at(path, "HEAD")? == commit)
}
/// Whether two commits change the same lines, so that nobody can merge them
/// without a decision.
pub(crate) fn clash(cwd: &Path, one: &str, other: &str) -> Result<bool> {
    let (tree, settled) = merged(cwd, one, other)?;
    Ok(!settled && !tree.is_empty())
}
/// What Git leaves next to the index of a folder while a merge, a rebase or the
/// like waits for its conflicts there.
const WAITS: [&str; 5] = [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
];
/// Whether a merge, a rebase or the like waits for its conflicts in a folder.
pub(crate) fn midway(cwd: &Path) -> Result<bool> {
    let dir = PathBuf::from(git(cwd, &["rev-parse", "--absolute-git-dir"])?);
    Ok(WAITS.iter().any(|name| dir.join(name).exists()))
}
/// What a folder holds and a worktree that starts at `head` does not: how many
/// commits, on which branch, and the files changed since.
pub(crate) fn missing(cwd: &Path, head: &str) -> Result<(String, String, Vec<String>)> {
    let (mut count, mut branch) = (String::new(), String::new());
    if !carried(cwd, "HEAD", head)? {
        count = git(cwd, &["rev-list", "--count", &format!("{head}..HEAD")])?;
        branch = git(cwd, &["branch", "--show-current"])?
    }
    let files = touched(cwd)?.into_iter().map(|(_, file, _)| file);
    // The settings of Claude Code go in no commit.
    let files = files.filter(|file| !file.starts_with(".claude/")).collect();
    Ok((count, branch, files))
}
/// What Git sees changed in a folder: the line it prints, the file, and what
/// tells one write from the next without reading it.
pub(crate) fn touched(cwd: &Path) -> Result<Vec<(String, String, String)>> {
    let args = [
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
    ];
    let mut all = vec![];
    for entry in git(cwd, &args)?.split('\0').filter(|s| !s.is_empty()) {
        let file = entry.get(3..).unwrap_or_default();
        let at = cwd.join(file).symlink_metadata().ok().and_then(|info| {
            let age = info.modified().ok()?.duration_since(std::time::UNIX_EPOCH);
            Some((info.len(), age.ok()?))
        });
        all.push((entry.to_owned(), file.to_owned(), format!("{at:?}")))
    }
    Ok(all)
}
/// What a worktree holds at this moment, without reading its files. Any later
/// write gives another answer, even one that puts the same text back.
pub(crate) fn mark(cwd: &Path) -> Result<String> {
    let mut seen = at(cwd, "HEAD")?;
    for (entry, _, at) in touched(cwd)? {
        seen.push_str(&format!("\n{entry} {at}"))
    }
    Ok(digest(seen))
}
/// Whether something is left to commit. A merge settled with what the branch
/// already had changes no file, and still has to be recorded.
pub(crate) fn dirty(cwd: &Path) -> Result<bool> {
    let changed = !git(
        cwd,
        &[
            "status",
            "--porcelain=v1",
            "--untracked-files=all",
            "--ignore-submodules=none",
        ],
    )?
    .is_empty();
    Ok(changed || !rev(cwd, "MERGE_HEAD")?.is_empty())
}
pub(crate) fn secret_file(file: &str) -> bool {
    let lower = file.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or_default();
    (name.starts_with(".env.")&&!matches!(name,".env.example"|".env.sample"))||
    re!(r"(^|/)(\.env$|\.npmrc$|\.netrc$|\.ssh/|\.aws/|\.gnupg/|\.dev\.vars|credentials?\.json$|id_(rsa|ed25519)|[^/]+\.(key|pem|pfx|p12)$)").is_match(&lower)
}
pub(crate) fn paths(raw: &str) -> Vec<String> {
    raw.split('\0')
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect()
}
pub(crate) fn changes(cwd: &Path, base: &str) -> Result<Vec<String>> {
    Ok(paths(&git(
        cwd,
        &[
            "diff",
            "--no-renames",
            "--name-only",
            "-z",
            base,
            "HEAD",
            "--",
        ],
    )?))
}
fn exposed(r: &V, file: &str) -> bool {
    high_risk(file) || in_scope(file, &r["sensitive"])
}
pub(crate) fn sensitive(r: &V, files: &[String]) -> bool {
    files.iter().any(|f| exposed(r, f))
}
/// What a change does to the sensitive files: their names, modes and content
/// on both sides. Empty when it touches none.
pub(crate) fn sensitive_part(cwd: &Path, base: &str, r: &V) -> Result<String> {
    let mut files = changes(cwd, base)?;
    files.retain(|f| exposed(r, f));
    if files.is_empty() {
        return Ok(String::new());
    }
    let mut args = vec![
        "diff",
        "--no-renames",
        "--raw",
        "--no-abbrev",
        "-z",
        base,
        "HEAD",
        "--",
    ];
    args.extend(files.iter().map(String::as_str));
    Ok(digest(git(cwd, &args)?))
}
/// What a commit adds and removes since its base, with the lines around it and
/// wherever they now stand in their files. A merge that settles by itself
/// leaves it as it was.
pub(crate) fn change(cwd: &Path, base: &str, commit: &str) -> Result<String> {
    let args = [
        "diff",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
        "--binary",
        base,
        commit,
        "--",
    ];
    let mut kept = String::new();
    for line in git(cwd, &args)?.lines() {
        if line.starts_with("index ") {
            continue;
        }
        kept.push_str(if line.starts_with("@@ ") { "@@" } else { line });
        kept.push('\n')
    }
    Ok(digest(kept))
}
pub(crate) fn is_test(path: &str, r: &V) -> bool {
    in_scope(path, &r["tests"])
        || re!(r"(^|/)(__tests__|tests?|spec)/|[._-](test|spec)\.[^/]+$|(^|/)test_[^/]+\.py$")
            .is_match(path)
}
/// What tests read rather than what runs them: texts, tables, pages, pictures,
/// recorded results.
const READ: &str = " md mdx markdown rst adoc txt log csv tsv json json5 jsonl ndjson yml yaml toml ini env xml \
    html htm css scss sass less svg graphql proto sql sqlite sqlite3 db bin dat har diff patch lock map \
    snap ambr golden expected out png jpg jpeg gif webp avif ico bmp pdf mp3 mp4 wav ogg webm woff woff2 \
    ttf otf zip gz tgz tar pem crt key ";
/// Whether a check can be given this file as a test to run. What lies beside
/// the tests for them to read is protected like them, but would only fail. A
/// test left out by mistake still runs with the whole suite.
pub(crate) fn runs_as_test(path: &str, r: &V) -> bool {
    let kind = Path::new(path).extension().unwrap_or_default();
    let kind = kind.to_string_lossy().to_lowercase();
    // Some runners take queries, pages or settings: a name or the project says so.
    let mut told = r["tests"].strings();
    told.retain(|p| p.rsplit_once('.').is_some_and(|(_, k)| k == kind));
    let named =
        re!(r"[._-](test|spec)\.(sql|html?)$").is_match(path) || in_scope(path, &json!(told));
    is_test(path, r)
        && (named || !READ.contains(&format!(" {kind} ")))
        && !re!(r"(^|/)(fixtures?|__fixtures__|__snapshots__|test[-_]?data)/|(^|/)(\.[^/]*|conftest\.py|__init__\.py)$")
            .is_match(path)
}
use std::collections::BTreeSet;

pub(crate) fn instruction_paths(scope: &V, tracked: Option<&BTreeSet<String>>) -> Vec<String> {
    let mut dirs = vec![""];
    for spec in scope.strings() {
        let name = strip_line(spec).trim_end_matches('/');
        let file = Path::new(name);
        let mut dir = if tracked.is_some_and(|s| !s.contains(name)) {
            Some(file)
        } else {
            file.parent()
        };
        while let Some(p) = dir {
            let d = p.to_str().unwrap_or("");
            if !dirs.contains(&d) {
                dirs.push(d)
            }
            dir = p.parent()
        }
    }
    dirs.sort_by_key(|s| s.len());
    dirs.into_iter()
        .flat_map(|d| {
            ["AGENTS.md", "CLAUDE.md"].map(|name| Path::new(d).join(name).display().to_string())
        })
        .collect()
}
pub(crate) fn work_path(c: &State, id: &str) -> Result<PathBuf> {
    Ok(c.root.join("jobs").join(ticket_id(id)?).join("work.json"))
}
pub(crate) fn save(c: &State, w: &V) -> Result<()> {
    write_kept(work_path(c, w.s("id"))?, w)
}
pub(crate) fn read(c: &State, id: &str) -> Result<V> {
    read_json(work_path(c, id)?, V::Null)
}
pub(crate) fn tree(w: &V) -> &Path {
    Path::new(w.s("path"))
}
pub(crate) fn source(w: &V) -> &Path {
    Path::new(w.s("repo"))
}
pub(crate) fn checked(c: &State, t: &V) -> Result<V> {
    let w = read(c, t.s("id"))?;
    check!(
        w["id"] == t["id"]
            && w["project"] == t["project"]
            && source(&w) == c.project_path(t.s("project"))?,
        409,
        "Local work not found on this machine."
    );
    verify(c, &w)?;
    Ok(w)
}
/// Another name for the worktree of the ticket this message starts, known
/// before the ticket is: the first reads can leave together with the draft.
/// It belongs to one ticket for good, so no later edit can land in another.
/// `turn` keeps the name told with an earlier message that it adds to.
pub(crate) fn alias(c: &State, turn: &V) -> PathBuf {
    let key = turn["tree"].as_str().unwrap_or(turn.s("nonce"));
    let name = format!(".{}", cut(&key_for(key), 8));
    c.root.join("trees").join(name)
}
/// Whether the worktree has it now: of the tickets that one message starts, only
/// the first does.
pub(crate) fn name(c: &State, turn: &V, w: &V) -> Result<bool> {
    let link = alias(c, turn);
    forget_names(c)?;
    if !link.is_symlink() {
        std::os::unix::fs::symlink(tree(w), &link)?
    }
    Ok(fs::read_link(&link)? == tree(w))
}
/// Forgets the names of the worktrees that are gone.
pub(crate) fn forget_names(c: &State) -> Result<()> {
    for name in files(c.root.join("trees"))? {
        if name.is_symlink() && !name.exists() {
            fs::remove_file(name)?
        }
    }
    Ok(())
}
/// What this device keeps for the tickets of each project, one folder each.
fn folders(c: &State) -> Result<Vec<PathBuf>> {
    let mut all = vec![];
    for project in files(c.root.join("trees"))? {
        if !project.is_symlink() && project.is_dir() {
            all.extend(files(&project)?)
        }
    }
    Ok(all)
}
/// The worktrees of tickets on this device, with what it knows of each.
pub(crate) fn worktrees(c: &State) -> Result<Vec<(String, V)>> {
    let mut all = vec![];
    for path in folders(c)? {
        let name = path.file_name().and_then(|n| n.to_str());
        let Ok(id) = ticket_id(name.unwrap_or_default()) else {
            continue;
        };
        let w = read(c, &id).unwrap_or_default();
        if tree(&w) == path && !path.is_symlink() {
            all.push((id, w))
        }
    }
    Ok(all)
}
/// How many delivered tickets of this device only have their branch left.
pub(crate) fn dismissed(c: &State) -> Result<usize> {
    let all = files(c.root.join("jobs"))?;
    let gone = |job: &PathBuf| {
        let w = read_json(job.join("work.json"), V::Null).unwrap_or_default();
        w.has("tidied") && !tree(&w).exists()
    };
    Ok(all.iter().filter(|job| gone(job)).count())
}
/// How the folder of a worktree that goes begins its name, before its ticket.
const ASIDE: &str = ".gone-";
/// The folders of former worktrees that are not deleted yet, each with its ticket.
/// First the one that may get its place back: Git forgets a place that is free.
pub(crate) fn aside(c: &State) -> Result<Vec<(String, PathBuf)>> {
    let ticket = |path: &PathBuf| {
        let name = path.file_name()?.to_str()?.strip_prefix(ASIDE)?;
        ticket_id(name.rsplit_once('-')?.0).ok()
    };
    let mut all = folders(c)?
        .into_iter()
        .filter_map(|path| Some((ticket(&path)?, path)))
        .collect::<Vec<_>>();
    all.sort_by_key(|(_, path)| !path.join(".git").exists());
    Ok(all)
}
const LOST: &str = "its clone is no longer where it was";
const NESTED: &str = "it has submodules";
pub(crate) const BUSY: &str = "a program works there";
/// What the worktree of a ticket that is over has and its branch does not, or
/// what else keeps it there.
pub(crate) fn unsaved(w: &V) -> Result<Option<&'static str>> {
    let path = tree(w);
    // Linked again by hand to a clone that has moved, it is not where its record
    // says.
    if astray(path) || !source(w).exists() {
        return Ok(Some(LOST));
    }
    let Some(dir) = kept(path).filter(|_| sound(w).unwrap_or(false)) else {
        return Ok(Some("it is no longer a whole worktree"));
    };
    let own = remains(w, &dir, path)?;
    Ok(if own.is_some() {
        own
    } else if nests(w)? {
        Some("another worktree is inside it")
    } else if dir.join("locked").exists() {
        Some("it is locked with Git")
    } else if dir.join("modules").exists() {
        Some(NESTED)
    } else if shown(w)? {
        Some("it shows the last delivery, which the project folder does not have yet")
    } else {
        None
    })
}
/// Whether a conversation still goes there to read the last delivery, as
/// `holder` tells it.
fn shown(w: &V) -> Result<bool> {
    let dir = source(w);
    let last = rev(dir, &integration(w.s("project"))?)?;
    Ok(!last.is_empty() && last == at(tree(w), "HEAD")? && !carried(dir, &last, "HEAD")?)
}
/// Whether another worktree of the same clone is inside this one, as those of
/// subagents are.
fn nests(w: &V) -> Result<bool> {
    let here = tree(w).canonicalize()?;
    let list = git(source(w), &["worktree", "list", "--porcelain"])?;
    let mut all = list.lines().filter_map(|l| l.strip_prefix("worktree "));
    Ok(all.any(|at| {
        let at = Path::new(at);
        at != here && at.starts_with(&here) && at.exists()
    }))
}
/// What a worktree has and its branch does not, or could not give back, wherever
/// its folder is now. Git is told where it keeps what it has of it: some releases
/// would write the new place there. It only says aside what it could not read, and
/// takes it for unchanged. What it says each time is about its settings.
fn remains(w: &V, own: &Path, folder: &Path) -> Result<Option<&'static str>> {
    let places = [
        format!("--git-dir={}", own.display()),
        format!("--work-tree={}", folder.display()),
    ];
    let look = |args: &[&str]| -> Result<Output> {
        let mut cmd = command(source(w));
        // A partial clone would ask for what it lacks, one file at a time.
        cmd.env("GIT_NO_LAZY_FETCH", "1").env("GIT_ADVICE", "0");
        // Two names may only differ by their case. What Git has noted of the files
        // that it does not follow is worth nothing in another place, as it says.
        cmd.args(["-c", "core.ignoreCase=false"])
            .args(["-c", "core.untrackedCache=false"])
            .args(&places);
        capture(cmd.args(args), LIMIT, 64 * 1024 * 1024)
    };
    let on = look(&["branch", "--show-current"])?;
    let whole = |out: &Output| {
        let known = |line: &str| on.err.lines().any(|other| other == line);
        out.ok && !out.truncated && out.err.lines().all(known)
    };
    let mut marks = WAITS.iter().chain(&["sequencer"]);
    if on.out.trim_end() != w.s("branch") || marks.any(|name| own.join(name).exists()) {
        return Ok(Some("it is no longer on its branch"));
    }
    let changed = look(&[
        "status",
        "--porcelain=v1",
        "--untracked-files=all",
        "--ignore-submodules=none",
    ])?;
    if !changed.out.is_empty() {
        return Ok(Some("it holds changes that no commit has"));
    }
    let index = look(&["ls-files", "-v", "--stage", "-z"])?;
    if !whole(&changed) || !whole(&index) {
        return Ok(Some("Git cannot read all of its files"));
    }
    for entry in index.out.split('\0') {
        let Some((what, name)) = entry.split_once('\t') else {
            continue;
        };
        // A repository inside has files and commits of its own, once it is there.
        if what.contains(" 160000 ") && !vacant(&folder.join(name)) {
            return Ok(Some(NESTED));
        }
        // What a sparse checkout leaves out is not there.
        let there = || name.contains('\u{FFFD}') || folder.join(name).symlink_metadata().is_ok();
        if !what.starts_with('H') && (!what.starts_with('S') || there()) {
            return Ok(Some("Git was told not to look at some of its files"));
        }
    }
    // A power cut may have emptied what a commit has: it is whole here only. Git
    // says so aside as it looks for the size of each file, and not of one that it
    // does not have at all.
    let last = look(&["ls-tree", "-r", "-t", "-l", "HEAD"])?;
    let here = whole(&last) && readable(source(w), &format!("refs/heads/{}", w.s("branch")))?;
    Ok((!here).then_some("Git cannot read all of its last commit"))
}
/// Whether nothing is there, as where nobody has fetched a submodule.
fn vacant(folder: &Path) -> bool {
    match fs::read_dir(folder) {
        Ok(mut all) => all.next().is_none(),
        Err(e) => e.kind() == std::io::ErrorKind::NotFound,
    }
}
/// The link of a worktree that is taken away, once it has nothing of its own. Under
/// this name, its folder is nobody's.
const SEEN: &str = ".git.gone";
/// Takes the worktree of a ticket that is over out of its place, and has Git
/// forget it. Its branch stays. Nobody comes across it any more when it is looked
/// at once more: what was done there since the first look, or who came, gives it
/// its place back. What this returns is only left to delete.
pub(crate) fn dismiss(c: &State, w: &mut V, busy: impl Fn(&Path) -> bool) -> Result<PathBuf> {
    let path = tree(w).to_owned();
    let own = kept(&path).context("Unexpected worktree")?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let folder = path.with_file_name(format!("{ASIDE}{name}-{}", now()));
    let (link, seen) = (folder.join(".git"), folder.join(SEEN));
    w["tidied"] = json!({"at":now(),"sha":at(&path, "HEAD")?});
    // A full disk may refuse this for now. What follows gives it room.
    let _ = save(c, w);
    let goes = || -> Result<()> {
        fs::rename(&path, &folder)?;
        check!(!busy(&folder), 409, BUSY);
        if let Some(why) = remains(w, &own, &folder)? {
            return Err(fault(409, why));
        }
        fs::rename(&link, &seen)?;
        // With nothing left there, Git only takes it off its list, unless someone
        // has locked it.
        git(source(w), &["worktree", "remove", &path.to_string_lossy()]).map(drop)
    };
    if let Err(e) = goes() {
        if seen.exists() {
            fs::rename(&seen, &link)?
        }
        if folder.exists() {
            fs::rename(&folder, &path)?
        }
        w.without(&["tidied"]);
        save(c, w)?;
        return Err(e);
    }
    Ok(folder)
}
/// Gives its place back to a worktree that was taken aside, if what did so was
/// cut short before the end of its look. False when it is only left to delete, or
/// when something else had Git forget it: it still has its link then.
pub(crate) fn restore(c: &State, id: &str, folder: &Path) -> Result<bool> {
    let mut w = read(c, id)?;
    let path = tree(&w).to_owned();
    let Some(own) = kept(folder) else {
        // Git may not have had the time to forget it.
        if w.is_object() && !path.exists() {
            let _ = git(source(&w), &["worktree", "remove", &path.to_string_lossy()]);
        }
        return Ok(false);
    };
    // Its clone may have moved since, with what it keeps of it.
    let clone = source(&w);
    let here = if repo(clone).is_ok_and(|top| top.as_deref() == Some(clone)) {
        inside(clone, "worktrees")?.join(own.file_name().unwrap_or_default())
    } else {
        own.clone()
    };
    // Git deletes these one after the other as it forgets a worktree.
    let known = |own: &Path| {
        let mut all = ["HEAD", "commondir", "index"].iter();
        all.all(|name| own.join(name).exists())
    };
    if !known(&own) && !known(&here) {
        // Its clone is two folders above, and may be on a disk that is away.
        let there = |own: &Path| own.ancestors().nth(2).is_some_and(Path::exists);
        check!(there(&own) || there(&here), 409, LOST);
        return Ok(false);
    }
    check!(w.is_object() && !path.exists(), 409, "Unexpected worktree");
    fs::rename(folder, &path)?;
    if !known(&own) {
        git(source(&w), &["worktree", "repair", &path.to_string_lossy()])?;
    }
    w.without(&["tidied"]);
    save(c, &w)?;
    Ok(true)
}
/// Takes what is in the place of a worktree out of it, next to what is known of
/// its ticket.
fn put_by(path: &Path, record: &Path) -> Result<()> {
    if path.exists() && fs::remove_dir(path).is_err() {
        let aside = record.with_file_name(format!("tree-{}", now()));
        fs::rename(path, &aside)?;
        // A commit made there would go to the branch of the next one.
        let _ = fs::remove_file(aside.join(".git"));
    }
    Ok(())
}
/// Makes again, from its branch, the worktree of a delivered ticket that has gone
/// since: a person asks something about the work.
pub(crate) fn again(c: &State, t: &V) -> Result<()> {
    let mut w = read(c, t.s("id"))?;
    if !w.has("tidied") || sound(&w)? {
        return Ok(());
    }
    // A program may have written there since, or this may have been cut short.
    put_by(tree(&w), &work_path(c, t.s("id"))?)?;
    for (id, folder) in aside(c)? {
        if t["id"] == id && restore(c, &id, &folder)? {
            return Ok(());
        }
    }
    let (dir, here) = (source(&w), tree(&w).to_string_lossy());
    try_git(dir, &["worktree", "remove", "--force", "--force", &here])?;
    let branch = w.s("branch");
    // Someone may have deleted its branch since. Its commit is there for a while.
    if rev(dir, &format!("refs/heads/{branch}"))?.is_empty() {
        git(dir, &["branch", branch, w["tidied"].s("sha")])?;
    }
    add_worktree(dir, &[&here, branch])?;
    // What was installed there has gone with it.
    w.without(&["tidied", "prepared"]);
    save(c, &w)
}
/// The worktree of a delivered ticket that holds a commit and nothing else, the
/// one a shell is in before any other. They stay there once the work is
/// delivered. One that has no commit of its own belongs to a ticket under way.
pub(crate) fn holder(
    c: &State,
    repo: &Path,
    commit: &str,
    shell: &Path,
) -> Result<Option<PathBuf>> {
    let trees = c.root.join("trees");
    let list = git(repo, &["worktree", "list", "--porcelain"])?;
    let mut found = vec![];
    for entry in list.split("\n\n") {
        let field = |name| entry.lines().find_map(|line| line.strip_prefix(name));
        let path = Path::new(field("worktree ").unwrap_or_default());
        if field("HEAD ") == Some(commit) && path.starts_with(&trees) && path.exists() {
            found.push(path)
        }
    }
    found.sort_by_key(|path| !shell.starts_with(path));
    for path in found.into_iter().take(3) {
        let id = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default();
        let w = read(c, id)?;
        if tree(&w) == path && w["base"] != commit && !dirty(path)? {
            return Ok(Some(path.to_owned()));
        }
    }
    Ok(None)
}
/// Where the worktree of a ticket goes.
fn place(c: &State, project: &str, id: &str) -> Result<PathBuf> {
    let trees = c.root.join("trees");
    Ok(trees.join(slug(project)?).join(ticket_id(id)?))
}
/// The commit of a branch as it is written there, be it one that Git cannot read.
fn written(dir: &Path, head: &str) -> Result<String> {
    try_git(dir, &["rev-parse", "--verify", head])
}
/// Where Git keeps one of its own files: nowhere when it cannot find them.
pub(crate) fn inside(cwd: &Path, name: &str) -> Result<PathBuf> {
    let args = ["rev-parse", "--path-format=absolute", "--git-path", name];
    Ok(try_git(cwd, &args)?.into())
}
/// Where a worktree says that its clone keeps what it has of it.
pub(crate) fn kept(path: &Path) -> Option<PathBuf> {
    let link = fs::read_to_string(path.join(".git")).ok()?;
    let link = Path::new(link.strip_prefix("gitdir: ")?.trim_end());
    // Git may have written the way there from the worktree. That folder may be
    // gone: only the text of its path is left to follow.
    let mut all = PathBuf::new();
    for part in path.canonicalize().ok()?.join(link).components() {
        if part == std::path::Component::ParentDir {
            all.pop();
        } else {
            all.push(part)
        }
    }
    Some(all)
}
/// Whether the clone that a worktree was made from is no longer there: it has
/// moved, or the project was cloned again in its place.
fn astray(path: &Path) -> bool {
    kept(path).is_some_and(|dir| !dir.exists())
}
/// Whether the work of a ticket is in a worktree that has lost its clone: nothing
/// of it can be committed any more.
pub(crate) fn stranded(c: &State, t: &V) -> Result<bool> {
    Ok(astray(&place(c, t.s("project"), t.s("id"))?))
}
/// Whether the worktree of a ticket is there, with the link that Git finds it by.
/// Its record is only written once all of its files are.
fn whole(path: &Path) -> bool {
    let link = path.join(".git");
    link.exists() && !emptied(&link)
}
/// Makes again the worktree of a ticket that stopped, when it is gone, a power
/// cut emptied it or its making never ended. What its branch holds is taken up
/// from there, and the rest is set aside. Without any commit, the next start
/// makes another one. Says which, for the person to read.
pub(crate) fn remake(c: &State, t: &V) -> Result<Option<&'static str>> {
    let (project, id) = (t.s("project"), t.s("id"));
    let (path, record) = (place(c, project, id)?, work_path(c, id)?);
    let mut w = read(c, id)?;
    // Its clone may have what it did: a person gives the ticket back first.
    let (given, lost) = (t["state"] == "open", astray(&path));
    if w.is_object() && lost && !given {
        return Ok(None);
    }
    if w.is_object() && !lost && whole(&path) {
        return if sound(&w)? {
            Ok(None)
        } else {
            mend(&path, &w)
        };
    }
    let (dir, at) = (c.project_path(project)?, path.to_string_lossy());
    // Its commits are in the clone it was made from, as long as there is one.
    if w.is_object() && source(&w) != dir {
        if !(lost && given) {
            return Ok(None);
        }
        w["repo"] = json!(dir)
    }
    let branch = format!("relais/{project}/{id}");
    let head = format!("refs/heads/{branch}");
    let tip = written(&dir, &head)?;
    // A person looks first at commits that Git cannot read, or that no record
    // tells from what someone else left there.
    let known = if w.is_object() {
        !rev(&dir, &tip)?.is_empty()
    } else {
        let list = ["for-each-ref", "--count=2", "--contains", &tip];
        try_git(&dir, &list)?.lines().count() > 1
    };
    if !tip.is_empty() && !known {
        return Ok(None);
    }
    let begun = path.exists() || w.is_object();
    put_by(&path, &record)?;
    // Git may have kept it on its list, locked when its making was cut short,
    // and does not replace a branch that it cannot read.
    try_git(&dir, &["worktree", "remove", "--force", "--force", &at])?;
    let name = inside(&dir, &head)?;
    if emptied(&name) {
        fs::remove_file(name)?
    }
    if !w.is_object() || tip.is_empty() {
        crate::ipc::forget(&record);
        return Ok(begun.then_some("Its files were lost: work begins again in another worktree."));
    }
    add_worktree(&dir, &[&at, &branch])?;
    // A merge that was open there is gone too.
    w.without(&["conflicts"]);
    renounce(c, &mut w)?;
    Ok(Some(
        "Its files were lost: worktree made again from its last commit.",
    ))
}
/// Whether Git can tell what the work of a ticket goes on from, and what has
/// changed in it since.
pub(crate) fn sound(w: &V) -> Result<bool> {
    let path = tree(w);
    let Some(dir) = kept(path).filter(|_| whole(path)) else {
        return Ok(false);
    };
    // Git only says later that it lost these: as it forgets old worktrees, and as
    // someone who went elsewhere comes back.
    let branch = dir.join("../../refs/heads").join(w.s("branch"));
    if emptied(&dir.join("gitdir")) || emptied(&branch) {
        return Ok(false);
    }
    let index = inside(path, "index")?;
    let last = ["rev-parse", "--verify", "HEAD^{tree}"];
    Ok(index.exists() && !emptied(&index) && !try_git(path, &last)?.is_empty())
}
/// Whether Git can read a commit and all that it holds.
fn readable(cwd: &Path, commit: &str) -> Result<bool> {
    let mut all = vec!["rev-list", "--objects", "--no-walk", "--quiet"];
    all.extend(["--missing=allow-promisor", commit]);
    // It says nothing there of a commit that it does not have.
    Ok(!rev(cwd, commit)?.is_empty() && git(cwd, &all).is_ok())
}
/// The first of these commits that Git can read.
fn last<'a>(cwd: &Path, commits: &'a [String]) -> Result<Option<&'a str>> {
    for commit in commits {
        if readable(cwd, commit)? {
            return Ok(Some(commit));
        }
    }
    Ok(None)
}
/// The commits that a log of Git names, the last one first. A power cut may have
/// taken its end.
fn noted(log: &Path) -> Vec<String> {
    let text = fs::read(log).unwrap_or_default();
    let text = String::from_utf8_lossy(&text);
    let named = text.lines().rev().filter_map(|line| line.split(' ').nth(1));
    let named = named.filter(|commit| sha(commit).is_ok());
    named.map(str::to_owned).collect()
}
/// Whether the last place that a worktree was put on, as Git notes them in this
/// log, is another one than the branch of its ticket.
fn elsewhere(log: &Path, branch: &str) -> bool {
    let text = fs::read(log).unwrap_or_default();
    let text = String::from_utf8_lossy(&text);
    let last = text.lines().rev().find_map(|line| {
        let (how, place) = line.split_once('\t')?.1.split_once(": ")?;
        // A rebase that has ended, or that was given up.
        let back = how.ends_with("(finish)") || how.ends_with("(abort)");
        let moved = back && place.starts_with("returning to ")
            || how == "checkout" && place.starts_with("moving from ");
        moved.then(|| place.rsplit(" to ").next())?
    });
    last.is_some_and(|place| place.trim_start_matches("refs/heads/") != branch)
}
/// Gives Git back what a power cut took of the worktree of a ticket: what it is
/// found by, its index, and its branch, which goes back to its last commit that
/// Git can read. What came after it is still in the files.
pub(crate) fn mend(path: &Path, w: &V) -> Result<Option<&'static str>> {
    const TAKEN: &str = "Git could no longer read its branch: taken back to its last whole commit, with the files as they were.";
    const MOVED: &str = "Git could no longer read the commit that the worktree was on: taken back to the one before, with the files as they were.";
    // One whose clone has gone is for a person to link again.
    let Some(dir) = kept(path).filter(|dir| whole(path) && dir.exists()) else {
        return Ok(None);
    };
    // These two never change.
    let link = path.join(".git").display().to_string();
    for (name, text) in [("commondir", "../.."), ("gitdir", link.as_str())] {
        let file = dir.join(name);
        if emptied(&file) {
            fs::write(file, format!("{text}\n"))?
        }
    }
    let head = format!("refs/heads/{}", w.s("branch"));
    let (here, log) = (dir.join("HEAD"), dir.join("logs/HEAD"));
    let ours = format!("ref: {head}");
    // Git notes there each commit of the branch, and each one that this worktree
    // was on.
    let mut named = noted(&dir.join("../../logs").join(&head));
    let beside = noted(&log);
    let open = ["rebase-merge", "rebase-apply"].map(|name| dir.join(name));
    let open = open.iter().find(|rebase| rebase.exists());
    // Without this one, Git sees no worktree there.
    if emptied(&here) {
        // A commit does not write it. A rebase does, and whoever goes elsewhere:
        // it is for them to come back.
        let left = if open.is_some() || elsewhere(&log, w.s("branch")) {
            beside.first().or(named.first())
        } else {
            Some(&ours)
        };
        let Some(left) = left else {
            return Ok(None);
        };
        fs::write(&here, format!("{left}\n"))?
    }
    let at = fs::read_to_string(&here).unwrap_or_default();
    let at = at.trim_end();
    if at != ours && !at.starts_with("ref: refs/") && sha(at).is_err() {
        return Ok(None);
    }
    // Git goes on without an index, and not with an empty one.
    let index = dir.join("index");
    if emptied(&index) {
        fs::remove_file(index)?
    }
    let name = inside(path, &head)?;
    for file in [&here, &name] {
        let _ = fs::remove_file(file.with_extension("lock"));
    }
    purge(path)?;
    rehash(path)?;
    let mut said = None;
    // The commit that a rebase had just made may be lost too. The one before it
    // lets whoever began it go on, or give it up.
    if sha(at).is_ok() && !readable(path, at)? {
        if let Some(commit) = last(path, &beside)? {
            fs::write(&here, format!("{commit}\n"))?;
            said = Some(MOVED)
        }
    }
    // A rebase of it notes where it was, and refuses to end if it is no longer
    // there.
    let its = |rebase: &&PathBuf| {
        let name = fs::read_to_string(rebase.join("head-name"));
        at != ours && name.is_ok_and(|name| name.trim_end() == head)
    };
    let from = open.filter(its).map(|rebase| rebase.join("orig-head"));
    if let Some(Ok(commit)) = from.as_ref().map(fs::read_to_string) {
        if let Ok(commit) = sha(commit.trim_end()) {
            named.insert(0, commit.to_owned())
        }
    }
    // Someone who went elsewhere may have renamed or removed it, and Git may keep
    // its branches in another form, without these logs.
    let there = emptied(&name) || !written(path, &head)?.is_empty();
    if (at == ours || !named.is_empty() && there) && !readable(path, &head)? {
        let mut back = last(path, &named)?;
        // They were on commits there that are not its own.
        if back.is_none() && at == ours {
            back = last(path, &beside)?
        }
        let mut back = back.unwrap_or_default();
        // Relais notes those that it goes by. One that Git also names came before.
        for commit in [handed(w), w["red"].s("sha"), w.s("base")] {
            let older = named.iter().any(|known| known == commit);
            let further = back.is_empty() || !older && ancestor(path, back, commit)?;
            if !commit.is_empty() && further && readable(path, commit)? {
                back = commit
            }
        }
        if back.is_empty() {
            return Ok(None);
        }
        // Git changes no branch that it cannot read.
        if emptied(&name) {
            fs::remove_file(name)?
        }
        git(path, &["update-ref", &head, back])?;
        if let Some(from) = from {
            fs::write(from, format!("{back}\n"))?
        }
        said = Some(TAKEN)
    }
    let done = before(path).and_then(|tree| reindex(path, &tree));
    // Git may not read what they went to, which is not for Relais to repair.
    if at == ours {
        done?
    }
    Ok(said)
}
/// What no commit held may be gone: the next session looks at what is there,
/// instead of going on as if it all were, and packages are installed again.
pub(crate) fn renounce(c: &State, w: &mut V) -> Result<()> {
    w.without(&["session", "lastRequest", "prepared", "tidied"]);
    if !w["handed"].has("sha") {
        w.without(&["handed"])
    }
    save(c, w)
}
/// Removes what a power cut emptied in the folders of Git: the objects, which it
/// does not write again while they exist, and the references of its last merge,
/// which keep it from the next one.
fn purge(path: &Path) -> Result<()> {
    let (index, objects) = (inside(path, "index")?, inside(path, "objects")?);
    let heads = ["MERGE_HEAD", "AUTO_MERGE", "ORIG_HEAD"];
    let mut all: Vec<_> = heads.map(|head| index.with_file_name(head)).into();
    for folder in files(&objects)? {
        for object in files(folder).unwrap_or_default() {
            let name = object.strip_prefix(&objects)?.to_string_lossy();
            // One that is being written has another name until it is whole.
            if sha(&name.replace('/', "")).is_ok() {
                all.push(object)
            }
        }
    }
    for file in all.iter().filter(|file| emptied(file)) {
        // Another ticket that was cut may come back at the same time.
        let _ = fs::remove_file(file);
    }
    Ok(())
}
/// What the files of a worktree started from: its last commit, or what the merge of
/// a base gives where one is open. Without what it brings, that base would be
/// undone. Its conflicts have their marks there.
fn before(path: &Path) -> Result<String> {
    let (tree, _) = merged(path, "HEAD", "MERGE_HEAD")?;
    Ok(if tree.is_empty() { "HEAD".into() } else { tree })
}
/// Gives a worktree back the index that it lost, and removes its lock: nobody
/// holds it any more. The files still tell the work under way, but not those that
/// a partial checkout leaves out: Git would take them for removed.
fn reindex(path: &Path, before: &str) -> Result<()> {
    let index = inside(path, "index")?;
    let _ = fs::remove_file(index.with_extension("lock"));
    if emptied(&index) || !index.exists() {
        git(path, &["read-tree", before])?;
        try_git(path, &["sparse-checkout", "reapply"])?;
    }
    Ok(())
}
/// Writes again, from the files that are still there, what the index of a
/// worktree names and Git lost. Git would not: it takes them for known.
fn rehash(path: &Path) -> Result<()> {
    let list = |args: &[&str]| run(path, args, true, 64 * 1024 * 1024);
    let known = list(&[
        "rev-list",
        "--single-worktree",
        "--indexed-objects",
        "--objects",
        "--no-object-names",
        "--missing=print",
    ])?;
    let lost = known.lines().filter_map(|line| line.strip_prefix('?'));
    let lost: BTreeSet<_> = lost.collect();
    if lost.is_empty() {
        return Ok(());
    }
    let index = list(&["ls-files", "--stage", "-z"])?;
    let there = index.split('\0').filter_map(|line| {
        let (entry, name) = line.split_once('\t')?;
        let file = path.join(name).symlink_metadata().ok()?;
        (file.is_file() && lost.contains(entry.split(' ').nth(1)?)).then_some(name)
    });
    for names in there.collect::<Vec<_>>().chunks(500) {
        // Git had their ends of lines as its settings want them, or as they are.
        for how in [&["-w", "--"][..], &["-w", "--no-filters", "--"]] {
            try_git(path, &[&["hash-object"][..], how, names].concat())?;
        }
    }
    Ok(())
}
/// Whether the disk of a folder leaves zeros after a power cut in place of what was
/// being written: ext4 gives a file its new length first.
#[cfg(target_os = "linux")]
pub(crate) fn zeroes(path: &Path) -> bool {
    let Ok(folder) = fs::File::open(path) else {
        return false;
    };
    let folder = std::os::fd::AsRawFd::as_raw_fd(&folder);
    let mut disk: libc::statfs = unsafe { std::mem::zeroed() };
    unsafe { libc::fstatfs(folder, &mut disk) == 0 && disk.f_type == 0xef53 }
}
#[cfg(not(target_os = "linux"))]
pub(crate) fn zeroes(_: &Path) -> bool {
    false
}
/// How much of a file comes before the zeros that end it. Nothing is said of one
/// that has some of its own before.
fn torn(path: &Path) -> io::Result<Option<u64>> {
    use io::{Seek, SeekFrom};
    let (mut text, mut last) = (BufReader::new(fs::File::open(path)?), [1]);
    text.seek(SeekFrom::End(-1))?;
    text.read_exact(&mut last)?;
    if last != [0] {
        return Ok(None);
    }
    text.rewind()?;
    let left = text.skip_until(0)? as u64 - 1;
    let all = text.bytes().all(|byte| byte.is_ok_and(|byte| byte == 0));
    Ok(all.then_some(left))
}
/// Whether what Git has of a file is the whole of one that stops short.
fn held(file: &Path, left: u64, whole: &str) -> Result<bool> {
    let mut text = vec![];
    fs::File::open(file)?.take(left).read_to_end(&mut text)?;
    let text = String::from_utf8_lossy(&text);
    // It may stop in the middle of a letter.
    Ok(whole.starts_with(text.trim_end_matches('\u{fffd}')))
}
/// The object of a file with nothing in it.
const NOTHING: &str = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
/// Names the files that a power cut emptied in a worktree: those it put back as
/// Git has them, and those that only held what is lost. Then those that lost what
/// was being added to them. Some disks leave zeros there.
pub(crate) fn refill(path: &Path, zeroes: bool) -> Result<[Vec<String>; 3]> {
    purge(path)?;
    let start = before(path)?;
    let before = start.as_str();
    reindex(path, before)?;
    rehash(path)?;
    // A diff would stop at an object that is not there. This reads none.
    let list = git(
        path,
        &[
            "status",
            "--porcelain=v2",
            "-z",
            "--no-renames",
            "--untracked-files=all",
        ],
    )?;
    let (mut whole, mut open, mut new) = (Vec::<&str>::new(), vec![], vec![]);
    let mut short = vec![];
    for line in list.split('\0') {
        // The name comes last, after what each kind of line says of it.
        let (names, fields) = match line.as_bytes() {
            [b'1', _, _, b'M', ..] => (&mut whole, 9),
            [b'u', ..] => (&mut open, 11),
            [b'?', ..] => (&mut new, 2),
            _ => continue,
        };
        let name = line.splitn(fields, ' ').last().unwrap_or_default();
        let file = path.join(name);
        let Ok(about) = file.symlink_metadata() else {
            continue;
        };
        let left = match about.len() {
            _ if !about.is_file() => continue,
            // Empty for Git as well, only its mode has changed.
            0 if fields == 9 && line.split(' ').nth(7) == Some(NOTHING) => continue,
            0 => 0,
            _ if !zeroes => continue,
            _ => match torn(&file) {
                Ok(Some(left)) => left,
                _ => continue,
            },
        };
        let known = fields > 2;
        let mut had = String::new();
        if known && left > 0 {
            let args = ["cat-file", "--filters", &format!(":0:{name}")];
            had = try_git(path, &args).unwrap_or_default();
            // It had some of its own there.
            if had.ends_with('\0') {
                continue;
            }
        }
        let lost = left == 0 || known && held(&file, left, &had).unwrap_or(false);
        // Git does not tell whether a file that it does not know was all zeros.
        if about.len() > 0 && (known || !lost) {
            let open = fs::File::options().write(true).open(&file);
            let cut = open.and_then(|file| file.set_len(if lost { 0 } else { left }));
            // Nobody may write in this one: Git makes another.
            if cut.is_err() && lost {
                let _ = fs::remove_file(&file);
            }
        }
        let list = if lost { names } else { &mut short };
        list.push(name)
    }
    let left = |name: &&str| !path.join(name).metadata().is_ok_and(|f| f.len() > 0);
    // What a session had put into Git by itself may be lost too. Conflicts come
    // back with their marks, or as the side that kept the file. None that was
    // settled does, unless its answer is lost.
    for (how, names, most) in [
        ("--no-merge", &whole, 500),
        (before, &whole, 1),
        ("--merge", &open, 1),
        ("--ours", &open, 1),
        ("--theirs", &open, 1),
    ] {
        let names: Vec<_> = names.iter().copied().filter(left).collect();
        for part in names.chunks(most) {
            try_git(path, &[&["checkout", how, "--"][..], part].concat())?;
        }
    }
    let (gone, back): (Vec<_>, Vec<_>) = whole.into_iter().chain(open).partition(left);
    let owned =
        |names: Vec<&str>| -> Vec<String> { names.into_iter().map(str::to_owned).collect() };
    Ok([back, [gone, new].concat(), short].map(owned))
}
fn verify(c: &State, w: &V) -> Result<()> {
    let (project, id) = (w.s("project"), w.s("id"));
    let path = place(c, project, id)?;
    let right = tree(w) == path
        && path.canonicalize().ok().as_ref() == Some(&path)
        && repo(&path)?.as_ref() == Some(&path);
    if !right && astray(&path) {
        let begun = tr(" was begun in a clone that is no longer at ");
        let moved = tr(". If it has moved, run in its new folder: claude-relais init --project ");
        let again = tr(". To begin again without it: claude-relais release ");
        let from = source(w).display();
        return Err(fault(
            409,
            format!("{id}{begun}{from}{moved}{project}{again}{id}"),
        ));
    }
    check!(right, 409, "Unexpected worktree");
    fn common(p: &Path) -> Result<PathBuf> {
        Ok(Path::new(&git(
            p,
            &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        )?)
        .canonicalize()?)
    }
    check!(
        common(&path)? == common(source(w))?
            && git(&path, &["branch", "--show-current"])? == w.s("branch"),
        409,
        "Work branch changed"
    );
    Ok(())
}
pub(crate) fn integration(project: &str) -> Result<String> {
    Ok(format!("relais/{}/integration", slug(project)?))
}
fn bundle_branch(cwd: &Path, project: &str, bundle: &str) -> Result<String> {
    let head = format!("refs/heads/relais/{}/", slug(project)?);
    let id = ticket_id(bundle)?;
    let older = format!("{head}chantier/{id}");
    let branch = format!("{head}bundle/{id}");
    Ok(
        if !rev(cwd, &branch)?.is_empty() || rev(cwd, &older)?.is_empty() {
            branch
        } else {
            older
        },
    )
}
/// Whether the deliveries of a project reach their base on its remote. The work
/// then starts from there: the copy of this machine only moves when someone
/// pulls.
pub(crate) fn follows(r: &V) -> bool {
    r["merge"] != "person" || r["delivery"] != "integration"
}
/// Which copy of its base a ticket goes by, kept with its worktree.
fn way(t: &V, r: &V) -> V {
    let offered = t.b("offered") || t["assignee"] == "*";
    json!({"follow":follows(r),"offered":offered})
}
/// The tip of a branch, as its remote has it when the project follows it. The
/// commits that only this machine has count as long as the remote has nothing
/// they lack, except for a ticket offered to everyone: they are not its own.
pub(crate) fn tip(dir: &Path, name: &str, way: &V) -> Result<String> {
    let own = rev(dir, name)?;
    if let Some(branch) = name
        .strip_prefix("refs/heads/")
        .filter(|b| way.b("follow") && !b.starts_with("relais/"))
    {
        let far = rev(dir, &format!("refs/remotes/origin/{branch}"))?;
        let ahead = || Ok::<_, anyhow::Error>(!own.is_empty() && ancestor(dir, &far, &own)?);
        if !far.is_empty() && (way.b("offered") || !ahead()?) {
            return Ok(far);
        }
    }
    Ok(own)
}
/// Runs a command of Git again, as long as what another one does at the same
/// moment has it refused.
fn insist(dir: &Path, args: &[&str], crossed: impl Fn(&str) -> bool) -> Result<()> {
    for wait in [100, 300, 900] {
        match git(dir, args) {
            Err(e) if crossed(&e.to_string()) => std::thread::sleep(Duration::from_millis(wait)),
            done => return done.map(drop),
        }
    }
    git(dir, args).map(drop)
}
/// Brings a branch of the remote in. The tickets of a clone may do so at the
/// same moment: Git lets one of them write it, and refuses the others at once.
pub(crate) fn fetch(dir: &Path, branch: &str) -> Result<()> {
    let both = format!("+refs/heads/{branch}:refs/remotes/origin/{branch}");
    // In the words of the former releases of Git, then of those since 2.51.
    let held = |said: &str| {
        re!(r"cannot lock ref|unable to update local ref|fetching ref \S+ failed: (reference already exists|reference does not exist|incorrect old value)")
            .is_match(said)
    };
    insist(
        dir,
        &["fetch", "--quiet", "--no-tags", "origin", &both],
        held,
    )
}
/// Makes a worktree. The upkeep of Git, which most of its commands start, takes
/// one that is just begun for broken and deletes what Git has written of it.
pub(crate) fn add_worktree(dir: &Path, how: &[&str]) -> Result<()> {
    let args = [&["worktree", "add"][..], how].concat();
    let crossed = |said: &str| re!("worktrees/|could not find created worktree").is_match(said);
    insist(dir, &args, crossed)
}
pub(crate) fn current_base(c: &State, project: &str, r: &V, t: &V) -> Result<V> {
    base_by(c, project, r, t, &way(t, r))
}
/// The base of a ticket, by the copy of this machine or by the remote.
pub(crate) fn base_by(c: &State, project: &str, r: &V, t: &V, way: &V) -> Result<V> {
    let dir = c.project_path(project)?;
    check!(
        repo(&dir)?.as_ref() == Some(&dir),
        409,
        "Ticket delegation requires a Git repository"
    );
    let branch = if r.s("base").is_empty() {
        git(&dir, &["branch", "--show-current"])?
    } else {
        r.s("base").to_owned()
    };
    check!(
        !branch.is_empty()
            && !branch.starts_with("relais/")
            && try_git(&dir, &["check-ref-format", "--branch", &branch])? == branch,
        409,
        "Set a regular base branch in project settings"
    );
    let base_ref = format!("refs/heads/{branch}");
    at(&dir, &base_ref)?;
    let main = tip(&dir, &base_ref, way)?;
    let normal = if r["delivery"] == "integration" {
        format!("refs/heads/{}", integration(project)?)
    } else {
        base_ref.clone()
    };
    let stage = if t.has("bundle") {
        Some(bundle_branch(&dir, project, t.s("bundle"))?)
    } else {
        None
    };
    let target = if intermediate(t) {
        stage.as_ref().context("Inconsistent bundle branch")?
    } else {
        &normal
    };
    let target_sha = tip(&dir, target, way)?;
    let stage_head = stage.as_ref().map(|name| rev(&dir, name)).transpose()?;
    let initial = tip(&dir, &normal, way)?;
    let initial = if initial.is_empty() { &main } else { &initial };
    let start = stage_head
        .as_ref()
        .filter(|s| !s.is_empty())
        .unwrap_or(initial);
    Ok(json!({"repo":dir,"baseRef":base_ref,"main":main,"target":target,"targetSha":target_sha,"initial":initial,"start":start,"stageHead":stage_head}).compact())
}
/// This order is part of the compatibility contract with saved workspaces.
fn signature(t: &V, r: &V, dir: &Path) -> Result<String> {
    let dest = if r["delivery"] == "integration" {
        V::Null
    } else {
        json!(try_git(dir, &["remote", "get-url", "--push", "origin"])?)
    };
    check!(dest != "", 409, "Missing origin remote");
    let mut fields = vec![&t["title"], &t["design"], &t["depends"]];
    if t.has("workspacePlan") {
        fields.push(&t["workspacePlan"])
    }
    if !t["uses"].list().is_empty() {
        fields.push(&t["uses"])
    }
    fields.extend([&t["criteria"], &t["proof"], &t["scope"]]);
    let read_only = json!("read-only-tests");
    if t.b("keepTests") {
        fields.push(&read_only)
    }
    for k in [
        "check",
        "regression",
        "sensitive",
        "tests",
        "prepare",
        "sandbox",
        "autoLand",
        "base",
        "delivery",
    ] {
        fields.push(&r[k])
    }
    fields.push(&dest);
    if !r["deps"].list().is_empty() {
        fields.push(&r["deps"])
    }
    // Only when it is set: a ticket already under way keeps its signature.
    if r["merge"] != "person" {
        fields.push(&r["merge"])
    }
    Ok(digest(serde_json::to_vec(&fields)?))
}
pub(crate) fn assert_recipe(c: &State, w: &V, t: &V, r: &V) -> Result<()> {
    check!(
        w["spec"] == signature(t, r, source(w))?,
        409,
        "Project commands, destination or criteria changed. Resume and verify the ticket."
    );
    let live = current_base(c, t.s("project"), r, t)?;
    check!(
        live["target"] == w["target"] && live["baseRef"] == w["baseRef"],
        409,
        "Delivery target changed"
    );
    Ok(())
}
/// The base moved since the work was verified: it must be merged first.
fn behind(w: &V, live: &V) -> Result<bool> {
    let path = tree(w);
    let head = at(path, "HEAD")?;
    let target = live.s("targetSha");
    Ok(w["targetSha"] != target
        || !ancestor(path, live.s("main"), &head)?
        || (!target.is_empty() && !ancestor(path, target, &head)?))
}
/// The commit submitted for review is still the one in the worktree, with its
/// checks, the same specification and the same base: nothing has to be redone.
pub(crate) fn submitted(c: &State, t: &V, r: &V, w: &V, live: &V) -> Result<bool> {
    Ok(intact(c, t, w)? && specified(t, r, w, live)? && !behind(w, live)?)
}
/// The same for a delivery, which may already have put its commit on the branch
/// or pushed it to the base. Once there, it goes on whatever the project asks of
/// its tickets since: only what follows is left to do.
pub(crate) fn deliverable(c: &State, t: &V, r: &V, w: &V, live: &V) -> Result<bool> {
    if !intact(c, t, w)? {
        return Ok(false);
    }
    let there = arrived(t, r, w, live)?;
    Ok(there || specified(t, r, w, live)? && (requested(w) || !behind(w, live)?))
}
fn specified(t: &V, r: &V, w: &V, live: &V) -> Result<bool> {
    Ok(w["spec"] == signature(t, r, source(live))?)
}
/// Whether the commit of a delivery is where it goes: on the branch of this
/// machine, or on the base that the project pushes to.
pub(crate) fn arrived(t: &V, r: &V, w: &V, live: &V) -> Result<bool> {
    let (dir, commit) = (source(w), t["evidence"].s("sha"));
    // On the branch of this machine alone, it is not where the project pushes.
    if r["merge"] == "push" && !intermediate(t) {
        let shared = live
            .s("baseRef")
            .replace("refs/heads/", "refs/remotes/origin/");
        let shared = rev(dir, &shared)?;
        let known = !shared.is_empty();
        return carried(dir, commit, if known { &shared } else { live.s("main") });
    }
    ancestor(dir, commit, live.s("targetSha"))
}
fn intact(c: &State, t: &V, w: &V) -> Result<bool> {
    let commit = t["evidence"].s("sha");
    if commit.is_empty() || !w.is_object() {
        return Ok(false);
    }
    verify(c, w)?;
    Ok(w["last"]["sha"] == commit && at(tree(w), "HEAD")? == commit && !dirty(tree(w))?)
}
/// Claims the worktree of a ticket on its current base. With somebody to work
/// there, conflicts with that base are left open for them to settle.
pub(crate) fn prepare(c: &State, t: &V, r: &V, worker: bool) -> Result<V> {
    prepare_on(c, t, r, worker, &Under::default())
}
/// The same for a ticket built on another one that has not landed: its base is
/// what the project has now, with that work on top.
pub(crate) fn prepare_on(c: &State, t: &V, r: &V, worker: bool, under: &Under) -> Result<V> {
    let project = t.s("project");
    let s = current_base(c, project, r, t)?;
    if t.has("bundle") {
        check!(
            (t.i("step") == 1) == s.s("stageHead").is_empty(),
            409,
            "Inconsistent bundle branch"
        )
    }
    let id = ticket_id(t.s("id"))?;
    // One that waited for an answer when the power went was not freed since.
    if work_path(c, &id)?.exists() {
        remake(c, t)?;
    }
    let mut w = read(c, &id)?;
    let spec = signature(t, r, source(&s))?;
    let target = s.s("targetSha");
    // The one of the two that has the other.
    let ground = if !target.is_empty() && !ancestor(source(&s), target, s.s("main"))? {
        target
    } else {
        s.s("main")
    };
    let all = [under.sha.as_str(), target, s.s("main")];
    let built = !under.sha.is_empty();
    if w.is_object() {
        verify(c, &w)?;
        check!(
            w["id"] == id
                && w["project"] == project
                && w["repo"] == s["repo"]
                && w["baseRef"] == s["baseRef"]
                && w["target"] == s["target"]
                && w["bundle"] == t["bundle"]
                && w["stageHead"] == s["stageHead"],
            409,
            "Delivery settings or project changed."
        );
        if w["spec"] != spec {
            w.without(&["red", "last", "prepared", "session", "lastRequest", "told"]);
            w["spec"] = json!(spec);
            save(c, &w)?
        }
    } else {
        let path = place(c, project, &id)?;
        let branch = format!("relais/{project}/{id}");
        let tip = written(source(&s), &format!("refs/heads/{branch}"))?;
        let start = if built {
            stacked(source(&s), &all)?.ok_or_else(|| {
                let text = "What this ticket is built on conflicts with its base.";
                fault(409, text)
            })?
        } else {
            s.s("start").to_owned()
        };
        // A branch with no commit of its own is all that a power cut may leave.
        check!(
            !path.exists() && (tip.is_empty() || ancestor(source(&s), &tip, &start)?),
            409,
            "Orphan branch or worktree. Inspect before resuming."
        );
        private_dir(path.parent().unwrap())?;
        let at = path.to_str().context("Unexpected worktree")?;
        add_worktree(source(&s), &["-B", &branch, at, &start])?;
        let on = built.then(|| json!({"ids":under.ids,"sha":under.sha,"ground":ground}));
        w=json!({"id":id,"project":project,"path":path,"branch":branch,"base":start,"baseRef":s["baseRef"],"repo":s["repo"],
            "target":s["target"],"targetSha":s["targetSha"],"spec":spec,"bundle":t["bundle"],"stageHead":s["stageHead"],
            "combinedBase":if finale(t){&s["initial"]}else{&V::Null},"on":on}).compact();
        save(c, &w)?
    }
    let path = &tree(&w).to_owned();
    // Asked for without a session, this work would land with it.
    let open = withdrawn(&w).is_some_and(|gone| gone.has("sha"));
    check!(worker || !open, 409, stays(&w["withdrawn"]));
    let built = built || w.has("on");
    let moved = Under::of(&w).sha != under.sha;
    let missing = || ancestor(path, &under.sha, &at(path, "HEAD")?).map(|has| !has);
    if behind(&w, &s)? || moved || !under.sha.is_empty() && missing()? {
        check!(
            !dirty(path)?,
            409,
            "Save your work before updating the base"
        );
        // Only its own change goes on from what it was built on before.
        let whole = if built {
            stacked(path, &all)?
                .map(|whole| onto(path, w.s("base"), &whole))
                .transpose()?
        } else {
            None
        };
        let gone = taken_out(&w, under, whole.is_some())?;
        check!(worker || !gone.has("sha"), 409, stays(&gone));
        let stood = !handed(&w).is_empty() && at(path, "HEAD")? == handed(&w);
        // Where they do not merge alone, the session settles them one by one.
        let all = match &whole {
            Some(whole) => vec![whole.as_str()],
            None => vec![target, s.s("main"), &under.sha],
        };
        let mut base = whole.as_deref().unwrap_or(ground);
        let report = t["proof"] == "report";
        for candidate in all {
            if candidate.is_empty() || ancestor(path, candidate, &at(path, "HEAD")?)? {
                continue;
            }
            // What was installed or generated goes with the former base.
            w.without(&["prepared"]);
            let mut args: Vec<&str> = identity(path);
            args.extend(["merge", "--no-edit", "--no-gpg-sign", candidate]);
            let Err(e) = git(path, &args) else { continue };
            let files = paths(&git(
                path,
                &["diff", "--name-only", "--diff-filter=U", "-z"],
            )?);
            if files.is_empty() {
                return Err(e);
            }
            if !worker || report {
                git(path, &["merge", "--abort"])?;
            }
            // Without a change to deliver, it reads what this machine has.
            if report {
                break;
            }
            if !worker {
                // The work was saved first, when it is finished by hand.
                jobs::flush(c, t);
                return Err(fault(409, format!("{}{}", tr(CONFLICT), files.join(", "))));
            }
            w["conflicts"] = json!(files);
            if candidate == target {
                base = target
            }
            break;
        }
        w["targetSha"] = json!(target);
        if built {
            let ground = if base == target { target } else { ground };
            // The base may conflict before the new commit under this work is
            // merged. Until then, this work has the former one.
            let (head, open) = (at(path, "HEAD")?, rev(path, "MERGE_HEAD")?);
            let has = under.sha.is_empty()
                || ancestor(path, &under.sha, &head)?
                || !open.is_empty() && ancestor(path, &under.sha, &open)?;
            let sha = if has { &under.sha } else { &Under::of(&w).sha };
            w["on"] = json!({"ids":under.ids,"sha":sha,"ground":ground})
        }
        if gone.is_object() {
            w["withdrawn"] = gone
        }
        // Whatever stops this job next, no session has anything to add to it.
        if stood && !opens(&w) {
            w["handed"]["at"] = json!(at(path, "HEAD")?)
        }
        w[if finale(t) { "combinedBase" } else { "base" }] = json!(base);
        if report {
            w["base"] = json!(at(path, "HEAD")?)
        }
        w.without(&["last"]);
        save(c, &w)?;
        // A power cut until then could still empty the branch.
        jobs::flush(c, t)
    }
    let way = way(t, r);
    if ["follow", "offered"].iter().any(|k| w.b(k) != way.b(k)) {
        w.merge(way);
        save(c, &w)?
    }
    Ok(w)
}
/// What a session is told of the tickets withdrawn under its work, or landed in
/// another form, whose former one is not to come back with it. What they had
/// changed goes out with the commit that brought it, if that is part of its base
/// and the new one is `whole`. Once a session has settled a conflict with it,
/// only another one can tell it from the rest: the last commit that has it stays
/// named here until then.
fn taken_out(w: &V, under: &Under, whole: bool) -> Result<V> {
    let (path, old, before) = (tree(w), Under::of(w).sha, &w["withdrawn"]);
    if under.gone.is_empty() {
        return Ok(before.clone());
    }
    let apart = whole && ancestor(path, &old, w.s("base"))?;
    let stays = !apart && ancestor(path, &old, &at(path, "HEAD")?)?;
    let left = before["sha"].as_str().or(stays.then_some(old.as_str()));
    let ids = [strings(&before["ids"]), under.gone.clone()].concat();
    Ok(json!({"ids":ids,"sha":left}).compact())
}
pub(crate) const CONFLICT: &str = "The new base conflicts with this work in ";
pub(crate) const STAYS: &str =
    "A session has to take out of this work what another ticket had brought: ";
fn stays(gone: &V) -> String {
    format!("{}{}", tr(STAYS), gone["ids"].strings().join(", "))
}
/// What was withdrawn under this work, for its next session. As long as it still
/// stands on the very commit that has it, a conflict with the base comes first,
/// and nothing tells the one from the other yet.
fn withdrawn(w: &V) -> Option<&V> {
    let gone = &w["withdrawn"];
    let beneath = gone.has("sha") && gone["sha"] == w["on"]["sha"];
    (gone.is_object() && !beneath).then_some(gone)
}
/// Whether a session has something to settle in this worktree before its checks.
pub(crate) fn opens(w: &V) -> bool {
    w.has("conflicts") || withdrawn(w).is_some_and(|gone| gone.has("sha"))
}
/// Whoever works in this worktree has settled what they were told of.
pub(crate) fn settled(w: &mut V) {
    w.without(&["conflicts"]);
    if withdrawn(w).is_some() {
        w.without(&["withdrawn"])
    }
}
/// What whoever works in this worktree has to settle first, if anything.
pub(crate) fn unsettled(w: &V) -> String {
    let mut all = vec![];
    if let Some(gone) = withdrawn(w) {
        let (ids, left) = (gone["ids"].strings(), gone.s("sha"));
        let from = format!(
            "This work was built on {}, which was withdrawn or has landed in another form since",
            ids.join(", ")
        );
        all.push(if left.is_empty() {
            format!("{from}: of what came from there, this worktree only has what the base has.")
        } else {
            // What it is still built on is not to go with them.
            let own = Some(w["on"].s("sha")).filter(|sha| !sha.is_empty());
            let base = own.unwrap_or(w.s("base"));
            format!("{from}. Its changes are still in this worktree, where a conflict was settled with them: git diff {base}...{left} shows them. First take out those that the base does not have, and keep what this ticket asks for.")
        })
    }
    if w.has("conflicts") {
        let files = w["conflicts"].strings().join(", ");
        all.push(format!("The base moved: its merge is open in this worktree. First settle the conflicts in {files}, keep what both sides want and leave no marker."))
    }
    all.join(" ")
}
/// The files whose conflict with the base is still written in them.
pub(crate) fn conflicted(w: &V) -> Vec<&str> {
    let marked = |name: &&str| {
        fs::read(tree(w).join(name)).is_ok_and(|text| {
            text.split(|c| *c == b'\n')
                .any(|line| line.starts_with(b"<<<<<<< ") || line.starts_with(b">>>>>>> "))
        })
    };
    w["conflicts"]
        .strings()
        .into_iter()
        .filter(marked)
        .collect()
}
pub(crate) fn stage(cwd: &Path) -> Result<Vec<String>> {
    let new = paths(&git(
        cwd,
        &["ls-files", "--others", "--exclude-standard", "-z"],
    )?);
    check!(
        new.iter().all(|s| !secret_file(s)),
        409,
        "Potentially sensitive file. Remove it manually from the worktree."
    );
    git(cwd, &["add", "-A", "--", "."])?;
    let files = paths(&git(
        cwd,
        &["diff", "--no-renames", "--cached", "--name-only", "-z"],
    )?);
    check!(
        files
            .iter()
            .all(|f| !secret_file(f) && !f.chars().any(|c| c.is_control() || c == '\u{fffd}')),
        409,
        "Sensitive or non-printable file name in the diff"
    );
    let modes = git(cwd, &["diff", "--cached", "--raw", "-z", "--no-renames"])?;
    check!(
        modes
            .split('\0')
            .step_by(2)
            .all(|s| !re!(r"^:\d+ (120000|160000)").is_match(s)),
        409,
        "Review symlinks and submodules manually"
    );
    Ok(files)
}
fn commit(path: &Path, message: &[&str], again: bool) -> Result<String> {
    // A conflict settled with what the ticket already had changes no file: the
    // merge itself still has to be recorded.
    if !stage(path)?.is_empty() || !rev(path, "MERGE_HEAD")?.is_empty() || again {
        let mut args: Vec<&str> = identity(path);
        args.push("commit");
        args.extend(message);
        git(path, &args)?;
    }
    check!(!dirty(path)?, 409, "Local changes after saving");
    at(path, "HEAD")
}
/// Saves the work of a ticket on its own branch, as it stands. The store hears of
/// it next, and the disk would have that first.
pub(crate) fn snapshot(c: &State, w: &V, message: &str) -> Result<String> {
    verify(c, w)?;
    let note = format!("{} · {message}", w.s("id"));
    let sha = commit(tree(w), &["-m", &note], false)?;
    jobs::flush(c, w);
    Ok(sha)
}
/// Below the message of the commits a ticket delivers, before its number.
pub(crate) const TICKET: &str = "Relais-Ticket: ";
/// How many commits of the branch have a name of their own, beyond the saves of
/// unfinished work and what came from the base.
pub(crate) fn named(w: &V) -> Result<usize> {
    let (id, ticket) = (w.s("id"), format!("{TICKET}{}", w.s("id")));
    let range = format!("{}..HEAD", w.s("base"));
    let log = git(
        tree(w),
        &[
            "log",
            "--first-parent",
            "--no-merges",
            "--format=%x1e%B",
            &range,
        ],
    )?;
    Ok(log
        .split('\x1e')
        .map(str::trim)
        .filter(|text| !text.is_empty() && (text.contains(&ticket) || !text.starts_with(id)))
        .count())
}
/// The same files under another message, on top of these parents.
fn rewrite(path: &Path, of: &str, parents: &[&str], message: &[&str]) -> Result<String> {
    let tree = of.to_owned() + "^{tree}";
    let mut args: Vec<&str> = identity(path);
    args.extend(["commit-tree", &tree]);
    for parent in parents {
        args.extend(["-p", *parent])
    }
    for part in message {
        args.extend(["-m", *part])
    }
    git(path, &args)
}
/// Gives another name to the last commit of a ticket. It holds the same files,
/// so that checks which passed stand.
pub(crate) fn rename(c: &State, w: &mut V, name: &str) -> Result<bool> {
    verify(c, w)?;
    let path = tree(w).to_owned();
    let ticket = format!("{TICKET}{}", w.s("id"));
    let read = |format: &str, of: &str| git(&path, &["log", "-1", format, of]);
    let head = at(&path, "HEAD")?;
    let whole = read("--format=%B", &head)?;
    let above = read("--format=%P", &head)?;
    let above = above.split_whitespace().collect::<Vec<_>>();
    // The base moved since: its merge stands on that commit.
    let base = match above[..] {
        [_, base] if !whole.contains(&ticket) => Some(base),
        _ => None,
    };
    let one = if base.is_some() {
        above[0]
    } else {
        head.as_str()
    };
    let text = read("--format=%B", one)?;
    if dirty(&path)? || !text.contains(&ticket) {
        return Ok(false);
    }
    if text.lines().next() == Some(name) {
        // A request may still go by another one.
        save(c, w)?;
        return Ok(false);
    }
    let new = if let Some(base) = base {
        let under = read("--format=%P", one)?;
        let under = under.split_whitespace().collect::<Vec<_>>();
        let one = rewrite(&path, one, &under, &[name, &ticket])?;
        let new = rewrite(&path, &head, &[&one, base], &[&whole])?;
        git(&path, &["reset", "--soft", &new])?;
        new
    } else {
        let message = ["--cleanup=whitespace", "-m", name, "-m", &ticket, "--amend"];
        commit(&path, &message, true)?
    };
    if w["last"]["sha"] == head {
        w["last"]["sha"] = json!(new)
    }
    save(c, w)?;
    jobs::flush(c, w);
    Ok(true)
}
/// Saves the work as the commit to check, then to deliver, under the name it
/// keeps in the history of the project. A mere save, made because the work had
/// stopped, becomes that commit.
pub(crate) fn record(c: &State, w: &V, t: &V, name: &str) -> Result<String> {
    verify(c, w)?;
    let path = tree(w);
    let ticket = format!("{TICKET}{}", w.s("id"));
    let mut message = vec!["--cleanup=whitespace", "-m", name, "-m", &ticket];
    let head = json!(at(path, "HEAD")?);
    let (last, red) = (&w["last"], &w["red"]);
    // The commits something else refers to stay as they are.
    let kept = [
        &w["base"],
        &last["sha"],
        &red["sha"],
        &red["revised"],
        &t["evidence"]["sha"],
    ];
    let text = git(path, &["log", "-1", "--format=%B"])?;
    // The template of the project may put the ticket first in every name.
    let save = !kept.contains(&&head)
        && text.starts_with(w.s("id"))
        && !text.contains(&ticket)
        && rev(path, "MERGE_HEAD")?.is_empty();
    if save {
        message.extend(["--amend", "--allow-empty"])
    }
    commit(path, &message, save)
}
/// Takes out of a worktree what was written there since its last commit, which
/// has all the work. Git keeps it under the commit that this returns, for whoever
/// would miss it.
pub(crate) fn sweep(c: &State, w: &V) -> Result<Option<String>> {
    verify(c, w)?;
    let path = tree(w);
    if !dirty(path)? {
        return Ok(None);
    }
    git(path, &["add", "-A", "--", "."])?;
    let left = git(path, &["write-tree"])?;
    let mut args: Vec<&str> = identity(path);
    args.extend(["commit-tree", &left, "-p", "HEAD", "-m", "Left by a check"]);
    let kept = git(path, &args)?;
    git(path, &["reset", "--quiet", "--hard"])?;
    Ok(Some(kept))
}
pub(crate) fn assert_clean(c: &State, w: &V, commit: &str) -> Result<()> {
    verify(c, w)?;
    check!(
        at(tree(w), "HEAD")? == commit && !dirty(tree(w))?,
        409,
        "Contents changed since verification. Resume and verify again."
    );
    Ok(())
}
/// Whether this work leaves as a request on its host.
fn requested(w: &V) -> bool {
    w["target"] == w["baseRef"]
}
fn advanced(w: &V) -> Result<bool> {
    let dir = source(w);
    if w["targetSha"] != tip(dir, w.s("target"), w)? {
        return Ok(true);
    }
    // A step of a bundle goes to a branch of its own. The last one takes the
    // base in, for all of them.
    if w.has("bundle") && !w.has("combinedBase") {
        return Ok(false);
    }
    let live = tip(dir, w.s("baseRef"), w)?;
    Ok(!ancestor(dir, &live, &at(tree(w), "HEAD")?)?)
}
fn same_bundle(w: &V) -> Result<bool> {
    let dir = source(w);
    Ok(!w.has("bundle")
        || rev(dir, &bundle_branch(dir, w.s("project"), w.s("bundle"))?)? == w.s("stageHead"))
}
/// The base moved since the checks, and nothing else did.
pub(crate) fn overtaken(w: &V) -> Result<bool> {
    Ok(advanced(w)? && same_bundle(w)?)
}
/// Nothing else came first where this work goes. A request goes out on the base
/// that its checks ran on, and its host says whether it still merges.
pub(crate) fn assert_base(w: &V) -> Result<()> {
    at(source(w), w.s("baseRef"))?;
    check!(
        requested(w) || !advanced(w)?,
        409,
        "The base advanced. Resume to refresh the branch and checks."
    );
    check!(same_bundle(w)?, 409, "Bundle branch changed");
    Ok(())
}
/// Moves the branch that holds the deliveries of this machine to a verified
/// commit. False when its base moved since the checks: another delivery came
/// first. A commit that already reached the base of its remote is delivered,
/// whatever became of the branch here.
pub(crate) fn integrate(c: &State, w: &V, commit: &str, pushed: bool) -> Result<bool> {
    let dir = source(w);
    let target = w.s("target");
    check!(
        target == format!("refs/heads/{}", integration(w.s("project"))?)
            || (w.has("bundle")
                && !w.has("combinedBase")
                && target == bundle_branch(dir, w.s("project"), w.s("bundle"))?),
        409,
        "Project settings forbid local delivery"
    );
    assert_clean(c, w, commit)?;
    let now = rev(dir, target)?;
    if ancestor(dir, commit, &now)? {
        return Ok(true);
    }
    if !pushed && overtaken(w)? {
        return Ok(false);
    }
    check!(pushed || same_bundle(w)?, 409, "Bundle branch changed");
    let used = git(dir, &["worktree", "list", "--porcelain"])?
        .lines()
        .any(|line| line.strip_prefix("branch ") == Some(target));
    // Squashed by the command of the project, the base holds it under another
    // commit. The next ticket starts from there: from this one, it would bring
    // back what someone reverts there meanwhile.
    let to = if pushed {
        at(dir, &w.s("baseRef").replacen("heads", "remotes/origin", 1))?
    } else {
        commit.to_owned()
    };
    let divided =
        !now.is_empty() && !ancestor(tree(w), &now, commit)? && !ancestor(dir, &now, &to)?;
    if pushed && (used || divided) {
        return Ok(true);
    }
    check!(
        !used,
        409,
        "Integration branch checked out. Free it before delivery."
    );
    check!(!divided, 409, "Divergent history");
    let previous = if now.is_empty() {
        "0".repeat(commit.len())
    } else {
        now.clone()
    };
    let note = format!("Claude Relais {}", w.s("id"));
    let moved = git(dir, &["update-ref", "-m", &note, target, &to, &previous]);
    // Another delivery took the branch in the meantime.
    if moved.is_err() && rev(dir, target)? != now {
        return Ok(pushed);
    }
    moved?;
    // The store then says that the work is there.
    jobs::keep(&inside(dir, target)?);
    Ok(true)
}
pub(crate) fn safe_file(base: &Path, file: &str) -> bool {
    let p = base.join(file);
    !secret_file(file)
        && !Path::new(file).is_absolute()
        && p.starts_with(base)
        && p.canonicalize().is_ok_and(|real| real == p)
        && p.metadata()
            .is_ok_and(|meta| meta.is_file() && meta.len() < 512000)
}
