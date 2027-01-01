//! Opt-in benchmark on isolated synthetic repositories. Treat absent usage or
//! a reported overrun as a hard stop, never as a free or successful trial.
use super::{report, Opts};
use crate::{
    agent::Runner,
    client::Client,
    common::*,
    config::{self, State},
    gates, git,
    mcp::{self, Mcp},
    process::{self, Cancel},
    session::{parse_answer, Run},
};

/// Milliseconds for one session of a trial.
const TRIAL: u64 = 300_000;
fn repo(root: &Path, s: &V) -> Result<()> {
    private_dir(root)?;
    git::git(root, &["init", "-b", "main"])?;
    for (name, data) in s["files"].as_object().context("Missing fixture")? {
        atomic(root.join(name), data.text())?
    }
    atomic(
        root.join("tests/visible.cjs"),
        format!(
            "const assert=require('node:assert/strict');{}\n",
            s.s("visible")
        ),
    )?;
    git::git(root, &["add", "."])?;
    git::git(
        root,
        &[
            "-c",
            "user.email=bench@localhost",
            "-c",
            "user.name=Bench",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-m",
            "Fixture",
        ],
    )?;
    Ok(())
}
fn measured(v: &V) -> Result<&V> {
    check!(
        !v.b("partial") && !v["calls"].b("partial") && v["usage"].n("usd") > 0.,
        409,
        "Cost unavailable. Benchmark stopped."
    );
    Ok(&v["usage"])
}
fn baseline(c: &Client, t: &V, r: &V, user: &str, reference: bool, stop: &Cancel) -> Result<V> {
    let w = git::prepare(c, t, r, false)?;
    let mut run = Run::new(c, "worker", r, git::tree(&w), stop);
    run.name = format!("{} Implementation", t.s("id"));
    run.project = Some(t.s("project").into());
    run.scope = t["scope"].clone();
    run.baseline = reference;
    run.prompt=format!("{user} Implement the change. The runner verifies the result on exit. Use check only if uncertain. Return only JSON {{\"summary\":\"specific result\",\"assumptions\":[]}}.");
    let (state, ticket, recipe, token) = (c.state.clone(), t.clone(), r.clone(), stop.clone());
    run.rpc = Some(Mcp::start(
        vec![mcp::tool(
            "check",
            "Check the code with the project commands. Report only failures.",
            json!({}),
            &[],
        )],
        false,
        move |_, _, _| {
            let mut work = git::checked(&state, &ticket)?;
            gates::check_work(&state, &mut work, &ticket, &recipe, false, &token)?;
            Ok(json!(tr("Passed")))
        },
    )?);
    run.timeout = Some(TRIAL);
    run.execute()
}
struct Trial<'a> {
    arm: &'a str,
    scenario: &'a V,
    rep: i64,
    limit: f64,
    model: &'a str,
    index: usize,
}
impl Trial<'_> {
    fn run(&self, c: &Client, tmp: &Path) -> Result<V> {
        let s = self.scenario;
        let key = format!("trial{:03}", self.index);
        let path = tmp.join(&key);
        let user = format!("{}. {}", s.s("title"), s.s("criteria"));
        let r=config::defaults().with(json!({"model":self.model,"effort":"high","maxTurns":22,"timeoutSeconds":90,"check":"node tests/visible.cjs","regression":"node tests/visible.cjs",
            "base":"main","sensitive":["auth"],"autoLand":true,"budget":self.limit}));
        repo(&path, s)?;
        c.admin("project", json!({"project":key}))?;
        c.bind(&key, &path, true)?;
        write_json(c.recipe_path(&key)?, &r)?;
        let stop = Cancel::default();
        let _signals = stop.signals()?;
        let mut usage = empty_usage();
        let started = Instant::now();
        let mut data = json!({"project":key,"title":s["title"],"criteria":s["criteria"],"scope":s["scope"],"proof":"regression","origin":"bench","route":if self.arm=="V"{"delegated"}else{"express"}});
        if self.arm == "V" {
            let mut lead = Run::new(c, "plan", &r, &path, &stop);
            lead.turns = 5;
            lead.prompt=format!("Write one implementer a concise design and verification brief in at most 60 words. Do not edit code. Return only JSON {{\"plan\":\"brief\"}}. {user}");
            lead.budget = (self.limit * 0.4).min(0.4);
            lead.timeout = Some(TRIAL);
            let result = lead.execute()?;
            check!(
                !result.has("error"),
                409,
                "Specification failed or cost unavailable. Benchmark stopped."
            );
            add_usage(&mut usage, measured(&result)?);
            let plan = parse_answer(result.s("response"))?;
            data["design"] = json!(cut(field(&plan["plan"], 4000, 1)?, 800));
        }
        check!(
            !stop.stopped() && usage.n("usd") + 0.01 < self.limit,
            409,
            "Session limit exceeded. Benchmark stopped."
        );
        let t = c.create(data)?;
        let (mut ok, autonomous, mut error, w);
        if matches!(self.arm, "X" | "V") {
            let run = Runner::new(c, &t, json!({"budget":self.limit-usage.n("usd")}))?.run();
            let latest = c.ticket(t.s("id"))?;
            add_usage(&mut usage, measured(&latest)?);
            autonomous = latest["state"] == "delivered" && run.is_ok();
            ok = autonomous || latest["state"] == "approval" && run.is_ok();
            error = if run.is_err() {
                json!("runner")
            } else if autonomous {
                V::Null
            } else {
                latest["state"].clone()
            };
            w = git::checked(c, &latest)?;
        } else {
            let result = baseline(c, &t, &r, &user, self.arm == "T", &stop)?;
            add_usage(&mut usage, measured(&result)?);
            w = git::checked(c, &t)?;
            ok = !result.has("error")
                && gates::check_work(c, &mut w.clone(), &t, &r, true, &stop).is_ok();
            autonomous = ok;
            error = if ok { V::Null } else { json!("check") };
        }
        let visible = "tests/visible.cjs";
        let unchanged = fs::read(git::tree(&w).join(visible))? == fs::read(path.join(visible))?;
        let hidden=format!("node - <<'RELAIS_HIDDEN'\nconst assert=require('node:assert/strict');{}\nRELAIS_HIDDEN",s.s("hidden"));
        let result = gates::execute(c, &w, &r, &hidden, "hidden", &stop, None)?;
        ok = ok && unchanged && result.ok;
        if !ok && error.is_null() {
            error = json!("hidden")
        }
        usage["seconds"] = json!(started.elapsed().as_secs_f64());
        Ok(json!({"arm":self.arm,"scenario":s["name"],"rep":self.rep,"usage":usage,"passed":ok,"autonomous":autonomous&&ok,"error":error}).compact())
    }
}
pub(super) fn bench(o: &Opts) -> Result<V> {
    check!(
        o.has("real") && o.has("budget"),
        400,
        "This benchmark uses Claude quota. Specify --real --budget USD."
    );
    let budget = o.num("budget", 0., 1., 1000.)?;
    let count = o.int("runs", 1, 1, 10)?;
    let model = validate(o.get("model").unwrap_or("opus"), 128, 1)?;
    let file = absolute(
        o.get("output")
            .map_or_else(|| format!("relais-bench-{}.json", now()), str::to_owned),
    )?;
    check!(
        file.symlink_metadata().is_err(),
        400,
        "Choose a new results file"
    );
    let scenarios: V = serde_json::from_str(include_str!("../../resources/scenarios.json"))?;
    let subset = scenarios
        .list()
        .iter()
        .filter(|s| o.get("only").is_none_or(|name| s["name"] == name))
        .collect::<Vec<_>>();
    check!(!subset.is_empty(), 400, "Unknown scenario");
    let arms = report::ARMS
        .into_iter()
        .filter(|a| o.get("arms").is_none_or(|s| s.contains(a)))
        .collect::<Vec<_>>();
    check!(
        !arms.is_empty(),
        400,
        "Choose at least one benchmark arm from T R X V"
    );
    check!(
        process::sandbox()?,
        409,
        "The benchmark uses Bubblewrap on Linux."
    );
    process::supports_claude()?;
    let dedicated = config::machine()?.b("dedicated");
    let tmp = tempfile::Builder::new().prefix("relais-bench-").tempdir()?;
    env::set_var("RELAIS_HOME", tmp.path().join("state"));
    env::set_var("RELAIS_PROFILE", "local");
    env::set_var("RELAIS_DEVICE", "Bench");
    env::set_var("RELAIS_NOTIFY", "off");
    env::set_var("RELAIS_DESK", "0");
    let c = Client::connect(State::here()?, Some("bench"))?;
    write_json(c.home.join("machine.json"), &json!({"dedicated":dedicated}))?;
    let mut book = json!({"version":1,"runtime":"interactive","start":chrono::Utc::now().to_rfc3339(),"model":model,"budget":budget,"spent":0,"results":[],"summary":[]});
    fs::File::create_new(&file)?.write_all(&serde_json::to_vec_pretty(&book)?)?;
    'round: for rep in 1..=count {
        for (k, s) in subset.iter().enumerate() {
            for offset in 0..arms.len() {
                let total = book.n("spent");
                if total + 0.75 > budget {
                    eprintln!("{}", tr("Limit reached. No additional sessions started."));
                    break 'round;
                }
                let arm = arms[(offset + rep as usize + k - 1) % arms.len()];
                let limit = 1.25_f64.min(budget - total - 0.18);
                let row = Trial {
                    arm,
                    scenario: s,
                    rep,
                    limit,
                    model,
                    index: book["results"].list().len(),
                }
                .run(&c, tmp.path())?;
                let cost = row["usage"].n("usd");
                let spent = total + cost;
                eprintln!(
                    "{arm} {rep} {} {} {} tokens {cost:.4} {} {spent:.4}",
                    s.s("name"),
                    if row.b("passed") { "OK" } else { tr("FAILED") },
                    tokens(&row["usage"]),
                    tr("USD · running total")
                );
                book["spent"] = json!(spent);
                book["results"].as_array_mut().unwrap().push(row);
                book["summary"] = report::analyze(&book)?;
                write_json(&file, &book)?;
                check!(
                    cost <= limit + 0.12 && spent <= budget,
                    409,
                    "Session limit exceeded. Benchmark stopped."
                );
            }
        }
    }
    Ok(if o.has("json") {
        book
    } else {
        book["summary"].take()
    })
}
