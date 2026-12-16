use super::*;
use crate::{commands::output, process};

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
fn instruction(kind: &str, pending: &V) -> &'static str {
    match kind{
        "request"=>"Present the requested scope. Explicit yes accepts the draft, no declines it. Neither answer starts work.",
        "delivery" if pending.b("long")=>"The report is longer than this message. Give its summary, show the beginning as such, and name the file and the dashboard ticket where it reads in full. “yes” or “oui” accepts it and closes the ticket.",
        "delivery" if pending.b("report")=>"Show the report in full, as written. “yes” or “oui” accepts it and closes the ticket. Nothing is integrated or published.",
        "delivery" if pending["delivery"]!="integration"=>"Explicit “publish” or “publie” opens the remote pull or merge request after review.",
        "delivery" if pending.b("manual")=>"After the complete local review, require “I reviewed and approve” or “J’ai relu et je valide” to integrate this commit.",
        "delivery"=>"Show the diff, checks, SHA and target. “yes” or “oui” integrates this local commit.",
        "human-review"=>"Require a human review of all files. “I reviewed and approve” or “J’ai relu et je valide” records only the manual review. Delivery approval is separate.",
        "plan"=>"Show the sensitive plan. “yes” or “oui” approves this plan.",
        "question" if pending.b("attached")=>"Present the options and name each attached file so the person can open it before deciding. Forward the verbatim reply or option number.",
        _=>"Present the options and forward the verbatim reply or option number.",
    }
}
impl Conversation {
    pub(super) fn present(&self, t: &V, turn: &V, open: bool, ask: Option<&mut Form>) -> Result<V> {
        self.focus(t, turn)?;
        alerts::shown(&self.c, &self.folder, t, &self.session);
        let mut basic = compact(t);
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
        if point["audience"] == "holder"
            && t["claim"]["account"] != self.c.me()?["actor"]["account"]
        {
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
            if !open && !large && kind == "delivery" && p["delivery"] == "integration" {
                if let (Some(form), Some(message)) = (ask, short::review(t, branch, &diff, width()))
                {
                    if !self.announce(&p, turn)? {
                        return Ok(reply(basic, CONFLICT));
                    }
                    match form.ask(&message,&format!("{}{}",tr("Integrate commit "),cut(e.s("sha"),12))){
                        "approved"=>{
                            let current=read_json(&self.announced,V::Null)?;
                            check!(current["id"]==t["id"]&&current["rev"]==t["rev"]&&current["turn"]==turn["nonce"]&&current["sha"]==e["sha"]&&current["kind"]=="delivery"&&current["delivery"]=="integration"&&
                                !current.b("manual")&&fresh(turn.i("at"))&&self.latest()?["nonce"]==turn["nonce"]&&self.c.recipe(t.s("project"))?["delivery"]=="integration",409,"Stale review. Inspect the ticket again.");
                            self.verify(t)?;
                            let approved=self.c.change(t,"approve",json!({"sha":e["sha"]}))?;
                            let next=Runner::new(&self.c,&approved,json!({}))?.deliver(None)?;
                            return Ok(reply(compact(&next),"The user approved this exact diff and commit in the terminal. Report the resulting state and branch. No second confirmation."))
                        }
                        "later"=>return Ok(reply(basic,"The user left the local review pending. Summarize briefly and wait. Do not retry or integrate.")),
                        _=>{}
                    }
                }
            }
            if large || manual || open {
                let url = views::sheet(&self.c, t, &diff, branch, p.s("delivery"), git::tree(&w))?;
                let opened = open && process::browser(&url);
                p["manual"] = json!(large || manual);
                evidence = json!({"sha":e["sha"],"target":p["delivery"],"branch":branch,"files":e["files"].list().len(),"checks":e["gates"],"localReview":url,"opened":opened,"binary":binary});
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
        let review = if p.b("manual") {
            "Offer to open the full local review with ticket(openReview=true). Require inspection of binary files in the worktree. "
        } else {
            ""
        };
        let hint = format!(
            "Present only this decision. {review}{} Wait for a new message before respond.",
            instruction(kind, &p)
        );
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
