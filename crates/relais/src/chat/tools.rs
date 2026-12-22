use super::*;
use crate::{
    commands::output,
    mcp::{self, Mcp},
};

fn schemas() -> &'static V {
    static DATA: OnceLock<V> = OnceLock::new();
    DATA.get_or_init(|| {
        serde_json::from_str(include_str!("../../resources/tools.json"))
            .expect("built-in tool schemas")
    })
}
pub(super) fn select(obj: &V, names: &[&str]) -> V {
    let mut out = json!({});
    if let Some(fields) = obj.as_object() {
        for (k, v) in fields {
            if names.contains(&k.as_str()) {
                out[k] = v.clone()
            }
        }
    }
    out
}
pub(super) fn summary(t: &V) -> String {
    let mut parts = vec![t.s("id").to_owned(), t.s("project").to_owned()];
    if t["topic"] != "General" {
        parts.push(t.s("topic").into())
    }
    if t.has("workspacePlan") {
        let p = &t["workspacePlan"];
        parts.push(format!("{} {}/{}", p.s("id"), p.i("position"), p.i("size")))
    }
    parts.push(output::label("state", t.s("state")).into());
    parts.push(t.s("title").into());
    if let Some(kind) = t["point"]["kind"].as_str() {
        parts.push(kind.into())
    }
    if t.has("claim") {
        parts.push(format!(
            "{} @ {}",
            t["claim"].s("account"),
            t["claim"].s("label")
        ))
    } else if t.has("assignee") {
        parts.push(format!("→ {}", t.s("assignee")))
    }
    if t.i("blocked") > 0 || t.b("blocked") {
        parts.push("blocked".into())
    }
    if t.i("priority") > 0 {
        parts.push(format!("P{}", t.i("priority")))
    }
    parts.join(" · ")
}
fn keep_tests(b: &mut V, keep: bool, current: &V) {
    if keep {
        b["keepTests"] = json!(true);
        if b["proof"] == "tests" || !b.has("proof") && current["proof"] == "tests" {
            b["proof"] = json!("command")
        }
    }
}
/// What a call says of a ticket. A folder pattern costs no second call.
fn spec(b: &V, names: &[&str]) -> V {
    let mut data = select(b, names);
    if b["scope"].is_array() {
        data["scope"] = folders(&b["scope"])
    }
    data
}
const FIELDS: &[&str] = &[
    "title",
    "criteria",
    "scope",
    "proof",
    "route",
    "depends",
    "conditions",
    "uses",
    "topic",
    "risk",
    "priority",
    "assignee",
    "external",
    "model",
    "effort",
];
/// Left by the first ticket of a conversation, until a summary takes the place
/// of its tools too.
pub(crate) fn drafted(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.drafted", key_for(session)))
}
impl Conversation {
    pub fn tools(&self) -> Result<Vec<V>> {
        let setup = self.delegate && self.can_link()?;
        let write = setup || self.projects.iter().any(|p| p["role"] != "reader");
        let share = self.scope.has("space")
            || setup
            || self.projects.iter().any(|p| !p["spaces"].list().is_empty());
        let access = setup
            || !self.c.url().is_empty()
            || self.projects.iter().any(|p| p["role"] == "manager");
        let mut tools = vec![];
        for (name, t) in schemas().as_object().unwrap() {
            let allowed = match name.as_str() {
                "status" | "ticket" | "workspace" | "note" => true,
                "link" => setup,
                "coordinate" => write && self.delegate && share,
                "access" => write && self.delegate && access,
                "draft" | "edit" | "bundle" => write,
                "dispatch" | "respond" | "manage" => write && self.delegate,
                _ => false,
            };
            if !allowed {
                continue;
            }
            let mut props = t["properties"].clone();
            let mut desc = t.s("description");
            if name == "coordinate" && self.scope["kind"] == "project" {
                // The project cannot publish or launch a whole workspace plan.
                // Keep those schemas out of every single-project request.
                props.without(&["tasks", "consumer", "requests", "contract", "design"]);
                if self.scope.has("space") {
                    props.without(&["space"]);
                }
                if self.projects.iter().any(|p| p["role"] == "manager") {
                    props["action"]["enum"] = json!(["interfaces", "request", "attest", "confirm"]);
                    desc="Read interfaces or request a provider change for a ticket (start resumes it after delivery). Attest only an existing milestone with a human reference. Preview then confirm on the next explicit yes.";
                } else {
                    props.without(&["reference", "stage"]);
                    props["action"]["enum"] = json!(["interfaces", "request", "confirm"]);
                    desc="Read interfaces or request a provider change for a ticket (start resumes it after delivery). Preview then confirm on the next explicit yes.";
                }
            }
            if !self.delegate && matches!(name.as_str(), "draft" | "bundle") {
                props.without(&["start", "background", "before", "after"]);
                if name == "draft" {
                    desc = "Save a draft without starting it."
                }
            }
            // All of them are looked up when needed. One tool loaded from the
            // start would change what comes first in every request, and the
            // cache shared with the other sessions of Claude Code is lost.
            tools.push(mcp::tool(name, desc, props, &t["required"].strings()))
        }
        Ok(tools)
    }
    pub fn rpc(mut self, interactive: bool) -> Result<Mcp> {
        let tools = self.tools()?;
        Mcp::start(tools, interactive, move |name, b, ask| {
            self.follow_window();
            match name {
                crate::mcp::TURN_END => return self.turn_end(b, ask),
                crate::mcp::AT_ONCE => return self.at_once(b),
                _ => {}
            }
            self.call(name, b, Some(ask))
        })
    }
    pub fn call(&mut self, name: &str, b: &V, form: Option<&mut Form>) -> Result<V> {
        match name {
            "status" => self.status(b),
            "ticket" => self.details(b),
            "workspace" => self.workspace(b),
            "note" => {
                let value = field(&b["text"], 3800, 1)?;
                if b.has("topic") {
                    topics::list(
                        &self.c,
                        self.root(),
                        Some(field(&b["topic"], 100, 1)?),
                        Some(value),
                    )?;
                } else {
                    topics::save(&self.folder, &self.topic, value)?;
                }
                Ok(json!("Note saved"))
            }
            "link" => self.link(b),
            "coordinate" => self.coordinate(b),
            "access" => self.access(b),
            "draft" => self.draft(b, form),
            "edit" => self.edit(b),
            "bundle" => self.bundle(b),
            "dispatch" if b.has("ids") => self.group(b),
            "dispatch" => self.dispatch(b, None),
            "respond" => self.respond(b),
            "manage" => self.manage(b, form),
            _ => Err(fault(403, "Tool outside this role")),
        }
    }
    pub(super) fn root(&self) -> &Path {
        self.scope["root"].as_str().map_or(&self.cwd, Path::new)
    }
    pub(super) fn project_id(&self, id: &V, write: bool) -> Result<String> {
        let requested = if id.is_null() || id == "" {
            check!(
                self.projects.len() == 1,
                409,
                "Choose the project that owns this work. Ask if ambiguous."
            );
            self.projects[0].s("id")
        } else {
            field(id, 48, 1)?
        };
        let p = self
            .projects
            .iter()
            .find(|p| p["id"] == requested)
            .ok_or_else(|| fault(403, "Project outside this lead's scope"))?;
        check!(!write || p["role"] != "reader", 403, "Read-only project.");
        Ok(requested.to_owned())
    }
    pub(super) fn ids(&self, b: &V) -> Result<Vec<String>> {
        if !b.s("project").is_empty() {
            return Ok(vec![self.project_id(&b["project"], false)?]);
        }
        Ok(self.projects.iter().map(|p| p.s("id").to_owned()).collect())
    }
    fn check_deps(&self, b: &V) -> Result<()> {
        if b.has("depends") {
            for id in array(&b["depends"], 16, 12)? {
                self.get(&id)?;
            }
        }
        Ok(())
    }
    fn check_start(&self, b: &V, turn: &V) -> Result<()> {
        if b.b("start") {
            check!(
                !turn.b("live"),
                403,
                "They want no commit: open no ticket, edit the project folder itself."
            );
            check!(
                self.delegate && starts(turn),
                403,
                "This message does not authorise a run."
            );
            self.check(turn)?;
        }
        Ok(())
    }
    /// Words that follow a delivery and touch the same files most often correct
    /// it. A second ticket would start without that change, then conflict with
    /// it. Said once: a separate job goes through when it is asked for again.
    /// Drafts that leave in one request have not read it yet.
    fn check_shown(&self, b: &V, project: &str, turn: &V) -> Result<()> {
        let p = read_json(&self.announced, V::Null)?;
        let id = p.s("id");
        if p["kind"] != "delivery"
            || id.is_empty()
            || p["turn"] != turn["previous"]
            || p["warned"]["turn"] == turn["nonce"] && now() - p["warned"].i("at") > 1000
            || turn.has("decision")
        {
            return Ok(());
        }
        let t = self.ticket(id)?;
        let scope = folders(&b["scope"]);
        let files = t["evidence"]["files"].strings();
        let both = files.iter().find(|file| in_scope(file, &scope));
        let (Some(file), true) = (both, t["state"] == "approval" && t["project"] == project) else {
            return Ok(());
        };
        write_json(
            &self.announced,
            &p.clone()
                .with(json!({"warned":{"turn":turn["nonce"],"at":now()}})),
        )?;
        Err(fault(409,format!("{id}, just shown to them, changes {file} too and waits for their answer. If this message corrects or completes it, call respond with that id: the same ticket opens again. If it asks for something separate, call draft again.")))
    }
    fn subject(&self, b: &V, title: &V) -> Result<String> {
        if let Some(topic) = b["topic"].as_str() {
            return Ok(topic.to_owned());
        }
        if self.topic != "General" {
            return Ok(self.topic.clone());
        }
        Ok(excerpt(field(title, 180, 1)?, 100).to_owned())
    }
    fn draft(&mut self, b: &V, form: Option<&mut Form>) -> Result<V> {
        let turn = self.latest()?;
        let hint = &turn["snapshot"];
        let snapped = b.b("start")
            && !b.s("before").is_empty()
            && b["after"].is_string()
            && b["scope"].list().len() == 1
            && hint.is_object()
            && (b["scope"][0] == hint["file"] || b["scope"][0] == hint["requested"]);
        let project = self.project_id(
            if snapped && !b.has("project") {
                &hint["project"]
            } else {
                &b["project"]
            },
            true,
        )?;
        // A message starts one job. What else it asks for is kept, so that the
        // model has nothing to write again. The same job is not kept twice.
        let first = fs::read_to_string(self.grant(&turn))
            .ok()
            .filter(|id| {
                b.b("start")
                    && starts(&turn)
                    && self.ticket(id).is_ok_and(|t| t["title"] != b["title"])
            })
            .unwrap_or_default();
        let start = b.b("start") && first.is_empty();
        if start {
            self.check_start(b, &turn)?;
            self.check_shown(b, &project, &turn)?
        }
        self.check_deps(b)?;
        let mut data = spec(b, FIELDS);
        if snapped && hint["project"] == project {
            data["scope"] = json!([hint["file"]])
        }
        if snapped && !b.has("route") {
            data["route"] = json!("express")
        } else if start
            && self.at_end
            && b["proof"] != "report"
            && !b.b("background")
            && !["route", "model", "effort", "before", "assignee"]
                .iter()
                .any(|k| b.has(k))
            && crate::agent::plain(b, &self.c.recipe(&project)?)
        {
            // Left out, it would start an agent for work this conversation
            // already has in mind.
            data["route"] = json!("here")
        }
        data.merge(json!({"project":project,"origin":format!("prompt-{}",turn.s("hash")),"topic":self.subject(b,&b["title"])?,"keepTests":turn.b("keepTests")}));
        keep_tests(&mut data, turn.b("keepTests"), &V::Null);
        let t = self.c.create(data)?;
        // From here on, this conversation has the tool at hand.
        let _ = fs::write(drafted(&self.folder, &self.session), "");
        if t["topic"] != self.topic {
            alerts::follow(&self.folder, t.s("topic"), true, &self.session)?;
        }
        let edit = if start {
            short::inline(&self.c, &t, &turn, b)?
        } else {
            V::Null
        };
        self.remember(&t, &turn, edit)?;
        if start {
            return self.dispatch(&json!({"id":t["id"],"background":b.b("background")}), form);
        }
        let why = if first.is_empty() {
            "Saved. Wait for the user to request a start in chat.".to_owned()
        } else {
            format!("Saved, not started: this message already started {first}. Say so, and start it when they ask.")
        };
        Ok(json!(format!("{} · {why}", summary(&t))))
    }
    fn edit(&self, b: &V) -> Result<V> {
        let t = self.ticket(b.s("id"))?;
        self.project_id(&t["project"], true)?;
        self.check_deps(b)?;
        let turn = self.latest()?;
        let mut changes = spec(b, FIELDS);
        keep_tests(&mut changes, turn.b("keepTests") || t.b("keepTests"), &t);
        let next = self.c.change(&t, "edit", changes)?;
        self.focus(&next, &turn)?;
        Ok(json!(summary(&next)))
    }
    fn bundle(&mut self, b: &V) -> Result<V> {
        let project = self.project_id(&b["project"], true)?;
        let turn = self.latest()?;
        self.check_start(b, &turn)?;
        check!(
            b["tasks"].is_array() && !self.c.recipe(&project)?.s("regression").is_empty(),
            409,
            "A bundle requires ordered tasks and a configured regression check."
        );
        self.check_deps(b)?;
        let tasks = b["tasks"]
            .list()
            .iter()
            .map(|item| {
                let mut data = spec(
                    item,
                    &[
                        "title", "criteria", "scope", "risk", "proof", "model", "effort",
                    ],
                );
                keep_tests(&mut data, turn.b("keepTests"), &V::Null);
                data
            })
            .collect::<Vec<_>>();
        let data=json!({"project":project,"design":b["design"],"depends":b["depends"],"tasks":tasks,"topic":self.subject(b,&b["tasks"][0]["title"])?}).compact();
        let page = self.c.post("/api/bundles", &data)?;
        let first = &page["tickets"][0];
        if first["topic"] != self.topic {
            alerts::follow(&self.folder, first.s("topic"), true, &self.session)?;
        }
        self.remember(first, &turn, V::Null)?;
        if b.b("start") {
            return self.dispatch(
                &json!({"id":first["id"],"background":b.b("background")}),
                None,
            );
        }
        Ok(
            json!({"id":first["bundle"],"steps":page["tickets"].list().iter().map(summary).collect::<Vec<_>>()}),
        )
    }
    fn details(&mut self, b: &V) -> Result<V> {
        let id = ticket_id(b.s("id"))?;
        if self.delegate && b.b("wait") {
            return self.observe(&id, &self.latest()?, true, None);
        }
        let details = self.get(&id)?;
        let t = &details["ticket"];
        if self.delegate {
            let turn = self.latest()?;
            if matches!(
                t["point"].s("kind"),
                "question" | "delivery" | "plan" | "request"
            ) || t["state"] == "review" && t["point"]["kind"] == "return"
            {
                return self.show(t, &turn, b.b("openReview"), None);
            }
            self.focus(t, &turn)?;
        }
        let notes = details["events"]
            .list()
            .iter()
            .filter(|e| e["action"] == "note")
            .take(3)
            .collect::<Vec<_>>();
        let e = &t["evidence"];
        let out = select(
            t,
            &[
                "id",
                "project",
                "title",
                "criteria",
                "scope",
                "proof",
                "risk",
                "model",
                "effort",
                "assignee",
                "priority",
                "started",
                "state",
                "bundle",
                "step",
                "depends",
                "conditions",
                "milestones",
                "uses",
                "topic",
                "workspacePlan",
                "design",
                "outside",
                "needsAccess",
                "blocked",
                "plan",
                "findings",
                "point",
                "delivery",
                "link",
                "usage",
            ],
        );
        Ok(out.with(json!({"holder":t["claim"]["label"],"peers":e["peers"],"followups":details["followups"],"summary":e["summary"],
            "sha":e["sha"],"checks":e["gates"],"commands":e["commands"],"fromChat":e["inline"],"notes":notes})).with(self.yours(t)?).compact())
    }
}
