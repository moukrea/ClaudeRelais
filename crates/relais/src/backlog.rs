//! The tickets of a project as one list: what runs, what starts next on this
//! device, and what each of the others waits for. The service starts them in
//! this order, and the commands and a conversation show it.
use crate::{
    agent, chain,
    client::Client,
    commands::{init, output},
    common::*,
    continuation,
    desk::service,
    dossier::{put_off, wanted},
    gates, git, halt, ipc, jobs, process,
    session::{self, terminals},
    strain, usage,
};
use chrono::{Local, NaiveTime, TimeZone};
use std::collections::{BTreeMap, BTreeSet};

/// The least a ticket is started with, as a share of its usual budget. Less
/// would stop it halfway, and cost without a result.
const SHARE: f64 = 0.25;

/// What a ticket is told when its project already runs as many as it allows.
const FULL: &str = "no free place · ";

/// What the money of the day tells the tickets that wait for it.
const SPENT: &str = "The budget of the day is used up here. Tickets wait for tomorrow.";
const ASIDE: &str = "What runs here may still cost all that is left for today. The next tickets wait for it to end.";

/// What a saturated machine holds back, and what it does not.
pub(crate) const STRAINED: &str =
    "This machine is saturated. New tickets wait, and those under way go on · ";

/// What becomes of a ticket on this device.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Turn {
    /// An agent works on it, here or on another device.
    Runs,
    /// Cut by an outage or the like, it is taken up where it was.
    Again,
    Start,
    Waits,
}
pub(crate) struct Row<'a> {
    pub t: &'a V,
    pub turn: Turn,
    /// What it waits for, as a person reads it.
    pub why: String,
    /// When to look again, for what no event announces.
    pub until: i64,
    /// What whoever wants it to go on hears when it will not without them.
    pub stuck: Option<String>,
    /// The tickets its launch works through: a bundle runs its steps in turn.
    pub steps: Vec<V>,
    /// Its rank among those that may start, whatever their project.
    pub rank: Rank<'a>,
    /// The ticket at rest that it starts from, to land with it.
    pub on: Option<&'a V>,
    /// Its checks are all that is left to do: they open no session and cost nothing.
    pub checks: bool,
}
/// What was cut comes first, then the tickets of this person, the most urgent
/// ones, those that a work at rest waits for, those that change no file of a work
/// not delivered yet, the oldest.
pub(crate) type Rank<'a> = (bool, bool, i64, i64, i64, &'a str);
impl<'a> Row<'a> {
    fn of(t: &'a V, turn: Turn, why: String, until: i64) -> Self {
        Self {
            t,
            turn,
            why,
            until,
            stuck: None,
            steps: vec![],
            rank: Rank::default(),
            on: None,
            checks: false,
        }
    }
    /// The name of the permit its launch leaves.
    pub fn launch(&self) -> String {
        launch(self.t, self.turn)
    }
    /// What this launch has cost so far, which counts in its limit.
    pub fn past(&self) -> f64 {
        self.steps.iter().map(|t| t["usage"].n("usd")).sum()
    }
}
fn launch(t: &V, turn: Turn) -> String {
    let kind = if turn == Turn::Again {
        "again"
    } else {
        "start"
    };
    format!("{kind}-{}", t.i("rev"))
}
/// Every ticket that is not closed, by priority then by age: those of a
/// project, or of several.
pub(crate) fn open(c: &Client, project: &V) -> Result<Vec<V>> {
    let mut all: Vec<V> = vec![];
    let mut seen = BTreeSet::new();
    for offset in (0..10_000).step_by(100) {
        let page = c.list(json!({"project":project,"state":"active","order":"priority","offset":offset,"limit":100}))?;
        let rows = page["tickets"].list();
        // One that moves between two pages is read twice.
        for t in rows {
            if seen.insert(t.s("id").to_owned()) {
                all.push(t.clone())
            }
        }
        if rows.len() < 100 {
            break;
        }
    }
    Ok(all)
}
/// An agent works on it now, as the stores count it.
fn runs(t: &V) -> bool {
    active(t)
        && !t["claim"].b("manual")
        && !t.has("point")
        && (!t["claim"].b("watched") || now() < heard(t))
}
/// Until when a claim holds its place without another sign of its device.
fn heard(t: &V) -> i64 {
    t.i("lastSeen") + jobs::SILENCE.as_millis() as i64
}
/// Whether two tickets name the same file, or one of them a folder that holds
/// it. A report changes no file.
pub(crate) fn shares(a: &V, b: &V) -> bool {
    let paths = |t: &V| {
        let one = |s: &&str| format!("{}/", strip_line(s).trim_end_matches('/'));
        t["scope"].strings().iter().map(one).collect::<Vec<_>>()
    };
    let (own, other) = (paths(a), paths(b));
    let meet = |a: &String, b: &String| a.starts_with(b.as_str()) || b.starts_with(a.as_str());
    a["proof"] != "report"
        && b["proof"] != "report"
        && own.iter().any(|a| other.iter().any(|b| meet(a, b)))
}
/// Who needs each ticket and how soon: its own person and priority, or those of
/// the tickets that wait for it. Nearer comes first.
fn needs<'a>(
    tickets: &'a [V],
    account: &str,
    takes: impl Fn(&V) -> bool,
) -> BTreeMap<&'a str, (bool, i64)> {
    let ids = tickets
        .iter()
        .map(|t| (t.s("id"), t))
        .collect::<BTreeMap<_, _>>();
    let mut found = tickets
        .iter()
        .map(|t| (t.s("id"), (t["assignee"] != account, t.i("priority"))))
        .collect::<BTreeMap<_, _>>();
    let asked = |t: &&V| t["state"] == "open" && t.b("started") && takes(t);
    let mut left = tickets.iter().filter(asked).collect::<Vec<_>>();
    while let Some(t) = left.pop() {
        let own = found[t.s("id")];
        for id in t["depends"].strings() {
            let Some(before) = ids.get(id) else { continue };
            let was = found[id];
            let next = (was.0 && own.0, was.1.min(own.1));
            if next != was {
                found.insert(before.s("id"), next);
                left.push(before)
            }
        }
    }
    found
}
/// The tickets one launch works through.
pub(crate) fn steps(c: &Client, t: &V) -> Result<Vec<V>> {
    if !t.has("bundle") {
        return Ok(vec![t.clone()]);
    }
    let page = c.list(json!({"bundle":t["bundle"]}))?;
    Ok(page["tickets"].list().to_vec())
}
/// The service of this device has started the ticket once: a person had asked
/// for it. A bundle leaves its permit on the step it was started from.
fn granted(c: &Client, t: &V) -> Result<bool> {
    for step in steps(c, t)? {
        if known(c, step.s("id")) && jobs::permits(c, step.s("id"), "start")? > 0 {
            return Ok(true);
        }
    }
    Ok(false)
}
/// Whether the service takes this ticket up by itself once it was cut. It leaves
/// to a person what they started, one ticket or their whole list.
pub(crate) fn resumes(c: &Client, t: &V) -> bool {
    let recipe = c.recipe(t.s("project"));
    recipe.is_ok_and(|r| r.b("autoStart")) && granted(c, t).unwrap_or(false)
}
/// Whether a claim says of no one that they have the work in hand, as an agent or a
/// person does: only its checks were asked for again.
pub(crate) fn bare(claim: &V) -> bool {
    !["manual", "managed", "watched"].iter().any(|k| claim.b(k))
}
/// Whether the work of this device waits for an agent to read it, with nobody at it.
pub(crate) fn unread(c: &Client, t: &V) -> bool {
    let claim = &t["claim"];
    t["state"] == "review" && !t.has("point") && claim["device"] == c.device() && bare(claim)
}
/// The same for a ticket that the service takes up by itself: its review begins at
/// the next place, before any new ticket.
pub(crate) fn awaits_review(c: &Client, t: &V) -> Result<bool> {
    Ok(unread(c, t) && !jobs::held(c, t.s("id"))? && resumes(c, t))
}
/// What a person is told when there is no place for what they asked for. The
/// service does it at the next one, before any new ticket, if it takes this ticket
/// up by itself. They hear what stopped it otherwise, or what would stop it then.
pub(crate) fn in_turn(c: &Client, id: &str, e: anyhow::Error) -> Result<V> {
    // What the service has asked for itself is tried again as its launches are.
    let asks = envvar("RELAIS_MANAGED") != "1" && status(&e) == 409;
    if !asks || !jobs::full(&e.to_string()) || !service::runs(c) {
        return Err(e);
    }
    let t = c.ticket(id)?;
    let checks = t["state"] == "paused";
    let takes = if checks {
        resumes(c, &t)
    } else {
        awaits_review(c, &t)?
    };
    if !takes {
        return Err(e);
    }
    let next = Row {
        steps: steps(c, &t)?,
        checks,
        ..Row::of(&t, Turn::Again, String::new(), 0)
    };
    let project = t.s("project");
    if let Some(why) = spoiled(c, project, &c.recipe(project)?, &next) {
        return Err(fault(409, why));
    }
    if checks && !continuation::recheck(c, &t)? {
        return Err(e);
    }
    // Nothing else tells the service of it.
    ipc::signal(&c.home.join("capacity.changed"));
    let text = ". The service goes on with it at the next place, before any new ticket. Its turn: claude-relais status --plan";
    Ok(json!(format!(
        "{}{}",
        local_error(&e.to_string()),
        tr(text)
    )))
}
/// Asks for the start of several tickets, or withdraws it, then shows what
/// becomes of each.
pub(crate) fn ask_all(c: &Client, tickets: &[V], on: bool) -> Result<V> {
    let mut bundles = BTreeSet::new();
    let (mut done, mut refused) = (vec![], vec![]);
    for t in tickets {
        if t.has("bundle") && !bundles.insert(t.s("bundle")) {
            continue;
        }
        match ask(c, t, on) {
            Ok(t) => done.push(t),
            Err(e) => refused.push(json!({"id":t["id"],"why":local_error(&e.to_string())})),
        }
    }
    check!(!done.is_empty(), 409, refused[0].s("why"));
    let projects = done.iter().map(|t| t.s("project")).collect::<BTreeSet<_>>();
    let projects = projects.into_iter().collect::<Vec<_>>();
    let plans = views(c, &projects, &c.me()?)?;
    Ok(json!({"tickets":done,"refused":refused,"plans":plans}))
}
/// Asks for the start of a ticket, or withdraws it. A bundle is asked for as a
/// whole, whichever step names it. What has stopped goes on where it is. What
/// was cut does so by itself, until that is withdrawn too.
pub(crate) fn ask(c: &Client, t: &V, on: bool) -> Result<V> {
    let set = |t: &V| {
        if on {
            return c.change(t, "launch", json!({})).map_err(|e| {
                // So does a store of an earlier release refuse one that stopped.
                let closed = e.to_string() == "Ticket already claimed or closed";
                if t["state"] != "paused" || !closed {
                    return e;
                }
                let text =
                    "To have a stopped ticket go on from here, update the shared store first.";
                fault(409, text)
            });
        }
        // A store of an earlier release does not know this action, and says
        // that nobody holds the ticket. Any edit withdraws the start there. One
        // that was cut would lose its work with it: this device forgets it.
        c.change(t, "hold", json!({}))
            .or_else(|e| match (status(&e), t.s("state")) {
                (403 | 404, "open") => c.change(t, "edit", json!({})),
                (404, _) => continuation::leave(c, t).map(|()| t.clone()),
                _ => Err(e),
            })
    };
    let steps = steps(c, t)?;
    let stopped = |s: &V| s["state"] == "paused";
    let wanted = |s: &V| s["state"] == "open" || stopped(s) && (on || s.b("started"));
    // Started once, a step that stopped has still to be asked for.
    let done = |s: &V| s.b("started") == on && (!on || !stopped(s) || recalled(s));
    let next = steps.iter().find(|s| wanted(s));
    let named = next.filter(|_| !wanted(t)).unwrap_or(t);
    for step in &steps {
        if step["id"] != named["id"] && wanted(step) && !done(step) {
            set(step)?;
        }
    }
    set(named)
}
/// A person read what this ticket was to deliver, away from the device that
/// works on it, and asked for something else.
fn corrected(t: &V) -> bool {
    let point = &t["point"];
    t["state"] == "paused"
        && point["kind"] == "pause"
        && !point.has("until")
        && t.b("resumeRequested")
}
/// A person wants it to go on since it stopped, wherever they said so. Once that
/// was too long ago, it waits for them again.
pub(crate) fn recalled(t: &V) -> bool {
    t["state"] == "paused" && t["point"].i("until") > now()
}
/// The same for one that had its answer: only its history tells both apart.
pub(crate) fn launched(c: &Client, t: &V) -> Result<bool> {
    let answered = t["state"] == "paused" && !t.has("point") && t.b("resumeRequested");
    Ok(recalled(t) || answered && wanted(&c.get(t.s("id"))?))
}
/// Whether this device may go on with a ticket that stopped, with no other word
/// from a person. By itself, it leaves them what they had started by hand.
fn goes_on(c: &Client, t: &V, hand: bool) -> Result<bool> {
    let own = t["claim"]["device"] == c.device() && t.b("started") && t.i("blocked") == 0;
    Ok(own
        && (launched(c, t)?
            || (corrected(t) || continuation::interrupted(c, t)?) && (hand || granted(c, t)?)))
}
/// Whether this device has ever worked on a ticket.
fn known(c: &Client, id: &str) -> bool {
    c.root.join("jobs").join(id).is_dir()
}
pub(crate) fn clock(at: i64) -> String {
    let form = if at - now() < DAY / 2 {
        "%H:%M"
    } else {
        l("%Y-%m-%d %H:%M", "%d/%m/%Y %H:%M")
    };
    Local
        .timestamp_millis_opt(at)
        .earliest()
        .map_or_else(String::new, |t| t.format(form).to_string())
}
/// Why a launch did nothing, and when it is tried again.
pub(crate) fn refusal(launch: &V) -> String {
    let (why, at) = (launch.s("why"), clock(launch.i("at")));
    format!("{}{why}{}{at}", tr("refused · "), tr(" · tried again at "))
}
/// Whether what this device delivers reaches the others. Kept on the machine
/// that took it, the result of an offered ticket would reach nobody, nor the
/// tickets that wait for it.
pub(crate) fn reaches(c: &Client, r: &V) -> bool {
    c.local() || r["delivery"] != "integration" || r["merge"] == "push"
}
/// Whether this device takes the tickets offered to everyone: the service if it
/// was told to, and a person who asks for the next one by hand.
pub(crate) fn takes_offered(c: &Client, r: &V, hand: bool) -> bool {
    (hand || r.b("takeOffered")) && reaches(c, r)
}
/// What keeps an open ticket from its turn, files and places aside.
fn hindered(
    shared: bool,
    account: &str,
    t: &V,
    listed: &BTreeSet<&str>,
) -> Result<Option<(String, i64)>> {
    let said = |text: String| Ok(Some((text, 0)));
    if t.has("point") {
        return said(tr("a manager decides on this request").into());
    }
    if !t.b("started") {
        return said(tr("not launched").into());
    }
    if t["assignee"] == "*" {
        if !shared {
            return said(tr("offered to everyone, and this device does not take them").into());
        }
        // One of an earlier release does not compare the files.
        if !t.has("overlap") {
            return said(tr("offered to everyone, once the shared store is updated").into());
        }
    } else if t["assignee"] != account {
        return said(format!("{}{}", tr("for "), t.s("assignee")));
    }
    if t.b("withdrawn") {
        return said(tr("a ticket it follows was withdrawn").into());
    }
    if t.i("blocked") > 0 || t.b("needsAccess") {
        let all = t["depends"].strings();
        let left = all.iter().filter(|id| listed.contains(**id));
        let mut names = left.copied().collect::<Vec<_>>();
        if (names.len() as i64) < t.i("blocked") {
            names = all
        }
        return said(if names.is_empty() {
            tr("after a ticket you cannot see").into()
        } else {
            format!("{}{}", tr("after "), names.join(", "))
        });
    }
    Ok(early(t))
}
/// What a ticket waits for when it was put off to later.
fn early(t: &V) -> Option<(String, i64)> {
    let at = t.i("notBefore");
    (at > now()).then(|| (format!("{}{}", tr("not before "), clock(at)), at))
}
/// Whether nothing of a delivery is left to do but what needs nobody, its
/// deployment: its work is on its base, and another ticket may change its files.
pub(crate) fn rests(t: &V) -> bool {
    t["state"] == "landing" && t["point"]["kind"] == "forge"
}
/// How a ticket that nothing starts stands: a person has it, or is awaited.
fn standing(t: &V) -> String {
    if rests(t) {
        return output::decision(&t["point"])["text"].text().into();
    }
    let claim = &t["claim"];
    let point = t["point"].s("kind");
    if recalled(t) {
        return format!("{}{}", tr("goes on in its turn on "), claim.s("label"));
    }
    if t["state"] == "paused" && t["point"].has("text") {
        let text = one_line(t["point"].s("text"), 160);
        return format!("{} · {text}", output::label("state", "paused"));
    }
    if active(t) && claim.b("manual") {
        return tr("by hand").into();
    }
    if active(t) && point.is_empty() {
        return tr("no sign from its device").into();
    }
    let state = output::label("state", t.s("state"));
    if point.is_empty() {
        state.into()
    } else {
        format!("{state} · {}", output::label("reason", point))
    }
}
/// Why the service starts nothing more for now, once too little is left of the
/// day. A day may have less than a ticket usually costs at most.
pub(crate) fn dry(r: &V, left: f64, spent: f64) -> Option<&'static str> {
    let most = r.n("dayBudget");
    let least = r.n("budget").min(most) * SHARE;
    (left < least).then_some(if most - spent < least { SPENT } else { ASIDE })
}
/// How every place of a project could be taken at once, when the day is too
/// short for it: each start sets aside the most its ticket may cost.
fn room(r: &V, places: i64) -> Option<String> {
    let (day, each, places) = (r.n("dayBudget"), r.n("budget"), places as f64);
    let (whole, less) = ((each * places).ceil(), (day / places).floor());
    let or = if less < 1. {
        String::new()
    } else {
        format!("{}{less}{}", tr(", or --budget "), tr(" for each ticket"))
    };
    let text = "To fill every place: claude-relais init --day-budget ";
    (whole > day).then(|| format!("{}{whole}{or}", tr(text)))
}
/// What a project lacks to start any change, and the command that sets it. Its
/// reports need no check.
pub(crate) fn unchecked(c: &Client, project: &str, r: &V) -> Result<Option<String>> {
    if !r.s("check").is_empty() || !r.s("regression").is_empty() {
        return Ok(None);
    }
    let path = c.links()?.get(project).cloned().unwrap_or_default();
    let path = process::quote(&path.to_string_lossy());
    let text = " has no check, so no change starts there. To set one: claude-relais init ";
    Ok(Some(format!(
        "{project}{}{path} --check 'npm test'",
        tr(text)
    )))
}
/// What a project that starts its tickets alone lacks for its agents to open,
/// and how a person gives it: Claude Code asks them once, before it starts.
pub(crate) fn untrusted(project: &str, path: &Path, r: &V) -> Option<String> {
    let asks = r.b("autoStart") && usage::trusted(path) == Some(false);
    let path = process::quote(&path.to_string_lossy());
    let text = " is not trusted in Claude Code yet: its agents would find the question with nobody to answer. To answer it now: cd ";
    asks.then(|| format!("{project}{}{path} && claude", tr(text)))
}
/// Why nothing more starts in a project: a session of this device was closed on
/// a question of Claude Code, which would ask the next ones the same.
pub(crate) fn unanswered(c: &Client, tickets: &[V]) -> Option<String> {
    let closed = |t: &&V| {
        t["state"] == "paused"
            && t["claim"]["device"] == c.device()
            && !recalled(t)
            && t["point"]["text"] == tr(session::UNANSWERED)
    };
    let id = tickets.iter().find(closed)?.s("id");
    let (wait, text) = (
        tr("The next tickets wait for "),
        tr(", stopped by a question of Claude Code. Answer it, then: claude-relais go "),
    );
    Some(format!("{wait}{id}{text}{id}"))
}
/// Why the launch of a ticket whose turn has come would end for nothing.
fn spoiled(c: &Client, project: &str, r: &V, row: &Row) -> Option<String> {
    let t = row.t;
    // It starts as soon as they change, with no refusal to wait for.
    if let Err(e) = agent::validate_recipe(r, t) {
        return Some(local_error(&e.to_string()));
    }
    let starts = row.turn == Turn::Start;
    let (past, usual) = (row.past(), r.n("budget"));
    // What was cut had begun, like a bundle at its next step: it goes on with
    // whatever is left.
    let whole = starts && t.i("step") <= 1;
    if !row.checks && usual - past < if whole { usual * SHARE } else { 0.01 } {
        let used = tr("its budget is used up · ");
        return Some(format!("{used}{past:.2}/{usual:.2} USD"));
    }
    // The steps of a bundle build on a branch of the device that began.
    let before = row.steps.iter().find(|s| s.i("step") + 1 == t.i("step"));
    let before = before.filter(|_| starts)?;
    let live = git::current_base(c, project, r, t).unwrap_or_default();
    (live["stageHead"] != before["evidence"]["sha"])
        .then(|| tr("its first steps were done on another device").into())
}
/// The places of a project, across the devices of everyone.
pub(crate) fn places(me: &V, project: &str) -> i64 {
    let mut all = me["projects"].list().iter();
    all.find(|p| p["id"] == project)
        .and_then(|p| p["parallel"].as_i64())
        .unwrap_or(1)
}
/// The turn of each ticket of a project on this device. What runs comes first,
/// then what may start in its order, then what waits. By hand, a person may take
/// more than the service: what is offered to everyone, and what was cut after
/// they had started it themselves.
pub(crate) fn plan<'a>(
    c: &Client,
    project: &str,
    r: &V,
    me: &V,
    tickets: &'a [V],
    hand: bool,
) -> Result<Vec<Row<'a>>> {
    let account = me["actor"].s("account");
    let shared = takes_offered(c, r, hand);
    let takes = |t: &V| t["assignee"] == account || t["assignee"] == "*" && shared;
    let listed = tickets.iter().map(|t| t.s("id")).collect::<BTreeSet<_>>();
    let row = Row::of;
    let (mut rows, mut queue, mut rest) = (vec![], vec![], vec![]);
    let mut busy = vec![];
    for t in tickets {
        let id = t.s("id");
        let here = known(c, id);
        // One just launched has not claimed its ticket yet, and takes a place.
        // So does a bundle between two of its steps.
        let idle = matches!(t.s("state"), "open" | "paused");
        let between = idle && t.i("step") > 1 && t.i("blocked") == 0;
        let unread = !hand && awaits_review(c, t)?;
        if runs(t) && !unread
            || here && idle && jobs::taken(c, id)?
            || between && jobs::walked(c, t.s("bundle"))?
        {
            // A job of this device that lost the store may have ended without a
            // word there. No event tells it.
            let claim = &t["claim"];
            let own = claim["device"] == c.device() && claim.b("watched") && !idle;
            let until = if own && !t.b("stale") && !jobs::taken(c, id)? {
                // The clock of the store may be a little behind.
                jobs::doubted(t).max(now() + 10_000)
            } else {
                0
            };
            busy.push(t);
            rows.push(row(t, Turn::Runs, String::new(), until));
            continue;
        }
        // Refused before any work, a launch is tried again later. The ticket
        // then stands as it stood before.
        let kind = if t["state"] == "open" {
            Turn::Start
        } else {
            Turn::Again
        };
        let refused = if here && (idle || unread) {
            jobs::retry(c, t, &launch(t, kind))?
        } else {
            V::Null
        };
        let turn = match t.s("state") {
            "open" => match hindered(shared, account, t, &listed)? {
                None => Turn::Start,
                Some((why, until)) => {
                    rest.push(row(t, Turn::Waits, why, until));
                    continue;
                }
            },
            "paused" if here && goes_on(c, t, hand)? => {
                if let Some((why, until)) = early(t) {
                    if put_off(&c.get(id)?) {
                        rest.push(row(t, Turn::Waits, why, until));
                        continue;
                    }
                }
                Turn::Again
            }
            // It has kept its place among those of the project.
            "review" if unread => {
                busy.push(t);
                Turn::Again
            }
            _ => {
                let why = match chain::held(c, t, tickets)? {
                    Some(one) => {
                        format!(
                            "{}{}{}",
                            tr("after "),
                            one.s("id"),
                            tr(", which it is built on")
                        )
                    }
                    None => standing(t),
                };
                rest.push(row(t, Turn::Waits, why, 0));
                continue;
            }
        };
        let at = refused.i("at");
        if at > now() {
            // Refused that many times, it will not pass alone.
            // Like those of a job that stops, its words stay on this device.
            let stuck = (refused.i("tries") > 2).then(|| {
                if c.local() {
                    refused.s("why").to_owned()
                } else {
                    tr("Read the local log on this device.").to_owned()
                }
            });
            rest.push(Row {
                stuck,
                ..row(t, Turn::Waits, refusal(&refused), at)
            });
            continue;
        }
        queue.push((Rank::default(), t, turn, None))
    }
    let needs = needs(tickets, account, takes);
    // Work that has not landed yet would conflict with a change made next to it.
    let kept = |t: &&V| t.has("claim") && !runs(t) && !rests(t);
    let unlanded = tickets.iter().filter(kept).collect::<Vec<_>>();
    let resting = tickets.iter().filter(|t| chain::holds(t));
    let resting = resting.collect::<Vec<_>>();
    let chains = !resting.is_empty() && !hand && chain::may(c, project, r, || Ok(me.clone()))?;
    for (rank, t, turn, on) in &mut queue {
        let (t, cut) = (*t, *turn == Turn::Again);
        let (theirs, priority) = needs[t.s("id")];
        if chains && !cut {
            *on = chain::top(c, r, t, tickets)?
        }
        let near = if on.is_some() {
            0
        } else {
            1 + i64::from(!cut && unlanded.iter().any(|u| shares(t, u)))
        };
        *rank = (!cut, theirs, priority, near, t.i("created"), t.s("id"))
    }
    queue.sort_by_key(|(rank, ..)| *rank);
    let (all, mut room) = (places(me, project), jobs::room(c)?);
    // The agent of a work at rest leaves its place, if it has not already.
    for t in &resting {
        room += i64::from(jobs::seated(c, t.s("id"))?)
    }
    let (mut taken, mut left) = (busy.len() as i64, room);
    // The end of a run is an event, and the silence of its device is not.
    let watched = |t: &&&V| t["claim"].b("watched") && t["claim"]["device"] != c.device();
    let silent = busy.iter().filter(watched).map(|t| heard(t)).min();
    let mut ahead: Vec<&V> = vec![];
    let mut under = BTreeSet::new();
    for (rank, t, turn, on) in queue {
        // Two of them never start from the same one.
        let on = on.filter(|on| !under.contains(on.s("id")));
        // What stops it would stop any other one there, and takes no turn away.
        // A person who asks by hand sees for themselves.
        let checks = turn == Turn::Again && t["state"] == "paused" && continuation::rechecks(c, t)?;
        let halted = if hand {
            V::Null
        } else {
            halt::wait(c, t, checks)?
        };
        if halted.is_object() {
            // Once that time has passed, a launch finds out whether it is over.
            // It ends with an event, unless it was killed.
            let at = halted.i("at");
            let until = if at > now() { at } else { now() + 60_000 };
            rows.push(row(t, Turn::Waits, refusal(&halted), until));
            continue;
        }
        let why = |text: &str, other: &V| Some(format!("{}{}", tr(text), other.s("id")));
        let mut held = None;
        if turn == Turn::Start {
            held = busy
                .iter()
                .find(|b| shares(t, b))
                .and_then(|b| why("same files as ", b))
                // Placed before it and waiting for the same files, a ticket
                // would never get them.
                .or_else(|| {
                    let first = ahead.iter().find(|a| shares(t, a));
                    first.and_then(|a| why("same files, after ", a))
                })
                // One at rest keeps its files for the ticket that starts from it.
                .or_else(|| {
                    let mut all = resting.iter().filter(|_| on.is_none());
                    let other = all.find(|o| shares(t, o));
                    other.and_then(|o| why("same files as ", o))
                })
        }
        // The store may count more of them: an earlier release also counts a
        // device gone silent, and another clock is late. It would refuse.
        let has = t["state"] == "review";
        let refuses = !has && taken < all && t.b("busy");
        if held.is_none() && !has && (taken >= all || refuses) {
            held = Some(format!("{}{}/{all}", tr(FULL), taken.max(all)))
        }
        if held.is_none() && left <= 0 {
            held = Some(tr("this device already runs as many jobs as its settings allow").into())
        }
        ahead.push(t);
        if let Some(why) = held {
            let until = if refuses {
                now() + 60_000
            } else {
                silent.unwrap_or(0)
            };
            rows.push(row(t, Turn::Waits, why, until));
            continue;
        }
        let next = Row {
            steps: steps(c, t)?,
            rank,
            on,
            checks,
            ..row(t, turn, String::new(), 0)
        };
        if let Some(why) = spoiled(c, project, r, &next) {
            ahead.pop();
            rest.push(Row {
                stuck: Some(why.clone()),
                ..row(t, Turn::Waits, why, 0)
            });
            continue;
        }
        taken += i64::from(!has);
        left -= 1;
        under.extend(on.map(|on| on.s("id")));
        rows.push(next)
    }
    rows.append(&mut rest);
    Ok(rows)
}
/// Whether another ticket would start from this one at once, were its work to
/// wait for it.
pub(crate) fn followed(c: &Client, r: &V, me: &V, t: &V, tickets: &[V]) -> Result<bool> {
    let point = json!({"kind":"forge","holds":true,"until":now()+DAY});
    let rest = json!({"state":"landing","point":point});
    let mut tickets = tickets.to_vec();
    for other in &mut tickets {
        if other["id"] == t["id"] {
            other.merge(rest.clone())
        }
        // The store still counts the place that this one is about to leave.
        other.without(&["busy"])
    }
    let rows = plan(c, t.s("project"), r, me, &tickets, false)?;
    let from = |row: &Row| row.on.is_some_and(|on| on["id"] == t["id"]);
    Ok(rows.iter().any(from))
}
/// What a person should know of a project beside its tickets: whether this
/// device starts them alone, and what holds them all.
fn notes(c: &Client, project: &str, r: &V, me: &V, asked: i64) -> Result<Vec<String>> {
    let mut all = vec![];
    if me.b("paused") {
        all.push(tr(output::PAUSED).to_owned())
    }
    if let Some(text) = c.astray(project)? {
        all.push(text);
        return Ok(all);
    }
    if !r.b("autoStart") {
        let text = "Nothing starts them automatically on this device. To allow it, within a limit for each day: claude-relais init --auto-start --day-budget 20";
        all.push(tr(text).to_owned());
        return Ok(all);
    }
    let purse = Purse::open(c)?;
    let (left, spent) = purse.left(c, project, r)?;
    let text = if c.local() {
        "This device starts them automatically, in this order. Spent today: "
    } else {
        "This device starts them automatically, in this order. The others that are set to do so take some too. Spent here today: "
    };
    let most = r.n("dayBudget");
    all.push(format!("{}{spent:.2}/{most:.2} USD", tr(text)));
    all.extend(unchecked(c, project, r)?);
    let path = c.links()?.get(project).cloned().unwrap_or_default();
    all.extend(untrusted(project, &path, r));
    if let Some(text) = dry(r, left, spent) {
        all.push(tr(text).to_owned());
        let places = places(me, project);
        all.extend(room(r, places).filter(|_| text == ASIDE && places > 1))
    }
    if !service::runs(c) {
        let text = "The service that starts them is off: claude-relais service install";
        all.push(tr(text).to_owned())
    }
    let until = continuation::hold(c)?;
    if until > now() {
        let text = "No quota left or no answer from Claude. Launches wait until ";
        all.push(format!("{}{}", tr(text), clock(until)))
    }
    if let Some(short) = strain::short(c)? {
        all.push(format!("{}{short}", tr(STRAINED)))
    }
    if asked >= r.i("maxDecisions") {
        let text = "Too many decisions wait for a reply. Tickets wait for them.";
        all.push(tr(text).to_owned())
    }
    Ok(all)
}
/// Whether a result that has passed its checks still waits for someone, either
/// to approve it or to merge its request.
fn waits(me: &V, project: &str, r: &V) -> (bool, bool) {
    let ruled = init::automatic(r) || init::by_checks(me, project);
    let request = r["delivery"] != "integration";
    (!ruled, request && r["merge"] == "person")
}
/// Whether what passes its checks is delivered with nobody there.
pub(crate) fn lands(me: &V, project: &str, r: &V) -> bool {
    waits(me, project, r) == (false, false)
}
/// What becomes of a result in a project that starts its tickets alone. One
/// that waits for a person holds back those that follow it, if there are any.
fn landing(me: &V, project: &str, r: &V, followed: bool) -> Option<String> {
    let (approval, merge) = waits(me, project, r);
    if approval {
        let text = "Each delivery waits for an approval, and the tickets that follow it wait too. To let the checks approve, an administrator types: claude-relais admin update-project ";
        return followed.then(|| format!("{}{project} --approval checks", tr(text)));
    }
    if merge {
        let text = "Each request waits for someone to merge it, and the tickets that follow it wait too. To merge it once its checks have passed: claude-relais init --merge squash";
        return followed.then(|| tr(text).to_owned());
    }
    let text = "What passes its checks is delivered without waiting for anyone, unless it leaves something for a person to judge.";
    Some(tr(text).to_owned())
}
/// The list of each project as a person or a conversation reads it.
pub(crate) fn views(c: &Client, projects: &[&str], me: &V) -> Result<Vec<V>> {
    let asked = asked(c, me["actor"].s("account"))?;
    let mut tickets: BTreeMap<String, Vec<V>> = BTreeMap::new();
    for some in projects.chunks(60) {
        for t in open(c, &json!(some))? {
            tickets
                .entry(t.s("project").to_owned())
                .or_default()
                .push(t)
        }
    }
    let all = projects.iter().map(|id| {
        let tickets = tickets.remove(*id).unwrap_or_default();
        view(c, id, me, &tickets, asked)
    });
    all.collect()
}
/// The turn of each ticket of a project on this device, and what it waits for.
fn view(c: &Client, project: &str, me: &V, tickets: &[V], asked: i64) -> Result<V> {
    let r = c.recipe(project)?;
    // Where no service starts them, a person does, one after the other.
    let hand = !r.b("autoStart");
    let rows = plan(c, project, &r, me, tickets, hand)?;
    let taken = |row: &&Row| row.turn == Turn::Runs || runs(row.t);
    let running = rows.iter().filter(taken).count();
    let asking = terminals::asking(c, &[project]);
    let shown = rows.iter().map(|row| {
        let claim = &row.t["claim"];
        let id = row.t.s("id");
        let (turn, why) = match row.turn {
            // Nobody is at it, and the service leaves it to a person.
            Turn::Runs if unread(c, row.t) && !jobs::held(c, id).unwrap_or(true) => {
                let text = "to read: claude-relais review ";
                ("waits", format!("{}{id}", tr(text)))
            }
            Turn::Runs if claim.is_object() => {
                let mut who = [claim.s("account"), tr(" on "), claim.s("label")].concat();
                if let Some(asks) = asking.get(row.t.s("id")) {
                    who.push_str(&format!(" · {asks}"))
                }
                // A job of another device says nothing of it here.
                let check = gates::current(c, row.t.s("id")).unwrap_or_default();
                if let Some(text) = gates::awaited(&check) {
                    who.push_str(&format!(" · {text}"))
                }
                ("runs", who)
            }
            Turn::Runs => ("runs", tr("starting").to_owned()),
            Turn::Again if row.t["state"] == "review" => {
                ("next", tr("its review begins").to_owned())
            }
            Turn::Again if !row.t.has("point") || recalled(row.t) => {
                ("next", tr("goes on, as asked").to_owned())
            }
            Turn::Again if corrected(row.t) => {
                ("next", tr("goes on with the correction").to_owned())
            }
            Turn::Again => ("next", tr("goes on where it was cut").to_owned()),
            Turn::Start => ("next", String::new()),
            Turn::Waits => ("waits", row.why.clone()),
        };
        json!({"id":row.t["id"],"title":row.t["title"],"turn":turn,"why":why})
    });
    let shown = shown.collect::<Vec<_>>();
    let mut notes = notes(c, project, &r, me, asked)?;
    let offered = |t: &V| t["state"] == "open" && t.b("started") && t["assignee"] == "*";
    if tickets.iter().any(offered) && !takes_offered(c, &r, hand) {
        let text = "To take the tickets offered to everyone too: claude-relais init --take-offered";
        // Kept here, their result would reach nobody: it would be refused.
        let push = if reaches(c, &r) { "" } else { " --merge push" };
        notes.push(format!("{}{push} --accept", tr(text)))
    }
    let places = places(me, project);
    if places < 8 && rows.iter().any(|row| row.why.starts_with(tr(FULL))) {
        let text = "To run more of them side by side, an administrator types: claude-relais admin update-project ";
        let more = (places + 2).min(8);
        notes.push(format!("{}{project} --parallel {more}", tr(text)))
    }
    if !hand {
        notes.extend(unanswered(c, tickets));
        // The steps of a bundle follow each other without an approval.
        let follows = |t: &V| t.b("started") && t.i("blocked") > 0 && t.i("step") < 2;
        notes.extend(landing(me, project, &r, tickets.iter().any(follows)))
    }
    Ok(json!({"project":project,"running":running,"places":places,"notes":notes,"tickets":shown}))
}
/// The decisions that wait for a person on the work of their own devices. The
/// tickets of a team they only wrote hold nothing back here, nor do those that
/// were cut, when the service takes them up by itself or is at it.
pub(crate) fn asked(c: &Client, account: &str) -> Result<i64> {
    let page = c.list(json!({"inbox":1,"mine":account,"limit":100}))?;
    let alone = |t: &&V| {
        t.has("claim") && t["claim"]["account"] != account
            || t["state"] == "paused"
                && resumes(c, t)
                && (continuation::interrupted(c, t).unwrap_or(false)
                    || jobs::taken(c, t.s("id")).unwrap_or(false))
    };
    Ok(page.i("total") - page["tickets"].list().iter().filter(alone).count() as i64)
}
/// A day on the clock of this machine: its name, its start and its end.
fn day(date: chrono::NaiveDate) -> (String, i64, i64) {
    let at = |d: chrono::NaiveDate| {
        Local
            .from_local_datetime(&d.and_time(NaiveTime::MIN))
            .earliest()
            .map_or_else(now, |t| t.timestamp_millis())
    };
    let next = date.succ_opt().unwrap_or(date);
    (date.to_string(), at(date), at(next))
}
/// What the tickets that start alone may cost today on this device. Each start
/// sets its share aside, since its cost is known only once it has ended.
pub(crate) struct Purse {
    file: PathBuf,
    ledger: V,
    since: i64,
    pub midnight: i64,
}
impl Purse {
    pub fn open(c: &Client) -> Result<Self> {
        let file = c.root.join("service.json");
        let (today, since, midnight) = day(Local::now().date_naive());
        let mut ledger = read_json(&file, V::Null)?;
        if ledger["day"] != today {
            ledger = Self::renewed(c, &ledger, since)?.with(json!({"day":today}))
        }
        Ok(Self {
            file,
            ledger,
            since,
            midnight,
        })
    }
    /// What a new day keeps of the one before: the shares of the tickets that
    /// still run, less what they had already spent.
    fn renewed(c: &Client, ledger: &V, since: i64) -> Result<V> {
        let mut kept = json!({});
        let Ok(date) = ledger.s("day").parse() else {
            return Ok(kept);
        };
        let before = day(date).1;
        for (project, grants) in ledger.as_object().into_iter().flatten() {
            for (key, grant) in grants.as_object().into_iter().flatten() {
                let ids = grant["steps"].strings();
                if !Self::live(c, key, &ids)? {
                    continue;
                }
                let spent = used(c, &ids, project, before)? - used(c, &ids, project, since)?;
                let usd = (grant.n("usd") - spent).max(0.);
                kept[project][key] = json!({"usd":usd,"steps":ids})
            }
        }
        Ok(kept)
    }
    /// Whether a launch still spends its share, be it between two steps of its
    /// bundle, which gives its name to the share.
    fn live(c: &Client, key: &str, ids: &[&str]) -> Result<bool> {
        for id in ids {
            // At work on a step, its job is not between two of them.
            if let Some(spends) = jobs::engaged(c, id)? {
                return Ok(spends);
            }
        }
        jobs::walked(c, key)
    }
    /// What is left today for a project, the shares of what runs set aside, and
    /// what it has spent.
    pub fn left(&self, c: &Client, project: &str, r: &V) -> Result<(f64, f64)> {
        let spent = files(c.root.join("jobs"))?
            .iter()
            .map(|dir| usage::spent(dir, project, self.since))
            .sum::<Result<f64>>()?
            // The sum of nothing is -0.0, which a person would read as such.
            + 0.;
        let mut aside = 0.;
        for (key, grant) in self.ledger[project].as_object().into_iter().flatten() {
            let ids = grant["steps"].strings();
            if Self::live(c, key, &ids)? {
                aside += (grant.n("usd") - used(c, &ids, project, self.since)?).max(0.)
            }
        }
        Ok((r.n("dayBudget") - spent - aside, spent))
    }
    /// Sets aside what a launch may still cost. What its ticket spent today
    /// before an outage comes on top. Taken up again from another step, a
    /// bundle keeps one share.
    pub fn grant(&mut self, c: &Client, project: &str, row: &Row, usd: f64) -> Result<()> {
        let ids = row.steps.iter().map(|s| s.s("id")).collect::<Vec<_>>();
        let whole = used(c, &ids, project, self.since)? + usd.max(0.);
        let key = if row.t.has("bundle") { "bundle" } else { "id" };
        self.ledger[project][row.t.s(key)] = json!({"usd":whole,"steps":ids});
        write_json(&self.file, &self.ledger)
    }
}
/// What some tickets have cost on this device since a time.
fn used(c: &Client, ids: &[&str], project: &str, since: i64) -> Result<f64> {
    let cost = |id: &&str| usage::spent(&jobs::dir(c, id)?, project, since);
    ids.iter().map(cost).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_day_too_short_for_every_place_says_what_would_fill_them() {
        let of = |day: f64, places| room(&json!({"dayBudget":day,"budget":12}), places);
        assert_eq!(
            of(20., 3).unwrap(),
            "To fill every place: claude-relais init --day-budget 36, or --budget 6 for each ticket"
        );
        assert_eq!(
            of(2., 3).unwrap(),
            "To fill every place: claude-relais init --day-budget 36"
        );
        assert_eq!(of(36., 3), None);
    }
    #[test]
    fn a_delivery_that_waits_for_someone_says_so_to_what_follows_it() {
        let of = |approval: &str, more: V, followed: bool| {
            let me = json!({"projects":[{"id":"demo","approval":approval}]});
            let r = crate::config::defaults().with(more);
            landing(&me, "demo", &r, followed).unwrap_or_default()
        };
        let request = |merge: &str| json!({"delivery":"github","merge":merge});
        let approve = "claude-relais admin update-project demo --approval checks";
        assert!(of("person", json!({}), true).ends_with(approve));
        assert!(of("person", request("squash"), true).ends_with(approve));
        let merge = "claude-relais init --merge squash";
        assert!(of("checks", request("person"), true).ends_with(merge));
        // With nothing behind it, it holds only itself.
        assert_eq!(of("person", json!({}), false), "");
        assert_eq!(of("checks", request("person"), false), "");
        for more in [json!({}), request("squash")] {
            assert!(of("checks", more, false).contains("without waiting for anyone"));
        }
    }
    #[test]
    fn two_tickets_share_a_file_or_the_folder_that_holds_it() {
        let of = |scope: &[&str]| json!({"scope":scope,"proof":"command"});
        for (a, b, meet) in [
            (&["src"][..], &["src/a.ts"][..], true),
            (&["src/"], &["src/a.ts:10-20"], true),
            (&["src/a.ts"], &["src/a.tsx"], false),
            (&["a", "b/c"], &["d", "b/c/e"], true),
            (&["src"], &[], false),
        ] {
            assert_eq!(shares(&of(a), &of(b)), meet, "{a:?} {b:?}");
            assert_eq!(shares(&of(b), &of(a)), meet, "{b:?} {a:?}");
        }
        let report = of(&["src"]).with(json!({"proof":"report"}));
        assert!(!shares(&report, &of(&["src"])) && !shares(&of(&["src"]), &report));
    }
    /// A person alone with a store, in a project with two places.
    fn alone() -> Result<(tempfile::TempDir, Client, V, V)> {
        let (tmp, state) = crate::tests::isolated()?;
        let c = Client::connect(state, None)?;
        let me = json!({"actor":{"account":"me"},"projects":[{"id":"demo","parallel":2}]});
        let checks = json!({"check":"true","regression":"true"});
        let own = checks.with(json!({"autoStart":true,"dayBudget":20}));
        let r = crate::config::defaults().with(own);
        Ok((tmp, c, me, r))
    }
    #[test]
    fn what_was_cut_keeps_its_files_from_a_start_of_the_same_pass() -> Result<()> {
        let (_tmp, c, me, r) = alone()?;
        let t = |id: &str, more: V| {
            let own = json!({"id":id,"project":"demo","assignee":"me","priority":2,"rev":3});
            own.with(json!({"scope":["a.txt"],"proof":"command","state":"open","started":true}))
                .with(more)
        };
        let claim = json!({"device":c.device(),"session":"one"});
        let stopped = json!({"state":"paused","claim":claim,"point":{"kind":"machine"}});
        let cut = t("R-AAAAAAAAAA", stopped);
        continuation::cut(&c, &cut, false)?;
        let all = [t("R-BBBBBBBBBB", json!({"priority":1})), cut];
        let rows = plan(&c, "demo", &r, &me, &all, true)?;
        let turns = rows.iter().map(|row| (row.t.s("id"), row.turn));
        assert_eq!(
            turns.collect::<Vec<_>>(),
            [("R-AAAAAAAAAA", Turn::Again), ("R-BBBBBBBBBB", Turn::Waits)]
        );
        assert!(rows[1].why.ends_with("R-AAAAAAAAAA"), "{}", rows[1].why);
        Ok(())
    }
    #[test]
    fn a_ticket_that_goes_on_by_itself_waits_for_no_decision() -> Result<()> {
        let (_tmp, c, _, r) = alone()?;
        c.admin("project", json!({"project":"demo"}))?;
        write_json(c.recipe_path("demo")?, &r)?;
        let t = c.create(json!({"project":"demo","title":"One","criteria":"Say one",
            "scope":["one.txt"],"proof":"command","origin":"test"}))?;
        let t = c.change(&t, "launch", json!({}))?;
        let t = c.change(&t, "claim", json!({"session":uid()}))?;
        let why = json!({"reason":"machine","text":"No network"});
        let t = c.change(&t, "incident", why)?;
        let me = c.me()?;
        let asked = || asked(&c, me["actor"].s("account"));
        assert_eq!((t.s("state"), asked()?), ("paused", 1));
        // Cut here, it still waits for the person who has started it.
        continuation::cut(&c, &t, false)?;
        assert_eq!(asked()?, 1);
        let launch = |name: &str| -> Result<PathBuf> {
            let permit = jobs::dir(&c, t.s("id"))?.join(name);
            write_json(&permit, &json!({}))?;
            Ok(permit)
        };
        launch("start-1")?;
        assert_eq!(asked()?, 0);
        // Nobody decides either while it is tried again.
        let again = launch("again-1")?;
        assert_eq!(asked()?, 1);
        let running = jobs::Lock::take(&c, &t, false)?;
        assert_eq!(asked()?, 0);
        drop(running);
        fs::remove_file(again)?;
        assert_eq!(asked()?, 0);
        // Cut too many times, it is left to a person.
        for _ in 0..3 {
            continuation::cut(&c, &t, false)?
        }
        assert_eq!(asked()?, 1);
        Ok(())
    }
    #[test]
    fn a_ticket_left_by_whoever_started_it_goes_on_once_someone_asks() -> Result<()> {
        let (_tmp, c, _, r) = alone()?;
        c.admin("project", json!({"project":"demo"}))?;
        let me = c.me()?;
        let t = c.create(json!({"project":"demo","title":"One","criteria":"Say one",
            "scope":["one.txt"],"proof":"command","origin":"test"}))?;
        private_dir(&c.root.join("jobs").join(t.s("id")))?;
        let goes = |t: &V, more: V| -> Result<(bool, bool)> {
            let all = [t.clone()];
            let rows = plan(&c, "demo", &r.clone().with(more), &me, &all, false)?;
            Ok((rows[0].turn == Turn::Again, rows[0].stuck.is_some()))
        };
        let usual = || json!({});
        let t = c.change(&t, "claim", json!({"session":uid()}))?;
        let t = c.change(&t, "stop", json!({}))?;
        assert_eq!(goes(&t, usual())?, (false, false));
        // Its notes change nothing to that.
        let t = ask(&c, &t, true)?;
        let t = c.change(&t, "note", json!({"text":"Keep the name"}))?;
        assert_eq!(goes(&t, usual())?, (true, false));
        // What a person has to settle first says so.
        assert_eq!(
            goes(&t, json!({"check":"","regression":""}))?,
            (false, true)
        );
        let t = ask(&c, &t, false)?;
        assert_eq!(goes(&t, usual())?, (false, false));
        // An answer leaves no point to read it from.
        let t = c.change(&t, "resume", json!({"session":uid()}))?;
        let question = json!({"text":"Which one?","choices":["A","B"],"recommendation":"A"});
        let t = c.change(&t, "ask", question)?;
        let t = c.change(&t, "answer", json!({"text":"A","resume":true}))?;
        assert_eq!(goes(&t, usual())?, (false, false));
        let t = ask(&c, &t, true)?;
        assert!(!t.has("point"));
        assert_eq!(goes(&t, usual())?, (true, false));
        // Nor does another place in the list take that back.
        let t = c.change(&t, "edit", json!({"priority":1}))?;
        assert_eq!(goes(&t, usual())?, (true, false));
        Ok(())
    }
    #[test]
    fn the_start_withdrawn_is_that_of_the_step_that_would_go_on() -> Result<()> {
        let (_tmp, c, _, _) = alone()?;
        c.admin("project", json!({"project":"demo"}))?;
        let task = |file: &str| json!({"title":file,"criteria":"Say OK","scope":[file]});
        let tasks = json!([task("one.txt"), task("two.txt")]);
        let data = json!({"project":"demo","topic":"Both","design":"Together","tasks":tasks});
        c.post("/api/bundles", &data)?;
        let all = open(&c, &json!("demo"))?;
        let ids = [1, 2].map(|n| all.iter().find(|t| t.i("step") == n).unwrap().s("id"));
        for t in &all {
            c.change(t, "launch", json!({}))?;
        }
        let claim = json!({"session":uid()});
        let first = c.change(&c.ticket(ids[0])?, "claim", claim)?;
        let first = c.change(&first, "stop", json!({}))?;
        assert_eq!(ask(&c, &first, false)?.s("id"), ids[0]);
        for id in ids {
            assert!(!c.ticket(id)?.b("started"), "{id}");
        }
        Ok(())
    }
    #[test]
    fn a_place_that_only_the_store_counts_as_taken_is_looked_at_again() -> Result<()> {
        let (_tmp, c, me, r) = alone()?;
        let t = json!({"id":"R-CCCCCCCCCC","assignee":"me","priority":2,"state":"open",
            "started":true,"busy":true});
        let all = [t.clone(), t.with(json!({"id":"R-DDDDDDDDDD","busy":false}))];
        let rows = plan(&c, "demo", &r, &me, &all, true)?;
        assert_eq!([rows[0].turn, rows[1].turn], [Turn::Waits, Turn::Start]);
        assert!(rows[0].why.ends_with("2/2") && rows[0].until > now());
        Ok(())
    }
    #[test]
    fn a_job_that_may_have_lost_the_store_is_looked_at_again() -> Result<()> {
        let (_tmp, c, me, r) = alone()?;
        let claim = |device: &str| json!({"device":device,"watched":true});
        let t = json!({"id":"R-CCCCCCCCCC","state":"working","lastSeen":now(),"claim":claim(c.device())});
        let theirs = t.clone().with(json!({"claim":claim("another")}));
        let all = [t.clone(), theirs];
        let rows = plan(&c, "demo", &r, &me, &all, true)?;
        assert!(rows.iter().all(|row| row.turn == Turn::Runs));
        assert_eq!([rows[0].until, rows[1].until], [jobs::doubted(&t), 0]);
        Ok(())
    }
    #[test]
    fn a_bundle_that_has_begun_goes_on_with_what_is_left() -> Result<()> {
        let (_tmp, c, _, r) = alone()?;
        let step = |n: i64, usd: f64| json!({"bundle":"R-DDDDDDDDDD","step":n,"usage":{"usd":usd}});
        let (one, two) = (step(1, 11.), step(2, 0.));
        let used_up = |t: &V| {
            let row = Row {
                steps: vec![one.clone(), two.clone()],
                ..Row::of(t, Turn::Start, String::new(), 0)
            };
            let why = spoiled(&c, "demo", &r, &row);
            why.is_some_and(|why| why.contains("11.00/12.00"))
        };
        assert!(used_up(&one) && !used_up(&two));
        Ok(())
    }
    #[test]
    fn a_day_is_used_up_by_what_was_spent_and_not_by_what_was_set_aside() {
        let said = |most: f64, left: f64, spent: f64| {
            let r = json!({"budget":12,"dayBudget":most});
            dry(&r, left, spent).map(|why| why.contains("used up"))
        };
        assert_eq!(said(20., 3., 17.), None);
        assert_eq!(said(20., 2.9, 17.1), Some(true));
        assert_eq!(said(20., 0., 1.), Some(false));
        // A day with less than a ticket usually may cost.
        assert_eq!(said(2., 0.5, 1.5), None);
        assert_eq!(said(2., 0.4, 1.6), Some(true));
    }
    #[test]
    fn a_bundle_keeps_its_share_between_two_steps() -> Result<()> {
        let (_tmp, c, _, r) = alone()?;
        let id = "R-DDDDDDDDDD";
        let today = day(Local::now().date_naive()).0;
        let mut ledger = json!({"day":today,"demo":{}});
        ledger["demo"][id] = json!({"usd":12,"steps":["R-AAAAAAAAAA",id]});
        write_json(c.root.join("service.json"), &ledger)?;
        let left = || Purse::open(&c)?.left(&c, "demo", &r);
        assert_eq!(left()?, (20., 0.));
        jobs::walks(&c, id)?;
        assert_eq!(left()?, (8., 0.));
        Ok(())
    }
    #[test]
    fn a_ticket_that_only_waits_for_a_host_gives_its_share_back() -> Result<()> {
        let (_tmp, c, _, r) = alone()?;
        let id = "R-DDDDDDDDDD";
        let today = day(Local::now().date_naive()).0;
        let mut ledger = json!({"day":today,"demo":{}});
        ledger["demo"][id] = json!({"usd":12,"steps":[id]});
        write_json(c.root.join("service.json"), &ledger)?;
        // An agent may go on after its own watch, though its place is another
        // one's by then. A delivery may still open a review, until all that it
        // does is to watch the request.
        for (agent, idle, left) in [(true, true, 8.), (false, false, 8.), (false, true, 20.)] {
            let _job = jobs::Lock::take(&c, &json!({"id":id,"project":"demo"}), agent)?;
            jobs::leave(&c, id)?;
            jobs::idle(&c, id, idle)?;
            assert_eq!(Purse::open(&c)?.left(&c, "demo", &r)?, (left, 0.));
        }
        // Once it is deployed, nothing more is spent, not even by the bundle that
        // ends with it.
        ledger["demo"][id] = json!({"usd":12,"steps":["R-AAAAAAAAAA",id]});
        write_json(c.root.join("service.json"), &ledger)?;
        jobs::walks(&c, id)?;
        let _job = jobs::Lock::take(&c, &json!({"id":id,"project":"demo"}), true)?;
        for left in [8., 20.] {
            assert_eq!(Purse::open(&c)?.left(&c, "demo", &r)?, (left, 0.));
            jobs::paid(&c, id)?
        }
        Ok(())
    }
    #[test]
    fn a_ticket_asked_for_too_long_ago_waits_for_a_person_again() {
        let asked = |until: V| {
            let point = json!({"kind":"pause","text":"Stopped","until":until});
            let t = json!({"state":"paused","resumeRequested":true,"point":point.compact()});
            (recalled(&t), corrected(&t))
        };
        assert_eq!(asked(json!(now() + 60_000)), (true, false));
        assert_eq!(asked(json!(now() - 1)), (false, false));
        // Sent back by whoever read its delivery.
        assert_eq!(asked(V::Null), (false, true));
    }
    #[test]
    fn a_ticket_is_as_urgent_as_what_waits_for_it() {
        let t = |id: &str, assignee: &str, priority: i64, depends: &[&str]| {
            json!({"id":id,"assignee":assignee,"priority":priority,"depends":depends,
                "state":"open","started":true})
        };
        let all = [
            t("base", "*", 3, &[]),
            t("middle", "me", 2, &["base"]),
            t("urgent", "me", 1, &["middle"]),
            t("theirs", "other", 1, &["alone"]),
            t("alone", "*", 3, &[]),
        ];
        let found = needs(&all, "me", |t| t["assignee"] != "other");
        assert_eq!(found["base"], (false, 1));
        assert_eq!(found["middle"], (false, 1));
        // What another person takes on their own device hurries nothing here.
        assert_eq!(found["alone"], (true, 3));
    }
}
