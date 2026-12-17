use super::*;
use crate::{
    config::defaults,
    mcp::*,
    process::Cancel,
    session::{parse_answer, Run},
};

/// Used by scripts/test-agents.mjs. Only the test target accepts the test
/// configuration. It runs the shipping CLI executable for all child roles.
#[test]
#[ignore = "Requires synthetic provider or fixture and a private tmux server"]
fn interactive() -> Result<()> {
    let dir = PathBuf::from(envvar("RELAIS_TEST_ROOT")).canonicalize()?;
    ensure!(dir.starts_with(env::temp_dir()) && dir.join("tmp-test").is_file());
    let cwd = dir.join("repo");
    let c = State::named("local")?;
    ensure!(c.home.starts_with(&dir) && !envvar("RELAIS_TEST_CLI").is_empty());
    c.protect()?;
    let request = read_json(dir.join("request.json"), V::Null)?;
    let role = match request.s("role") {
        "review" => "review",
        "consult" => "consult",
        "plan" => "plan",
        "patch" => "patch",
        _ => "worker",
    };
    let mut r = defaults().with(json!({"model":"sonnet","effort":"medium","budget":0.1}));
    if request.has("agents") {
        r["agents"] = request["agents"].clone()
    }
    let mut run = Run::new(&c, role, &r, &cwd, &Cancel::default());
    if request.has("context") {
        run.context = Some(request.s("context").into())
    }
    run.name = "R-AABBCCDDEE private title".into();
    run.project = Some("test".into());
    run.prompt = request.s("prompt").to_owned();
    run.scope = json!(["answer.cjs"]);
    if request.has("session") {
        run.session = request.s("session").into();
        run.resume = true
    }
    if request.b("fork") {
        run.fork = true
    }
    run.plain = request.b("plain");
    if request.has("turns") {
        run.turns = request.i("turns")
    }
    if request.b("mcp") {
        let slow = Duration::from_millis(request.i("slow") as u64);
        run.rpc = Some(Mcp::start(
            vec![tool("test", "Check the calculation", json!({}), &[])],
            false,
            move |_, _, _| {
                std::thread::sleep(slow);
                Ok(json!("OK"))
            },
        )?)
    }
    let out = run.execute()?;
    if !out.has("error") && !request.b("plain") {
        parse_answer(out.s("response"))?;
    }
    write_json(dir.join("receipt.json"), &out)
}
