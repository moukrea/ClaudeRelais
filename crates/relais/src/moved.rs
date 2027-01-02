//! The folder of a linked project that changed place. Git lists in a clone the
//! worktrees made from it, wherever that clone goes: by those of its tickets,
//! Relais recognizes it, whatever its new name.
use crate::{
    client::Client,
    common::*,
    config::{self, State},
    git, jobs, process, topics,
};
use std::collections::{BTreeMap, BTreeSet};

/// Whether nothing of a project is left where it was linked. A folder that
/// cannot be read says nothing.
pub(crate) fn gone(old: &Path, new: &Path) -> bool {
    let holds = |path: &Path| path.join(".git").exists();
    match old.canonicalize() {
        // A link may have been left in its place.
        Ok(at) => at == new || holds(new) && !holds(&at),
        Err(e) => matches!(
            e.kind(),
            io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
        ),
    }
}
/// The tickets whose worktrees were made from this repository, and whether the
/// folder is its clone: one of its worktrees reads the same list.
fn listed(path: &Path) -> Result<(bool, BTreeSet<String>)> {
    let mut all = BTreeSet::new();
    let dirs = "rev-parse --path-format=absolute --git-dir --git-common-dir";
    let dirs = git::try_git(path, &dirs.split(' ').collect::<Vec<_>>())?;
    let Some((own, common)) = dirs.split_once('\n') else {
        return Ok((false, all));
    };
    for entry in files(Path::new(common).join("worktrees"))? {
        // Git writes there where each of them is.
        let file = fs::read_to_string(entry.join("gitdir")).unwrap_or_default();
        let tree = Path::new(file.trim()).parent();
        let name = tree.and_then(|tree| tree.file_name()?.to_str());
        all.extend(name.and_then(|name| ticket_id(name).ok()))
    }
    Ok((own == common, all))
}
/// The tickets that have a branch in this repository.
fn branches(path: &Path) -> Result<BTreeSet<String>> {
    let list = [
        "for-each-ref",
        "--format=%(refname:lstrip=-1)",
        "refs/heads/relais",
    ];
    let all = git::try_git(path, &list)?;
    Ok(all.lines().filter_map(|id| ticket_id(id).ok()).collect())
}
/// Whether a clone has the work of a ticket: its worktree, or its branch once the
/// worktree was removed after the delivery.
fn has((here, kept): (&BTreeSet<String>, &BTreeSet<String>), id: &str, w: &V) -> bool {
    here.contains(id) || w.has("tidied") && kept.contains(id)
}
/// Whether a repository has the commits of these tickets. A copy made earlier
/// lists their worktrees too, without the latest of them.
fn holds<'a>(path: &Path, works: impl IntoIterator<Item = &'a V>) -> Result<bool> {
    let mut known = vec![];
    for w in works {
        // Git may have forgotten what else a delivered ticket went through.
        if let Some(sha) = w["tidied"]["sha"].as_str() {
            known.push(sha);
            continue;
        }
        let all = [&w["base"], &w["red"]["sha"], &w["last"]["sha"]];
        let all = all.into_iter().chain([&w["handed"]["sha"]]);
        known.extend(all.filter_map(V::as_str))
    }
    let list = [&["rev-list", "--no-walk"][..], &known].concat();
    Ok(known.is_empty() || !git::try_git(path, &list)?.is_empty())
}
/// Whether the worktree of a ticket is there and has a clone: the one that was
/// linked, wherever it is now, or another one.
fn stands(w: &V, old: &Path) -> bool {
    let kept = git::kept(git::tree(w));
    kept.is_some_and(|dir| dir.starts_with(old) || dir.exists())
}
/// What this device keeps of the work of each ticket.
fn works(c: &State) -> Result<Vec<(String, V)>> {
    let mut all = vec![];
    for folder in files(c.root.join("jobs"))? {
        let name = folder.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if let Ok(id) = ticket_id(name) {
            let w = git::read(c, &id)?;
            all.push((id, w))
        }
    }
    Ok(all)
}
/// The linked projects whose work is in a clone, and no longer where they are
/// linked.
#[derive(Default)]
pub(crate) struct Found {
    /// Those whose clone it is, each with its former folder: it has all of their
    /// work. There are several when its worktrees had a project of their own.
    pub known: Vec<(String, PathBuf)>,
    /// Those that have some of their work elsewhere, or nowhere: an older copy of
    /// their clone is like that, and so is their clone after a loss.
    partly: Vec<String>,
}
pub(crate) fn projects(c: &State, path: &Path) -> Result<Found> {
    let links = c.links()?;
    let mut found = Found::default();
    if links.values().any(|p| p == path) {
        return Ok(found);
    }
    let (true, here) = listed(path)? else {
        return Ok(found);
    };
    let kept = branches(path)?;
    if here.is_empty() && kept.is_empty() {
        return Ok(found);
    }
    let mut all = BTreeMap::<_, Vec<_>>::new();
    for (id, w) in works(c)? {
        let Some((name, old)) = links.get_key_value(w.s("project")) else {
            continue;
        };
        // Cut short, a move may have begun with this ticket.
        if [old, path].contains(&git::source(&w)) {
            all.entry((name, old)).or_default().push((id, w))
        }
    }
    for ((name, old), works) in all {
        let all = works.iter();
        let (came, left) = all.partition::<Vec<_>, _>(|(id, w)| has((&here, &kept), id, w));
        if came.is_empty() {
            continue;
        }
        // Another clone may have taken its place. This one could be its copy.
        let replaced = || {
            let mut all = came.iter().filter(|(_, w)| stands(w, old)).peekable();
            let listed = all.peek().and_then(|_| listed(old).ok());
            listed.is_some_and(|(clone, there)| clone && all.all(|(id, _)| !there.contains(id)))
        };
        if !gone(old, path) && !replaced() {
            continue;
        }
        let whole = !left.iter().any(|(_, w)| stands(w, old));
        if whole && holds(path, came.iter().map(|(_, w)| w))? {
            found.known.push((name.clone(), old.clone()))
        } else {
            found.partly.push(name.clone())
        }
    }
    Ok(found)
}
impl Found {
    /// A project that they may no longer see is not theirs to take along.
    pub(crate) fn seen(mut self, me: &V) -> Self {
        let seen = |id: &str| me["projects"].list().iter().any(|p| p["id"] == id);
        self.known.retain(|(id, _)| seen(id));
        self.partly.retain(|id| seen(id));
        self
    }
    /// What to tell whoever comes to that folder.
    pub(crate) fn told(&self, path: &Path) -> Option<String> {
        let text = match (&self.known[..], &self.partly[..]) {
            ([], []) => return None,
            ([], [name, ..]) => format!(
                "{}{name}{}{name}{}",
                tr("This folder has some of the tickets of "),
                tr(", not all. If it is its clone: claude-relais init --project "),
                tr(". If it is a copy: claude-relais init --project NAME")
            ),
            ([(name, old)], _) => {
                let text = tr(", and is here now. To have its tickets follow: claude-relais init");
                format!("{name}{}{}{text}", tr(" was linked at "), old.display())
            }
            (known, _) => {
                let names = known.iter().map(|(name, _)| name.as_str());
                let names = names.collect::<Vec<_>>().join(", ");
                let text = tr(". Name its project: claude-relais init --project NAME");
                let with = tr(" has moved, with the tickets of ");
                format!("{}{with}{names}{text}", path.display())
            }
        };
        Some(text)
    }
}
/// The same, for whoever may still see that project.
pub(crate) fn hint(c: &State, cwd: &Path) -> Option<String> {
    let path = git::project(cwd).ok()??;
    let found = projects(c, &path).ok()?;
    found.told(&path)?;
    match Client::connect(c.clone(), None).and_then(|c| c.me()) {
        Ok(me) => found.seen(&me).told(&path),
        Err(_) => found.told(&path),
    }
}
/// Names this folder in the commands that they are told to run, unless they are
/// in it.
pub(crate) fn from_here(here: &Path, path: &Path, text: String) -> String {
    if here.starts_with(path) {
        return text;
    }
    let at = process::quote(&path.to_string_lossy());
    let init = "claude-relais init";
    text.replace(init, &format!("{init} {at}"))
}
/// Why a project is not linked to another folder: its own is still there.
pub(crate) fn stays(id: &str, at: &Path) -> String {
    let text = tr(", which is still there. For another project: claude-relais init --project NAME. To link this folder instead, move that one first.");
    format!("{id}{}{}{text}", tr(" is linked to "), at.display())
}
/// The same with another profile than the one in use, which would begin anew.
pub(crate) fn elsewhere(c: &State, path: &Path) -> Result<Option<String>> {
    for folder in files(c.home.join("profiles"))? {
        let name = folder.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let other = State::named(name).ok().filter(|other| other.name != c.name);
        let found = other.and_then(|other| projects(&other, path).ok());
        if let Some((project, _)) = found.unwrap_or_default().known.first() {
            let text =
                tr(", and has moved. To go on with its tickets: claude-relais init --profile ");
            let from = tr(" was linked with the profile ");
            return Ok(Some(format!("{project}{from}{name}{text}{name}")));
        }
    }
    Ok(None)
}
/// What a project takes along from its former folder.
pub(crate) struct Move {
    pub from: Option<PathBuf>,
    works: Vec<V>,
    trees: Vec<String>,
}
impl Move {
    /// Nothing may be at work there, and what is under way must have come
    /// along: another clone does not have its commits. What was given back
    /// begins again there. Linked to its new folder by hand, a project may still
    /// have tickets that name the former one.
    pub(crate) fn plan(c: &Client, project: &str, old: Option<&Path>, path: &Path) -> Result<Self> {
        let ((_, here), kept) = (listed(path)?, branches(path)?);
        let (mut works, mut trees, mut left) = (vec![], vec![], vec![]);
        for (id, w) in self::works(c)? {
            let at = git::source(&w);
            if w["project"] != project || at == path {
                continue;
            }
            let came = has((&here, &kept), &id, &w) && holds(path, [&w])?;
            if !came && Some(at) != old {
                continue;
            }
            // What only waits for a Git host is watched again from here.
            check!(
                !jobs::taken(c, &id)? || jobs::running(c, &id)?.b("idle"),
                409,
                format!(
                    "{id}{}{id}",
                    tr(" is at work. Wait for its end, or stop it: claude-relais stop ")
                )
            );
            if came {
                trees.push(w.s("path").to_owned())
            } else if open(c, &id)? {
                left.push(id)
            }
            works.push(w)
        }
        let from = old.or(works.first().map(git::source)).map(Path::to_owned);
        if !left.is_empty() {
            let text = tr("This is not the clone that was linked: it does not have the work of ");
            let way = tr(". Link that one, or give them back first: claude-relais release ID");
            return Err(fault(409, format!("{text}{}{way}", left.join(", "))));
        }
        Ok(Self { from, works, trees })
    }
    /// Before the link leads to the new folder: cut short, this begins again. The
    /// sessions of Claude Code stay with the former one.
    pub(crate) fn start(&mut self, c: &State, path: &Path) -> Result<()> {
        for w in &self.works {
            jobs::unwatch(c, w.s("id"))?
        }
        let mut args = vec!["worktree", "repair"];
        let there = |tree: &&str| Path::new(tree).exists();
        args.extend(self.trees.iter().map(String::as_str).filter(there));
        if args.len() > 2 {
            // A worktree that it cannot put right says so when it is needed.
            git::try_git(path, &args)?;
            // After a power cut, one that still named the former folder would not
            // be looked for again: its record names the new one.
            for tree in &args[2..] {
                jobs::keep(&Path::new(tree).join(".git"))
            }
        }
        if let Some(from) = &self.from {
            topics::follow(c, from, path)?
        }
        for w in &mut self.works {
            w["repo"] = json!(path);
            git::save(c, w)?
        }
        Ok(())
    }
    /// What goes by the link.
    pub(crate) fn end(&self, c: &State, path: &Path) -> Result<()> {
        let Some(from) = &self.from else {
            return Ok(());
        };
        config::repin(&c.name, from, path)?;
        for w in &self.works {
            jobs::forgive(c, w.s("id"))?
        }
        Ok(())
    }
}
/// Whether this device has a ticket under way.
fn open(c: &Client, id: &str) -> Result<bool> {
    let t = match c.ticket(id) {
        Err(e) if status(&e) == 404 => return Ok(false),
        t => t?,
    };
    let done = matches!(t.s("state"), "delivered" | "retired");
    Ok(!done && t["claim"]["device"] == c.device())
}
/// Whether some settings still name the former folder.
pub(crate) fn named(r: &V, old: &Path) -> bool {
    let old = old.to_string_lossy();
    let whole = |rest: &str| !rest.starts_with(|c: char| c.is_alphanumeric() || "-_.".contains(c));
    let text = r.to_string();
    let mut found = text.match_indices(&*old);
    found.any(|(at, _)| whole(&text[at + old.len()..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_gone_once_nothing_of_it_is_left_there() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path().canonicalize()?;
        let (old, new) = (root.join("old"), root.join("new"));
        private_dir(&new.join(".git"))?;
        assert!(gone(&old, &new));
        std::os::unix::fs::symlink(&new, &old)?;
        assert!(gone(&old, &new));
        fs::remove_file(&old)?;
        // Left by another program, with no repository in it.
        private_dir(&old.join("cache"))?;
        assert!(gone(&old, &new));
        private_dir(&old.join(".git"))?;
        assert!(!gone(&old, &new));
        // Without Git, any folder that is still there is the project.
        fs::remove_dir(old.join(".git"))?;
        fs::remove_dir(new.join(".git"))?;
        assert!(!gone(&old, &new));
        Ok(())
    }
    #[test]
    fn a_setting_names_a_folder_and_not_the_start_of_another_one() {
        let of = |check: &str| named(&json!({"check":check}), Path::new("/home/me/shop"));
        assert!(of("/home/me/shop/check.sh") && of("cd /home/me/shop && npm test"));
        assert!(!of("npm test") && !of("/home/me/shop-2/check.sh"));
    }
}
