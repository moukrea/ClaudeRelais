use crate::{
    client::{self, Client},
    common::*,
    config::State,
    process, scope, web,
};
mod admin;
mod bench;
pub(crate) mod init;
mod lab;
mod options;
pub(crate) mod output;
mod report;
mod storage;
pub(crate) mod tickets;
pub(crate) mod update;
mod usage;
pub(crate) use options::Opts;

const ACTIONS:&str="go stop launch plan retire release reopen recover recheck consult runs show diff edit note red check finish follow review land sync answer correct approve ask media";
const COMMANDS:&str="init doctor verify setup tune profile profiles login logout usage topics stats bench report demo lab service admin projects where space guide whoami dashboard web-code update ticket bundle queue quick inbox status triage store list tidy lead";

pub(crate) fn sign_in(url: &str, key: &str) -> String {
    let lang = envvar("RELAIS_LANG");
    let mut params = url::form_urlencoded::Serializer::new(String::new());
    params.append_pair("code", key);
    if matches!(lang.as_str(), "en" | "fr" | "system") {
        params.append_pair("lang", &lang);
    }
    format!("{url}#{}", params.finish())
}
fn dashboard(c: &Client, o: &Opts, demo: bool) -> Result<()> {
    let port = o.int("port", if demo { 0 } else { 8788 }, 0, 65535)? as u16;
    let local = if c.local() {
        Some(web::listener(port)?)
    } else {
        None
    };
    let base = local
        .as_ref()
        .map_or_else(|| c.url().to_owned(), |(_, host)| format!("http://{host}"));
    let url = client::query(
        &format!("{base}/"),
        &json!({"project":o.get("project"),"space":o.get("space")}),
    );
    let code = c.post("/api/auth/code", &json!({}))?;
    let embedded = o.has("json");
    if embedded {
        // One line for a program that shows the dashboard itself, such as the app.
        println!(
            "{}",
            json!({"url":url,"code":code.s("code"),"local":local.is_some(),"profile":c.name})
        );
        io::stdout().flush()?;
    } else {
        println!("{}{url}", tr("Dashboard · "));
        if o.has("open") && !process::browser(&sign_in(&url, code.s("code"))) {
            eprintln!("{}", tr("Open the link manually."))
        }
        println!("{}{}", tr("Single-use code (5 min) · "), code.s("code"));
    }
    if let Some((listener, host)) = local {
        let board = web::Board {
            db: c.db(),
            host,
            live: None,
            owner: (!demo).then(|| c.device().into()),
            source: if demo { "demo" } else { "local" },
            bootstrap: None,
            read_only: o.has("read-only"),
        };
        web::runtime()?.block_on(async {
            use tokio::signal::unix::{signal, SignalKind};
            let mut interrupt = signal(SignalKind::interrupt())?;
            let mut terminate = signal(SignalKind::terminate())?;
            if !embedded {
                println!("{}", tr("Press Ctrl+C to stop."));
                io::stdout().flush()?;
            }
            tokio::select! {
                result=web::serve(listener,board)=>result?,
                _=interrupt.recv()=>{},
                _=terminate.recv()=>{},
            }
            Ok::<_, anyhow::Error>(())
        })?;
    }
    Ok(())
}
fn known(word: &str) -> bool {
    COMMANDS
        .split_whitespace()
        .chain(ACTIONS.split_whitespace())
        .any(|x| x == word)
}
pub(crate) fn run(mut args: Vec<String>) -> Result<()> {
    options::language(&mut args)?;
    // Options may come before the command: without this, its name would be
    // taken for a request and open a conversation.
    let mut ahead = 0;
    while let Some(arg) = args.get(ahead) {
        ahead += match arg.as_str() {
            "--profile" => 2,
            "--json" => 1,
            s if s.starts_with("--profile=") => 1,
            _ => break,
        }
    }
    if args.get(ahead).is_some_and(|word| known(word)) {
        args[..=ahead].rotate_left(ahead)
    }
    let first = match args.first().map_or("", String::as_str) {
        "version" | "--version" => {
            println!("claude-relais {}", env!("CARGO_PKG_VERSION"));
            return Ok(());
        }
        "help" | "-h" => return help(),
        "chantier" => "bundle",
        "__desk" => return crate::desk::serve(Client::here()?),
        "__line" => {
            // A local file refresh only, no ticket or model call.
            if let Some(path) = args.get(1) {
                if let Ok(line) = fs::read_to_string(path) {
                    print!("{line}")
                }
            }
            return Ok(());
        }
        "__mcp" => return crate::mcp::pipe(Path::new(args.get(1).context("Missing connection")?)),
        "__terminal" => {
            return crate::session::host::host(Path::new(
                args.get(1).context("Missing connection")?,
            ))
        }
        "__pulse" => return crate::session::host::pulse(),
        "__wake" => return crate::session::host::wake(),
        "__tidy" => return crate::tidy::run(&Client::here()?),
        "__attend" => {
            // A failed look is no news: the status line still tells.
            let window = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(0);
            let keep = args.get(2).is_some_and(|s| s == "keep");
            let _ = crate::hooks::attend(window, keep);
            return Ok(());
        }
        "__turn-end" => {
            // Without an answer the reply simply ends: the ticket stays as it
            // is, and the next message can still finish it.
            let _ = crate::hooks::turn_end(Path::new(args.get(1).context("Missing connection")?));
            return Ok(());
        }
        "__hook" => {
            let name = args.get(1).context("Missing hook")?;
            if let Err(e) = crate::hooks::hook(name, args.get(2).map(Path::new)) {
                if name == "guard" {
                    eprintln!("{}", local_error(&e.to_string()));
                    std::process::exit(2)
                }
                return Err(e);
            }
            return Ok(());
        }
        s if s.starts_with("__") => bail!("Unknown command"),
        _ if args
            .iter()
            .take_while(|s| *s != "--")
            .any(|s| s == "--help") =>
        {
            return help()
        }
        s if known(s) => s,
        _ => "lead",
    }
    .to_owned();
    check!(
        envvar("RELAIS_CHILD").is_empty(),
        403,
        "Use the Relais MCP tools in managed sessions."
    );
    if first != "lead" || args.first() == Some(&first) {
        args.remove(0);
    }
    let cmd = first.as_str();
    if cmd == "lead" {
        if let Some(name) = options::global(&mut args, "profile")? {
            env::set_var("RELAIS_PROFILE", slug(&name)?)
        }
        return crate::lead::lead(args);
    }
    let mut o = Opts::parse(args)?;
    o.validate(cmd)?;
    if let Some(name) = o.get("profile") {
        if cmd != "login" {
            env::set_var("RELAIS_PROFILE", slug(name)?)
        }
    }
    let result = match cmd {
        "demo" => {
            let tmp = tempfile::Builder::new().prefix("relais-demo-").tempdir()?;
            env::set_var("RELAIS_HOME", tmp.path());
            env::set_var("RELAIS_PROFILE", "local");
            env::set_var("RELAIS_DEVICE", l("Studio", "Atelier"));
            let c = Client::connect(State::here()?, Some("camille"))?;
            crate::store::sample::populate(&c)?;
            dashboard(&c, &o, true)?;
            V::Null
        }
        "lab" => lab::run()?,
        "guide" => {
            let url = process::guide();
            if o.has("open") && !process::browser(&url) {
                eprintln!("{}", tr("Open the link manually."))
            }
            json!(url)
        }
        "space" => match o.arg(0) {
            "" | "list" => V::Array(State::here()?.spaces()?),
            "detach" => State::here()?.detach_space(
                &env::current_dir()?,
                o.need(1, "workspace name")?,
                o.has("apply"),
            )?,
            _ => bail!("Use space list or space detach NAME [--apply]."),
        },
        "topics" => crate::topics::show(&o)?,
        "usage" => usage::usage(&o)?,
        "bench" => bench::bench(&o)?,
        "report" => report::analyze(&read_settings(o.need(0, tr("benchmark file"))?, V::Null)?)?,
        "setup" => admin::configure(&o)?,
        "login" => admin::login(&o)?,
        "profiles" | "profile" => admin::profiles(&o)?,
        "update" => update::update(&o)?,
        // Run by the installer, on a machine that may have no profile.
        "service" if o.arg(0) == "renew" => crate::desk::service::renew()?,
        // For every profile of this machine.
        "service" if o.arg(0) == "tabs" => crate::session::tabs::command(o.arg(1))?,
        "doctor" => init::doctor(&o)?,
        "tune" => init::tune(&o)?,
        _ => connected(cmd, &mut o)?,
    };
    if !result.is_null() {
        output::print(&o, &result)
    }
    Ok(())
}
fn help() -> Result<()> {
    println!(
        "{}",
        l(
            include_str!("../../resources/help.en.txt"),
            include_str!("../../resources/help.fr.txt")
        )
        .trim_end()
    );
    Ok(())
}
fn connected(cmd: &str, o: &mut Opts) -> Result<V> {
    let c = Client::here()?;
    if !o.has("project")
        && !o.has("space")
        && !o.has("global")
        && matches!(
            cmd,
            "dashboard" | "stats" | "list" | "status" | "inbox" | "triage"
        )
    {
        let s = scope::resolve(&c, &env::current_dir()?)?;
        check!(s["kind"] != "ambiguous", 400, s.s("hint"));
        if s.has("project") {
            o.set("project", s.s("project"))
        }
        if s.has("space") && (!s.has("project") || cmd == "dashboard") {
            o.set("space", s.s("space"))
        }
    }
    match cmd {
        "dashboard" => {
            dashboard(&c, o, false)?;
            Ok(V::Null)
        }
        "where" => {
            let view = scope::describe(&c, &scope::resolve(&c, &env::current_dir()?)?)?;
            if o.has("json") {
                Ok(view)
            } else {
                Ok(json!(scope::human(&view)))
            }
        }
        "verify" => {
            let id = init::identify(&c, o)?;
            check!(
                c.me()?["projects"].list().iter().any(|p| p["id"] == id),
                404,
                "Project not found"
            );
            crate::gates::verify_recipe(&c, &id, &c.recipe(&id)?)
        }
        "init" => init::init(&c, o, false),
        "whoami" => Ok(c.me()?["actor"].take()),
        "projects" => Ok(c.me()?["projects"].take()),
        "stats" => {
            let rows=c.fetch(&client::query("/api/usage",&json!({"project":o.get("project"),"space":o.get("space"),"days":o.int("days",0,0,3650)?})))?;
            if o.has("json") {
                return Ok(rows);
            }
            Ok(V::Array(rows.list().iter().map(|x|json!({
                (tr("project")):x["project"],(tr("route")):x["route"],"tickets":x["total"],(tr("measured")):x["measured"],
                (tr("fromChat")):x.i("inline"),(tr("patchAttempts")):x["tried"],(tr("fallbacks")):x["fallback"],
                (tr("singleCall")):x["single"],(tr("incomplete")):x["partial"],(tr("requests")):x["usage"]["requests"],
                "tokens":tokens(&x["usage"]),"USD":format!("{:.5}",x["usage"].n("usd"))
            })).collect()))
        }
        "store" => storage::store(&c, o),
        "admin" => admin::manage(&c, o),
        "service" if o.arg(0) == "run" => {
            crate::desk::service::run(c)?;
            Ok(V::Null)
        }
        "service" => crate::desk::service::command(&c, o.arg(0)),
        "web-code" => c.post("/api/auth/code", &json!({})),
        "logout" => admin::logout(&c),
        "ticket" | "quick" => tickets::create(&c, o, cmd == "quick"),
        "bundle" => tickets::bundle(&c, o),
        "queue" => tickets::queue(&c, o),
        "inbox" => tickets::inbox(&c, o),
        "status" | "list" if o.has("plan") => tickets::plan(&c, o),
        "status" | "list" => {
            let mut page = tickets::listing(&c, o, false)?;
            tickets::asking(&c, &mut page)?;
            // Said with the list: a paused store explains why nothing moves.
            if c.me()?.b("paused") {
                page["paused"] = json!(true)
            }
            Ok(page)
        }
        "triage" => tickets::triage(&c, o, None),
        "tidy" => {
            let done = crate::tidy::pass(&c, 0, o.has("dry-run"), false)?;
            Ok(if o.has("json") {
                done
            } else {
                json!(crate::tidy::said(&done))
            })
        }
        name if ACTIONS.split_whitespace().any(|a| a == name) => tickets::action(&c, cmd, o),
        _ => bail!("Unknown command"),
    }
}
