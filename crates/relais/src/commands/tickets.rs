use super::*;
use crate::{
    agent::{self, Runner},
    backlog::{self, Turn},
    continuation,
    dossier::{changed, died},
    express, forge, gates, git, jobs,
    session::{self, terminals, Run},
    store, usage,
};
use std::collections::{BTreeMap, BTreeSet};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

/// A time as a person types it, on the clock of this machine: 02:00 is the
/// next one, +3h counts from now. Empty removes the one a ticket had.
fn moment(text: &str, from: chrono::DateTime<chrono::Local>) -> Option<i64> {
    use chrono::{Duration, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone};
    let text = text.trim();
    if text.is_empty() {
        return Some(0);
    }
    if let Some(wait) = text.strip_prefix('+') {
        let (n, unit) = wait.split_at_checked(wait.len().checked_sub(1)?)?;
        let n = n.parse::<i64>().ok().filter(|n| (1..=10_000).contains(n))?;
        let wait = match unit {
            "m" => Duration::minutes(n),
            "h" => Duration::hours(n),
            "d" | "j" => Duration::days(n),
            _ => return None,
        };
        return Some((from + wait).timestamp_millis());
    }
    if let Ok(t) = chrono::DateTime::parse_from_rfc3339(text) {
        return Some(t.timestamp_millis());
    }
    let local = |t: NaiveDateTime| {
        Local
            .from_local_datetime(&t)
            .earliest()
            .map(|t| t.timestamp_millis())
    };
    if let Ok(t) = NaiveTime::parse_from_str(text, "%H:%M") {
        let today = from.date_naive();
        return local(today.and_time(t))
            .filter(|at| *at > from.timestamp_millis())
            .or_else(|| local(today.succ_opt()?.and_time(t)));
    }
    for form in ["%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M"] {
        if let Ok(t) = NaiveDateTime::parse_from_str(text, form) {
            return local(t);
        }
    }
    local(
        NaiveDate::parse_from_str(text, "%Y-%m-%d")
            .ok()?
            .and_time(NaiveTime::MIN),
    )
}
fn common(o: &Opts) -> Result<V> {
    let mut params = json!({});
    if let Some(text) = o.get("not-before") {
        params["notBefore"] = json!(moment(text, chrono::Local::now()).ok_or_else(|| fault(
            400,
            "Use --not-before 02:00, +3h, 2026-12-31 or 2026-12-31T02:00."
        ))?)
    }
    for k in [
        "title", "criteria", "topic", "proof", "assignee", "priority", "external", "route", "risk",
        "design", "model", "effort",
    ] {
        if let Some(v) = o.get(k) {
            params[k] = json!(v)
        }
    }
    if o.has("high") {
        params["risk"] = json!("high")
    }
    if o.has("low") {
        params["risk"] = json!("low")
    }
    for k in ["depends", "scope"] {
        if o.has(k) {
            params[k] = o.list(k)
        }
    }
    Ok(params)
}
fn budget(o: &Opts) -> Result<Option<f64>> {
    if o.has("budget") {
        Ok(Some(o.num("budget", 0., 0.01, 1000.)?))
    } else {
        Ok(None)
    }
}
fn preview(c: &Client, t: &V, project: &str, o: &Opts) -> Result<V> {
    let r = c.recipe(project)?;
    let base = git::current_base(c, project, &r, &V::Null)?;
    let plain = agent::plain(t, &r);
    let high = if plain {
        t["risk"] == "high"
    } else {
        agent::high(t, &r)
    };
    let patch = express::likely(t, &r, git::source(&base), base.s("start"))?;
    let proof = (!r.s("check").is_empty() || !r.s("regression").is_empty())
        && (t["proof"] != "tests" || !r.s("check").is_empty())
        && (t["proof"] != "regression" || !r.s("regression").is_empty());
    let mode = if o.has("manual") {
        "manual"
    } else if !plain && high && !t.b("planOK") {
        "plan approval required"
    } else if patch {
        "one-request express patch if possible"
    } else {
        "implementer with tools"
    };
    let remaining =
        (budget(o)?.unwrap_or(r.n("budget")).min(r.n("budget")) - t["usage"].n("usd")).max(0.);
    Ok(
        json!({"simulation":true,"project":project,"mode":tr(mode),"proof":t["proof"],"configured":proof,
        "risk":if high{"high"}else{"low"},"base":base["start"],"delivery":r["delivery"],"budgetRemaining":remaining,"model":agent::tuned(&agent::inherited(c,t,&r)?,t,"worker")["model"]}),
    )
}
fn print_title(o: &Opts, t: &V) {
    if !o.has("json") {
        eprintln!("{} · {}", t.s("id"), one_line(t.s("title"), 180))
    }
}
/// The ticket that comes next here. Asked for by hand, one offered to everyone
/// will do, once those of this person have none to give and if its result
/// reaches the others.
fn next(c: &Client, project: &str) -> Result<V> {
    let me = c.me()?;
    let r = c.recipe(project)?;
    let tickets = backlog::open(c, &json!(project))?;
    let rows = backlog::plan(c, project, &r, &me, &tickets, true)?;
    if let Some(row) = rows
        .iter()
        .find(|row| matches!(row.turn, Turn::Again | Turn::Start))
    {
        return Ok(row.t.clone());
    }
    let account = &me["actor"]["account"];
    let first = rows.iter().find(|row| {
        let t = row.t;
        row.turn == Turn::Waits
            && t["state"] == "open"
            && t.b("started")
            && (t["assignee"] == *account || t["assignee"] == "*")
    });
    Err(first.map_or_else(
        || {
            fault(
                409,
                "No started ticket is ready for this account. Use go ID.",
            )
        },
        |row| {
            let text = tr("No ticket can start now. First in line: ");
            fault(409, format!("{text}{} · {}", row.t.s("id"), row.why))
        },
    ))
}
/// Asks for the start of several tickets, or withdraws it: those named, or all
/// that this person may start.
fn launch(c: &Client, o: &Opts) -> Result<V> {
    let on = !o.has("off");
    let mut asked = vec![];
    if o.has("all") {
        check!(o.args.is_empty(), 400, "Choose ticket IDs or --all.");
        let project = init::identify(c, o)?;
        let me = c.me()?;
        let account = &me["actor"]["account"];
        let manages = me["projects"]
            .list()
            .iter()
            .any(|p| p["id"] == project && p["role"] == "manager");
        asked = backlog::open(c, &json!(project))?;
        asked.retain(|t| {
            let theirs = t["assignee"] == *account || t["assignee"] == "*" && manages;
            theirs
                && t["state"] == "open"
                && !t.has("point")
                && t.b("started") != on
                && o.get("topic").is_none_or(|topic| t["topic"] == topic)
        });
        check!(!asked.is_empty(), 404, "No ticket of yours to change.");
    }
    for id in &o.args {
        asked.push(c.ticket(&ticket_id(id)?)?)
    }
    backlog::ask_all(c, &asked, on)
}
/// Each project as its tickets will be taken: what runs, what comes next and
/// what the others wait for.
pub(super) fn plan(c: &Client, o: &Opts) -> Result<V> {
    let me = c.me()?;
    let wanted = |p: &&V| match (o.get("project"), o.get("space")) {
        (Some(id), _) => p["id"] == id,
        (_, Some(space)) => p["spaces"].strings().contains(&space),
        _ => true,
    };
    let projects = me["projects"].list().iter().filter(wanted);
    let projects = projects.map(|p| p.s("id")).collect::<Vec<_>>();
    let mut plans = backlog::views(c, &projects, &me)?;
    plans.retain(|p| o.has("project") || !p["tickets"].list().is_empty());
    check!(!plans.is_empty(), 404, "No tickets.");
    Ok(json!({"plans":plans}))
}
fn start(c: &Client, t: &V, o: &Opts) -> Result<V> {
    if o.has("dry-run") {
        return preview(c, t, t.s("project"), o);
    }
    if t["state"] == "paused" && t["claim"]["device"] != c.device() {
        let (id, on) = (t.s("id"), t["claim"].s("label"));
        let text = tr(". To have it go on there, in its turn: claude-relais launch ");
        return Err(fault(
            409,
            format!("{}{on}{text}{id}", tr("Its work is on ")),
        ));
    }
    let mut params = json!({"manual":o.has("manual"),"budget":budget(o)?,"retry":o.has("retry"),
        // Picked in the list, not named.
        "auto":o.args.is_empty().then_some(true)})
    .compact();
    if o.has("background") {
        check!(
            !o.has("manual") && !o.has("retry"),
            400,
            "Manual mode and retry resets run in the foreground."
        );
        return Ok(jobs::launch(c, t, None, &params)?.data);
    }
    if o.has("expected-rev")
        && envvar("RELAIS_INLINE_REV") == format!("{}:{}", t.s("id"), t.i("rev"))
        && !io::stdin().is_terminal()
    {
        params["edit"] = serde_json::from_str(&stdin(32768)?)?;
        check!(params["edit"].is_object());
    }
    print_title(o, t);
    let result = Runner::new(c, t, params)?.run()?;
    if o.has("manual") && result["state"] == "working" {
        let w = git::checked(c, &result)?;
        return Ok(
            json!({"id":t["id"],"worktree":w["path"],"branch":w["branch"],"state":result["state"]}),
        );
    }
    Ok(result)
}
pub(super) fn create(c: &Client, o: &Opts, quick: bool) -> Result<V> {
    let text = o.args.join(" ");
    let title = validate(&text, 180, 1)?;
    let criteria = o.get("criteria").unwrap_or(if quick { title } else { "" });
    check!(
        !criteria.is_empty(),
        400,
        "Specify the expected result with --criteria"
    );
    let project = init::identify(c, o)?;
    let body=json!({"title":title,"criteria":criteria,"project":project,"proof":"command",
        "origin":format!("cli-{}",key_for(&format!("{title}\n{criteria}"))),"route":if quick{"express"}else{"delegated"}}).with(common(o)?);
    if o.has("dry-run") {
        return preview(
            c,
            &store::lifecycle::spec(&body, &c.me()?["actor"])?,
            &project,
            o,
        );
    }
    let t = c.create(body)?;
    if (quick || o.has("start")) && !o.has("no-run") {
        // Too early: the ticket is asked for, and starts when its time comes.
        if t.i("notBefore") > now() {
            return c.change(&t, "launch", json!({}));
        }
        start(c, &t, o)
    } else {
        Ok(t)
    }
}
pub(super) fn bundle(c: &Client, o: &Opts) -> Result<V> {
    let arg = o.need(0, "JSON file or bundle ID")?;
    check!(
        !o.has("background") && !o.has("manual"),
        400,
        "Use go ID --manual for a manual step"
    );
    let mut page = if let Ok(id) = ticket_id(arg) {
        c.list(json!({"bundle":id}))?
    } else {
        let mut data: V = serde_json::from_slice(&fs::read(arg)?)?;
        check!(data.is_object());
        data["project"] = json!(init::identify(c, o)?);
        c.post("/api/bundles", &data)?
    };
    check!(
        page.i("total") > 0,
        404,
        "Bundle not found. Use the final ticket ID."
    );
    let id = page["tickets"][0].s("bundle").to_owned();
    if !o.has("json") {
        eprintln!("{}{id} · {} tickets", tr("Bundle · "), page.i("total"))
    }
    if !o.has("start") {
        return Ok(page);
    }
    if o.has("expected-rev") {
        let rev = o.int("expected-rev", 0, 1, i64::MAX)?;
        check!(
            page["tickets"]
                .list()
                .iter()
                .find(|t| t["state"] != "delivered")
                .is_some_and(|t| t["id"] == o.s("from") && t.i("rev") == rev),
            409,
            "Ticket changed before dispatch."
        );
    }
    let limit = budget(o)?.unwrap_or(c.recipe(page["tickets"][0].s("project"))?.n("budget"));
    // The whole bundle was asked for. A step that finds no free place goes on
    // later, in its turn. Taken up again by itself, it goes on with the steps
    // that are still wanted: all of them, when an earlier release began it.
    let former = !jobs::begun(c, &id);
    jobs::walks(c, &id)?;
    let mut later = page["tickets"].list().iter();
    let first = later.find(|t| t["state"] != "delivered");
    let whole = former || !o.has("expected-rev") || first.is_some_and(|t| t["state"] == "open");
    let mut refused = BTreeSet::new();
    for step in later.filter(|t| whole && t["state"] == "open" && !t.b("started")) {
        // A store of an earlier release lets only its author ask for it.
        if c.change(step, "launch", json!({})).is_err() {
            refused.insert(step.s("id").to_owned());
        }
    }
    page = c.list(json!({"bundle":id}))?;
    for step in 0..page.i("total") {
        let tickets = page["tickets"].list();
        let Some(next) = tickets.iter().find(|t| t["state"] != "delivered") else {
            break;
        };
        // Left to an agent to read, it is taken up under its own name.
        let unread = next["state"] == "review" && next["id"] == o.s("from");
        if !unread && !matches!(next.s("state"), "open" | "paused") {
            break;
        }
        // Its start was taken back meanwhile, or what it asks has changed.
        let wanted = next.b("started") || refused.contains(next.s("id"));
        if step > 0 && next["state"] == "open" && !wanted {
            break;
        }
        let others = tickets
            .iter()
            .filter(|t| t["id"] != next["id"])
            .map(|t| t["usage"].n("usd"))
            .sum::<f64>();
        check!(
            limit - others - next["usage"].n("usd") >= 0.01,
            409,
            "Bundle budget exhausted"
        );
        print_title(o, next);
        let done = Runner::new(
            c,
            next,
            json!({"budget":limit-others,"whole":limit,"retry":o.has("retry")}),
        )?
        .run()?;
        page = c.list(json!({"bundle":id}))?;
        if done["state"] != "delivered" {
            break;
        }
    }
    Ok(page)
}
pub(super) fn listing(c: &Client, o: &Opts, inbox: bool) -> Result<V> {
    let id = o.get("project").map(slug).transpose()?;
    let account = if o.has("mine") {
        c.me()?["actor"]["account"].take()
    } else {
        V::Null
    };
    c.list(json!({"project":id,"space":o.get("space"),"topic":o.get("topic"),"q":o.get("q"),
        "state":o.get("state").unwrap_or(if o.has("all")||o.has("findings"){""}else{"active"}),
        "route":o.get("route"),"risk":o.get("risk"),"inbox":i64::from(inbox),"findings":i64::from(o.has("findings")),
        "ready":i64::from(o.has("ready")),"order":o.get("order"),"offset":o.int("offset",0,0,i64::MAX)?,"limit":o.int("limit",40,1,100)?,"mine":account}))
}
/// Marks the tickets whose agent waits for the person on this device: their
/// state only says that they run.
pub(super) fn asking(c: &Client, page: &mut V) -> Result<()> {
    let projects = c.links()?.into_keys().collect::<Vec<_>>();
    let projects = projects.iter().map(String::as_str).collect::<Vec<_>>();
    let mut asking = terminals::asking(c, &projects);
    for t in page["tickets"].as_array_mut().into_iter().flatten() {
        if let Some(asks) = asking.remove(t.s("id")) {
            t["asks"] = json!(asks)
        }
    }
    Ok(())
}
/// The words of a title that say what it is about.
pub(crate) fn words(title: &str) -> BTreeSet<String> {
    let norm = title
        .to_lowercase()
        .nfd()
        .filter(|ch| !is_combining_mark(*ch))
        .collect::<String>();
    norm.split(|ch: char| !ch.is_ascii_alphanumeric())
        .filter(|w| {
            w.len() >= 3
                && !matches!(
                    *w,
                    "the"
                        | "and"
                        | "with"
                        | "from"
                        | "for"
                        | "into"
                        | "this"
                        | "une"
                        | "les"
                        | "des"
                        | "par"
                        | "pour"
                        | "sur"
                        | "avec"
                        | "dans"
                )
        })
        .map(str::to_owned)
        .collect()
}
/// Whether two titles nearly say the same.
pub(crate) fn alike(one: &BTreeSet<String>, other: &BTreeSet<String>) -> bool {
    let common = one.intersection(other).count();
    common >= 2 && 10 * common >= 7 * one.len().max(other.len())
}
pub(crate) fn triage(c: &Client, o: &Opts, projects: Option<&[&str]>) -> Result<V> {
    let project = projects.map_or_else(|| json!(o.get("project")), |p| json!(p));
    let mut all = vec![];
    for offset in (0..10000).step_by(100) {
        let page=c.list(json!({"state":"active","project":project,"space":o.get("space"),"offset":offset,"limit":100}))?;
        all.extend_from_slice(page["tickets"].list());
        if all.len() >= page.i("total") as usize {
            break;
        }
    }
    let mut output = vec![];
    let mut index = BTreeMap::<String, Vec<usize>>::new();
    let ids = all.iter().map(|t| t.s("id")).collect::<BTreeSet<_>>();
    let tokens = all.iter().map(|t| words(t.s("title"))).collect::<Vec<_>>();
    for (i, t) in all.iter().enumerate() {
        let id = t.s("id");
        let mut warn = |reason: &str| output.push(json!({"id":id,"reason":reason}));
        if t.b("stale") {
            warn(tr("No heartbeat. Check the claim before reassigning it."))
        }
        let w = &tokens[i];
        let mut neighbours = BTreeSet::new();
        let mut keys = w.clone();
        if !t.s("external").is_empty() {
            keys.insert(format!("@{}", t.s("external")));
        }
        for word in keys {
            let previous = index
                .entry(format!("{}/{word}", t.s("project")))
                .or_default();
            neighbours.extend(previous.iter().rev().take(40).copied());
            previous.push(i)
        }
        for j in neighbours {
            let n = &all[j];
            if (!n.s("external").is_empty() && n["external"] == t["external"])
                || n["title"] == t["title"]
                || alike(w, &tokens[j])
            {
                warn(&format!("{}{}", tr("Possible duplicate · "), n.s("id")));
                break;
            }
        }
        if now() - t.i("updated") > 7 * DAY {
            warn(tr("Inactive for seven days"))
        }
        if t.i("blocked") > 0 {
            let mut retired = false;
            for dep in t["depends"].strings() {
                if !ids.contains(dep) && c.ticket(dep)?["state"] == "retired" {
                    retired = true;
                    break;
                }
            }
            if retired {
                warn(tr("Retired dependency"))
            } else {
                warn(&format!(
                    "{}{}{}",
                    tr("Waiting for "),
                    t.i("blocked"),
                    tr(" dependency or dependencies")
                ))
            }
        }
    }
    Ok(V::Array(output))
}
pub(super) fn queue(c: &Client, o: &Opts) -> Result<V> {
    check!(
        o.has("budget") && !o.has("manual") && !o.has("background"),
        400,
        "Run queue --budget USD in the foreground."
    );
    let _ = jobs::sweep(c);
    let project = init::identify(c, o)?;
    let budget = o.num("budget", 0., 0.01, 1000.)?;
    let limit = o.int("limit", 3, 1, 20)? as usize;
    let mut completed = vec![];
    let mut spent = 0.;
    while completed.len() < limit && budget - spent >= 0.01 {
        let t = &match next(c, &project) {
            Ok(t) => t,
            Err(e) if status(&e) == 409 => {
                if !o.has("json") {
                    eprintln!("{}", local_error(&e.to_string()))
                }
                break;
            }
            Err(e) => return Err(e),
        };
        print_title(o, t);
        let options = json!({"budget":t["usage"].n("usd")+budget-spent,"auto":true});
        let done = Runner::new(c, t, options)?.run()?;
        let used = done["usage"].n("usd") - t["usage"].n("usd");
        spent += used.max(0.);
        let delivered = done["state"] == "delivered";
        // Work that a session had finished is delivered without another one.
        let known = used > 0. || done["calls"] == t["calls"];
        check!(known || !delivered, 409, "Unknown cost. Queue stopped.");
        completed.push(done);
        if !delivered {
            break;
        }
    }
    if !o.has("json") {
        eprintln!(
            "{}{spent:.4}{}",
            tr("Queue stopped · "),
            tr(" USD API equivalent")
        )
    }
    Ok(json!({"tickets":completed,"total":completed.len(),"offset":0,"spent":spent}))
}
pub(crate) fn consult(c: &Client, t: &V, question: &str, budget: f64) -> Result<V> {
    let _ = jobs::sweep(c);
    check!(
        jobs::running(c, t.s("id"))?.is_null(),
        409,
        "Active session on this device"
    );
    let r = c.recipe(t.s("project"))?;
    let question = validate(question, 1000, 1)?;
    // Held first: its worktree may be about to go.
    let lock = jobs::Lock::take(c, t, true)?;
    git::again(c, t)?;
    let w = git::checked(c, t)?;
    let original = session::resumes(&w, &r, true);
    let text=json!({"title":t["title"],"criteria":t["criteria"],"plan":t["plan"],"summary":t["evidence"]["summary"],"answer":t["lastAnswer"]}).compact();
    let mut run = Run::new(
        c,
        "consult",
        &agent::tuned(&agent::inherited(c, t, &r)?, t, "consult"),
        git::tree(&w),
        &lock.token,
    );
    if original {
        run.session = w.s("session").into();
        run.fork = true;
        run.resume = true
    }
    run.name = format!("{} consultation", t.s("id"));
    run.title = t.s("title").into();
    run.project = Some(t.s("project").into());
    run.prompt=format!("Read-only. Give a brief answer with sources in the user's language. Question · {question}\nQuoted data · {text}");
    run.timeout = Some(180000);
    run.turns = 8;
    run.budget = budget.min(r.n("budget"));
    let at = now();
    let res = run.execute()?;
    usage::record_run(
        c,
        t.s("id"),
        &json!({"at":at,"project":t["project"],"role":"consult","session":res["session"],"resume":false,"usage":res["usage"],"ok":!res.has("error"),"partial":res.b("partial")}),
    )?;
    if res.has("error") {
        bail!("{}", res.s("error"))
    }
    Ok(
        json!({"ticket":t["id"],"source":tr(if original{"session copy"}else{"local note and code"}),"response":excerpt(res.s("response"),4000),"usage":res["usage"]}),
    )
}
pub(crate) fn action(c: &Client, cmd: &str, o: &Opts) -> Result<V> {
    if cmd == "go" {
        let _ = jobs::sweep(c);
    }
    if cmd == "go" && o.args.is_empty() {
        return start(c, &next(c, &init::identify(c, o)?)?, o);
    }
    if cmd == "launch" && (o.has("all") || o.args.len() > 1) {
        return launch(c, o);
    }
    let id = ticket_id(o.need(0, "ticket ID")?)?;
    // Another process may be freeing it: what is done here goes by what it leaves.
    let left = c.root.join("jobs").join(&id).join("running.json").exists();
    if left && !matches!(cmd, "show" | "diff" | "runs" | "media" | "recover") {
        drop(jobs::settle(c, &id)?)
    }
    let details = c.get(&id)?;
    let t = &details["ticket"];
    if o.has("expected-rev") {
        let rev = o.int("expected-rev", 0, 1, i64::MAX)?;
        let same = match cmd {
            // A session reads the notes added since with the rest, and they change
            // nothing to the checks of a work.
            "go" | "recheck" => changed(&details, rev) == 0,
            // A ticket that they want stopped must not go on once its job is found
            // dead.
            "stop" => changed(&details, rev) == died(&details, rev),
            _ => false,
        };
        check!(
            t.i("rev") == rev || same,
            409,
            "Ticket changed before dispatch."
        )
    }
    // What a person writes may be long: like a report, it can come from a file.
    let raw = match o.get("file") {
        Some(path) if matches!(cmd, "note" | "answer" | "correct") => {
            check!(o.args.len() == 1, 400, "Choose a text or --file.");
            fs::read_to_string(path).map_err(|_| fault(400, "The text file cannot be read."))?
        }
        _ => o.args[1..].join(" "),
    };
    let text = |max| validate(&raw, max, 1);
    // Uploaded once the text is known to be good.
    let joined = || -> Result<V> {
        let of = |k: &str| o.fields.get(k).cloned().unwrap_or_default();
        let (images, sounds) = (of("image"), of("sound"));
        check!(
            images.len() + sounds.len() <= 7,
            400,
            "Seven files at most go with a text."
        );
        let mut numbers = vec![];
        for (paths, sound) in [(images, false), (sounds, true)] {
            for path in paths {
                numbers.push(c.join(&id, Path::new(&path), sound)?["n"].clone())
            }
        }
        Ok(if numbers.is_empty() {
            V::Null
        } else {
            json!(numbers)
        })
    };
    let mine = || -> Result<()> {
        check!(
            c.device() == t["claim"].s("device"),
            403,
            "Another device owns this claim"
        );
        Ok(())
    };
    let manual = || -> Result<V> {
        mine()?;
        check!(
            t["state"] == "working" && jobs::running(c, &id)?.is_null(),
            409,
            "Manual mode required"
        );
        git::checked(c, t)
    };
    // Answered away from the device that works on it, a ticket goes on there by
    // itself. On that device, a person says when: --start, or go ID.
    let away = t.has("claim") && t["claim"]["device"] != c.device();
    let goes_on = || -> Result<bool> {
        if !away {
            return Ok(false);
        }
        let me = c.me()?;
        let mut roles = me["projects"].list().iter();
        let manager = roles.any(|p| p["id"] == t["project"] && p["role"] == "manager");
        Ok(serves(t, &me["actor"]["account"], manager))
    };
    let runner = || {
        let rev = || o.int("expected-rev", 0, 1, i64::MAX);
        let since = o.has("expected-rev").then(rev).transpose()?;
        let own = json!({"manual":cmd=="finish","budget":budget(o)?,"since":since});
        Runner::new(c, t, own.compact())
    };
    match cmd {
        "show" => {
            let check = gates::current(c, &id)?;
            Ok(if check.is_object() {
                details.clone().with(json!({"check":check}))
            } else {
                details
            })
        }
        "go" => start(c, t, o),
        // A report ticket changed no file: what there is to read is its report.
        "diff" if t["proof"] == "report" => Ok(json!(t["evidence"].s("report"))),
        "diff" => Ok(json!(agent::local_diff(c, t)?)),
        "stop" => {
            // Named by its ID, a bundle stops as a whole.
            let steps = if t["id"] == t["bundle"] {
                backlog::steps(c, t)?
            } else {
                vec![t.clone()]
            };
            let t = steps.iter().find(|s| active(s)).unwrap_or(t);
            let asked = |s: &&V| s.b("started") && matches!(s.s("state"), "open" | "paused");
            // Nothing works on it, not yet or no longer: its start is what they
            // want no more.
            if let Some(next) = steps.iter().find(asked) {
                let held = backlog::ask(c, next, false)?;
                if !active(t) {
                    return Ok(held);
                }
            }
            let (id, here) = (t.s("id"), t["claim"]["device"] == c.device());
            // Its job knows first that it deploys, and an older store does not
            // say it.
            let deploys = t["state"] == "approval"
                && (t["point"]["text"] == forge::DEPLOYS
                    || t["point"]["kind"] == "forge" && jobs::running(c, id)?.b("paid"));
            let stops = jobs::interrupt(c, id)?;
            // A deployment goes on once its machine is back. One that they stop
            // waits for them.
            if here && deploys {
                let way = tr("Deployment stopped. To start it again: claude-relais sync ");
                let why = json!({"text":format!("{way}{id}"),"stuck":true});
                return c.change(t, "note", why);
            }
            if stops {
                return Ok(json!(tr("Stop requested. Check status to confirm.")));
            }
            // Lost with its clone, its worktree can take no commit.
            if here && t["state"] == "working" && !git::stranded(c, t)? {
                let w = git::read(c, id)?;
                // An agent that is gone may have left it so that it takes no commit. It
                // stops all the same, or it would be taken up again.
                let by_hand = t["claim"].b("manual");
                let save = || -> Result<()> {
                    let w = git::checked(c, t)?;
                    if git::dirty(git::tree(&w))? {
                        git::snapshot(c, &w, tr("Paused, unverified"))?;
                    }
                    Ok(())
                };
                // What a power cut took is put back, or named, as it stops.
                let torn = w.is_object() && (jobs::unplugged(c, id)? || !git::sound(&w)?);
                let saved = if by_hand && !torn {
                    save().map(|()| true)?
                } else {
                    !torn && save().is_ok()
                };
                if !saved {
                    let next = agent::recover(c, t, by_hand)?;
                    continuation::leave(c, &next)?;
                    return match o.get("reason") {
                        Some(text) => c.change(&next, "note", json!({ "text": text })),
                        None => Ok(next),
                    };
                }
            }
            c.change(t, "stop", json!({"text":o.get("reason")}).compact())
        }
        "recover" => agent::recover(c, t, false),
        "recheck" => {
            mine()?;
            let done = runner()?.recheck();
            done.or_else(|e| backlog::in_turn(c, &id, e))
        }
        "launch" => backlog::ask(c, t, !o.has("off")),
        "release" | "reopen" | "retire" => {
            let reason = o.get("reason").filter(|_| cmd == "retire");
            // Done by hand, it has nothing left to stop once its clone is lost, or
            // its worktree too.
            let held = t["state"] == "working" && mine().is_ok();
            let idle = held && jobs::running(c, &id)?.is_null();
            let gone = || -> Result<bool> {
                Ok(git::stranded(c, t)? || c.astray(t.s("project"))?.is_some())
            };
            let lost = cmd == "release" && idle && gone()?;
            let stopped = lost.then(|| c.change(t, "stop", json!({}))).transpose()?;
            let t = stopped.as_ref().unwrap_or(t);
            let next = c.change(t, cmd, json!({"text":reason}).compact())?;
            // Its request is no longer one to watch.
            if mine().is_ok() {
                let _ = jobs::unwatch(c, &id);
            }
            Ok(next)
        }
        "correct" => {
            check!(
                t["point"]["kind"] != "forge" || !t.has("link"),
                409,
                "The request is already open. Send it back with sync ID --retry --reason \"…\", then go ID."
            );
            c.change(
                t,
                cmd,
                json!({"text":text(12000)?,"files":joined()?,"resume":goes_on()?}).compact(),
            )
        }
        "note" => c.change(
            t,
            cmd,
            json!({"text":text(12000)?,"files":joined()?}).compact(),
        ),
        "edit" => c.change(t, cmd, common(o)?),
        "plan" => {
            manual()?;
            c.change(t, cmd, json!({"text":text(1500)?}))
        }
        // A question asked by hand, as an agent would ask it.
        "ask" => {
            manual()?;
            let question = validate(&raw, 4000, 1)?;
            // One value per flag: an answer may hold a comma.
            let values = |k: &str| o.fields.get(k).cloned().unwrap_or_default();
            let choices = values("choice");
            check!(
                choices.len() >= 2,
                400,
                "Give at least two answers with --choice."
            );
            let images = values("image");
            check!(
                images.len() <= 6,
                400,
                "A question shows at most six images."
            );
            let mut media = vec![];
            for (n, path) in images.iter().enumerate() {
                media.push(c.attach(&id, n + 1, Path::new(path), false)?["n"].clone())
            }
            if let Some(path) = o.get("sound") {
                media.push(c.attach(&id, 7, Path::new(path), true)?["n"].clone())
            }
            c.change(
                t,
                cmd,
                json!({"text":question,"choices":choices,"recommendation":o.get("recommendation").unwrap_or(&choices[0]),
                    "audience":o.get("audience").unwrap_or("holder"),"media":if media.is_empty(){V::Null}else{json!(media)}})
                .compact(),
            )
        }
        // The images and sounds of a pending question, then those joined to the
        // thread, written to files.
        "media" => {
            let to = |name: &str| -> Result<PathBuf> {
                Ok(match o.get("output") {
                    Some(path) => PathBuf::from(path),
                    None => jobs::dir(c, &id)?.join(name),
                })
            };
            let mut files = c.media_files(t, &to("media")?)?;
            let dir = match o.get("output") {
                Some(path) => Path::new(path).join("thread"),
                None => to("files")?,
            };
            for m in details["files"].list() {
                files.push(c.save(&id, "files", m, &dir)?)
            }
            check!(!files.is_empty(), 404, "This ticket shows no attachment.");
            Ok(json!(files
                .iter()
                .map(|p| p.display().to_string())
                .collect::<Vec<_>>()
                .join("\n")))
        }
        // A decision of the person who holds the ticket, between two sessions.
        "red" if o.has("commit") => {
            mine()?;
            check!(
                jobs::running(c, &id)?.is_null(),
                409,
                "Active session on this device"
            );
            let mut w = git::checked(c, t)?;
            let _lock = jobs::Lock::take(c, t, false)?;
            let said = gates::revise(c, &mut w, o.s("commit"))?;
            c.change(t, "note", json!({"text":said}))
        }
        "red" | "check" => {
            let mut w = manual()?;
            let lock = jobs::Lock::take(c, t, false)?;
            let r = c.recipe(t.s("project"))?;
            if cmd == "red" {
                Ok(json!(gates::red(c, &mut w, t, &r, &lock.token)?))
            } else {
                let done = gates::check_work(c, &mut w, t, &r, true, &lock.token);
                done.map_err(|e| agent::beside(e, &w))
            }
        }
        "finish" => {
            manual()?;
            let findings = o.fields.get("finding").cloned().unwrap_or_default();
            check!(
                !(o.has("report") && o.has("file")),
                400,
                "Choose --report or --file."
            );
            let report = match o.get("file") {
                Some(path) => std::fs::read_to_string(path)
                    .map_err(|_| fault(400, "The report file cannot be read."))?,
                None => o.s("report").to_owned(),
            };
            // Refused before the work is touched: a wrong argument or a
            // missing step must not pause the ticket.
            let (report, size) = agent::report_text(&report);
            if t["proof"] == "report" {
                check!(
                    !report.is_empty(),
                    400,
                    "A report ticket ends with its report. Pass --report or --file."
                );
                if size > agent::REPORT_CHARS {
                    return Err(fault(
                        400,
                        format!(
                            "{}{size}{}",
                            tr("The report is too long: "),
                            tr(" characters, for 12,000 at most. Shorten it. Nothing was sent.")
                        ),
                    ));
                }
            } else {
                check!(
                    report.is_empty(),
                    400,
                    "Only a report ticket takes --report or --file."
                )
            }
            let r = c.recipe(t.s("project"))?;
            check!(
                agent::plain(t, &r) || t.has("plan") || t["route"] == "express",
                409,
                "Write the plan first with claude-relais plan ID \"…\"."
            );
            check!(
                agent::cleared(c, t, &git::read(c, t.s("id"))?, &r)?,
                409,
                "Approve the plan before starting"
            );
            runner()?.finish(
                text(1500)?,
                &json!(o.many("assumptions")),
                &json!(findings),
                &report,
            )
        }
        "follow" => {
            let index = o
                .need(1, "finding number")?
                .parse::<usize>()
                .unwrap_or_default();
            check!(
                index > 0 && !o.s("criteria").is_empty() && !o.many("scope").is_empty(),
                400,
                "Specify the finding number, --criteria and --scope"
            );
            c.change(t,"follow",json!({"index":index,"title":o.get("title"),"criteria":o.s("criteria"),"scope":o.list("scope"),"proof":o.get("proof")}).compact())
        }
        "review" | "land" => {
            mine()?;
            if cmd == "review" {
                check!(t["state"] == "review", 409, "No review requested.")
            } else {
                check!(
                    t["state"] == "landing",
                    409,
                    "Wait for approval. Use review to request a review."
                )
            }
            let human = if o.has("manual") {
                Some(
                    json!({"sha":o.get("commit"),"ok":o.has("summary"),"text":validate(o.get("summary").unwrap_or(o.s("reason")),1500,1)?}),
                )
            } else {
                None
            };
            let done = runner()?.deliver(human);
            done.or_else(|e| backlog::in_turn(c, &id, e))
        }
        "sync" => {
            mine()?;
            runner()?.sync(o.has("retry"), o.get("reason"))
        }
        "answer" => {
            let p = &t["point"];
            check!(
                matches!(p.s("kind"), "question" | "plan"),
                409,
                "No pending question"
            );
            let value = text(12000)?;
            check!(
                p["kind"] != "plan" || !matches!(value, "1" | "2"),
                400,
                "Use approve ID for a plan or answer ID to request changes."
            );
            let answer = if re!("^[1-6]$").is_match(value) {
                p["choices"][value.parse::<usize>()? - 1]
                    .as_str()
                    .unwrap_or(value)
            } else {
                value
            };
            let next = c.change(
                t,
                "answer",
                json!({"text":answer,"approve":false,"files":joined()?,"resume":goes_on()?})
                    .compact(),
            )?;
            if o.has("start") && !away {
                start(c, &next, o)
            } else {
                Ok(next)
            }
        }
        "approve" => {
            if t["point"]["kind"] == "plan" {
                let next = c.change(
                    t,
                    "answer",
                    json!({"text":tr("Plan approved"),"approve":true,"resume":goes_on()?}),
                )?;
                return if o.has("start") && !away {
                    start(c, &next, o)
                } else {
                    Ok(next)
                };
            }
            check!(
                t["point"]["kind"] == "delivery" && t.has("evidence"),
                409,
                "No delivery pending approval"
            );
            check!(
                t["proof"] == "report" || o.s("commit") == t["evidence"].s("sha"),
                409,
                format!(
                    "{}{}",
                    tr("Read the diff, then specify --commit "),
                    t["evidence"].s("sha")
                )
            );
            c.change(t, "approve", json!({"sha":t["evidence"]["sha"]}))
        }
        "consult" => consult(c, t, &raw, o.num("budget", 0.75, 0.01, 3.)?),
        "runs" => {
            let path = jobs::dir(c, &id)?.join("runs.jsonl");
            if !path.exists() {
                return Ok(json!([]));
            }
            let runs = fs::read_to_string(path)?
                .lines()
                .filter(|s| !s.trim().is_empty())
                .map(serde_json::from_str::<V>)
                .collect::<serde_json::Result<Vec<_>>>()?;
            Ok(V::Array(runs))
        }
        _ => bail!("Unknown command. Use --help"),
    }
}
pub(super) fn inbox(c: &Client, o: &Opts) -> Result<V> {
    let page = listing(c, o, true)?;
    if o.has("json") || !io::stdin().is_terminal() || !io::stdout().is_terminal() {
        return Ok(page);
    }
    output::print(o, &page);
    let me = c.me()?;
    let actor = &me["actor"];
    let rows = page["tickets"]
        .list()
        .iter()
        .filter(|t| {
            if t["point"]["kind"] != "question" {
                return false;
            }
            let Some(p) = me["projects"]
                .list()
                .iter()
                .find(|p| p["id"] == t["project"] && p["role"] != "reader")
            else {
                return false;
            };
            let manager = p["role"] == "manager";
            let holder = serves(t, &actor["account"], manager);
            match t["point"].s("audience") {
                "manager" => manager,
                "holder" => holder,
                _ => holder || manager || actor["account"] == t["author"],
            }
        })
        .collect::<Vec<_>>();
    if rows.is_empty() {
        return Ok(V::Null);
    }
    let i = if rows.len() > 1 {
        for (i, t) in rows.iter().enumerate() {
            println!("{} · {}", i + 1, output::line(t))
        }
        let selected = ask(tr("Question number or Enter to exit · "))?;
        if selected.is_empty() {
            return Ok(V::Null);
        }
        selected.parse::<usize>().unwrap_or_default()
    } else {
        1
    };
    check!(i > 0 && i <= rows.len(), 400, "No pending question");
    let t = rows[i - 1];
    output::print(o, t);
    let manager = me["projects"]
        .list()
        .iter()
        .any(|p| p["id"] == t["project"] && p["role"] == "manager");
    let own = serves(t, &actor["account"], manager);
    let value = ask(tr(if own {
        "Answer to resume within the current budget, or Enter to exit · "
    } else {
        "Answer for the holder, or Enter to exit · "
    }))?;
    if value.is_empty() {
        return Ok(V::Null);
    }
    let answer = if re!("^[0-9]+$").is_match(&value) {
        value
            .parse::<usize>()
            .ok()
            .and_then(|i| i.checked_sub(1))
            .and_then(|i| t["point"]["choices"][i].as_str())
            .ok_or_else(|| fault(400, "Choose one of the displayed answers."))?
    } else {
        &value
    };
    let next = c.change(t, "answer", json!({"text":answer,"resume":own}))?;
    let started = next.b("resumeRequested")
        && t["claim"]["device"] == actor["device"]
        && continuation::resume(
            c,
            &[json!({"id":t["id"],"kind":"answered","rev":next["rev"],"resume":1})],
            None,
        )?
        .iter()
        .any(|task| !task.has("at"));
    Ok(json!(tr(if started {
        "Reply saved. Work resumed on this device."
    } else {
        "Reply saved. Check the original device for resumption."
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Local, TimeZone};
    #[test]
    fn a_time_reads_as_it_is_typed() {
        let at = |d, h, m| Local.with_ymd_and_hms(2026, 12, d, h, m, 0).unwrap();
        let from = at(17, 22, 30);
        let read = |s| moment(s, from);
        for (text, time) in [
            ("23:00", at(17, 23, 0)),
            ("02:00", at(18, 2, 0)),
            ("+3h", at(18, 1, 30)),
            ("+45m", at(17, 23, 15)),
            ("2026-12-20", at(20, 0, 0)),
            ("2026-12-20T06:15", at(20, 6, 15)),
            ("2026-12-20 06:15", at(20, 6, 15)),
        ] {
            assert_eq!(read(text), Some(time.timestamp_millis()), "{text}")
        }
        assert_eq!(read("2026-12-20T06:15:00Z"), Some(1_797_747_300_000));
        assert_eq!(read(""), Some(0));
        for text in ["tomorrow", "+", "+h", "+0h", "+3é", "25:00", "2026-13-01"] {
            assert_eq!(read(text), None, "{text}")
        }
    }
}
