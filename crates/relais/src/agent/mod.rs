//! A ticket owns a local worktree, a bounded session and the evidence
//! needed to deliver it. The model only supplies proposed changes.
use crate::{
    backlog,
    client::{self, Client},
    commands::init,
    common::*,
    config::State,
    continuation,
    dossier::{changed, unheard},
    elsewhere, express, forge, gates,
    git::{self, source, tree},
    halt, handover, ipc, jobs,
    mcp::{self, Mcp},
    peers,
    process::{self, Cancel},
    session::{self, terminals, Run},
    usage,
};
use std::sync::{mpsc, Arc, Mutex};
mod call;
mod chain;
mod later;
mod proof;
mod ship;
pub(crate) use call::TOGETHER;
pub(crate) use later::beside;
use proof::by_change;
pub(crate) use proof::cleared;

/// What a ticket needs from the settings of its project. The list asks as well,
/// at each look: no process starts here.
pub(crate) fn validate_recipe(r: &V, t: &V) -> Result<()> {
    if joint(t) {
        check!(
            !t.b("needsAccess") && peers::joint_check(r.s("regression")),
            409,
            "The joint regression must use RELAIS_PROJECTS."
        )
    }
    // Read before the ticket is claimed: a missing file must not pause it.
    session::instructions(r)?;
    // A report ticket changes no file: it has no check to run.
    if t["proof"] == "report" {
        return Ok(());
    }
    check!(
        !r.s("check").is_empty() || !r.s("regression").is_empty(),
        400,
        "No project checks configured. Use init with --check or --regression."
    );
    check!(
        t["proof"] != "tests" || !r.s("check").is_empty(),
        400,
        "Red then green requires a check command"
    );
    check!(
        t["proof"] != "regression" || !r.s("regression").is_empty(),
        400,
        "A regression check requires --regression"
    );
    check!(
        !t.has("bundle") || !r.s("regression").is_empty(),
        400,
        "Set --regression to verify the whole bundle"
    );
    Ok(())
}
/// What the person chose in the conversation that asked for the work, as
/// Claude Code hands it to its own subagents. An agent whose cache is still
/// warm keeps the model that holds it.
pub(crate) fn remember(c: &State, tickets: &[V], session: &str) -> Result<()> {
    let Some(choice) = usage::transcript(session).and_then(|f| usage::choice(&f)) else {
        return Ok(());
    };
    for t in tickets {
        let (last, r) = (git::read(c, t.s("id"))?, c.recipe(t.s("project"))?);
        if session::can_resume(last.i("lastRequest"), Some(1), r.s("agentTTL"), 0) {
            continue;
        }
        for id in [t.s("id"), t.s("bundle")] {
            if !id.is_empty() {
                write_json(jobs::dir(c, id)?.join("choice.json"), &choice)?
            }
        }
    }
    Ok(())
}
/// The project's settings, completed where it names no model or effort.
pub(crate) fn inherited(c: &State, t: &V, r: &V) -> Result<V> {
    let mut out = r.clone();
    for id in [t.s("id"), t.s("bundle")] {
        if id.is_empty() {
            continue;
        }
        let choice = read_json(jobs::dir(c, id)?.join("choice.json"), V::Null)?;
        for k in ["model", "effort"] {
            if out.s(k).is_empty() && !choice.s(k).is_empty() {
                out[k] = choice[k].clone()
            }
        }
    }
    Ok(out)
}
/// The settings of one call. The ticket's own model and effort replace the
/// project's when it names them. A review takes what the project sets apart for
/// it, and never thinks less than the project asks: it is there to catch a
/// ticket that was judged too easy.
pub(crate) fn tuned(r: &V, t: &V, role: &str) -> V {
    let mut out = r.clone();
    for k in ["model", "effort"] {
        if !t.s(k).is_empty() {
            out[k] = t[k].clone()
        }
    }
    if role == "review" {
        // Named nowhere, it is the one of Claude Code: a ticket may only ask
        // the review for more than its usual level.
        let rank = |v: &V| EFFORTS.iter().position(|e| *v == json!(e)).unwrap_or(2);
        if rank(&out["effort"]) < rank(&r["effort"]) {
            out["effort"] = r["effort"].clone()
        }
        for (k, own) in [("model", "reviewModel"), ("effort", "reviewEffort")] {
            if !r.s(own).is_empty() {
                out[k] = r[own].clone()
            }
        }
    }
    // A ticket that asks for such a page is handed the tool that makes it.
    let asked = ["title", "criteria", "design", "lastAnswer"]
        .iter()
        .any(|k| re!(r"(?i)\bart[ie]facts?\b").is_match(t.s(k)));
    if asked {
        if let Some(kept) = out["keepTools"].as_array_mut() {
            kept.push(json!("Artifact"))
        }
    }
    out
}
/// The default path: an ordinary Claude Code session gets the ticket as a
/// person would have typed it, and everything around it runs without a model.
/// A project may ask for the guided one, with its plan, its check tool and
/// its instructions. So does a ticket that wants a failing test first, and a
/// sealed session, which has no shell to work with.
pub(crate) fn plain(t: &V, r: &V) -> bool {
    r["flow"] != "guided" && r["agents"] != "sealed" && t["proof"] != "tests"
}
/// The guided path asks for a plan first: the ticket is sensitive, by what it
/// was called, what it changed or what it asks for.
pub(crate) fn high(t: &V, r: &V) -> bool {
    t["risk"] == "high" || by_request(t, r)
}
/// Whether a request names sensitive files, or does not say where the change
/// belongs.
fn by_request(t: &V, r: &V) -> bool {
    (t["scope"].list().is_empty() && t["proof"] != "report")
        || git::sensitive(
            r,
            &t["scope"]
                .strings()
                .into_iter()
                .map(|s| strip_line(s).to_owned())
                .collect::<Vec<_>>(),
        )
}
pub(crate) fn local_diff(c: &State, t: &V) -> Result<String> {
    let mut w = git::read(c, t.s("id"))?;
    // Delivered long ago, it only has its branch left.
    let gone = w.has("tidied") && !git::sound(&w)?;
    if !gone {
        w = git::checked(c, t)?
    }
    let base = w["combinedBase"].as_str().unwrap_or(w.s("base"));
    let (dir, last) = if gone {
        (source(&w), Some(w["tidied"].s("sha")))
    } else {
        (tree(&w), None)
    };
    let mut args = vec!["diff", "--no-ext-diff", "--no-textconv", base];
    args.extend(last);
    args.push("--");
    git::git(dir, &args)
}
/// The names that fit in one line of a ticket, and how many more there are.
fn listed(names: &[String]) -> String {
    let mut text = excerpt(&names[0], 300).to_owned();
    for (n, name) in names.iter().enumerate().skip(1) {
        if units(&text) + units(name) > 298 {
            return format!("{text} (+{})", names.len() - n);
        }
        text += ", ";
        text += name
    }
    text
}
/// Frees a ticket whose job is gone, at the word of a person. Where nothing may be
/// left as it is, one whose worktree resists stays theirs, and they are told why.
pub(crate) fn recover(c: &Client, t: &V, whole: bool) -> Result<V> {
    let id = t.s("id");
    let _alone = jobs::settle(c, id)?;
    let now = c.ticket(id)?;
    // Another process has just done so, and the ticket may be going on already.
    if active(t) && !active(&now) {
        return Ok(now);
    }
    check!(
        now["claim"]["device"] == c.me()?["actor"]["device"],
        403,
        "Only the claiming device may resume"
    );
    check!(!jobs::taken(c, id)?, 409, "The job is still active");
    let freed = if whole {
        mended(c, &now).and_then(|said| incident(c, &now, said))
    } else {
        free(c, &now)
    };
    if freed.is_ok() || !active(&now) {
        jobs::unmark(c, id)?
    }
    freed
}
/// The same for the process that is alone to do so. What is left may be gone too,
/// or resist: the ticket is freed all the same. Until the store knows, the mark of
/// the job is all that tells of it here: whoever calls this removes it after.
pub(crate) fn free(c: &Client, t: &V) -> Result<V> {
    let said = match mended(c, t) {
        Err(e) if active(t) => {
            let text = tr("Process stopped. Inspect the worktree and use go.");
            format!("{text}\n{}", cut(&local_error(&e.to_string()), 200))
        }
        said => said?,
    };
    incident(c, t, said)
}
fn incident(c: &Client, t: &V, said: String) -> Result<V> {
    if !active(t) {
        return Ok(t.clone());
    }
    c.change(t, "incident", json!({ "text": said }))
}
/// Puts right what a job has left in its worktree, and tells what it has lost.
fn mended(c: &Client, t: &V) -> Result<String> {
    let id = t.s("id");
    let w = git::read(c, id)?;
    // Work done by hand has no mark: only what is left there tells of a cut.
    let cut_off = jobs::unplugged(c, id)? || w.is_object() && !git::sound(&w)?;
    let mut text = tr("Process stopped. Inspect the worktree and use go.").to_owned();
    let said = |text: Option<&str>| text.map(|text| tr(text).to_owned());
    let mut lost = Vec::from_iter(said(git::remake(c, t)?));
    let mut w = git::read(c, id)?;
    if w.is_object() {
        // Without its own link, Git would answer for another repository, be it the
        // one around it or one that someone made there.
        let path = tree(&w);
        let linked = git::kept(path).is_some()
            && git::repo(path).is_ok_and(|top| top.as_deref() == Some(path));
        if cut_off && linked {
            lost.extend(said(git::mend(tree(&w), &w)?));
            git::renounce(c, &mut w)?;
            let texts = [
                "Files found empty or cut short, put back · ",
                "Files found empty, with nothing to put back · ",
                "Files whose last lines were lost · ",
            ];
            let found = match git::refill(tree(&w), git::zeroes(tree(&w))) {
                // What was put right is told all the same.
                Err(e) if !lost.is_empty() => {
                    lost.push(cut(&e.to_string(), 200).to_owned());
                    Default::default()
                }
                found => found?,
            };
            for (text, names) in texts.into_iter().zip(found) {
                if !names.is_empty() {
                    lost.push(tr(text).to_owned() + &listed(&names))
                }
            }
        }
        let save = |w: V| -> Result<Option<String>> {
            if !git::dirty(tree(&w))? {
                return Ok(None);
            }
            // Cut in the middle, a check has left there what is no part of the work.
            if gates::midst(c, id) && !jobs::in_hand(c, t)? && later::handed_in(&w) {
                return Ok(Some(text.clone() + &later::swept(c, &w)?));
            }
            let sha = git::snapshot(c, &w, "Interrupted, unverified")?;
            Ok(Some(format!("Unverified snapshot · {sha}")))
        };
        match git::checked(c, t).and_then(save) {
            Ok(Some(said)) => text = said,
            Ok(None) => {}
            // They hear of what the cut took all the same: nothing tells it again.
            Err(e) if !lost.is_empty() => lost.push(cut(&e.to_string(), 200).to_owned()),
            Err(e) => return Err(e),
        }
        hand_over(c, &mut w)
    }
    lost.insert(0, text);
    Ok(lost.join("\n"))
}
/// What a session is asked to do. Once this has changed, what an earlier one
/// had handed in no longer answers it.
fn request(t: &V) -> String {
    let asked = ["title", "criteria", "scope", "proof", "keepTests", "design"];
    digest(asked.map(|k| t[k].to_string()).join("\n"))
}
/// Whether a ticket still asks for what was handed in for it. Sent back in other
/// words than those kept with that, it asks for something else.
fn answers(t: &V, handed: &V) -> bool {
    let same = |key: &str, now: &V| handed[key].is_null() || handed[key] == *now;
    same("request", &json!(request(t))) && same("again", &t["lastAnswer"])
}
/// What a session had handed in, if the work still stands as it left it and
/// the ticket still asks for the same. An edit can also take back the plan that
/// the guided path hands in with it: a session then writes it again.
fn left(t: &V, w: &V, r: &V, events: &[V]) -> Result<Option<V>> {
    let handed = &w["handed"];
    let planned = plain(t, r)
        || (t.has("plan") || t["route"] == "express")
            && (t["risk"] != "high" || t.b("planOK") || by_change(t, w, r, events));
    let stands = handed.is_object() && answers(t, handed) && planned && git::stands(w)?;
    Ok(stands.then(|| handed.clone()))
}
/// The session had ended and handed its answer in: what stopped came after it.
/// Marked with its commit, the work can be checked again as it stands, without
/// another session.
fn hand_over(c: &State, w: &mut V) {
    if !w["handed"].is_object() || w["handed"].has("sha") {
        return;
    }
    if let Ok(commit) = git::at(tree(w), "HEAD") {
        w["handed"]["sha"] = json!(commit);
        let _ = git::save(c, w);
    }
}
fn sanitize(s: &str, n: usize) -> String {
    excerpt(
        &s.chars()
            .filter(|ch| !ch.is_control() || matches!(ch, '\t' | '\n' | '\r'))
            .collect::<String>(),
        n,
    )
    .to_owned()
}
/// The longest report a ticket keeps, counted as the store counts it.
pub(crate) const REPORT_CHARS: usize = 12000;
/// A report without control characters, with its length as the store counts it.
pub(crate) fn report_text(raw: &str) -> (String, usize) {
    let text = sanitize(raw, usize::MAX).trim().to_owned();
    let size = text.encode_utf16().count();
    (text, size)
}
/// The report of a session, made to fit. A cut is never silent: the text the
/// person reads ends by saying how much of it was kept.
fn fitted_report(raw: &str) -> Result<String> {
    elsewhere::fitted(raw, REPORT_CHARS, |raw, max| Ok(cut_report(raw, max)))
}
fn cut_report(raw: &str, max: usize) -> String {
    let (text, size) = report_text(raw);
    if size <= max {
        return text;
    }
    let notice = format!(
        "\n\n[{}{max}{}{size}{}]",
        tr("Report cut by Relais: the first "),
        tr(" characters of "),
        tr(" are kept, this note included. Ask for a shorter report or split the ticket.")
    );
    let room = max.saturating_sub(notice.encode_utf16().count());
    format!("{}{notice}", excerpt(&text, room).trim_end())
}
/// A plan, a summary or an analysis a session wrote, made to fit its field.
/// The work behind it is done: its text is cut, with a closing note that
/// says so, where a refusal would throw the work away.
pub(crate) fn fitted(v: &V, max: usize) -> Result<String> {
    let (text, size) = report_text(v.as_str().ok_or_else(|| fault(400, "Expected text"))?);
    if size <= max {
        return Ok(field(&json!(text), max, 1)?.to_owned());
    }
    let notice = format!(
        " [{}{size}{}]",
        tr("cut by Relais: "),
        tr(" characters written, the first ones are kept")
    );
    let room = max.saturating_sub(units(&notice));
    Ok(format!("{}{notice}", excerpt(&text, room).trim_end()))
}
/// The closing message of a session, made to fit what a delivery keeps of it.
fn closing(text: &str) -> Result<String> {
    elsewhere::fitted(text, handover::NOTE, |text, max| fitted(&json!(text), max))
}
/// This answer, or another one while the store is out of reach: the work goes on,
/// and its delivery asks again.
fn or_away<T>(answer: Result<T>, other: T) -> Result<T> {
    match answer {
        Err(e) if away(&e) => Ok(other),
        said => said,
    }
}
/// Whether a shared store is out of reach for now. It may have done what it was
/// asked all the same: only its answer is lost.
pub(crate) fn away(e: &anyhow::Error) -> bool {
    let told = |f: &Fault| f.0 == 429 || !(400..500).contains(&f.0);
    e.is::<reqwest::Error>() || e.downcast_ref::<Fault>().is_some_and(told)
}
pub(crate) struct Runner<'a> {
    c: &'a Client,
    t: V,
    r: V,
    w: V,
    opts: V,
    stop: Cancel,
    followup: String,
    /// What the checkout held when a check sent the work back.
    refused: Option<String>,
    executing: bool,
    /// Someone hands their own work in, and can do it again as it stands.
    by_hand: bool,
    /// Whether this job opens sessions, and may give one what needs a decision.
    agent: bool,
    /// Its delivery needs a session again, and this job opens none.
    owing: bool,
    /// The revision of the ticket its session was last told of, and the one of
    /// the latest note this job knows.
    told: i64,
    noted: i64,
    /// The id of its session went to a one-request patch.
    patched: bool,
    /// The store was out of reach for a step of this job.
    silent: bool,
    /// How many times in a row the host of its request has wanted a sign-in.
    unsigned: u32,
    /// Whether another ticket goes on from this one, and when that was asked.
    followed: Option<(Instant, bool)>,
    /// Nobody else runs the full check of this work.
    whole: bool,
    /// Its turn to deliver for the project, while it has it.
    lane: Option<rusqlite::Connection>,
    lease: Arc<Mutex<V>>,
}
impl<'a> Runner<'a> {
    pub fn new(c: &'a Client, t: &V, opts: V) -> Result<Self> {
        Ok(Self {
            c,
            t: t.clone(),
            r: c.recipe(t.s("project"))?,
            w: V::Null,
            opts,
            stop: Cancel::default(),
            followup: String::new(),
            refused: None,
            executing: false,
            by_hand: false,
            agent: false,
            owing: false,
            told: 0,
            noted: 0,
            patched: false,
            silent: false,
            unsigned: 0,
            followed: None,
            whole: false,
            lane: None,
            lease: Arc::default(),
        })
    }
    /// Work that stops as soon as this says so.
    pub fn until(mut self, stop: &Cancel) -> Self {
        self.stop = stop.clone();
        self
    }
    /// Whether nobody started it in person: the service or the queue did.
    fn alone(&self) -> bool {
        self.opts.b("auto") || envvar("RELAIS_AUTO") == "1"
    }
    fn budget(&self) -> f64 {
        let cap = self.r.n("budget");
        cap.min(self.opts["budget"].as_f64().unwrap_or(cap)) - self.t["usage"].n("usd")
    }
    fn keep(&mut self, t: V) {
        *self.lease.lock().unwrap() = t.clone();
        self.t = t
    }
    /// Asks the store, and again while it is out of reach for a moment: the work
    /// of this job is paid for. Says whether it had to.
    fn patient(&self, ask: impl Fn(&Self) -> Result<V>) -> (Result<V>, bool) {
        let mut waits = [2, 10, 30, 60].into_iter();
        let mut again = false;
        loop {
            let answer = ask(self);
            let cut = !self.c.local() && answer.as_ref().is_err_and(away);
            let Some(wait) = waits.next().filter(|_| cut) else {
                return (answer, again);
            };
            if forge::rest(&self.stop, forge::pace() * wait / 15).is_err() {
                return (answer, again);
            }
            again = true
        }
    }
    fn details(&self) -> Result<V> {
        self.patient(|s| s.c.get(s.t.s("id"))).0
    }
    /// Who this device speaks for, and what their projects allow.
    fn me(&self) -> Result<V> {
        self.patient(|s| s.c.me()).0
    }
    /// Whether its change can land before anyone has seen it.
    fn unattended(&self) -> Result<bool> {
        init::unattended(|| self.me(), self.t.s("project"), &self.r)
    }
    /// Reads the ticket again. False when it is no longer as this job left it.
    /// Notes added since change nothing to the work, which goes on with them.
    fn follow(&mut self) -> Result<bool> {
        let mut details = self.details()?;
        let since = self.t.i("rev");
        if changed(&details, since) != 0 {
            return Ok(false);
        }
        self.noted = self.noted.max(unheard(&details, Some(since)));
        self.keep(details["ticket"].take());
        Ok(true)
    }
    /// Records a step of the work, unless a note came first: false, and this
    /// job knows the note.
    fn offer(&mut self, action: &str, body: &V) -> Result<bool> {
        let (answer, again) = self.patient(|s| s.c.change(&s.t, action, body.clone()));
        self.silent |= again;
        let refused = match answer {
            Ok(t) => {
                self.keep(t);
                return Ok(true);
            }
            Err(e) => e,
        };
        if again && !away(&refused) && self.taken(action, body)? {
            return Ok(true);
        }
        let before = self.t.i("rev");
        let noted =
            status(&refused) == 409 && self.follow().unwrap_or(false) && self.t.i("rev") > before;
        if noted {
            Ok(false)
        } else {
            Err(refused)
        }
    }
    /// Whether the store took a step whose answer was lost. Asked for on one
    /// revision of the ticket, such a step is the very next entry of its thread.
    fn taken(&mut self, action: &str, body: &V) -> Result<bool> {
        let mut details = self.details()?;
        let next = self.t.i("rev") + 1;
        let ticket = &details["ticket"];
        let ours = !body.has("session") || ticket["claim"]["session"] == body["session"];
        // Someone else may have taken these two at the same moment.
        let told = matches!(action, "note" | "revision");
        let step = |e: &V| {
            e.i("rev") == next && e["action"] == action && (!told || e["detail"] == body["text"])
        };
        if !ours || !details["events"].list().iter().any(step) {
            return Ok(false);
        }
        if !active(ticket) && changed(&details, next) != 0 {
            // Stopped or sent back since then, it is no longer for this job,
            // which stops at its next step. What its session cost counts once.
            return Ok(action == "usage");
        }
        self.noted = self.noted.max(unheard(&details, Some(next)));
        self.keep(details["ticket"].take());
        if let Some(t) = self.c.changed(&self.t, action) {
            self.keep(t)
        }
        Ok(true)
    }
    fn set(&mut self, action: &str, body: V) -> Result<()> {
        while !self.offer(action, &body)? {}
        Ok(())
    }
    /// Whether a note waits for the session of this job. Nobody else would read
    /// it before the delivery.
    fn noted(&self) -> bool {
        self.agent && self.noted > self.told
    }
    /// Hands the work in, unless a note came first: its session reads it before.
    fn hand_in(&mut self, body: &V) -> Result<bool> {
        while !self.noted() {
            if self.offer("submit", body)? {
                return Ok(true);
            }
        }
        Ok(false)
    }
    fn ownership(&mut self) -> Result<()> {
        check!(
            self.follow()? && self.t["claim"]["device"] == self.c.device() && active(&self.t),
            409,
            "Ticket changed. Stopping execution."
        );
        check!(!self.stop.stopped(), 409, "Job interrupted");
        Ok(())
    }
    /// Holds the ticket while this works on it. `agent` says that it is the work
    /// of an agent, which takes one of the places of this machine.
    fn protect(&mut self, agent: bool, work: impl FnOnce(&mut Self) -> Result<()>) -> Result<V> {
        let mut lock = jobs::Lock::take(self.c, &self.t, agent)?;
        let stop = lock.token.clone();
        let cancel = self.stop.clone();
        stop.on_stop(move || cancel.stop());
        let (end, rx) = mpsc::channel::<()>();
        if !self.c.local() {
            let c = self.c.clone();
            let lease = self.lease.clone();
            let abort = self.stop.clone();
            // The remote lease only exists for active work. A question ends
            // this job. Waiting for an answer makes no heartbeat requests.
            std::thread::spawn(move || {
                let mut heard = Instant::now();
                while let Err(mpsc::RecvTimeoutError::Timeout) =
                    rx.recv_timeout(Duration::from_secs(30))
                {
                    let t = lease.lock().unwrap().clone();
                    if !active(&t) || !t.has("claim") {
                        continue;
                    }
                    let id = t.s("id");
                    let said = if t["claim"].b("watched") {
                        c.post(
                            &format!("/api/tickets/{id}/pulse"),
                            &json!({"session":t["session"]}),
                        )
                        .map(|_| true)
                    } else {
                        c.ticket(id).map(|v| {
                            v["claim"]["device"] == c.device()
                                && v["session"] == t["session"]
                                && active(&v)
                        })
                    };
                    if said.is_ok() {
                        heard = Instant::now()
                    }
                    // A store out of reach takes nothing away: the claim holds,
                    // until its silence gives its place to another ticket.
                    let kept = said.unwrap_or_else(|e| {
                        !matches!(status(&e), 401 | 403 | 404 | 409)
                            && heard.elapsed() < jobs::SILENCE
                    });
                    if !kept {
                        let current = lease.lock().unwrap();
                        if current["session"] == t["session"] && active(&current) {
                            abort.stop();
                            break;
                        }
                    }
                }
            });
        }
        let result = work(self);
        drop(end);
        let (mut cut, mut checks, mut asked) = (self.owing && !self.agent, false, false);
        if let Err(e) = &result {
            let (away, silence) = (away(e), gates::silence(e));
            let again = self.by_hand && away && self.t["state"] == "working"
                || silence.is_some_and(|said| self.keeps(said));
            let ours = self.t["claim"]["device"] == self.c.device() && active(&self.t);
            if self.executing && ours && !again {
                self.silent = false;
                // Nothing of a finished work is left to a person when only its
                // host kept it here.
                cut |= self.t["state"] == "landing" && forge::kept(&e.to_string());
                let told = self.incident(e, stop.stopped());
                // Nobody looks at what they did by hand once it is on its way, and its
                // claim says nothing of a job.
                lock.unheard = self.t["claim"].b("manual")
                    && told.is_err_and(|e| crate::agent::away(&e))
                    && jobs::running(self.c, self.t.s("id")).is_ok_and(|job| job.b("reopens"));
                // Still out of reach at that point, the store is all that
                // stopped this work. A person looks at a step it refuses alone,
                // and at what they had started without a session.
                let recheck = self.opts.b("recheck");
                // A note that came while they were played is for a session.
                let heard = self.noted <= self.told;
                if self.silent && away {
                    let again = recheck && self.stays();
                    checks = again && heard;
                    cut |= again || self.t["claim"].b("watched")
                }
                // Someone who waited was told at once, and the service asks again, in
                // their words. A job that has asked for long enough leaves it to a
                // person, like whoever does the work by hand.
                if silence.is_some() {
                    cut = !self.stays() && !self.t["claim"].b("manual");
                    asked = recheck && heard
                }
            }
        }
        if cut && !stop.stopped() && self.t["state"] == "paused" {
            let _ = if asked {
                continuation::recheck(self.c, &self.t).map(drop)
            } else {
                continuation::cut(self.c, &self.t, checks)
            };
        }
        result.map(|()| self.t.clone())
    }
    fn incident(&mut self, e: &anyhow::Error, stopped: bool) -> Result<()> {
        let message = sanitize(&local_error(&e.to_string()), 1200);
        if self.w.is_object() {
            let dirty = git::dirty(tree(&self.w)).unwrap_or(false);
            if !dirty || git::snapshot(self.c, &self.w, "Stopped, unverified").is_ok() {
                hand_over(self.c, &mut self.w)
            } else if !self.w["handed"].has("sha") {
                // No commit holds it: what is there later may be a person's work.
                self.w.without(&["handed"]);
                let _ = git::save(self.c, &self.w);
            }
        }
        let asked = message == tr(session::UNANSWERED);
        let attention = [
            "Failed check",
            "budget",
            "Eight failed checks. Intervention required.",
            "Unstructured response. Inspect the local session and resume the ticket.",
            session::UNANSWERED,
        ]
        .iter()
        .any(|k| message.to_lowercase().contains(&tr(k).to_lowercase()))
            && !self.owing
            // Its words hold the address of the project.
            && !forge::kept(&e.to_string());
        let path = git::work_path(self.c, self.t.s("id"))?;
        if path.exists() {
            let _ = write_json(
                path.with_file_name("error.json"),
                &json!({"at":now(),"msg":message}),
            );
        }
        if stopped {
            return self.end("stop", json!({}));
        }
        let text = if self.c.local() || asked {
            message
        } else {
            format!(
                "{}{}",
                tr(if attention {
                    "Intervention required. "
                } else {
                    "Job interrupted. "
                }),
                tr("Read the local log on this device.")
            )
        };
        self.end(
            "incident",
            json!({"reason":if attention{"return"}else{"machine"},"text":text}),
        )
    }
    /// The last step of a job that stops here. The one before may have reached
    /// the store without its answer: the ticket is not left at work for that.
    fn end(&mut self, action: &str, body: V) -> Result<()> {
        let Err(refused) = self.set(action, body.clone()) else {
            return Ok(());
        };
        if status(&refused) == 409 {
            let t = self.details()?["ticket"].take();
            // One job at a time holds a ticket here. Its session may be the new
            // one of that last step.
            if active(&t) && t["claim"]["device"] == self.c.device() {
                self.keep(t);
                return self.set(action, body);
            }
        }
        Err(refused)
    }
    /// What every ticket of a project needs to start: the latest base, for a
    /// project that follows its remote, and a terminal for the agents.
    fn ready(&self, base: Option<V>) -> Result<()> {
        if let Some(base) = base {
            let branch = base.s("baseRef").trim_start_matches("refs/heads/");
            let fetched = git::fetch(source(&base), branch);
            // Where a person merges, the work may start without the remote.
            if self.r["merge"] != "person" {
                fetched?
            }
        }
        if !self.opts.b("manual") {
            terminals::support()?
        }
        Ok(())
    }
    /// What stops this launch before its ticket has changed would stop any other
    /// one of the project at that step: this one keeps its turn.
    fn passes(&self, step: halt::Step, began: i64, done: Result<()>) -> Result<()> {
        let (c, project) = (self.c, self.t.s("project"));
        match &done {
            Ok(()) => halt::over(c, project, step)?,
            // Once its work has begun, it has no turn to keep.
            Err(_) if self.executing => {}
            Err(e) => {
                if let Some(permit) = jobs::permit(c, self.t.s("id"))? {
                    halt::note(c, project, step, &local_error(&e.to_string()), began)?;
                    ipc::forget(&permit)
                }
            }
        }
        done
    }
    /// Takes the ticket for this job. `done` is the finished work that it checks
    /// again, if that is how it begins.
    fn reserve(&mut self, done: Option<&V>) -> Result<()> {
        let t = &self.t;
        let r = &self.r;
        check!(
            matches!(t.s("state"), "open" | "paused"),
            409,
            "Ticket already claimed or closed. Check show before resuming."
        );
        validate_recipe(r, t)?;
        check!(
            t["proof"] == "report" || r["sandbox"] != "linux" || process::sandbox()?,
            400,
            "Bubblewrap unavailable on this machine."
        );
        let base = git::follows(r).then(|| git::current_base(self.c, t.s("project"), r, t));
        let base = base.transpose()?;
        self.passes(halt::Step::Start, now(), self.ready(base))?;
        let live = git::current_base(self.c, t.s("project"), r, t)?;
        let mut peers = vec![];
        for id in t["depends"].strings() {
            let dep = self.c.ticket(id)?;
            if joint(t) {
                check!(
                    dep["state"] == "delivered"
                        && dep.has("evidence")
                        && dep["workspacePlan"]["id"] == t["workspacePlan"]["id"],
                    409,
                    "Deliver all workspace steps first"
                );
                let p = json!({"project":dep["project"],"sha":dep["evidence"]["sha"]});
                peers::available(self.c, &p)?;
                peers.push(p)
            }
            // A report brings no commit.
            let brings = dep.has("evidence") && dep["proof"] != "report";
            if dep["project"] == t["project"] && brings && !dep.has("link") {
                let ok = if t.has("bundle") && t["bundle"] == dep["bundle"] {
                    // Or this very step was cut once its commit was there.
                    let last = live.s("stageHead");
                    let brought = |t: &V| last == t["evidence"].s("sha");
                    !last.is_empty() && (brought(&dep) || brought(t))
                } else {
                    // Another device delivered it to the base, which the work
                    // takes in before anything else.
                    git::landed(source(&live), &dep, live.s("start"))?
                        || git::landed(source(&live), &dep, live.s("main"))?
                };
                check!(
                    ok,
                    409,
                    "Dependency changes missing on this machine. Import the shared branch."
                );
            }
        }
        let manual = self.opts.b("manual");
        if !manual {
            let _ = jobs::sweep(self.c);
            check!(
                self.budget() >= 0.01,
                409,
                "Budget exhausted. Check project settings before resuming."
            );
        }
        // A person who works in the conversation answers there as they go.
        if t["state"] == "open" && !manual {
            let me = self.c.me()?;
            check!(
                backlog::asked(self.c, me["actor"].s("account"))? < self.r.i("maxDecisions"),
                409,
                "Too many decisions wait for a reply. Answer some before starting more work."
            );
        }
        let old = git::read(self.c, t.s("id"))?;
        if halt::finished(t) && !manual && old.is_object() {
            self.passes(halt::Step::Delivery, now(), self.welcome(&old))?
        }
        let paused = t["state"] == "paused";
        // Given back since, it begins again if the clone with its work has gone.
        if !paused && old.is_object() {
            git::remake(self.c, t)?;
        }
        let under = self.starts_from(&live)?;
        let stands = paused && self.stands(&old)?;
        // A review cut short is taken up again on the same commit, unless its
        // session has a note to read that no person would read after it.
        let review = paused
            && !manual
            && t["point"]["step"] == "review"
            && !(self.noted() && (intermediate(t) || self.unattended()?))
            && stands
            && git::submitted(self.c, t, r, &old, &live).unwrap_or(false);
        // So is a delivery cut short, even once its commit is on the branch.
        let landing = paused
            && (!manual || self.opts.b("recheck"))
            && t["point"]["step"] == "landing"
            && git::deliverable(self.c, t, r, &old, &live).unwrap_or(false);
        let resume = paused && old.is_object() && session::resume_here(&old, r);
        let id = if resume {
            old.s("session").to_owned()
        } else {
            uid()
        };
        let combined = joint(t);
        // Nobody named this ticket: it does not start beside another one that
        // changes the same files.
        let auto = !paused && self.alone();
        // What a person has in hand stays theirs when they have it checked again.
        let hand =
            manual && (self.opts.b("chat") || !self.opts.b("recheck") || t["claim"].b("manual"));
        if let Some(done) = done.filter(|_| old.is_object() && !review && !landing) {
            // The ticket loses its evidence here. Kept with the work, it spares another
            // session should this job stop before all that is handed in again.
            let done = done.clone().with(json!({"request":request(t)}));
            git::save(self.c, &old.clone().with(json!({"handed":done})))?
        }
        self.set(if paused{"resume"}else{"claim"},json!({"session":id,"auto":auto.then_some(true),"on":(!under.ids.is_empty()).then_some(&under.ids),"review":review.then_some(true),"landing":landing.then_some(true),"manual":hand.then_some(true),"watch":!manual&&!self.c.local(),"managed":!manual&&envvar("RELAIS_MANAGED")=="1"}).compact())?;
        self.executing = true;
        if manual && !self.stays() {
            // In a person's hands, it is no longer what was cut short. Taken up by the
            // service, its tries still count.
            continuation::leave(self.c, &self.t)?
        }
        if self.t.has("bundle") {
            jobs::begins(self.c, self.t.s("bundle"))?
        }
        if self.t["state"] == "landing" {
            self.w = old;
            return Ok(());
        }
        let worker = !self.opts.b("machine");
        if under.ids.is_empty() {
            self.prepared(worker)?
        } else {
            self.w = git::prepare_on(self.c, &self.t, &self.r, worker, &under)?
        }
        if combined {
            self.w["peers"] = json!(peers);
            git::save(self.c, &self.w)?
        }
        if resume && self.t["state"] == "working" && (!self.w.has("session") || self.unplanned()?) {
            self.set("session", json!({"session":uid()}))?
        }
        if self.opts.b("retry") {
            self.w["checks"] = json!(0);
            git::save(self.c, &self.w)?
        }
        self.answered(|s| gates::setup(s.c, &mut s.w, &s.r, &s.stop))
    }
    /// Takes a work that has passed its checks and that nobody reads: what is left
    /// to do before its delivery is the review of an agent. A note that no person
    /// would read after it is for a session first.
    fn reads(&mut self) -> Result<()> {
        self.w = git::checked(self.c, &self.t)?;
        terminals::support()?;
        self.ownership()?;
        self.executing = true;
        self.noted = unheard(&self.details()?, self.w["told"].as_i64());
        if intermediate(&self.t) || self.unattended()? {
            self.gives_back()?;
        }
        Ok(())
    }
    fn hold(&self) -> Result<()> {
        continuation::remember(
            self.c,
            &self.t,
            &self.w,
            &self.r,
            // The answer takes the whole bundle up again, not this step alone.
            self.opts["whole"].as_f64().or(self.opts["budget"].as_f64()),
        )?;
        let _ = crate::desk::retain(self.c, &self.t);
        Ok(())
    }
    fn question(&mut self, data: &V) -> Result<bool> {
        if data.s("question").is_empty() {
            return Ok(false);
        }
        if git::dirty(tree(&self.w))? {
            git::snapshot(self.c, &self.w, "Question, unverified")?;
        }
        // What the session wants the person to see or hear. A file that cannot
        // be attached never loses the question: the person is told it is missing.
        let id = self.t.s("id").to_owned();
        let mut media = vec![];
        let mut missing = 0;
        let files = data["images"]
            .strings()
            .into_iter()
            .take(6)
            .map(|p| (p, false))
            .chain(data["sound"].as_str().map(|p| (p, true)));
        for (n, (path, sound)) in files.enumerate() {
            let file = tree(&self.w).join(path);
            match self
                .c
                .attach(&id, if sound { 7 } else { n + 1 }, &file, sound)
            {
                Ok(m) => media.push(m["n"].clone()),
                Err(_) => missing += 1,
            }
        }
        let mut text = data.s("question").to_owned();
        if missing > 0 {
            text = format!(
                "{}\n\n{}",
                cut(&text, 3900),
                tr("An attachment of this question could not be read.")
            )
        }
        self.set("ask",json!({"text":text,"choices":data["choices"],"recommendation":data["recommendation"],"audience":if data["audience"]=="manager"{"manager"}else{"holder"},
            "media":if media.is_empty(){V::Null}else{json!(media)}}).compact())?;
        if !self.opts.b("manual") && envvar("RELAIS_MANAGED") == "1" && self.t["state"] == "waiting"
        {
            self.hold()?
        }
        Ok(true)
    }
    /// What a session had handed in when the machine stopped the job, if the
    /// work still stands as that session left it: its answer, or the evidence
    /// of a review or a delivery that was cut short. So does what was sent back
    /// only because the tickets that it is built on have changed.
    fn finished(&mut self) -> Result<Option<V>> {
        if self.opts.b("manual") || self.t["state"] != "paused" {
            return Ok(None);
        }
        let Ok(w) = git::checked(self.c, &self.t) else {
            return Ok(None);
        };
        // Added since the session ended, a note is for it.
        let details = self.details()?;
        self.noted = unheard(&details, w["told"].as_i64());
        let (t, before) = (&self.t, &self.t["evidence"]);
        if t["point"]["kind"] != "machine" && !w["handed"].has("again") {
            return Ok(None);
        }
        if !before.is_object() {
            let handed = left(t, &w, &self.r, details["events"].list()).unwrap_or_default();
            return Ok(handed.filter(|_| !self.noted()));
        }
        let clean = git::dirty(tree(&w)).is_ok_and(|dirty| !dirty);
        let same = clean && git::at(tree(&w), "HEAD").is_ok_and(|head| head == before.s("sha"));
        Ok(same.then(|| before.clone()))
    }
    /// Sends the plan of sensitive work. False when a person reads it first: the
    /// rule of the project may accept it, and the work then goes on.
    fn plan(&mut self, text: &str) -> Result<bool> {
        self.set("plan", json!({"text":text,"high":true}))?;
        let accepted = self.t["state"] == "working" && self.t.b("planOK");
        if !accepted {
            // The merge of a new base may be open there.
            if git::dirty(tree(&self.w))? {
                git::snapshot(self.c, &self.w, "Plan, unverified")?;
            }
            if envvar("RELAIS_MANAGED") == "1" {
                self.hold()?
            }
        }
        Ok(accepted)
    }
    /// Whether the guided path has no other plan to ask for: only its own change
    /// has made this ticket sensitive.
    fn spared(&self) -> Result<bool> {
        let (t, r) = (&self.t, &self.r);
        let asked = !plain(t, r) && t["risk"] == "high" && !t.b("planOK");
        Ok(asked && by_change(t, &self.w, r, self.details()?["events"].list()))
    }
    /// The store takes no sensitive work on the guided path before its plan is
    /// accepted. The one a ticket has is sent again: no session writes another.
    fn planned(&mut self) -> Result<bool> {
        let t = &self.t;
        if plain(t, &self.r) || !high(t, &self.r) || t.b("planOK") || !t.has("plan") {
            return Ok(true);
        }
        let text = t.s("plan").to_owned();
        self.plan(&text)
    }
    /// Whether the guided path wants a plan before sensitive work goes on. What
    /// only its own change has made sensitive had one before that: it holds
    /// where no person reads the plans.
    fn unplanned(&self) -> Result<bool> {
        let (t, r) = (&self.t, &self.r);
        if plain(t, r) || t.b("planOK") || !high(t, r) {
            return Ok(false);
        }
        let holds = t.has("plan")
            && init::by_checks(&self.me()?, t.s("project"))
            && by_change(t, &self.w, r, self.details()?["events"].list());
        Ok(!holds)
    }
    /// Whoever worked here and left no mark in the files has settled what they
    /// were told of: nobody asks for that again. What comes after is for the next
    /// session.
    fn settled(&mut self) {
        if git::conflicted(&self.w).is_empty() {
            git::settled(&mut self.w)
        }
    }
    /// Goes on with work that was sent back, and says what still stands of it.
    fn again(&mut self) -> Result<Option<V>> {
        let done = self.finished()?;
        // Another ticket may hold the place, on this machine or in the project:
        // the service takes up what it started once it is free. Nothing comes
        // back to what a person started: it goes on, even on a full machine.
        let place = jobs::seat(self.c, self.t.s("id"));
        if place.is_err() && backlog::resumes(self.c, &self.t) {
            place?
        }
        self.reserve(done.as_ref())?;
        Ok(done)
    }
    /// The merge of a new base waits for a session in the worktree. On the plain
    /// path, it is told so with whatever else it is told.
    fn unsettle(&mut self, text: String) {
        self.followup = if git::opens(&self.w) && !plain(&self.t, &self.r) {
            [git::unsettled(&self.w), text].join("\n\n").trim().into()
        } else {
            text
        }
    }
    pub fn run(mut self) -> Result<V> {
        self.agent = !self.opts.b("manual");
        let mut done = self.finished()?;
        self.protect(self.agent, |s| {
            if s.agent && backlog::unread(s.c, &s.t) {
                s.reads()?
            } else {
                s.reserve(done.as_ref())?
            }
            if s.opts.b("manual") {
                return Ok(());
            }
            if git::opens(&s.w) {
                // Its checks would only fail: a session settles them first.
                done = None;
                s.unsettle(String::new())
            }
            let (mut fixes, mut turns) = (0, 0);
            loop {
                let reviews = s.t.i("reviews");
                // Back on a review or a delivery: the checks have passed.
                let implement = !matches!(s.t.s("state"), "review" | "landing");
                if implement && done.is_none() && s.unplanned()? {
                    // The session that wrote the plan goes on with it.
                    let own = s.t["session"] == s.w["session"];
                    if own && s.t.has("plan") {
                        if !s.spared()? && !s.planned()? {
                            return Ok(());
                        }
                    } else {
                        if own || std::mem::take(&mut s.patched) {
                            s.set("session", json!({"session":uid()}))?
                        }
                        let answer = s.call("plan", None)?;
                        if s.question(&answer)? || !s.plan(&fitted(&answer["plan"], 1600)?)? {
                            return Ok(());
                        }
                        s.set("session", json!({"session":uid()}))?;
                        continue;
                    }
                }
                let step = match done.take() {
                    _ if !implement => Ok(()),
                    Some(before) => s.confirm(&before, false),
                    None => s.implement(),
                }
                .and_then(|()| s.verify_or_land());
                if let Err(e) = step {
                    if !e.to_string().starts_with(tr("Failed check"))
                        || s.t["state"] != "working"
                        || fixes >= 2
                    {
                        return Err(e);
                    }
                    fixes += 1;
                    let under = git::Under::of(&s.w).ids.join(", ");
                    let yours = if under.is_empty() {
                        "If it does not come from your change".to_owned()
                    } else {
                        format!("This work lands together with {under}, which it is built on: what comes from there is yours to fix too. If it comes from neither")
                    };
                    s.unsettle(format!(
                        "Quoted test output. Fix this failure without weakening the checks. {yours}, leave everything as it is, say so and stop: a person will look.\n{e}"
                    ));
                    // No commit holds a folder in the way of the checks: once
                    // removed, the same content is worth another run.
                    s.refused = gates::free(&s.w, &s.r)
                        .is_ok()
                        .then(|| git::content(tree(&s.w)))
                        .transpose()?;
                    continue;
                }
                let paused = s.t["state"] == "paused";
                // By the review that has just ended, for the first time. What the
                // Git host refuses waits for a person.
                let sent_back = paused && reviews == 0 && s.t.i("reviews") == 1;
                let text = if s.t["state"] == "working" && s.noted() {
                    // Its session has a note to read before the delivery.
                    String::new()
                } else if s.t["state"] == "working" || std::mem::take(&mut s.owing) {
                    // Something else landed first, and does not merge alone.
                    turns += 1;
                    check!(
                        turns < 4,
                        409,
                        "The base advanced. Resume to refresh the branch and checks."
                    );
                    String::new()
                } else if sent_back {
                    format!("Review findings · {}", s.t.s("lastAnswer"))
                } else {
                    return Ok(());
                };
                if paused {
                    // What it asks for has as many tries as the first work.
                    fixes = 0;
                    done = s.again().inspect_err(|_| {
                        let _ = continuation::cut(s.c, &s.t, false);
                    })?
                }
                if git::opens(&s.w) {
                    done = None
                }
                s.unsettle(text)
            }
        })
    }
    fn implement(&mut self) -> Result<()> {
        if self.followup.is_empty() && !self.noted() {
            if let Some(packet) = express::packet(&self.t, &self.w, &self.r)? {
                let edit = &self.opts["edit"];
                let inline = edit["sha"] == packet.sha
                    && self.t["scope"].list().len() == 1
                    && self.t["scope"][0] == edit["path"]
                    && packet.files.has(edit.s("path"));
                let out = if inline {
                    json!({"changes":[edit],"summary":self.t["title"],"assumptions":[]})
                } else {
                    self.call("patch", Some(&packet))?
                };
                self.ownership()?;
                // A note that came meanwhile is for a session.
                if !out.b("needWorker") && !self.noted() {
                    match express::apply(&self.w, &packet, &out) {
                        Ok(accepted) => {
                            let submit = self.submit(
                                accepted.s("summary"),
                                &accepted["assumptions"],
                                false,
                                &json!([]),
                                inline,
                            );
                            match submit {
                                Ok(()) if !self.noted() => return Ok(()),
                                Ok(()) => {}
                                Err(e) if e.to_string().starts_with(tr("Failed check")) => {
                                    self.followup = format!(
                                        "Initial patch insufficient. Quoted test output · {e}"
                                    )
                                }
                                Err(e) => return Err(e),
                            }
                        }
                        Err(e) => {
                            if git::dirty(tree(&self.w))?
                                || git::at(tree(&self.w), "HEAD")? != packet.sha
                            {
                                return Err(e);
                            }
                        }
                    }
                }
            }
        }
        if std::mem::take(&mut self.patched) {
            self.set("session", json!({"session":uid()}))?
        }
        let mut data = self.call("worker", None)?;
        // Added while it worked, a note is for its session first: what it asks
        // or hands in may no longer be right.
        while self.noted() {
            if data.s("question").is_empty() {
                self.settled()
            }
            self.unsettle(match data.s("question") {
                "" => String::new(),
                asked => format!("This question came before the latest notes, and nobody has read it. Ask it again if they do not settle it:\n{asked}"),
            });
            data = self.call("worker", None)?
        }
        if self.question(&data)? {
            return Ok(());
        }
        self.settled();
        // The same files would fail the same checks, for the same price.
        if self.refused.is_some() && self.refused == Some(git::content(tree(&self.w))?) {
            let said = if data.s("said").is_empty() {
                data.s("summary")
            } else {
                data.s("said")
            };
            bail!(
                "{}{}",
                tr("The session changed nothing after the failed check · "),
                cut(said.trim(), 1200)
            )
        }
        if plain(&self.t, &self.r) {
            return self.close(data.s("said"));
        }
        if self.t["route"] != "express" && !self.t.has("plan") {
            self.set("plan", json!({"text":fitted(&data["plan"],1600)?}))?
        }
        let mut summary = fitted(&data["summary"], 2000)?;
        let assumptions = opt_array(&data["assumptions"], 8, 400)?;
        self.ownership()?;
        if self.t["proof"] == "report" {
            let report = fitted_report(data.s("report"))?;
            return self.report(&summary, &report, &json!(assumptions));
        }
        // Names the session derived from the project's own rules. They are
        // checked again when the delivery is published.
        let names =
            json!({"commit":forge::line(data.s("commit")),"branch":forge::line(data.s("branch"))})
                .compact();
        if names.as_object().is_some_and(|m| !m.is_empty()) {
            self.name(names)?;
            git::save(self.c, &self.w)?
        }
        let findings = data["findings"]
            .strings()
            .into_iter()
            .map(|s| sanitize(s, 400).trim().to_owned())
            .filter(|s| !s.is_empty())
            .take(5)
            .collect();
        // Those for other projects are handed over from the summary.
        let (passed, findings) = elsewhere::sorted(self.c, &self.t, findings);
        if !passed.is_empty() {
            summary = format!("{summary}\n\n{}", passed.join("\n"))
        }
        summary = self.says(&summary)?;
        let (assumptions, findings) = (json!(assumptions), json!(findings));
        self.submit(&summary, &assumptions, false, &findings, false)
    }
    /// The names of the coming commit. A ticket begun in a conversation keeps
    /// the one its request has.
    fn name(&mut self, names: V) -> Result<()> {
        if self.t["route"] != "here" {
            self.w["proposal"] = names;
            return Ok(());
        }
        // Until something names it, the ticket has the first words of a message.
        let own = ["whole", "title", "commit"];
        let own = own.iter().any(|key| self.w["proposal"].has(key));
        if (own || !self.w.b("untitled")) && git::named(&self.w)? > 0 {
            forge::keep(&mut self.w, &self.t)
        }
        if names.has("commit") {
            self.w.without(&["untitled"])
        }
        self.w["proposal"].merge(names);
        Ok(())
    }
    /// The end of a session on the plain path. Its last message is all it
    /// hands over: what was done, for the person and for the next ticket.
    fn close(&mut self, text: &str) -> Result<()> {
        self.ownership()?;
        if self.t["proof"] == "report" {
            let report = fitted_report(text)?;
            return self.report(&handover::headline(&report), &report, &json!([]));
        }
        let dir = tree(&self.w).to_owned();
        let base = self.w.s("base").to_owned();
        if !git::dirty(&dir)? && git::changes(&dir, &base)?.is_empty() {
            // Nothing to deliver: the person reads why and decides.
            let passed = elsewhere::hand_over(self.c, &self.t, || Ok(text.to_owned()));
            let passed = passed.map_or_else(String::new, |s| format!("\n\n{}", cut(&s, 1000)));
            let text = cut(text, 3500 - passed.chars().count());
            self.question(&json!({
                "question":format!("{}\n\n{text}{passed}",tr("The session ended without changing any file. Its message:")),
                "choices":[tr("Go on, and change what the ticket asks for"),tr("Nothing to change: I will retire the ticket")],
                "recommendation":tr("Read the message: it says why nothing was changed.")
            }))?;
            return Ok(());
        }
        if let Some(name) =
            handover::subject(&dir, &base, self.t.s("id"))?.and_then(|s| forge::line(&s))
        {
            self.name(json!({"commit":name}))?
        }
        let summary = self.says(text)?;
        self.submit(&summary, &json!([]), false, &json!([]), false)
    }
    /// What the work says once a session has closed it, kept should another one have to
    /// take it up.
    fn says(&mut self, text: &str) -> Result<String> {
        let all = elsewhere::kept(self.c, &self.t, self.w.s("said"), text);
        let said = closing(&all)?;
        self.w["said"] = json!(said);
        git::save(self.c, &self.w)?;
        Ok(said)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_long_text_is_cut_with_a_note_and_never_refused() {
        assert_eq!(fitted(&json!(" Short plan "), 1600).unwrap(), "Short plan");
        let long = "Step. ".repeat(400);
        let kept = fitted(&json!(long), 1600).unwrap();
        assert!(units(&kept) <= 1600, "{}", units(&kept));
        assert!(kept.starts_with("Step. Step.") && kept.ends_with(']'));
        assert!(kept.contains("2399"), "{kept}");
        // Nothing to keep is still an error: the session wrote no plan.
        assert!(fitted(&json!(""), 1600).is_err());
        assert!(fitted(&json!(null), 1600).is_err());
    }
    #[test]
    fn work_sent_back_in_other_words_is_for_a_session() {
        let t = json!({"title":"Note","lastAnswer":"It goes on from there."});
        let handed = json!({"request":request(&t)});
        assert!(answers(&t, &handed) && answers(&t, &json!({})));
        let again = handed.with(json!({"again":"It goes on from there."}));
        assert!(answers(&t, &again));
        for (key, other) in [("lastAnswer", "Say why."), ("title", "Notes")] {
            let mut t = t.clone();
            t[key] = json!(other);
            assert!(!answers(&t, &again), "{key}");
        }
    }
    #[test]
    fn a_silent_store_does_not_decide_what_a_work_is_built_on() {
        assert!(or_away(Err(fault(503, "Store unavailable")), true).unwrap());
        assert!(or_away(Err(fault(409, "Ticket changed")), true).is_err());
        assert!(!or_away(Ok(false), true).unwrap());
    }
}
