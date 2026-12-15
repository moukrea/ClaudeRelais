//! Maintenance-only smoke check. The repository, proof and consent are all
//! created inside a fresh directory. This never takes a user path or calls a model.
use crate::{common::*, git::git};

pub(super) fn run() -> Result<V> {
    let temp = tempfile::Builder::new().prefix("relais-lab-").tempdir()?;
    let home = temp.path();
    let dir = home.join("synthetic");
    private_dir(&dir)?;
    let cli = |args: &[&str]| -> Result<V> {
        let out = Command::new(current_exe()?)
            .args(args)
            .arg("--json")
            .current_dir(&dir)
            .env_clear()
            .env("PATH", envvar("PATH"))
            .env("LANG", "C.UTF-8")
            .env("RELAIS_LANG", lang())
            .env("HOME", home)
            .env("RELAIS_HOME", home.join("local"))
            .env("RELAIS_DEVICE", "Lab")
            .env("RELAIS_PROFILE", "local")
            .env("RELAIS_CLAUDE", home.join("unavailable"))
            .stdin(Stdio::null())
            .output()?;
        ensure!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        Ok(serde_json::from_slice(&out.stdout)?)
    };
    git(&dir, &["init", "-q", "-b", "main"])?;
    fs::write(
        dir.join("first.sh"),
        "if [ \"$1\" = 0 ]; then echo null; else echo \"${1-null}\"; fi\n",
    )?;
    git(&dir, &["add", "."])?;
    git(
        &dir,
        &[
            "-c",
            "user.name=Lab",
            "-c",
            "user.email=demo@localhost",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-qm",
            "Initial",
        ],
    )?;
    let base = git(&dir, &["rev-parse", "main"])?;
    cli(&[
        "init",
        "--project",
        "lab",
        "--check",
        "sh tests/first.sh",
        "--regression",
        "sh -n first.sh",
        "--sensitive",
        "auth",
    ])?;
    let t = cli(&[
        "ticket",
        tr("Preserve zero"),
        "--criteria",
        tr("first([0]) must return 0. An empty list returns null."),
        "--scope",
        "first.sh,tests",
        "--proof",
        "tests",
    ])?;
    let id = t.s("id");
    let job = cli(&["go", id, "--manual"])?;
    let tree = Path::new(job.s("worktree"));
    cli(&[
        "plan",
        id,
        tr("Reproduce the zero bug and check the empty list."),
    ])?;
    private_dir(&tree.join("tests"))?;
    fs::write(
        tree.join("tests/first.sh"),
        "set -e\n[ \"$(sh first.sh)\" = null ]\n[ \"$(sh first.sh 0)\" = 0 ]\n",
    )?;
    let red = cli(&["red", id])?;
    ensure!(red.text().starts_with(tr("Confirmed failing test at ")));
    fs::write(tree.join("first.sh"), "echo \"${1-null}\"\n")?;
    let checked = cli(&["finish", id, tr("Zero is preserved.")])?;
    let evidence = &checked["evidence"];
    ensure!(
        checked["point"]["kind"] == "delivery"
            && evidence["gates"] == json!(["check", "regression"])
            && !evidence["red"].is_null()
    );
    ensure!(cli(&["diff", id])?.text().contains("${1-null}"));
    cli(&["approve", id, "--commit", evidence.s("sha")])?;
    let delivered = cli(&["land", id])?;
    ensure!(delivered["state"] == "delivered" && delivered["usage"]["requests"] == 0);
    ensure!(
        git(&dir, &["rev-parse", "main"])? == base
            && git(&dir, &["rev-parse", "relais/lab/integration"])? == evidence.s("sha")
    );
    temp.close()?;
    Ok(json!({
        "ticketId":id,"evidence":tr("frozen failing test, fix, passing test and regression check"),
        "validation":tr("simulated approval of the SHA in a synthetic repository"),
        "delivery":delivered["delivery"],"main":tr("unchanged"),"requests":0,
        "cleanup":tr("disposable repository and demo store removed")
    }))
}
