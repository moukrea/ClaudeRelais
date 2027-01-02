//! The orchestration tools share one pinned profile, scope and conversation.
//! A tool can propose a decision. Only the user's latest turn may authorize it.
mod coordinate;
mod finish;
mod heard;
mod link;
mod members;
mod present;
mod respond;
mod tools;
mod work;
mod workspace;
use crate::{
    agent::Runner,
    alerts,
    client::Client,
    commands::{tickets, Opts},
    common::*,
    continuation, git,
    intent::{self, concerns},
    jobs,
    mcp::Form,
    short, topics, views,
};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) use finish::{asks, busy, holding, settled, spoke, unfinished, unread};
pub(crate) use heard::{
    bare, beside_shown, delivered, hasty, heard, left, over, places, signed, starts, underway,
    unspent, waits, woken,
};
pub(crate) use tools::{briefed, drafted, lean, opens, rules, untold};

const ACTIONS: &[&str] = &[
    "stop", "recover", "release", "retire", "reopen", "recheck", "review", "land", "sync",
    "revise", "consult", "retry", "comment", "follow", "launch", "finish",
];
const CONFLICT: &str = "Multiple decisions. Present just one separately before approval.";
/// Before the ID in the grant of a message that only asked for starts.
const QUEUED: &str = "queued ";
fn fresh(at: i64) -> bool {
    (0..15 * 60_000).contains(&now().saturating_sub(at))
}
/// Only the presentation of a local commit lasts an hour. The reply itself
/// and the right to start a job still expire after fifteen minutes.
fn decision_fresh(p: &V) -> bool {
    if p.b("localCommit") {
        (0..60 * 60_000).contains(&now().saturating_sub(p.i("at")))
    } else {
        fresh(p.i("at"))
    }
}
/// A delivery that leaves this machine wants "publish", not a plain yes.
fn remote(t: &V, kind: &str, delivery: &V) -> bool {
    matches!(kind, "delivery" | "land")
        && delivery != "integration"
        && t["proof"] != "report"
        && !intermediate(t)
}
/// What a yes to this proposal is for: a plan for several projects that has its
/// jobs begin is one to launch them.
fn aim(p: &V) -> &str {
    if p.b("starts") {
        "launch"
    } else {
        p.s("kind")
    }
}
/// Whether the words of this message can settle the proposal. A plain yes to
/// a change that wants "I reviewed", or to a publication, settles nothing:
/// shown again in the same turn, the proposal is then announced anew, so that
/// the right words in the next message are heard.
fn settles(p: &V, turn: &V) -> bool {
    let kind = aim(p);
    if kind == "question" {
        return turn.b("canAnswer");
    }
    let remote = p.b("remote");
    let approved = concerns(turn, kind)
        && turn["decision"] == if remote { "publish" } else { "approve" }
        && (!p.b("manual") || remote || turn.b("reviewed"));
    approved && (matches!(kind, "delivery" | "human-review") || !turn.b("reviewed"))
}
fn revision(t: &V) -> V {
    json!({"id":t["id"],"rev":t["rev"]})
}
fn info(t: &V) -> V {
    json!({"id":t["id"],"project":t["project"],"title":t["title"],"state":t["state"],"workspacePlan":t["workspacePlan"],
        "bundle":t["bundle"],"step":t["step"],"steps":t["steps"]}).compact()
}
fn compact(t: &V) -> V {
    let e = &t["evidence"];
    let mut out=info(t).with(json!({"point":t["point"],"summary":e["summary"],"delivery":t["delivery"],"link":t["link"]})).compact();
    if e.has("report") {
        out["instruction"] =
            json!("This ticket delivers a written report and no file change. No check ran on it.");
    } else if e.is_object() {
        let known = !e["known"].list().is_empty();
        out["verified"]=json!({"sha":e["sha"],"passed":e["gates"],"peers":e["peers"],"checkedAt":e["checkedAt"],
            "commands":(!e["commands"].list().is_empty()).then_some(&e["commands"]),"known":known.then_some(&e["known"]),
            "testsUnchanged":t.b("keepTests").then_some(true)}).compact();
        if e.b("inline") {
            out["implementation"] = json!("From chat. No separate implementation call.")
        }
        // The implementer's summary is written before these checks: it may
        // still say that the whole suite was not run.
        let whole = e["gates"].strings().contains(&"regression");
        out["instruction"] = json!(format!(
            "Listed checks passed.{}{} Review comments are separate.",
            if whole {
                " The regression check ran the whole suite on this commit."
            } else {
                ""
            },
            if known {
                " Tests under known failed before the change too."
            } else {
                ""
            }
        ));
    }
    out
}
pub(crate) struct Conversation {
    c: Client,
    projects: Vec<V>,
    topic: String,
    folder: PathBuf,
    session: String,
    /// Where the hooks tell which session the window has moved to.
    seat: PathBuf,
    scope: V,
    pub(crate) delegate: bool,
    /// Claude Code reports the end of each reply through the Stop hook.
    pub(crate) at_end: bool,
    views: views::Views,
    pending_profile: V,
    pending_link: V,
    pending_coord: V,
    pending_access: V,
    cwd: PathBuf,
    announced: PathBuf,
    context: PathBuf,
    drafts: BTreeMap<String, V>,
    /// Opened by a call that said no title, for the one that comes with it.
    untitled: Option<(String, Instant)>,
    /// The message whose new work was asked to come after its approval, and when.
    waited: Option<(String, Instant)>,
    workers: BTreeMap<String, jobs::Done>,
}
impl Conversation {
    pub fn new(
        c: Client,
        scope: V,
        topic: &str,
        folder: &Path,
        session: &str,
        delegate: bool,
        views: views::Views,
    ) -> Self {
        let prefix = key_for(session);
        Self {
            c,
            projects: scope["projects"].list().to_vec(),
            topic: topic.into(),
            folder: folder.into(),
            session: session.into(),
            seat: topics::seat(folder, session),
            scope,
            delegate,
            at_end: false,
            views,
            pending_profile: V::Null,
            pending_link: V::Null,
            pending_coord: V::Null,
            pending_access: V::Null,
            cwd: env::current_dir().unwrap_or_default(),
            announced: folder.join(format!("{prefix}.decision.json")),
            context: folder.join(format!("{prefix}.focus.json")),
            drafts: BTreeMap::new(),
            untitled: None,
            waited: None,
            workers: BTreeMap::new(),
        }
    }
    /// Another session took the window over. What was shown or proposed in the
    /// one that was left cannot be approved from there.
    fn follow_window(&mut self) {
        let place = read_json(&self.seat, V::Null).unwrap_or_default();
        let id = place.s("current");
        if id.is_empty() || id == self.session {
            return;
        }
        self.session = id.into();
        self.announced = self.folder.join(format!("{}.decision.json", key_for(id)));
        self.context = self.folder.join(format!("{}.focus.json", key_for(id)));
        self.pending_profile = V::Null;
        self.pending_link = V::Null;
        self.pending_coord = V::Null;
        self.pending_access = V::Null;
        if let Some(live) = &mut self.views.live {
            live["session"] = json!(id)
        }
    }
    fn latest(&self) -> Result<V> {
        let turn = read_json(topics::prompt(&self.folder, &self.session), V::Null)?;
        check!(
            !turn.s("hash").is_empty()
                && !turn.s("nonce").is_empty()
                && turn["session"] == self.session,
            409,
            "No message available in this session"
        );
        Ok(turn)
    }
    /// One start for each message. A yes that comes with another request also
    /// settles its decision, once.
    fn grant(&self, turn: &V) -> PathBuf {
        heard::grant(&self.folder, &self.session, turn)
    }
    fn current(&self, turn: &V) -> Result<()> {
        check!(
            self.stands(turn.i("at"), turn) && self.latest()?["nonce"] == turn["nonce"],
            409,
            "This message expired or changed. Ask again before starting work."
        );
        Ok(())
    }
    fn check(&self, turn: &V) -> Result<()> {
        self.current(turn)?;
        check!(
            self.first(turn).is_empty(),
            409,
            "This request already started a job. Inspect its ticket."
        );
        Ok(())
    }
    /// The ticket this message has started at once, if any.
    fn first(&self, turn: &V) -> String {
        let id = fs::read_to_string(self.grant(turn)).unwrap_or_default();
        if id.starts_with(QUEUED) {
            return String::new();
        }
        id
    }
    /// Asked for, tickets start in their turn. The order is carried out, so the
    /// next message does not inherit it, and one job may still start at once.
    fn queued(&self, turn: &V, t: &V) -> Result<()> {
        let grant = self.grant(turn);
        if !grant.exists() {
            fs::write(grant, format!("{QUEUED}{}", t.s("id")))?
        }
        Ok(())
    }
    fn writable(&self, t: &V) -> Result<()> {
        check!(
            self.projects
                .iter()
                .any(|p| p["id"] == t["project"] && p["role"] != "reader"),
            403,
            "Read-only or out-of-scope project."
        );
        Ok(())
    }
    fn consume(&self, turn: &V, reason: &str) -> Result<()> {
        self.check(turn)?;
        let grant = self.grant(turn);
        if grant.exists() {
            fs::remove_file(&grant)?
        }
        fs::File::create_new(grant)?.write_all(reason.as_bytes())?;
        Ok(())
    }
    fn spend(&self, turn: &V, t: &V) -> Result<()> {
        self.writable(t)?;
        self.consume(turn, t.s("id"))
    }
    fn started(&self, turn: &V, t: &V) -> bool {
        fs::read_to_string(self.grant(turn)).is_ok_and(|id| id == t.s("id"))
    }
    /// Nothing was started after all: the message keeps its right to start.
    fn release(&self, turn: &V, t: &V) {
        if self.started(turn, t) {
            let _ = fs::remove_file(self.grant(turn));
        }
    }
    fn get(&self, id: &str) -> Result<V> {
        let d = self.c.get(id)?;
        check!(
            self.projects
                .iter()
                .any(|p| p["id"] == d["ticket"]["project"]),
            403,
            "Project outside this conversation."
        );
        Ok(d)
    }
    fn ticket(&self, id: &str) -> Result<V> {
        Ok(self.get(id)?["ticket"].take())
    }
    fn focus(&self, t: &V, turn: &V) -> Result<()> {
        self.focus_matches(std::slice::from_ref(t), 1, turn)
    }
    fn focus_matches(&self, tickets: &[V], total: usize, turn: &V) -> Result<()> {
        if self.latest()?["nonce"] != turn["nonce"] {
            return Ok(());
        }
        let prior = read_json(&self.context, V::Null)?;
        let same_turn = prior["turn"] == turn["nonce"];
        let mut v = json!({"turn":turn["nonce"],"at":now()});
        // A search that finds nothing rules out the previous turn's ticket.
        // It adds no candidate to this turn, nor can it undo a tie.
        if total == 0 {
            if same_turn {
                return Ok(());
            }
            v["empty"] = json!(true);
        } else if let [t] = tickets {
            if total == 1 && (!same_turn || prior.b("empty") || prior["id"] == t["id"]) {
                v.merge(revision(t))
            }
        }
        write_json(&self.context, &v)
    }
    fn focused(&self, t: &V, turn: &V) -> Result<bool> {
        let current = read_json(&self.context, V::Null)?;
        Ok(current["id"] == t["id"]
            && current["rev"] == t["rev"]
            && self.stands(current.i("at"), turn)
            && (turn["nonce"] == current["turn"] || turn["previous"] == current["turn"]))
    }
    fn remember(&mut self, t: &V, turn: &V, edit: V) -> Result<()> {
        // The service may start it later, without this conversation.
        let _ = crate::agent::remember(&self.c, std::slice::from_ref(t), &self.session);
        self.drafts.insert(
            t.s("id").to_owned(),
            json!({"nonce":turn["nonce"],"rev":t["rev"],"edit":edit}),
        );
        self.focus(t, turn)
    }
    /// Whether this message, or the one before, wrote the ticket as it stands.
    fn wrote(&self, t: &V, turn: &V) -> bool {
        let draft = self.drafts.get(t.s("id")).unwrap_or(&V::Null);
        let recent = [&turn["nonce"], &turn["previous"]].contains(&&draft["nonce"]);
        draft.is_object() && recent && draft["rev"] == t["rev"]
    }
    /// What this conversation changes itself in a ticket it wrote leaves it so.
    fn rewrote(&mut self, before: &V, after: &V) {
        if let Some(draft) = self.drafts.get_mut(before.s("id")) {
            if draft["rev"] == before["rev"] {
                draft.merge(json!({"rev":after["rev"],"edit":null}))
            }
        }
    }
    fn decision(&self, t: &V, turn: &V, kind: &str, fields: V) -> Result<V> {
        let recipe = self.c.recipe(t.s("project"))?;
        let delivery = &recipe["delivery"];
        let remote = remote(t, kind, delivery).then_some(true);
        let push = kind == "delivery"
            && recipe["merge"] == "push"
            && !intermediate(t)
            && t["proof"] != "report";
        // Projects can go on to merge and deploy what a person approves.
        let merges = remote.is_some() && recipe["merge"] != "person";
        let deploys = (push || merges) && !recipe.s("deploy").is_empty();
        // With --merge push, even an integration branch leads to a publication.
        let local = kind == "delivery"
            && delivery == "integration"
            && recipe["merge"] == "person"
            && t["proof"] != "report"
            && t["evidence"]["sha"].is_string();
        Ok(revision(t)
            .with(
                json!({"at":now(),"turn":turn["nonce"],"kind":kind,"keepTests":turn["keepTests"],
            "sha":t["evidence"]["sha"],"delivery":delivery,"remote":remote,"push":push.then_some(true),
            "merges":merges.then_some(true),"deploys":deploys.then_some(true),"localCommit":local.then_some(true)}),
            )
            .with(fields)
            .compact())
    }
    /// A yes applies to exactly one proposal from the immediately preceding
    /// turn. Reading it again on the response turn cannot extend authority.
    fn announce(&self, p: &V, turn: &V) -> Result<bool> {
        if self.latest()?["nonce"] != turn["nonce"] {
            return Ok(false);
        }
        let prior = read_json(&self.announced, V::Null)?;
        // Kept for their next word, a proposal goes when another one is made.
        let replaces = prior.b("kept") && intent::proposed(prior.s("kind"));
        if prior["turn"] == turn["nonce"]
            && !replaces
            && ["id", "kind", "operation", "batch"]
                .iter()
                .any(|k| prior[*k] != p[*k])
        {
            let several = json!({"id":"","several":true});
            write_json(&self.announced, &p.clone().with(several))?;
            return Ok(false);
        }
        if prior["turn"] == turn["previous"]
            && [
                "id",
                "kind",
                "rev",
                "sha",
                "delivery",
                "localCommit",
                "batch",
            ]
            .iter()
            .all(|k| prior[*k] == p[*k])
            && decision_fresh(&prior)
            && settles(p, turn)
            && self.first(turn).is_empty()
        {
            return Ok(true);
        }
        write_json(&self.announced, p)?;
        Ok(true)
    }
    fn preview_share(&self, turn: &V, key: &str, action: &str, more: V) -> Result<()> {
        self.check(turn)?;
        // The verb of a yes to it, as `intent` names it.
        let verb = match action {
            "withdraw" => "retire",
            "request" => "consult",
            "publish" | "plan" => action,
            _ => "share",
        };
        check!(
            self.announce(
                &json!({"id":key,"rev":0,"turn":turn["nonce"],"kind":"share","verb":verb,"at":now()})
                    .with(more),
                turn
            )?,
            409,
            CONFLICT
        );
        Ok(())
    }
    fn agree_share(&self, turn: &V, key: &str) -> Result<()> {
        let p = read_json(&self.announced, V::Null)?;
        let kept = p.b("kept") && p["turn"] == turn["nonce"];
        check!(
            p["kind"] == "share"
                && p["id"] == key
                && (kept || p["turn"] == turn["previous"])
                && fresh(p.i("at"))
                && fresh(turn.i("at")),
            409,
            "Present the proposed sharing first. Wait for one explicit yes in the next message."
        );
        let agreed = turn["decision"] == "approve" && concerns(turn, aim(&p));
        if !agreed || turn.b("reviewed") {
            let why = if turn.b("nearly") {
                self.keep(&p, turn)?
            } else {
                respond::declined(&p, turn)
            };
            return Err(fault(409, why));
        }
        self.consume(turn, &format!("share-{key}"))
    }
    /// The commit is as its checks left it, whatever became of its base.
    fn intact(&self, t: &V) -> Result<V> {
        let w = git::checked(&self.c, t)?;
        check!(t.has("evidence"), 409, "Missing evidence.");
        git::assert_recipe(&self.c, &w, t, &self.c.recipe(t.s("project"))?)?;
        git::assert_clean(&self.c, &w, t["evidence"].s("sha"))?;
        Ok(w)
    }
    fn verify(&self, t: &V) -> Result<V> {
        let w = self.intact(t)?;
        git::assert_base(&w)?;
        Ok(w)
    }
    fn maintain(&self, t: &V, action: &str, detail: &str) -> Result<V> {
        let mut o = Opts::parse(vec![
            "--json".into(),
            "--expected-rev".into(),
            t.i("rev").to_string(),
            "--".into(),
            t.s("id").into(),
        ])?;
        if action == "consult" {
            o.args.push(validate(detail, 1000, 1)?.to_owned())
        }
        if !detail.is_empty() && matches!(action, "retire" | "stop" | "revise") {
            o.fields.insert("reason".into(), vec![detail.into()]);
        }
        if action == "revise" {
            o.fields.insert("retry".into(), vec!["true".into()]);
        }
        let changed = tickets::action(
            &self.c,
            if action == "revise" { "sync" } else { action },
            &o,
        )?;
        if matches!(action, "retire" | "stop") {
            self.unfollow(t.s("id"))
        }
        Ok(changed)
    }
}
