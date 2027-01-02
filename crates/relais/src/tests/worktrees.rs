use super::*;
use crate::{
    config::defaults,
    dossier::{changed, died, dossier, fresh_notes, review_diff, thread, unheard},
    express,
    gates::*,
    git::*,
    jobs, peers,
    process::{self, Cancel},
};

struct Fixture {
    _tmp: tempfile::TempDir,
    c: State,
    root: PathBuf,
    t: V,
    w: V,
    r: V,
    stop: Cancel,
}
fn fixture() -> Result<Fixture> {
    let (tmp, c) = isolated()?;
    let root = tmp.path().join("Example project");
    private_dir(&root)?;
    git(&root, &["init", "-b", "main"])?;
    git(&root, &["config", "user.name", "Test"])?;
    git(&root, &["config", "user.email", "test@localhost"])?;
    fs::write(root.join("answer.js"), "module.exports = 40")?;
    git(&root, &["add", "."])?;
    git(&root, &["commit", "-m", "Initial"])?;
    c.bind("shop", &root, true)?;
    let t = json!({"id":"R-AABBCC0000","project":"shop","title":"Respond with 42","proof":"tests","criteria":"responds correctly","scope":["answer.js","tests"]});
    let r=defaults().with(json!({"base":"main","check":"node tests/answer.js","regression":"node --check answer.js","sandbox":if process::sandbox()?{"linux"}else{"trusted"}}));
    let w = prepare(&c, &t, &r, false)?;
    private_dir(&tree(&w).join("tests"))?;
    fs::write(
        tree(&w).join("tests/answer.js"),
        "require('assert').equal(require('../answer'),42)",
    )?;
    Ok(Fixture {
        _tmp: tmp,
        c,
        root,
        t,
        w,
        r,
        stop: Cancel::default(),
    })
}
#[test]
fn a_command_that_gives_no_answer_says_which_one_it_was() {
    let e = git(Path::new("/nowhere"), &["status"]).unwrap_err();
    assert!(e.to_string().starts_with("Git status · "), "{e}");
}
#[test]
fn a_commit_on_the_branch_of_this_machine_alone_has_not_reached_the_shared_one() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    let shared = _tmp.path().join("shared.git").display().to_string();
    git(&root, &["clone", "-q", "--bare", ".", &shared])?;
    git(&root, &["remote", "add", "origin", &shared])?;
    git(&root, &["fetch", "-q", "origin"])?;
    fs::write(root.join("answer.js"), "module.exports = 42")?;
    git(&root, &["commit", "-am", "Answer"])?;
    let sha = at(&root, "HEAD")?;
    let t = t.with(json!({"evidence":{"sha":sha}}));
    assert!(arrived(&t, &r, &w, &json!({"targetSha":sha}))?);
    // Merged here by hand, it still waits for its push.
    let push = r.clone().with(json!({"merge":"push"}));
    let there = || arrived(&t, &push, &w, &current_base(&c, "shop", &push, &t)?);
    assert!(!there()?);
    git(&root, &["push", "-q", "origin", "main"])?;
    assert!(there()?);
    Ok(())
}
/// What a power cut leaves of the files written just before it.
fn empty_out(dir: &Path) -> Result<()> {
    for path in files(dir)? {
        if path.is_dir() {
            empty_out(&path)?
        } else {
            fs::write(path, "")?
        }
    }
    Ok(())
}
#[test]
fn a_worktree_that_a_power_cut_emptied_is_made_again() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    let (id, path) = (t.s("id"), tree(&w).to_owned());
    let linked = root.join(".git/worktrees").join(id);
    let job = jobs::dir(&c, id)?;
    let aside = || -> Result<usize> {
        let names = files(&job)?;
        let named = |p: &&PathBuf| {
            p.file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("tree-")
        };
        // A commit made there would go to the branch of the next one.
        assert!(names.iter().filter(named).all(|p| !p.join(".git").exists()));
        Ok(names.iter().filter(named).count())
    };
    // Whole, it stays as the work left it.
    fs::write(path.join("answer.js"), "module.exports = 42")?;
    assert!(remake(&c, &t)?.is_none());
    assert_eq!(
        fs::read_to_string(path.join("answer.js"))?,
        "module.exports = 42"
    );
    // So it does when Git cannot read its own settings, and says nothing.
    let settings = root.join(".git/config");
    let known = fs::read(&settings)?;
    fs::write(&settings, "\0\0")?;
    let said = remake(&c, &t)?;
    fs::write(&settings, known)?;
    assert!(said.is_none() && path.join(".git").exists());
    // What its branch holds is taken up from there.
    let commit = record(&c, &w, &t, "fix: say 42")?;
    w.merge(json!({"handed":{"sha":commit},"session":uid(),"lastRequest":now(),"prepared":true}));
    save(&c, &w)?;
    empty_out(&path)?;
    empty_out(&linked)?;
    assert!(checked(&c, &t).is_err());
    assert!(remake(&c, &t)?.unwrap().ends_with("from its last commit."));
    let back = checked(&c, &t)?;
    assert_eq!(back["handed"]["sha"], commit);
    assert!(!back.has("session") && !back.has("lastRequest") && !back.has("prepared"));
    assert_eq!(at(&path, "HEAD")?, commit);
    assert!(!dirty(&path)?);
    assert_eq!(aside()?, 1);
    // Gone altogether, it comes back the same way. What a session had handed in
    // without a commit is not there any more.
    w.merge(json!({"handed":{"summary":"Done"},"conflicts":["answer.js"]}));
    save(&c, &w)?;
    fs::remove_dir_all(&path)?;
    assert!(remake(&c, &t)?.unwrap().ends_with("from its last commit."));
    let back = checked(&c, &t)?;
    assert!(!back.has("handed") && !back.has("conflicts"));
    // So does the one of a ticket that waited for an answer, when it goes on.
    empty_out(&path)?;
    assert_eq!(tree(&prepare(&c, &t, &r, false)?), path);
    assert_eq!((at(&path, "HEAD")?, aside()?), (commit.clone(), 2));
    // An index that is gone, or empty, is made again where the files are: they
    // tell the work under way.
    let index = inside(&path, "index")?;
    fs::write(path.join("answer.js"), "module.exports = 43")?;
    for left in ["", "\0\0\0\0", "gone"] {
        fs::write(&index, left)?;
        if left == "gone" {
            fs::remove_file(&index)?
        }
        assert!(remake(&c, &t)?.is_none());
        let names = touched(&path)?.into_iter().map(|(_, name, _)| name);
        assert_eq!(names.collect::<Vec<_>>(), ["answer.js"], "{left:?}");
    }
    git(&path, &["checkout", "--", "answer.js"])?;
    assert_eq!((dirty(&path)?, aside()?), (false, 2));
    // Another clone of the project does not have that commit.
    empty_out(&path)?;
    let other = _tmp.path().join("Another clone");
    private_dir(&other)?;
    git(&other, &["init", "-b", "main"])?;
    c.bind("shop", &other, true)?;
    assert!(remake(&c, &t)?.is_none());
    assert!(read(&c, id)?.is_object());
    c.bind("shop", &root, true)?;
    // A person looks first at a commit that Git cannot read, and at one that no
    // record tells from what someone else left there. Nothing moves until then.
    let object = root.join(".git/objects").join(&commit[..2]);
    let object = object.join(&commit[2..]);
    let whole = fs::read(&object)?;
    fs::remove_file(&object)?;
    fs::write(&object, "")?;
    empty_out(&path)?;
    assert!(remake(&c, &t)?.is_none());
    assert!(prepare(&c, &t, &r, false).is_err());
    fs::write(&object, whole)?;
    fs::write(job.join("work.json"), "")?;
    assert!(remake(&c, &t)?.is_none());
    let refused = prepare(&c, &t, &r, false).unwrap_err();
    assert!(refused.to_string().starts_with("Orphan"), "{refused}");
    assert!(path.exists() && job.join("work.json").exists());
    assert_eq!(aside()?, 2);
    Ok(())
}
#[test]
fn a_worktree_goes_once_its_branch_has_all_of_it() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let (id, path) = (t.s("id"), tree(&w).to_owned());
    // What no commit has keeps it there, whoever asks.
    assert_eq!(why(&w)?, "it holds changes that no commit has");
    assert!(dismiss(&c, &mut w, |_| false).is_err());
    assert!(path.join("tests/answer.js").exists() && !read(&c, id)?.has("tidied"));
    let commit = record(&c, &w, &t, "fix: say 42")?;
    assert_eq!(why(&w)?, "");
    git(&path, &["switch", "-q", "-c", "mine"])?;
    assert_eq!(why(&w)?, "it is no longer on its branch");
    git(&path, &["switch", "-q", w.s("branch")])?;
    let here = path.to_string_lossy().into_owned();
    git(&root, &["worktree", "lock", &here])?;
    assert_eq!(why(&w)?, "it is locked with Git");
    git(&root, &["worktree", "unlock", &here])?;
    // Those of subagents are in a folder that Git ignores.
    fs::write(root.join(".git/info/exclude"), "inner\n")?;
    let inner = format!("{here}/inner");
    git(&root, &["worktree", "add", "-q", "--detach", &inner])?;
    assert_eq!(why(&w)?, "another worktree is inside it");
    git(&root, &["worktree", "remove", &inner])?;
    // A conversation reads the last delivery there until their folder has it.
    git(&root, &["branch", "relais/shop/integration", &commit])?;
    assert!(why(&w)?.starts_with("it shows the last delivery"));
    git(&root, &["merge", "-q", "--ff-only", &commit])?;
    assert_eq!(why(&w)?, "");
    let change = crate::agent::local_diff(&c, &t)?;
    assert!(change.contains("require('../answer'),42"));
    let names = || -> Result<Vec<String>> {
        let all = worktrees(&c)?;
        Ok(all.into_iter().map(|(id, _)| id).collect())
    };
    assert_eq!(names()?, [id]);
    let folder = dismiss(&c, &mut w, |_| false)?;
    assert!(!path.exists() && names()?.is_empty());
    assert!(folder.join("answer.js").exists());
    fs::remove_dir_all(folder)?;
    assert_eq!(at(&root, w.s("branch"))?, commit);
    assert_eq!(crate::agent::local_diff(&c, &t)?, change);
    // Asked about, the work is there again, where it was, even without its branch.
    for branch in [true, false] {
        if !branch {
            fs::remove_dir_all(dismiss(&c, &mut w, |_| false)?)?;
            git(&root, &["branch", "-q", "-D", w.s("branch")])?;
        }
        again(&c, &t)?;
        w = checked(&c, &t)?;
        assert!(!w.has("tidied") && !dirty(&path)?);
        assert_eq!(at(&path, "HEAD")?, commit);
    }
    // So it is when something else has come in its place: a file that a program
    // still had to write, or a worktree that was only begun when all was cut.
    for begun in [false, true] {
        fs::remove_dir_all(dismiss(&c, &mut w, |_| false)?)?;
        assert_eq!(dismissed(&c)?, 1);
        if begun {
            git(&root, &["worktree", "add", "-q", &here, w.s("branch")])?;
            git(&root, &["worktree", "lock", &here])?;
            fs::remove_file(kept(&path).unwrap().join("index"))?
        } else {
            private_dir(&path)?
        }
        fs::write(path.join("late.txt"), "Mine")?;
        assert_eq!(why(&w)?, "it is no longer a whole worktree");
        assert_eq!(crate::agent::local_diff(&c, &t)?, change);
        again(&c, &t)?;
        w = checked(&c, &t)?;
        assert!(!dirty(&path)? && path.join("answer.js").exists());
        assert_eq!(dismissed(&c)?, 0);
    }
    // What was there is set aside, not thrown away.
    let job = files(jobs::dir(&c, id)?)?;
    let late = job.iter().filter(|p| p.join("late.txt").exists());
    assert_eq!(late.count(), 2);
    Ok(())
}
/// Why the worktree of a delivered ticket stays. Nothing when it can go.
fn why(w: &V) -> Result<&'static str> {
    Ok(unsaved(w)?.unwrap_or_default())
}
#[test]
fn a_worktree_stays_with_files_that_git_was_told_not_to_look_at() -> Result<()> {
    let Fixture { c, w, t, _tmp, .. } = fixture()?;
    let path = tree(&w).to_owned();
    let answer = path.join("answer.js");
    record(&c, &w, &t, "fix: say 42")?;
    assert_eq!(why(&w)?, "");
    let text = fs::read(&answer)?;
    for (begin, end) in [
        ("--assume-unchanged", "--no-assume-unchanged"),
        ("--skip-worktree", "--no-skip-worktree"),
    ] {
        git(&path, &["update-index", begin, "answer.js"])?;
        fs::write(&answer, "module.exports = 43")?;
        assert!(!dirty(&path)?);
        assert_eq!(why(&w)?, "Git was told not to look at some of its files");
        if begin == "--skip-worktree" {
            // A partial checkout has no such file.
            fs::remove_file(&answer)?;
            assert_eq!(why(&w)?, "")
        }
        fs::write(&answer, &text)?;
        git(&path, &["update-index", end, "answer.js"])?;
        assert_eq!(why(&w)?, "");
    }
    Ok(())
}
#[test]
fn a_worktree_stays_with_a_file_that_git_takes_for_another_one() -> Result<()> {
    let Fixture { c, w, t, _tmp, .. } = fixture()?;
    let path = tree(&w).to_owned();
    record(&c, &w, &t, "fix: say 42")?;
    git(&path, &["config", "core.ignoreCase", "true"])?;
    assert_eq!(why(&w)?, "");
    fs::write(path.join("Answer.js"), "Mine")?;
    assert_eq!(why(&w)?, "it holds changes that no commit has");
    Ok(())
}
#[test]
fn a_worktree_stays_with_a_folder_that_git_cannot_open() -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    let Fixture { c, w, t, _tmp, .. } = fixture()?;
    record(&c, &w, &t, "fix: say 42")?;
    let closed = tree(&w).join("closed");
    private_dir(&closed)?;
    fs::write(closed.join("mine.txt"), "Mine")?;
    fs::set_permissions(&closed, fs::Permissions::from_mode(0o000))?;
    let (shut, told) = (fs::read_dir(&closed).is_err(), why(&w));
    fs::set_permissions(&closed, fs::Permissions::from_mode(0o700))?;
    // Nothing is closed to an administrator.
    if shut {
        assert_eq!(told?, "Git cannot read all of its files")
    }
    assert_eq!(why(&w)?, "it holds changes that no commit has");
    Ok(())
}
#[test]
fn a_worktree_stays_while_its_last_commit_cannot_be_read() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w).to_owned();
    record(&c, &w, &t, "fix: say 42")?;
    for name in ["HEAD:answer.js", "HEAD:tests"] {
        let object = git(&path, &["rev-parse", name])?;
        let file = root.join(".git/objects").join(&object[..2]);
        let file = file.join(&object[2..]);
        let whole = fs::read(&file)?;
        fs::remove_file(&file)?;
        for left in [Some(""), Some("\0\0\0\0"), None] {
            match left {
                Some(text) => fs::write(&file, text)?,
                None => fs::remove_file(&file)?,
            }
            assert!(sound(&w)?);
            let told = why(&w)?;
            assert!(
                told.starts_with("Git cannot read all of its "),
                "{name} {told}"
            );
        }
        fs::write(&file, whole)?;
        assert_eq!(why(&w)?, "");
    }
    Ok(())
}
#[test]
fn a_worktree_whose_clone_has_moved_says_so() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        _tmp,
        ..
    } = fixture()?;
    record(&c, &w, &t, "fix: say 42")?;
    assert_eq!(why(&w)?, "");
    let moved = _tmp.path().join("Moved project");
    fs::rename(&root, &moved)?;
    assert_eq!(why(&w)?, "its clone is no longer where it was");
    // Git finds it again once they have linked it by hand.
    git(&moved, &["worktree", "repair"])?;
    assert!(!dirty(tree(&w))?);
    assert_eq!(why(&w)?, "its clone is no longer where it was");
    Ok(())
}
#[test]
fn a_worktree_stays_with_another_repository_inside() -> Result<()> {
    let Fixture {
        c, mut w, t, _tmp, ..
    } = fixture()?;
    let path = tree(&w).to_owned();
    record(&c, &w, &t, "fix: say 42")?;
    let inner = path.join("inner");
    private_dir(&inner)?;
    git(&inner, &["init", "-q"])?;
    git(&inner, &["config", "user.name", "Test"])?;
    git(&inner, &["config", "user.email", "test@localhost"])?;
    git(&inner, &["commit", "-q", "--allow-empty", "-m", "Mine"])?;
    git(&path, &["add", "inner"])?;
    git(&path, &["commit", "-q", "-m", "chore: add a repository"])?;
    assert!(!dirty(&path)?);
    assert_eq!(why(&w)?, "it has submodules");
    // Where nobody has fetched it, there is nothing of it.
    fs::remove_dir_all(&inner)?;
    private_dir(&inner)?;
    fs::write(path.join(".gitmodules"), "")?;
    git(&path, &["add", ".gitmodules"])?;
    git(&path, &["commit", "-q", "-m", "chore: name the repository"])?;
    assert!(!dirty(&path)?);
    assert_eq!(why(&w)?, "");
    assert!(dismiss(&c, &mut w, |_| false)?.exists() && !path.exists());
    Ok(())
}
/// Git says so each time, or only once the folder has moved.
#[test]
fn what_git_says_of_its_settings_keeps_no_worktree() -> Result<()> {
    for setting in ["old", "sparse", "noted"] {
        let Fixture {
            c, mut w, t, _tmp, ..
        } = fixture()?;
        let path = tree(&w).to_owned();
        let answer = path.join("answer.js");
        private_dir(&path.join("docs"))?;
        fs::write(path.join("docs/guide.md"), "Ask.")?;
        record(&c, &w, &t, "fix: say 42")?;
        let set: &[&str] = match setting {
            "old" => &["config", "core.fsyncObjectFiles", "true"],
            "sparse" => &[
                "sparse-checkout",
                "set",
                "--cone",
                "--sparse-index",
                "tests",
            ],
            _ => &["update-index", "--force-untracked-cache"],
        };
        git(&path, set)?;
        assert!(!dirty(&path)?);
        assert_eq!(why(&w)?, "", "{setting}");
        // It still sees what there is to see.
        let text = fs::read(&answer)?;
        fs::write(&answer, "module.exports = 43")?;
        assert_eq!(why(&w)?, "it holds changes that no commit has", "{setting}");
        fs::write(&answer, text)?;
        assert!(dismiss(&c, &mut w, |_| false)?.exists() && !path.exists());
    }
    Ok(())
}
#[test]
fn a_worktree_that_goes_is_looked_at_again_out_of_its_place() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let (id, path) = (t.s("id"), tree(&w).to_owned());
    let here = path.to_string_lossy().into_owned();
    let commit = record(&c, &w, &t, "fix: say 42")?;
    let own = kept(&path).unwrap();
    let still = || -> Result<()> {
        assert!(path.join("tests/answer.js").exists() && !dirty(&path)?);
        assert!(aside(&c)?.is_empty() && !read(&c, id)?.has("tidied"));
        Ok(())
    };
    // Someone came there since the first look, wrote something, or locked it.
    let e = dismiss(&c, &mut w, |_| true).unwrap_err();
    assert_eq!(e.to_string(), BUSY);
    still()?;
    let writes = |at: &Path| fs::write(at.join("mine.txt"), "Mine").is_err();
    let e = dismiss(&c, &mut w, writes).unwrap_err();
    assert_eq!(e.to_string(), "it holds changes that no commit has");
    fs::remove_file(path.join("mine.txt"))?;
    still()?;
    // Git would forget where they were along with it.
    git(&path, &["switch", "-q", "--detach"])?;
    git(&path, &["commit", "-q", "--allow-empty", "-m", "Mine"])?;
    let e = dismiss(&c, &mut w, |_| false).unwrap_err();
    assert_eq!(e.to_string(), "it is no longer on its branch");
    git(&path, &["switch", "-q", w.s("branch")])?;
    still()?;
    let locks = |_: &Path| git(&root, &["worktree", "lock", &here]).is_err();
    assert!(dismiss(&c, &mut w, locks).is_err());
    git(&root, &["worktree", "unlock", &here])?;
    still()?;
    // Cut short there, it has its place back, be it the next time or as soon as
    // someone asks about the work.
    let folder = path.with_file_name(format!(".gone-{id}-1"));
    for asked in [true, false] {
        let mark = json!({"at":now(),"sha":commit});
        save(&c, &read(&c, id)?.with(json!({ "tidied": mark })))?;
        fs::rename(&path, &folder)?;
        assert_eq!(aside(&c)?, [(id.to_owned(), folder.clone())]);
        if asked {
            again(&c, &t)?
        } else {
            // Nobody can tell while its clone is out of reach.
            let far = root.with_extension("far");
            fs::rename(&root, &far)?;
            assert!(restore(&c, id, &folder).is_err() && folder.exists());
            fs::rename(&far, &root)?;
            assert!(restore(&c, id, &folder)?)
        }
        still()?;
    }
    // Its clone may have been moved and linked again meanwhile.
    let far = root.with_extension("far");
    fs::rename(&path, &folder)?;
    fs::rename(&root, &far)?;
    let moved = far.canonicalize()?;
    save(&c, &read(&c, id)?.with(json!({ "repo": moved })))?;
    assert!(restore(&c, id, &folder)?);
    still()?;
    fs::rename(&far, &root)?;
    save(&c, &w)?;
    git(&root, &["worktree", "repair", &here])?;
    // Once all of it has been looked at, there is nothing to give back, be it cut
    // short before Git forgets it, or as it does.
    for cut in ["before", "as it does", ""] {
        if cut == "before" {
            fs::rename(&path, &folder)?;
            fs::rename(folder.join(".git"), folder.join(".git.gone"))?
        } else {
            let gone = dismiss(&c, &mut w, |_| false)?;
            fs::rename(gone, &folder)?
        }
        if cut == "as it does" {
            private_dir(&own)?;
            fs::write(
                own.join("HEAD"),
                format!("ref: refs/heads/{}\n", w.s("branch")),
            )?
        }
        assert!(!restore(&c, id, &folder)? && folder.join("answer.js").exists());
        assert!(!folder.join(".git").exists() && !path.exists(), "{cut}");
        assert_eq!(aside(&c)?, [(id.to_owned(), folder.clone())]);
        let list = git(&root, &["worktree", "list", "--porcelain"])?;
        assert!(!list.contains(id), "{cut}");
        fs::remove_dir_all(&folder)?;
        save(&c, &w.clone().with(json!({ "tidied": { "sha": commit } })))?;
        again(&c, &t)?;
        w = checked(&c, &t)?;
    }
    Ok(())
}
#[test]
fn a_worktree_taken_aside_keeps_its_link_until_it_was_looked_at() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let (id, path) = (t.s("id"), tree(&w).to_owned());
    record(&c, &w, &t, "fix: say 42")?;
    fs::write(path.join("mine.txt"), "Mine")?;
    let folder = path.with_file_name(format!(".gone-{id}-1"));
    fs::rename(&path, &folder)?;
    // Something else has Git forget it, and nobody can tell any more.
    git(&root, &["worktree", "prune"])?;
    assert!(!restore(&c, id, &folder)? && !path.exists());
    assert!(folder.join(".git").exists() && folder.join("mine.txt").exists());
    Ok(())
}
#[test]
fn a_worktree_gets_its_place_back_before_what_is_left_of_another_goes() -> Result<()> {
    let Fixture {
        c, mut w, t, _tmp, ..
    } = fixture()?;
    let (id, path) = (t.s("id"), tree(&w).to_owned());
    record(&c, &w, &t, "fix: say 42")?;
    // Nobody could delete this one, and the ticket was taken up again since.
    let left = path.with_file_name(format!(".gone-{id}-1"));
    fs::rename(dismiss(&c, &mut w, |_| false)?, &left)?;
    again(&c, &t)?;
    let cut = path.with_file_name(format!(".gone-{id}-2"));
    fs::rename(&path, &cut)?;
    let all = aside(&c)?;
    assert_eq!(
        all.iter().map(|(_, at)| at).collect::<Vec<_>>(),
        [&cut, &left]
    );
    assert!(restore(&c, id, &cut)? && !restore(&c, id, &left)?);
    assert!(path.exists() && left.exists() && sound(&checked(&c, &t)?)?);
    Ok(())
}
#[test]
fn a_ticket_given_back_begins_again_in_another_clone() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        mut t,
        r,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w).to_owned();
    record(&c, &w, &t, "fix: say 42")?;
    fs::write(path.join("answer.js"), "module.exports = 41")?;
    // The project is cloned again in the same place.
    let (old, copy) = (_tmp.path().join("Old"), root.to_string_lossy());
    fs::rename(&root, &old)?;
    git(&old, &["clone", "-q", "--single-branch", ".", &copy])?;
    // What was done is in the former clone: a person says what becomes of it.
    t["state"] = json!("paused");
    assert!(remake(&c, &t)?.is_none());
    for refused in [checked(&c, &t), prepare(&c, &t, &r, false)] {
        let text = refused.unwrap_err().to_string();
        assert!(text.contains(" is no longer at "), "{text}");
    }
    t["state"] = json!("open");
    let w = prepare(&c, &t, &r, false)?;
    assert_eq!(tree(&w), path);
    assert_eq!(at(&path, "HEAD")?, at(&root, "HEAD")?);
    // What nobody had committed is set aside, not thrown away.
    let job = files(jobs::dir(&c, t.s("id"))?)?;
    let kept = job.iter().map(|p| p.join("answer.js"));
    let kept = kept.filter_map(|p| fs::read_to_string(p).ok());
    assert_eq!(kept.collect::<Vec<_>>(), ["module.exports = 41"]);
    Ok(())
}
#[test]
fn a_ticket_cut_as_it_starts_gets_another_worktree() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    let (id, path) = (t.s("id").to_owned(), tree(&w).to_owned());
    let record = jobs::dir(&c, &id)?.join("work.json");
    let name = root.join(".git").join("refs/heads").join(w.s("branch"));
    // The branch as it was made, one that Git cannot read, and none. Then a
    // worktree that was still being made.
    for left in ["made", "empty", "none", "unfinished"] {
        if left == "unfinished" {
            git(&root, &["worktree", "lock", &path.to_string_lossy()])?;
        } else {
            empty_out(&path)?;
            empty_out(&root.join(".git/worktrees"))?
        }
        match left {
            "empty" => fs::write(&name, "")?,
            "none" => fs::remove_file(&name)?,
            _ => {}
        }
        fs::write(&record, "")?;
        let said = remake(&c, &t)?.unwrap();
        assert!(said.ends_with("in another worktree."), "{left}");
        // The base may have moved meanwhile.
        git(&root, &["commit", "--allow-empty", "-m", "Meanwhile"])?;
        w = prepare(&c, &t, &r, false)?;
        assert_eq!(tree(&w), path);
        assert_eq!(at(&path, "HEAD")?, at(&root, "HEAD")?, "{left}");
        assert_eq!(
            fs::read_to_string(path.join("answer.js"))?,
            "module.exports = 40"
        );
    }
    Ok(())
}
#[test]
fn files_that_a_power_cut_emptied_are_put_back() -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    let Fixture {
        c,
        root,
        w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w);
    let say = |name: &str, text: &str| fs::write(path.join(name), text);
    for name in ["a*b.js", "axb.js", "ours.js", "theirs.js"] {
        say(name, "module.exports = 1")?
    }
    let list = |first, last| format!("{first}\n2\n3\n4\n5\n6\n7\n{last}\n");
    say("both.txt", &list("1", "8"))?;
    record(&c, &w, &t, "feat: count")?;
    say("a*b.js", "")?;
    say("axb.js", "module.exports = 2")?;
    say("new.js", "")?;
    let named = |back: &[&str], lost: &[&str]| -> Result<()> {
        assert_eq!(refill(path, true)?, [back, lost, &[]]);
        Ok(())
    };
    named(&["a*b.js"], &["new.js"])?;
    let read = |name: &str| fs::read_to_string(path.join(name));
    assert_eq!(read("a*b.js")?, "module.exports = 1");
    assert_eq!(read("axb.js")?, "module.exports = 2");
    assert_eq!(read("new.js")?, "");
    named(&[], &["new.js"])?;
    // The session was settling the conflicts of its base. Each side has changed a
    // file that the other has removed.
    say("ours.js", "module.exports = 2")?;
    say("both.txt", &list("one", "8"))?;
    fs::remove_file(path.join("theirs.js"))?;
    let here = record(&c, &w, &t, "feat: count twice")?;
    git(path, &["checkout", "--detach", "HEAD~1"])?;
    say("axb.js", "module.exports = 3")?;
    say("theirs.js", "module.exports = 3")?;
    say("both.txt", &list("1", "eight"))?;
    fs::remove_file(path.join("ours.js"))?;
    git(path, &["commit", "-am", "feat: count thrice"])?;
    let other = at(path, "HEAD")?;
    git(path, &["checkout", "--detach", &here])?;
    try_git(path, &["merge", &other])?;
    for name in ["a*b.js", "axb.js", "ours.js", "theirs.js"] {
        say(name, "")?
    }
    named(&["a*b.js", "axb.js", "ours.js", "theirs.js"], &[])?;
    assert!(read("axb.js")?.contains("<<<<<<<"));
    assert_eq!(read("a*b.js")?, "module.exports = 1");
    assert_eq!(read("ours.js")?, "module.exports = 2");
    assert_eq!(read("theirs.js")?, "module.exports = 3");
    // What the session had just put into Git by itself is as empty. An answer
    // that is lost leaves its conflict to settle again, and the merge of a file
    // without any still has both changes.
    let unwrite = |names: &[&str]| -> Result<()> {
        // Git reads again the files that are as recent as its index.
        for name in names {
            let file = fs::File::options().write(true).open(path.join(name))?;
            file.set_modified(std::time::UNIX_EPOCH)?
        }
        git(path, &[&["add", "--"][..], names].concat())?;
        for name in names {
            let object = git(path, &["rev-parse", &format!(":{name}")])?;
            let folder = root.join(".git/objects").join(&object[..2]);
            fs::remove_file(folder.join(&object[2..]))?;
            fs::write(folder.join(&object[2..]), "")?
        }
        Ok(())
    };
    say("axb.js", "module.exports = 'settled'")?;
    unwrite(&["axb.js", "both.txt"])?;
    for name in ["axb.js", "both.txt"] {
        say(name, "")?
    }
    named(&["axb.js", "both.txt"], &[])?;
    assert!(read("axb.js")?.contains("<<<<<<<"));
    assert_eq!(read("both.txt")?, list("one", "eight"));
    // Git goes by no empty index, and waits for whoever held its lock. What the
    // base brings is not undone.
    let index = inside(path, "index")?;
    let stop = |left: &str| -> Result<()> {
        fs::write(&index, left)?;
        Ok(fs::write(index.with_extension("lock"), "")?)
    };
    say("both.txt", "")?;
    stop("")?;
    named(&["both.txt"], &[])?;
    assert_eq!(read("both.txt")?, list("one", "eight"));
    // Once settled, a conflict does not come back.
    say("axb.js", "module.exports = 4")?;
    git(path, &["commit", "-am", "Merge"])?;
    say("axb.js", "")?;
    named(&["axb.js"], &[])?;
    assert_eq!(read("axb.js")?, "module.exports = 4");
    // Nothing was lost of a file that Git has as empty.
    say("axb.js", "module.exports = 5")?;
    say("both.txt", "")?;
    fs::set_permissions(path.join("new.js"), fs::Permissions::from_mode(0o755))?;
    stop("\0\0\0\0")?;
    named(&["both.txt"], &[])?;
    assert_eq!(read("axb.js")?, "module.exports = 5");
    let names = touched(path)?.into_iter().map(|(_, name, _)| name);
    assert_eq!(names.collect::<Vec<_>>(), ["axb.js", "new.js"]);
    // What a partial checkout leaves out was not removed.
    git(path, &["commit", "-am", "feat: count to five"])?;
    git(path, &["sparse-checkout", "set", "--no-cone", "axb.js"])?;
    assert!(!path.join("both.txt").exists());
    stop("")?;
    named(&[], &[])?;
    assert!(!dirty(path)?);
    git(path, &["sparse-checkout", "disable"])?;
    say("axb.js", "module.exports = 'again'")?;
    say("staged.js", "module.exports = 'staged'")?;
    unwrite(&["axb.js", "staged.js"])?;
    for name in ["axb.js", "staged.js"] {
        say(name, "")?
    }
    named(&["axb.js"], &["staged.js"])?;
    assert_eq!(read("axb.js")?, "module.exports = 5");
    // Done again the same way, the work reaches Git.
    say("axb.js", "module.exports = 'again'")?;
    git(path, &["commit", "-am", "feat: count again"])?;
    let kept = |name: &str| git(path, &["show", &format!("HEAD:{name}")]);
    assert_eq!(kept("axb.js")?, "module.exports = 'again'");
    // What it had staged is written again from the files that are still there:
    // with their index, without it, and when another ticket that was cut came
    // back first. Git keeps the ends of lines that it already had.
    say("axb.js", "axb\r\n")?;
    git(path, &["commit", "-am", "feat: write elsewhere"])?;
    git(path, &["config", "core.autocrlf", "input"])?;
    let beside = _tmp.path().join("beside");
    let args = ["worktree", "add", "--detach", &beside.to_string_lossy()];
    git(path, &args)?;
    for cut in ["objects", "index", "another"] {
        fs::write(inside(&beside, "index")?, "")?;
        for name in ["axb.js", "staged.js"] {
            say(name, &format!("{name}\r\n{cut}"))?
        }
        unwrite(&["axb.js", "staged.js"])?;
        match cut {
            "index" => stop("")?,
            "another" => assert!(refill(&beside, true)?[0].is_empty()),
            _ => {}
        }
        named(&[], &[])?;
        stage(path)?;
        git(path, &["commit", "-m", "feat: stage"])?;
        assert_eq!(kept("axb.js")?, format!("axb.js\r\n{cut}"));
        assert_eq!(kept("staged.js")?, format!("staged.js\n{cut}"));
    }
    // Git merges nothing while one of its own references is empty.
    for head in ["MERGE_HEAD", "AUTO_MERGE", "ORIG_HEAD"] {
        fs::write(inside(path, head)?, "")?
    }
    named(&[], &[])?;
    git(&beside, &["commit", "--allow-empty", "-m", "feat: move on"])?;
    git(path, &["merge", "--no-edit", &at(&beside, "HEAD")?])?;
    Ok(())
}
#[test]
fn zeros_that_a_power_cut_left_in_a_file_are_told_from_its_own() -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    let Fixture { c, w, t, _tmp, .. } = fixture()?;
    let path = tree(&w);
    for (name, text) in [
        ("empty.js", ""),
        ("lines.txt", "one\ntwo\nthree\n"),
        ("whole.js", "module.exports = 1\n"),
        ("letters.txt", "D\u{e9}j\u{e0} vu\n"),
        ("locked.js", "module.exports = 2\n"),
        ("record.bin", "ABC\0\0"),
    ] {
        fs::write(path.join(name), text)?
    }
    record(&c, &w, &t, "feat: count")?;
    let (back, lost, short) = (0, 1, 2);
    for (name, before, after, list) in [
        // They took the place of what was being added.
        (
            "answer.js",
            "module.exports = 40\n// Mo\0\0",
            "module.exports = 40\n// Mo",
            Some(short),
        ),
        ("new.md", "One line\n\0", "One line\n", Some(short)),
        ("empty.js", "One\0\0", "One", Some(short)),
        // Git has the rest.
        (
            "lines.txt",
            "one\ntw\0\0\0",
            "one\ntwo\nthree\n",
            Some(back),
        ),
        ("whole.js", "\0\0\0", "module.exports = 1\n", Some(back)),
        // Nobody may write in this one.
        ("locked.js", "modu\0\0", "module.exports = 2\n", Some(back)),
        // Some files have their own.
        ("image.bin", "a\0b\0\0", "a\0b\0\0", None),
        ("record.bin", "ABD\0\0\0", "ABD\0\0\0", None),
        ("record.bin", "\0\0\0\0\0\0", "ABC\0\0", Some(back)),
        ("blank.bin", "\0\0", "\0\0", Some(lost)),
    ] {
        fs::write(path.join(name), before)?;
        if name == "locked.js" {
            fs::set_permissions(path.join(name), fs::Permissions::from_mode(0o444))?
        }
        // Other disks never leave any.
        assert_eq!(refill(path, false)?.concat(), &[] as &[&str], "{name}");
        assert_eq!(fs::read_to_string(path.join(name))?, before);
        let mut named = [vec![], vec![], vec![]];
        if let Some(list) = list {
            named[list].push(name.to_owned())
        }
        assert_eq!(refill(path, true)?, named, "{name}");
        assert_eq!(fs::read_to_string(path.join(name))?, after);
    }
    // A letter may be cut in two.
    let letters = path.join("letters.txt");
    fs::write(&letters, b"D\xc3\xa9j\xc3\0\0")?;
    assert_eq!(refill(path, true)?[back], ["letters.txt"]);
    assert_eq!(fs::read_to_string(letters)?, "D\u{e9}j\u{e0} vu\n");
    let mut disk = Command::new("stat");
    let disk = disk.args(["-f", "-c", "%t"]).arg(path).output()?;
    assert_eq!(zeroes(path), disk.stdout == b"ef53\n");
    Ok(())
}
/// An object that Git had not put on the disk yet.
fn lose(root: &Path, object: &str) -> Result<()> {
    let file = root.join(".git/objects").join(&object[..2]);
    let file = file.join(&object[2..]);
    fs::remove_file(&file)?;
    Ok(fs::write(file, "\0\0\0\0")?)
}
#[test]
fn a_branch_that_a_power_cut_emptied_goes_back_to_its_last_whole_commit() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w).to_owned();
    let commit = |n: i32| -> Result<String> {
        fs::write(path.join("answer.js"), format!("module.exports = {n}"))?;
        git(&path, &["commit", "-am", &format!("feat: say {n}")])?;
        at(&path, "HEAD")
    };
    let here = || -> Result<(String, bool)> { Ok((at(&path, "HEAD")?, dirty(&path)?)) };
    git(&path, &["add", "."])?;
    let first = commit(41)?;
    let last = commit(42)?;
    let branch = format!("refs/heads/{}", w.s("branch"));
    let name = inside(&path, &branch)?;
    let head = inside(&path, "HEAD")?;
    for file in [&name, &head] {
        for left in ["", "\0\0\0\0"] {
            fs::write(file, left)?;
            assert!(checked(&c, &t).is_err());
            // A branch that only had to be named again has lost nothing.
            let said = remake(&c, &t)?.unwrap_or_default();
            assert_eq!(said.contains("last whole commit"), file == &name, "{said}");
            checked(&c, &t)?;
            assert_eq!(here()?, (last.clone(), false));
        }
    }
    // So may the index be, at the same time.
    let index = inside(&path, "index")?;
    fs::write(path.join("answer.js"), "module.exports = 43")?;
    for file in [&name, &index] {
        fs::write(file, "")?
    }
    assert!(remake(&c, &t)?.is_some());
    assert_eq!(here()?, (last.clone(), true));
    git(&path, &["checkout", "--", "answer.js"])?;
    // And what Git wrote once, as it made the worktree.
    for file in ["commondir", "gitdir"] {
        let file = index.with_file_name(file);
        let text = fs::read(&file)?;
        fs::write(&file, "")?;
        assert!(!sound(&w)?);
        assert!(mend(&path, &w)?.is_none());
        assert_eq!(fs::read(&file)?, text);
    }
    assert!(!dirty(tree(&checked(&c, &t)?))?);
    // A commit that they took back is not the last one, whatever Relais notes.
    let back = commit(43)?;
    git(&path, &["reset", "--hard", "HEAD~1"])?;
    fs::write(&name, "")?;
    w["handed"] = json!({ "sha": back });
    assert!(mend(&path, &w)?.is_some());
    assert_eq!(here()?, (last.clone(), false));
    // Git may have lost what it notes of a branch. It also notes what the worktree
    // was on, and Relais has notes of its own.
    let logs = [format!("logs/{branch}"), "logs/HEAD".to_owned()];
    w["handed"] = json!({ "sha": first });
    for (gone, was) in [(1, (last, false)), (2, (first, true))] {
        for log in &logs[..gone] {
            fs::write(inside(&path, log)?, "\0\0")?
        }
        fs::write(&name, "")?;
        assert!(mend(&path, &w)?.is_some());
        assert_eq!(here()?, was);
    }
    // A commit that was not on the disk yet leaves its files.
    let last = commit(43)?;
    lose(&root, &commit(44)?)?;
    assert!(checked(&c, &t).is_ok() && dirty(&path).is_err());
    assert!(remake(&c, &t)?.is_some());
    assert_eq!(here()?, (last.clone(), true));
    let text = fs::read_to_string(path.join("answer.js"))?;
    assert_eq!(text, "module.exports = 44");
    // So does one whose files Git cannot list.
    commit(45)?;
    lose(&root, &git(&path, &["rev-parse", "HEAD:"])?)?;
    assert!(remake(&c, &t)?.is_some());
    assert_eq!(here()?, (last, true));
    // A file that is still there gives its object back, and nobody holds the locks
    // that were left.
    let last = commit(46)?;
    lose(&root, &git(&path, &["rev-parse", "HEAD:answer.js"])?)?;
    for file in [&name, &head] {
        fs::write(file.with_extension("lock"), "")?
    }
    assert!(mend(&path, &w)?.is_none());
    assert_eq!(here()?, (last, false));
    // Someone who has put this worktree on a commit of their choice stays there,
    // and finds the branch again. One that they removed does not come back.
    let last = commit(47)?;
    git(&path, &["checkout", "--detach", "HEAD~1"])?;
    let there = at(&path, "HEAD")?;
    fs::write(&name, "")?;
    assert!(remake(&c, &t)?.is_some());
    assert_eq!(here()?, (there, false));
    assert_eq!(at(&path, &branch)?, last);
    git(&path, &["branch", "-D", w.s("branch")])?;
    assert!(mend(&path, &w)?.is_none());
    assert_eq!(rev(&path, &branch)?, "");
    Ok(())
}
/// A commit named after the file that it adds.
fn adds(path: &Path, name: &str) -> Result<String> {
    fs::write(path.join(name), name)?;
    git(path, &["add", "."])?;
    git(path, &["commit", "-m", name])?;
    at(path, "HEAD")
}
#[test]
fn a_worktree_cut_as_someone_moves_its_commits_waits_for_them() -> Result<()> {
    let Fixture { c, w, t, _tmp, .. } = fixture()?;
    let path = tree(&w).to_owned();
    for name in ["one", "two", "three"] {
        adds(&path, name)?;
    }
    let (head, last) = (inside(&path, "HEAD")?, at(&path, "HEAD")?);
    let waits = || -> Result<()> {
        let was = fs::read_to_string(&head)?;
        fs::write(&head, "")?;
        assert!(remake(&c, &t)?.is_none());
        assert_eq!(
            rev(&path, was.trim_end().trim_start_matches("ref: "))?,
            at(&path, "HEAD")?
        );
        let refused = checked(&c, &t).unwrap_err().to_string();
        assert_eq!(refused, "Work branch changed");
        Ok(())
    };
    // A rebase that has one commit left to take.
    git(&path, &["config", "core.editor", "true"])?;
    let go = _tmp.path().join("go");
    let once = format!("test -e '{}'", go.display());
    assert!(git(&path, &["rebase", "--exec", &once, "HEAD~2"]).is_err());
    waits()?;
    fs::write(go, "")?;
    git(&path, &["rebase", "--continue"])?;
    checked(&c, &t)?;
    assert_eq!((at(&path, "HEAD")?, dirty(&path)?), (last, false));
    // Another branch, on the same commit or not.
    for (name, from) in [("beside", "HEAD"), ("elsewhere", "HEAD~1")] {
        git(&path, &["checkout", "-b", name, from])?;
        waits()?
    }
    Ok(())
}
/// A rebase that makes the last two commits again. It waits for this file before
/// it takes the second one.
fn rebase(path: &Path, go: &Path) -> Result<String> {
    let once = format!("test -e '{}'", go.display());
    let how = ["-c", "user.name=Other", "rebase", "--no-ff", "--exec"];
    git(path, &[&how[..], &[once.as_str(), "HEAD~2"]].concat())
}
#[test]
fn a_rebase_whose_last_commit_was_lost_can_be_given_up() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let (path, go) = (tree(&w).to_owned(), _tmp.path().join("go"));
    let one = adds(&path, "one")?;
    adds(&path, "two")?;
    let last = adds(&path, "three")?;
    assert!(rebase(&path, &go).is_err());
    let (head, step) = (inside(&path, "HEAD")?, at(&path, "HEAD")?);
    lose(&root, &step)?;
    for left in ["", step.as_str()] {
        fs::write(&head, left)?;
        assert!(remake(&c, &t)?.unwrap().contains("the one before"));
        assert_eq!(at(&path, "HEAD")?, one);
        let refused = checked(&c, &t).unwrap_err().to_string();
        assert_eq!(refused, "Work branch changed");
    }
    git(&path, &["rebase", "--abort"])?;
    checked(&c, &t)?;
    assert_eq!((at(&path, "HEAD")?, dirty(&path)?), (last, false));
    Ok(())
}
#[test]
fn a_branch_lost_during_a_rebase_is_where_git_looks_for_it() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        _tmp,
        ..
    } = fixture()?;
    let (path, go) = (tree(&w).to_owned(), _tmp.path().join("go"));
    adds(&path, "one")?;
    adds(&path, "two")?;
    let last = adds(&path, "three")?;
    let branch = format!("refs/heads/{}", w.s("branch"));
    let (name, log) = (
        inside(&path, &branch)?,
        inside(&path, &format!("logs/{branch}"))?,
    );
    git(&path, &["config", "core.editor", "true"])?;
    assert!(rebase(&path, &go).is_err());
    // The end of its log is lost with it: Git compares it with its own note.
    let text = fs::read_to_string(&log)?;
    let (before, _) = text.trim_end().rsplit_once('\n').unwrap();
    fs::write(&log, format!("{before}\n"))?;
    fs::write(&name, "")?;
    assert!(remake(&c, &t)?.is_some());
    assert_eq!(at(&path, &branch)?, last);
    fs::write(&go, "")?;
    git(&path, &["rebase", "--continue"])?;
    checked(&c, &t)?;
    let made = at(&path, "HEAD")?;
    // So is the commit that this note names.
    git(&path, &["reset", "--hard", &last])?;
    fs::remove_file(&go)?;
    assert!(rebase(&path, &go).is_err());
    lose(&root, &last)?;
    assert!(mend(&path, &w)?.is_some());
    assert_eq!(at(&path, &branch)?, made);
    git(&path, &["rebase", "--abort"])?;
    checked(&c, &t)?;
    assert_eq!((at(&path, "HEAD")?, dirty(&path)?), (made.clone(), false));
    // That of another branch says nothing of this one.
    git(&path, &["checkout", "-b", "attempt"])?;
    adds(&path, "four")?;
    let other = adds(&path, "five")?;
    assert!(rebase(&path, &go).is_err());
    fs::write(&name, "")?;
    assert!(mend(&path, &w)?.is_some());
    assert_eq!(at(&path, &branch)?, made);
    git(&path, &["rebase", "--abort"])?;
    assert_eq!(at(&path, "refs/heads/attempt")?, other);
    Ok(())
}
#[test]
fn a_rebase_that_ended_just_before_a_power_cut_goes_on_from_the_branch() -> Result<()> {
    let Fixture { c, w, t, _tmp, .. } = fixture()?;
    let (path, go) = (tree(&w).to_owned(), _tmp.path().join("go"));
    adds(&path, "one")?;
    adds(&path, "two")?;
    let last = adds(&path, "three")?;
    let branch = format!("refs/heads/{}", w.s("branch"));
    let (head, name) = (inside(&path, "HEAD")?, inside(&path, &branch)?);
    let logs = [
        inside(&path, "logs/HEAD")?,
        inside(&path, &format!("logs/{branch}"))?,
    ];
    let here = || -> Result<(String, bool)> { Ok((at(&path, "HEAD")?, dirty(&path)?)) };
    git(&path, &["config", "core.editor", "true"])?;
    assert!(rebase(&path, &go).is_err());
    let before = [fs::read(&logs[0])?, fs::read(&logs[1])?];
    fs::write(&go, "")?;
    git(&path, &["rebase", "--continue"])?;
    checked(&c, &t)?;
    // Nothing of its end was on the disk, in what Git notes either.
    for (log, text) in logs.iter().zip(before) {
        fs::write(log, text)?
    }
    for file in [&head, &name] {
        fs::write(file, "")?
    }
    assert!(remake(&c, &t)?.is_some());
    checked(&c, &t)?;
    assert_eq!(here()?, (last, false));
    // Only one of the two may have kept the last commit.
    for (log, name) in logs.iter().zip(["four", "five"]) {
        let before = fs::read(log)?;
        let last = adds(&path, name)?;
        fs::write(log, before)?;
        fs::write(&head, "")?;
        assert!(remake(&c, &t)?.is_none());
        checked(&c, &t)?;
        assert_eq!(here()?, (last, false));
    }
    Ok(())
}
#[test]
fn a_commit_is_noted_before_its_worktree_is_set_up() -> Result<()> {
    let Fixture {
        c,
        mut w,
        mut t,
        mut r,
        stop,
        _tmp,
        ..
    } = fixture()?;
    // Cut while this lasts, the work goes on without another session.
    let (noted, seen) = (jobs::dir(&c, t.s("id"))?, _tmp.path().join("seen.json"));
    let copy = format!("cp '{}/work.json' '{}'", noted.display(), seen.display());
    r.merge(json!({"sandbox":"trusted","prepare":copy}));
    t["proof"] = json!("regression");
    w["handed"] = json!({"summary":"Done"});
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let proof = check_work(&c, &mut w, &t, &r, true, &stop)?;
    assert_eq!(read_json(&seen, V::Null)?["handed"]["sha"], proof["sha"]);
    // One that changes nothing would only stop there again.
    git(tree(&w), &["read-tree", "--reset", "-u", w.s("base")])?;
    let refused = check_work(&c, &mut w, &t, &r, true, &stop).unwrap_err();
    assert_eq!(refused.to_string(), "No changes to verify");
    assert!(!read(&c, t.s("id"))?.has("handed"));
    Ok(())
}
#[test]
fn a_mark_tells_whether_the_machine_went_down() -> Result<()> {
    let (_tmp, c) = isolated()?;
    let t = json!({"id":"R-AABBCC0000","project":"shop"});
    let (id, path) = (t.s("id"), jobs::marker(&c, t.s("id"))?);
    assert!(!jobs::unplugged(&c, id)?);
    let lock = jobs::Lock::take(&c, &t, false)?;
    let mark = read_json(&path, V::Null)?;
    assert!(jobs::alive(&mark) && !jobs::unplugged(&c, id)?);
    // The same process, as another run of the machine would have left it.
    let before = mark.clone().with(json!({"boot":"before"}));
    write_json(&path, &before)?;
    assert!(!jobs::alive(&before) && jobs::unplugged(&c, id)?);
    // An earlier release did not say it, and a cut may leave only the name.
    let mut silent = mark;
    silent.without(&["boot"]);
    write_json(&path, &silent)?;
    assert!(jobs::alive(&silent) && !jobs::unplugged(&c, id)?);
    for left in ["", "\0\0\0\0"] {
        fs::write(&path, left)?;
        assert!(jobs::unplugged(&c, id)? && jobs::running(&c, id)?.is_null());
        // What someone has set is never taken for a default.
        assert!(read_settings(&path, V::Null).is_err());
    }
    drop(lock);
    Ok(())
}
#[test]
fn what_relais_commits_is_put_on_the_disk() -> Result<()> {
    let Fixture { root, _tmp, .. } = fixture()?;
    let flushed = |args: &[&str]| -> Result<bool> {
        let log = _tmp.path().join("trace");
        let mut cmd = command(&root);
        let out = cmd.args(args).env("GIT_TRACE2_EVENT", &log).output()?;
        ensure!(out.status.success(), "{args:?}");
        let text = fs::read_to_string(&log)?;
        fs::remove_file(log)?;
        Ok(text.contains("hardware-flush"))
    };
    assert!(flushed(&["commit", "--allow-empty", "-m", "Work"])?);
    // Ahead of its files, a branch would be undone by them after a power cut.
    assert!(!flushed(&["branch", "kept"])?);
    assert!(!flushed(&["status"])?);
    Ok(())
}
#[test]
fn red_green_and_integration_preserve_local_edits() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        r,
        t,
        stop,
        _tmp,
    } = fixture()?;
    let initial = at(&root, "HEAD")?;
    fs::write(root.join("answer.js"), "uncommitted notes")?;
    red(&c, &mut w, &t, &r, &stop)?;
    // A power cut can take the record of this step, and leave its commit.
    let noted = w["red"].clone();
    w.without(&["red"]);
    red(&c, &mut w, &t, &r, &stop)?;
    assert_eq!(w["red"], noted);
    // With another test written since, both are kept.
    w.without(&["red"]);
    fs::write(tree(&w).join("tests/more.js"), "process.exit(1)")?;
    red(&c, &mut w, &t, &r, &stop)?;
    assert_eq!(
        w["red"]["files"],
        json!(["tests/answer.js", "tests/more.js"])
    );
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let proof = check_work(&c, &mut w, &t, &r, true, &stop)?;
    assert_eq!(proof["gates"], json!(["check", "regression"]));
    fs::write(tree(&w).join("tests/answer.js"), "process.exit(0)")?;
    assert!(check_work(&c, &mut w, &t, &r, true, &stop)
        .unwrap_err()
        .to_string()
        .contains("frozen"));
    let commit = proof.s("sha");
    assert!(assert_clean(&c, &w, commit).is_err());
    assert!(integrate(&c, &w, commit, false).is_err());
    git(tree(&w), &["restore", "tests/answer.js"])?;
    assert!(integrate(&c, &w, commit, false)?);
    assert!(integrate(&c, &w, commit, false)?);
    assert_eq!(at(&root, &integration("shop")?)?, commit);
    assert_eq!(at(&root, "HEAD")?, initial);
    assert_eq!(
        fs::read_to_string(root.join("answer.js"))?,
        "uncommitted notes"
    );
    Ok(())
}
#[test]
fn advance_requires_fresh_proof() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        r,
        t,
        stop,
        _tmp,
    } = fixture()?;
    red(&c, &mut w, &t, &r, &stop)?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let proof = check_work(&c, &mut w, &t, &r, true, &stop)?;
    git(
        &root,
        &["commit", "--allow-empty", "-m", "Simultaneous change"],
    )?;
    assert!(!integrate(&c, &w, proof.s("sha"), false)?);
    let mut fresh = prepare(&c, &t, &r, false)?;
    let next = check_work(&c, &mut fresh, &t, &r, true, &stop)?;
    assert_ne!(proof["sha"], next["sha"]);
    assert!(integrate(&c, &fresh, next.s("sha"), false)?);
    Ok(())
}
#[test]
fn invalid_command_and_passing_test_are_not_red() -> Result<()> {
    let Fixture {
        c,
        mut w,
        r,
        t,
        stop,
        _tmp,
        ..
    } = fixture()?;
    for (command, error) in [
        ("this-command-does-not-exist", "unavailable"),
        ("true", "already passes"),
    ] {
        let r = r.clone().with(json!({"check":command}));
        assert!(red(&c, &mut w, &t, &r, &stop)
            .unwrap_err()
            .to_string()
            .contains(error));
    }
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    assert!(red(&c, &mut w, &t, &r, &stop)
        .unwrap_err()
        .to_string()
        .contains("Only test changes"));
    Ok(())
}
#[test]
fn what_tests_read_is_kept_with_them_and_never_run() -> Result<()> {
    let r = defaults();
    for path in [
        "test/answer.test.cjs",
        "tests/unit/answer.js",
        "src/answer_test.go",
        "app/test_answer.py",
        "spec/models/user_spec.rb",
        "db/tests/orders.test.sql",
    ] {
        assert!(is_test(path, &r) && runs_as_test(path, &r), "{path}");
    }
    for path in [
        "test/fixtures/page.md",
        "test/fixtures/broken.test.js",
        "pkg/tests/testdata/input.go",
        "test/values.JSON",
        "tests/orders.sql",
        "tests/__snapshots__/list.test.ts.snap",
        "tests/conftest.py",
        "tests/.gitkeep",
        "tsconfig.spec.json",
    ] {
        assert!(is_test(path, &r) && !runs_as_test(path, &r), "{path}");
    }
    assert!(!runs_as_test("src/fixtures.ts", &r));
    let charts = json!({"tests":["tests","*_test.yaml"]});
    assert!(runs_as_test("chart/tests/pod_test.yaml", &charts));
    assert!(!runs_as_test("chart/tests/values.yaml", &charts));
    let Fixture {
        c,
        mut w,
        r,
        t,
        stop,
        _tmp,
        ..
    } = fixture()?;
    let r = r.with(json!({"check":"echo given {tests}; exit 1"}));
    let dir = tree(&w).join("tests");
    fs::rename(dir.join("answer.js"), dir.join("page.md"))?;
    // The whole suite passes with this page: it shows nothing.
    let refused = red(&c, &mut w, &t, &r, &stop).unwrap_err().to_string();
    assert!(refused.contains("already passes"), "{refused}");
    fs::write(dir.join("answer.js"), "process.exit(1)")?;
    let said = red(&c, &mut w, &t, &r, &stop)?;
    assert!(said.contains("given tests/answer.js"), "{said}");
    assert!(!said.contains("page.md"), "{said}");
    let kept = json!(["tests/answer.js", "tests/page.md"]);
    assert_eq!(w["red"]["files"], kept);
    Ok(())
}
#[test]
fn sandbox_mounts_only_matching_ignored_dependencies() -> Result<()> {
    if !process::sandbox()? {
        return Ok(());
    }
    let Fixture {
        c,
        root,
        w,
        mut r,
        stop,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w);
    let ok = execute(
        &c,
        &w,
        &r,
        &format!(
            r#"test ! -e "{}" && ! printenv RELAIS_HOME && test ! -s .git && test ! -e /home/other && touch ok"#,
            c.home.display()
        ),
        "isolation",
        &stop,
        None,
    )?;
    assert!(ok.ok, "{}", ok.tail);
    for f in [
        "package.json",
        "package-lock.json",
        "composer.json",
        "composer.lock",
    ] {
        fs::write(path.join(f), "{}\n")?
    }
    fs::write(path.join(".gitignore"), "node_modules/\nvendor/\n")?;
    git(path, &["add", "."])?;
    git(path, &["commit", "-m", "Manifests"])?;
    git(&root, &["merge", "--ff-only", w.s("branch")])?;
    private_dir(&root.join("node_modules/mini"))?;
    let lib = root.join("node_modules/mini/index.js");
    fs::write(&lib, "module.exports = 2")?;
    private_dir(&root.join("vendor"))?;
    fs::write(root.join("vendor/test.txt"), "test")?;
    assert!(
        execute(
            &c,
            &w,
            &r,
            "test ! -e node_modules/mini/index.js && test ! -e vendor/test.txt",
            "private",
            &stop,
            None
        )?
        .ok
    );
    let missing = execute(&c, &w, &r, "mini", "private", &stop, None).err();
    let missing = missing.unwrap().to_string();
    assert!(
        missing.contains("unavailable") && missing.ends_with("init --deps node_modules,vendor"),
        "{missing}"
    );
    r["deps"] = json!(["node_modules", "vendor"]);
    let run = |cmd| execute(&c, &w, &r, cmd, "deps", &stop, None);
    let outcome = run(
        r#"node -e "require('assert').equal(require('mini')+require('./answer'),42)"
test "$(cat vendor/test.txt)" = test
! touch vendor/unexpected
! touch node_modules/mini/index.js"#,
    )?;
    assert!(outcome.ok, "{}", outcome.tail);
    assert_eq!(fs::read_to_string(lib)?, "module.exports = 2");
    assert!(!dirty(&root)?);
    fs::write(path.join("package-lock.json"), "changed\n")?;
    assert!(run("true")
        .err()
        .unwrap()
        .to_string()
        .contains("do not match"));
    fs::write(path.join("package-lock.json"), "{}\n")?;
    private_dir(&path.join("vendor"))?;
    fs::write(path.join("vendor/local.txt"), "do not hide")?;
    assert!(run("true")
        .err()
        .unwrap()
        .to_string()
        .contains("empty or absent"));
    Ok(())
}
#[test]
fn mounted_dependencies_only_ask_for_the_same_packages_and_a_free_place() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        mut r,
        t,
        stop,
        _tmp,
    } = fixture()?;
    // Judged before any command runs: no sandbox is needed here.
    r.merge(json!({"sandbox":"linux","deps":["node_modules"]}));
    let t = t.with(json!({"proof":"regression"}));
    let path = tree(&w).to_owned();
    let write = |dir: &Path, version: &str, mini: &str| -> Result<()> {
        let own = json!({"version":version,"dependencies":{"mini":mini}});
        let lock = json!({"version":version,"packages":{"":own,"packages/ui":{"version":version},
            "node_modules/mini":{"version":mini}}});
        let manifest = own.with(json!({"scripts":{"release":version}}));
        fs::write(dir.join("package.json"), manifest.to_string())?;
        fs::write(dir.join("package-lock.json"), lock.to_string())?;
        Ok(())
    };
    write(&path, "1.0.0", "2.0.0")?;
    fs::write(path.join(".gitignore"), "node_modules/\n")?;
    let base = snapshot(&c, &w, "Manifests")?;
    w["base"] = json!(base);
    git(&root, &["merge", "--ff-only", &base])?;
    assert!(mountable(&root).is_empty());
    private_dir(&root.join("node_modules/mini"))?;
    fs::write(root.join("node_modules/mini/index.js"), "")?;
    assert_eq!(mountable(&root), ["node_modules"]);
    // The checks would ask for this other lock file in the worktree too.
    fs::write(root.join("yarn.lock"), "")?;
    assert!(mountable(&root).is_empty());
    fs::remove_file(root.join("yarn.lock"))?;
    // A new script and a new version of the project install nothing else.
    write(&path, "1.1.0", "2.0.0")?;
    assert_eq!(dependencies(&w, &r)?.len(), 3);
    write(&path, "1.1.0", "2.1.0")?;
    let said = dependencies(&w, &r).unwrap_err().to_string();
    assert!(said.contains("verify package.json. ") && said.contains("init --no-deps"));
    // Work that asks for them can be taken up again, to finish or undo it.
    setup(&c, &mut w, &r, &stop)?;
    // What is in the way goes back to whoever put it there, before any commit.
    let own = path.join("node_modules");
    private_dir(&own)?;
    fs::write(own.join("tool.js"), "")?;
    let mut refused = || {
        let said = check_work(&c, &mut w, &t, &r, true, &stop).unwrap_err();
        assert!(said.to_string().starts_with("Failed check · "), "{said}");
        setup(&c, &mut w, &r, &stop)
    };
    refused()?;
    fs::remove_dir_all(&own)?;
    std::os::unix::fs::symlink(root.join("node_modules"), &own)?;
    refused()?;
    fs::remove_file(&own)?;
    assert_eq!(at(&path, "HEAD")?, base);
    // Here the project folder is the one that asks for others.
    git(&path, &["restore", "."])?;
    setup(&c, &mut w, &r, &stop)?;
    write(&root, "1.0.0", "3.0.0")?;
    assert!(setup(&c, &mut w, &r, &stop).is_err());
    Ok(())
}
#[test]
fn a_branch_that_another_ticket_brings_in_is_waited_for() -> Result<()> {
    let Fixture { _tmp, root, .. } = fixture()?;
    let origin = _tmp.path().join("origin.git");
    let origin = origin.to_string_lossy();
    git(&root, &["init", "--bare", "-q", "-b", "main", &origin])?;
    git(&root, &["remote", "add", "origin", &origin])?;
    git(&root, &["push", "-q", "origin", "main"])?;
    git(&root, &["update-ref", "-d", "refs/remotes/origin/main"])?;
    // The other one is writing it.
    let lock = root.join(".git/refs/remotes/origin/main.lock");
    fs::create_dir_all(lock.parent().unwrap())?;
    fs::write(&lock, "")?;
    let other = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        fs::remove_file(lock)
    });
    fetch(&root, "main")?;
    other.join().unwrap()?;
    assert_eq!(rev(&root, "refs/remotes/origin/main")?, at(&root, "main")?);
    Ok(())
}
#[test]
fn a_worktree_that_another_command_of_git_deletes_as_it_begins_is_made_again() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().join("project");
    fs::create_dir(&root)?;
    git(&root, &["init", "-q", "-b", "main"])?;
    let named = ["-c", "user.name=Test", "-c", "user.email=test@localhost"];
    let commit = ["commit", "-q", "--allow-empty", "-m", "One"];
    git(&root, &[&named[..], &commit].concat())?;
    // Git cannot write there what it has to keep of it.
    let records = root.join(".git/worktrees");
    fs::write(&records, "")?;
    let other = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        fs::remove_file(records)
    });
    let copy = tmp.path().join("copy");
    add_worktree(&root, &["--detach", &copy.to_string_lossy(), "main"])?;
    other.join().unwrap()?;
    assert_eq!(at(&copy, "HEAD")?, at(&root, "main")?);
    Ok(())
}
/// Built on the ticket of the fixture, which has this commit.
fn on(sha: &str) -> Under {
    Under {
        sha: sha.into(),
        ids: vec!["R-AABBCC0000".into()],
        gone: vec![],
    }
}
/// Built on what is left, once those were withdrawn.
fn without(gone: &[&str], left: Under) -> Under {
    let gone = gone.iter().map(|id| id.to_string()).collect();
    Under { gone, ..left }
}
#[test]
fn a_ticket_starts_from_one_that_has_not_landed() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let first = snapshot(&c, &w, "First")?;
    // The project goes on meanwhile.
    fs::write(root.join("other.js"), "module.exports = 1")?;
    git(&root, &["add", "other.js"])?;
    git(&root, &["commit", "-m", "Other"])?;
    let main = at(&root, "main")?;
    let next = t.clone().with(json!({"id":"R-AABBCC0001"}));
    let own = prepare_on(&c, &next, &r, true, &on(&first))?;
    let path = tree(&own).to_owned();
    let has = |one: &str| ancestor(&path, one, "HEAD");
    assert!(has(&first)? && has(&main)?);
    assert_eq!(ground(&own), main);
    assert!(changes(&path, own.s("base"))?.is_empty());
    let whole = stacked(&root, &[&first, &main])?;
    assert_eq!(whole.as_deref(), Some(own.s("base")));
    // Asked for again, nothing moves.
    let same = prepare_on(&c, &next, &r, true, &on(&first))?;
    assert_eq!(same["base"], own["base"]);
    // Only its own change is told, also once what it is built on is corrected.
    fs::write(path.join("twice.js"), "module.exports = 84")?;
    snapshot(&c, &own, "Second")?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 6 * 7")?;
    let again = snapshot(&c, &w, "First, corrected")?;
    let own = prepare_on(&c, &next, &r, true, &on(&again))?;
    assert!(has(&again)?);
    assert_eq!(
        fs::read_to_string(path.join("answer.js"))?,
        "module.exports = 6 * 7"
    );
    assert_eq!(changes(&path, own.s("base"))?, ["twice.js"]);
    assert_eq!(ground(&own), main);
    // Nor does the other one come back with it once it has landed, whatever the
    // commit that brought it there.
    git(&root, &["merge", "--squash", &again])?;
    git(&root, &["commit", "-m", "Squashed"])?;
    let main = at(&root, "main")?;
    let own = prepare(&c, &next, &r, true)?;
    assert!(has(&main)?);
    assert_eq!(changes(&path, own.s("base"))?, ["twice.js"]);
    assert_eq!(changes(&path, &main)?, ["twice.js"]);
    assert_eq!(ground(&own), main);
    Ok(())
}
#[test]
fn what_was_withdrawn_is_taken_out_of_the_work_built_on_it() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let first = snapshot(&c, &w, "First")?;
    let next = t.with(json!({"id":"R-AABBCC0001"}));
    let own = prepare_on(&c, &next, &r, true, &on(&first))?;
    let path = tree(&own).to_owned();
    fs::write(path.join("twice.js"), "module.exports = 84")?;
    snapshot(&c, &own, "Second")?;
    // No session has anything to do for it.
    let gone = without(&["R-AABBCC0000"], Under::default());
    let own = prepare_on(&c, &next, &r, false, &gone)?;
    let main = at(&root, "main")?;
    assert_eq!(changes(&path, &main)?, ["twice.js"]);
    assert_eq!(changes(&path, own.s("base"))?, ["twice.js"]);
    assert_eq!(own["on"], json!({"ids":[],"sha":"","ground":main}));
    assert_eq!(own["withdrawn"], json!({"ids":["R-AABBCC0000"]}));
    assert!(!opens(&own) && unsettled(&own).contains("only has what the base has"));
    // Nothing is left to do for it.
    let head = at(&path, "HEAD")?;
    prepare(&c, &next, &r, true)?;
    assert_eq!(at(&path, "HEAD")?, head);
    Ok(())
}
#[test]
fn what_was_withdrawn_after_a_conflict_waits_for_a_session() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let first = snapshot(&c, &w, "First")?;
    let named = |id: &str| t.clone().with(json!({ "id": id }));
    let (two, three) = ("R-AABBCC0001", "R-AABBCC0002");
    let under = on(&first);
    let middle = prepare_on(&c, &named(two), &r, true, &under)?;
    fs::write(tree(&middle).join("twice.js"), "module.exports = 84")?;
    let second = snapshot(&c, &middle, "Second")?;
    let both = Under {
        sha: second.clone(),
        ids: vec![two.into(), "R-AABBCC0000".into()],
        gone: vec![],
    };
    let last = named(three);
    let own = prepare_on(&c, &last, &r, true, &both)?;
    let path = tree(&own).to_owned();
    fs::write(path.join("more.js"), "module.exports = 1")?;
    snapshot(&c, &own, "Third")?;
    // Its session settles what the first one and the base both change.
    fs::write(root.join("answer.js"), "module.exports = 41")?;
    git(&root, &["commit", "-am", "Elsewhere"])?;
    let main = at(&root, "main")?;
    let mut own = prepare_on(&c, &last, &r, true, &both)?;
    assert_eq!(conflicted(&own), ["answer.js"]);
    fs::write(path.join("answer.js"), "module.exports = 41 + 1")?;
    let settled = snapshot(&c, &own, "Settled")?;
    own.without(&["conflicts"]);
    save(&c, &own)?;
    // Git cannot tell any more what came from there: nobody else takes it out.
    let gone = without(&[two], under);
    let e = prepare_on(&c, &last, &r, false, &gone).unwrap_err();
    assert!(e.to_string().starts_with(STAYS), "{e}");
    assert_eq!(read(&c, three)?["on"]["sha"], second);
    let own = prepare_on(&c, &last, &r, true, &gone)?;
    assert_eq!(own["withdrawn"], json!({"ids":[two],"sha":second}));
    assert_eq!(own["on"]["sha"], first);
    // What the first one brought is not shown with it.
    let shows = format!("git diff {first}...{second}");
    assert!(opens(&own) && unsettled(&own).contains(&shows));
    // Landed in another form instead, what the base has of it stays.
    assert!(unsettled(&own).contains("take out those that the base does not have"));
    let brought = git(
        &path,
        &["diff", "--name-only", &format!("{first}...{second}")],
    )?;
    assert_eq!(brought, "twice.js");
    // Withdrawn before a session has come to it, the first one goes too.
    let gone = without(&["R-AABBCC0000"], Under::default());
    let own = prepare_on(&c, &last, &r, true, &gone)?;
    let all = json!({"ids":[two,"R-AABBCC0000"],"sha":second});
    assert_eq!(own["withdrawn"], all);
    assert!(unsettled(&own).contains(&format!("git diff {main}...{second}")));
    assert_eq!(at(&path, "HEAD")?, settled);
    // Nobody lands it without a session, even with nothing else to take in.
    let e = prepare(&c, &last, &r, false).unwrap_err();
    assert!(e.to_string().starts_with(STAYS), "{e}");
    // The base may move again in the meantime: it is still to be done.
    fs::write(root.join("other.js"), "module.exports = 1")?;
    git(&root, &["add", "other.js"])?;
    git(&root, &["commit", "-m", "Other"])?;
    assert!(prepare(&c, &last, &r, false).is_err());
    assert_eq!(prepare(&c, &last, &r, true)?["withdrawn"], all);
    Ok(())
}
#[test]
fn what_was_withdrawn_is_told_once_what_is_left_of_it_has_come() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let first = snapshot(&c, &w, "First")?;
    let named = |id: &str| t.clone().with(json!({ "id": id }));
    let (two, last) = ("R-AABBCC0001", named("R-AABBCC0002"));
    let middle = prepare_on(&c, &named(two), &r, true, &on(&first))?;
    fs::write(tree(&middle).join("twice.js"), "module.exports = 84")?;
    let second = snapshot(&c, &middle, "Second")?;
    let both = Under {
        sha: second.clone(),
        ids: vec![two.into(), "R-AABBCC0000".into()],
        gone: vec![],
    };
    let own = prepare_on(&c, &last, &r, true, &both)?;
    let path = tree(&own).to_owned();
    fs::write(path.join("more.js"), "module.exports = 1")?;
    snapshot(&c, &own, "Third")?;
    // The second one is withdrawn. The first one is corrected where the base
    // moves too, which comes first.
    fs::write(root.join("answer.js"), "module.exports = 41")?;
    git(&root, &["commit", "-am", "Elsewhere"])?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 6 * 7")?;
    let again = snapshot(&c, &w, "First, corrected")?;
    let mut own = prepare_on(&c, &last, &r, true, &without(&[two], on(&again)))?;
    assert_eq!(conflicted(&own), ["answer.js"]);
    assert_eq!(own["on"]["sha"], second);
    assert!(opens(&own) && !unsettled(&own).contains("git diff"));
    fs::write(path.join("answer.js"), "module.exports = 41 + 1")?;
    snapshot(&c, &own, "Settled")?;
    settled(&mut own);
    assert!(!opens(&own));
    save(&c, &own)?;
    // Nothing names it any more, and it is still to be taken out.
    let mut own = prepare_on(&c, &last, &r, true, &on(&again))?;
    assert_eq!(own["on"]["sha"], again);
    assert_eq!(own["withdrawn"], json!({"ids":[two],"sha":second}));
    let shows = format!("{again}...{second}");
    assert!(opens(&own) && unsettled(&own).contains(&shows));
    assert_eq!(git(&path, &["diff", "--name-only", &shows])?, "twice.js");
    settled(&mut own);
    assert!(!own.has("withdrawn"));
    Ok(())
}
#[test]
fn what_was_handed_in_goes_on_from_the_base_that_came_in() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let commit = snapshot(&c, &w, "Done")?;
    w["handed"] = json!({"summary":"Done","sha":commit});
    save(&c, &w)?;
    fs::write(root.join("other.js"), "module.exports = 1")?;
    git(&root, &["add", "other.js"])?;
    git(&root, &["commit", "-m", "Other"])?;
    let own = prepare(&c, &t, &r, false)?;
    let head = at(tree(&own), "HEAD")?;
    assert!(head != commit && handed(&own) == head);
    assert_eq!(own["handed"]["sha"], commit);
    // What has to be settled is for a session, which hands in its own work.
    fs::write(root.join("answer.js"), "module.exports = 41")?;
    git(&root, &["commit", "-am", "Elsewhere"])?;
    let own = prepare(&c, &t, &r, true)?;
    assert_eq!(conflicted(&own), ["answer.js"]);
    snapshot(&c, &own, "Marked")?;
    assert!(handed(&own) == head && at(tree(&own), "HEAD")? != head);
    Ok(())
}
#[test]
fn a_conflict_with_the_base_does_not_hide_what_a_ticket_is_built_on() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let first = snapshot(&c, &w, "First")?;
    let next = t.with(json!({"id":"R-AABBCC0001"}));
    let own = prepare_on(&c, &next, &r, true, &on(&first))?;
    let path = tree(&own).to_owned();
    fs::write(path.join("twice.js"), "module.exports = 84")?;
    snapshot(&c, &own, "Second")?;
    // Both the base and the ticket below move.
    fs::write(root.join("answer.js"), "module.exports = 41")?;
    git(&root, &["commit", "-am", "Elsewhere"])?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 6 * 7")?;
    let again = snapshot(&c, &w, "First, corrected")?;
    let has = || ancestor(&path, &again, "HEAD");
    for (text, done) in [
        ("module.exports = 41 + 1", false),
        ("module.exports = 40 + 2", true),
    ] {
        let own = prepare_on(&c, &next, &r, true, &on(&again))?;
        assert_eq!(conflicted(&own), ["answer.js"]);
        assert_eq!(own["on"]["sha"], if done { &*again } else { &*first });
        fs::write(path.join("answer.js"), text)?;
        snapshot(&c, &own, "Settled")?;
        assert_eq!(has()?, done);
        // Withdrawn now, what this work has of it is still to be taken out.
        let gone = without(&["R-AABBCC0000"], Under::default());
        let e = prepare_on(&c, &next, &r, false, &gone).unwrap_err();
        assert!(e.to_string().starts_with(STAYS), "{e}");
    }
    let head = at(&path, "HEAD")?;
    prepare_on(&c, &next, &r, false, &on(&again))?;
    assert_eq!(at(&path, "HEAD")?, head);
    Ok(())
}
#[test]
fn tickets_that_go_out_together_have_their_own_commits() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let first = snapshot(&c, &w, "First")?;
    fs::write(root.join("other.js"), "module.exports = 1")?;
    git(&root, &["add", "other.js"])?;
    git(&root, &["commit", "-m", "Other"])?;
    let main = at(&root, "main")?;
    let next = t.with(json!({"id":"R-AABBCC0001"}));
    let own = prepare_on(&c, &next, &r, true, &on(&first))?;
    fs::write(tree(&own).join("answer.js"), "module.exports = 6 * 7")?;
    let second = snapshot(&c, &own, "Second")?;
    let pile = || -> Result<String> {
        let under = piled(&root, &main, &[(&first, "feat: first")])?;
        delivery_commit(&root, &second, &under, "fix: second")
    };
    let top = pile()?;
    assert_eq!(pile()?, top);
    let said = git(&root, &["log", "--format=%s", &format!("{main}..{top}")])?;
    assert_eq!(said, "fix: second\nfeat: first");
    let shown = |commit: &str| git(&root, &["show", &format!("{commit}:answer.js")]);
    assert_eq!(shown(&format!("{top}^"))?, "module.exports = 42");
    assert_eq!(shown(&top)?, "module.exports = 6 * 7");
    // What conflicts with the base goes out with the one that settled it.
    fs::write(root.join("answer.js"), "module.exports = 41")?;
    git(&root, &["commit", "-am", "Elsewhere"])?;
    let main = at(&root, "main")?;
    assert_eq!(piled(&root, &main, &[(&first, "feat: first")])?, main);
    Ok(())
}
#[test]
fn what_a_ticket_is_built_on_may_conflict_with_the_base() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        r,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let first = snapshot(&c, &w, "First")?;
    let named = |id: &str| t.clone().with(json!({ "id": id }));
    let next = named("R-AABBCC0001");
    let own = prepare_on(&c, &next, &r, true, &on(&first))?;
    assert_eq!(own["base"], first);
    fs::write(root.join("answer.js"), "module.exports = 41")?;
    git(&root, &["commit", "-am", "Elsewhere"])?;
    let main = at(&root, "main")?;
    assert!(stacked(&root, &[&first, &main])?.is_none());
    // Nobody can settle it before the work has begun.
    let late = named("R-AABBCC0002");
    let e = prepare_on(&c, &late, &r, true, &on(&first)).unwrap_err();
    assert!(e.to_string().contains("conflicts with its base"), "{e}");
    assert!(read(&c, "R-AABBCC0002")?.is_null());
    // The session of one that has does, and answers for both changes.
    let own = prepare_on(&c, &next, &r, true, &on(&first))?;
    let path = tree(&own).to_owned();
    assert_eq!(conflicted(&own), ["answer.js"]);
    assert_eq!(own["base"], main);
    assert_eq!(ground(&own), main);
    fs::write(path.join("answer.js"), "module.exports = 41 + 1")?;
    snapshot(&c, &own, "Settled")?;
    assert!(ancestor(&path, &first, "HEAD")? && ancestor(&path, &main, "HEAD")?);
    Ok(())
}
#[test]
fn a_failure_of_the_ticket_below_is_not_one_of_the_base() -> Result<()> {
    let Fixture {
        c,
        w,
        t,
        r,
        stop,
        _tmp,
        ..
    } = fixture()?;
    let r = r.with(json!({"check":"true"}));
    fs::write(tree(&w).join("answer.js"), "module.exports = (")?;
    let first = snapshot(&c, &w, "First")?;
    let next = t.with(json!({"id":"R-AABBCC0001","proof":"command"}));
    let mut own = prepare_on(&c, &next, &r, true, &on(&first))?;
    fs::write(tree(&own).join("twice.js"), "module.exports = 84")?;
    let told = |own: &mut V| -> Result<bool> {
        let e = check_work(&c, own, &next, &r, true, &stop).unwrap_err();
        assert!(e.to_string().contains("regression"), "{e}");
        Ok(e.to_string().contains("also fails without the change"))
    };
    assert!(!told(&mut own)?);
    // By the commit its work started from, it would pass for an old one.
    own.without(&["on"]);
    assert!(told(&mut own)?);
    Ok(())
}
#[test]
fn a_full_check_left_for_later_does_not_run_the_other_again() -> Result<()> {
    let Fixture {
        c,
        root,
        mut w,
        t,
        r,
        stop,
        _tmp,
    } = fixture()?;
    let ran = root.with_extension("ran");
    let says = |what: &str| format!("echo {what} >> '{}'", ran.display());
    let both = json!({"check":says("check"),"regression":says("full"),"sandbox":"trusted"});
    let (r, t) = (r.with(both), t.with(json!({"proof":"command"})));
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let mut ran_by = |full: bool| -> Result<Vec<String>> {
        fs::write(&ran, "")?;
        check_work(&c, &mut w, &t, &r, full, &stop)?;
        let all = fs::read_to_string(&ran)?;
        Ok(all.lines().map(str::to_owned).collect())
    };
    assert_eq!(ran_by(false)?, ["check"]);
    assert_eq!(ran_by(true)?, ["full"]);
    // Whoever asks for them again has both of them run.
    assert_eq!(ran_by(true)?, ["check", "full"]);
    Ok(())
}
#[test]
fn a_merge_that_changes_no_file_is_still_to_record() -> Result<()> {
    let Fixture { c, w, _tmp, .. } = fixture()?;
    let path = tree(&w);
    snapshot(&c, &w, "Tests")?;
    let held = git(path, &["write-tree"])?;
    let args = ["commit-tree", held.trim(), "-p", "HEAD", "-m", "Elsewhere"];
    let other = git(path, &args)?.trim().to_owned();
    git(path, &["merge", "--no-ff", "--no-commit", &other])?;
    assert!(git(path, &["status", "--porcelain"])?.trim().is_empty());
    assert!(dirty(path)?);
    let done = snapshot(&c, &w, "Merge")?;
    assert!(!dirty(path)? && ancestor(path, &other, &done)?);
    Ok(())
}
#[test]
fn what_has_landed_stays_so_once_another_change_rewrites_it() -> Result<()> {
    let Fixture {
        c,
        root,
        w,
        t,
        _tmp,
        ..
    } = fixture()?;
    fs::write(tree(&w).join("answer.js"), "module.exports = 42")?;
    let work = snapshot(&c, &w, "Work")?;
    let t = t.with(json!({"evidence":{"sha":work,"base":w["base"]}}));
    fs::write(root.join("other.js"), "module.exports = 1")?;
    git(&root, &["add", "."])?;
    git(&root, &["commit", "-m", "Other"])?;
    assert!(!landed(&root, &t, "main")?);
    // Squashed there by a command of the project, which says nothing of it.
    git(&root, &["merge", "--squash", &work])?;
    git(&root, &["commit", "-m", "Squashed"])?;
    assert!(landed(&root, &t, "main")?);
    fs::write(root.join("answer.js"), "module.exports = 6 * 7")?;
    git(&root, &["commit", "-am", "Next"])?;
    assert!(landed(&root, &t, "main")?);
    Ok(())
}
#[test]
fn a_commit_to_deliver_is_named_after_its_ticket_and_replaces_a_save() -> Result<()> {
    let Fixture {
        c,
        mut w,
        mut t,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w).to_owned();
    let range = format!("{}..HEAD", w.s("base"));
    // Such a name is no comment to leave out, whatever the settings of Git.
    git(&path, &["config", "commit.cleanup", "strip"])?;
    // Saved when the work stopped, then taken up again.
    snapshot(&c, &w, "Stopped, unverified")?;
    fs::write(path.join("answer.js"), "module.exports = 42")?;
    let first = record(&c, &w, &t, "#1 Respond with 42")?;
    assert_eq!(
        git(&path, &["log", "--format=%B", &range])?,
        "#1 Respond with 42\n\nRelais-Ticket: R-AABBCC0000\n"
    );
    // Checked, it stays below what follows. So does one the person was shown,
    // under the name an older release gave it.
    w["last"] = json!({"sha":first});
    fs::write(path.join("answer.js"), "module.exports = 6 * 7")?;
    let shown = snapshot(&c, &w, "Work to verify")?;
    t["evidence"] = json!({"sha":shown});
    assert_eq!(record(&c, &w, &t, "Respond with 42")?, shown);
    assert!(ancestor(&path, &first, &shown)?);
    Ok(())
}
#[test]
fn only_parent_conventions_in_handoffs_including_literal_paths() -> Result<()> {
    let Fixture {
        c,
        mut w,
        r,
        t,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w);
    private_dir(&path.join("ui/[id]"))?;
    private_dir(&path.join("unrelated"))?;
    let file = "ui/[id]/label.js";
    for (f, text) in [
        ("AGENTS.md", "root-rule"),
        ("ui/AGENTS.md", "ui-rule"),
        ("ui/[id]/CLAUDE.md", "nested-rule"),
        ("unrelated/AGENTS.md", "other-rule"),
        (file, "const label = 5"),
    ] {
        fs::write(path.join(f), text)?
    }
    git(path, &["add", "."])?;
    git(path, &["commit", "-m", "Conventions"])?;
    w["base"] = json!(at(path, "HEAD")?);
    let t=t.with(json!({"route":"express","scope":[file],"risk":"low","proof":"command","attempts":1,"depends":[]}));
    let patch = express::packet(&t, &w, &r)?.unwrap();
    assert!(express::likely(
        &t.clone().with(json!({"attempts":0})),
        &r,
        tree(&w),
        w.s("base")
    )?);
    let first = dossier(
        &c,
        &json!({"ticket":t,"events":[]}),
        &w,
        &r,
        &[],
        false,
        &[],
        None,
    )?;
    let second = dossier(
        &c,
        &json!({"ticket":t.with(json!({"scope":["ui/[id]"]})),"events":[]}),
        &w,
        &r,
        &[],
        true,
        &[],
        None,
    )?;
    for s in [&patch.prompt, &first.content, &second.content] {
        for expected in ["root-rule", "ui-rule", "nested-rule"] {
            assert!(s.contains(expected))
        }
        assert!(!s.contains("other-rule"));
    }
    Ok(())
}
#[test]
fn complete_diff_even_with_long_lines_and_unicode() {
    let diff = format!(
        "{}{}\n-fin\n",
        "-ancienne\n+nouvelle\n".repeat(700),
        "📂".repeat(10000)
    );
    for room in [0, 1, 152, 8150, 15555, 70000] {
        let (inline, pages) = review_diff(&diff, room);
        assert!(pages.iter().all(|s| !s.is_empty() && units(s) <= 5500));
        assert_eq!(inline.to_owned() + &pages.join(""), diff);
        assert!(units(inline) <= room)
    }
}
#[test]
fn no_ambiguous_or_overlapping_replacements() {
    use express::replacements;
    for (file, text, value) in [
        ("a", "foo foo", "foo"),
        ("b", "foo", "foo"),
        ("a", "aaaa", "aaa"),
    ] {
        assert!(replacements(
            &json!({"a":text}),
            &json!([{"path":file,"before":value,"after":"bar"}])
        )
        .is_err());
    }
    assert!(replacements(
        &json!({"a":"fox"}),
        &json!([{"path":"a","before":"fo","after":"fa"},{"path":"a","before":"ox","after":"ax"}])
    )
    .is_err());
    assert_eq!(replacements(&json!({"a":"fox bag"}),&json!([{"path":"a","before":"fo","after":"faa"},{"path":"a","before":"ag","after":"g"}])).unwrap()["a"],"faax bg");
}
#[test]
fn peers_are_exact_blobs_without_local_edits_or_metadata() -> Result<()> {
    let Fixture { c, root, _tmp, .. } = fixture()?;
    let sha = at(&root, "HEAD")?;
    fs::write(root.join("answer.js"), "local")?;
    fs::write(root.join(".env"), "test")?;
    let dir = peers::snapshots(&c, &json!([{"project":"shop","sha":sha}]))?;
    let peer = dir.path().join("shop");
    assert_eq!(
        fs::read_to_string(peer.join("answer.js"))?,
        "module.exports = 40"
    );
    assert!(!peer.join(".env").exists() && !peer.join(".git").exists());
    Ok(())
}

#[test]
fn the_thread_is_whole_in_its_file_and_the_dossier_says_where() -> Result<()> {
    let Fixture {
        c, w, r, t, _tmp, ..
    } = fixture()?;
    let long = format!(
        "Keep the old rounding. {}End of the instruction.",
        "x".repeat(2400)
    );
    // Latest first, as the store returns them. One entry comes from another tool.
    let details = json!({"ticket":t,"events":[
        {"rev":5,"at":1766000000000_i64,"actor":"camille","action":"usage","detail":"{\"usd\":0.2}"},
        {"rev":4,"at":1765990000000_i64,"actor":"camille","action":"note","detail":long},
        {"rev":3,"at":1765980000000_i64,"actor":"lea","action":"comment","detail":"Imported remark"},
        {"rev":2,"at":1765970000000_i64,"actor":"camille","action":"claim","detail":""},
        {"rev":1,"at":1765960000000_i64,"actor":"camille","action":"create","detail":"Respond with 42"}
    ]});
    let file = thread(&c, &details)?.unwrap();
    let whole = fs::read_to_string(&file)?;
    assert!(whole.contains(&long) && whole.contains("Imported remark"));
    assert!(whole.contains("#4 · 2025-12-17") && whole.contains("· lea · comment"));
    assert!(!whole.contains("usd"));
    assert!(whole.find("Respond with 42") < whole.find("Imported remark"));
    let pack = dossier(&c, &details, &w, &r, &[], false, &[], Some(&file))?;
    // The dossier quotes the entry short, marks the cut and names the file.
    assert!(pack.content.contains("Imported remark"));
    assert!(pack.content.contains(" […]") && !pack.content.contains("End of the instruction."));
    assert!(pack.content.contains(&file.to_string_lossy().to_string()));
    assert!(pack.content.contains("holds every entry in full"));
    // Without a thread nothing is said of one.
    let bare = dossier(
        &c,
        &json!({"ticket":t,"events":[]}),
        &w,
        &r,
        &[],
        false,
        &[],
        None,
    )?;
    assert!(!bare.content.contains("thread"));
    assert!(thread(&c, &json!({"ticket":t,"events":[]}))?.is_none());
    Ok(())
}
#[test]
fn a_resumed_session_gets_the_notes_it_has_not_read() {
    let events = json!({"events":[
        {"rev":7,"action":"resume","detail":""},
        {"rev":6,"action":"note","detail":"Second note"},
        {"rev":5,"action":"note","detail":format!("First note {}", "y".repeat(3000))},
        {"rev":4,"action":"usage","detail":"{}"},
        {"rev":3,"action":"note","detail":"Added while it worked"},
        {"rev":2,"action":"note","detail":"Told at first"}
    ]});
    let notes = fresh_notes(&events, Some(2), 6000);
    assert_eq!(notes.len(), 3);
    assert_eq!(
        [&notes[0], &notes[2]],
        ["Added while it worked", "Second note"]
    );
    assert!(notes[1].starts_with("First note") && notes[1].ends_with(" […]"));
    assert_eq!(
        [unheard(&events, Some(2)), unheard(&events, Some(6))],
        [6, 0]
    );
    // An earlier release did not keep what the session was told of.
    assert_eq!(fresh_notes(&events, None, 6000).len(), 2);
    // Without room the notes are still announced, and read in the thread file.
    assert_eq!(fresh_notes(&events, Some(4), 0), vec!["[…]"]);
    let read = json!({"events":[{"rev":2,"action":"usage","detail":"{}"}]});
    assert!(fresh_notes(&read, None, 6000).is_empty());
    assert_eq!(unheard(&read, None), 0);
}
#[test]
fn what_was_found_dead_is_told_from_what_others_have_changed() {
    let events = |last: &str| {
        let rows = [(7, last), (6, "note"), (5, "incident"), (4, "incident")];
        json!(rows.map(|(rev, action)| json!({"rev":rev,"action":action,"detail":"x"})))
    };
    let since = |last: &str| {
        let details = json!({"ticket":{"rev":7},"events":events(last)});
        (changed(&details, 4), died(&details, 4))
    };
    assert_eq!(since("note"), (1, 1));
    assert_eq!(since("answer"), (2, 1));
}
#[test]
fn a_note_or_a_new_place_changes_nothing_to_a_ticket() {
    let since = |rev: i64, events: V| changed(&json!({"ticket":{"rev":rev},"events":events}), 4);
    let entry =
        |rev: i64, action: &str, detail: &str| json!({"rev":rev,"action":action,"detail":detail});
    let (note, moved) = (
        entry(5, "note", "x"),
        entry(6, "edit", crate::store::lifecycle::MOVED),
    );
    // Nor does whoever wants it to go on.
    let recalled = entry(6, "launch", crate::store::lifecycle::RESUMES);
    assert_eq!(since(6, json!([recalled, note])), 0);
    assert_eq!(
        since(6, json!([entry(6, "launch", "Start requested"), note])),
        1
    );
    assert_eq!(since(4, json!([entry(4, "note", "x")])), 0);
    assert_eq!(since(6, json!([moved, note])), 0);
    assert_eq!(since(7, json!([entry(7, "answer", "1"), moved, note])), 1);
    assert_eq!(
        since(6, json!([entry(6, "edit", "Specification updated"), note])),
        1
    );
    // The store left out what came before.
    assert_eq!(since(300, json!([entry(300, "note", "x")])), 295);
    // The last word on it stays the one that came before them.
    let wants = |events: V| crate::dossier::wanted(&json!({"events":events}));
    let last = entry(7, "edit", crate::store::lifecycle::MOVED);
    assert!(wants(json!([last, note, recalled])));
    assert!(!wants(json!([last, entry(6, "hold", ""), note])));
    assert!(!wants(json!([
        entry(7, "edit", "Specification updated"),
        recalled
    ])));
}
#[test]
fn a_folder_named_as_scope_quotes_no_file_for_being_there() -> Result<()> {
    let Fixture {
        c,
        mut w,
        r,
        t,
        _tmp,
        ..
    } = fixture()?;
    let path = tree(&w);
    private_dir(&path.join("test"))?;
    for name in ["a_first", "b_second", "c_third", "d_fourth", "e_fifth"] {
        fs::write(
            path.join(format!("test/{name}.test.js")),
            format!("// unrelated-{name}\n{}", "const filler = 1\n".repeat(200)),
        )?
    }
    fs::write(path.join("test/price.test.js"), "// price-checks\n")?;
    git(path, &["add", "."])?;
    git(path, &["commit", "-m", "Tests"])?;
    w["base"] = json!(at(path, "HEAD")?);
    let t = t.with(json!({"title":"Keep the zero price","criteria":"A price of zero stays zero","scope":["test"],"proof":"command"}));
    let pack = dossier(
        &c,
        &json!({"ticket":t,"events":[]}),
        &w,
        &r,
        &[],
        false,
        &[],
        None,
    )?;
    assert!(!pack.content.contains("unrelated-"), "{}", pack.content);
    assert!(pack.content.contains("price-checks"));
    assert!(units(&pack.content) < 3000, "{}", units(&pack.content));
    Ok(())
}
