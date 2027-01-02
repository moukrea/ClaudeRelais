//! What follows an approved delivery when the project asks for it: the merge
//! into its base, then its deployment. Off by default. No model is involved.
use super::*;
use crate::forge::{pace, rest, unreached, unsigned};

/// How long a merge request is watched before it is left to a person.
fn watch() -> Duration {
    let most = envvar("RELAIS_TEST_WATCH_MS").parse();
    Duration::from_millis(most.unwrap_or(2 * 3600 * 1000))
}
/// The time a host may take before it reports the first check.
const LATE: Duration = Duration::from_secs(90);

/// What a person reads of a request that waits for them.
fn stuck(e: &anyhow::Error) -> Result<V> {
    let text = fitted(&json!(local_error(&e.to_string())), 1600)?;
    Ok(json!({"text":text,"stuck":true}))
}
impl Runner<'_> {
    /// A finished work does not stop because its host is away for a moment.
    pub(super) fn insist<T>(&self, mut ask: impl FnMut() -> Result<T>) -> Result<T> {
        let timer = Instant::now();
        for wait in [2, 10, 30, 60] {
            let answer = ask();
            let away = |e: &anyhow::Error| unreached(&e.to_string());
            if !answer.as_ref().is_err_and(away) || timer.elapsed() > pace() * 20 {
                return answer;
            }
            rest(&self.stop, pace() * wait / 15)?
        }
        ask()
    }
    /// The same for a request, unless someone waits for this command: they are
    /// told at once.
    pub(super) fn requests<T>(&self, mut ask: impl FnMut() -> Result<T>) -> Result<T> {
        if envvar("RELAIS_MANAGED") == "1" {
            self.insist(ask)
        } else {
            ask()
        }
    }
    /// Whether the host lets a cut delivery go on, asked before anything changes:
    /// it may show the base to anyone, and want a sign-in for the rest. What it
    /// refuses is left for the delivery to say.
    pub(super) fn welcome(&self, w: &V) -> Result<()> {
        let (t, r) = (&self.t, &self.r);
        let request = r["delivery"] != "integration";
        // The command of a project has its own way in.
        let pushes = request || r["merge"] == "push" && r.s("mergeCommand").is_empty();
        let ask = || -> Result<()> {
            if request {
                forge::known(w, r)?;
            }
            if pushes {
                let target = format!("{}:refs/heads/{}", t["evidence"].s("sha"), w.s("branch"));
                let args = ["push", "--dry-run", "--quiet", "origin", &target];
                git::git(source(w), &args)?;
            }
            Ok(())
        };
        ask().or_else(|e| {
            if forge::kept(&e.to_string()) {
                Err(e)
            } else {
                Ok(())
            }
        })
    }
    /// Push a finished commit to the base of the project, forward only. Says
    /// how the base has it, or nothing when the base moved since the checks.
    pub(super) fn push(&self, commit: &str) -> Result<Option<V>> {
        let dir = source(&self.w);
        let base = self.base();
        let look = || {
            git::fetch(dir, base)?;
            git::rev(dir, &format!("refs/remotes/origin/{base}"))
        };
        let far = self.insist(look)?;
        // Another delivery may already have carried this one along.
        let mut carried = git::carried(dir, commit, &far)?;
        if !carried {
            if !far.is_empty() && !git::ancestor(dir, &far, commit)? {
                return Ok(None);
            }
            let target = format!("{commit}:refs/heads/{base}");
            let sent = self.own_merge(commit).and_then(|own| {
                if !own {
                    self.insist(|| git::git(dir, &["push", "--quiet", "origin", &target]))?;
                }
                Ok(())
            });
            let now = match self.insist(look) {
                Ok(now) => now,
                // What the command of the project said comes first: it does not
                // run again by itself.
                Err(e) => return sent.and(Err(e)),
            };
            carried = git::carried(dir, commit, &now)?;
            if !carried && now != far && sent.is_err() {
                // Someone else was faster.
                return Ok(None);
            }
            if !carried {
                sent?
            }
        }
        check!(carried, 409, "Merged commit not found on the base");
        self.brings(commit).map(Some)
    }
    /// The commit by which the base of the remote has the work of this one.
    pub(super) fn brings(&self, commit: &str) -> Result<V> {
        let tip = self.tip()?;
        let merged = if git::ancestor(source(&self.w), commit, &tip)? {
            commit
        } else {
            &tip
        };
        Ok(json!({"stage":"merged","reference":cut(merged, 12)}))
    }
    /// The merge of the project itself, when it has its own command.
    fn own_merge(&self, commit: &str) -> Result<bool> {
        let command = self.r.s("mergeCommand");
        if !command.is_empty() {
            let step = ("merge", command);
            gates::outside(self.c, &self.w, &self.r, &self.t, step, commit, &self.stop)?
        }
        Ok(!command.is_empty())
    }
    fn tip(&self) -> Result<String> {
        git::at(
            source(&self.w),
            &format!("refs/remotes/origin/{}", self.base()),
        )
    }
    pub(super) fn base(&self) -> &str {
        self.w.s("baseRef").trim_start_matches("refs/heads/")
    }
    /// Its turn to deliver for the project on this device. Each commit is then
    /// checked on what the one before has left, instead of all of them on a
    /// base that the first one moves.
    pub(super) fn turn(&self) -> Result<rusqlite::Connection> {
        self.alone_in(&self.c.root.join("land"))
    }
    /// Waits for the other tickets of the project that are at this step here.
    fn alone_in(&self, folder: &Path) -> Result<rusqlite::Connection> {
        private_dir(folder)?;
        let file = folder.join(format!("{}.sqlite", self.t.s("project")));
        let lease = rusqlite::Connection::open(file)?;
        lease.busy_timeout(Duration::from_millis(500))?;
        loop {
            match lease.execute_batch("BEGIN IMMEDIATE") {
                Ok(()) => return Ok(lease),
                Err(e) if e.sqlite_error_code() == Some(rusqlite::ErrorCode::DatabaseBusy) => {
                    check!(!self.stop.stopped(), 409, "Job interrupted")
                }
                Err(e) => return Err(e.into()),
            }
        }
    }
    /// Only a manager says that a commit is released, or a project that lets
    /// its checks approve. The steps run all the same.
    pub(super) fn recorded(&self, stages: Vec<V>) -> Result<V> {
        let me = self.me()?;
        let may = me["projects"].list().iter().any(|p| {
            p["id"] == self.t["project"] && (p["role"] == "manager" || p["approval"] == "checks")
        });
        Ok(if may && !stages.is_empty() {
            json!(stages)
        } else {
            V::Null
        })
    }
    /// The longest that its deployment can take, in seconds: after the one that
    /// runs, its own.
    pub(super) fn patience(&self) -> i64 {
        let one = gates::patience(&self.r, "prepare") + gates::patience(&self.r, "deploy");
        one * 2 + 300
    }
    /// Whether the store knows of this deployment, for long enough.
    fn told(&self) -> bool {
        let point = &self.t["point"];
        let left = (point.i("until") - now()) / 1000;
        point["text"] == forge::DEPLOYS && left > self.patience() / 2
    }
    /// Says that nothing of what has landed is left to do but its deployment:
    /// the next ticket of the project takes its place and its files. Without the
    /// store, or with one of an earlier release, it keeps them until the end.
    pub(super) fn rests(&mut self) -> Result<()> {
        if self.r.s("deploy").is_empty() || self.told() {
            return Ok(());
        }
        let sha = &self.t["evidence"]["sha"];
        let body = json!({"sha":sha,"text":forge::DEPLOYS,"lasts":self.patience()});
        match self.set("rest", body) {
            Err(e) if !away(&e) && status(&e) != 404 => return Err(e),
            _ => self.frees(),
        }
        Ok(())
    }
    /// Deploy the base as the remote has it: never an older state than the
    /// one already there. One deployment at a time for a project.
    pub(super) fn deploy(&self, commit: &str) -> Result<Option<V>> {
        let command = self.r.s("deploy");
        if command.is_empty() {
            return Ok(None);
        }
        let project = self.t.s("project");
        jobs::paid(self.c, self.t.s("id"))?;
        let folder = self.c.root.join("deploy");
        let _turn = self.alone_in(&folder)?;
        let dir = source(&self.w);
        self.insist(|| git::fetch(dir, self.base()))?;
        let tip = self.tip()?;
        check!(
            git::carried(dir, commit, &tip)?,
            409,
            "Merged commit not found on the base"
        );
        let file = folder.join(format!("{project}.json"));
        // The one before may have brought this commit along. What has landed
        // since then has its own deployment.
        let last = read_json(&file, V::Null)?.s("sha").to_owned();
        let there = !last.is_empty() && git::carried(dir, commit, &last).unwrap_or(false);
        if !there {
            let step = ("deploy", command);
            gates::outside(self.c, &self.w, &self.r, &self.t, step, &tip, &self.stop)?;
            write_json(&file, &json!({"sha":tip,"at":now(),"ticket":self.t["id"]}))?
        }
        let done = if there { last } else { tip };
        Ok(Some(json!({"stage":"deployed","reference":cut(&done, 12)})))
    }
    /// The request as the host has it, checked against what was published.
    pub(super) fn request(&self) -> Result<V> {
        let info = forge::known(&self.w, &self.r)?.unwrap_or_default();
        // The request carries the delivery commit, which holds the verified
        // tree under the project's own commit conventions.
        let published = if self.w["delivery"].has("sha") {
            &self.w["delivery"]["sha"]
        } else {
            &self.t["evidence"]["sha"]
        };
        check!(
            info["url"] == self.t["link"]
                && info["sha"] == *published
                && format!("refs/heads/{}", info.s("base")) == self.w.s("baseRef"),
            409,
            "Merge request changed or unavailable. Review again."
        );
        Ok(info)
    }
    /// A merged request closes the ticket, once its deployment has passed.
    pub(super) fn merged(&mut self, info: &V) -> Result<()> {
        let commit = info["mergeCommit"]
            .as_str()
            .filter(|s| !s.is_empty())
            .unwrap_or(info.s("sha"))
            .to_owned();
        if !self.r.s("deploy").is_empty() {
            jobs::paid(self.c, self.t.s("id"))?;
            self.reached()?;
            self.deploys()?;
            self.frees()
        }
        let stages = self.answered(|s| s.deploy(&commit))?;
        let stages = stages.into_iter().collect::<Vec<_>>();
        // What this does not close here, the service does.
        let _ = self.closes(self.t.s("link"), &commit, &stages);
        let stages = self.recorded(stages)?;
        self.set(
            "merged",
            json!({"sha":self.t["evidence"]["sha"],"link":self.t["link"],"delivery":self.t["link"],"stages":stages}).compact(),
        )
    }
    /// Nobody has anything to do with a request while its project is deployed,
    /// and that may outlast the time it was to be watched for. The store is told
    /// of the longest it can take: after the deployment that runs, its own.
    fn deploys(&mut self) -> Result<()> {
        if self.told() {
            return Ok(());
        }
        let left = (self.t["point"].i("until") - now()) / 1000;
        let lasts = left.max(self.patience());
        let note = json!({"text":forge::DEPLOYS,"lasts":lasts});
        loop {
            // Whoever stops it has the last word: the ticket says so, and the
            // deployment waits for them.
            check!(!self.stop.stopped(), 409, "Job interrupted");
            match self.offer("note", &note) {
                Ok(false) => {}
                Err(e) if !away(&e) => return Err(e),
                _ => return Ok(()),
            }
        }
    }
    /// Its host may be there for a request, and not for Git. Until it is, this
    /// job only waits for it, and the ticket is read again after that.
    fn reached(&mut self) -> Result<()> {
        let look = |s: &mut Self| s.insist(|| git::fetch(source(&s.w), s.base()));
        let first = look(self);
        if self.heard(first)?.is_some() {
            return Ok(());
        }
        let (c, id) = (self.c, self.t.s("id").to_owned());
        jobs::idle(c, &id, true)?;
        self.surely(look)?;
        jobs::idle(c, &id, false)?;
        let awaited = self.surely(Self::awaited)?;
        check!(awaited, 409, "Ticket changed. Stopping execution.");
        Ok(())
    }
    pub(super) fn corrected(&mut self, text: &str) -> Result<()> {
        self.set(
            "revision",
            json!({"sha":self.t["evidence"]["sha"],"link":self.t["link"],"text":text}),
        )
    }
    /// What stops a merge or the deployment after it goes to a person at once,
    /// and nothing tries again until they ask: a command that fails would
    /// otherwise run in a loop. A watch that is only cut short goes on later,
    /// like that of a project whose folder has just moved, and so does what a
    /// silent store stops: that note is lost as well.
    pub(super) fn settle(&mut self, work: impl FnOnce(&mut Self) -> Result<()>) -> Result<()> {
        let done = work(self);
        if let Err(e) = &done {
            let here = source(&self.w).exists();
            if here && !self.stop.stopped() && self.t["state"] == "approval" {
                if away(e) {
                    let _ = self.c.change(&self.t, "note", stuck(e)?);
                } else {
                    self.set("note", stuck(e)?)?
                }
            }
        }
        done
    }
    /// Wait for the checks of the request, then merge it. A failed pipeline
    /// pauses the ticket. Left alone after two hours, it waits for a person.
    pub(super) fn merge(&mut self) -> Result<()> {
        // Since when the host answers: it may be late with its first check.
        let mut since = Instant::now();
        // For how long it was seen at work. While it is away, no time passes.
        let (mut watched, mut looked) = (Duration::ZERO, since);
        let own = !self.r.s("mergeCommand").is_empty();
        let (mut asked, mut ready) = (false, false);
        let (mut misses, mut tries) = (0, later::Tries::default());
        loop {
            jobs::idle(self.c, self.t.s("id"), !asked)?;
            // The command of a project moves its base: one request at a time,
            // looked at again once the one before is merged.
            let turn = std::mem::take(&mut ready)
                .then(|| self.turn())
                .transpose()?;
            let seen = self.request();
            let info = match self.heard(seen) {
                Ok(Some(info)) => info,
                missed => {
                    // The host may show another commit for a moment.
                    if let Err(e) = missed {
                        if misses == 4 {
                            return Err(e);
                        }
                        misses += 1;
                        rest(&self.stop, pace())?
                    }
                    since = Instant::now();
                    continue;
                }
            };
            misses = 0;
            let spent = looked.elapsed().min(pace() * 4);
            watched += spent;
            looked = Instant::now();
            let (state, over) = (forge::pipeline(&info), info.b("merged") || info.b("closed"));
            let waits = match state {
                forge::Pipeline::Failed => false,
                forge::Pipeline::Running => true,
                forge::Pipeline::Silent => asked || since.elapsed() < LATE.min(pace() * 6),
                forge::Pipeline::Green => asked,
            };
            if !over && watched > watch() {
                return Ok(());
            }
            if !over && waits {
                drop(turn);
                self.unsigned = 0;
                rest(&self.stop, pace())?;
                continue;
            }
            if own && !over && turn.is_none() && state != forge::Pipeline::Failed {
                ready = true;
                continue;
            }
            let landed = self.landed(&info);
            let Some(landed) = self.heard(landed)? else {
                continue;
            };
            let commit = info.s("sha");
            let clashes =
                !landed && !over && state != forge::Pipeline::Failed && self.clashes(commit);
            // What follows is not to be cut short. Said before the ticket is read
            // again: whoever has sent it back since then is heard.
            jobs::idle(self.c, self.t.s("id"), false)?;
            let awaited = self.awaited();
            let Some(awaited) = self.heard(awaited)? else {
                continue;
            };
            check!(awaited, 409, "Ticket changed. Stopping execution.");
            if landed {
                drop(turn);
                return self.merged(&info);
            }
            let on = self.footing();
            let Some(on) = self.heard(on)? else {
                continue;
            };
            check!(
                !over,
                409,
                "The request was closed on the Git host without a merge."
            );
            if state == forge::Pipeline::Failed {
                return self.corrected(tr(
                    "Pipeline failed. Read the Git host logs and describe the correction before resuming.",
                ));
            }
            if on.waits {
                // Someone has stopped or corrects a ticket that this request
                // holds: what becomes of it is known first, however long that
                // takes. Nothing is under way meanwhile.
                drop(turn);
                jobs::idle(self.c, self.t.s("id"), true)?;
                self.unsigned = 0;
                watched -= spent;
                rest(&self.stop, pace() * 4)?;
                looked = Instant::now();
                continue;
            }
            let moved = crate::chain::stale(&self.w, &on);
            if clashes || moved {
                let text = tr(if moved {
                    chain::MOVED
                } else {
                    "What landed since conflicts with this request. Resume it to settle the conflict."
                });
                if !clashes {
                    // Its own work stands: no session is due for it, unless someone
                    // sends it back first, in words of their own.
                    let (e, asked) = (self.t["evidence"].clone(), request(&self.t));
                    self.w["handed"] = e.with(json!({"request":asked,"again":text}));
                    git::save(self.c, &self.w)?
                }
                self.corrected(text)?;
                self.owing = true;
                return Ok(());
            }
            check!(!self.stop.stopped(), 409, "Stopped");
            let sent = match self.own_merge(commit) {
                Err(e) if gates::silence(&e).is_some() => {
                    // Nothing is under way until it is asked again.
                    drop(turn);
                    jobs::idle(self.c, self.t.s("id"), true)?;
                    watched -= spent;
                    self.later(&mut tries, e)?;
                    looked = Instant::now();
                    continue;
                }
                said => said?,
            };
            if sent {
                if self.surely(|s| s.landed(&info))? {
                    drop(turn);
                    // That command may take its time: the ticket is read again.
                    let awaited = self.surely(Self::awaited)?;
                    check!(awaited, 409, "Ticket changed. Stopping execution.");
                    return self.merged(&self.request().unwrap_or(info));
                }
            } else if let Err(e) = forge::merge(&self.w, &self.r) {
                // What it did says more than its answer, which may be lost.
                if !self.request().is_ok_and(|v| v.b("merged")) {
                    self.heard::<()>(Err(e))?;
                    continue;
                }
            }
            asked = true
        }
    }
    /// Whether the work of a request is on its base. Squashed by the command of
    /// the project, the host may never say so.
    pub(super) fn landed(&self, info: &V) -> Result<bool> {
        if info.b("merged") || self.r.s("mergeCommand").is_empty() {
            return Ok(info.b("merged"));
        }
        let dir = source(&self.w);
        self.insist(|| git::fetch(dir, self.base()))?;
        git::carried(dir, info.s("sha"), &self.tip()?)
    }
    /// This answer, or nothing while the host or the store is out of reach: the
    /// watch goes on, and merges nothing before it knows. Someone who waits for
    /// this command is told instead.
    fn heard<T>(&mut self, answer: Result<T>) -> Result<Option<T>> {
        let e = match answer {
            Ok(answer) => return Ok(Some(answer)),
            Err(e) => e,
        };
        let said = e.to_string();
        let signs = unsigned(&said);
        let alone = envvar("RELAIS_MANAGED") == "1";
        if !alone || !(signs || away(&e) || unreached(&said)) {
            return Err(e);
        }
        if signs {
            // Only a person signs in. They are told once it lasts: on a machine
            // that has just started, it settles by itself.
            self.unsigned += 1;
            if self.unsigned > 5 && !forge::kept(self.t["point"].s("text")) {
                let told = self.set("note", stuck(&e)?);
                told.or_else(|lost| if away(&lost) { Ok(()) } else { Err(lost) })?
            }
        }
        rest(&self.stop, pace() * 4)?;
        Ok(None)
    }
    /// The same, asked until it comes: what the project has merged is there, and
    /// nothing else would come back to it.
    pub(super) fn surely<T>(&mut self, ask: impl Fn(&mut Self) -> Result<T>) -> Result<T> {
        loop {
            let answer = ask(self);
            if let Some(answer) = self.heard(answer)? {
                return Ok(answer);
            }
        }
    }
    /// Whether the ticket still waits for this request. Someone may have sent
    /// it back, or given the ticket up, while its host was at work: nothing more
    /// is done with it then.
    pub(super) fn awaited(&mut self) -> Result<bool> {
        let mut details = self.details()?;
        self.noted = self.noted.max(unheard(&details, Some(self.t.i("rev"))));
        let now = details["ticket"].take();
        let same = now["state"] == "approval"
            && now["point"]["kind"] == "forge"
            && now["link"] == self.t["link"]
            && now["evidence"]["sha"] == self.t["evidence"]["sha"];
        self.keep(now);
        Ok(same)
    }
    /// The base has what conflicts with this request: the host would refuse to
    /// merge it, whoever asks.
    fn clashes(&self, commit: &str) -> bool {
        let dir = source(&self.w);
        git::fetch(dir, self.base())
            .and_then(|()| git::clash(dir, &self.tip()?, commit))
            .unwrap_or(false)
    }
}
