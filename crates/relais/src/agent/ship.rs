//! What follows an approved delivery when the project asks for it: the merge
//! into its base, then its deployment. Off by default. No model is involved.
use super::*;
use crate::forge::{pace, rest};

/// How long a merge request is watched before it is left to a person.
const WATCH: Duration = Duration::from_secs(2 * 3600);
/// The time a host may take before it reports the first check.
const LATE: Duration = Duration::from_secs(90);

/// Whether a remote gave no answer, as opposed to one that refuses.
fn silent(e: &anyhow::Error) -> bool {
    re!(r"(?i)could not resolve host|name resolution|connection (refused|reset|timed out)|operation timed out|network is unreachable|no route to host|early eof|unexpected disconnect|returned error: (429|5\d\d)")
        .is_match(&e.to_string())
}
/// The same of a Git host, in the words of its own tool or of the time limit
/// that cut it, or when it asks to be tried again. A missing sign-in is no
/// silence: only a person can settle it.
fn unreached(e: &anyhow::Error) -> bool {
    silent(e)
        || re!(r"(?i)error connecting to|no such host|(i/o|handshake) timeout|deadline exceeded|\beof\b|(\bhttp|status code:|https?://\S+:) (429|5\d\d)|rate limit|server misbehaving|something went wrong while executing|base branch was modified|command timed out after|délai de commande dépassé")
            .is_match(&e.to_string())
}
impl Runner<'_> {
    /// A finished work does not stop because the remote is silent for a moment.
    fn insist<T>(&self, work: impl Fn() -> Result<T>) -> Result<T> {
        for wait in [2, 10, 30, 60] {
            match work() {
                Err(e) if silent(&e) => rest(&self.stop, Duration::from_secs(wait))?,
                other => return other,
            }
        }
        work()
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
            let now = self.insist(look)?;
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
        let tip = self.tip()?;
        let merged = if git::ancestor(dir, commit, &tip)? {
            commit
        } else {
            &tip
        };
        Ok(Some(json!({"stage":"merged","reference":cut(merged, 12)})))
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
        let folder = self.c.root.join("land");
        private_dir(&folder)?;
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
    /// Deploy the base as the remote has it: never an older state than the
    /// one already there. One deployment at a time for a project.
    pub(super) fn deploy(&self, commit: &str) -> Result<Option<V>> {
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
        self.insist(|| git::fetch(dir, self.base()))?;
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
    /// otherwise run in a loop. A watch that is only cut short goes on later,
    /// and so does what a silent store stops: that note is lost as well.
    pub(super) fn settle(&mut self, work: impl FnOnce(&mut Self) -> Result<()>) -> Result<()> {
        let done = work(self);
        if let Err(e) = &done {
            if !self.stop.stopped() && self.t["state"] == "approval" {
                let text = fitted(&json!(local_error(&e.to_string())), 1600)?;
                let note = json!({"text":text,"stuck":true});
                if away(e) {
                    let _ = self.c.change(&self.t, "note", note);
                } else {
                    self.set("note", note)?
                }
            }
        }
        done
    }
    /// Wait for the checks of the request, then merge it. A failed pipeline
    /// pauses the ticket. Left alone after two hours, it waits for a person.
    pub(super) fn merge(&mut self) -> Result<()> {
        let timer = Instant::now();
        // Since when the host answers: it may be late with its first check.
        let mut since = timer;
        let own = !self.r.s("mergeCommand").is_empty();
        let (mut asked, mut ready) = (false, false);
        let mut misses = 0;
        loop {
            jobs::idle(self.c, self.t.s("id"), !asked)?;
            // The command of a project moves its base: one request at a time,
            // looked at again once the one before is merged.
            let turn = std::mem::take(&mut ready)
                .then(|| self.turn())
                .transpose()?;
            let seen = self.request();
            let info = match self.heard(seen, &timer) {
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
            let (state, over) = (forge::pipeline(&info), info.b("merged") || info.b("closed"));
            let waits = match state {
                forge::Pipeline::Failed => false,
                forge::Pipeline::Running => true,
                forge::Pipeline::Silent => asked || since.elapsed() < LATE.min(pace() * 6),
                forge::Pipeline::Green => asked,
            };
            if !over && timer.elapsed() > WATCH {
                return Ok(());
            }
            if !over && waits {
                drop(turn);
                rest(&self.stop, pace())?;
                continue;
            }
            if own && !over && turn.is_none() && state != forge::Pipeline::Failed {
                ready = true;
                continue;
            }
            let landed = self.landed(&info);
            let Some(landed) = self.heard(landed, &timer)? else {
                continue;
            };
            let commit = info.s("sha");
            let clashes =
                !landed && !over && state != forge::Pipeline::Failed && self.clashes(commit);
            // What follows is not to be cut short. Said before the ticket is read
            // again: whoever has sent it back since then is heard.
            jobs::idle(self.c, self.t.s("id"), false)?;
            let awaited = self.awaited();
            let Some(awaited) = self.heard(awaited, &timer)? else {
                continue;
            };
            check!(awaited, 409, "Ticket changed. Stopping execution.");
            if landed {
                drop(turn);
                return self.merged(&info);
            }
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
            if clashes {
                self.corrected(tr(
                    "What landed since conflicts with this request. Resume it to settle the conflict.",
                ))?;
                self.owing = true;
                return Ok(());
            }
            check!(!self.stop.stopped(), 409, "Stopped");
            if self.own_merge(commit)? {
                if self.surely(&timer, |s| s.landed(&info))? {
                    drop(turn);
                    // That command may take its time: the ticket is read again.
                    let awaited = self.surely(&timer, Self::awaited)?;
                    check!(awaited, 409, "Ticket changed. Stopping execution.");
                    return self.merged(&self.request().unwrap_or(info));
                }
            } else if let Err(e) = forge::merge(&self.w, &self.r) {
                // What it did says more than its answer, which may be lost.
                if !self.request().is_ok_and(|v| v.b("merged")) {
                    self.heard::<()>(Err(e), &timer)?;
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
    fn heard<T>(&self, answer: Result<T>, timer: &Instant) -> Result<Option<T>> {
        let alone = envvar("RELAIS_MANAGED") == "1";
        match answer {
            Err(e) if alone && (away(&e) || unreached(&e)) && timer.elapsed() < WATCH => {
                rest(&self.stop, pace() * 4)?;
                Ok(None)
            }
            answer => answer.map(Some),
        }
    }
    /// The same, asked until it comes: what the project has merged is there, and
    /// nothing else would come back to it.
    fn surely<T>(&mut self, timer: &Instant, ask: impl Fn(&mut Self) -> Result<T>) -> Result<T> {
        loop {
            let answer = ask(self);
            if let Some(answer) = self.heard(answer, timer)? {
                return Ok(answer);
            }
        }
    }
    /// Whether the ticket still waits for this request. Someone may have sent
    /// it back, or given the ticket up, while its host was at work: nothing more
    /// is done with it then.
    fn awaited(&mut self) -> Result<bool> {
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_host_that_is_silent_is_told_from_one_that_refuses() {
        for said in [
            "gh · error connecting to api.github.com check your internet connection or https://githubstatus.com",
            "gh · Post \"https://api.github.com/graphql\": dial tcp 192.0.2.1:443: connect: network is unreachable",
            "gh · Post \"https://api.github.com/graphql\": dial tcp 192.0.2.1:443: i/o timeout",
            "gh · Post \"https://api.github.com/graphql\": net/http: TLS handshake timeout",
            "gh · Post \"https://api.github.com/graphql\": EOF",
            "gh · HTTP 502: Bad Gateway (https://api.github.com/graphql)",
            "gh · non-200 OK status code: 502 Bad Gateway body: \"<html>\"",
            "gh · GraphQL: API rate limit exceeded for user ID 1.",
            "gh · HTTP 429: Too Many Requests (https://api.github.com/graphql)",
            "glab · Get \"https://gitlab.example.test/api/v4/user\": lookup gitlab.example.test: server misbehaving",
            "gh · GraphQL: Something went wrong while executing your query. This may be the result of a timeout, or it could be a GitHub bug.",
            "gh · GraphQL: Base branch was modified. Review and try the merge again. (mergePullRequest)",
            "glab · Get \"https://gitlab.com/api/v4/user\": dial tcp: lookup gitlab.com: no such host",
            "glab · GET https://gitlab.com/api/v4/projects/a%2Fb/merge_requests/5: 502 {error: Bad Gateway}",
            "gh · Command timed out after 45 s: gh pr.",
            "gh · Délai de commande dépassé après 45 s : gh pr.",
        ] {
            assert!(unreached(&anyhow!(said)), "{said}");
        }
        for said in [
            "gh · To get started with GitHub CLI, please run: gh auth login",
            "gh · HTTP 401: Bad credentials (https://api.github.com/graphql) Try authenticating with: gh auth login",
            "gh · GraphQL: Could not resolve to a Repository with the name 'a/b'. (repository)",
            "gh · Pull request #502 is not mergeable: the base branch policy prohibits the merge.",
            "gh · No such file or directory (os error 2)",
            "glab · GET https://gitlab.com/api/v4/projects/a%2Fb/merge_requests/502: 404 {message: 404 Not found}",
            "Merge request changed or unavailable. Review again.",
        ] {
            assert!(!unreached(&anyhow!(said)), "{said}");
        }
    }
}
