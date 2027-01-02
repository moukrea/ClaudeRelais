//! Cross-project proposals share only the previewed contract or brief.
//! Each task retains its own recipe, budget, approvals and local checkout.
use super::tools::select;
use super::*;
use crate::{client, peers};
const HINT:&str="Show exactly what each project will receive, the check and maximum spend. Ask once. On the next explicit yes use coordinate confirm. This never approves delivery.";
fn overview(t: &V) -> V {
    select(t, &["id", "project", "title", "blocked"])
}
fn settings(c: &Client, body: &V) -> Result<Vec<String>> {
    body["tasks"]
        .list()
        .iter()
        .map(|t| {
            let id = slug(t.s("project"))?;
            continuation::fingerprint(c, id, &c.recipe(id)?)
        })
        .collect()
}
fn in_space(p: &V, space: &str) -> Result<()> {
    check!(
        p["spaces"].strings().contains(&space),
        403,
        "A common workspace is required"
    );
    Ok(())
}
impl Conversation {
    fn writer(&self, id: &str) -> Result<&V> {
        self.projects
            .iter()
            .find(|p| p["id"] == id && p["role"] != "reader")
            .ok_or_else(|| fault(403, "Choose a writable project in this folder."))
    }
    fn confirm_coordination(&mut self, turn: &V) -> Result<V> {
        let p = &self.pending_coord;
        check!(p.is_object(), 409, "Preview one workspace action first.");
        if p["action"] == "plan" && p.b("start") {
            check!(
                json!(settings(&self.c, &p["body"])?) == p["settings"],
                409,
                "Project settings or branches changed. Preview again."
            );
        }
        self.agree_share(turn, p.s("key"))?;
        let p = self.pending_coord.take();
        let body = &p["body"];
        match p.s("action") {
            "attest" => {
                let current = self.ticket(body.s("id"))?;
                check!(
                    current["rev"] == body["rev"],
                    409,
                    "Present the current ticket again."
                );
                let t = self.c.change(&current, "attest", body.clone())?;
                Ok(overview(&t).with(select(&t, &["milestones"])))
            }
            "publish" | "withdraw" => self.c.post("/api/interfaces", body),
            "request" => {
                let r = self.c.post("/api/requests", body)?;
                Ok(json!({"source":overview(&r["source"]),"target":r["target"],"status":"Waiting for the receiving manager. No job started."}).compact())
            }
            "plan" => {
                let result = self.c.post("/api/workspace-plans", body)?;
                let tickets = result["tickets"].list();
                let first = tickets.first().context("Missing plan tickets")?;
                if first["topic"] != self.topic {
                    alerts::follow(&self.folder, first.s("topic"), true, turn.s("session"))?;
                }
                let mut plan = json!({"workspacePlan":first["workspacePlan"]["id"],"steps":tickets.iter().map(overview).collect::<Vec<_>>()});
                if !p.b("start") {
                    return Ok(plan);
                }
                let settings = p["settings"]
                    .strings()
                    .into_iter()
                    .map(str::to_owned)
                    .collect::<Vec<_>>();
                if !continuation::remember_plan(&self.c, tickets, &settings)? {
                    return Ok(plan.with(json!({"notice":"Project settings or branches changed. Drafts saved. No work started."})));
                }
                // The next steps start on their own, without this conversation.
                let _ = crate::agent::remember(&self.c, tickets, &self.session);
                plan["result"] = self.start(first, turn, json!({}), None)?;
                Ok(plan)
            }
            _ => Err(fault(400, "Unknown workspace action")),
        }
    }
    fn request_preview(&self, b: &V, space: &str) -> Result<(V, V)> {
        let t = self.ticket(&ticket_id(b.s("id"))?)?;
        in_space(self.writer(t.s("project"))?, space)?;
        let project = slug(b.s("provider"))?;
        check!(
            t["project"] != project,
            400,
            "Choose a different project for the request"
        );
        if !self.projects.iter().any(|p| {
            p["id"] == project && p["role"] != "reader" && p["spaces"].strings().contains(&space)
        }) {
            let cards = self.c.fetch(&client::query(
                "/api/interfaces",
                &json!({"consumer":t["project"],"provider":project}),
            ))?;
            check!(
                cards
                    .list()
                    .iter()
                    .any(|c| c.b("requests") && c["space"] == space),
                403,
                "No request channel to this project"
            );
        }
        let brief = json!({"title":field(&b["title"],180,1)?,"criteria":field(&b["criteria"],1200,1)?,
            "scope":array(b.get("scope").unwrap_or(&json!([])),SCOPE_PATHS,300)?,"topic":validate(b["topic"].as_str().unwrap_or("Requests"),100,1)?});
        let resume = b.b("start")
            && t["point"]["kind"] == "question"
            && t["claim"]["account"] == self.c.me()?["actor"]["account"];
        let body =
            json!({"space":space,"id":t["id"],"rev":t["rev"],"project":project,"resume":resume})
                .with(brief.clone());
        let mut preview = json!({"from":t["project"],"to":project,"blocks":t["id"],"shared":brief,"sharedIdentity":"Source project and requester account"});
        if resume {
            preview.merge(json!({"resumeAfterDelivery":t["claim"]["label"],"cap":self.c.recipe(t.s("project"))?["budget"],"alreadySpent":t["usage"]["usd"]}))
        } else {
            preview["cost"] = json!(0)
        }
        Ok((body, preview))
    }
    fn plan_preview(&self, b: &V, space: &str, turn: &V) -> Result<(V, V)> {
        let items = b["tasks"].list();
        check!(
            self.scope["kind"] == "space"
                && self.scope["space"] == space
                && (2..=12).contains(&items.len()),
            409,
            "Open the workspace to plan two to twelve projects."
        );
        let start = b.b("start");
        check!(
            !start || turn.b("canStart"),
            403,
            "This message does not authorise a run."
        );
        let mut tasks = vec![];
        let mut steps = vec![];
        let mut ids = BTreeSet::new();
        let mut total = 0.;
        for (i, t) in items.iter().enumerate() {
            let id = t.s("project");
            in_space(self.writer(id)?, space)?;
            check!(ids.insert(id), 400, "Choose one ticket per project");
            let r = self.c.recipe(id)?;
            check!(
                !start || !r.s("check").is_empty() || !r.s("regression").is_empty(),
                409,
                "Check commands must be configured before starting."
            );
            let uses = array(t.get("uses").unwrap_or(&json!([])), 6, 48)?;
            for item in &uses {
                slug(item)?;
            }
            let mut proof = t["proof"].clone();
            if turn.b("keepTests") && proof == "tests" {
                proof = json!("command")
            }
            if i + 1 == items.len() {
                check!(peers::joint_check(r.s("regression")),409,"The last project needs a configured regression using RELAIS_PROJECTS. Do not claim that a normal unit check verifies the whole workspace.");
                proof = json!("regression")
            }
            tasks.push(json!({"project":id,"title":field(&t["title"],180,1)?,"criteria":field(&t["criteria"],1000,1)?,
                "scope":array(&t["scope"],SCOPE_PATHS,300)?,"uses":uses,"risk":t["risk"],"proof":proof,"keepTests":turn["keepTests"]}).compact());
            steps.push(json!({"project":id,"cap":r["budget"],"delivery":r["delivery"]}));
            if start {
                total += r.n("budget")
            }
        }
        let fallback = if self.topic == "General" {
            cut(tasks[0].s("title"), 100)
        } else {
            &self.topic
        };
        let body = json!({"space":space,"topic":validate(b["topic"].as_str().unwrap_or(fallback),100,1)?,"design":field(&b["design"],1600,1)?,"tasks":tasks});
        let preview=body.clone().with(json!({"start":start,"steps":steps,"totalLimit":total,
            "shared":"Topic and design visible to every participating project. Each receives only its own task. The last project checks temporary snapshots of the delivered commits on this device."}));
        Ok((body, preview))
    }
    fn interface_preview(&self, b: &V, space: &str) -> Result<(V, V)> {
        check!(
            self.scope["kind"] == "space",
            403,
            "Open the shared workspace to publish an interface."
        );
        let provider = self.writer(b.s("provider"))?;
        check!(
            provider["role"] == "manager",
            403,
            "Only a provider manager can publish an interface."
        );
        in_space(provider, space)?;
        let target = slug(b.s("consumer"))?;
        let withdraw = b["action"] == "withdraw";
        check!(
            provider["id"] != target
                && (withdraw
                    || self
                        .projects
                        .iter()
                        .any(|p| p["id"] == target && p["spaces"].strings().contains(&space))),
            403,
            "Choose a different consumer in this workspace."
        );
        let previous = self.c.fetch(&client::query(
            "/api/interfaces",
            &json!({"provider":provider["id"],"consumer":target,"manage":1}),
        ))?;
        let mut body = json!({"space":space,"provider":provider["id"],"consumer":target,"version":previous["version"],"revoke":withdraw});
        if !withdraw {
            body.merge(json!({"contract":field(&b["contract"],1200,1)?,"requests":b.b("requests")}))
        }
        Ok((body.clone(), body))
    }
    pub(super) fn coordinate(&mut self, b: &V) -> Result<V> {
        let action = b.s("action");
        let turn = self.latest()?;
        if action == "confirm" {
            return self.confirm_coordination(&turn);
        }
        if action == "attest" {
            let t = self.ticket(&ticket_id(b.s("id"))?)?;
            check!(
                t["state"] == "delivered"
                    && t.has("evidence")
                    && self.writer(t.s("project"))?["role"] == "manager",
                403,
                "A project manager must confirm the delivered commit."
            );
            let body = json!({"id":t["id"],"rev":t["rev"],"stage":choice(b.s("stage"),&["merged","published","deployed"])?,
                "reference":field(&b["reference"],100,1)?,"sha":t["evidence"]["sha"]});
            let key = key_for(&json!({"action":action,"body":body}).to_string());
            self.preview_share(&turn, &key, action, V::Null)?;
            self.pending_coord =
                json!({"key":key,"body":body,"action":action,"start":false,"settings":[]});
            return Ok(
                json!({"action":action,"preview":body.with(select(&t,&["project"])),
                "reply":"Show the exact commit, milestone and receipt. This records a human attestation and can release dependencies. It runs no deployment. Ask for explicit confirmation before coordinate confirm."}),
            );
        }
        let single = self.scope["kind"] == "project";
        check!(
            !single || matches!(action, "request" | "interfaces"),
            403,
            "Open the shared workspace to coordinate projects."
        );
        let space = field(self.scope.get("space").unwrap_or(&b["space"]), 60, 1)?;
        if action == "interfaces" {
            let consumer = if single {
                self.scope.s("project")
            } else {
                b.s("consumer")
            };
            in_space(self.writer(consumer)?, space)?;
            if b.has("provider") {
                slug(b.s("provider"))?;
            }
            let cards = self.c.fetch(&client::query(
                "/api/interfaces",
                &json!({"consumer":consumer,"provider":b["provider"]}),
            ))?;
            return Ok(V::Array(
                cards
                    .list()
                    .iter()
                    .filter(|c| c["space"] == space)
                    .map(|c| {
                        if b.has("provider") {
                            c.clone()
                        } else {
                            select(c, &["provider", "requests", "version"])
                        }
                    })
                    .collect(),
            ));
        }
        self.check(&turn)?;
        let (body, preview) = match action {
            "request" => self.request_preview(b, space)?,
            "plan" => self.plan_preview(b, space, &turn)?,
            "publish" | "withdraw" => self.interface_preview(b, space)?,
            _ => return Err(fault(400, "Unknown workspace action")),
        };
        check!(
            units(&preview.to_string()) < 5350,
            400,
            "Shorten the proposed brief so it can be shown in full."
        );
        let start = action == "plan" && b.b("start");
        let key = key_for(
            &json!({"action":action,"body":body,"start":start,"preview":preview}).to_string(),
        );
        let jobs = body["tasks"].list().len();
        self.preview_share(&turn, &key, action, json!({"jobs":jobs,"starts":start}))?;
        let settings = if start {
            settings(&self.c, &body)?
        } else {
            vec![]
        };
        self.pending_coord =
            json!({"key":key,"body":body,"action":action,"start":start,"settings":settings});
        Ok(json!({"action":action,"preview":preview,"reply":HINT}))
    }
}
