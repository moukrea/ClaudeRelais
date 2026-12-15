use super::*;
use crate::{
    config::defaults,
    dossier::{dossier, review_diff},
    express,
    gates::*,
    git::*,
    peers,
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
    let w = prepare(&c, &t, &r)?;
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
    assert!(integrate(&c, &w, commit).is_err());
    git(tree(&w), &["restore", "tests/answer.js"])?;
    integrate(&c, &w, commit)?;
    integrate(&c, &w, commit)?;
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
    assert!(integrate(&c, &w, proof.s("sha"))
        .unwrap_err()
        .to_string()
        .contains("advanced"));
    let mut fresh = prepare(&c, &t, &r)?;
    let next = check_work(&c, &mut fresh, &t, &r, true, &stop)?;
    assert_ne!(proof["sha"], next["sha"]);
    integrate(&c, &fresh, next.s("sha"))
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
    )?;
    let second = dossier(
        &c,
        &json!({"ticket":t.with(json!({"scope":["ui/[id]"]})),"events":[]}),
        &w,
        &r,
        &[],
        true,
        &[],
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
