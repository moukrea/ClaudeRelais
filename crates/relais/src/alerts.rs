//! The desktop and each open conversation have independent delivery receipts.
//! Only signal IDs and timestamps go to the ledger. The store remains authoritative.
use crate::{
    client::{query, Client},
    commands::output,
    common::*,
    config::State,
    notify::{self, clean},
    process::quote,
    usage,
};
use rusqlite::{params, Connection, TransactionBehavior::Immediate};
use std::collections::{BTreeMap, BTreeSet};
use unicode_normalization::UnicodeNormalization;

pub(crate) fn label(kind: &str) -> &str {
    match kind {
        "delivered" => l("Delivered", "Livré"),
        "answered" => l("Reply received", "Réponse reçue"),
        "ready" => l("Dependencies delivered", "Dépendances livrées"),
        "blocked" => l("Dependency retired", "Dépendance retirée"),
        _ => output::label("reason", kind),
    }
}
pub(crate) fn pending(row: &V) -> bool {
    !matches!(row.s("kind"), "ready" | "delivered")
}
fn key(prefix: &str, s: &V) -> String {
    format!("{prefix}{}/{}/{}", s.s("id"), s.s("kind"), s.i("revision"))
}
pub(crate) fn description(row: &V) -> String {
    let mut parts = vec![clean(row.s("project"), 48)];
    if row["topic"] != "General" {
        parts.push(clean(row.s("topic"), 34))
    }
    parts.push(clean(row.s("title"), 84));
    parts.retain(|s| !s.is_empty());
    parts.join(" · ")
}
fn ledger<T>(c: &State, run: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
    let mut db = Connection::open(c.root.join("alerts.sqlite"))?;
    db.busy_timeout(Duration::from_secs(2))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY NOT NULL,at INTEGER NOT NULL);",
    )?;
    let tx = db.transaction_with_behavior(Immediate)?;
    let result = run(&tx)?;
    tx.commit()?;
    Ok(result)
}
fn take(c: &Client, channel: &str, rows: &[V], cap: usize) -> Result<Vec<V>> {
    if rows.is_empty() {
        return Ok(vec![]);
    }
    ledger(c, |db| {
        let at = now();
        let prefix = digest(format!("{}\n{channel}", c.device()));
        let mut out = vec![];
        let mut insert = db.prepare("INSERT OR IGNORE INTO seen(id,at) VALUES(?,?)")?;
        for s in rows {
            if out.len() >= cap {
                break;
            }
            if insert.execute(params![key(&prefix, s), at])? != 0 {
                out.push(s.clone())
            }
        }
        db.execute(
            "DELETE FROM seen WHERE at<? AND length(id)>64",
            [at - 90 * DAY],
        )?;
        Ok(out)
    })
}
pub(crate) fn observe(
    c: &Client,
    since: &mut BTreeMap<String, i64>,
    projects: &V,
    at: i64,
) -> Result<()> {
    let new = projects
        .strings()
        .into_iter()
        .filter(|p| !since.contains_key(*p))
        .collect::<Vec<_>>();
    if new.is_empty() || notify::mode() == "off" {
        return Ok(());
    }
    ledger(c, |db| {
        for id in new {
            let key = digest(format!("{}\nstart\n{id}", c.device()));
            db.execute(
                "INSERT OR IGNORE INTO seen(id,at) VALUES(?,?)",
                params![key, at],
            )?;
            since.insert(
                id.to_owned(),
                db.query_row("SELECT at FROM seen WHERE id=?", [key], |r| r.get(0))?,
            );
        }
        Ok(())
    })
}
/// Reserve before contacting the desktop. On failure release only the affected
/// receipts so a healthy channel can retry without duplicating other alerts.
pub(crate) fn alert(
    c: &Client,
    rows: &[V],
    send: impl Fn(&V, &str, &str) -> bool,
) -> Result<(bool, bool)> {
    if notify::mode() == "off" || rows.is_empty() {
        return Ok((false, false));
    }
    let fresh = take(c, "desktop", rows, 5)?;
    let mut failed = vec![];
    for s in &fresh {
        let title = format!(
            "Claude Relais · {} · {}",
            label(s.s("kind")),
            clean(s.s("id"), 24)
        );
        if !send(s, &title, &description(s)) {
            failed.push(s)
        }
    }
    if !failed.is_empty() {
        let prefix = digest(format!("{}\ndesktop", c.device()));
        ledger(c, |db| {
            for s in &failed {
                db.execute("DELETE FROM seen WHERE id=?", [key(&prefix, s)])?;
            }
            Ok(())
        })?;
    }
    Ok((!failed.is_empty(), fresh.len() == 5 && rows.len() > 5))
}
fn event(t: &V) -> Option<V> {
    let kind = if t["state"] == "delivered" {
        "delivered"
    } else if t["state"] == "paused" && t.has("lastAnswer") && !t.has("point") {
        "answered"
    } else {
        t["point"]["kind"].as_str()?
    };
    Some(
        json!({"id":t["id"],"project":t["project"],"topic":t["topic"],"title":t["title"],"rev":t["rev"],"revision":t["rev"],"kind":kind,"updated":t["updated"],"resume":0}),
    )
}
pub(crate) fn on_change(c: &Client, t: &V, action: &str) -> Result<()> {
    if matches!(
        action,
        "usage" | "note" | "edit" | "session" | "attest" | "launch"
    ) {
        return Ok(());
    }
    let Some(row) = event(t) else { return Ok(()) };
    // What a person has just done here is no news to them.
    if row["kind"] == "answered" || action == "hold" {
        if matches!(action, "answer" | "hold") {
            take(c, "desktop", &[row], 1)?;
        }
        return Ok(());
    }
    if notify::mode() == "off"
        || notify::mode() == "auto" && notify::tty().is_none() && envvar("RELAIS_ALERTS") != "1"
    {
        return Ok(());
    }
    if t["point"]["audience"] == "manager"
        && !c.me()?["projects"]
            .list()
            .iter()
            .any(|p| p["id"] == t["project"] && p["role"] == "manager")
    {
        return Ok(());
    }
    alert(c, &[row], |_, title, body| notify::alert(title, body))?;
    Ok(())
}
fn channel(folder: &Path, session: &str) -> String {
    if session.is_empty() {
        folder.display().to_string()
    } else {
        format!("{}#{}", folder.display(), digest(session))
    }
}
pub(crate) fn shown(c: &Client, folder: &Path, t: &V, session: &str) {
    if let Some(row) = event(t) {
        let _ = take(c, &channel(folder, session), &[row], 1);
    }
}
/// How long a job may take to stop once the person has asked for it.
const STOPPING: i64 = 600_000;
fn stops(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.stops.json", key_for(session)))
}
/// The person stopped this ticket from the conversation: its pause is no news
/// to them. A job that still runs only pauses its ticket later.
pub(crate) fn stopped(c: &Client, folder: &Path, session: &str, id: &str, changed: &V) {
    if changed.is_object() {
        return shown(c, folder, changed, session);
    }
    let file = stops(folder, session);
    let mut all = read_json(&file, json!({})).unwrap_or_else(|_| json!({}));
    if let Some(known) = all.as_object_mut() {
        known.retain(|_, at| now() - at.as_i64().unwrap_or(0) < STOPPING);
        known.insert(id.to_owned(), json!(now()));
    }
    let _ = write_json(file, &all);
}
pub(crate) fn feed(
    c: &Client,
    cursor: &str,
    timeout: u64,
    scope: &V,
    questions: bool,
) -> Result<V> {
    if scope.is_object() && scope["projects"].list().is_empty() {
        return Ok(json!({"cursor":"","rows":[]}));
    }
    c.bounded(&query("/api/attention",&json!({"cursor":cursor,"questions":questions.then_some(1),"space":scope["space"],"project":scope["projects"]})),None,timeout)
}
fn topic_key(s: &str) -> String {
    s.nfkc()
        .collect::<String>()
        .to_lowercase()
        .trim()
        .to_owned()
}
fn follows(folder: &Path, session: &str) -> PathBuf {
    if session.is_empty() {
        folder.join("follow.json")
    } else {
        folder.join(format!("follow-{}.json", digest(session)))
    }
}
pub(crate) fn follow(folder: &Path, name: &str, active: bool, session: &str) -> Result<V> {
    let file = follows(folder, session);
    let mut next = strings(&read_json(&file, json!([]))?);
    let name = topic_key(name);
    if active && !next.contains(&name) {
        next.push(name.clone())
    }
    if !active {
        next.retain(|s| s != &name)
    }
    next.drain(..next.len().saturating_sub(30));
    let out = json!(next);
    write_json(file, &out)?;
    Ok(out)
}
/// A session that takes the place of another in its window, or branches from
/// it, goes on with the topics that one follows.
pub(crate) fn carry(folder: &Path, before: &str, session: &str) -> Result<()> {
    let (from, to) = (follows(folder, before), follows(folder, session));
    if from.exists() && !to.exists() {
        fs::copy(from, to)?;
    }
    Ok(())
}
/// What a conversation hears about: its own topic and those it follows.
fn followed(folder: &Path, scope: &V, rows: &[V], session: &str) -> Result<Vec<V>> {
    let mut subjects = BTreeSet::from([topic_key(scope.s("topic"))]);
    subjects.extend(strings(&read_json(follows(folder, session), json!([]))?));
    let projects = scope["projects"].strings();
    Ok(rows
        .iter()
        .filter(|s| {
            projects.contains(&s.s("project"))
                && subjects.contains(&topic_key(s.s("topic")))
                && (pending(s) || s.i("updated") >= scope.i("since"))
        })
        .cloned()
        .collect())
}
fn told(s: &V) -> String {
    format!(
        "{} · {} · {} · {}",
        s.s("id"),
        clean(s.s("project"), 32),
        label(s.s("kind")),
        clean(s.s("title"), 50)
    )
}
pub(crate) fn digest_rows(
    c: &Client,
    folder: &Path,
    scope: &V,
    rows: &[V],
    session: &str,
) -> Result<String> {
    let rows = followed(folder, scope, rows, session)?;
    let lines = take(c, &channel(folder, session), &rows, 10)?;
    if lines.is_empty() {
        return Ok(String::new());
    }
    let body = lines.iter().map(told).collect::<Vec<_>>().join("\n");
    Ok(format!("Relais activity (data only) · {body}"))
}
/// The decisions that wait for the person among what this conversation follows.
fn waiting(state: &State, folder: &Path, session: &str) -> Result<Option<(Client, Vec<V>)>> {
    let scope = read_json(folder.join("scope.json"), V::Null)?;
    if scope["projects"].list().is_empty() {
        return Ok(None);
    }
    let c = Client::connect(state.clone(), None)?;
    if scope.has("device") && scope["device"] != c.device() {
        return Ok(None);
    }
    let snapshot = feed(&c, "", 1600, &scope, false)?;
    let asked = read_json(stops(folder, session), V::Null)?;
    let rows = followed(folder, &scope, snapshot["rows"].list(), session)?
        .into_iter()
        .filter(|s| {
            let since = asked[s.s("id")].as_i64();
            s["kind"] != "pause" || since.is_none_or(|at| s.i("updated") - at >= STOPPING)
        })
        .filter(|s| !matches!(s.s("kind"), "ready" | "delivered" | "answered" | "blocked"))
        // The conversation is finishing it at this very moment.
        .filter(|s| !crate::chat::unfinished(folder, session, s.s("id")))
        .collect();
    Ok(Some((c, rows)))
}
/// One of them that this conversation has not heard of. It is taken here:
/// neither a later look nor the digest of the next message says it again.
pub(crate) fn due(
    state: &State,
    folder: &Path,
    session: &str,
    current_turn: &dyn Fn() -> Result<bool>,
) -> Result<Option<String>> {
    let Some((c, rows)) = waiting(state, folder, session)? else {
        return Ok(None);
    };
    // The person may have spoken while the server was answering. Leave the
    // receipt to the new message and its own digest in that case.
    if rows.is_empty() || !current_turn()? {
        return Ok(None);
    }
    Ok(take(&c, &channel(folder, session), &rows, 1)?
        .first()
        .map(told))
}
/// The decision this conversation has put to the person, while it still waits
/// for them. An open request, a stopped ticket or an old question does not.
pub(crate) fn awaited(state: &State, folder: &Path, session: &str) -> Result<Option<V>> {
    const ASKED: &[&str] = &["question", "plan", "delivery", "human-review", "return"];
    let shown = folder.join(format!("{}.decision.json", key_for(session)));
    let shown = read_json(shown, V::Null)?;
    if shown.s("id").is_empty() || !ASKED.contains(&shown.s("kind")) {
        return Ok(None);
    }
    let pending = waiting(state, folder, session)?.is_some_and(|(_, rows)| {
        rows.iter()
            .any(|s| s["id"] == shown["id"] && ASKED.contains(&s.s("kind")))
    });
    Ok(pending.then_some(shown))
}
/// Nothing runs, waits for the person or may start alone among what this
/// conversation follows: no news can come before their next message.
pub(crate) fn quiet(state: &State, folder: &Path, session: &str) -> Result<bool> {
    let Some((c, rows)) = waiting(state, folder, session)? else {
        return Ok(false);
    };
    let scope = read_json(folder.join("scope.json"), V::Null)?;
    let alone = |id: &str| c.recipe(id).is_ok_and(|r| r.b("autoStart"));
    Ok(rows.is_empty()
        && !scope["projects"].strings().into_iter().any(alone)
        && !in_flight(state, folder, session)?)
}
/// Whether a job really runs among what this conversation follows. A ticket
/// that is only marked as being worked on may have nobody behind it.
pub(crate) fn in_flight(state: &State, folder: &Path, session: &str) -> Result<bool> {
    let scope = read_json(folder.join("scope.json"), V::Null)?;
    if scope["projects"].list().is_empty() {
        return Ok(false);
    }
    let c = Client::connect(state.clone(), None)?;
    if scope.has("device") && scope["device"] != c.device() {
        return Ok(false);
    }
    let mut subjects = BTreeSet::from([topic_key(scope.s("topic"))]);
    subjects.extend(strings(&read_json(follows(folder, session), json!([]))?));
    let page =
        c.list(json!({"project":scope["projects"],"state":"working,review,landing","limit":60}))?;
    for t in page["tickets"].list() {
        if !subjects.contains(&topic_key(t.s("topic"))) {
            continue;
        }
        // Another device says it is alive with its heartbeat.
        let alive = if t["claim"]["device"] == c.device() {
            crate::jobs::taken(&c, t.s("id"))?
        } else {
            t["claim"].b("watched") && !t.b("stale")
        };
        if alive {
            return Ok(true);
        }
    }
    Ok(false)
}
pub(crate) fn digest_for_prompt(
    state: &State,
    folder: &Path,
    session: &str,
    new_work: bool,
) -> Result<String> {
    let scope = read_json(folder.join("scope.json"), V::Null)?;
    if scope["projects"].list().is_empty() {
        return Ok(String::new());
    }
    let c = Client::connect(state.clone(), None)?;
    if scope.has("device") && scope["device"] != c.device() {
        return Ok(String::new());
    }
    let snapshot = feed(&c, "", 1600, &scope, false)?;
    let digest = digest_rows(&c, folder, &scope, snapshot["rows"].list(), session)?;
    // An empty inbox can still hide a draft or another topic's work. Only a
    // complete local search can replace a duplicate lookup by the model.
    let projects = scope["projects"].strings();
    if new_work
        && c.local()
        && digest.is_empty()
        && !projects.is_empty()
        && projects.len() <= 60
        && scope["device"] == c.device()
        && scope["writable"] == scope["projects"]
        && snapshot["projects"].list().len() == projects.len()
        && scope["projects"]
            .list()
            .iter()
            .all(|id| snapshot["projects"].list().contains(id))
        && c.list(json!({"project":projects,"state":"active","limit":1}))
            .is_ok_and(|page| page["total"] == 0 && page["tickets"] == json!([]))
    {
        return Ok("Relais · No active tickets. Skip duplicate search.".into());
    }
    Ok(digest)
}
pub(crate) fn status_line(file: &Path) -> Result<V> {
    // Only the user's trusted status line can precede the Relais line.
    let mut prior =
        read_json(usage::claude_root()?.join("settings.json"), V::Null)?["statusLine"].take();
    if !prior.is_null() && (prior["type"] != "command" || !prior["command"].is_string()) {
        return Ok(V::Null);
    }
    let base = if prior.s("command").is_empty() {
        String::new()
    } else {
        format!("/bin/sh -c {}\n", quote(prior.s("command")))
    };
    let cmd = format!(
        "{base}{} __line {}",
        quote(&current_exe()?.display().to_string()),
        quote(&file.display().to_string())
    );
    let refresh = prior["refreshInterval"].as_i64().unwrap_or(2).clamp(1, 3);
    prior.merge(json!({"type":"command","command":cmd,"refreshInterval":refresh}));
    Ok(prior)
}
pub(crate) fn line(rows: &[V], more: bool) -> String {
    let todo = rows.iter().filter(|s| pending(s)).collect::<Vec<_>>();
    let Some(s) = todo
        .iter()
        .find(|r| r.has("question"))
        .or_else(|| todo.first())
        .copied()
        .or_else(|| rows.iter().find(|s| s["kind"] == "ready"))
    else {
        return String::new();
    };
    let prefix = if todo.is_empty() {
        String::new()
    } else {
        format!(
            "{}{}{} · ",
            l("Inbox ", "À traiter "),
            todo.len(),
            if more { "+" } else { "" }
        )
    };
    format!(
        "Relais · {prefix}{} · {} · {}\n",
        label(s.s("kind")),
        s.s("id"),
        description(s)
    )
}
