//! Ticket state transitions. Directory contents, commands and transcripts
//! never enter this layer. Only the device holding a claim can submit proof.
use super::*;
const STAGES: &[&str] = &["merged", "published", "deployed"];
/// What an edit that asks for nothing else leaves in the history: the ticket
/// only has another place in the list.
pub(crate) const MOVED: &str = "Updated without changing the request";
/// What a launch leaves in the history of a ticket that had stopped.
pub(crate) const RESUMES: &str = "Resumption requested";
/// How long such a ticket waits for its device before a person is asked again.
const AWAITED: i64 = 24 * 3_600_000;
pub(crate) fn spec(b: &V, a: &V) -> Result<V> {
    let scope = opt_array(&b["scope"], SCOPE_PATHS, 300)?;
    for item in &scope {
        path_spec(item)?;
    }
    let priority = match &b["priority"] {
        V::Null => 2,
        V::String(x) => choice(x, &["1", "2", "3"])?.parse::<i64>()?,
        n => integer(n, 1, 3)?,
    };
    // A risk the scope gave is not one the person asked for: the scope may
    // still change, and on the plain path the change itself says who reviews.
    let asked =
        choice(value_str(b, "risk", "low")?, &["high", "low"])? == "high" && !b.b("byScope");
    let by_scope = !asked && scope.iter().any(|s| high_risk(strip_line(s)));
    let depends = opt_array(&b["depends"], 16, 220)?
        .iter()
        .map(|s| ticket_id(s))
        .collect::<Result<Vec<_>>>()?;
    let mut conditions: Vec<V> = vec![];
    if b.has("conditions") {
        check!(b["conditions"].is_array() && b["conditions"].list().len() <= 16);
        for c in b["conditions"].list() {
            let id = ticket_id(c.s("id"))?;
            check!(
                depends.contains(&id) && !conditions.iter().any(|x| x["id"] == id),
                400,
                "Each condition must name a distinct dependency"
            );
            conditions.push(json!({"id":id,"stage":choice(c.s("stage"),STAGES)?}))
        }
    }
    check!(
        !b.b("keepTests") || b["proof"] != "tests",
        400,
        "Choose command to run existing tests without changing them."
    );
    // A report ticket ends with a text the person reads. It changes no file, so
    // it has no checks to pass, no diff to review and nothing to chain.
    let report = b["proof"] == "report";
    check!(
        !report || (!b.has("bundle") && !b.b("keepTests")),
        400,
        "A report ticket stands alone"
    );
    let assignee = value_str(b, "assignee", a.s("account"))?;
    if assignee != "*" {
        slug(assignee)?;
    }
    let mut value = json!({
        "title":field(&b["title"],180,1)?,"criteria":field(&b["criteria"],REQUEST_CHARS,1)?,"origin":field(&b["origin"],200,1)?,
        "topic":validate(value_str(b,"topic","General")?,100,1)?,
        "route":if report{"delegated"}else{choice(value_str(b,"route","delegated")?,&["delegated","express","here"])?},
        "proof":choice(b.s("proof"),&["tests","regression","command","visual","report"])?,
        "scope":scope,"risk":if !report&&(asked||by_scope){"high"}else{"low"},"depends":depends,"priority":priority,
        "assignee":assignee,"external":validate(value_str(b,"external","")?,240,0)?,
        "state":"open","started":false,"usage":empty_usage(),"questions":0,"attempts":0,"reviews":0
    });
    if b.has("notBefore") && b["notBefore"] != 0 {
        let at = b["notBefore"]
            .as_i64()
            .filter(|n| (1..8_640_000_000_000_000).contains(n));
        check!(at.is_some(), 400, "Use a time in milliseconds");
        value["notBefore"] = json!(at)
    }
    if b.b("keepTests") {
        value["keepTests"] = json!(true)
    }
    if by_scope && !report {
        value["byScope"] = json!(true)
    }
    if !conditions.is_empty() {
        value["conditions"] = json!(conditions)
    }
    if b.has("uses") {
        let uses = array(&b["uses"], 6, 220)?;
        for p in &uses {
            slug(p)?;
        }
        value["uses"] = json!(uses)
    }
    if b.has("design") && b["design"] != "" {
        value["design"] = json!(field(&b["design"], 4000, 1)?)
    }
    if b.has("bundle") {
        value["bundle"] = json!(ticket_id(b.s("bundle"))?)
    }
    // Left out, the project's own model and effort apply.
    if b.has("model") && b["model"] != "" {
        let model = field(&b["model"], 128, 1)?;
        check!(
            re!(r"^[A-Za-z0-9][A-Za-z0-9._:/@\[\]-]*$").is_match(model),
            400,
            "Invalid model name"
        );
        value["model"] = json!(model)
    }
    if b.has("effort") && b["effort"] != "" {
        value["effort"] = json!(choice(b.s("effort"), EFFORTS)?)
    }
    Ok(value)
}
pub(super) fn proof(t: &mut V, b: &V, at: i64, previous: &[String]) -> Result<V> {
    if t["proof"] == "report" {
        let head = sha(b.s("sha"))?;
        check!(
            head == sha(b.s("base"))? && opt_array(&b["files"], 500, 500)?.is_empty(),
            409,
            "A report ticket changes no file"
        );
        return Ok(
            json!({"sha":head,"base":head,"files":[],"gates":[],"complete":false,"assumptions":opt_array(&b["assumptions"],8,400)?,
            "summary":field(&b["summary"],4000,1)?,"report":field(&b["report"],12000,1)?,"checkedAt":at}),
        );
    }
    let files = array(&b["files"], 500, 500)?;
    let gates = array(&b["gates"], 16, 220)?;
    check!(
        !files.is_empty() && !gates.is_empty(),
        409,
        "No changes or missing evidence"
    );
    check!(
        gates
            .iter()
            .all(|s| matches!(s.as_str(), "check" | "regression")),
        400,
        "Unknown check"
    );
    // On the plain path the scope is a hint, and the launcher has decided from
    // the diff whether a review is due. The guided path holds the ticket to it.
    // A folder stands for files that the launcher alone has compared with it.
    let beyond = |file: &String| {
        crate::handover::folder(file).is_none()
            && !previous.contains(file)
            && !in_scope(file, &t["scope"])
    };
    if b.b("high") || (!b.b("plain") && files.iter().any(|file| high_risk(file) || beyond(file))) {
        t["risk"] = json!("high")
    } else if b.b("plain") && t.b("byScope") {
        t["risk"] = json!("low")
    }
    // The change has now spoken: what it found stays, as on any ticket.
    t.without(&["byScope"]);
    if !gates.iter().any(|s| s == "regression") {
        check!(!finale(t), 409, "A bundle-wide check is required");
        check!(!joint(t), 409, "A joint regression check is required");
        check!(t["proof"] != "regression", 409, "Regression check required");
    }
    check!(
        t["proof"] != "tests" || !b.s("red").is_empty(),
        409,
        "Missing failing test"
    );
    let (commit, base) = (sha(b.s("sha"))?, sha(b.s("base"))?);
    check!(commit != base, 409, "No changes to deliver");
    let mut e = json!({"sha":commit,"base":base,"files":files,"gates":gates,"complete":b.b("complete"),"assumptions":opt_array(&b["assumptions"],if finale(t){96}else{8},400)?,"summary":field(&b["summary"],4000,1)?,"checkedAt":at});
    if !b.s("red").is_empty() {
        let red = sha(b.s("red"))?;
        check!(
            red != commit && red != base,
            409,
            "A separate failing test commit is required"
        );
        e["red"] = json!(red)
    }
    // Once for this ticket and those built on it.
    if b["later"] == true && !gates.iter().any(|s| s == "regression") {
        e["later"] = json!(true)
    }
    let mut commands = vec![];
    for cmd in b["commands"].strings() {
        if reportable(cmd) && !commands.contains(&cmd) {
            commands.push(cmd)
        }
        if commands.len() >= gates.len() {
            break;
        }
    }
    if !commands.is_empty() {
        e["commands"] = json!(commands)
    }
    let known = opt_array(&b["known"], 20, 300)?;
    if !known.is_empty() {
        e["known"] = json!(known)
    }
    if b.b("plain") {
        e["plain"] = json!(true)
    }
    if b.b("inline")
        && t["route"] == "express"
        && t["calls"].i("patch") == 0
        && t["calls"].i("worker") == 0
    {
        e["inline"] = json!(true)
    }
    if joint(t) && b["peers"].is_array() {
        let mut peers = vec![];
        for p in b["peers"].list() {
            peers.push(json!({"project":slug(p.s("project"))?,"sha":sha(p.s("sha"))?}))
        }
        e["peers"] = json!(peers)
    }
    Ok(e)
}
/// The tickets not delivered yet that this one is built on, the nearest first:
/// those it starts from, then those whose work it still has.
fn build(t: &mut V, b: &V) -> Result<()> {
    let on = opt_array(&b["on"], 4, 20)?;
    let on = on.iter().map(|id| ticket_id(id));
    let on = on.collect::<Result<Vec<_>>>()?;
    if on.is_empty() {
        t.without(&["on"])
    } else {
        t["on"] = json!(on)
    }
    Ok(())
}
/// Written in the history when the project lets its checks and its review
/// approve, with the mark kept on the evidence.
const RULED: &[(&str, &str)] = &[
    (
        "auto:checks",
        "Approved by the rule of the project: the checks have passed.",
    ),
    (
        "auto:review",
        "Approved by the rule of the project: the review found nothing to fix.",
    ),
    (
        "auto:report",
        "Approved by the rule of the project: a report waits for no one.",
    ),
];
const RULED_PLAN: &str = "Plan accepted by the rule of the project.";
pub(super) fn ruled(approval: &str) -> Option<&'static str> {
    RULED
        .iter()
        .find(|(mark, _)| *mark == approval)
        .map(|(_, text)| *text)
}
/// What becomes of a result whose checks have passed. Returns where an
/// approval comes from when the project lets its checks and its review give
/// it: never from a person, and never for what only a person can judge.
fn verify(t: &mut V, checks: bool) -> String {
    let high = t["risk"] == "high";
    let e = &t["evidence"];
    if high && !e.has("review") {
        t["state"] = json!("review");
        return String::new();
    }
    if checks
        && !intermediate(t)
        && !e.has("approval")
        && e["assumptions"].list().is_empty()
        && t["proof"] != "visual"
    {
        let mark = if e.has("report") {
            "auto:report"
        } else if e.has("review") {
            "auto:review"
        } else {
            "auto:checks"
        };
        t["evidence"]["approval"] = json!(mark);
        if mark == "auto:report" {
            t.merge(json!({"delivery":"Report","state":"delivered"}));
            t.without(&["claim"])
        } else {
            t["state"] = json!("landing")
        }
        return format!("\n\n{}", ruled(mark).unwrap());
    }
    if !intermediate(t)
        && !e.has("approval")
        && (high
            || !e["assumptions"].list().is_empty()
            || !e.b("complete")
            || t["proof"] == "visual")
    {
        let text = if t["proof"] == "report" {
            "Approve the report after reading it.".to_owned()
        } else {
            format!(
                "Approve commit {} after reading the diff and the evidence.",
                cut(e.s("sha"), 12)
            )
        };
        t.merge(json!({"state":"approval","point":{"kind":"delivery","text":text,"choices":["Approve","Correct"]}}));
        return String::new();
    }
    t["state"] = json!("landing");
    String::new()
}
fn allowed(t: &V, states: &[&str]) -> Result<()> {
    check!(
        states.contains(&t.s("state")),
        409,
        "Action unavailable in this state"
    );
    Ok(())
}
fn pause(t: &mut V, reason: &str, text: &str) -> String {
    t.merge(
        json!({"state":"paused","point":{"kind":reason,"text":text,"choices":["Resume","Retire"]}}),
    );
    text.to_owned()
}
/// A session stopped before its end. A review without a verdict is
/// remembered: the work it was reading is done.
fn halt(t: &mut V, reason: &str, text: &str) -> String {
    let step = t["state"].clone();
    let text = pause(t, reason, text);
    if step == "review" || step == "landing" {
        t["point"]["step"] = step
    }
    text
}
/// No longer asked to go on, a ticket that stopped waits for a person again.
fn unasked(t: &mut V) {
    t.without(&["resumeRequested"]);
    if t["state"] == "paused" && t.has("point") {
        t["point"].without(&["until"])
    }
}
fn begin(t: &mut V, b: &V, a: &V, now: i64) -> Result<()> {
    let session = uuid(b.s("session"))?;
    t.without(&["resumeRequested", "evidence", "point", "link"]);
    let mut claim = json!({"account":a["account"],"device":a["device"],"label":a["label"],"session":session,"since":t["claim"]["since"].as_i64().unwrap_or(now)});
    if b.b("watch") {
        claim["watched"] = json!(true)
    }
    if b.b("managed") {
        claim["managed"] = json!(true)
    }
    if b.b("manual") {
        claim["manual"] = json!(true)
    }
    t.merge(json!({"state":"working","started":true,"attempts":t.i("attempts")+1,"claim":claim,"session":session}));
    if t.has("bundle") {
        t["stageDevice"] = a["device"].clone()
    }
    Ok(())
}
/// Taken from the list everyone shares, a ticket returns to it.
fn give_back(t: &mut V) {
    if t.b("offered") {
        t["assignee"] = json!("*");
        t.without(&["offered"])
    }
}
pub(super) fn usage(raw: &V) -> Result<V> {
    check!(raw.is_object());
    let mut out = empty_usage();
    for (key, n) in out.as_object_mut().unwrap() {
        if !raw[key].is_null() {
            number(&raw[key], 0., 1e12)?;
            if key != "usd" && key != "seconds" {
                check!(raw[key].as_u64().is_some(), 400, "Invalid token count");
            }
            *n = raw[key].clone()
        }
    }
    Ok(out)
}
/// What a session of a ticket was opened for.
pub(super) const ROLES: &[&str] = &["patch", "worker", "plan", "review"];
pub(super) fn counts() -> V {
    json!({"patch":0,"worker":0,"plan":0,"review":0,"partial":0})
}
fn record(t: &mut V, b: &V) -> Result<()> {
    let amount = usage(&b["usage"])?;
    add_usage(&mut t["usage"], &amount);
    if b.has("role") {
        let role = choice(b.s("role"), ROLES)?;
        if !t.has("costs") {
            t["costs"] = json!({})
        }
        // Requests that only kept the cache while a command was running.
        let waits = if b.has("waits") {
            integer(&b["waits"], 0, amount.i("requests"))?
        } else {
            0
        };
        let cost = &t["costs"][role];
        let waits = cost.i("waits") + waits;
        t["costs"][role] = json!({"requests":cost.i("requests")+amount.i("requests"),"usd":cost.n("usd")+amount.n("usd"),"waits":(waits>0).then_some(waits)}).compact();
        if !t.has("calls") {
            t["calls"] = counts()
        }
        let counts = &mut t["calls"];
        counts[role] = json!(counts.i(role) + 1);
        if b.b("partial") {
            counts["partial"] = json!(counts.i("partial") + 1)
        }
        // The first implementation run after an answer is a subset of the
        // total, never an additional charge.
        if t.b("measureReply") && role != "review" && t["state"] == "working" {
            if !t.has("afterReply") {
                t["afterReply"] = json!({"runs":0,"partial":0,"usage":empty_usage()})
            }
            let sample = &mut t["afterReply"];
            sample["runs"] = json!(sample.i("runs") + 1);
            if b.b("partial") {
                sample["partial"] = json!(sample.i("partial") + 1)
            }
            add_usage(&mut sample["usage"], &amount);
            t.without(&["measureReply"])
        }
    }
    Ok(())
}

// The ticket row and its audit event use this same timestamp. A second
// clock read here can put a milestone after its own revision on export.
pub(super) struct Revision<'a> {
    pub actor: &'a V,
    pub author: &'a str,
    pub manager: bool,
    pub at: i64,
    /// Questions the project lets a ticket ask.
    pub questions: i64,
    /// Its checks and its review approve its deliveries.
    pub checks: bool,
}

/// How long the device that published a request watches it before a person is asked.
const WATCHED: i64 = 2 * 3_600_000 + 300_000;
/// How long a device says that the rest of a delivery takes, two days at most.
fn lasting(v: &V) -> Result<i64> {
    Ok(integer(v, 1, 172_800)? * 1000)
}
fn release(v: &V) -> Result<&str> {
    let reference = field(v, 100, 1)?;
    check!(
        re!("^[a-zA-Z0-9][a-zA-Z0-9./_+-]*$").is_match(reference) && !reference.contains(".."),
        400,
        "Use a release tag, job ID or deployment ID"
    );
    Ok(reference)
}
pub(super) fn evolve(
    t: &mut V,
    action: &str,
    b: &V,
    revision: Revision<'_>,
    previous: &[String],
) -> Result<String> {
    let Revision {
        actor: a,
        author,
        manager,
        at: now,
        questions: limit,
        checks,
    } = revision;
    let mine = t["claim"]["device"] == a["device"];
    // In a browser the person holds the ticket through their account.
    let holder = a["kind"] == "web" && t["claim"]["account"] == a["account"];
    let owns = manager || author == a["account"] || mine || holder;
    let held = t["claim"]["account"] == a["account"];
    // Taken from the list everyone shares, a ticket is worked on for its
    // author: they may answer too, and the work goes on where it is.
    let theirs = held || t.b("offered") && (manager || author == a["account"]);
    if action == "attest" {
        check!(manager, 403, "Only a project manager can attest a release");
        check!(
            t["state"] == "delivered"
                && !intermediate(t)
                && t["evidence"]["sha"] == sha(b.s("sha"))?,
            409,
            "Confirm the delivered commit"
        );
        let stage = choice(b.s("stage"), STAGES)?;
        let reference = release(&b["reference"])?;
        let mut milestones = t["milestones"].list().to_vec();
        check!(
            !(milestones.iter().any(|m| m["stage"] == stage) || stage == "merged" && t.has("link")),
            409,
            "Milestone already recorded"
        );
        milestones.push(json!({"stage":stage,"reference":reference,"by":a["account"],"at":now}));
        t["milestones"] = json!(milestones);
        return Ok(format!(
            "{stage} · {reference} · {}",
            t["evidence"].s("sha")
        ));
    }
    if t["point"]["kind"] == "request" {
        check!(manager, 403, "A receiving manager must triage the request");
        check!(
            matches!(action, "accept" | "decline"),
            409,
            "Triage the request before starting"
        );
        t.without(&["point"]);
        if action == "decline" {
            t.merge(json!({"state":"retired","declined":true}));
            return Ok("Declined".into());
        }
        return Ok("Accepted".into());
    }
    if action == "reopen" {
        check!(!t.b("declined"), 409, "Submit a new request");
        check!(owns, 403);
        allowed(t, &["retired"])?;
        t.merge(json!({"state":"open","started":false}));
        give_back(t);
        t.without(&["planOK", "point", "link", "evidence"]);
        return Ok("Returned to the backlog".into());
    }
    // A note changes nothing on the ticket: it is kept even once the ticket is closed.
    if action == "note" {
        check!(owns, 403);
        let text = field(&b["text"], 12000, 1)?;
        let merging = mine && t["state"] == "approval" && t["point"]["kind"] == "forge";
        let asked = mine
            && t["state"] == "paused"
            && (t["point"].has("until") || !t.has("point") && t.b("resumeRequested"));
        // Its device gives up on the merge, or cannot go on as it was asked to:
        // the ticket waits for a person, with the reason. Or it is at work after
        // the merge, for that long at most.
        if (merging || asked) && b.b("stuck") {
            let why = cut(text, 1600);
            // One that had its answer waited for nothing else.
            if !t.has("point") {
                pause(t, "machine", "");
            }
            // They may have been told of this ticket before, for another reason.
            if t["point"]["text"] != why {
                t["point"]["news"] = json!(b.i("rev") + 1)
            }
            t["point"]["text"] = json!(why);
            t["point"].without(&["until"]);
            t.without(&["resumeRequested"])
        } else if merging && b.has("lasts") {
            let until = now + lasting(&b["lasts"])?;
            t["point"].merge(json!({"text":cut(text, 1600),"until":until}))
        }
        return Ok(text.into());
    }
    check!(!closed(t), 409, "Closed ticket");
    match action {
        "edit" => {
            check!(owns, 403);
            allowed(t, &["open", "paused"])?;
            let mut merged = t
                .clone()
                .with(b.clone())
                .with(json!({"keepTests":t.b("keepTests")||b.b("keepTests"),"origin":t["origin"]}));
            if t.has("bundle") {
                merged["bundle"] = t["bundle"].clone()
            } else {
                merged.without(&["bundle"])
            }
            if b["risk"] == "high" {
                merged.without(&["byScope"])
            }
            let s = spec(&merged, a)?;
            if t.has("bundle") || t.has("workspacePlan") {
                check!(
                    [
                        "assignee",
                        "depends",
                        "conditions",
                        "route",
                        "design",
                        "topic"
                    ]
                    .iter()
                    .all(|&k| s[k] == t[k])
                        && (!joint(t) || s["proof"] == "regression"),
                    409,
                    "The order, design and assignee of a bundle are fixed"
                );
            }
            check!(
                s["assignee"] == t["assignee"] || (manager && !t.has("claim")),
                403,
                "Only a manager may reassign an unclaimed ticket"
            );
            // Its place in the list and its assignee may change under a ticket
            // asked to start. What its agent is told may not: that takes a new
            // request.
            let same = [
                "title",
                "criteria",
                "scope",
                "proof",
                "keepTests",
                "risk",
                "byScope",
                "uses",
                "route",
                "design",
                "model",
                "effort",
            ]
            .iter()
            .all(|&k| s[k] == t[k]);
            for k in [
                "title",
                "criteria",
                "topic",
                "scope",
                "proof",
                "keepTests",
                "risk",
                "byScope",
                "depends",
                "conditions",
                "uses",
                "priority",
                "assignee",
                "external",
                "route",
                "design",
                "model",
                "effort",
                "notBefore",
            ] {
                if s.has(k) {
                    t[k] = s[k].clone()
                } else {
                    t.without(&[k])
                }
            }
            if t["depends"].list().is_empty() {
                t.without(&["waitingOnRequest"])
            }
            if same {
                return Ok(MOVED.into());
            }
            t["started"] = json!(false);
            unasked(t);
            t.without(&["plan", "planOK", "evidence", "link", "measureReply"]);
            Ok("Specification updated".into())
        }
        "launch" | "hold" | "claim" => {
            // A start uses the machine and the quota of whoever takes the
            // ticket: only that person or a manager asks for it. One that was
            // offered to everyone also goes on for its author.
            let own = t["assignee"] == a["account"];
            let paused = t["state"] == "paused";
            if action == "launch" {
                check!(
                    manager || own || paused && theirs,
                    403,
                    "Only its assignee or a manager starts this ticket"
                );
                check!(
                    own || !paused || !t["claim"].b("manual"),
                    403,
                    "Done by hand, this ticket goes on when its holder says so"
                );
                check!(
                    paused || a["kind"] != "web",
                    403,
                    "The dashboard only has a stopped ticket go on"
                )
            } else if action == "hold" {
                check!(owns || own, 403)
            }
            // Cut short or answered, a ticket goes on by itself until that is
            // withdrawn. Stopped for a person, it does once it is asked for.
            check!(
                t["state"] == "open" || action != "claim" && paused,
                409,
                "Ticket already claimed or closed"
            );
            if action == "launch" && paused {
                t.merge(json!({"started":true,"resumeRequested":true}));
                // Only its device has the work. Once that time has passed, the
                // ticket waits for a person again.
                if t.has("point") {
                    t["point"]["until"] = json!(now + AWAITED)
                }
                return Ok(RESUMES.into());
            }
            if action != "claim" {
                t["started"] = json!(action == "launch");
                unasked(t);
                return Ok(if action == "launch" {
                    "Start requested"
                } else {
                    "Start withdrawn"
                }
                .into());
            }
            check!(
                t["assignee"] == "*" || t["assignee"] == a["account"],
                403,
                "Ticket assigned to another account"
            );
            // Offered to everyone, it now belongs to whoever takes it, until
            // that person gives it back.
            if t["assignee"] == "*" {
                t.merge(json!({"assignee":a["account"],"offered":true}))
            }
            begin(t, b, a, now)?;
            build(t, b)?;
            Ok(format!("Claimed on {}", a.s("label")))
        }
        "stop" => {
            check!(mine || manager, 403);
            check!(active(t), 409, "Ticket inactive");
            Ok(halt(
                t,
                "pause",
                validate(value_str(b, "text", "Pause requested")?, 400, 1)?,
            ))
        }
        "release" | "retire" => {
            let release = action == "release";
            if release {
                check!(mine || manager, 403);
                allowed(t, &["paused", "waiting", "approval"])?;
                t.without(&["planOK", "link", "evidence", "on"]);
            } else {
                check!(owns, 403);
                check!(!active(t), 409, "Stop the job before retiring it");
            }
            t["state"] = json!(if release { "open" } else { "retired" });
            t.without(&[
                "point",
                "claim",
                "resumeRequested",
                "waitingOnRequest",
                "measureReply",
            ]);
            t["started"] = json!(false);
            if release {
                give_back(t);
                Ok("Claim released. Save and transfer local changes separately.".into())
            } else {
                Ok(validate(value_str(b, "text", "Retired")?, 600, 1)?.into())
            }
        }
        "answer" => {
            check!(
                match t["point"].s("audience") {
                    "manager" => manager,
                    "holder" => theirs,
                    _ => owns || held,
                },
                403
            );
            allowed(t, &["waiting"])?;
            let text = field(&b["text"], 12000, 1)?;
            let plan = t["point"]["kind"] == "plan";
            let question = t["point"]["kind"] == "question";
            if plan {
                t["planOK"] = json!(b.b("approve"));
                if !b.b("approve") {
                    t.without(&["plan"])
                }
            }
            t["lastAnswer"] = json!(text);
            if question {
                t["measureReply"] = json!(true)
            }
            if theirs && b.b("resume") && (question || plan && b.b("approve")) {
                t["resumeRequested"] = json!(true)
            }
            t["state"] = json!("paused");
            t.without(&["point"]);
            Ok(text.into())
        }
        "approve" | "correct" => {
            check!(owns, 403);
            allowed(t, &["approval"])?;
            check!(
                t["point"]["kind"] == "delivery",
                409,
                "Changes already published"
            );
            if action == "correct" {
                let text = field(&b["text"], 12000, 1)?;
                t["lastAnswer"] = json!(text);
                if theirs && b.b("resume") {
                    t["resumeRequested"] = json!(true)
                }
                t.without(&["evidence", "link"]);
                return Ok(pause(t, "pause", text));
            }
            let commit = sha(b.s("sha"))?;
            check!(
                t["evidence"]["sha"] == commit,
                409,
                "Review the commit again"
            );
            t["evidence"]["approval"] = a["account"].clone();
            t.without(&["point"]);
            if t["proof"] == "report" {
                // Nothing to integrate: the approved text is the delivery.
                t.merge(json!({"delivery":"Report","state":"delivered"}));
                t.without(&["claim"]);
                return Ok("Approval of the report".into());
            }
            t["state"] = json!("landing");
            Ok(format!("Approval of {commit}"))
        }
        _ => {
            check!(mine, 403, "Another device owns this claim");
            let rules = Rules {
                now,
                limit,
                manager,
                checks,
            };
            holder_action(t, action, b, a, rules, previous)
        }
    }
}

/// What the project allows while a device works on one of its tickets.
struct Rules {
    now: i64,
    limit: i64,
    manager: bool,
    checks: bool,
}
fn holder_action(
    t: &mut V,
    action: &str,
    b: &V,
    a: &V,
    rules: Rules,
    previous: &[String],
) -> Result<String> {
    let Rules {
        now,
        limit,
        manager,
        checks,
    } = rules;
    match action {
        "resume" => {
            allowed(t, &["paused"])?;
            // Its device still holds the verified commit whose review or
            // delivery was cut short: only that step is left to do.
            let step = t["point"]["step"].clone();
            let same = (b.b("review") && step == "review") || (b.b("landing") && step == "landing");
            let verified = (same && t.has("evidence")).then(|| t["evidence"].clone());
            t.without(&["waitingOnRequest"]);
            begin(t, b, a, now)?;
            if let Some(evidence) = verified {
                t.merge(json!({"state":step,"evidence":evidence}))
            }
            Ok(format!("Resumed on {}", a.s("label")))
        }
        "session" => {
            allowed(t, &["working"])?;
            let id = uuid(b.s("session"))?;
            t["session"] = json!(id);
            t["claim"]["session"] = json!(id);
            Ok("New work session".into())
        }
        "usage" => {
            record(t, b)?;
            Ok("Session usage".into())
        }
        "refresh" => {
            // The branch moved under a finished commit. Its device brings the
            // commit up to date and checks it again, in the same step: nobody
            // takes its place meanwhile, and no approval covers the new commit.
            let at_once = b.b("work");
            allowed(
                t,
                if at_once {
                    &["approval", "review", "landing"]
                } else {
                    &["approval", "review"]
                },
            )?;
            check!(
                !t.has("link")
                    && t["evidence"]["sha"] == sha(b.s("sha"))?
                    && (at_once || !t["evidence"].has("approval")),
                409,
                "Commit changed"
            );
            let text = field(&b["text"], 1600, 1)?;
            if !at_once {
                return Ok(pause(t, "machine", text));
            }
            let attempts = t["attempts"].clone();
            begin(t, b, a, now)?;
            t["attempts"] = attempts;
            Ok(text.into())
        }
        "incident" => {
            check!(active(t), 409);
            Ok(halt(
                t,
                if b["reason"] == "return" {
                    "return"
                } else {
                    "machine"
                },
                field(&b["text"], 1600, 1)?,
            ))
        }
        "plan" => {
            allowed(t, &["working"])?;
            check!(!t.b("planOK"), 409, "Plan already approved");
            let plan = field(&b["text"], 1600, 1)?;
            t["plan"] = json!(plan);
            if checks && (t["risk"] == "high" || b.b("high")) {
                t.merge(json!({"risk":"high","planOK":true}));
                return Ok(format!("{plan}\n\n{RULED_PLAN}"));
            }
            if t["risk"] == "high" || b.b("high") {
                t.merge(json!({"risk":"high","state":"waiting","point":{"kind":"plan","text":plan,"choices":["Confirm","Correct"]}}))
            }
            Ok(plan.into())
        }
        "ask" => {
            allowed(t, &["working"])?;
            t.without(&["measureReply"]);
            let text = field(&b["text"], 4000, 1)?;
            let choices = array(&b["choices"], 6, 400)?;
            let recommendation = field(&b["recommendation"], 600, 1)?;
            check!(choices.len() >= 2, 400, "Provide at least two options");
            if b.has("audience") {
                choice(b.s("audience"), &["manager", "holder"])?;
            }
            // The question as it was asked. The history keeps it whole once
            // the answer has replaced it on the ticket: the options left
            // aside, the recommendation and the names of the files it showed.
            let mut whole = vec![text.to_owned(), String::new()];
            whole.extend(
                choices
                    .iter()
                    .enumerate()
                    .map(|(k, choice)| format!("{}. {choice}", k + 1)),
            );
            whole.push(format!("Recommended: {recommendation}"));
            if b.has("audience") {
                whole.push(format!("Audience: {}", b.s("audience")))
            }
            let names = b["media"]
                .list()
                .iter()
                .map(|m| m.s("name"))
                .collect::<Vec<_>>();
            if !names.is_empty() {
                whole.push(format!("Attached: {}", names.join(", ")))
            }
            let whole = whole.join("\n");
            t["questions"] = json!(t.i("questions") + 1);
            if t.i("questions") > limit {
                let stop = "One question too many. Clarify the ticket. ";
                pause(t, "return", &format!("{stop}{text}"));
                return Ok(format!("{stop}{whole}"));
            }
            t.merge(json!({"state":"waiting","point":{"kind":"question","choices":choices,"recommendation":recommendation,"text":text}}));
            if b.has("audience") {
                t["point"]["audience"] = json!(choice(b.s("audience"), &["manager", "holder"])?)
            }
            // Checked against the stored attachments before this transition runs.
            if !b["media"].list().is_empty() {
                t["point"]["media"] = b["media"].clone()
            }
            Ok(whole)
        }
        "submit" => {
            allowed(t, &["working"])?;
            // The plain path has no plan: the session plans as it works.
            let plain = b.b("plain");
            check!(
                plain || t.has("plan") || t["route"] == "express",
                409,
                "Plan required"
            );
            check!(
                plain || t["risk"] != "high" || t.b("planOK"),
                409,
                "Approve the plan before starting"
            );
            t["evidence"] = proof(t, b, now, previous)?;
            build(t, b)?;
            let mut items = t["findings"].list().to_vec();
            for x in opt_array(&b["findings"], 5, 400)? {
                let item = json!(x);
                if !items.contains(&item) && items.len() < 12 {
                    items.push(item)
                }
            }
            if !items.is_empty() {
                t["findings"] = json!(items)
            }
            let rule = verify(t, checks);
            Ok(format!("{}{rule}", t["evidence"].s("summary")))
        }
        "pending-review" | "review" => {
            allowed(t, &["review"])?;
            check!(
                t["evidence"]["sha"] == sha(b.s("sha"))?,
                409,
                "Commit changed"
            );
            if action == "pending-review" {
                let text = field(&b["text"], 700, 1)?;
                t["point"] =
                    json!({"kind":"return","text":text,"choices":["Manual review","Stop"]});
                t["claim"].without(&["watched"]);
                return Ok(text.into());
            }
            let text = field(&b["text"], 1600, 1)?;
            if !b.b("ok") {
                t["lastAnswer"] = json!(text);
                t["reviews"] = json!(t.i("reviews") + 1);
                return Ok(if t.i("reviews") > 1 {
                    pause(t, "return", &format!("Second review rejection. {text}"))
                } else {
                    pause(t, "pause", &format!("Review changes requested. {text}"))
                });
            }
            t["evidence"]["review"] = json!(text);
            t.without(&["point"]);
            let rule = verify(t, checks);
            Ok(format!("{text}{rule}"))
        }
        "published" => {
            allowed(t, &["landing"])?;
            check!(
                !intermediate(t) && t["evidence"].has("approval"),
                409,
                "Publication approval required"
            );
            check!(
                t["evidence"]["sha"] == sha(b.s("sha"))?,
                409,
                "Commit changed"
            );
            let link = field(&b["link"], 500, 1)?;
            check!(re!(r"^https://\S+$").is_match(link));
            t.merge(json!({"link":link,"state":"approval","point":{"kind":"forge","text":"Check the merge on the Git host","choices":["Check"]}}));
            // Its device merges it. Past this time, the request waits for a person.
            if b.b("auto") {
                t["point"]["until"] = json!(now + WATCHED)
            }
            Ok(link.into())
        }
        "rest" => {
            // What is left of this delivery takes nobody's time, and no longer
            // than that: its place goes to the next ticket, and so do its files,
            // unless it waits for that one to land with it.
            allowed(t, &["landing"])?;
            check!(
                t["evidence"]["sha"] == sha(b.s("sha"))?,
                409,
                "Commit changed"
            );
            let text = field(&b["text"], 1600, 1)?;
            let until = now + lasting(&b["lasts"])?;
            let with = b.has("with").then(|| ticket_id(b.s("with"))).transpose()?;
            let holds = (b["holds"] == true).then_some(true);
            t["point"] = json!({"kind":"forge","text":text,"choices":["Check"],"until":until,
                "holds":holds,"with":with})
            .compact();
            Ok(text.into())
        }
        "revision" => {
            allowed(t, &["approval"])?;
            check!(
                t["point"]["kind"] == "forge"
                    && t["link"] == b["link"]
                    && t["evidence"]["sha"] == sha(b.s("sha"))?,
                409,
                "Merge request changed"
            );
            let text = field(&b["text"], 1400, 1)?;
            let n = t.i("revisions") + 1;
            t.merge(json!({"revisions":n,"lastAnswer":text}));
            t.without(&["evidence", "link"]);
            Ok(pause(t, if n > 2 { "return" } else { "pause" }, text))
        }
        "land" | "merged" => {
            if action == "merged" {
                allowed(t, &["approval"])?;
                check!(t["point"]["kind"] == "forge" && b["link"] == t["link"], 409)
            } else {
                allowed(t, &["landing"])?
            }
            let e = &t["evidence"];
            let commit = sha(b.s("sha"))?;
            check!(e["sha"] == commit, 409, "No evidence for this commit");
            check!(
                t["risk"] != "high" || (e.has("review") && (intermediate(t) || e.has("approval"))),
                409,
                "Missing review or approval"
            );
            if b.has("stages") {
                check!(
                    manager || checks,
                    403,
                    "Only a project manager can attest a release"
                );
                check!(b["stages"].is_array() && b["stages"].list().len() <= 3 && !intermediate(t));
                let mut marks: Vec<V> = vec![];
                for m in b["stages"].list() {
                    let stage = choice(m.s("stage"), STAGES)?;
                    check!(
                        marks.iter().all(|x| x["stage"] != stage)
                            && (stage != "merged" || !t.has("link")),
                        409,
                        "Milestone already recorded"
                    );
                    marks.push(json!({"stage":stage,"reference":release(&m["reference"])?,"by":a["account"],"at":now,"auto":true}))
                }
                if !marks.is_empty() {
                    t["milestones"] = json!(marks)
                }
            }
            let delivery = field(&b["delivery"], 500, 1)?;
            t.merge(json!({"delivery":delivery,"state":"delivered"}));
            t.without(&["claim", "point"]);
            Ok(format!("{delivery} · {commit}"))
        }
        _ => Err(fault(404, "Unknown action")),
    }
}
