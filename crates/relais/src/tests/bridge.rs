//! Test-only host for black-box protocol tests driven by Node. No extra entry
//! points are compiled into the CLI. Keep long-lived MCP servers and temporary
//! snapshots alive until the test finishes and closes stdin.
use super::*;
use crate::{
    alerts, chat::Conversation, client::Client, config, continuation, git, intent, mcp, peers,
    scope, short, topics, views::Views, web,
};

fn output(value: V) {
    println!("RELAIS_TEST {value}");
    let _ = io::stdout().flush();
}
fn hold(value: V) -> Result<V> {
    output(value);
    io::stdin().read_line(&mut String::new())?;
    Ok(V::Null)
}
fn run(b: &V) -> Result<V> {
    let cwd = env::current_dir()?;
    let root = PathBuf::from(envvar("RELAIS_TEST_ROOT")).canonicalize()?;
    ensure!(
        root.starts_with(env::temp_dir())
            && root.join("tmp-test").is_file()
            && cwd.starts_with(&root)
    );
    let state = State::here()?;
    ensure!(state.home.starts_with(&root) && !envvar("RELAIS_TEST_CLI").is_empty());
    let op = b.s("op");
    match op {
        "slot" => {
            state.protect()?;
            let t = json!({"id":b["id"],"project":"sample"});
            let _slot = crate::jobs::Lock::take(&state, &t, !b.b("byHand"))?;
            return hold(json!("ready"));
        }
        "canLaunch" => return Ok(json!(crate::jobs::can_launch(&state, b.s("id"))?)),
        "intent" => return Ok(intent::flags(b.s("text"))),
        // Each message is read once, then weighed after all that it may answer:
        // `pending` is the kind of a decision.
        "intents" => {
            let rows = b["rows"].strings().into_iter().map(|text| {
                let said = intent::flags(text);
                let all = b["after"].list().iter().map(|after| {
                    let mut turn = said.clone();
                    intent::place(&mut turn, after.s("pending"), true, after.b("offered"));
                    turn
                });
                all.collect::<V>()
            });
            return Ok(rows.collect());
        }
        "order" => return Ok(json!(intent::dispatch_order(b.s("text")))),
        "profile" => {
            let file = Path::new(b.s("path")).canonicalize()?;
            ensure!(file.starts_with(&root));
            return crate::usage::profile(&file, b.i("since"), b.b("audit"));
        }
        "cache" => {
            return Ok(json!(crate::session::can_resume(
                b.i("last"),
                b["size"].as_i64(),
                b.s("ttl"),
                b.i("small")
            )))
        }
        "size" => {
            let file = Path::new(b.s("path")).canonicalize()?;
            ensure!(file.starts_with(&root));
            return Ok(json!(crate::usage::size(&file)));
        }
        "breakdown" => {
            return crate::usage::breakdown(
                &state,
                b.i("since"),
                b["project"].as_str(),
                &b["scope"],
                b.get("live"),
            )
        }
        "device" => {
            return crate::usage::device(
                b["projects"].list(),
                &crate::store::Query::new(b.s("query")),
                b.get("live"),
            )
        }
        "joint" => return Ok(json!(peers::joint_check(b.s("text")))),
        "review" => {
            return Ok(json!(short::review(
                &b["ticket"],
                b.s("branch"),
                b.s("diff"),
                b.i("width") as usize
            )))
        }
        "pin" => return config::pinned(&cwd),
        "form" => {
            let server = mcp::Mcp::start(
                vec![mcp::tool("test", "Test", json!({}), &[])],
                true,
                |_, _, form| {
                    Ok(json!(if form.available() {
                        form.ask("Change", "Integrate commit abc")
                    } else {
                        "plain"
                    }))
                },
            )?;
            return hold(server.config.clone());
        }
        "snapshot" => {
            let dir = peers::snapshots(&state, &b["peers"])?;
            return hold(json!(dir.path()));
        }
        _ => {}
    }
    let mut c = Client::connect(state, Some("camille"))?;
    if let Some(p) = b.get("profile") {
        if p.has("url") {
            let origin = config::origin(p.s("url"))?;
            ensure!(origin.starts_with("http://127.0.0.1:"));
            let state = State::named(&format!("peer-{}", key_for(p.s("device"))))?;
            state.protect()?;
            write_json(state.profile_path(), p)?;
            c = Client::connect(state, None)?;
        } else {
            c.profile = p.clone()
        }
    }
    let folder = Path::new(b.s("folder"));
    let session = b.s("session");
    let rows = b["rows"].list();
    match op {
        "board" => {
            let (listener, host) = web::listener(0)?;
            let url = format!("http://{host}");
            if b.b("seed") {
                crate::store::sample::populate(&c)?
            }
            let source = match b.s("source") {
                "local" => "local",
                "demo" => "demo",
                _ => "shared",
            };
            let board = web::Board {
                db: c.db(),
                host,
                live: None,
                owner: (source == "local").then(|| c.device().into()),
                source,
                bootstrap: None,
                read_only: b.b("readOnly"),
            };
            let rt = web::runtime()?;
            rt.spawn(web::serve(listener, board));
            hold(json!({"url":url,"profile":c.profile}))
        }
        "scope" => scope::resolve(&c, &cwd),
        "save" => {
            topics::scope(
                folder,
                b.s("topic"),
                b["projects"].list(),
                b["device"].as_str().unwrap_or_else(|| c.device()),
                b["space"].as_str(),
            )?;
            Ok(V::Null)
        }
        "work" => git::checked(&c, &b["ticket"]),
        "digest" => Ok(json!(alerts::digest_rows(
            &c,
            folder,
            &b["scope"],
            rows,
            session
        )?)),
        "follow" => alerts::follow(folder, b.s("topic"), true, session),
        "line" => Ok(json!(alerts::line(rows, false))),
        "status" => alerts::status_line(folder),
        "feed" => alerts::feed(&c, b.s("cursor"), 5000, &b["scope"], false),
        "resume" => Ok(json!(continuation::resume(&c, rows, None)?)),
        "notify" => {
            alerts::alert(&c, rows, |_, title, body| crate::notify::alert(title, body))?;
            Ok(V::Null)
        }
        "since" => {
            let mut since = std::collections::BTreeMap::new();
            alerts::observe(&c, &mut since, &b["projects"], b.i("at"))?;
            Ok(json!(since))
        }
        "alert" => {
            let events = std::cell::RefCell::new(Vec::new());
            alerts::alert(&c, rows, |_, title, body| {
                let mut events = events.borrow_mut();
                events.push(json!([title, body]));
                b.b("sent") && events.len() != b.i("failAt") as usize
            })?;
            Ok(json!(events.into_inner()))
        }
        "tools" | "chat" => {
            let mut conv = Conversation::new(
                c,
                b["scope"].clone(),
                b.s("topic"),
                folder,
                session,
                b.b("delegate"),
                Views::new(None),
            );
            conv.at_end = b.b("atEnd");
            if op == "tools" {
                return Ok(V::Array(conv.tools()?));
            }
            let rpc = conv.rpc(true)?;
            hold(rpc.config.clone())
        }
        _ => bail!("Unknown test request"),
    }
}

#[test]
#[ignore = "Read one isolated synthetic fixture on stdin"]
fn fixture() -> Result<()> {
    let mut input = String::new();
    io::stdin().read_line(&mut input)?;
    let b: V = serde_json::from_str(&input)?;
    match run(&b) {
        Ok(value) => output(value),
        Err(error) => output(json!({"fixtureError":error.to_string(),"status":status(&error)})),
    }
    Ok(())
}
