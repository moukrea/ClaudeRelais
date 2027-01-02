use super::*;
use crate::{backlog, chain, desk, forge, gates};
fn labels() -> &'static V {
    static DATA: OnceLock<V> = OnceLock::new();
    &DATA.get_or_init(|| {
        serde_json::from_str(include_str!("../../resources/labels.json")).expect("built-in labels")
    })[lang()]
}
pub(crate) fn label<'a>(k: &str, value: &'a str) -> &'a str {
    labels()[k][value].as_str().unwrap_or(value)
}
pub(crate) fn decision(point: &V) -> V {
    let kind = point.s("kind");
    if kind == "question" || !labels()["choices"].has(kind) {
        return point.clone();
    }
    let mut p = point.clone();
    p["choices"] = if kind == "return"
        && matches!(
            point["choices"][0].text(),
            "Manual review" | "Relecture humaine"
        ) {
        json!([
            l("Manual review", "Relecture humaine"),
            l("Stop", "Arrêter")
        ])
    } else {
        labels()["choices"][kind].clone()
    };
    if kind == "delivery" {
        if let Some(m)=re!(r"^(?:Approve commit |Valider le commit )([0-9a-f]{12}) (?:after reading the diff and the evidence|après lecture du diff et des preuves)\.$").captures(point.s("text")){
            p["text"]=json!(if fr(){format!("Valider le commit {} après lecture du diff et des preuves.",&m[1])}else{format!("Approve commit {} after reading the diff and the evidence.",&m[1])})
        }
    }
    // Any other text is what stopped the merge, as the device met it.
    let busy = p.i("until") > now();
    let text = match point.s("text") {
        _ if kind != "forge" => return p,
        "Check the merge on the Git host" if busy => l(
            "Relais merges once the checks of the Git host have passed",
            "Relais fusionne dès que les contrôles de la forge sont passés",
        ),
        "Check the merge on the Git host" => l(
            "Check the merge on the Git host",
            "Vérifier la fusion sur la forge",
        ),
        forge::DEPLOYS if busy => l(forge::DEPLOYS, "Fusionné. Déploiement en cours."),
        forge::DEPLOYS => l(
            "Merged. Check its deployment.",
            "Fusionné. Vérifier le déploiement.",
        ),
        chain::WAITS | chain::LEAVES => tr(point.s("text")),
        _ => return p,
    };
    p["text"] = json!(text);
    p
}
pub(crate) fn event(action: &str, raw: &str) -> String {
    if action == "migrate" {
        return tr("Imported history").into();
    }
    // Said after the text when the project itself has approved.
    if let Some((head, rule)) = raw
        .rsplit_once("\n\n")
        .filter(|(_, rule)| fr() && rule.contains(" by the rule of the project"))
    {
        return format!("{}\n\n{}", event(action, head), tr(rule));
    }
    let text = if fr() {
        match action {
            "edit" if raw == crate::store::lifecycle::MOVED => {
                "Mis à jour sans changer la demande".into()
            }
            "edit" => "Description mise à jour".into(),
            "launch" if raw == crate::store::lifecycle::RESUMES => "Reprise demandée".into(),
            "launch" => "Lancement demandé".into(),
            "hold" => "Lancement retiré".into(),
            "claim" => raw.replacen("Claimed on ", "Pris sur ", 1),
            "resume" => raw.replacen("Resumed on ", "Repris sur ", 1),
            "approve" => raw.replacen("Approval of ", "Validation de ", 1),
            "release" => {
                "Prise libérée. Sauvegarder et transférer les changements locaux séparément.".into()
            }
            "reopen" => "Retour dans la liste des tickets ouverts".into(),
            "session" => "Nouvelle session de travail".into(),
            "refresh" => tr(raw).into(),
            "review" => raw.replacen("Manual review · ", "Relecture humaine · ", 1),
            "note" | "rest" if raw == forge::DEPLOYS => "Fusionné. Déploiement en cours.".into(),
            "rest" => tr(raw).into(),
            "ask" => raw
                .replacen(
                    "One question too many. Clarify the ticket. ",
                    "Une question de trop. Préciser le ticket. ",
                    1,
                )
                .replacen("\nRecommended: ", "\nRecommandé : ", 1)
                .replacen("\nAudience: manager", "\nPour : un responsable", 1)
                .replacen("\nAudience: holder", "\nPour : le titulaire", 1)
                .replacen("\nAttached: ", "\nJoint : ", 1),
            _ => raw.into(),
        }
    } else {
        raw.to_owned()
    };
    format!("{} · {text}", label("events", action))
}
pub(crate) fn line(t: &V) -> String {
    let state = if t.b("ready") {
        tr("Ready")
    } else if t.i("blocked") > 0 && t["state"] == "open" {
        tr("Blocked")
    } else if intermediate(t) && t["state"] == "delivered" {
        tr("Assembled")
    } else {
        label("state", t.s("state"))
    };
    let mut rows = vec![t.s("id").to_owned(), t.s("project").into()];
    if t.has("workspacePlan") {
        let p = &t["workspacePlan"];
        rows.push(format!(
            "{} · {}/{}",
            p.s("id"),
            p.i("position"),
            p.i("size")
        ))
    }
    if t["point"]["kind"] == "request" {
        rows.push(tr("Project request").into())
    }
    if t["state"] == "paused" && !t.has("point") && t.has("lastAnswer") {
        rows.push(tr("Reply received").into())
    }
    rows.push(state.into());
    if t.has("bundle") {
        rows.push(format!(
            "{}{} ({}/{})",
            tr("Bundle "),
            t.s("bundle"),
            t.i("step"),
            t.i("steps")
        ))
    }
    rows.push(t.s("title").into());
    if t.b("stale") {
        rows.push(tr("No heartbeat from the device for over 2 min").into())
    }
    if t.has("claim") {
        rows.push(format!(
            "{}{}{}",
            t["claim"].s("account"),
            tr(" on "),
            t["claim"].s("label")
        ))
    }
    if t.has("asks") {
        rows.push(t.s("asks").into())
    }
    rows.join(" · ")
}
fn pair(k: &str, v: &V) -> String {
    let desc = match v {
        V::String(s) => match k {
            "notice" | "effort" | "risk" => local_error(s),
            "role" | "state" | "proof" => label(k, s).into(),
            "action" => label("events", s).into(),
            "kind" if s == "device" => tr("device").into(),
            _ => s.clone(),
        },
        V::Bool(b) => tr(if *b { "yes" } else { "no" }).into(),
        V::Number(n)
            if matches!(
                k,
                "created" | "updated" | "at" | "expires" | "noteAt" | "Not before"
            ) && n.as_i64().is_some_and(|x| x > 100000000000) =>
        {
            chrono::DateTime::from_timestamp_millis(n.as_i64().unwrap())
                .map(|d| {
                    d.with_timezone(&chrono::Local)
                        .format(l("%Y-%m-%d %H:%M", "%d/%m/%Y %H:%M"))
                        .to_string()
                })
                .unwrap_or_else(|| v.to_string())
        }
        _ => v.to_string(),
    };
    format!("{} · {desc}", tr(k))
}
pub(crate) fn point(p: &V, id: &str) -> String {
    let p = decision(p);
    let mut rows = vec![format!(
        "{} · {}",
        label("reason", p.s("kind")),
        p.s("text")
    )];
    for (i, c) in p["choices"].strings().iter().enumerate() {
        rows.push(format!("  {}  {c}", i + 1))
    }
    if p.has("recommendation") {
        rows.push(format!(
            "{}{}",
            tr("Recommendation · "),
            p.s("recommendation")
        ))
    }
    let names = p["media"]
        .list()
        .iter()
        .map(|m| m.s("name"))
        .collect::<Vec<_>>();
    if !names.is_empty() {
        rows.push(format!(
            "{}{}{}{id}",
            tr("Attached · "),
            names.join(", "),
            tr(" · save them with claude-relais media ")
        ))
    }
    rows.join("\n")
}
/// Whether this device starts the tickets of its project in turn.
fn queued(t: &V) -> bool {
    let recipe = State::here().and_then(|s| s.recipe(t.s("project")));
    recipe.is_ok_and(|r| r.b("autoStart"))
}
/// Whether the service of this device has an agent read this work in its turn.
fn read_alone(t: &V) -> bool {
    let here = Client::here().ok();
    here.is_some_and(|c| backlog::awaits_review(&c, t).unwrap_or(false) && desk::service::runs(&c))
}
/// How a ticket that has stopped goes on, on the device that has its work.
fn stopped(t: &V) -> Option<String> {
    let far = !Client::here().is_ok_and(|c| t["claim"]["device"] == c.device());
    let (recalled, checked) = (backlog::recalled(t), t.has("evidence"));
    let text = match t["point"].s("kind") {
        _ if recalled && far => {
            "Goes on in its turn, if the tickets of its project start by themselves on "
        }
        _ if recalled => {
            "Resumption requested. Its turn: claude-relais status --plan. Now: claude-relais go "
        }
        _ if t.b("resumeRequested") && !t["point"].has("until") => "Goes on by itself on ",
        _ if far => "Have it go on there with claude-relais launch ",
        // Its checks have passed: an agent has still to read it.
        "machine" if t["point"]["step"] == "review" && !t["claim"].b("manual") => {
            "Resume with claude-relais go "
        }
        "machine" if checked => "Rerun checks with claude-relais recheck ",
        "" => "Resume with claude-relais go ",
        _ => return None,
    };
    let names = text.ends_with(" on ");
    let end = if names {
        t["claim"].s("label")
    } else {
        t.s("id")
    };
    Some(format!("{}{end}", tr(text)))
}
fn ticket(data: &V) -> String {
    let detail = data["ticket"].is_object();
    let t = if detail { &data["ticket"] } else { data };
    let mut rows = vec![line(t)];
    if t.has("point") {
        rows.push(point(&t["point"], t.s("id")))
    }
    let check = &data["check"];
    if let Some(text) = gates::awaited(check).filter(|_| detail) {
        rows.push(format!("{text} · {}", check.s("log")))
    } else if detail && check.is_object() {
        let minutes = |since: i64| (now() - since) / 60_000;
        rows.push(format!(
            "{}{} · {} min",
            tr("Check running · "),
            check.s("name"),
            minutes(check.i("since"))
        ));
        let silent = minutes(check.i("heard"));
        if silent >= 5 {
            rows.push(format!(
                "{}{silent} min · {}",
                tr("Nothing written for "),
                check.s("log")
            ))
        }
    }
    if detail {
        rows.extend([
            format!("{}{}", tr("Scope · "), t["scope"].strings().join(", ")),
            format!("{}{}", tr("Criteria · "), t.s("criteria")),
            format!(
                "{}{} · {}",
                tr("Evidence · "),
                label("proof", t.s("proof")),
                tr(t.s("risk"))
            ),
        ]);
        if t["state"] == "open" && t.i("notBefore") > now() {
            rows.push(pair("Not before", &t["notBefore"]))
        }
        if t.has("plan") {
            rows.push(format!("Plan · {}", t.s("plan")))
        }
        for (i, f) in t["findings"].strings().iter().enumerate() {
            let index = i + 1;
            let follow = data["followups"][index.to_string()]
                .as_str()
                .map(|s| format!(" → {s}"))
                .unwrap_or_default();
            rows.push(format!("{}{index} · {f}{follow}", tr("Finding ")))
        }
        let e = &t["evidence"];
        if e.is_object() {
            rows.push(format!("{}{}", tr("Result · "), e.s("summary")));
            if e.has("report") {
                rows.push(format!("{}\n{}", tr("Report ·"), e.s("report")))
            } else {
                rows.push(format!("Commit · {}", e.s("sha")))
            }
            if !e["known"].list().is_empty() {
                rows.push(format!(
                    "{}{}",
                    tr("Already failing before · "),
                    e["known"].strings().join("\n")
                ))
            }
            if !e["assumptions"].list().is_empty() {
                rows.push(format!(
                    "{}{}",
                    tr("Assumptions · "),
                    e["assumptions"].strings().join("\n")
                ))
            }
            if e.b("later") {
                rows.push(tr("Its full check is that of the ticket it lands with.").into())
            }
        }
        for (name, k) in [("Dependencies · ", "depends"), ("Built on · ", "on")] {
            if !t[k].list().is_empty() {
                rows.push(format!("{}{}", tr(name), t[k].strings().join(" ")))
            }
        }
        if t["point"].has("with") {
            rows.push(format!("{}{}", tr("Lands with · "), t["point"].s("with")))
        }
        if t.i("hidden") > 0 {
            rows.push(format!(
                "{}{}",
                t.i("hidden"),
                tr(" hidden dependency or dependencies")
            ))
        }
        for k in ["link", "delivery"] {
            if t.has(k) {
                rows.push(t.s(k).into())
            }
        }
        if t.has("model") || t.has("effort") {
            rows.push(format!(
                "{}{}",
                tr("Model · "),
                [t.s("model"), t.s("effort")]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" · ")
            ))
        }
        let u = &t["usage"];
        if u.i("requests") > 0 {
            rows.push(format!(
                "{}{}{}{:.4}{}",
                tr("Usage · "),
                u.i("requests"),
                tr(" requests · "),
                u.n("usd"),
                tr(" USD API equivalent")
            ));
            // Where it went: what each step of the ticket has cost.
            for (role, name) in [
                ("patch", "Direct patch · "),
                ("plan", "Plan · "),
                ("worker", "Work · "),
                ("review", "Review · "),
            ] {
                let cost = &t["costs"][role];
                let n = cost.i("requests");
                if n > 0 {
                    let waits = cost.i("waits");
                    rows.push(format!(
                        "  {}{n}{}{:.4} USD{}",
                        tr(name),
                        tr(if n == 1 {
                            " request · "
                        } else {
                            " requests · "
                        }),
                        cost.n("usd"),
                        if waits > 0 {
                            format!(" · {waits}{}", tr(" to keep the cache during a command"))
                        } else {
                            String::new()
                        }
                    ))
                }
            }
        }
        if t["calls"].i("patch") > 0 {
            rows.push(
                tr(if t["calls"].i("worker") > 0 {
                    "Express · fallback with tools"
                } else {
                    "Express · direct patch attempted"
                })
                .into(),
            )
        }
        if t["calls"].i("partial") > 0 {
            rows.push(
                tr("Incomplete usage · a session stopped before its cost was confirmed.").into(),
            )
        }
        for e in data["events"]
            .list()
            .iter()
            .filter(|e| e["action"] != "usage")
            .take(20)
        {
            rows.push(format!(
                "#{} {} / {} · {}",
                e.i("rev"),
                e.s("actor"),
                e.s("device"),
                event(e.s("action"), e.s("detail"))
            ));
            let names = data["files"]
                .list()
                .iter()
                .filter(|m| m["rev"] == e["rev"])
                .map(|m| m.s("name"))
                .collect::<Vec<_>>();
            if !names.is_empty() {
                rows.push(format!(
                    "{}{}{}{}",
                    tr("Attached · "),
                    names.join(", "),
                    tr(" · save them with claude-relais media "),
                    t.s("id")
                ))
            }
        }
    }
    let id = t.s("id");
    let commit = t["evidence"].s("sha");
    match (t.s("state"), t["point"].s("kind")) {
        ("approval", "delivery") if t["proof"] == "report" => rows.push(format!(
            "{}{id}{}{id}",
            tr("Read the report with claude-relais show "),
            tr(" then claude-relais approve ")
        )),
        ("approval", "delivery") => rows.push(format!(
            "{}{id}{}{id} --commit {commit}",
            tr("Read with claude-relais diff "),
            tr(" then claude-relais approve ")
        )),
        ("review", "return") => rows.push(format!(
            "{}{id} --manual --commit {commit}{}",
            tr("After reviewing the diff · claude-relais review "),
            tr(" --summary \"Detailed review\"")
        )),
        (s, k) => {
            let prefix = match (s, k) {
                ("waiting", "plan") => "Approve with claude-relais approve ",
                ("open", _) if t.b("started") => {
                    "Start requested. Its turn: claude-relais status --plan. Now: claude-relais go "
                }
                ("open", _) if queued(t) => "Start in its turn with claude-relais launch ",
                ("open", _) => "Start with claude-relais go ",
                // Its device is at it.
                ("landing", "forge") if t["point"].i("until") > now() => "",
                ("landing", _) => "Deliver with claude-relais land ",
                ("delivered", _) if t.has("findings") && !detail => {
                    "Read findings with claude-relais show "
                }
                ("review", _) if read_alone(t) => {
                    "Its review begins in its turn: claude-relais status --plan. Now: claude-relais review "
                }
                ("review", _) => "Independent review with claude-relais review ",
                ("approval", "forge") => "Check the merge with claude-relais sync ",
                _ => "",
            };
            if s == "paused" {
                rows.extend(stopped(t))
            }
            if !prefix.is_empty() {
                rows.push(format!("{}{id}", tr(prefix)))
            }
        }
    }
    rows.join("\n")
}
/// A ticket in the list of its project: its turn, and what it waits for.
pub(crate) fn turn(t: &V) -> String {
    let turn = match t.s("turn") {
        "runs" => "Runs",
        "next" => "Next",
        _ => "Waits",
    };
    let parts = [t.s("id"), tr(turn), t.s("why"), t.s("title")];
    let parts = parts.into_iter().filter(|s| !s.is_empty());
    parts.collect::<Vec<_>>().join(" · ")
}
/// The tickets of each project in the order they are taken.
pub(crate) fn plans(data: &V) -> String {
    let mut rows = vec![];
    for r in data["refused"].list() {
        rows.push(format!("{} · {}", r.s("id"), r.s("why")))
    }
    for p in data["plans"].list() {
        if !rows.is_empty() {
            rows.push(String::new())
        }
        let (id, taken) = (p.s("project"), tr("places taken: "));
        rows.push(format!(
            "{id} · {taken}{}/{}",
            p.i("running"),
            p.i("places")
        ));
        rows.extend(p["notes"].strings().into_iter().map(str::to_owned));
        if p["tickets"].list().is_empty() {
            rows.push(tr("No tickets.").to_owned())
        }
        rows.extend(p["tickets"].list().iter().map(|t| format!("  {}", turn(t))))
    }
    rows.join("\n")
}
/// The service of this device, and what each project it serves lets it do.
fn service(data: &V) -> String {
    let mut rows = vec![];
    for k in ["profile", "installed", "active", "lingers"] {
        rows.push(pair(k, &data[k]))
    }
    for p in data["ways"].list() {
        let request = p["delivery"] != "integration";
        let end = match (request, p["merge"] == "person") {
            (true, true) => "a person merges the request",
            (true, false) => "the request is merged once its checks pass",
            (false, true) => "kept on a branch of this machine",
            (false, false) => "pushed to its base",
        };
        let mut parts = vec![
            p.s("id").to_owned(),
            format!("{}{} USD", tr("each day here, at most "), p.n("dayBudget")),
            format!("{}{}", tr("at once, for everyone: "), p.i("places")),
            tr(if p["missing"].is_string() {
                "no check set"
            } else if p.b("alone") {
                "approved by its checks"
            } else {
                "approved by a person"
            })
            .to_owned(),
            tr(end).to_owned(),
        ];
        if p.b("deploy") {
            parts.push(tr("then deployed").to_owned())
        }
        if p.b("offered") {
            parts.push(tr("takes the tickets offered to everyone").to_owned())
        }
        rows.push(parts.join(" · "))
    }
    rows.extend(data["hints"].strings().into_iter().map(str::to_owned));
    rows.join("\n")
}
/// What a person reads while the general pause lasts.
pub(crate) const PAUSED: &str = "Launches are paused: nothing starts or resumes. Answers are still recorded. Lift the pause with claude-relais admin pause --off.";
pub(super) fn format(o: &Opts, data: &V) -> String {
    match data {
        V::Null => String::new(),
        V::String(s) => s.clone(),
        V::Array(list) => {
            if list.is_empty() {
                return tr("No results.").to_owned();
            }
            list.iter()
                .map(|x| {
                    if let Some(fields) = x.as_object() {
                        fields
                            .iter()
                            .map(|(k, v)| pair(k, v))
                            .collect::<Vec<_>>()
                            .join("   ")
                    } else {
                        format(o, x)
                    }
                })
                .collect::<Vec<_>>()
                .join("\n")
        }
        V::Object(_) if data["plans"].is_array() => plans(data),
        V::Object(_) if data["ways"].is_array() => service(data),
        V::Object(_) if data["tickets"].is_array() => {
            let list = data["tickets"].list();
            let mut rows = vec![];
            let mut last = "";
            if data.b("paused") {
                rows.push(tr(PAUSED).to_owned())
            }
            if list.is_empty() {
                rows.push(tr("No tickets.").to_owned())
            }
            for t in list {
                if last != t.s("topic") {
                    last = t.s("topic");
                    rows.push(last.to_owned())
                }
                rows.push(format!("  {}", line(t)));
                if o.has("findings") {
                    for (n, item) in t["findings"].strings().iter().enumerate() {
                        rows.push(format!("    {} · {item}", n + 1))
                    }
                }
                if t.has("point") {
                    rows.push(format!(
                        "    {} · {}",
                        label("reason", t["point"].s("kind")),
                        cut(decision(&t["point"]).s("text"), 320)
                    ))
                }
            }
            if data.i("total") > list.len() as i64 {
                rows.push(format!(
                    "{}{}{}{} · --offset {}",
                    tr("Showing "),
                    list.len(),
                    tr(" of "),
                    data.i("total"),
                    data.i("offset") + list.len() as i64
                ))
            }
            rows.join("\n")
        }
        V::Object(_) if data["ticket"].is_object() || data.has("criteria") => ticket(data),
        V::Object(m) => m
            .iter()
            .map(|(k, v)| pair(k, v))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => data.to_string(),
    }
}
pub(crate) fn print(o: &Opts, data: &V) {
    if o.has("json") {
        println!("{data}");
        return;
    }
    let mut text = format(o, data);
    text.retain(|c| !c.is_control() || matches!(c, '\n' | '\t'));
    if !text.is_empty() {
        println!("{text}")
    }
}
