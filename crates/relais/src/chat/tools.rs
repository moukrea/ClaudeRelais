use super::{
    heard::{ended, gist, missed},
    *,
};
use crate::{
    backlog,
    commands::output,
    handover::touches,
    mcp::{self, Mcp},
};

fn schemas() -> &'static V {
    static DATA: OnceLock<V> = OnceLock::new();
    DATA.get_or_init(|| {
        serde_json::from_str(include_str!("../../resources/tools.json"))
            .expect("built-in tool schemas")
    })
}
/// Part of the tool itself: a conversation can write a list without opening
/// the skill, and then made one ticket of each change.
fn few_tickets() -> String {
    format!("For work left to run without the person, draft few tickets: each one is a new session that reads the project again. Put together what changes the same files or follows from one another, however long: a ticket holds {REQUEST_CHARS} characters and {SCOPE_PATHS} files. Separate what can run side by side on other files, waits for a date or a person, or was asked for one by one.")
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
/// What the model reads of a ticket that is there, and that something kept from
/// starting: without it, the same ticket would be written again.
fn refused(e: anyhow::Error) -> String {
    format!("Saved, not started: {}", local_error(&e.to_string()))
}
/// What the model reads of a ticket that is saved and not started.
fn kept(first: &str) -> String {
    if first.is_empty() {
        return "Saved. Wait for the user to request a start in chat.".into();
    }
    format!("Saved, not started: this message already started {first}. Say so, and start it when they ask.")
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
/// Whether the first call in the worktree of a message can open its ticket. The
/// words of the person are what it holds: on a shared server, others would read
/// them there.
pub(crate) fn opens(state: &crate::config::State, project: &str) -> Result<bool> {
    let own = read_settings(state.profile_path(), V::Null)?;
    if !own.s("url").is_empty() {
        return Ok(false);
    }
    let recipe = state.recipe(project)?;
    let checks = ["check", "regression"].map(|key| recipe.s(key));
    let names = ["commitSubject", "branchName"].map(|key| recipe.s(key));
    // Only `draft` says what a project without checks lacks, and takes the
    // reference that such a name needs.
    Ok(crate::agent::plain(&V::Null, &recipe)
        && checks.iter().any(|command| !command.is_empty())
        && !names.iter().any(|name| name.contains("{external}")))
}
/// What a ticket is about, in the words of the person: their message, after the
/// proposal it answers or the order it adds to. Their last words take their room
/// first.
fn words(proposed: &str, turn: &V) -> String {
    let proposal = match proposed {
        "" => String::new(),
        text => format!("Proposed to them just before:\n{text}"),
    };
    let mut room = REQUEST_CHARS;
    let mut parts = vec![];
    for said in [turn.s("said"), turn.s("order"), &proposal] {
        let part = excerpt(said.trim(), room);
        if !part.is_empty() {
            room = room.saturating_sub(units(part) + 2);
            parts.push(part)
        }
    }
    parts.reverse();
    parts.join("\n\n")
}
/// The project of the folder they work in, when a command can open the ticket of
/// this message there. What only `draft` can say goes through it.
pub(crate) fn lean(state: &crate::config::State, cwd: &Path, turn: &V) -> Result<Option<String>> {
    if turn.b("delegate") || turn.b("special") {
        return Ok(None);
    }
    let Some(id) = state.project_at(cwd)? else {
        return Ok(None);
    };
    Ok(opens(state, &id)?.then_some(id))
}
/// The same for the rules of a ticket done here: said in full to the first one
/// of each project, as long as the conversation holds them.
pub(crate) fn rules(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.briefed", key_for(session)))
}
pub(crate) fn briefed(folder: &Path, session: &str, project: &str) -> bool {
    fs::read_to_string(rules(folder, session))
        .is_ok_and(|told| told.lines().any(|id| id == project))
}
/// What an opening has to tell the conversation, until one of its own calls has
/// brought it back: a hook may be cut short, or run for a subagent.
pub(crate) fn untold(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.untold", key_for(session)))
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
            let desc = match name.as_str() {
                "draft" => format!("{desc} {}", few_tickets()),
                _ => desc.to_owned(),
            };
            // All of them are looked up when needed. One tool loaded from the
            // start would change what comes first in every request, and the
            // cache shared with the other sessions of Claude Code is lost.
            tools.push(mcp::tool(name, &desc, props, &t["required"].strings()))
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
                crate::mcp::OPEN => return self.open(b),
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
            "draft" => {
                // From here on, this conversation has the tool at hand.
                let _ = fs::write(drafted(&self.folder, &self.session), "");
                self.draft(b, form)
            }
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
    fn check_start(&self, b: &V, turn: &V, queue: bool) -> Result<()> {
        if b.b("start") {
            check!(
                !turn.b("live"),
                403,
                "Open no ticket: edit the project folder itself, as they asked."
            );
            check!(
                self.delegate && starts(turn),
                403,
                "This message does not authorise a run."
            );
            if queue {
                self.current(turn)?
            } else {
                self.check(turn)?
            }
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
        let both = files.iter().find(|file| touches(file, &scope));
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
    /// The worktree a message was told of does not exist yet. The first call that
    /// names it opens the ticket, before it runs: the model has nothing to ask
    /// for, and nothing to write twice. An error stops that call.
    fn open(&mut self, b: &V) -> Result<V> {
        let turn = self.latest()?;
        let (path, link) = (Path::new(b.s("path")), git::alias(&self.c, &turn));
        if b["session_id"] != self.session {
            check!(path.exists(), 409, "This copy of the conversation opens no ticket: Relais follows the one in the window. Tell the person.");
            return Ok(json!({}));
        }
        if path != link {
            check!(
                path.exists(),
                409,
                "Another message came since. Read it, then begin with the path it names."
            );
            return Ok(json!({}));
        }
        let title = one_line(b.s("title"), 180);
        if link.is_symlink() {
            // Calls leave together: the one with the title may come second.
            if !title.is_empty() {
                let soon = Duration::from_secs(5);
                let first = self.untitled.take().filter(|(_, at)| at.elapsed() < soon);
                if let Some((id, _)) = first {
                    self.entitle(&id, &title, "")?
                }
            }
            return Ok(json!({}));
        }
        let first = self.first(&turn);
        if !first.is_empty() {
            let t = self.ticket(&first).unwrap_or_default();
            let place = if t["route"] == "here" {
                git::read(&self.c, &first).unwrap_or_default()
            } else {
                V::Null
            };
            let place = match place.s("path") {
                "" => String::new(),
                path => format!(", in {path}"),
            };
            return Err(fault(409, format!("This message already started {first}{place}. For another job call draft: it is saved for later.")));
        }
        // A missing dependency or too many jobs stopped it halfway: the same
        // command takes the same ticket up once that is put right, even after
        // their next message, which names the same place.
        let missed = missed(&self.folder, &self.session);
        let left = read_json(&missed, V::Null)?;
        let again = (left["path"] == b["path"])
            .then(|| self.ticket(left.s("id")).ok())
            .flatten()
            .filter(|t| t["route"] == "here" && matches!(t.s("state"), "open" | "paused"));
        // The new work starts from what the same message approves. Calls that
        // leave together have not read it yet. After that, an approval that no
        // longer applies must not hold the work back.
        let approved = self.grant(&turn.clone().with(json!({"yes":true})));
        if turn.b("next") && !approved.exists() {
            let told = self.waited.as_ref().filter(|(n, _)| *n == turn.s("nonce"));
            if told.is_none_or(|(_, at)| at.elapsed() < Duration::from_secs(1)) {
                if told.is_none() {
                    self.waited = Some((turn.s("nonce").to_owned(), Instant::now()))
                }
                return Err(fault(409, "This message also approves what was shown. Call respond first, then run this again: the new work starts from it."));
            }
        }
        let Some(project) = lean(&self.c, &self.cwd, &turn)? else {
            return Err(fault(
                409,
                "Call draft first: it opens this worktree. Then run this again.",
            ));
        };
        let proposed = self.proposed(&turn)?;
        let words = words(&proposed, &turn);
        let named = !title.is_empty();
        let title = if named {
            title
        } else {
            // "Yes, go ahead" names nothing: what it accepts does.
            let accepted = turn.b("agreed").then(|| gist(&proposed)).flatten();
            let said = turn.s("said").trim();
            let first = said.lines().next().unwrap_or(&words);
            accepted.unwrap_or_else(|| one_line(first, 100))
        };
        let retried = again.is_some();
        let mut opened = String::new();
        let done = match again {
            Some(t) => self
                .spend(&turn, &t)
                .and_then(|_| self.start(&t, &turn, json!({}), None)),
            None => self.draft(
                &json!({"project":project,"title":title,"criteria":words,"scope":[],"proof":"command","route":"here","start":true}),
                None,
            ),
        };
        let done = done.and_then(|done| {
            if done["worktree"].is_string() {
                return Ok(done);
            }
            // It is saved, and this message may still start it: its name comes
            // first in what was said of it.
            let said = done.text();
            opened = said.split(' ').next().unwrap_or_default().to_owned();
            Err(fault(409, said))
        });
        let done = match done {
            Ok(done) => done,
            Err(e) => {
                let first = self.first(&turn);
                let id = if first.is_empty() { opened } else { first };
                let t = self.ticket(&id).unwrap_or_default();
                if t["route"] == "here" && matches!(t.s("state"), "open" | "paused") {
                    write_json(&missed, &json!({"id":id,"path":b["path"]}))?;
                    self.release(&turn, &t)
                }
                return Err(e);
            }
        };
        crate::ipc::forget(&missed);
        let id = done.s("id").to_owned();
        if named && retried {
            self.entitle(&id, &title, "")?
        } else if !named {
            let mut w = git::read(&self.c, &id)?;
            w["untitled"] = json!(true);
            git::save(&self.c, &w)?
        }
        self.untitled = (!named).then(|| (id.clone(), Instant::now()));
        let checks = done["automaticChecks"].strings().join(", ");
        let mut parts = vec![format!(
            "Relais · {id} is open: this worktree, {}, at {}.",
            done.s("worktree"),
            cut(done.s("base"), 12)
        )];
        if !checks.is_empty() {
            parts.push(format!("Relais runs {checks}."))
        }
        for key in ["notice", "dependencies", "instruction"] {
            if !done.s(key).is_empty() {
                parts.push(done.s(key).to_owned())
            }
        }
        if !named {
            parts.push(self.named(&project)?.to_owned())
        }
        atomic(untold(&self.folder, &self.session), parts.join(" "))?;
        Ok(json!({}))
    }
    /// The proposal a message accepts, as the last reply made it.
    fn proposed(&self, turn: &V) -> Result<String> {
        if !turn.b("offered") || !turn.b("answers") {
            return Ok(String::new());
        }
        let end = read_json(ended(&self.folder, &self.session), V::Null)?;
        let same = end["turn"] == turn["previous"];
        Ok(if same { end.s("said").trim() } else { "" }.to_owned())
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
        let ours = self.by_itself(b, &project)?;
        let (first, queue) = self.place(b, &b["title"], &project, &turn, ours)?;
        let start = b.b("start") && !queue && first.is_empty();
        if start || queue {
            self.check_start(b, &turn, queue)?;
            self.check_shown(b, &project, &turn)?
        }
        self.check_deps(b)?;
        let mut data = spec(b, FIELDS);
        if snapped && hint["project"] == project {
            data["scope"] = json!([hint["file"]])
        }
        if snapped && !b.has("route") {
            data["route"] = json!("express")
        } else if start && ours {
            data["route"] = json!("here")
        }
        data.merge(json!({"project":project,"origin":format!("prompt-{}",turn.s("hash")),"topic":self.subject(b,&b["title"])?,"keepTests":turn.b("keepTests")}));
        keep_tests(&mut data, turn.b("keepTests"), &V::Null);
        let t = self.c.create(data)?;
        if t["topic"] != self.topic {
            alerts::follow(&self.folder, t.s("topic"), true, &self.session)?;
        }
        let edit = if start {
            short::inline(&self.c, &t, &turn, b)?
        } else {
            V::Null
        };
        self.remember(&t, &turn, edit)?;
        let how = if start {
            let job = json!({"id":t["id"],"background":b.b("background")});
            match self.dispatch(&job, form) {
                Err(e) => self.unstarted(&t, e)?,
                done => return done,
            }
        } else if queue {
            self.line_up(&t, &turn)?
        } else {
            kept(&first)
        };
        Ok(json!(format!("{} · {how}", summary(&t))))
    }
    /// The same for a start that was refused. What went wrong once the work had
    /// begun stays an error.
    fn unstarted(&self, t: &V, e: anyhow::Error) -> Result<String> {
        let id = t.s("id");
        let waits = |t: V| t["state"] == "open" && !self.workers.contains_key(id);
        if self.ticket(id).is_ok_and(waits) {
            Ok(refused(e))
        } else {
            Err(e)
        }
    }
    /// Whether this conversation does such a ticket itself. Left to an agent, the
    /// work would be read again from the start by someone else.
    fn by_itself(&self, b: &V, project: &str) -> Result<bool> {
        let asked = ["route", "model", "effort", "before", "assignee"];
        Ok(b["route"] == "here"
            || self.at_end
                && b["proof"] != "report"
                && !b.b("background")
                && !asked.iter().any(|k| b.has(k))
                && crate::agent::plain(b, &self.c.recipe(project)?))
    }
    /// Where a ticket goes that this message wants started: the job it has
    /// already started, if that is another one, and whether this one joins the
    /// list. A message starts one job at once. What a team is offered, or what
    /// someone else is given, starts in its turn on their devices. So does the
    /// rest here, where the list goes on by itself, and even the first job when
    /// this machine has no place for its agent. Elsewhere it is kept, and the
    /// model has nothing to write again. The same job is not kept twice.
    fn place(
        &self,
        b: &V,
        title: &V,
        project: &str,
        turn: &V,
        ours: bool,
    ) -> Result<(String, bool)> {
        if !b.b("start") || !starts(turn) {
            return Ok(Default::default());
        }
        let first = self.first(turn);
        let begun = !first.is_empty();
        let other = begun && self.ticket(&first).is_ok_and(|t| t["title"] != *title);
        let first = if other { first } else { String::new() };
        let alone = if begun {
            other && self.c.recipe(project)?.b("autoStart")
        } else {
            !ours && self.crowded(project, false)?
        };
        let team = b.has("assignee") && !self.c.local();
        let queue = alone || team && b["assignee"] != self.c.me()?["actor"]["account"];
        Ok((first, queue))
    }
    /// Asks for the start of a ticket that was just written. The model reads
    /// once how to see what becomes of them all.
    fn line_up(&mut self, t: &V, turn: &V) -> Result<String> {
        let told = |d: &V| d["nonce"] == turn["nonce"] && d.b("queued");
        let again = self.drafts.values().any(told);
        let asked = match backlog::ask(&self.c, t, true) {
            Ok(asked) => asked,
            Err(e) => return Ok(refused(e)),
        };
        self.queued(turn, t)?;
        self.remember(&asked, turn, V::Null)?;
        self.drafts.entry(t.s("id").to_owned()).or_default()["queued"] = json!(true);
        Ok(if again {
            "Start asked for.".into()
        } else {
            "Start asked for: it goes in its turn, after what it depends on. Once all are written, read workspace queue and tell them what starts, what waits for what and what is missing.".into()
        })
    }
    /// A change of the request withdraws the start that was asked for. What a
    /// message still corrects in its own tickets asks for it again: nobody may
    /// be there to say yes, and the rest of the list waits for them.
    fn edit(&mut self, b: &V) -> Result<V> {
        let t = self.ticket(b.s("id"))?;
        self.project_id(&t["project"], true)?;
        self.check_deps(b)?;
        let turn = self.latest()?;
        let mut changes = spec(b, FIELDS);
        keep_tests(&mut changes, turn.b("keepTests") || t.b("keepTests"), &t);
        let own = self.wrote(&t, &turn);
        let next = self.c.change(&t, "edit", changes)?;
        self.rewrote(&t, &next);
        self.focus(&next, &turn)?;
        if next["state"] != "open" || !t.b("started") || next.b("started") {
            return Ok(json!(summary(&next)));
        }
        let how = if own && starts(&turn) {
            self.line_up(&next, &turn)?
        } else {
            "The change withdrew its start. Say so, and launch it again if they want.".into()
        };
        Ok(json!(format!("{} · {how}", summary(&next))))
    }
    fn bundle(&mut self, b: &V) -> Result<V> {
        let project = self.project_id(&b["project"], true)?;
        let turn = self.latest()?;
        let title = &b["tasks"][0]["title"];
        let (before, queue) = self.place(b, title, &project, &turn, false)?;
        let start = b.b("start") && !queue && before.is_empty();
        if start || queue {
            self.check_start(b, &turn, queue)?
        }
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
        let notice = if start {
            let job = json!({"id":first["id"],"background":b.b("background")});
            match self.dispatch(&job, None) {
                Err(e) => Some(self.unstarted(first, e)?),
                done => return done,
            }
        } else if queue {
            Some(self.line_up(first, &turn)?)
        } else {
            (!before.is_empty()).then(|| kept(&before))
        };
        Ok(
            json!({"id":first["bundle"],"steps":page["tickets"].list().iter().map(summary).collect::<Vec<_>>(),
                "notice":notice}).compact(),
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
