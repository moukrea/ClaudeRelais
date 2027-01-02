use super::{heard::signed, *};
use crate::{agent::TOGETHER, backlog, commands::output};
/// A commit that nothing named yet, or that adds to another, takes its title
/// from the words that end the work.
const NAMED: &str = "Make the last line of your reply “Commit: <title>”, for this commit alone.";
const CALLED: &str = "Make the last line of that text “Commit: <title>”, for this commit alone.";
/// A job that was just started has its ticket within that time, or has ended.
const BEGINS: Duration = Duration::from_secs(20);
/// The whole message is the correction: no other call has to carry a part.
pub(super) const ALL: &str = "All this message asks belongs to this ticket, even beyond its criteria: do not call respond, draft or edit for it.";
/// Whoever does the work here can still settle this.
pub(super) fn handed_back(e: &anyhow::Error) -> bool {
    let why = e.to_string();
    ["Failed check", git::CONFLICT, git::STAYS]
        .iter()
        .any(|k| why.starts_with(tr(k)))
}
impl Conversation {
    pub(super) fn observe(
        &mut self,
        id: &str,
        turn: &V,
        wait: bool,
        ask: Option<&mut Form>,
    ) -> Result<V> {
        let job = self.workers.get(id);
        let code = if let Some(done) = job {
            done.wait(if wait {
                Duration::from_secs(45)
            } else {
                Duration::ZERO
            })
        } else {
            if wait && jobs::running(&self.c, id)?.is_object() {
                jobs::wait_idle(&self.c, id, Duration::from_secs(44))?
            }
            None
        };
        if code.is_some() {
            self.workers.remove(id);
        }
        let mut t = self.ticket(id)?;
        if t.has("bundle") {
            let page = self
                .c
                .list(json!({"bundle":t["bundle"],"project":t["project"]}))?;
            let items = page["tickets"].list();
            if let Some(step) = items
                .iter()
                .find(|t| t["state"] != "delivered")
                .or_else(|| items.last())
            {
                t = step.clone()
            }
        }
        let mut data = self.show(&t, turn, false, if code == Some(0) { ask } else { None })?;
        if code.is_some_and(|s| s != 0) {
            data["error"]=json!("Job interrupted or refused. Check commands, budget and dependencies. No automatic retry.");
            // The launcher's last words say why: a limit, a budget, a missing check.
            let log = std::fs::read_to_string(jobs::dir(&self.c, id)?.join("launcher.log"))
                .unwrap_or_default();
            if let Some(line) = log.lines().rev().map(str::trim).find(|l| !l.is_empty()) {
                data["reason"] = json!(line.chars().take(300).collect::<String>());
            }
        } else if (self.workers.contains_key(id) || jobs::running(&self.c, t.s("id"))?.is_object())
            && !t.has("point")
            && t["state"] != "delivered"
        {
            data.merge(json!({"pending":true,"notice":"Still running. Return control to the user. Relais will notify them. Do not poll, send messages to other sessions or start another job."}));
        } else {
            data.merge(self.yours(&t)?)
        }
        Ok(data)
    }
    /// A ticket starts from a commit of its base. What else their folder holds
    /// is not in its worktree, and nothing there tells the model.
    fn lacks(&self, t: &V, w: &V) -> Result<Option<String>> {
        if git::opens(w) {
            return Ok(None);
        }
        let head = git::at(Path::new(w.s("path")), "HEAD")?;
        let dir = self.c.project_path(t.s("project"))?;
        let (count, branch, files) = git::missing(&dir, &head)?;
        let mut parts = vec![];
        if !count.is_empty() {
            let on = if branch.is_empty() {
                "a detached commit".into()
            } else {
                one_line(&branch, 80)
            };
            let commits = if count == "1" { "commit" } else { "commits" };
            parts.push(format!("Their folder is on {on}, with {count} {commits} this worktree does not have. If the request is about that work, say so and ask before you change anything."))
        }
        if !files.is_empty() {
            let names = files.iter().take(3).map(|file| one_line(file, 80));
            let names = names.collect::<Vec<_>>().join(", ");
            let more = match files.len() - files.len().min(3) {
                0 => String::new(),
                more => format!(" and {more} more"),
            };
            parts.push(format!("Not committed in their folder, so not in this worktree: {names}{more}. If the request is about them, copy them in first."))
        }
        Ok((!parts.is_empty()).then(|| parts.join(" ")))
    }
    pub(super) fn runnable(&self, t: &V) -> Result<()> {
        self.writable(t)?;
        check!(
            matches!(t.s("state"), "open" | "paused")
                && t["point"]["kind"] != "request"
                && !t.b("needsAccess")
                && t.i("blocked") == 0
                && !t.b("blocked"),
            409,
            "Ticket is not ready. Check its state and prerequisites."
        );
        check!(
            !t.has("claim") || t["claim"]["device"] == self.c.device(),
            409,
            "Its work is on another device. If they want it to go on, manage launch asks that device."
        );
        check!(
            jobs::running(&self.c, t.s("id"))?.is_null(),
            409,
            "Already in progress. Wait for the result."
        );
        Ok(())
    }
    /// No place is left for an agent, on this machine or in the project, whose
    /// list goes on by itself: what is asked for starts there in its turn.
    pub(super) fn crowded(&self, project: &str, full: bool) -> Result<bool> {
        Ok(self.c.recipe(project)?.b("autoStart") && (full || jobs::room(&self.c)? <= 0))
    }
    fn protect_tests(&self, t: &V) -> Result<V> {
        let tasks = if t.has("bundle") {
            let page = self
                .c
                .list(json!({"bundle":t["bundle"],"project":t["project"]}))?;
            page["tickets"]
                .list()
                .iter()
                .filter(|s| s.i("step") >= t.i("step"))
                .cloned()
                .collect::<Vec<_>>()
        } else {
            vec![t.clone()]
        };
        check!(
            tasks
                .iter()
                .any(|s| s["id"] == t["id"] && s["rev"] == t["rev"]),
            409,
            "Ticket changed before dispatch."
        );
        let mut ticket = t.clone();
        for step in &tasks {
            if step.b("keepTests") {
                continue;
            }
            let proof = if step["proof"] == "tests" {
                "command"
            } else {
                step.s("proof")
            };
            let next = self
                .c
                .change(step, "edit", json!({"keepTests":true,"proof":proof}))?;
            if step["id"] == t["id"] {
                ticket = next
            }
        }
        Ok(ticket)
    }
    pub(super) fn start(
        &mut self,
        t: &V,
        turn: &V,
        options: V,
        ask: Option<&mut Form>,
    ) -> Result<V> {
        self.runnable(t)?;
        let keep_tests = options["keepTests"]
            .as_bool()
            .unwrap_or(turn.b("keepTests"));
        let t = if keep_tests && (!t.b("keepTests") || t.has("bundle")) {
            self.protect_tests(t)?
        } else {
            t.clone()
        };
        let id = t.s("id");
        // Without it, agents run as Claude Code does by default.
        let _ = crate::agent::remember(&self.c, std::slice::from_ref(&t), &self.session);
        if t["route"] == "here" {
            let done = self.here(&t, turn, options.b("correction"));
            let same = |now: V| now["rev"] == t["rev"];
            if done.is_err() && self.ticket(id).is_ok_and(same) {
                self.unspent(turn, &t)
            } else {
                self.drafts.remove(id);
            }
            return done;
        }
        if !options.b("retry") && self.crowded(t.s("project"), t.b("busy"))? {
            return self
                .launched(std::slice::from_ref(&t))
                .inspect_err(|_| self.unspent(turn, &t));
        }
        let draft = self.drafts.get(id).cloned().unwrap_or_default();
        let edit = if draft["nonce"] == turn["nonce"] && draft["rev"] == t["rev"] {
            &draft["edit"]
        } else {
            &V::Null
        };
        let opts=json!({"retry":options.b("retry"),"bundle":t.has("bundle"),"budget":options["budget"],"edit":edit}).compact();
        let launched = self
            .c
            .project_path(t.s("project"))
            .and_then(|cwd| jobs::launch(&self.c, &t, Some(&cwd), &opts));
        let task = match launched {
            Ok(task) => task,
            Err(e) => {
                self.unspent(turn, &t);
                return Err(e);
            }
        };
        self.drafts.remove(id);
        self.workers
            .retain(|_, done| done.wait(Duration::ZERO).is_none());
        for key in ["id", "bundle"] {
            if let Some(name) = t[key].as_str() {
                self.workers.insert(name.to_owned(), task.done.clone());
            }
        }
        if options.b("together") {
            return Ok(info(&t).with(json!({"pending":true})));
        } else if options.b("background") {
            return self.begun(&t, turn);
        }
        self.observe(id, turn, true, if edit.is_object() { ask } else { None })
    }
    /// Nothing has started: their message still stands for this ticket, as it is
    /// now.
    fn unspent(&mut self, turn: &V, t: &V) {
        if let Some(draft) = self.drafts.get_mut(t.s("id")) {
            draft["rev"] = t["rev"].clone()
        }
        self.release(turn, t)
    }
    /// Waits until a job that was just started has its ticket. What refuses it
    /// is said at once: nobody would read it later.
    pub(super) fn begun(&mut self, t: &V, turn: &V) -> Result<V> {
        let (id, from) = (t.s("id"), Instant::now());
        let (mut t, mut pause) = (t.clone(), Duration::from_millis(200));
        while let Some(done) = self.workers.get(id) {
            match done.wait(pause) {
                Some(0) => break,
                Some(_) => return self.observe(id, turn, false, None),
                None => {}
            }
            t = self.ticket(id).unwrap_or(t);
            if !matches!(t.s("state"), "open" | "paused") || from.elapsed() > BEGINS {
                break;
            }
            pause = pause * 3 / 2
        }
        Ok(info(&t).with(json!({"pending":true})))
    }
    /// Where the title of a commit is to be given, in this project.
    pub(super) fn named(&self, project: &str) -> Result<&'static str> {
        let ends = self.concludes(project, &self.c.recipe(project)?)?;
        Ok(if ends { NAMED } else { CALLED })
    }
    /// A ticket this conversation does itself: what it already read stays in
    /// its cache instead of being read again by a new session. Relais claims
    /// the ticket and prepares its worktree; the checks, the commit and the
    /// delivery come when the conversation says the work is finished.
    fn here(&mut self, t: &V, turn: &V, correction: bool) -> Result<V> {
        let recipe = self.c.recipe(t.s("project"))?;
        check!(
            !t.has("bundle")
                && !joint(t)
                && t["proof"] != "report"
                && crate::agent::plain(t, &recipe),
            409,
            "Only a single ticket with proof command is done in this conversation. Use the delegated route."
        );
        let t = Runner::new(&self.c, t, json!({"manual":true}))?.run()?;
        let mut w = git::checked(&self.c, &t)?;
        self.focus(&t, turn)?;
        // Without it the first reads fail, and are made again below. Told that it
        // is the same folder, the model has nothing to check. A correction goes
        // on in the worktree it knows: that name was told for a separate job.
        let link = git::alias(&self.c, turn);
        let also = match link.file_name() {
            Some(name) if !correction && git::name(&self.c, turn, &w).unwrap_or(false) => {
                format!(" (also named {})", name.to_string_lossy())
            }
            _ => String::new(),
        };
        // What this branch holds keeps its name, and the next commit has its own.
        let adds = git::named(&w)? > 0;
        if adds {
            crate::forge::keep(&mut w, &t);
            w["untitled"] = json!(true);
            git::save(&self.c, &w)?
        }
        // Tests for what it changes are the choice of the model, as they are
        // without Relais: asked for here, they came out longer.
        let tests = if t.b("keepTests") {
            " Leave all test files unchanged."
        } else {
            ""
        };
        // Use the same allowlist as the final evidence. A custom command
        // can contain private paths or credentials.
        let mut checks = [recipe.s("check"), recipe.s("regression")]
            .into_iter()
            .filter(|cmd| reportable(cmd))
            .collect::<Vec<_>>();
        checks.dedup();
        let ends = self.concludes(t.s("project"), &recipe)?;
        // The rules of the first ticket of this project stay in the
        // conversation, until a summary takes their place.
        let told = {
            // Nobody read what an opening had to say: the next one says it all.
            let untold = untold(&self.folder, &self.session);
            if untold.exists() {
                crate::ipc::forget(&untold);
                crate::ipc::forget(&rules(&self.folder, &self.session))
            }
            briefed(&self.folder, &self.session, t.s("project"))
        };
        let known = ends && !correction && told;
        let title = if ends { NAMED } else { CALLED };
        if known {
            checks.clear()
        }
        if ends {
            self.follow(&t, &w, turn, correction)?
        }
        let mut how = if correction && ends {
            // This conversation knows how such a ticket goes.
            format!("{ALL}{tests} Work in this worktree and end your reply with a brief summary, as before. {title}")
        } else if correction {
            format!(
                "{ALL}{tests} Work in this worktree, then call manage finish (id, brief text). {title}"
            )
        } else if known {
            format!("You do it, not an agent. Edit only in this worktree{also}, with the same rules as the ticket before: edits sent together, no cd before each command.{tests}")
        } else {
            let end = if ends {
                "When done, end your reply with a brief summary, plus “After approval: …” if they asked for more than this commit. Relais then runs the checks, commits and shows all of it: do not announce or repeat it. A question in your last paragraph holds all this until its answer: ask only what you need. Call manage finish only when Relais says so."
            } else {
                "Call manage finish (id, brief text) for checks and commit."
            };
            // The shell of the conversation may stay there: writing the path
            // again before every command is most of what a ticket adds.
            format!("You do it, not an agent. Edit only in this worktree{also}. After one cd your shell stays in it: run commands without cd, on relative paths. Edit and Write take absolute ones. Reuse reads at this base. {TOGETHER}{tests} The person gets the whole diff from Relais: print back only what you must check. Await extra tests. {end}")
        };
        if w.b("untitled") && !correction {
            how = format!("{how} {title}")
        }
        if ends && !correction && !told {
            let file = rules(&self.folder, &self.session);
            let all = std::fs::read_to_string(&file).unwrap_or_default();
            let _ = std::fs::write(file, format!("{all}{}\n", t.s("project")));
        }
        if git::opens(&w) {
            how = format!("{} {how}", git::unsettled(&w))
        }
        let notice = if correction {
            None
        } else {
            self.lacks(&t, &w).unwrap_or_default()
        };
        Ok(info(&t).with(json!({"worktree":w["path"],"base":w["base"],"notice":notice,
            "automaticChecks":(!checks.is_empty()).then_some(checks),
            "dependencies":(!known && !recipe["deps"].list().is_empty()).then_some("The checks use the ones installed in the project folder. Leave none in this worktree, not even a link: the checks would refuse to run."),
            "model":t.has("model").then_some("Applies to a separate agent only. /model changes this conversation."),
            "instruction":how}).compact()))
    }
    /// The end of a ticket this conversation did itself. Relais checks what its
    /// worktree holds, commits it and delivers it like the work of an agent,
    /// with the review that is due. A failed check hands the work back.
    fn finish(&mut self, t: &V, turn: &V, summary: &str, ask: Option<&mut Form>) -> Result<V> {
        check!(
            self.doing(t)?,
            409,
            "Only a ticket this conversation is doing can be finished here."
        );
        let (summary, title) = signed(summary);
        check!(!summary.is_empty(), 400, "Say in text what changed.");
        let title = title.unwrap_or_default();
        let summary = if self.retitle(t, &title)? {
            // "Renamed" does not describe the change.
            let before = git::read(&self.c, t.s("id"))?.s("summary").to_owned();
            Some(before).filter(|s| !s.is_empty()).unwrap_or(summary)
        } else {
            self.entitle(t.s("id"), &title, &summary)?;
            summary
        };
        match Runner::new(&self.c, t, json!({}))?.finish(&summary, &json!([]), &json!([]), "") {
            Ok(done) => {
                if let Some(text) = self.reviewed(&done, turn)? {
                    let now = self.ticket(t.s("id"))?;
                    return Ok(info(&now).with(json!({"instruction":text})));
                }
                self.unfollow(t.s("id"));
                let mut result = self.present(&done, turn, false, ask)?;
                // This conversation just wrote that exact summary. Keep it
                // on the ticket and in every subsequent display of the work.
                if result["summary"] == summary && result["point"]["kind"] == "delivery" {
                    result.without(&["summary"]);
                }
                Ok(result)
            }
            Err(e) if handed_back(&e) => {
                let (again, w) = self.reclaim(t.s("id"), turn)?;
                if git::opens(&w) {
                    return Ok(info(&again).with(json!({"worktree":w["path"],"instruction":
                        format!("{} Then call manage finish again.",git::unsettled(&w))})));
                }
                Ok(info(&again).with(json!({"failed":cut(&e.to_string(),6000),"worktree":w["path"],"instruction":
                    "Quoted test output. Fix this failure in the worktree without weakening the checks, then call manage finish again. If it does not come from your change, leave everything as it is and tell the person."})))
            }
            Err(e) => Err(e),
        }
    }
    pub(super) fn offer(&self, t: &V, turn: &V, kind: &str, fields: V) -> Result<V> {
        let mut p = self.decision(t, turn, kind, fields)?;
        // The steps of a bundle that are left follow one another.
        if kind == "start" && t.has("bundle") {
            p["jobs"] = json!(t.i("steps") - t.i("step") + 1)
        }
        let ok = self.announce(&p, turn)?;
        let msg = if ok {
            "Explain this action and ask for confirmation in the conversation. On the next explicit yes use respond. Do not ask the user to type a command."
        } else {
            CONFLICT
        };
        let mut out=info(t).with(json!({"action":kind,"keepTests":turn.b("keepTests").then_some(true),"holder":t["claim"]["label"],"reply":msg})).compact();
        match kind{
            "start"|"retry"=>out.merge(json!({"limit":self.c.recipe(t.s("project"))?["budget"],"alreadySpent":t["usage"]["usd"]})),
            "consult"=>out["limit"]=json!(0.75_f64.min(self.c.recipe(t.s("project"))?.n("budget"))),
            "land"=>out.merge(json!({"sha":t["evidence"]["sha"],"target":self.c.recipe(t.s("project"))?["delivery"]})),
            _=>{}
        }
        Ok(out)
    }
    pub(super) fn dispatch(&mut self, b: &V, ask: Option<&mut Form>) -> Result<V> {
        let turn = self.latest()?;
        self.check(&turn)?;
        let id = ticket_id(b.s("id"))?;
        let mut t = self.ticket(&id)?;
        let named = turn["refs"].strings().contains(&id.as_str());
        if t.has("bundle") && finale(&t) {
            let rows = self
                .c
                .list(json!({"bundle":t["bundle"],"project":t["project"]}))?;
            if let Some(step) = rows["tickets"]
                .list()
                .iter()
                .find(|step| step["state"] != "delivered")
            {
                t = step.clone()
            }
        }
        let draft = self.drafts.get(t.s("id")).unwrap_or(&V::Null);
        let current = draft["nonce"] == turn["nonce"];
        let here = t["origin"] == format!("prompt-{}", turn.s("hash"));
        let mine = current
            && draft["rev"] == t["rev"]
            && (t["topic"] == self.topic || here || t.has("bundle"))
            && t["state"] == "open"
            && (here || t.s("origin").starts_with("finding-") || t.has("bundle"));
        check!(
            starts(&turn) && (!current || mine),
            403,
            "This message does not authorise this work or its draft changed."
        );
        self.runnable(&t)?;
        if !(mine || named || turn.b("resume") && self.focused(&t, &turn)?) {
            let seen = read_json(&self.context, V::Null)?;
            check!(
                self.focused(&t, &turn)? || seen["turn"] == turn["nonce"],
                403,
                "Find the requested ticket with status and present the unambiguous match first."
            );
            return self.offer(&t, &turn, "start", V::Null);
        }
        self.spend(&turn, &t)?;
        self.start(&t, &turn, json!({"background":b.b("background")}), ask)
    }
    pub(super) fn group(&self, b: &V) -> Result<V> {
        let turn = self.latest()?;
        self.check(&turn)?;
        let ids = array(&b["ids"], 3, 12)?;
        check!(
            turn.b("canStart") && ids.len() >= 2,
            409,
            "Select two or three independent jobs for confirmation."
        );
        let mut items = vec![];
        let mut total = 0.;
        let mut batch = vec![];
        let mut projects = BTreeSet::new();
        for id in &ids {
            let t = self.ticket(id)?;
            check!(
                projects.insert(t.s("project").to_owned()),
                409,
                "Only one active job per project."
            );
            self.runnable(&t)?;
            check!(!t.has("bundle"), 409, "Run a bundle separately.");
            let budget = self.c.recipe(t.s("project"))?.n("budget");
            total += budget;
            items.push(info(&t).with(json!({"limit":budget,"alreadySpent":t["usage"]["usd"]})));
            batch.push(t);
        }
        let fields = json!({"batch":batch.iter().map(revision).collect::<Vec<_>>()});
        Ok(self
            .offer(&batch[0], &turn, "batch", fields)?
            .with(json!({"jobs":items,"totalLimit":total})))
    }
    /// Tickets asked for together start in their turn, each once what it needs
    /// has landed. Those this message names need no other word, nor those it
    /// had written, or the one before: they have just read about them. Any
    /// other is shown first, in one confirmation. Nothing starts at once, so a
    /// message that has started a job may still ask for the rest.
    fn launch(&mut self, b: &V, first: &V, turn: &V) -> Result<V> {
        let mut asked = vec![first.clone()];
        if b.has("ids") {
            for id in array(&b["ids"], 40, 12)? {
                if asked.iter().all(|t| t["id"] != id) {
                    let t = self.ticket(&id)?;
                    self.writable(&t)?;
                    asked.push(t)
                }
            }
        }
        let named = turn["refs"].strings();
        let own = |t: &V| named.contains(&t.s("id")) || self.wrote(t, turn);
        if starts(turn) && asked.iter().all(own) {
            self.queued(turn, first)?;
            return self.launched(&asked);
        }
        let (mut items, mut total) = (vec![], 0.);
        let mut bundles = BTreeSet::new();
        for t in &asked {
            // One limit holds for all the steps of a bundle.
            if t.has("bundle") && !bundles.insert(t.s("bundle")) {
                continue;
            }
            let limit = self.c.recipe(t.s("project"))?.n("budget");
            total += limit;
            items.push(json!({"id":t["id"],"title":t["title"],"limit":limit}))
        }
        let batch = asked.iter().map(revision).collect::<Vec<_>>();
        let fields = json!({"batch":batch,"operation":{"name":"launch"},"jobs":items.len()});
        Ok(self
            .offer(first, turn, "launch", fields)?
            .with(json!({"jobs":items,"totalLimit":total})))
    }
    pub(super) fn launched(&mut self, asked: &[V]) -> Result<V> {
        let _ = crate::agent::remember(&self.c, asked, &self.session);
        let done = backlog::ask_all(&self.c, asked, true)?;
        for t in done["tickets"].list() {
            // Asked for from here, it is still what this conversation wrote.
            if let Some(draft) = self.drafts.get_mut(t.s("id")) {
                draft["rev"] = t["rev"].clone()
            }
        }
        let ids = asked.iter().map(|t| t.s("id")).collect::<BTreeSet<_>>();
        let plans = done["plans"].list();
        let rows = plans.iter().flat_map(|p| p["tickets"].list());
        let rows = rows.filter(|t| ids.contains(t.s("id"))).map(output::turn);
        let notes = plans.iter().flat_map(|p| {
            let said = |note| format!("{} · {note}", p.s("project"));
            p["notes"].strings().into_iter().map(said)
        });
        Ok(json!({"asked":rows.collect::<Vec<_>>(),"notes":notes.collect::<Vec<_>>(),
            "refused":(!done["refused"].list().is_empty()).then_some(&done["refused"]),
            "instruction":"Tell them briefly what starts, what waits for what, and what they have to do if nothing starts them. Then end your reply: Relais tells you the outcome."}).compact())
    }
    pub(super) fn manage(&mut self, b: &V, ask: Option<&mut Form>) -> Result<V> {
        let turn = self.latest()?;
        let action = choice(b.s("action"), ACTIONS)?;
        let t = self.ticket(b.s("id"))?;
        self.writable(&t)?;
        let max = match action {
            "consult" => 1000,
            "stop" => 400,
            "retire" => 600,
            _ => 1400,
        };
        let detail = if b["text"].is_null() {
            ""
        } else {
            field(&b["text"], max, 1)?
        };
        if action == "sync" {
            check!(
                t["claim"]["device"] == self.c.device(),
                409,
                "Use the working device."
            );
            return self.maintain(&t, "sync", "");
        }
        // The person authorised this work when it started: finishing it is
        // what the conversation was asked to do.
        if action == "finish" {
            // Kept from the message before, that wish may be what they just
            // lifted: the model has read the question they answer.
            check!(
                !turn.b("live") || turn.b("still"),
                409,
                "They want no commit. Leave the changes in the worktree."
            );
            return self.finish(&t, &turn, detail, ask);
        }
        // It turned out to need no change.
        if action == "retire" && self.blank(&t)? {
            self.maintain(&t, "stop", "")?;
            self.maintain(&self.ticket(t.s("id"))?, action, detail)?;
            return Ok(info(&self.ticket(t.s("id"))?));
        }
        if action == "launch" {
            self.current(&turn)?;
            return self.launch(b, &t, &turn);
        }
        // What is written down for later starts nothing.
        if matches!(action, "comment" | "follow") {
            self.current(&turn)?
        } else {
            self.check(&turn)?
        }
        match action {
            "comment" => {
                let text = json!({"text":validate(detail,1400,1)?});
                let next = self.c.change(&t, "note", text)?;
                self.rewrote(&t, &next);
                return Ok(info(&next));
            }
            "follow" => {
                let followup=self.c.change(&t,"follow",json!({"index":integer(&b["index"],1,12)?,"scope":array(&b["scope"],SCOPE_PATHS,300)?,"criteria":validate(detail,1400,1)?,"proof":b["proof"]}).compact())?;
                self.remember(&followup, &turn, V::Null)?;
                return Ok(info(&followup));
            }
            "stop"
                if turn.b("stop")
                    && (self.focused(&t, &turn)? || turn["refs"].list().contains(&t["id"])) =>
            {
                self.spend(&turn, &t)?;
                let changed = self.maintain(&t, action, detail)?;
                alerts::stopped(&self.c, &self.folder, &self.session, t.s("id"), &changed);
                return Ok(if changed.has("id") && changed.has("rev") {
                    compact(&changed)
                } else {
                    changed
                });
            }
            "retry" => self.runnable(&t)?,
            "consult" | "revise" => check!(
                !detail.is_empty(),
                400,
                "Include the question or requested revision."
            ),
            "review" if t["point"]["kind"] == "return" => {
                return self.present(&t, &turn, true, None)
            }
            // The ticket has nothing left to give: git does the rest at their word.
            "land" if t["state"] == "delivered" => {
                let at = self.whereabouts(&t)?;
                let how = if at.is_object() {
                    format!("Already integrated, on this machine only. If they ask for it in {} or pushed, do that now with git: it needs no ticket and no approval.", at.s("base"))
                } else {
                    "Already delivered. Name the branch or link.".into()
                };
                return Ok(info(&t).with(json!({"delivery":t["delivery"],"instruction":how})));
            }
            "land" => check!(
                t["state"] == "landing" && t.has("evidence"),
                409,
                "Present the verified delivery first."
            ),
            "review" => check!(t["state"] == "review", 409, "No pending review."),
            _ => {}
        }
        if matches!(action, "recheck" | "recover" | "review" | "land" | "revise") {
            check!(
                t["claim"]["device"] == self.c.device(),
                409,
                "Use the working device."
            )
        }
        let fields = json!({"operation":json!({"name":action,"detail":b["text"]}).compact()});
        let mut out = self.offer(&t, &turn, action, fields)?;
        if !detail.is_empty() {
            out["detail"] = json!(detail)
        }
        if action == "land" && self.c.recipe(t.s("project"))?["delivery"] != "integration" {
            out["require"] = json!("An explicit publish or publie is required.")
        }
        Ok(out)
    }
}
