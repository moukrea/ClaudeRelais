use super::{
    heard::{ended, leaves, promised, shown_whole},
    *,
};
const CHANGED: &str = "The decision changed. Present the ticket again.";
const MOVED: &str = "The ticket changed since. Propose it again with the same call, then wait for the next user message.";
const LATE: &str = "This message expired. Present the decision again.";
/// What to add for the next ticket of a plan that could not start: nothing else
/// tells the person.
pub(super) fn stuck(next: &V) -> &'static str {
    if next.has("why") {
        " Then say that the next ticket has not started, and why: see next."
    } else {
        ""
    }
}
/// A start or an action, where nothing waits on the ticket itself.
pub(super) fn proposes(p: &V) -> bool {
    matches!(p.s("kind"), "start" | "batch") || p.has("operation")
}
/// Why their words settle nothing of what was proposed, which goes: a part of it,
/// or a refusal in words of their own, would leave the next yes to the whole.
pub(super) fn declined(p: &V, turn: &V) -> String {
    let ends = matches!(p.s("kind"), "stop" | "release" | "retire");
    let (counted, named) = (turn.i("counted"), turn["refs"].strings());
    if turn.b("halts") && !ends {
        "They did not accept what was proposed. Nothing was started or changed.".into()
    } else if counted > 0 && !named.is_empty() {
        format!("Their yes is for {} only: nothing was started. Propose exactly that with the same call and ask them to reply “yes”.", named.join(", "))
    } else if counted > 0 {
        let of = match p.i("jobs") {
            0 => p["batch"].list().len().max(1) as i64,
            jobs => jobs,
        };
        format!("Their yes is for {counted}, not for the {of} proposed: nothing was started. Ask which, then propose that with the same call.")
    } else if turn.has("other") {
        format!("They name {}, which was not proposed: nothing was started or changed. Do what their words ask. If they meant what was proposed, propose it again with the same call and ask them to reply “yes”.", turn.s("other"))
    } else {
        "That is no plain yes to what was proposed: nothing was started or changed. Do what their words ask. If they accept it, or a part of it, propose exactly that with the same call and ask them to reply “yes”.".into()
    }
}
/// Why an answer settles nothing, and how to have one that does.
fn unanswerable(p: &V, turn: &V, id: &str) -> String {
    let last = p.s("id");
    let why = if p.b("several") {
        "Several decisions were shown at once, and one answer settles none of them".into()
    } else if last.is_empty() {
        "Nothing that was shown waits for an answer".into()
    } else if last != id {
        format!("What was shown last is about {last}")
    } else if p["turn"] == turn["nonce"] {
        "It was shown after their message".into()
    } else if p["turn"] != turn["previous"] {
        "Another message came after it was shown".into()
    } else {
        "It was shown too long ago".to_owned()
    };
    let how = if p.b("several") && proposes(p) {
        "Propose them again in one call, or one of them, then wait for the next user message."
    } else if last == id && proposes(p) {
        "Propose it again with the same call, then wait for the next user message."
    } else {
        "Present one decision with ticket, then wait for the next user message. To pass on a correction the person just described, show the delivery with ticket, then call respond again now."
    };
    format!("{why}. {how}")
}
/// What one entry of a ticket holds, with room to say that more follows.
const ENTRY: usize = 11800;
/// Every part of a long message, whole: the first one for the ticket to act
/// on, the others for its notes.
fn parts(text: &str, first: usize) -> Vec<String> {
    let mut left = text.trim();
    let mut out = vec![];
    while !left.is_empty() {
        let part = excerpt(left, if out.is_empty() { first } else { ENTRY });
        left = left[part.len()..].trim_start();
        out.push(part.trim_end().to_owned())
    }
    if out.len() > 1 {
        out[0].push_str("\n[This message goes on in the notes of the ticket. Read them whole in thread.txt, beside the file that holds this request.]")
    }
    out
}
/// The approval settles the commit, not the rest of what they asked for.
pub(super) const OWED: &str = "If they asked for more than this commit, such as a push, do it now";
/// The push they may have asked for. Checked once more after it, it would cost
/// another request for nothing.
pub(super) fn pushing(branch: &str) -> String {
    format!(": git push origin {branch}, that command alone, as its output is the proof")
}
/// Where an integrated commit stops. Nothing when it went further.
pub(super) fn here_only(branch: &str, at: &V) -> String {
    let base = at.s("base");
    if base.is_empty() {
        return String::new();
    }
    let mut text = if fr() {
        format!(", sur cette machine seulement : {base} inchangé, rien de poussé.")
    } else {
        format!(", on this machine only: {base} unchanged, nothing pushed.")
    };
    if at.b("remote") {
        text.push_str(&format!(
            " {}git push origin {branch}",
            l("To push it: ", "Pour le pousser : ")
        ))
    }
    text
}
/// The one line a person reads when their approval needs no other answer.
fn landed(id: &str, sha: &str, branch: &str, at: &V) -> String {
    let place = here_only(branch, at);
    if fr() {
        format!("Relais · {id} validé · commit {sha} intégré dans {branch}{place}")
    } else {
        format!("Relais · {id} approved · commit {sha} integrated in {branch}{place}")
    }
}

impl Conversation {
    fn resume_reply(&mut self, t: &V, turn: &V) -> Result<V> {
        let Ok(Some(limit)) = continuation::reply_budget(&self.c, t) else {
            return Ok(info(t).with(json!({"requested":false,"notice":"Reply saved. No automatic start. Check the original job, its files, settings and remaining budget before offering to resume."})));
        };
        self.start(t, turn, json!({"budget":limit}), None)
    }
    fn addressed(&self, b: &V, turn: &V) -> Result<V> {
        let subject = turn["addressed"].s("subject");
        let index = integer(&turn["addressed"]["index"], 0, 5)? as usize;
        let projects = self.projects.iter().map(|p| p.s("id")).collect::<Vec<_>>();
        check!(
            !projects.is_empty(),
            403,
            "Project outside this conversation."
        );
        let rows = self
            .c
            .list(json!({"project":projects,"inbox":1,"state":"waiting","limit":100}))?;
        let tickets = rows["tickets"].list();
        let hits = tickets
            .iter()
            .filter(|t| {
                t["point"]["kind"] == "question"
                    && ["id", "topic", "title"]
                        .iter()
                        .any(|k| intent::subject_key(t.s(k)) == subject)
            })
            .collect::<Vec<_>>();
        check!(rows.i("total")==tickets.len() as i64&&hits.len()==1&&hits[0]["id"]==ticket_id(b.s("id"))?&&hits[0]["point"]["choices"][index].is_string()&&hits[0].i("updated")<=turn.i("at"),409,
            "Find one current question by exact title, subject or ticket. Ask for clarification if ambiguous.");
        let target = hits[0];
        self.spend(turn, target)?;
        let answered = self.c.change(
            target,
            "answer",
            json!({"text":target["point"]["choices"][index],"resume":true}),
        )?;
        let requested = answered.b("resumeRequested");
        let signal=revision(&answered).with(json!({"topic":answered["topic"],"project":answered["project"],"title":answered["title"],
            "revision":answered["rev"],"updated":answered["updated"],"kind":"answered","resume":requested}));
        continuation::resume(&self.c, &[signal], None)?;
        Ok(info(&answered).with(json!({"answer":answered["lastAnswer"],"resumeRequested":requested,
            "reply":"Reply saved. Only the original device can pick up an authorised job. No delivery was approved."})))
    }
    fn confirmed(&mut self, t: &V, turn: &V, p: &V) -> Result<V> {
        let kind = p.s("kind");
        let mut list = vec![];
        for before in p["batch"].list() {
            let current = self.ticket(before.s("id"))?;
            check!(
                before["rev"] == current["rev"],
                409,
                "The batch changed. Present it again."
            );
            if kind == "batch" {
                self.runnable(&current)?
            }
            list.push(current);
        }
        if kind == "launch" && !list.is_empty() {
            self.spend(turn, t)?;
            return self.launched(&list);
        }
        if kind == "batch" && !list.is_empty() {
            self.spend(turn, t)?;
            // They start side by side, then each says that it has begun, or why not.
            let how = json!({"background":true,"together":true,"keepTests":p["keepTests"]});
            let asked = list
                .iter()
                .map(|job| self.start(job, turn, how.clone(), None));
            let asked = asked.collect::<Vec<_>>();
            let results = list.iter().zip(asked).map(|(job, asked)| {
                let begun = match asked {
                    Ok(one) if one.b("pending") => self.begun(job, turn),
                    other => other,
                };
                begun.unwrap_or_else(|e| json!({"id":job["id"],"error":e.to_string()}))
            });
            return Ok(V::Array(results.collect()));
        }
        self.spend(turn, t)?;
        if matches!(kind, "start" | "retry") {
            return self.start(
                t,
                turn,
                json!({"retry":kind=="retry","keepTests":p["keepTests"]}),
                None,
            );
        }
        let op = &p["operation"];
        check!(op.is_object() && op["name"] == kind && ACTIONS.contains(&kind));
        let changed = self.maintain(t, kind, op.s("detail"))?;
        if !changed.has("id") || !changed.has("rev") {
            return Ok(changed);
        }
        self.show(&changed, turn, false, None)
    }
    /// Delivers what was just approved. The companion sees the approval too and
    /// may have taken the delivery first: it is the same one, so its end is
    /// awaited instead of telling the person that their approval failed.
    pub(super) fn land(&self, approved: &V) -> Result<V> {
        let id = approved.s("id");
        let mine =
            Runner::new(&self.c, approved, json!({"asked":true})).and_then(|r| r.deliver(None));
        let e = match mine {
            Ok(t) => return Ok(t),
            Err(e) => e,
        };
        let mut theirs = false;
        while jobs::taken(&self.c, id)? {
            theirs = true;
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
        let t = self.c.ticket(id)?;
        if theirs && t["state"] != "landing" || t["state"] == "delivered" {
            return Ok(t);
        }
        Err(e)
    }
    /// Whether something may be left to do once this commit is integrated: their
    /// words since the ticket began name a push or the like, or a reply kept
    /// something for after the approval. In doubt the model has a look.
    pub(super) fn owed(&self, t: &V, turn: &V) -> Result<bool> {
        let end = read_json(ended(&self.folder, &self.session), V::Null)?;
        if end.b("leaves") && end["turn"].is_string() && end["turn"] == turn["previous"] {
            return Ok(true);
        }
        if promised(&self.folder, &self.session).contains(&t.s("id").to_owned())
            || leaves(t["evidence"].s("summary"))
        {
            return Ok(true);
        }
        let p = read_json(&self.announced, V::Null)?;
        if p.b("leaves") && p["id"] == t["id"] {
            return Ok(true);
        }
        let first = t.s("origin").strip_prefix("prompt-");
        let said = fs::read_to_string(self.folder.join("messages.jsonl")).unwrap_or_default();
        let mut before = V::Null;
        for line in said.lines().rev() {
            let Ok(m) = serde_json::from_str::<V>(line) else {
                continue;
            };
            if m["session"] != self.session || before.is_string() && m["nonce"] != before {
                continue;
            }
            if m.b("beyond") {
                return Ok(true);
            }
            // The first words of the ticket may be a yes to what was asked for
            // just before. The same words said since are not where it began.
            let began = first.is_some_and(|hash| m["hash"] == hash)
                && (!t.has("created") || m.i("at") <= t.i("created"));
            if before.is_string() || began {
                // An answer goes on with the message before it. Words that
                // answer nothing owe nothing to what came earlier.
                if !(m.b("offered") || m.b("agreed")) || !m["previous"].is_string() {
                    return Ok(false);
                }
                before = m["previous"].clone()
            }
        }
        // A conversation that was branched since holds only a part of it.
        Ok(first.is_some() && before.is_null())
    }
    fn approve(&mut self, t: &V, turn: &V, kind: &str, mine: bool) -> Result<V> {
        check!(
            !turn.b("reviewed") || kind != "plan",
            409,
            "Confirm the plan explicitly."
        );
        let report = t["proof"] == "report";
        // Their yes was for the commit they read, not for the one that the
        // new base calls for.
        if kind == "delivery" && self.overtaken(t)? {
            return self.show(t, turn, false, None);
        }
        if kind != "plan" && !report {
            self.verify(t)?;
        }
        self.spend(turn, t)?;
        if kind == "plan" {
            let queued = !mine || t.b("busy") || !jobs::can_launch(&self.c, t.s("id"))?;
            let next = self.c.change(
                t,
                "answer",
                json!({"approve":true,"text":tr("Plan approved"),"resume":queued}),
            )?;
            if queued {
                return Ok(info(&next).with(
                    json!({"resumeOn":t["claim"]["label"],"requested":next.b("resumeRequested")}),
                ));
            }
            return self.resume_reply(&next, turn);
        }
        let next = if report {
            // The approved text is the delivery: nothing to integrate.
            self.c
                .change(t, "approve", json!({"sha":t["evidence"]["sha"]}))?
        } else if kind == "human-review" {
            Runner::new(&self.c,t,json!({}))?.deliver(Some(json!({"ok":true,"sha":t["evidence"]["sha"],"text":"Human review confirmed in conversation."})))?
        } else {
            let approved = self
                .c
                .change(t, "approve", json!({"sha":t["evidence"]["sha"]}))?;
            self.land(&approved)?
        };
        self.settled(t, &next, turn)
    }
    /// What the model reads once an approval has been carried out.
    fn settled(&mut self, t: &V, next: &V, turn: &V) -> Result<V> {
        let advanced = continuation::advance(&self.c, next);
        let mut result = self.present(next, turn, false, None)?;
        // The approval answered a delivery shown just before: its summary and
        // checks are already in the conversation, which keeps every copy.
        if t["proof"] != "report" && next["state"] == "delivered" {
            result.without(&["summary", "verified", "implementation"]);
            let at = self.whereabouts(next)?;
            let owed = self.owed(t, turn)?;
            let then = if turn.b("next") {
                "Now begin the rest of their message, unless it is open already."
            } else if at.is_object() {
                "Then one short sentence."
            } else {
                "Then name the branch or link."
            };
            result["instruction"] = if at.is_object() {
                // They know which ticket it is.
                result.without(&["title", "project"]);
                let push = if at.b("remote") {
                    " If they ask to push: git push origin and that branch."
                } else {
                    ""
                };
                let base = at.s("base");
                json!(if owed {
                    let how = if at.b("remote") {
                        pushing("and that branch")
                    } else {
                        String::new()
                    };
                    format!("Integrated on this machine only, {base} unchanged, nothing pushed. {OWED}{how}. {then}")
                } else if turn.b("next") {
                    format!(
                        "Integrated on this machine only, {base} unchanged, nothing pushed. {then}"
                    )
                } else {
                    format!("One short sentence, no other call: integrated on this machine only, {base} unchanged, nothing pushed.{push}")
                })
            } else if owed {
                json!(format!("{OWED}. {then}"))
            } else if turn.b("next") {
                json!(then)
            } else {
                json!("Name only the branch or link. Checks were shown, do not repeat them.")
            };
        }
        // Nothing is left to show or to approve in what was on the table.
        let p = read_json(&self.announced, V::Null)?;
        if next["state"] == "delivered" && p["id"] == t["id"] {
            write_json(&self.announced, &p.with(json!({"id":""})))?
        }
        if let Some(task) = advanced {
            let more = stuck(&task);
            if !more.is_empty() {
                result["instruction"] = json!(result.s("instruction").to_owned() + more)
            }
            result["next"] = task
        }
        Ok(result)
    }
    /// A yes, but not in the words this decision asks for: it stays on the table
    /// for their next message, and for no longer than before. Anything else takes
    /// it away, as the next yes may then answer something else.
    pub(super) fn keep(&self, p: &V, turn: &V) -> Result<String> {
        let end = read_json(ended(&self.folder, &self.session), V::Null)?;
        // A yes that came too soon is asked for again once, and thanks are not
        // that yes.
        let read = turn.b("early") || shown_whole(&self.folder, &self.session, p);
        let mut kept = p
            .clone()
            .with(json!({"turn":turn["nonce"],"kept":true,"read":read}));
        if end.b("leaves") && end["turn"] == turn["previous"] {
            kept["leaves"] = json!(true)
        }
        write_json(&self.announced, &kept)?;
        let words = match (p.b("remote"), p.b("manual")) {
            (true, _) => "publish",
            (_, true) => "I reviewed and approve",
            _ => "yes",
        };
        Ok(if matches!(p.s("kind"), "delivery" | "human-review") {
            let why = if turn.b("early") {
                "Their message came before the end of the reply that shows this commit:"
            } else {
                "Approval not recognised,"
            };
            format!("{why} nothing is integrated. Ask them to reply “{words}” to approve commit {}, without showing it again.", cut(p.s("sha"), 12))
        } else {
            let why = if turn.b("early") {
                "Their message came before the end of the reply that proposes this"
            } else {
                "Not clear enough for a yes"
            };
            format!("{why}: nothing was started or changed. Ask them to reply “{words}” to the same proposal, without showing it again.")
        })
    }
    /// What the prompt hook settles as the message arrives, by the same rules as
    /// `respond` and without a request to the model. "I reviewed and approve"
    /// can only mean the one local commit on the table. A plain yes may answer
    /// something else: it stays with the model, like any doubt.
    pub(super) fn at_once(&mut self, b: &V) -> Result<V> {
        let turn = self.latest()?;
        let p = read_json(&self.announced, V::Null)?;
        let waits = b["session_id"] == self.session
            && p["turn"] == turn["previous"]
            && !p.s("id").is_empty()
            && self.tools()?.iter().any(|t| t["name"] == "respond");
        if waits && intent::proposed(p.s("kind")) && turn.b("nearly") && decision_fresh(&p) {
            let why = self.keep(&p, &turn)?;
            return Ok(json!({"text":format!("Relais · {why} No tool needed.")}));
        }
        let clear = waits && p["kind"] == "delivery" && self.readable(&p, &turn);
        if clear && turn.b("fixes") {
            self.reopen(&p, &turn)
        } else if clear && turn["decision"] == "approve" && turn.b("reviewed") && p.b("localCommit")
        {
            self.approval(&p, &turn)
        } else if clear && turn.b("nearly") && decision_fresh(&p) {
            let why = self.keep(&p, &turn)?;
            self.update(p.s("id"), json!({"heard":turn["nonce"]}))?;
            Ok(json!({"text":format!("Relais · {} · {why} No tool needed.", p.s("id"))}))
        } else {
            Ok(json!({}))
        }
    }
    /// A clear correction of a change this conversation did itself: the ticket
    /// is open again before the model reads it.
    fn reopen(&mut self, p: &V, turn: &V) -> Result<V> {
        let id = p.s("id");
        let t = self.ticket(id)?;
        if t["route"] != "here" || t["claim"]["device"] != self.c.device() {
            return Ok(json!({}));
        }
        let text = match self.respond(&json!({"id":id})) {
            Ok(done) => {
                self.update(id, json!({"heard":turn["nonce"]}))?;
                let project = t.s("project");
                let end = if self.concludes(project, &self.c.recipe(project)?)? {
                    ""
                } else {
                    " Then call manage finish (id, brief text)."
                };
                let mut text = format!(
                    "This message corrects {id}, open again in {}, whose last commit is that change. Do all it asks there, even beyond the criteria: no respond, draft or edit.{end} {}",
                    done.s("worktree"),
                    self.named(project)?
                );
                if t.b("keepTests") || turn.b("keepTests") {
                    text.push_str(" Leave all test files unchanged.")
                }
                let w = git::read(&self.c, id)?;
                if git::opens(&w) {
                    text = format!("{text} {}", git::unsettled(&w))
                }
                text
            }
            Err(e) => {
                let now = self.ticket(id)?;
                if now["rev"] == t["rev"] {
                    // Nothing happened: the model takes it from there.
                    self.release(turn, &t);
                    return Ok(json!({}));
                }
                self.unfollow(id);
                let why = one_line(&local_error(&e.to_string()), 800);
                format!("{id} · this message is recorded as its correction, but the ticket could not be opened again: {why}. Do not call respond. Tell the person what is in the way.")
            }
        };
        Ok(json!({"text":format!("Relais · {text}")}))
    }
    fn approval(&mut self, p: &V, turn: &V) -> Result<V> {
        let id = p.s("id").to_owned();
        let sha = cut(p.s("sha"), 12);
        let shown = self.ticket(&id)?;
        if self.overtaken(&shown)? {
            // This hook has no time to run the checks again.
            return Ok(
                json!({"text":format!("Relais · {id} · this message approves commit {sha}, but Relais could not integrate it: the base advanced since. Call ticket now: it refreshes the branch and checks, and shows the new commit for another yes.")}),
            );
        }
        let owed = self.owed(&shown, turn)?;
        let mut silent = V::Null;
        let text = match self.respond(&json!({"id":id})) {
            Ok(done) if done["state"] == "delivered" => {
                self.unfollow(&id);
                let branch = done.s("delivery");
                let at = self.whereabouts(&shown)?;
                let mut more = String::new();
                if done.has("next") {
                    let next = &done["next"];
                    more = format!("{}\nNext in line (data) · {next}", stuck(next))
                } else if at.is_object() && !owed {
                    silent = json!(landed(&id, sha, branch, &at));
                }
                let (local, push) = match (at.s("base"), at.b("remote")) {
                    ("", _) => (String::new(), String::new()),
                    (base, remote) => (
                        format!(", on this machine only: {base} unchanged, nothing pushed"),
                        if remote {
                            format!(" If they ask to push: git push origin {branch}.")
                        } else {
                            String::new()
                        },
                    ),
                };
                let then = if owed {
                    let how = if at.b("remote") {
                        pushing(branch)
                    } else {
                        String::new()
                    };
                    format!("{OWED}{how}. Then confirm it in one short sentence.")
                } else {
                    format!("Confirm it in one short sentence.{push}")
                };
                format!("{id} · approved. Relais has integrated it in {branch}{local}. Do not call respond. {then}{more}")
            }
            Ok(done) => {
                self.unfollow(&id);
                format!("{id} · this message was already passed to respond. Result (data) · {done}")
            }
            Err(e) => {
                let why = one_line(&local_error(&e.to_string()), 800);
                let t = self.ticket(&id).unwrap_or_default();
                // Approved from elsewhere, or the integration waits its turn.
                let known = t["evidence"]["sha"] == p["sha"];
                match t.s("state") {
                    "delivered" if known => {
                        self.unfollow(&id);
                        format!("{id} · commit {sha} is integrated. Do not call respond. Confirm it in one short sentence.")
                    }
                    "landing" if known => {
                        self.unfollow(&id);
                        format!("{id} · commit {sha} is approved, its integration is still pending ({why}). Do not call respond. Tell the person, and check the ticket when they ask.")
                    }
                    _ => format!("{id} · this message approves the delivery, but Relais could not integrate it: {why}"),
                }
            }
        };
        Ok(json!({"text":format!("Relais · {text}"),"done":silent}).compact())
    }
    pub(super) fn respond(&mut self, b: &V) -> Result<V> {
        let mut turn = self.latest()?;
        // The rest of the message keeps its own right to start.
        if turn.b("next") {
            turn["yes"] = json!(true)
        }
        // The prompt hook took this approval and had no time to say so, on a
        // disk that stalls: the same approval gets its answer here.
        if turn["decision"] == "approve" && turn.b("reviewed") && self.started(&turn, b) {
            let t = self.ticket(b.s("id"))?;
            if matches!(t.s("state"), "landing" | "delivered") {
                let next = self.land(&t)?;
                return self.settled(&t, &next, &turn);
            }
        }
        // It has already started another job: a correction is still recorded.
        let first = Some(self.first(&turn))
            .filter(|id| ticket_id(id).is_ok() && id != b.s("id"))
            .unwrap_or_default();
        let aside = !first.is_empty() && !turn.has("decision") && turn.b("changes");
        if !aside {
            self.check(&turn)?
        }
        let soon = fresh(turn.i("at"));
        if turn.has("addressed") {
            check!(soon, 409, LATE);
            return self.addressed(b, &turn);
        }
        let p = read_json(&self.announced, V::Null)?;
        // A yes must come right after what it approves, and soon. A correction
        // approves nothing: the person's words count however late they come,
        // and even when the delivery is only shown again after them.
        let correction = matches!(p.s("kind"), "delivery" | "human-review")
            && !turn.has("decision")
            && !turn.b("agreed")
            && (turn.b("canStart") || turn.b("canCorrect"));
        // The right to approve never outlives its time, even in a long reply.
        check!(correction || soon, 409, LATE);
        let shown = if correction {
            p["turn"] == turn["previous"] || p["turn"] == turn["nonce"]
        } else {
            let kept = p.b("kept") && p["turn"] == turn["nonce"];
            (kept || p["turn"] == turn["previous"]) && decision_fresh(&p)
        };
        let mut id = ticket_id(b.s("id"))?;
        // One yes is for all that was proposed together, whichever it names.
        if !p.s("id").is_empty() && p["batch"].list().iter().any(|t| t["id"] == id) {
            id = p.s("id").to_owned()
        }
        let shown = !p.s("id").is_empty() && p["id"] == id && shown;
        check!(
            shown
                || super::finish::unseen(&self.folder, &self.session, &id)
                || !super::finish::unfinished(&self.folder, &self.session, &id),
            409,
            format!("Nothing of {id} is delivered yet. {} Make the correction in its worktree now, then end your reply.",super::finish::YOURS)
        );
        check!(shown, 409, unanswerable(&p, &turn, &id));
        let t = self.ticket(&id)?;
        check!(
            t["rev"] == p["rev"]
                && p["sha"] == t["evidence"]["sha"]
                && p["delivery"] == self.c.recipe(t.s("project"))?["delivery"],
            409,
            if proposes(&p) { MOVED } else { CHANGED }
        );
        let kind = p.s("kind");
        check!(
            !aside || correction && kind == "delivery",
            409,
            "This request already started a job. Inspect its ticket."
        );
        let matching = concerns(&turn, kind);
        let report = t["proof"] == "report";
        let external = remote(&t, kind, &p["delivery"]);
        let approved = matching
            && turn["decision"] == (if external { "publish" } else { "approve" })
            && (!p.b("manual") || external || turn.b("reviewed"));
        if proposes(&p) {
            if approved && !turn.b("reviewed") {
                return self.confirmed(&t, &turn, &p);
            }
            let why = if turn.b("nearly") || matching && turn["decision"] == "approve" {
                self.keep(&p, &turn)?
            } else {
                declined(&p, &turn)
            };
            return Err(fault(409, why));
        }
        let review = kind == "human-review";
        let delivery = kind == "delivery";
        let mine = t["claim"]["device"] == self.c.device();
        check!(
            t.has("point")
                && if review {
                    t["state"] == "review" && t["point"]["kind"] == "return"
                } else {
                    t["point"]["kind"] == kind
                },
            409,
            CHANGED
        );
        // The hook kept the person's own words: a copy costs output, and one
        // changed character would be refused.
        let (given, said) = (b.s("text").trim(), turn.s("said").trim());
        let copied = key_for(given) == turn["hash"];
        if intent::proposed(kind) && turn.b("nearly") {
            return Err(fault(409, self.keep(&p, &turn)?));
        }
        if kind == "request" {
            let decline = (copied || given.is_empty())
                && re!(r"(?i)^(?:no|non|refuse|decline)\s*[!.]?$").is_match(if copied {
                    given
                } else {
                    said
                });
            check!(
                approved && !turn.b("reviewed") || decline,
                409,
                "Confirm acceptance or decline explicitly."
            );
            self.spend(&turn, &t)?;
            return Ok(compact(&self.c.change(
                &t,
                if decline { "decline" } else { "accept" },
                json!({}),
            )?));
        }
        if (delivery || review) && !report {
            check!(mine, 403, "The verified files belong to another device.")
        }
        if approved && (delivery || review || kind == "plan") {
            return self.approve(&t, &turn, kind, mine);
        }
        let nearly = turn.b("nearly") || matching && turn["decision"] == "approve";
        if (delivery || review) && !report && nearly {
            return Err(fault(409, self.keep(&p, &turn)?));
        }
        check!(
            kind == "question" && turn.b("canAnswer")
                || !turn.has("decision") && (turn.b("canStart") || turn.b("canCorrect")),
            409,
            "Approval not recognised. Do not start. Present the decision again if requested."
        );
        check!(
            copied || !said.is_empty() && !re!("^[1-6]$").is_match(given),
            403,
            "Pass the latest reply verbatim, without paraphrasing it."
        );
        // An unclear yes or a thank you is no correction of the work.
        check!(
            copied || kind == "question" || turn.b("changes"),
            409,
            "Approval not recognised. Ask for a clear answer. If the message is a correction, pass it in text."
        );
        let text = if copied { given } else { said };
        // A plain no refuses what is shown, and answers a question.
        check!(
            !re!(r"(?i)^(?:stop|annule|annuler|cancel|pause)\s*[!.]?$").is_match(text)
                && (kind == "question" || !re!(r"(?i)^(?:non|no)\s*[!.]?$").is_match(text)),
            409,
            "Awaiting a decision. No job started."
        );
        let answer = if re!("^[1-6]$").is_match(text) {
            check!(kind == "question", 400, "Clarify the reply.");
            t["point"]["choices"][text.parse::<usize>()? - 1]
                .as_str()
                .ok_or_else(|| fault(400, "Clarify the reply."))?
        } else {
            text
        };
        let parts = parts(answer, if review { 1300 } else { ENTRY });
        check!(
            (1..=8).contains(&parts.len()),
            400,
            "This message is too long for a ticket. Ask for a file in the project."
        );
        if !aside {
            self.spend(&turn, &t)?
        }
        let mut t = t;
        for part in &parts[1..] {
            t = self.c.change(&t, "note", json!({"text":part}))?
        }
        let answer = &parts[0];
        if review {
            return Ok(compact(&Runner::new(&self.c, &t, json!({}))?.deliver(
                Some(json!({"ok":false,"sha":t["evidence"]["sha"],"text":answer})),
            )?));
        }
        let queued = !mine && delivery
            || kind == "question"
                && (!mine || t.b("busy") || !jobs::can_launch(&self.c, t.s("id"))?);
        let next = self.c.change(
            &t,
            if delivery { "correct" } else { "answer" },
            json!({"text":answer,"approve":false,"resume":queued}),
        )?;
        if queued {
            let requested = next.b("resumeRequested");
            return Ok(info(&next).with(json!({"resumeOn":t["claim"]["label"],"requested":requested,
                "notice":if requested{"Saved. Only the original device can resume the existing job after its local checks. No delivery was approved."}else{"Saved. Ask the holder to resume. No work was started."}})));
        }
        if !mine {
            return Ok(info(&next).with(json!({"resumeOn":t["claim"]["label"]})));
        }
        if aside {
            return Ok(info(&next).with(json!({"notice":format!("Saved, not started: this message already started {first}. Say so, and start it when they ask.")})));
        }
        if delivery {
            self.start(&next, &turn, json!({"correction":true}), None)
        } else {
            self.resume_reply(&next, &turn)
        }
    }
}
