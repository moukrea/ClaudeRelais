use super::tools::{select, summary};
use super::*;
use crate::{
    backlog, client, commands::output, config, desk, gates, process, session::terminals, usage,
};

fn offset(b: &V) -> Result<usize> {
    Ok(if b.has("offset") {
        integer(&b["offset"], 0, 10_000_000)? as usize
    } else {
        0
    })
}
impl Conversation {
    pub(super) fn status(&self, b: &V) -> Result<V> {
        let selected = self.ids(b)?;
        let offset = offset(b)?;
        let mut skipped = offset;
        let mut total = 0;
        let mine = if b.b("mine") {
            self.c.me()?["actor"]["account"].take()
        } else {
            V::Null
        };
        let mut tickets = vec![];
        for (i, batch) in selected.chunks(60).enumerate() {
            let page=self.c.list(json!({"q":b["q"],"topic":b["topic"],"workspacePlan":b["workspacePlan"],"project":batch,
                "inbox":i32::from(b.b("inbox")),"ready":i32::from(b.b("ready")),"mine":mine,"findings":i32::from(b.b("findings")),"offset":skipped,"limit":20,
                "state":if b["state"]=="all"{""}else{b["state"].as_str().unwrap_or("active")},"order":b.b("ready").then_some("priority")}))?;
            let n = page.i("total") as usize;
            total += n;
            tickets.extend(
                page["tickets"]
                    .list()
                    .iter()
                    .filter(|t| batch.iter().any(|id| t["project"] == *id))
                    .cloned(),
            );
            skipped = skipped.saturating_sub(n);
            if tickets.len() >= 20 && (i + 1) * 60 < selected.len() {
                total += 1;
                break;
            }
        }
        let mut lines = vec![];
        let mut size = 0;
        for t in tickets.iter().take(20) {
            let text = summary(t);
            size += units(&text) + 1;
            if size > 5400 {
                break;
            }
            lines.push(text)
        }
        if self.delegate {
            if let Ok(turn) = self.latest() {
                self.focus_matches(&tickets, total, &turn)?;
            }
        }
        if offset + lines.len() < total {
            lines.push(format!("More · offset {}", offset + lines.len()))
        }
        if lines.is_empty() {
            return Ok(json!("No matching tickets"));
        }
        Ok(json!(lines.join("\n")))
    }
    fn profile(&mut self, action: &str, b: &V) -> Result<V> {
        check!(
            self.delegate
                && matches!(self.scope.s("kind"), "space" | "project")
                && !self.scope.b("inferred"),
            409,
            "Use a registered workspace or project root."
        );
        check!(
            b.as_object().is_some_and(|o| o.len() == 1),
            400,
            "Only the current folder and profile are eligible."
        );
        let turn = self.latest()?;
        self.check(&turn)?;
        let p = &self.pending_profile;
        if action == "confirm-profile" {
            check!(
                p.is_object()
                    && p["turn"] == turn["previous"]
                    && turn.b("confirmProfile")
                    && p["plan"]["path"] == self.scope["root"]
                    && (0..300000).contains(&(now() - p.i("at"))),
                409,
                "Preview this profile and ask for confirmation in the next message."
            );
            self.consume(&turn, "profile")?;
            let plan = self.pending_profile.take();
            return Ok(config::apply_pin(&plan["plan"])?
                .with(json!({"reply":"This applies to future sessions on this device only."})));
        }
        check!(
            !turn.b("confirmProfile") && p["turn"] != turn["nonce"],
            409,
            "One profile preview per message."
        );
        let plan = config::pin_plan(self.root(), (action == "pin").then_some(&self.c.name))?;
        check!(
            action != "unpin" || plan["current"]["profile"] == self.c.name,
            409,
            "Only remove the pin for the active profile."
        );
        self.pending_profile = json!({"plan":plan,"turn":turn["nonce"],"at":now()});
        Ok(json!({"preview":action,"path":plan["path"],"profile":self.c.name,"server":if self.c.local(){"SQLite"}else{self.c.url()},
            "previousPin":plan["current"]["profile"],"effective":plan["effective"],
            "reply":"Show the exact folder and profile for future launches in this folder and its descendants. A closer pin or an explicit override takes precedence. Ask for “Confirm this profile” or “Je confirme ce profil”. Wait, then call workspace with action=confirm-profile alone."}).compact())
    }
    fn terminal(&self, b: &V, ps: &[V]) -> Result<V> {
        let turn = self.latest()?;
        let ids = ps.iter().map(|p| p.s("id")).collect::<Vec<_>>();
        let mut list = terminals::terminals(&self.c, &ids)?;
        if b.has("id") {
            let id = ticket_id(b.s("id"))?;
            list.retain(|t| t["ticket"] == id);
        }
        if b["action"] == "terminals" {
            return Ok(V::Array(
                list.iter()
                    .map(|t| {
                        select(
                            t,
                            &[
                                "ticket",
                                "role",
                                "backend",
                                "project",
                                "permission",
                                "title",
                                "tab",
                            ],
                        )
                    })
                    .collect(),
            ));
        }
        self.check(&turn)?;
        check!(
            turn.b("openTerminal"),
            403,
            "Open an agent terminal only on an explicit user request."
        );
        check!(list.len() == 1, 409, "Select one active agent terminal.");
        let agent = &list[0];
        let refs = turn["refs"].list();
        check!(
            refs.is_empty() || refs.len() == 1 && refs[0] == agent["ticket"],
            409,
            "Select one active agent terminal."
        );
        self.consume(&turn, "terminal")?;
        terminals::show(agent)
    }
    pub(super) fn workspace(&mut self, b: &V) -> Result<V> {
        let action = b.s("action");
        if matches!(action, "pin" | "unpin" | "confirm-profile") {
            return self.profile(action, b);
        }
        let ids = self.ids(b)?;
        let selected = ids.iter().map(String::as_str).collect::<Vec<_>>();
        let specific = b["project"]
            .as_str()
            .or_else(|| self.scope["project"].as_str());
        let days = if b.has("days") {
            integer(&b["days"], 1, 3650)?
        } else {
            7
        };
        let offset = offset(b)?;
        match action {
            "guide" => {
                let url = process::guide();
                // Claude also comes here for help of its own. A page opens in
                // someone's browser only when they asked to see it.
                let asked = self.latest().is_ok_and(|turn| turn.b("openGuide"));
                let opened = asked && process::browser(&url);
                return Ok(json!({"opened":opened,"guide":url,"hint":(!opened).then_some("The guide is written for people. Give them its address if they want it.")}).compact());
            }
            "follow" | "unfollow" => {
                let turn = self.latest()?;
                self.check(&turn)?;
                return Ok(
                    json!({"topic":self.topic,"following":alerts::follow(&self.folder,field(&b["topic"],100,1)?,action=="follow",&self.session)?}),
                );
            }
            "topics" => {
                let result = topics::list(&self.c, self.root(), b["topic"].as_str(), None)?;
                return Ok(if result.is_array() {
                    V::Array(
                        result
                            .list()
                            .iter()
                            .skip(offset)
                            .take(18)
                            .cloned()
                            .collect(),
                    )
                } else {
                    select(&result, &["topic", "note", "noteAt", "latest"])
                });
            }
            _ => {}
        }
        check!(
            !selected.is_empty(),
            409,
            "No linked projects in this folder."
        );
        let me = self.c.me()?;
        let ps = me["projects"]
            .list()
            .iter()
            .filter(|p| selected.contains(&p.s("id")))
            .cloned()
            .collect::<Vec<_>>();
        check!(
            ps.len() == selected.len(),
            403,
            "Your project access changed. Reopen this conversation."
        );
        match action{
            "projects"=>{
                let paths=self.c.links()?;
                let mut details=vec![];
                for p in ps.iter().skip(offset).take(12){
                    let r=self.c.recipe(p.s("id"))?;
                    details.push(json!({"id":p["id"],"name":p["name"],"role":p["role"],"path":paths.get(p.s("id")),"summary":excerpt(p.s("summary"),100),"budget":r["budget"],
                        "checks":{"check":!r.s("check").is_empty(),"regression":!r.s("regression").is_empty()},"delivery":r["delivery"],"automatic":backlog::lands(&me,p.s("id"),&r)}).compact())
                }
                Ok(json!({"workspace":self.scope["space"],"project":self.scope["project"],"account":me["actor"]["account"],"total":ps.len(),"projects":details}).compact())
            }
            // What runs, what starts next and what each of the others waits for.
            "queue"=>{
                let mut plans=backlog::views(&self.c,&selected,&me)?;
                plans.retain(|p|specific.is_some()||!p["tickets"].list().is_empty());
                let text=output::plans(&json!({"plans":plans}));
                let lines=text.lines().collect::<Vec<_>>();
                let mut page=lines.iter().skip(offset).take(40).copied().collect::<Vec<_>>().join("\n");
                if offset+40<lines.len(){page.push_str(&format!("\nMore · offset {}",offset+40))}
                Ok(json!(if page.is_empty(){"No tickets."}else{&page}))
            }
            "dashboard"=>self.views.dashboard(&self.c,json!({"project":specific,"space":self.scope["space"]})),
            "terminal"|"terminals"=>self.terminal(b,&ps),
            "questions"=>{
                let turn=self.latest()?;
                check!(turn.b("openQuestions"),403,"Reopen the Questions window only on an explicit request.");
                self.consume(&turn,"questions")?;
                desk::show(&self.c,&ps)
            },
            "members"=>self.c.admin("members",json!({"project":self.project_id(&b["project"],false)?})),
            "verify"=>{
                let id=self.project_id(&b["project"],true)?;
                check!(self.delegate,403,"Execution disabled.");
                gates::verify_recipe(&self.c,&id,&self.c.recipe(&id)?)
            },
            "usage"=>usage::breakdown(&self.c,now()-days*DAY,None,&json!({"ids":selected,"workspace":specific.is_none().then(||key_for(&self.root().display().to_string()))}).compact(),self.views.live.as_ref()),
            "stats"=>{
                let rows=self.c.fetch(&client::query("/api/usage",&json!({"days":days,"project":specific,"space":specific.is_none().then_some(&self.scope["space"])})))?;
                let data=rows.list().iter().filter(|t|selected.contains(&t.s("project"))).collect::<Vec<_>>();
                let entries=data.iter().skip(offset).take(20).map(|row|{
                    let mut out=select(row,&["project","route","tried","fallback","single","partial"]).with(json!({"tickets":row["total"],"inline":row.i("inline"),"tokens":tokens(&row["usage"]),"usd":row["usage"]["usd"]}));
                    if row.has("coordination"){out.merge(select(row,&["coordination","delivered"]))}
                    out
                }).collect::<Vec<_>>();
                Ok(json!({"days":days,"total":data.len(),"rows":entries}))
            }
            "triage"=>Ok(V::Array(tickets::triage(&self.c,&Opts::default(),Some(&selected))?.list().iter().skip(offset).take(30).cloned().collect())),
            _=>Err(fault(400,"Unknown workspace action"))
        }
    }
}
