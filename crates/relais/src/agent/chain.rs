//! What a job has to do with other tickets: those its own is built on, and those
//! built on it. One delivery takes them all, and the last of them makes it.
use super::*;
use crate::{
    chain::{self, Footing},
    git::Under,
};

pub(super) const LATER: &str = "No other ticket lands with this one: the full check runs now.";
pub(super) const MOVED: &str = "What this work is built on has changed: it goes on from there.";

impl Runner<'_> {
    /// How the tickets that this one is built on stand now.
    pub(super) fn footing(&self) -> Result<Footing> {
        let ids = chain::below(self.c, &self.t)?;
        let look = |id: &str| self.patient(|s| s.c.ticket(id)).0;
        chain::footing(self.c, self.t.s("id"), &ids, &look)
    }
    /// The ticket at rest that the service starts this one from, read before this
    /// one is claimed. Taken up since, or in conflict with the base, it lands first.
    pub(super) fn starts_from(&self, live: &V) -> Result<Under> {
        let on = jobs::built_on(self.t.s("id")).filter(|_| self.t["state"] == "open");
        let Some(id) = on else {
            return Ok(Under::default());
        };
        let look = |id: &str| self.patient(|s| s.c.ticket(id)).0;
        let ids = [vec![id.clone()], chain::below(self.c, &look(&id)?)?].concat();
        let on = chain::footing(self.c, self.t.s("id"), &ids, &look)?;
        let all = [on.under.sha.as_str(), live.s("targetSha"), live.s("main")];
        check!(
            !on.waits && on.under.ids == ids && git::stacked(source(live), &all)?.is_some(),
            409,
            format!("{}{id}", tr("Another ticket changes the same files: "))
        );
        Ok(on.under)
    }
    /// Brings its worktree up to the latest base, and to what it is built on. As
    /// long as that is not settled, it keeps what it has of it.
    pub(super) fn prepared(&mut self, worker: bool) -> Result<()> {
        let w = git::read(self.c, self.t.s("id"))?;
        let on = self.footing()?;
        // What has landed may not be on the base as this clone knows it.
        let far = match on.landed.as_ref().filter(|_| chain::landed(&w, &on)) {
            Some(one) => {
                let live = git::current_base(self.c, self.t.s("project"), &self.r, &self.t)?;
                let has = |tip: &str| git::landed(source(&w), one, tip).unwrap_or(true);
                !["targetSha", "main"]
                    .iter()
                    .any(|k| !live.s(k).is_empty() && has(live.s(k)))
            }
            None => false,
        };
        let under = if on.waits || far {
            Under::of(&w)
        } else {
            self.left(&w, on)?
        };
        self.w = git::prepare_on(self.c, &self.t, &self.r, worker, &under)?;
        Ok(())
    }
    /// What is left under this work, and all that was withdrawn since, or landed in
    /// another form. One that another one was built on is not named by it any more.
    fn left(&self, w: &V, on: Footing) -> Result<Under> {
        let landed = chain::landed(w, &on);
        let mut under = on.under;
        for id in Under::of(w).ids {
            let known = landed || under.ids.contains(&id) || under.gone.contains(&id);
            if !known && chain::given_back(self.c, &self.patient(|s| s.c.ticket(&id)).0?) {
                under.gone.push(id)
            }
        }
        Ok(under)
    }
    /// Whether the work goes on from what it is built on as that stands now, and
    /// has all of it: a conflict with the base may have come first.
    pub(super) fn stands(&self, w: &V) -> Result<bool> {
        let on = w["on"].s("sha");
        let has = on.is_empty() || git::ancestor(tree(w), on, "HEAD").unwrap_or(false);
        Ok(!w.has("on") || has && !chain::stale(w, &self.footing()?))
    }
    /// Tells whoever delivers this work in person what it is built on and that is
    /// not finished. The service leaves it at rest until then.
    pub(super) fn founded(&self) -> Result<()> {
        if envvar("RELAIS_MANAGED") == "1" {
            return Ok(());
        }
        let on = self.footing()?;
        let first = on.under.ids.first().cloned().unwrap_or_default();
        let text = "Finish or withdraw first the ticket that this work is built on: ";
        check!(!on.waits, 409, format!("{}{first}", tr(text)));
        Ok(())
    }
    /// Whether this work may be left for another ticket to land.
    fn joins(&self) -> Result<bool> {
        let (t, r, project) = (&self.t, &self.r, self.t.s("project"));
        let alone = self.agent && self.alone() || self.w.has("rested") || self.w.has("on");
        let ours = t["route"] != "here" && !t["claim"].b("manual");
        Ok(alone && ours && chain::joins(t, r) && chain::may(self.c, project, r, || self.me())?)
    }
    /// Whether another ticket goes on from this one, or would if it was left at
    /// rest. Without an answer, this one lands by itself. The same question comes
    /// several times as the work ends: the store is not asked each time.
    fn followed(&mut self) -> bool {
        if let Some((at, said)) = self.followed {
            if at.elapsed() < Duration::from_secs(60) {
                return said;
            }
        }
        let ask = || -> Result<bool> {
            let (c, t) = (self.c, &self.t);
            let tickets = backlog::open(c, &t["project"])?;
            Ok(chain::carried(c, t, &tickets)?
                || self.agent
                    && self.alone()
                    && backlog::followed(c, &self.r, &self.me()?, t, &tickets)?)
        };
        let said = ask().unwrap_or(false);
        self.followed = Some((Instant::now(), said));
        said
    }
    /// Whether the full check is left to another ticket, which lands this one.
    pub(super) fn spares(&mut self) -> Result<bool> {
        Ok(!self.whole && self.joins()? && (self.footing()?.waits || self.followed()))
    }
    /// Leaves this work to the ticket that lands it, as long as there is one to
    /// wait for, or closes it once that one has landed. False when it is for this
    /// job to deliver.
    pub(super) fn linked(&mut self) -> Result<bool> {
        if self.brought()? {
            return Ok(true);
        }
        let managed = self.agent || envvar("RELAIS_MANAGED") == "1";
        if managed && !self.agent && chain::linked(&self.t) {
            let told = self.w["told"].as_i64();
            if unheard(&self.details()?, told) > 0 {
                // This job opens no session: the service has one go on.
                self.reopen(proof::NOTED)?;
                self.owing = true;
                return Err(fault(409, proof::NOTED));
            }
        }
        let on = self.footing()?;
        if chain::stale(&self.w, &on) {
            return Ok(false);
        }
        // Someone who delivers it in person waits for no other ticket. A request
        // that is open already goes on, and so does what has had all its checks.
        let free =
            managed && self.t["evidence"].b("later") && !self.w.has("delivery") && self.joins()?;
        if !(on.waits || free && self.followed()) || self.arrived()? {
            return Ok(false);
        }
        // Its place goes to the ticket that comes next.
        jobs::leave(self.c, self.t.s("id"))?;
        let sha = self.t["evidence"]["sha"].clone();
        let body = json!({"sha":sha,"text":chain::WAITS,"lasts":chain::LASTS,"holds":true});
        while !self.offer("rest", &body)? {
            if self.noted() {
                return Ok(false);
            }
        }
        let read = self.noted <= self.w.i("told");
        self.w["rested"] = if read {
            self.t["rev"].clone()
        } else {
            json!(0)
        };
        git::save(self.c, &self.w)?;
        Ok(true)
    }
    /// Closes this ticket when another one, built on it, has landed with its
    /// commit, and could not say so itself.
    fn brought(&mut self) -> Result<bool> {
        if !self.w.has("rested") {
            return Ok(false);
        }
        let (c, id) = (self.c, self.t.s("id"));
        let with = self.t["point"].s("with");
        let by = if with.is_empty() {
            let query = json!({"project":self.t["project"],"state":"delivered","limit":50});
            let page = c.list(query)?;
            let on = |t: &&V| t["on"].strings().contains(&id);
            page["tickets"].list().iter().find(on).cloned()
        } else {
            Some(c.ticket(with)?)
        };
        let Some(by) = by.filter(|by| by["state"] == "delivered") else {
            return Ok(false);
        };
        let sha = self.t["evidence"]["sha"].clone();
        if !git::ancestor(source(&self.w), sha.text(), by["evidence"].s("sha"))? {
            return Ok(false);
        }
        let stage = |m: &V| json!({"stage":m["stage"],"reference":m["reference"]});
        let mut stages = by["milestones"]
            .list()
            .iter()
            .map(stage)
            .collect::<Vec<_>>();
        if git::follows(&self.r) && !stages.iter().any(|m| m["stage"] == "merged") {
            self.insist(|| git::fetch(source(&self.w), self.base()))?;
            stages.insert(0, self.brings(sha.text())?)
        }
        let stages = self.recorded(stages)?;
        let body = json!({"sha":sha,"delivery":by["delivery"],"stages":stages});
        self.set("land", body.compact())?;
        Ok(true)
    }
    /// Why this commit cannot land as it is, if it cannot: its full check is
    /// still to come, or what it is built on has changed.
    pub(super) fn unfinished(&mut self) -> Result<Option<&'static str>> {
        let later = self.t["evidence"].b("later");
        if !later && !self.w.has("on") || self.arrived()? {
            return Ok(None);
        }
        if !self.stands(&self.w)? {
            return Ok(Some(MOVED));
        }
        self.whole = later;
        Ok(later.then_some(LATER))
    }
    /// The tickets that wait here for the delivery of this commit, which holds
    /// theirs. The nearest one comes first.
    fn along(&self) -> Result<Vec<V>> {
        let commit = self.t["evidence"].s("sha");
        let mut all = vec![];
        for id in Under::of(&self.w).ids {
            let one = self.patient(|s| s.c.ticket(&id)).0?;
            let sha = one["evidence"].s("sha");
            if chain::linked(&one)
                && one["claim"]["device"] == self.c.device()
                && git::ancestor(source(&self.w), sha, commit)?
            {
                all.push(one)
            }
        }
        Ok(all)
    }
    /// Keeps with this work what goes out with it, from the first one on.
    pub(super) fn gather(&mut self) -> Result<()> {
        if !self.w.has("on") {
            return Ok(());
        }
        let mut stack = vec![];
        for one in self.along()?.iter().rev() {
            let (id, e) = (one.s("id"), &one["evidence"]);
            let subject = forge::subject(&git::read(self.c, id)?, one, &self.r);
            stack.push(json!({"id":id,"sha":e["sha"],"subject":subject,"summary":e["summary"]}))
        }
        self.w["stack"] = json!(stack);
        git::save(self.c, &self.w)
    }
    /// Gives back the files of the tickets that this commit has taken along. The
    /// service closes what the store does not hear of here.
    pub(super) fn frees(&self) {
        let with = &self.t["id"];
        for one in self.along().unwrap_or_default() {
            let body = json!({"sha":one["evidence"]["sha"],"text":chain::LEAVES,
                "lasts":chain::LASTS,"with":with});
            if one["point"]["with"] != *with {
                let _ = self.c.change(&one, "rest", body);
            }
        }
    }
    /// Closes them, once this one is where the project wants it. Each says which
    /// commit brought it there: a ticket that depends on it looks for that one.
    pub(super) fn closes(&self, delivery: &str, commit: &str, stages: &[V]) -> Result<()> {
        let all = self.along()?;
        if all.is_empty() {
            return Ok(());
        }
        let mut stages = stages.to_vec();
        if git::follows(&self.r) && !stages.iter().any(|m| m["stage"] == "merged") {
            self.insist(|| git::fetch(source(&self.w), self.base()))?;
            stages.insert(0, self.brings(commit)?)
        }
        let stages = self.recorded(stages)?;
        for one in all {
            let sha = &one["evidence"]["sha"];
            let body = json!({"sha":sha,"delivery":delivery,"stages":stages}).compact();
            let (done, again) = self.patient(|s| s.c.change(&one, "land", body.clone()));
            let Err(refused) = done else { continue };
            // The store may have closed it with an answer that was lost.
            let now = self.patient(|s| s.c.ticket(one.s("id"))).0?;
            if !again || now["state"] != "delivered" {
                return Err(refused);
            }
            let _ = self.c.changed(&now, "land");
        }
        Ok(())
    }
}
