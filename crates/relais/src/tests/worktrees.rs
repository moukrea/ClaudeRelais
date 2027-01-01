use super::*;
use crate::{
    config::defaults,
    dossier::{changed, dossier, fresh_notes, review_diff, thread, unheard},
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
    let r=defaults().with(json!({"base":"main","check":"node tests/answer.js","regression":"node --check answer.js","sandbox":if process::sandbox(){"linux"}else{"trusted"}}));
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
    if !process::sandbox() {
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
fn a_note_or_a_new_place_changes_nothing_to_a_ticket() {
    let since = |rev: i64, events: V| changed(&json!({"ticket":{"rev":rev},"events":events}), 4);
    let entry =
        |rev: i64, action: &str, detail: &str| json!({"rev":rev,"action":action,"detail":detail});
    let (note, moved) = (
        entry(5, "note", "x"),
        entry(6, "edit", crate::store::lifecycle::MOVED),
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
