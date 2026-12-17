//! What follows an approved delivery when the project asks for it: the merge
//! into its base, then its deployment. Off by default. No model is involved.
use super::*;

/// How long a merge request is watched before it is left to a person.
const WATCH: Duration = Duration::from_secs(2 * 3600);
/// The time a host may take before it reports the first check.
const LATE: Duration = Duration::from_secs(90);

fn pace() -> Duration {
    Duration::from_millis(envvar("RELAIS_TEST_FORGE_MS").parse().unwrap_or(15_000))
}
impl Runner<'_> {
    /// Push the delivered commit to the base of the project, forward only.
    /// Returns the milestones reached, to be kept with the delivery.
    pub(super) fn ship(&self, commit: &str) -> Result<V> {
        if self.r["merge"] != "push" || intermediate(&self.t) {
            return Ok(V::Null);
        }
        let dir = source(&self.w);
        let base = self.base();
        git::fetch(dir, base)?;
        let far = git::rev(dir, &format!("refs/remotes/origin/{base}"))?;
        // Another delivery may already have carried this one along.
        let mut carried = git::carried(dir, commit, &far)?;
        if !carried {
            check!(
                far.is_empty() || git::ancestor(dir, &far, commit)?,
                409,
                "The base advanced. Resume to refresh the branch and checks."
            );
            if !self.own_merge(commit)? {
                git::git(
                    dir,
                    &[
                        "push",
                        "--quiet",
                        "origin",
                        &format!("{commit}:refs/heads/{base}"),
                    ],
                )?;
            }
            git::fetch(dir, base)?;
            carried = git::carried(dir, commit, &self.tip()?)?
        }
        check!(carried, 409, "Merged commit not found on the base");
        let tip = self.tip()?;
        let merged = if git::ancestor(dir, commit, &tip)? {
            commit
        } else {
            &tip
        };
        let mut stages = vec![json!({"stage":"merged","reference":cut(merged, 12)})];
        stages.extend(self.deploy(commit)?);
        self.recorded(stages)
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
    fn base(&self) -> &str {
        self.w.s("baseRef").trim_start_matches("refs/heads/")
    }
    /// Only a manager says that a commit is released, or a project that lets
    /// its checks approve. The steps run all the same.
    fn recorded(&self, stages: Vec<V>) -> Result<V> {
        let me = self.c.me()?;
        let may = me["projects"].list().iter().any(|p| {
            p["id"] == self.t["project"] && (p["role"] == "manager" || p["approval"] == "checks")
        });
        Ok(if may && !stages.is_empty() {
            json!(stages)
        } else {
            V::Null
        })
    }
    /// Deploy the base as the remote has it: never an older state than the
    /// one already there. One deployment at a time for a project.
    fn deploy(&self, commit: &str) -> Result<Option<V>> {
        let command = self.r.s("deploy");
        if command.is_empty() {
            return Ok(None);
        }
        let project = self.t.s("project");
        let folder = self.c.root.join("deploy");
        private_dir(&folder)?;
        let lease = rusqlite::Connection::open(folder.join(format!("{project}.sqlite")))?;
        lease.busy_timeout(Duration::from_secs(self.r.i("timeoutSeconds") as u64 * 2))?;
        lease.execute_batch("BEGIN IMMEDIATE")?;
        let dir = source(&self.w);
        git::fetch(dir, self.base())?;
        let tip = self.tip()?;
        check!(
            git::carried(dir, commit, &tip)?,
            409,
            "Merged commit not found on the base"
        );
        let file = folder.join(format!("{project}.json"));
        let done = json!({"stage":"deployed","reference":cut(&tip, 12)});
        if read_json(&file, V::Null)?["sha"] != tip {
            let step = ("deploy", command);
            gates::outside(self.c, &self.w, &self.r, &self.t, step, &tip, &self.stop)?;
            write_json(&file, &json!({"sha":tip,"at":now(),"ticket":self.t["id"]}))?
        }
        Ok(Some(done))
    }
    /// The request as the host has it, checked against what was published.
    pub(super) fn request(&self) -> Result<V> {
        let info = forge::info(&self.w, &self.r).unwrap_or_default();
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
        let stage = self.deploy(&commit)?;
        let stages = self.recorded(stage.into_iter().collect())?;
        self.set(
            "merged",
            json!({"sha":self.t["evidence"]["sha"],"link":self.t["link"],"delivery":self.t["link"],"stages":stages}).compact(),
        )
    }
    pub(super) fn corrected(&mut self, text: &str) -> Result<()> {
        self.set(
            "revision",
            json!({"sha":self.t["evidence"]["sha"],"link":self.t["link"],"text":text}),
        )
    }
    /// What stops a merge or the deployment after it goes to a person at once,
    /// and nothing tries again until they ask: a command that fails would
    /// otherwise run in a loop. A watch that is only cut short goes on later.
    pub(super) fn settle(&mut self, work: impl FnOnce(&mut Self) -> Result<()>) -> Result<()> {
        let done = work(self);
        if let Err(e) = &done {
            if !self.stop.stopped() && self.t["state"] == "approval" {
                let text = fitted(&json!(local_error(&e.to_string())), 1600)?.to_owned();
                self.set("note", json!({"text":text,"stuck":true}))?
            }
        }
        done
    }
    /// Wait for the checks of the request, then merge it. A failed pipeline
    /// pauses the ticket. Left alone after two hours, it waits for a person.
    pub(super) fn merge(&mut self) -> Result<()> {
        let timer = Instant::now();
        let mut asked = false;
        let mut misses = 0;
        loop {
            let info = match self.request() {
                Ok(info) => info,
                // The host may not answer for a moment.
                Err(_) if misses < 4 => {
                    misses += 1;
                    self.rest()?;
                    continue;
                }
                Err(e) => return Err(e),
            };
            misses = 0;
            if info.b("merged") {
                return self.merged(&info);
            }
            check!(
                !info.b("closed"),
                409,
                "The request was closed on the Git host without a merge."
            );
            if timer.elapsed() > WATCH {
                return Ok(());
            }
            match forge::pipeline(&info) {
                forge::Pipeline::Failed => return self.corrected(tr(
                    "Pipeline failed. Read the Git host logs and describe the correction before resuming.",
                )),
                forge::Pipeline::Running => {}
                forge::Pipeline::Silent if timer.elapsed() < LATE.min(pace() * 6) => {}
                _ if !asked => {
                    let commit = info.s("sha");
                    if !self.own_merge(commit)? {
                        forge::merge(&self.w, &self.r)?
                    } else {
                        // Squashed by that command, the host may never say so.
                        let dir = source(&self.w);
                        git::fetch(dir, self.base())?;
                        if git::carried(dir, commit, &self.tip()?)? {
                            return self.merged(&self.request().unwrap_or(info));
                        }
                    }
                    asked = true;
                    continue;
                }
                _ => {}
            }
            self.rest()?
        }
    }
    fn rest(&self) -> Result<()> {
        let wait = Instant::now();
        while wait.elapsed() < pace() {
            check!(!self.stop.stopped(), 409, "Stopped");
            std::thread::sleep(Duration::from_millis(100).min(pace()));
        }
        Ok(())
    }
}
