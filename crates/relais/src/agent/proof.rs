use super::*;
/// The changed lines above which the work of an agent is read by another one.
const LONG: i64 = 400;
/// Whether a change is too long to go without a second reading. The person
/// follows what their conversation writes and approves it: its length alone
/// calls nobody, unless they set a limit or let the checks approve. Such a
/// reading costs as much as a small ticket, and Claude Code alone has none.
fn long(c: &Client, t: &V, w: &V, r: &V, files: &[String]) -> Result<bool> {
    let limit = if !r["reviewLines"].is_null() {
        r.i("reviewLines")
    } else if t["route"] != "here" || init::unattended(c, t.s("project"), r)? {
        LONG
    } else {
        return Ok(false);
    };
    let base = w["combinedBase"].as_str().unwrap_or(w.s("base"));
    Ok(handover::weight(tree(w), base, files, r)? > limit)
}
/// Whether a delivery is read by someone else before it lands. The launcher
/// decides from the change itself, without asking a model.
fn due(c: &Client, t: &V, w: &V, r: &V, files: &[String]) -> Result<bool> {
    Ok(match r.s("review") {
        "always" => true,
        // Without a review, the person sees it before they approve. Where
        // nobody has to, a sensitive change still needs one reader.
        "never" => git::sensitive(r, files) && init::unattended(c, t.s("project"), r)?,
        _ => git::sensitive(r, files) || long(c, t, w, r, files)?,
    })
}
/// Whether a ticket may have been edited since this entry. The store gives its
/// latest entries, the last one first: those it leaves out may hold an edit.
fn edited(events: &[V], since: i64) -> bool {
    events.last().is_none_or(|e| e.i("rev") > since + 1)
        || events
            .iter()
            .any(|e| e["action"] == "edit" && e.i("rev") > since)
}
impl Runner<'_> {
    pub(super) fn submit(
        &mut self,
        summary: &str,
        assumptions: &V,
        force: bool,
        findings: &V,
        inline: bool,
    ) -> Result<()> {
        git::assert_recipe(
            self.c,
            &self.w,
            &self.t,
            &self.c.recipe(self.t.s("project"))?,
        )?;
        // Another name for the commit leaves it as it is.
        if self.t["route"] == "here" && self.w["summary"] != summary {
            self.w["summary"] = json!(summary);
            git::save(self.c, &self.w)?
        }
        let left = git::conflicted(&self.w);
        check!(
            left.is_empty(),
            409,
            format!(
                "{} · {}{}",
                tr("Failed check"),
                tr("Conflict markers left in "),
                left.join(", ")
            )
        );
        let (r, t) = (&self.r, &self.t);
        let last = &self.w["last"];
        let full = !intermediate(t);
        let all = last.is_object()
            && !git::dirty(tree(&self.w))?
            && git::at(tree(&self.w), "HEAD")? == last.s("sha")
            && (!joint(t) || self.w["peers"] == last["peers"])
            && (r.s("check").is_empty()
                || (gates::targeted(r.s("check")) && !last["gates"].list().is_empty())
                || last["gates"].strings().contains(&"check")
                || r["check"] == r["regression"])
            && ((!full && t["proof"] != "regression")
                || r.s("regression").is_empty()
                || last["gates"].strings().contains(&"regression"));
        let green = if all {
            last.clone()
        } else {
            // Kept for a recheck, should the checks stop on their own.
            self.w["handed"] =
                json!({"summary":summary,"assumptions":assumptions,"findings":findings});
            git::save(self.c, &self.w)?;
            gates::check_work(self.c, &mut self.w, t, r, full, &self.stop)?
        };
        let w = &self.w;
        git::assert_clean(self.c, w, green.s("sha"))?;
        gates::frozen(w)?;
        let individual = git::changes(tree(w), w.s("base"))?;
        let tests = individual
            .iter()
            .filter(|f| git::is_test(f, r))
            .map(String::as_str)
            .collect::<Vec<_>>();
        check!(
            !t.b("keepTests") || tests.is_empty(),
            409,
            "Tests had to remain unchanged. Delivery blocked."
        );
        let removed = if tests.is_empty() {
            false
        } else {
            let mut args = vec![
                "diff",
                "--no-renames",
                "--numstat",
                "-z",
                w.s("base"),
                "HEAD",
                "--",
            ];
            args.extend(tests);
            git::git(tree(w), &args)?
                .split('\0')
                .any(|line| !line.is_empty() && line.split('\t').nth(1) != Some("0"))
        };
        let files = if w.has("combinedBase") {
            git::changes(tree(w), w.s("combinedBase"))?
        } else {
            individual.clone()
        };
        if t.has("bundle") && t.i("step") > 1 {
            let page = self.c.list(json!({"bundle":t["bundle"]}))?;
            for prior in page["tickets"]
                .list()
                .iter()
                .filter(|p| p.i("step") < t.i("step") && p["evidence"].has("red"))
            {
                let previous = git::checked(self.c, prior)?;
                let red = &previous["red"];
                check!(
                    red["sha"] == prior["evidence"]["red"]
                        && gates::thawed(tree(w), red, None)?.is_empty(),
                    409,
                    "A frozen test from an earlier step changed"
                );
            }
        }
        let commands = green["gates"]
            .strings()
            .into_iter()
            .map(|name| {
                r.s(if name == "regression" {
                    "regression"
                } else {
                    "check"
                })
            })
            .filter(|cmd| reportable(cmd))
            .collect::<Vec<_>>();
        let plain = plain(t, r);
        let high = due(self.c, t, w, r, &files)?
            || !plain
                && (removed
                    || git::sensitive(r, &files)
                    || individual.iter().any(|f| !in_scope(f, &t["scope"])));
        // Nobody asked for the review of this ticket: only its change calls one.
        let raised = t["risk"] != "high" || t.b("byScope");
        self.set("submit",green.with(json!({
            "inline":inline,"commands":commands,"base":w["combinedBase"].as_str().unwrap_or(w.s("base")),"summary":summary,"assumptions":assumptions,"findings":findings,
            "files":files,"complete":!force&&init::automatic(r),"high":high,"plain":plain.then_some(true),
            "red":w["red"]["sha"]
        }).compact()))?;
        self.w.without(&["handed", "conflicts"]);
        if raised {
            self.w["raised"] = self.t["rev"].clone();
            self.w.without(&["reviewed"])
        }
        git::save(self.c, &self.w)
    }
    /// The result of a ticket that asks for a text. The folder must be as the
    /// ticket found it: a change belongs to a ticket with checks.
    pub(super) fn report(&mut self, summary: &str, report: &str, assumptions: &V) -> Result<()> {
        let dir = tree(&self.w);
        let base = self.w.s("base").to_owned();
        check!(
            !git::dirty(dir)? && git::at(dir, "HEAD")? == base,
            409,
            "A report ticket changes no file. Open a ticket with checks for these changes."
        );
        check!(
            !report.is_empty(),
            422,
            "The session ended without its report."
        );
        self.set(
            "submit",
            json!({"sha":base,"base":base,"summary":summary,"report":report,"assumptions":assumptions,
                "plain":plain(&self.t,&self.r).then_some(true)})
            .compact(),
        )
    }
    fn review(&mut self) -> Result<()> {
        let commit = sha(self.t["evidence"].s("sha"))?.to_owned();
        git::assert_clean(self.c, &self.w, &commit)?;
        let result = self.call("review", None);
        git::assert_clean(self.c, &self.w, &commit)?;
        match result{
            Ok(data)=>{
                let (ok, text) = (data.b("ok"), fitted(&data["text"], 1600)?);
                let part = git::sensitive_part(tree(&self.w), self.t["evidence"].s("base"), &self.r)?;
                self.set("review", json!({"sha":commit,"ok":ok,"text":text}))?;
                self.w.without(&["reviewed"]);
                if ok {
                    self.w["reviewed"] = json!({"sha":commit,"part":part,"text":text})
                }
                git::save(self.c, &self.w)
            }
            Err(e) if status(&e)==422=>self.set("pending-review",json!({"sha":commit,"text":format!("{}{}{commit}.",local_error(&e.to_string()),tr(" Full manual review required for "))})),
            Err(e)=>Err(e)
        }
    }
    /// The sensitive files called for the review this change had here. After a
    /// correction or a new base that leaves them as they were, it still holds:
    /// its text says which commit it read.
    fn still_reviewed(&mut self) -> Result<bool> {
        let (t, w, r) = (&self.t, &self.w, &self.r);
        let (e, before) = (&t["evidence"], &w["reviewed"]);
        if t["route"] != "here"
            || !e.b("plain")
            || r["review"] == "always"
            || !w.has("raised")
            || before.s("part").is_empty()
            || before["part"] != git::sensitive_part(tree(w), e.s("base"), r)?
            || long(self.c, t, w, r, &strings(&e["files"]))?
        {
            return Ok(false);
        }
        // Edited since, the ticket may ask for a review, or for something else.
        if edited(self.c.get(t.s("id"))?["events"].list(), w.i("raised")) {
            return Ok(false);
        }
        let text = format!(
            "{}{}{}{}",
            tr("Given on commit "),
            cut(before.s("sha"), 12),
            tr(", whose sensitive files are the same · "),
            before.s("text")
        );
        let text = fitted(&json!(text), 1600)?;
        self.set("review", json!({"sha":e["sha"],"ok":true,"text":text}))?;
        Ok(true)
    }
    fn land(&mut self) -> Result<()> {
        let (w, t, r) = (&self.w, &self.t, &self.r);
        check!(
            t["state"] == "landing" && t.has("evidence"),
            409,
            "Missing approval or evidence"
        );
        let commit = sha(t["evidence"].s("sha"))?;
        self.ownership()?;
        git::assert_recipe(self.c, w, t, &self.c.recipe(t.s("project"))?)?;
        git::assert_clean(self.c, w, commit)?;
        gates::frozen(w)?;
        check!(
            w["last"]["sha"] == commit,
            409,
            "Local evidence not found. Resume the ticket."
        );
        if intermediate(t) || r["delivery"] == "integration" {
            git::integrate(self.c, w, commit)?;
            let commit = commit.to_owned();
            let stages = self.ship(&commit)?;
            self.set(
                "land",
                json!({"sha":commit,"delivery":self.w.s("target").trim_start_matches("refs/heads/"),"stages":stages}).compact(),
            )
        } else {
            git::assert_base(w)?;
            check!(
                t["evidence"].has("approval"),
                409,
                "Human approval required before publication."
            );
            let (link, delivery) = forge::publish(w, t, r)?;
            let commit = commit.to_owned();
            self.w["delivery"] = delivery;
            git::save(self.c, &self.w)?;
            let follow = self.r["merge"] != "person";
            self.set(
                "published",
                json!({"sha":commit,"link":link,"auto":follow.then_some(true)}).compact(),
            )?;
            if follow {
                self.settle(Self::merge)?
            }
            Ok(())
        }
    }
    pub fn sync(mut self, retry: bool, reason: Option<&str>) -> Result<V> {
        let (t, r) = (&self.t, &self.r);
        let w = git::checked(self.c, t)?;
        git::assert_recipe(self.c, &w, t, r)?;
        check!(
            t["point"]["kind"] == "forge"
                && t.has("link")
                && t.has("evidence")
                && r["delivery"] != "integration",
            409,
            "No pending merge"
        );
        self.w = w;
        let info = self.request()?;
        if info.b("merged") {
            return self.protect(|s| s.settle(|s| s.merged(&info)));
        }
        if retry {
            let failed = info["pipeline"]
                .strings()
                .into_iter()
                .chain(std::iter::once(info.s("pipeline")))
                .any(|s| {
                    matches!(
                        s.to_lowercase().as_str(),
                        "failure" | "failed" | "timed_out" | "error" | "action_required"
                    )
                });
            check!(
                !info.b("closed") && (failed || reason.is_some_and(|s| !s.trim().is_empty())),
                409,
                "A failing pipeline or a correction request with --reason is required."
            );
            let text=validate(reason.unwrap_or(tr("Pipeline failed. Read the Git host logs and describe the correction before resuming.")),1400,1)?;
            let text = text.to_owned();
            self.corrected(&text)?;
            return Ok(self.t);
        }
        if self.r["merge"] != "person" && !info.b("closed") {
            return self.protect(|s| s.settle(Self::merge));
        }
        Ok(json!({"state":if info.b("closed"){"closed"}else{"open"},"pipeline":info["pipeline"],"link":info["url"]}).compact())
    }
    pub(super) fn verify_or_land(&mut self) -> Result<()> {
        if self.t["state"] == "review" && !self.still_reviewed()? && !self.opts.b("manual") {
            self.review()?
        }
        if self.t["state"] == "landing" {
            self.land()?
        }
        Ok(())
    }
    pub fn finish(
        mut self,
        summary: &str,
        assumptions: &V,
        findings: &V,
        report: &str,
    ) -> Result<V> {
        self.protect(|s| {
            s.w = git::checked(s.c, &s.t)?;
            s.ownership()?;
            s.executing = true;
            // A report ticket has no check to run: its result is the text,
            // already checked for its length by the command.
            if s.t["proof"] == "report" {
                return s.report(summary, report, assumptions);
            }
            // Another delivery may have landed meanwhile. Checked at once on
            // the base it goes to, this one has no refresh to wait for.
            if s.r["delivery"] == "integration" && s.r["merge"] == "person" && git::overtaken(&s.w)?
            {
                git::record(s.c, &s.w, &s.t, &forge::subject(&s.w, &s.t, &s.r))?;
                s.w = git::prepare(s.c, &s.t, &s.r, false)?;
            }
            s.submit(
                summary,
                assumptions,
                false,
                &json!(array(findings, 5, 400)?),
                false,
            )?;
            s.verify_or_land()
        })
    }
    pub fn recheck(mut self) -> Result<V> {
        let before = self.t["evidence"].clone();
        // The session had finished, and its checks did not go to their end.
        if !before.is_object() && self.t["state"] == "paused" {
            let w = git::checked(self.c, &self.t)?;
            let handed = w["handed"].clone();
            if handed.is_object()
                && !git::dirty(tree(&w))?
                && git::at(tree(&w), "HEAD")? == handed.s("sha")
            {
                return self.protect(|s| {
                    s.opts
                        .merge(json!({"manual":true,"recheck":true,"machine":true}));
                    s.reserve()?;
                    s.submit(
                        handed.s("summary"),
                        &handed["assumptions"],
                        false,
                        &handed["findings"],
                        false,
                    )?;
                    s.verify_or_land()
                });
            }
        }
        let pending = (self.t["state"] == "approval" && self.t["point"]["kind"] == "delivery")
            || self.t["state"] == "review";
        check!(
            before.is_object()
                && (pending || self.t["state"] == "paused" && self.t["point"]["kind"] == "machine"),
            409,
            "Recheck requires a pending review or an interrupted delivery."
        );
        check!(
            plain(&self.t, &self.r) || self.t["risk"] != "high" || self.t.b("planOK"),
            409,
            "Approve the plan before resuming with go."
        );
        self.protect(|s|{
            let w=git::checked(s.c,&s.t)?;
            git::assert_clean(s.c,&w,before.s("sha"))?;
            check!(w["last"]["sha"]==before["sha"],409,"Latest local evidence not found.");
            if pending{s.set("refresh",json!({"sha":before["sha"],"text":tr("Refreshing the branch and checks before approval.")}))?}
            s.opts.merge(json!({"manual":true,"recheck":true,"machine":true}));
            s.reserve()?;
            if s.t["state"]=="landing"{return s.verify_or_land()}
            s.w.without(&["last"]);git::save(s.c,&s.w)?;
            let assumptions=before["assumptions"].strings().into_iter().filter(|v|!finale(&s.t)||!re!("^R-[A-F0-9]{10} · ").is_match(v)).collect::<Vec<_>>();
            s.submit(before.s("summary"),&json!(assumptions),pending||before.has("approval")||!before.b("complete"),&json!([]),false)?;
            s.verify_or_land()
        })
    }
    pub fn deliver(mut self, human: Option<V>) -> Result<V> {
        self.protect(|s|{
            s.w=git::checked(s.c,&s.t)?;
            check!(s.t["claim"]["device"]==s.c.device(),403,"Only the claiming device can deliver");
            if let Some(h)=human{
                let commit=s.t["evidence"].s("sha");
                check!(s.t["state"]=="review"&&!commit.is_empty()&&h["sha"]==commit,409,"Review the entire verified commit.");
                s.ownership()?;
                git::assert_clean(s.c,&s.w,commit)?;
                git::assert_recipe(s.c,&s.w,&s.t,&s.c.recipe(s.t.s("project"))?)?;
                gates::frozen(&s.w)?;
                s.executing=true;
                s.set("review",json!({"sha":commit,"ok":h.b("ok"),"text":format!("{}{}",tr("Manual review · "),field(&h["text"],1500,1)?)}))?;
                if s.t["state"]=="landing"{s.land()?}
                return Ok(())
            }
            if s.t["state"]=="review"{
                check!(s.t["point"]["kind"]!="return",409,"Manual review required. Use review ID --manual --commit SHA --summary text.");
                terminals::support()?;
            }
            check!(matches!(s.t.s("state"),"landing"|"review"),409,"Awaiting delivery approval");
            s.executing=true;
            *s.lease.lock().unwrap()=s.t.clone();
            s.verify_or_land()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn an_edit_out_of_sight_counts_as_one() {
        let entry = |rev: i64, action: &str| json!({"rev":rev,"action":action});
        let events = [entry(9, "submit"), entry(8, "edit"), entry(7, "submit")];
        assert!(edited(&events, 7) && !edited(&events, 8));
        // The store left out what came before.
        let latest = [entry(9, "submit"), entry(8, "start")];
        assert!(edited(&latest, 6) && !edited(&latest, 7));
        assert!(edited(&[], 6));
    }
}
