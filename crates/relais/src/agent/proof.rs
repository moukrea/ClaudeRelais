use super::*;
/// How many times a delivery follows a base that keeps moving.
const CHASES: usize = 5;
pub(super) const NOTED: &str = "A note was added: the session reads it before the delivery.";
/// The changed lines above which the work of an agent is read by another one.
const LONG: i64 = 400;
/// Whether a ticket may ask for something else since this entry: it was edited,
/// even to say once more that it is sensitive, or a plan went out to be read.
/// The store gives its latest entries, the last one first: those it leaves out
/// may hold one of them.
fn renewed(events: &[V], since: i64) -> bool {
    let asks = |e: &V| matches!(e.s("action"), "edit" | "plan");
    events.last().is_none_or(|e| e.i("rev") > since + 1)
        || events.iter().any(|e| e.i("rev") > since && asks(e))
}
/// Whether only its own change has made a ticket sensitive, and nobody was
/// asked about a plan since. The guided path wants to know that it went through
/// its first steps too, for a request that is not sensitive itself.
pub(super) fn by_change(t: &V, w: &V, r: &V, events: &[V]) -> bool {
    let guided = !by_request(t, r) && (t.has("plan") || t["route"] == "express");
    t["risk"] == "high"
        && w.has("raised")
        && (plain(t, r) || guided)
        && !renewed(events, w.i("raised"))
}
/// Whether the guided path takes work as it is, without another plan to approve.
pub(crate) fn cleared(c: &Client, t: &V, w: &V, r: &V) -> Result<bool> {
    Ok(plain(t, r)
        || t["risk"] != "high"
        || t.b("planOK")
        || by_change(t, w, r, c.get(t.s("id"))?["events"].list()))
}
impl Runner<'_> {
    /// Whether a change is too long to go without a second reading. The person
    /// follows what their conversation writes and approves it: its length alone
    /// calls nobody, unless they set a limit or let the checks approve. Such a
    /// reading costs as much as a small ticket, and Claude Code alone has none.
    fn long(&self, files: &[String]) -> Result<bool> {
        let (w, r) = (&self.w, &self.r);
        let limit = if !r["reviewLines"].is_null() {
            r.i("reviewLines")
        } else if self.t["route"] != "here" || self.unattended()? {
            LONG
        } else {
            return Ok(false);
        };
        let base = w["combinedBase"].as_str().unwrap_or(w.s("base"));
        Ok(handover::weight(tree(w), base, files, r)? > limit)
    }
    /// Whether a delivery is read by someone else before it lands. The launcher
    /// decides from the change itself, without asking a model.
    fn due(&self, files: &[String]) -> Result<bool> {
        let r = &self.r;
        Ok(match r.s("review") {
            "always" => true,
            // Without a review, the person sees it before they approve. Where
            // nobody has to, a sensitive change still needs one reader.
            "never" => git::sensitive(r, files) && self.unattended()?,
            _ => git::sensitive(r, files) || self.long(files)?,
        })
    }
    /// Takes in what landed while a session worked, before the checks: they
    /// would only have to run again on it. False when that opens a conflict,
    /// which no mark in the files always tells: the session settles it first.
    fn catch_up(&mut self) -> Result<bool> {
        if !git::conflicted(&self.w).is_empty() {
            return Ok(true);
        }
        if git::follows(&self.r) {
            // Without an answer, the delivery finds out later.
            let _ = git::fetch(source(&self.w), self.base());
        }
        if !git::overtaken(&self.w)? && or_away(self.stands(&self.w), true)? {
            return Ok(true);
        }
        let name = forge::subject(&self.w, &self.t, &self.r);
        git::record(self.c, &self.w, &self.t, &name)?;
        git::save(self.c, &self.w)?;
        or_away(self.prepared(true), ())?;
        Ok(!git::opens(&self.w))
    }
    /// Checks the work and hands it in. What came while its checks had no answer, a
    /// note or a new base, counts as if it had come before them.
    pub(super) fn submit(
        &mut self,
        summary: &str,
        assumptions: &V,
        force: bool,
        findings: &V,
        inline: bool,
    ) -> Result<()> {
        self.answered(|s| s.checked(summary, assumptions, force, findings, inline))
    }
    fn checked(
        &mut self,
        summary: &str,
        assumptions: &V,
        force: bool,
        findings: &V,
        inline: bool,
    ) -> Result<()> {
        // A session that has a note to read may change its work again.
        if self.noted() {
            return Ok(());
        }
        if self.agent && !self.catch_up()? {
            return Ok(());
        }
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
        // One that a person reads goes to them with all its checks.
        let read = force || !assumptions.list().is_empty();
        let later = !read && !inline && or_away(self.spares(), false)?;
        let (r, t) = (&self.r, &self.t);
        let last = &self.w["last"];
        let full = !intermediate(t) && !later;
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
            // Kept for a recheck, should the checks stop on their own: what was handed
            // in, who has to read it, and the review that the same work has had.
            let own = json!({"summary":summary,"assumptions":assumptions,
                "findings":findings,"request":request(t),"complete":force.then_some(false)});
            let before = &self.w["handed"];
            let read = before.has("review") && git::stands(&self.w)?;
            let read = read.then(|| {
                json!({"review":before["review"],"sha":before["sha"],"base":before["base"],
                    "at":git::handed(&self.w)})
            });
            self.w["handed"] = own.compact().with(read.unwrap_or_default());
            git::save(self.c, &self.w)?;
            let done = gates::check_work(self.c, &mut self.w, t, r, full, &self.stop);
            if done.is_err() && self.stop.stopped() {
                self.clears()
            }
            done?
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
            let page = self
                .patient(|s| s.c.list(json!({"bundle":t["bundle"]})))
                .0?;
            for prior in page["tickets"]
                .list()
                .iter()
                .filter(|p| p.i("step") < t.i("step") && p["evidence"].has("red"))
            {
                // Delivered long ago, it may have no worktree left.
                let previous = git::read(self.c, prior.s("id"))?;
                check!(
                    previous.is_object(),
                    409,
                    "Local work not found on this machine."
                );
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
        let high = self.due(&files)?
            || !plain
                && (removed
                    || git::sensitive(r, &files)
                    || individual.iter().any(|f| !in_scope(f, &t["scope"])));
        // Nobody asked for the review of this ticket: only its change calls one.
        // On the guided path, a sensitive scope has had its plan approved.
        let raised = t["risk"] != "high" || plain && t.b("byScope");
        // What only its own change has made sensitive had its plan before that:
        // the store asks for no other one, as on the plain path.
        let spared = self.spared()?;
        let body = green.with(json!({
            "inline":inline,"commands":commands,"base":w["combinedBase"].as_str().unwrap_or(w.s("base")),"summary":summary,"assumptions":assumptions,"findings":findings,
            "files":handover::names(&files),"complete":!force&&init::automatic(r),"high":high,"plain":(plain||spared).then_some(true),
            "red":w["red"]["sha"],"later":later.then_some(true),"on":w["on"]["ids"]
        }).compact());
        if self.t["risk"] == "high" && !spared && !self.planned()? {
            return Ok(());
        }
        if !self.hand_in(&body)? {
            return Ok(());
        }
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
        let plain = plain(&self.t, &self.r).then_some(true);
        let body = json!({"sha":base,"base":base,"summary":summary,"report":report,"assumptions":assumptions,"plain":plain});
        self.hand_in(&body.compact()).map(drop)
    }
    fn review(&mut self) -> Result<()> {
        let commit = sha(self.t["evidence"].s("sha"))?.to_owned();
        git::assert_clean(self.c, &self.w, &commit)?;
        let result = self.call("review", None);
        git::assert_clean(self.c, &self.w, &commit)?;
        match result {
            Ok(data) => {
                let (ok, text) = (data.b("ok"), fitted(&data["text"], 1600)?);
                let part =
                    git::sensitive_part(tree(&self.w), self.t["evidence"].s("base"), &self.r)?;
                self.set("review", json!({"sha":commit,"ok":ok,"text":text}))?;
                self.w.without(&["reviewed"]);
                if ok {
                    self.w["reviewed"] = json!({"sha":commit,"part":part,"text":text})
                }
                git::save(self.c, &self.w)
            }
            Err(e) if status(&e) == 422 => {
                self.set("pending-review",json!({"sha":commit,"text":format!("{}{}{commit}.",local_error(&e.to_string()),tr(" Full manual review required for "))}))
            }
            Err(e) => Err(e),
        }
    }
    /// The sensitive files called for the review this change had here. After a
    /// correction or a new base that leaves them as they were, it still holds:
    /// its text says which commit it read.
    fn still_reviewed(&mut self) -> Result<bool> {
        let (t, w, r) = (&self.t, &self.w, &self.r);
        let (e, before) = (&t["evidence"], &w["reviewed"]);
        if t["route"] != "here"
            || !plain(t, r)
            || r["review"] == "always"
            || before.s("part").is_empty()
            || before["part"] != git::sensitive_part(tree(w), e.s("base"), r)?
            || self.long(&git::changes(tree(w), e.s("base"))?)?
            || !by_change(t, w, r, self.details()?["events"].list())
        {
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
    /// The commit to deliver, as its checks left it.
    fn proven(&mut self) -> Result<String> {
        check!(
            self.t["state"] == "landing" && self.t.has("evidence"),
            409,
            "Missing approval or evidence"
        );
        self.ownership()?;
        let (w, t) = (&self.w, &self.t);
        let commit = sha(t["evidence"].s("sha"))?;
        let same = git::assert_recipe(self.c, w, t, &self.c.recipe(t.s("project"))?);
        if same.is_err() && !self.arrived()? {
            same?
        }
        git::assert_clean(self.c, w, commit)?;
        gates::frozen(w)?;
        check!(
            w["last"]["sha"] == commit,
            409,
            "Local evidence not found. Resume the ticket."
        );
        Ok(commit.to_owned())
    }
    fn land(&mut self) -> Result<()> {
        let done = self.lands();
        self.lane = None;
        done
    }
    /// Brings a finished commit where the project wants it. When its base moved
    /// since the checks, because another ticket or another device came first,
    /// it is brought up to date and tried again.
    fn lands(&mut self) -> Result<()> {
        let step = intermediate(&self.t);
        let own = step || self.r["delivery"] == "integration";
        // Someone who said yes to this very commit waits for no other delivery,
        // and is shown the next commit instead of having it delivered.
        let asked = self.opts.b("asked");
        // What another ticket lands waits for no turn.
        if !step && !asked && (self.gives_back()? || self.linked()?) {
            return Ok(());
        }
        if own && !step && !asked {
            self.lane = Some(self.turn()?)
        }
        let mut stages = vec![];
        for chase in 0.. {
            let sent = self.answered(|s| {
                let commit = s.proven()?;
                if s.gives_back()? || !step && !asked && s.linked()? {
                    return Ok(None);
                }
                let late = s.unfinished()?;
                s.gather()?;
                let reached = if late.is_some() {
                    None
                } else if own {
                    s.carry(&commit)?
                } else {
                    s.publish(&commit)?
                };
                Ok(Some((late, reached)))
            })?;
            let Some((late, reached)) = sent else {
                return Ok(());
            };
            if let Some(reached) = reached {
                stages = reached;
                break;
            }
            check!(
                chase < CHASES && !asked,
                409,
                "The base advanced. Resume to refresh the branch and checks."
            );
            self.refresh(late)?;
            if self.t["state"] == "review" && !self.opts.b("manual") {
                // Its session takes a place if there is one, unless the ticket is
                // done by hand. To wait here would hold up every other delivery.
                if !self.t["claim"].b("manual") {
                    let _ = jobs::seat(self.c, self.t.s("id"));
                }
                self.review()?
            }
            if self.t["state"] != "landing" {
                return Ok(());
            }
        }
        // The next delivery need not wait for this one to be deployed, nor the
        // next agent for what follows. Nothing here may undo what has landed.
        self.lane = None;
        if !step {
            let _ = jobs::leave(self.c, self.t.s("id"));
        }
        if !own {
            if self.r["merge"] != "person" {
                self.settle(Self::merge)?
            }
            return Ok(());
        }
        let commit = self.t["evidence"].s("sha").to_owned();
        if self.r["merge"] == "push" && !step {
            self.rests()?;
            stages.extend(self.answered(|s| s.deploy(&commit))?)
        }
        let delivery = self.w.s("target").trim_start_matches("refs/heads/");
        // What this does not close here, the service does.
        let _ = self.closes(delivery, &commit, &stages);
        let stages = self.recorded(stages)?;
        self.set(
            "land",
            json!({"sha":commit,"delivery":delivery,"stages":stages}).compact(),
        )
    }
    /// Puts the commit on the base of the remote, if the project says so, then
    /// on the branch of this machine: refused there, nothing has moved here.
    /// Nothing when the base moved.
    fn carry(&self, commit: &str) -> Result<Option<Vec<V>>> {
        let push = self.r["merge"] == "push" && !intermediate(&self.t);
        let mut stages = vec![];
        if push {
            let Some(merged) = self.push(commit)? else {
                return Ok(None);
            };
            stages.push(merged)
        }
        Ok(git::integrate(self.c, &self.w, commit, push)?.then_some(stages))
    }
    /// Opens the request of an approved commit, or updates the one it has. The
    /// host merges it with what landed since. Nothing when nobody has to look
    /// at it before Relais merges it: its checks then run on the latest base.
    fn publish(&mut self, commit: &str) -> Result<Option<Vec<V>>> {
        let follow = self.r["merge"] != "person";
        let merged = self.requests(|| forge::merged(&self.w, &self.t, &self.r))?;
        if merged.is_none() && self.ruled() && follow && git::overtaken(&self.w)? {
            return Ok(None);
        }
        check!(
            self.t["evidence"].has("approval"),
            409,
            "Human approval required before publication."
        );
        let request = match merged {
            Some(request) => request,
            None => {
                git::assert_base(&self.w)?;
                let mut w = self.w.clone();
                let send = || forge::publish(self.c, &mut w, &self.t, &self.r, &self.stop);
                let request = self.requests(send);
                // What was pushed is known, even if the host then failed.
                self.w = w;
                request?
            }
        };
        self.set(
            "published",
            json!({"sha":commit,"link":request["url"],"auto":follow.then_some(true)}).compact(),
        )?;
        self.frees();
        if request.b("merged") && !follow {
            self.settle(|s| s.merged(&request))?
        }
        Ok(Some(vec![]))
    }
    /// Whether the rule of the project has approved this delivery: no person has
    /// read it.
    fn ruled(&self) -> bool {
        self.t["evidence"].s("approval").starts_with("auto:")
    }
    /// Takes a delivery back to work, with the reason. It is said in the
    /// language of whoever reads the history.
    pub(super) fn reopen(&mut self, text: &str) -> Result<()> {
        let claim = &self.t["claim"];
        // The claim of a review that was left aside names nobody: this agent has it now.
        let agent = self.agent && !claim.b("manual");
        let watch = claim.b("watched") || agent && !self.c.local();
        let managed = claim.b("managed") || agent && envvar("RELAIS_MANAGED") == "1";
        let body = json!({"sha":self.t["evidence"]["sha"],"text":text,"work":true,"session":self.t["session"],
            "manual":claim["manual"],"watch":watch,"managed":managed});
        if !self.by_hand {
            jobs::reopens(self.c, self.t.s("id"))?
        }
        self.set("refresh", body.compact())
    }
    /// A note that came once the work was handed in, during its review for
    /// instance, goes to the session when nobody else reads it before the
    /// delivery. A person who approves has the thread before them.
    pub(super) fn gives_back(&mut self) -> Result<bool> {
        let by = self.t["evidence"].s("approval");
        let read = !by.is_empty() && !by.starts_with("auto:");
        // This job opens no session, and it may have waited for long. Whoever does the
        // work by hand has the thread before them too.
        let hand = self.t["claim"].b("manual");
        let owes = !self.agent && self.stays() && self.noted > 0 && !hand;
        if !self.noted() && !owes || read || self.arrived()? {
            return Ok(false);
        }
        match self.reopen(NOTED) {
            // A store of an earlier release does not know this step: the note
            // then stays in the thread.
            Err(e) if matches!(status(&e), 404 | 409) => {
                return self.ownership().map(|()| false);
            }
            done => done?,
        }
        if owes {
            // This job opens no session: the service has one go on.
            self.owing = true;
            return Err(fault(409, NOTED));
        }
        Ok(true)
    }
    /// Whether the commit to deliver is on its base already. Only what follows
    /// is left to do: a session would find nothing to change there.
    pub(super) fn arrived(&self) -> Result<bool> {
        let (t, r) = (&self.t, &self.r);
        if !intermediate(t) && r["delivery"] != "integration" {
            return Ok(self.requests(|| forge::merged(&self.w, t, r))?.is_some());
        }
        let live = git::current_base(self.c, t.s("project"), r, t)?;
        git::arrived(t, r, &self.w, &live)
    }
    /// Takes the new base into a commit that waits for its delivery, and checks
    /// the result. What needs a decision goes to a session, if this job opens
    /// any. There may be another reason than that base.
    fn refresh(&mut self, late: Option<&str>) -> Result<()> {
        let before = self.t["evidence"].clone();
        let moved = "The base advanced: it is merged here and the checks run again.";
        let text = late.unwrap_or(moved);
        if late.is_some() && git::follows(&self.r) {
            // The full check is long: it runs on what has landed by now.
            let _ = git::fetch(source(&self.w), self.base());
        }
        // The ticket loses its evidence there: its work is finished all the same.
        self.w["handed"] = before.clone().with(json!({"request":request(&self.t)}));
        git::save(self.c, &self.w)?;
        // A store of an earlier release does not know this step.
        self.reopen(text).map_err(|e| {
            if away(&e) {
                return e;
            }
            fault(
                409,
                "The base advanced. Resume to refresh the branch and checks.",
            )
        })?;
        let done = self.renew(&before);
        self.owing = done.is_err() && !self.agent;
        done
    }
    fn renew(&mut self, before: &V) -> Result<()> {
        self.prepared(self.agent)?;
        if git::opens(&self.w) {
            return Ok(());
        }
        self.confirm(before, false)
    }
    /// Checks a finished work again and hands it in, without a session. The yes
    /// a person gave to its former commit does not cover this one. A favourable
    /// review does, as long as the change reads the same.
    pub(super) fn confirm(&mut self, before: &V, ask: bool) -> Result<()> {
        let same = |c: &Self, base: &str, commit: &str| {
            git::change(tree(&c.w), base, commit).unwrap_or_else(|_| uid())
        };
        let read = before
            .has("review")
            .then(|| same(self, before.s("base"), before.s("sha")));
        let yes = before.s("approval");
        // Where the setting of this device lets a change land, one that has to be
        // read still has to.
        let ask = ask
            || init::automatic(&self.r) && before.has("complete") && !before.b("complete")
            || !yes.is_empty() && !yes.starts_with("auto:");
        let assumptions = before["assumptions"]
            .strings()
            .into_iter()
            .filter(|v| !finale(&self.t) || !re!("^R-[A-F0-9]{10} · ").is_match(v))
            .collect::<Vec<_>>();
        self.submit(
            before.s("summary"),
            &json!(assumptions),
            ask,
            &json!(before["findings"].list()),
            false,
        )?;
        let e = &self.t["evidence"];
        let now = sha(e.s("sha")).unwrap_or_default().to_owned();
        if self.t["state"] != "review" || read != Some(same(self, e.s("base"), &now)) {
            return Ok(());
        }
        // Kept once already, it says on which commit it was given.
        let (given, review) = (tr("Given on commit "), before.s("review"));
        let text = if before["sha"] == now || review.starts_with(given) {
            review.to_owned()
        } else {
            let same = tr(", whose changes are the same · ");
            format!("{given}{}{same}{review}", cut(before.s("sha"), 12))
        };
        let text = fitted(&json!(text), 1600)?;
        self.set("review", json!({"sha":now,"ok":true,"text":text}))
    }
    pub fn sync(mut self, retry: bool, reason: Option<&str>) -> Result<V> {
        let (t, r) = (&self.t, &self.r);
        check!(
            t["state"] != "paused" || t["point"]["step"] != "landing",
            409,
            "The delivery was cut short. Take it up again with go ID."
        );
        let w = git::checked(self.c, t)?;
        let same = git::assert_recipe(self.c, &w, t, r);
        check!(
            t["point"]["kind"] == "forge"
                && t.has("link")
                && t.has("evidence")
                && r["delivery"] != "integration",
            409,
            "No pending merge"
        );
        self.w = w;
        // Once merged, it only has its deployment to come. That goes by what the
        // project has now, whatever its checks went by.
        if same.is_err() && !self.landed(&self.request()?)? {
            same?
        }
        // Launched to watch it, this waits for a host that does not answer yet:
        // the service may start before the network. It takes its ticket after a
        // first look, as only a few may begin at a time.
        if !retry && self.r["merge"] != "person" && envvar("RELAIS_MANAGED") == "1" {
            let _ = self.request();
            return self.protect(false, |s| s.settle(Self::merge));
        }
        let info = self.request()?;
        if self.landed(&info)? {
            return self.protect(false, |s| s.settle(|s| s.merged(&info)));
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
            // Sent back all the same, its correction may start at once.
            let _ = jobs::unwatch(self.c, self.t.s("id"));
            return Ok(self.t);
        }
        if self.r["merge"] != "person" && !info.b("closed") {
            return self.protect(false, |s| s.settle(Self::merge));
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
        self.protect(false, |s| {
            s.w = git::checked(s.c, &s.t)?;
            s.ownership()?;
            (s.executing, s.by_hand) = (true, true);
            s.settled();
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
                git::save(s.c, &s.w)?;
                s.prepared(false)?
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
        // Asked for by the service, its checks count among the jobs of this machine.
        let seated = self.stays();
        let mut since = self.t.i("rev");
        if let Some(rev) = self.opts["since"].as_i64().filter(|_| seated) {
            // Added since the service chose them, a note is for a session.
            self.noted = unheard(&self.details()?, Some(rev));
            since = rev
        }
        let before = self.t["evidence"].clone();
        // The session had finished, and its checks did not go to their end.
        if !before.is_object() && self.t["state"] == "paused" {
            let w = git::checked(self.c, &self.t)?;
            let details = self.details()?;
            if let Some(handed) = left(&self.t, &w, &self.r, details["events"].list())? {
                return self.protect(seated, |s| {
                    jobs::checks(s.c, s.t.s("id"), since)?;
                    s.opts
                        .merge(json!({"manual":true,"recheck":true,"machine":true}));
                    s.reserve(Some(&handed))?;
                    s.confirm(&handed, false)?;
                    s.verify_or_land()
                });
            }
        }
        let pending = (self.t["state"] == "approval" && self.t["point"]["kind"] == "delivery")
            || self.t["state"] == "review";
        // Whoever stopped its delivery may take it up again too.
        let point = &self.t["point"];
        let cut = self.t["state"] == "paused" && (point["kind"] == "machine" || point.has("step"));
        check!(
            before.is_object() && (pending || cut),
            409,
            "Recheck requires a pending review or an interrupted delivery."
        );
        let w = git::read(self.c, self.t.s("id"))?;
        check!(
            cleared(self.c, &self.t, &w, &self.r)?,
            409,
            "Approve the plan before resuming with go."
        );
        self.protect(seated,|s|{
            let w=git::checked(s.c,&s.t)?;
            git::assert_clean(s.c,&w,before.s("sha"))?;
            check!(w["last"]["sha"]==before["sha"],409,"Latest local evidence not found.");
            jobs::checks(s.c,s.t.s("id"),since)?;
            if pending{s.set("refresh",json!({"sha":before["sha"],"text":tr("Refreshing the branch and checks before approval.")}))?}
            s.opts.merge(json!({"manual":true,"recheck":true,"machine":true}));
            let whole=pending.then_some(false);
            s.reserve(Some(&before.clone().with(json!({"complete":whole}).compact())))?;
            if s.t["state"]=="landing"{return s.verify_or_land()}
            s.w.without(&["last"]);git::save(s.c,&s.w)?;
            s.confirm(&before,pending)?;
            s.verify_or_land()
        })
    }
    pub fn deliver(mut self, human: Option<V>) -> Result<V> {
        // Only a review without them starts a session. A ticket done by hand
        // takes no place even then.
        let agent = human.is_none() && self.t["state"] == "review" && !self.t["claim"].b("manual");
        self.protect(agent,|s|{
            s.w=git::checked(s.c,&s.t)?;
            check!(s.t["claim"]["device"]==s.c.device(),403,"Only the claiming device can deliver");
            if let Some(h)=human{
                let commit=s.t["evidence"].s("sha").to_owned();
                check!(s.t["state"]=="review"&&!commit.is_empty()&&h["sha"]==commit,409,"Review the entire verified commit.");
                s.ownership()?;
                git::assert_clean(s.c,&s.w,&commit)?;
                git::assert_recipe(s.c,&s.w,&s.t,&s.c.recipe(s.t.s("project"))?)?;
                gates::frozen(&s.w)?;
                // Until the store has what this person said, the ticket still
                // waits for them.
                s.set("review",json!({"sha":commit,"ok":h.b("ok"),"text":format!("{}{}",tr("Manual review · "),field(&h["text"],1500,1)?)}))?;
                s.executing=true;
                if s.t["state"]=="landing"{s.land()?}
                return Ok(())
            }
            if s.t["state"]=="review"{
                check!(s.t["point"]["kind"]!="return",409,"Manual review required. Use review ID --manual --commit SHA --summary text.");
                terminals::support()?;
            }
            check!(matches!(s.t.s("state"),"landing"|"review"),409,"Awaiting delivery approval");
            if s.t["state"]=="landing"{s.founded()?}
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
    fn a_ticket_asks_for_something_else_once_edited_or_planned() {
        // Called sensitive once more, it leaves no other trace.
        let detail = crate::store::lifecycle::MOVED;
        let entry = |rev: i64, action: &str| json!({"rev":rev,"action":action,"detail":detail});
        for asked in ["edit", "plan"] {
            let events = [entry(9, "submit"), entry(8, asked), entry(7, "submit")];
            assert!(renewed(&events, 7) && !renewed(&events, 8));
        }
        assert!(!renewed(&[entry(8, "note"), entry(7, "submit")], 7));
        // The store left out what came before.
        let latest = [entry(9, "submit"), entry(8, "start")];
        assert!(renewed(&latest, 6) && !renewed(&latest, 7));
        assert!(renewed(&[], 6));
    }
}
