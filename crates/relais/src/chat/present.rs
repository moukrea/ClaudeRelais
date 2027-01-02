use super::{
    respond::{pushing, stuck, OWED},
    *,
};
use crate::{commands::output, gates, process};

fn width() -> usize {
    let mut size = std::mem::MaybeUninit::<libc::winsize>::uninit();
    if unsafe { libc::ioctl(1, libc::TIOCGWINSZ, size.as_mut_ptr()) } == 0 {
        let width = unsafe { size.assume_init() }.ws_col;
        if width > 0 {
            return width as usize;
        }
    }
    80
}
fn reply(mut data: V, text: &str) -> V {
    data["reply"] = json!(text);
    data
}
fn instruction(kind: &str, pending: &V) -> String {
    let text = match kind{
        "request"=>"Present the requested scope. Explicit yes accepts the draft, no declines it. Neither answer starts work.",
        "delivery" if pending.b("long")=>"The report is longer than this message. Give its summary, show the beginning as such, and name the file and the dashboard ticket where it reads in full. “yes” or “oui” accepts it and closes the ticket.",
        "delivery" if pending.b("report")=>"Show the report in full, as written. “yes” or “oui” accepts it and closes the ticket. Nothing is integrated or published.",
        "delivery" if pending["delivery"]!="integration"=>"Explicit “publish” or “publie” opens the remote pull or merge request after review.",
        "delivery" if pending.b("push") && pending.b("manual")=>"Explain that approval also pushes to the remote base. After full review require “I reviewed and approve” or “J’ai relu et je valide”.",
        "delivery" if pending.b("push")=>"Show the diff, checks, SHA and target. Warn that “yes” or “oui” also pushes to the remote base.",
        "delivery" if pending.b("manual")=>"Local integration requires full review then “I reviewed and approve” or “J’ai relu et je valide”.",
        "delivery"=>"Show the diff, checks, SHA and target. “yes” or “oui” integrates this local commit.",
        "human-review"=>"Require a human review of all files. “I reviewed and approve” or “J’ai relu et je valide” records only the manual review. Delivery approval is separate.",
        "plan"=>"Show the sensitive plan. “yes” or “oui” approves this plan.",
        "question" if pending.b("attached")=>"Present the options and name each attached file so the person can open it before deciding. Pass on their reply with respond.",
        _=>"Present the options and pass on their reply with respond.",
    };
    let after = match (pending.b("merges"), pending.b("deploys")) {
        (true, true) => " Warn that it then merges the request once its checks pass, and deploys.",
        (true, false) => " Warn that it then merges the request once its checks pass.",
        (false, true) => " Warn that it then deploys.",
        _ => "",
    };
    format!("{text}{after}")
}
impl Conversation {
    /// A form answers the exact proposal it displayed. Starting the ticket
    /// already spent this turn, so only its own grant can reach this path.
    fn integrate_review(&self, t: &V, turn: &V, p: &V) -> Result<V> {
        let current = read_json(&self.announced, V::Null)?;
        check!(
            current == *p
                && current.b("localCommit")
                && decision_fresh(&current)
                && self.latest()?["nonce"] == turn["nonce"]
                && self.started(turn, t),
            409,
            "Stale review. Inspect the ticket again."
        );
        self.writable(t)?;
        self.verify(t)?;
        let approved = self.c.change(t, "approve", json!({"sha":p["sha"]}))?;
        let next = self.land(&approved)?;
        self.focus(&next, turn)?;
        let mut result = if next["state"] == "delivered" {
            info(&next).with(json!({"delivery":next["delivery"],"sha":p["sha"]}))
        } else {
            compact(&next)
        };
        let mut after = "";
        if let Some(task) = continuation::advance(&self.c, &next) {
            after = stuck(&task);
            result["next"] = task;
        }
        // This very request may ask for a push too.
        let text = if next["state"] == "delivered" && self.owed(t, turn)? {
            let push = if self.whereabouts(t)?.b("remote") {
                pushing(next.s("delivery"))
            } else {
                String::new()
            };
            format!("Approved in the terminal, integrated on this machine only. {OWED}{push}. Then give the resulting state and branch in one sentence.")
        } else {
            "Approved in the terminal. Give the resulting state and branch in one sentence.".into()
        };
        Ok(reply(result, &(text + after)))
    }
    /// Only the local base moved since this delivery passed its checks.
    pub(super) fn overtaken(&self, t: &V) -> Result<bool> {
        if t["state"] != "approval"
            || t["point"]["kind"] != "delivery"
            || t["claim"]["device"] != self.c.device()
            || self.writable(t).is_err()
            || !self
                .decision(t, &V::Null, "delivery", V::Null)?
                .b("localCommit")
        {
            return Ok(false);
        }
        self.intact(t).map_or(Ok(false), |w| git::overtaken(&w))
    }
    /// Presents a ticket as it stands now. A local delivery whose base moved is
    /// first brought up to date: that merge and its checks need no model, and
    /// approve nothing. The new commit is another decision.
    pub(super) fn show(&self, t: &V, turn: &V, open: bool, ask: Option<&mut Form>) -> Result<V> {
        self.relieve(t.s("id"))?;
        if !self.overtaken(t)? {
            return self.present(t, turn, open, ask);
        }
        let done = match Runner::new(&self.c, t, json!({"chat":true}))?.recheck() {
            Ok(done) => done,
            Err(e) => {
                let now = self.ticket(t.s("id"))?;
                // Refused before anything changed.
                if now["state"] != "paused" || self.runnable(&now).is_err() {
                    return Err(e);
                }
                let out = self.offer(&now, turn, "start", V::Null)?;
                let notice = if gates::silence(&e).is_some() {
                    "The base had advanced, and a check of this delivery gave no answer on it: that says nothing of the work. Nothing is approved or integrated. Say so in one sentence, then offer this start, which plays the checks again and waits for their answer."
                } else {
                    "The base had advanced and this delivery does not pass on it. Nothing is approved or integrated. Say what failed in one sentence, then offer this start to fix it."
                };
                return Ok(out.with(
                    json!({"failed":cut(&local_error(&e.to_string()),3000),"notice":notice}),
                ));
            }
        };
        if done["state"] == "review" && !done.has("point") {
            let review = json!({"operation":{"name":"review"}});
            return Ok(self.offer(&done, turn, "review", review)?.with(
                json!({"notice":"The base had advanced: merged, and the checks passed. The new commit needs its independent review again before it can be approved."}),
            ));
        }
        Ok(self.present(&done, turn, open, ask)?.with(
            json!({"notice":"The base had advanced: merged, checked again, new commit. No earlier yes counts for it."}),
        ))
    }
    /// What there is to say once a commit is integrated, so that nobody looks
    /// it up.
    pub(super) fn whereabouts(&self, t: &V) -> Result<V> {
        let r = self.c.recipe(t.s("project"))?;
        if r["delivery"] != "integration" || r["merge"] != "person" || intermediate(t) {
            return Ok(V::Null);
        }
        let dir = self.c.project_path(t.s("project"))?;
        let w = git::read(&self.c, t.s("id"))?;
        let remote = !git::try_git(&dir, &["remote", "get-url", "origin"])?.is_empty();
        Ok(
            json!({"base":w.s("baseRef").trim_start_matches("refs/heads/"),"remote":remote.then_some(true)})
                .compact(),
        )
    }
    pub(super) fn present(&self, t: &V, turn: &V, open: bool, ask: Option<&mut Form>) -> Result<V> {
        self.focus(t, turn)?;
        alerts::shown(&self.c, &self.folder, t, &self.session);
        let mut basic = compact(t);
        if ask.as_ref().is_some_and(|form| form.at_end()) {
            // The person has just read it, as the reply itself.
            basic.without(&["summary"]);
        }
        let point = &t["point"];
        if point.is_object() {
            basic["point"] = output::decision(point)
        }
        let manual = t["state"] == "review" && point["kind"] == "return";
        if !manual
            && !matches!(
                point.s("kind"),
                "plan" | "delivery" | "question" | "request"
            )
        {
            return Ok(basic);
        }
        let manager = self
            .projects
            .iter()
            .any(|p| p["id"] == t["project"] && p["role"] == "manager");
        if point["kind"] == "request" && !manager {
            return Ok(reply(
                basic,
                "A manager of the receiving project decides on this request.",
            ));
        }
        if point["audience"] == "manager" && !manager {
            return Ok(reply(basic,"Waiting for a product decision from a project manager. Do not start another worker."));
        }
        if point["audience"] == "holder" && !serves(t, &self.c.me()?["actor"]["account"], manager) {
            return Ok(reply(
                basic,
                "The person who holds this ticket must answer the technical question.",
            ));
        }
        let report = t["proof"] == "report";
        if !report
            && t["claim"]["device"] != self.c.device()
            && (manual || point["kind"] == "delivery")
        {
            basic["workingDevice"] = t["claim"]["label"].clone();
            return Ok(reply(basic,"The working device must inspect and deliver this commit. No transfer or delivery here."));
        }
        let kind = if manual {
            "human-review"
        } else {
            point.s("kind")
        };
        let mut p = self.decision(t, turn, kind, V::Null)?;
        let e = &t["evidence"];
        let mut evidence = V::Null;
        let mut prompt = None;
        if kind == "question" && !point["media"].list().is_empty() {
            // What the agent wants seen or heard is read here, on any device.
            let dir = jobs::dir(&self.c, t.s("id"))?.join("media");
            if let Ok(files) = self.c.media_files(t, &dir) {
                p["attached"] = json!(true);
                basic["attachments"] = json!(files);
            }
        }
        if report && kind == "delivery" && e.is_object() {
            // The text is the whole delivery: it is read here, on any device.
            p["report"] = json!(true);
            let text = e.s("report");
            let file = jobs::dir(&self.c, t.s("id"))?.join("report.md");
            std::fs::write(&file, text)?;
            evidence =
                json!({"summary":e["summary"],"assumptions":e["assumptions"],"reportFile":file});
            if units(text) > 4200 {
                p["long"] = json!(true);
                evidence["beginning"] = json!(excerpt(text, 2400))
            } else {
                evidence["report"] = json!(text)
            }
        } else if (kind == "delivery" || manual) && e.is_object() {
            let w = self.verify(t)?;
            let base = w["combinedBase"].as_str().unwrap_or(w.s("base"));
            let diff = git::git(
                git::tree(&w),
                &[
                    "diff",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-color",
                    base,
                    e.s("sha"),
                    "--",
                ],
            )?;
            let branch = w.s("target").trim_start_matches("refs/heads/");
            let binary = re!(r"(?m)^Binary files .* differ$").is_match(&diff);
            let mut facts=json!({"sha":e["sha"],"gates":e["gates"],"assumptions":e["assumptions"],"review":e["review"],"target":p["delivery"],"branch":branch}).compact();
            let large = diff.is_empty()
                || binary
                || diff.len() > 18000
                || units(
                    &basic
                        .clone()
                        .with(json!({"evidence":facts.clone().with(json!({"diff":diff}))}))
                        .to_string(),
                ) > 4900;
            // The one-line form carries its entire diff. Longer changes made
            // here need a full sheet on the desktop, or the usual chat review.
            let can_ask = !open
                && !binary
                && !diff.is_empty()
                && p.b("localCommit")
                && ask.as_ref().is_some_and(|form| form.available())
                && self.started(turn, t);
            if can_ask && !large {
                prompt = short::review(t, branch, &diff, width());
            }
            let sheet = if can_ask
                && prompt.is_none()
                && crate::notify::gui()
                && !matches!(crate::notify::mode().as_str(), "off" | "terminal")
            {
                short::sheet_prompt(t, branch, width())
            } else {
                None
            };
            if large || manual || open || sheet.is_some() {
                let url = views::sheet(&self.c, t, &diff, branch, p.s("delivery"), git::tree(&w))?;
                let opened = open && process::browser(&url);
                p["manual"] = json!(large || manual || sheet.is_some());
                prompt = sheet;
                evidence = json!({"sha":e["sha"],"target":p["delivery"],"branch":branch,"files":crate::handover::count(&e["files"].strings()),"checks":e["gates"],"localReview":url,"opened":opened,"binary":binary});
                if !large {
                    evidence.merge(
                        json!({"diff":diff,"assumptions":e["assumptions"],"review":e["review"]})
                            .compact(),
                    )
                }
            } else {
                facts["diff"] = json!(diff);
                evidence = facts
            }
        }
        if !self.announce(&p, turn)? {
            return Ok(reply(basic, CONFLICT));
        }
        if let (Some(form), Some(message)) = (ask, prompt) {
            let sheet = evidence.has("localReview");
            let label = if sheet {
                l("I reviewed and approve ", "J’ai relu et je valide ")
            } else {
                tr("Integrate commit ")
            };
            if !sheet || process::browser(evidence.s("localReview")) {
                if sheet {
                    evidence["opened"] = json!(true);
                }
                let field = format!("{label}{}", cut(e.s("sha"), 12));
                match form.ask(&message, &field) {
                    "approved" => return self.integrate_review(t, turn, &p),
                    "later" => {
                        let mut data = reply(basic, "The user left the local review pending. Summarize briefly and wait. Do not retry or integrate.");
                        if form.at_end() {
                            // The form has closed: the change stays readable under the reply.
                            data["evidence"] = evidence;
                        }
                        return Ok(data);
                    }
                    _ => {}
                }
            }
        }
        let review = match (p.b("manual"), evidence.b("opened"), evidence.b("binary")) {
            (_, _, true) => "Require inspection of the binary files in the worktree. Offer ticket(openReview=true) for the full review. ",
            (true, false, _) => "Offer ticket(openReview=true). ",
            (true, true, _) => "The full local review is open. ",
            _ => "",
        };
        let hint = if p.b("localCommit") && p.b("manual") && !evidence.b("binary") {
            format!(
                "{review}Briefly show change, review link, ticket, checks, SHA and branch. {} Wait for a new reply.",
                instruction(kind, &p)
            )
        } else {
            format!(
                "Present only this decision. {review}{} Wait for a new message before respond.",
                instruction(kind, &p)
            )
        };
        let mut data = reply(basic, &hint);
        if evidence.is_object() {
            data["evidence"] = evidence;
        }
        if kind == "request" {
            data.merge(json!({"scope":t["scope"],"source":t.s("origin").strip_prefix("request-").unwrap_or("")}))
        }
        if e.is_object() && units(&data.to_string()) > 5950 {
            let ev =
                json!({"sha":e["sha"],"localReview":data["evidence"]["localReview"],"reportFile":data["evidence"]["reportFile"]}).compact();
            return Ok(info(t).with(json!({"pointKind":kind,"evidence":ev,"reply":hint})));
        }
        Ok(data)
    }
}
