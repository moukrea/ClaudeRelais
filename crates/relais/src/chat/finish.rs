//! The end of a reply finishes the ticket this conversation was doing. Claude
//! Code tells its Stop hook that the turn is over: Relais then runs the
//! checks, commits and shows the change itself. The model is asked again only
//! when something is left for it to do.
use super::heard::{ended, gist, leaves, offers, promise, proposal};
use super::respond::{here_only, pushing, OWED};
use super::work::handed_back;
use super::*;
use crate::{gates, ipc, process::Cancel};

/// A model can take the ticket it opened for the job of an agent, and wait for
/// a result that nobody is making.
pub(super) const YOURS: &str =
    "This conversation does this ticket itself: Relais started no agent for it.";

/// Nobody corrects a commit that was never on the table: `ticket` puts it there.
const UNSEEN: &str = "If they correct that change, call ticket with this id, then respond.";

/// The tickets a conversation is doing itself, kept beside it so that a
/// resumed session finishes them too.
fn file(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.here.json", key_for(session)))
}
fn rows(folder: &Path, session: &str) -> Result<Vec<V>> {
    Ok(read_json(file(folder, session), json!([]))?.list().to_vec())
}
/// The conversation and the hook of the person's messages both write here, one
/// at a time.
fn change(
    folder: &Path,
    session: &str,
    id: &str,
    edit: impl FnOnce(Option<V>) -> Option<V>,
) -> Result<()> {
    let turn = std::fs::File::open(folder)?;
    turn.lock()?;
    let mut all = rows(folder, session)?;
    let old = all
        .iter()
        .position(|r| r["id"] == id)
        .map(|n| all.remove(n));
    let known = old.is_some();
    let new = edit(old);
    if !known && new.is_none() {
        return Ok(());
    }
    all.extend(new);
    let path = file(folder, session);
    if all.is_empty() {
        ipc::forget(&path);
        return Ok(());
    }
    write_json(path, &V::Array(all))
}
/// Replaces what is known of one ticket, or forgets it.
fn put(folder: &Path, session: &str, id: &str, row: Option<V>) -> Result<()> {
    change(folder, session, id, |_| row)
}
/// What still ran in the background when the last reply ended.
fn background(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.tasks.json", key_for(session)))
}
/// Whether this conversation still has to finish that ticket, and will tell
/// the person about it itself.
pub(crate) fn unfinished(folder: &Path, session: &str, id: &str) -> bool {
    rows(folder, session).is_ok_and(|all| all.iter().any(|r| r["id"] == id && !r.has("told")))
}
/// Whether the commit of that ticket waits for the end of a reply to be shown.
pub(super) fn unseen(folder: &Path, session: &str, id: &str) -> bool {
    rows(folder, session).is_ok_and(|all| all.iter().any(|r| r["id"] == id && r.has("show")))
}
/// Whether this conversation has a ticket of its own under way.
pub(crate) fn busy(folder: &Path, session: &str) -> bool {
    rows(folder, session).is_ok_and(|all| all.iter().any(|r| !r.has("told")))
}
/// Whether the end of a reply may have something to deliver. A ticket that a
/// reply left untouched, for an answer or because it needs nothing, has not.
pub(crate) fn holding(folder: &Path, session: &str) -> bool {
    rows(folder, session).is_ok_and(|all| all.iter().any(|r| !r.has("told") && r["left"].is_null()))
}
/// Whether a message tells the conversation to go on with a ticket it has not
/// begun. A question, or "run the tests", does not.
fn urges(turn: &V) -> bool {
    !turn.b("asks") && ["changes", "agreed", "onwards"].iter().any(|k| turn.b(k))
}
/// They asked for no commit, and have not asked for one since.
fn kept(row: &V, turn: &V) -> bool {
    turn.b("live") && !turn.b("still") || row.b("keep") && !turn.b("delivers")
}
/// Whether the end of this turn has been dealt with. Until then a delivery may
/// be on its way, and no other decision goes before it.
pub(crate) fn settled(folder: &Path, session: &str, turn: &str) -> bool {
    envvar("RELAIS_AT_END") == "0"
        || rows(folder, session)
            .is_ok_and(|all| all.iter().all(|r| r.has("told") || r["over"] == turn))
}
/// A message sent before anyone could read the delivery on the screen. It
/// approves nothing.
pub(crate) fn unread(folder: &Path, session: &str) -> bool {
    let open = read_json(
        folder.join(format!("{}.decision.json", key_for(session))),
        V::Null,
    )
    .unwrap_or_default();
    rows(folder, session).is_ok_and(|all| {
        all.iter().any(|r| {
            if r.has("told") {
                r.b("shown") && now().saturating_sub(r.i("at")) < 1500
            } else {
                // Announced, and still on its way to the screen.
                r["id"] == open["id"] && open["kind"] == "delivery"
            }
        })
    })
}
/// When the reply that shows the last decision was there to read: as its text
/// ended, or as Relais added to it what it has to show. That comes once, whatever
/// Claude Code opens after it for the same message.
fn whole(before: &V, turn: &V, shown: i64, over: i64) -> i64 {
    let first = before.i("whole");
    if before["turn"] == turn["nonce"] && first > 0 && first >= shown {
        first
    } else if shown >= over {
        now()
    } else {
        over
    }
}
/// Whether the checks refused this very content. No commit holds a folder that
/// was in their way: once it is gone, the same content is worth another run.
fn refused(row: &V, mark: &str) -> bool {
    let tree = json!({"path":row["worktree"]});
    let gone =
        !row["blocked"].is_null() && gates::free(&tree, &json!({"deps":row["blocked"]})).is_ok();
    row["refused"] == mark && !gone
}
/// The person speaks: what they were shown without the model, for the model,
/// and what still waits in a worktree.
pub(crate) fn spoke(folder: &Path, session: &str, unread: bool, turn: &V) -> Result<String> {
    if envvar("RELAIS_AT_END") == "0" {
        return Ok(String::new());
    }
    let mut lines = vec![];
    for row in rows(folder, session)? {
        let id = row.s("id");
        // This very message was dealt with as it arrived, and that was said.
        if row["heard"] == turn["nonce"] && turn["nonce"].is_string() {
            continue;
        }
        if row.has("told") {
            let mut left = None;
            lines.push(if unread && row.b("shown") {
                left = Some(json!({"id":id,"worktree":row["worktree"],"mark":row["mark"],"show":row["sha"]}));
                format!("Relais · {id} passed its checks, but this message was sent before its change could be read: it approves nothing. Answer it: Relais shows the change again under your reply.")
            } else {
                format!("Relais · {}", row.s("told"))
            });
            put(folder, session, id, left)?;
            continue;
        }
        if row.has("show") {
            lines.push(format!("Relais · {id} passed its checks, and Relais shows its change under your reply. This message approves nothing of it. {UNSEEN}"));
            continue;
        }
        let Ok(mark) = git::mark(Path::new(row.s("worktree"))) else {
            continue;
        };
        if kept(&row, turn) {
            if turn.b("live") || row["mark"] != mark {
                lines.push(format!("Relais · {id} stays in its worktree without a commit, as the person asked. Call manage finish only once they want one."))
            }
        } else if refused(&row, &mark) {
            lines.push(format!("Relais · {id} failed its checks and nothing changed since. Fix it, or call manage finish if the person says the cause is gone."))
        } else if row["mark"] != mark && !row["waits"].list().is_empty() {
            lines.push(format!("Relais · {id} holds changes that wait for background work. Relais delivers them once it has ended. Call manage finish if they do not depend on it."))
        } else if row["mark"] != mark {
            lines.push(format!("Relais · {id} holds changes not delivered yet. Relais delivers them when your reply ends, unless its last paragraph asks a question. Ask one if the work is not complete."))
        } else if urges(turn) {
            // Its own subagents may be at work, each in a copy.
            let left = read_json(background(folder, session), json!([]))?;
            if left
                .list()
                .iter()
                .all(|task| row["tasks"].list().contains(task))
            {
                lines.push(format!("Relais · {}", untouched(&row)))
            }
        }
    }
    Ok(lines.join("\n"))
}
/// A reply whose last paragraph asks something waits for its answer, whether
/// the options come before or after the question.
pub(crate) fn asks(said: &str) -> bool {
    let text = re!(r"(?s)```.*?(?:```|$)|`[^`\n]*`").replace_all(said.trim(), "x");
    let lines = text.lines().collect::<Vec<_>>();
    let option = re!(r"^\s*(?:[-*•+]|\d{1,2}[.)]|[A-Za-z][.)])\s+\S|^\s{2,}\S|^\s*$");
    let last = lines
        .iter()
        .rposition(|line| !option.is_match(line))
        .unwrap_or(0);
    let first = lines[..last]
        .iter()
        .rposition(|line| line.trim().is_empty())
        .map_or(0, |n| n + 1);
    re!(r"[?？](?:[^\w=&/.?#%+-]|$)").is_match(&lines[first..].join("\n"))
}
/// Whether a reply that wrote nothing waits for the person: it asks anywhere,
/// offers, or puts a plan to them. One that waits for a job does not, even when
/// it promises a delivery to approve.
fn defers(said: &str) -> bool {
    let text = re!(r"(?s)```.*?(?:```|$)|`[^`\n]*`").replace_all(said, "x");
    asks(said)
        || !re!(r"(?i)\b(?:(?:is|are|it['’]s|they['’]re|still|now|already) (?:\w+ )?(?:running|working|in progress|under ?way|at work|being (?:done|made|worked on))|in progress|(?:started|launched|opened) (?:\S+ ){0,8}ticket|(?:lanc|d[ée]marr|ouvert)\S* (?:\S+ ){0,3}ticket|tourne(?:nt)?|en cours|au travail)\b").is_match(&text)
            && (re!(r"[?？](?:[^\w=&/.?#%+-]|$)").is_match(&text)
                || intent::approved().is_match(&text)
                || re!(r"(?i)\b(?:wait(?:s|ing)? for|await(?:s|ing)?|need|attends?|en attente de|besoin de) (?:your|ton|ta|tes|votre|vos)\b|\b(?:until|wait(?:ing)? for|before) you\b|\b(?:attends|avant) que tu\b").is_match(&text)
                || offers(said))
}
/// What the model is told of a ticket it opened here and has not begun.
fn untouched(row: &V) -> String {
    let (id, tree) = (row.s("id"), row.s("worktree"));
    if row.b("again") {
        // Shown again as it is, the next yes would approve what was refused.
        format!("{id} waits for its correction. {YOURS} Nothing changed since in {tree}. If the person keeps the change as it was, call manage finish to show it again.")
    } else {
        format!("{id} is still to do. {YOURS} Its worktree is unchanged: {tree}")
    }
}
/// Text from a repository or a model, as the terminal may show it: nothing in
/// it acts on the screen or hides from the reader.
fn visible(text: &str) -> String {
    text.chars()
        .map(|c| {
            let hidden = matches!(c, '\u{061c}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}');
            if hidden || c.is_control() && !matches!(c, '\n' | '\t') {
                '\u{fffd}'
            } else {
                c
            }
        })
        .collect()
}
/// The output of a command, without its colours.
fn output(text: &str) -> String {
    visible(&re!(r"\x1b\[[0-9;?]*[ -/]*[@-~]").replace_all(text, ""))
}
/// Names on one line, which says how many it leaves out.
fn listed(names: &[&str]) -> String {
    let mut line = String::new();
    for (n, name) in names.iter().enumerate() {
        let name = one_line(&visible(name), 200);
        if n > 0 && line.len() + name.len() > 600 {
            return format!("{line} … {} {}", l("and", "et"), names.len() - n)
                + l(" more", " de plus");
        }
        if n > 0 {
            line.push_str("; ")
        }
        line.push_str(&name)
    }
    line
}
fn again(reason: &str) -> V {
    json!({"decision":"block","reason":format!("Relais · {reason}")})
}
fn say(text: &str) -> V {
    json!({"systemMessage":format!("Relais · {text}")})
}
/// The words that approve this delivery, as the next message must have them,
/// and all that they set off.
fn words(p: &V) -> String {
    let mut text = if p.b("remote") {
        l(
            "Reply “publish” to open the pull or merge request",
            "Réponds « publie » pour ouvrir la demande de fusion",
        )
    } else if p.b("manual") {
        l(
            "Read the full review, then reply “I reviewed and approve” to integrate this commit",
            "Lis la revue complète, puis réponds « J’ai relu et je valide » pour intégrer ce commit",
        )
    } else {
        l(
            "Reply “yes” to integrate this commit",
            "Réponds « oui » pour intégrer ce commit",
        )
    }
    .to_owned();
    if p.b("merges") {
        text.push_str(l(
            ", then merge it once its checks pass",
            ", puis la fusionner une fois ses contrôles réussis",
        ))
    }
    if p.b("push") {
        text.push_str(l(
            " and push it to the remote base",
            " et le pousser sur la base distante",
        ))
    }
    if p.b("deploys") {
        text.push_str(l(", then deploy", ", puis déployer"))
    }
    text + l(
        ", or say what to change.",
        ", ou dis ce qu’il faut changer.",
    )
}
/// A ticket whose reply is over, with what its worktree holds.
struct Ready {
    t: V,
    row: V,
    mark: String,
}
impl Conversation {
    /// Where the checks approve on their own, finishing is also delivering.
    /// The model asks for it: the end of a reply never does.
    pub(super) fn concludes(&self, project: &str, recipe: &V) -> Result<bool> {
        let me = || self.c.me();
        Ok(self.at_end && !crate::commands::init::unattended(me, project, recipe)?)
    }
    fn ours(&self, t: &V) -> bool {
        t["route"] == "here" && t["state"] == "working" && t["claim"]["device"] == self.c.device()
    }
    pub(super) fn doing(&self, t: &V) -> Result<bool> {
        Ok(self.ours(t) && jobs::running(&self.c, t.s("id"))?.is_null())
    }
    /// Opened here and never begun: nothing is lost with it.
    pub(super) fn blank(&self, t: &V) -> Result<bool> {
        Ok(self.doing(t)?
            && rows(&self.folder, &self.session)?.iter().any(|row| {
                row["id"] == t["id"]
                    && !row.b("again")
                    && git::mark(Path::new(row.s("worktree"))).is_ok_and(|mark| row["mark"] == mark)
            }))
    }
    /// Where that ticket stands, for a model that asks although it is the one
    /// doing it.
    pub(super) fn yours(&self, t: &V) -> Result<V> {
        if !self.doing(t)? {
            return Ok(V::Null);
        }
        let id = t.s("id");
        let how = if unfinished(&self.folder, &self.session, id) {
            format!("{YOURS} Make the change in this worktree now, then end your reply. Only answer if they just ask about it, or if a question of yours waits for them.")
        } else {
            // Without such a list, another conversation may hold it.
            "A conversation on this device does this ticket, not an agent. If it is this one, make the change in this worktree, then call manage finish.".into()
        };
        Ok(json!({"worktree":git::read(&self.c, id)?["path"],"instruction":how}))
    }
    fn tasks(&self) -> PathBuf {
        background(&self.folder, &self.session)
    }
    /// The mark of the worktree as it is handed over. Until the delivery, any
    /// other content is work left to deliver, whichever turn wrote it. A ticket
    /// taken up again already holds some, and has no such mark. Nor is there
    /// anything to deliver in the commit that a correction refuses.
    pub(super) fn follow(&self, t: &V, w: &V, turn: &V, correction: bool) -> Result<()> {
        let (id, tree) = (t.s("id"), git::tree(w));
        let new = !git::dirty(tree)? && (correction || git::at(tree, "HEAD")? == w.s("base"));
        let mark = new.then(|| git::mark(tree)).transpose()?;
        // A server started for an earlier request does not hold this one.
        let row = json!({"id":id,"worktree":w["path"],"mark":mark,"since":turn["nonce"],
            "attempts":t["attempts"],"again":correction.then_some(true),
            "tasks":read_json(self.tasks(), json!([]))?})
        .compact();
        put(&self.folder, &self.session, id, Some(row))
    }
    pub(super) fn unfollow(&self, id: &str) {
        let _ = put(&self.folder, &self.session, id, None);
    }
    /// The model shows this change itself: the end of its reply does not.
    pub(super) fn relieve(&self, id: &str) -> Result<()> {
        change(&self.folder, &self.session, id, |row| {
            row.filter(|row| !row.has("show"))
        })
    }
    pub(super) fn update(&self, id: &str, fields: V) -> Result<()> {
        change(&self.folder, &self.session, id, |row| {
            row.map(|row| row.with(fields))
        })
    }
    /// Answered for as it stands: the same content is left alone until the
    /// person speaks.
    fn hold(&self, id: &str, turn: &V, mark: &str) -> Result<()> {
        self.update(id, json!({"held":{"turn":turn["nonce"],"mark":mark}}))
    }
    /// Takes a ticket back after its checks failed. They do not run again on
    /// the same content.
    pub(super) fn reclaim(&self, id: &str, turn: &V) -> Result<(V, V)> {
        let t = self.ticket(id)?;
        let t = Runner::new(&self.c, &t, json!({"manual":true}))?.run()?;
        let w = git::checked(&self.c, &t)?;
        self.focus(&t, turn)?;
        let recipe = self.c.recipe(t.s("project"))?;
        let blocked = gates::free(&w, &recipe).is_err();
        let blocked = blocked.then(|| recipe["deps"].clone());
        self.update(
            id,
            json!({"refused":git::mark(git::tree(&w))?,"blocked":blocked,"attempts":t["attempts"]}),
        )?;
        Ok((t, w))
    }
    /// The independent review of a ticket done here asks for changes. Who wrote
    /// it still has it in mind, and takes it up again. A second refusal is for
    /// the person.
    pub(super) fn reviewed(&self, done: &V, turn: &V) -> Result<Option<String>> {
        let (id, said) = (done.s("id"), done.s("lastAnswer"));
        if done["state"] != "paused" || said.is_empty() || !done["point"].s("text").ends_with(said)
        {
            return Ok(None);
        }
        let said = visible(&said.replace('\r', ""));
        let said = format!("> {}", said.trim().replace('\n', "\n> "));
        Ok(Some(if done["point"]["kind"] == "pause" {
            let (t, w) = self.reclaim(id, turn)?;
            self.follow(&t, &w, turn, true)?;
            format!("{id} passed its checks, but its independent review asks for changes. Quoted review\n{said}\nPut right in {} what it is right about, then conclude again. Tell the person what you leave as it is, and why.", w.s("path"))
        } else {
            self.unfollow(id);
            format!("{id} passed its checks, but a second independent review refuses it. Quoted review\n{said}\nNothing was delivered. Tell the person, who decides what to do with it.")
        }))
    }
    /// Whether the reply that shows this decision was over when the person
    /// answered. Before that, they may not have read the change yet.
    pub(super) fn readable(&self, p: &V, turn: &V) -> bool {
        read_json(ended(&self.folder, &self.session), V::Null).is_ok_and(|end| {
            end["turn"] == p["turn"] && end.i("at") >= p.i("at") && end.i("at") <= turn.i("at")
        })
    }
    /// What Claude Code does now that the turn is over: nothing, show the
    /// person a message, or hand the work back to the model.
    pub(super) fn turn_end(&self, stop: &V, form: &mut Form) -> Result<V> {
        if stop["session_id"] != self.session {
            return Ok(V::Null);
        }
        let (over, turn) = (now(), self.latest().unwrap_or_default());
        let said = stop.s("last_assistant_message");
        let leaves = leaves(said);
        if leaves {
            // Whatever comes before the approval of these tickets.
            let open = read_json(&self.announced, V::Null)?;
            let mut ids = rows(&self.folder, &self.session)?
                .iter()
                .filter(|row| !row.has("told"))
                .map(|row| row.s("id").to_owned())
                .collect::<Vec<_>>();
            if matches!(open.s("kind"), "delivery" | "human-review") {
                ids.push(open.s("id").to_owned())
            }
            promise(&self.folder, &self.session, &ids)?
        }
        let done = self.wrap_up(stop, form);
        // Handed back to the model, the reply is not over.
        if !done.as_ref().is_ok_and(|out| out["decision"] == "block") {
            let path = ended(&self.folder, &self.session);
            let before = read_json(&path, V::Null)?;
            // A short turn that keeps the cache alive takes nothing back.
            let same = before["turn"] == turn["nonce"];
            let shown = read_json(&self.announced, V::Null)?.i("at");
            let whole = whole(&before, &turn, shown, over);
            let proposes = offers(said) || stop.b("asks");
            let offers = proposes || same && before.b("offers");
            let leaves = leaves || same && before.b("leaves");
            // A ticket opened on a yes says what was agreed to. Kept until the
            // next reply, and nowhere else.
            let (kept, about) = if proposes {
                (excerpt(said, 5000), proposal(said))
            } else {
                (before.s("said"), before.s("about").to_owned())
            };
            write_json(
                path,
                &json!({"turn":turn["nonce"],"at":now(),"whole":whole,"offers":offers,"leaves":leaves,"said":offers.then_some(kept),"about":offers.then_some(about)})
                    .compact(),
            )?
        }
        done
    }
    fn wrap_up(&self, stop: &V, form: &mut Form) -> Result<V> {
        let (told, all) = rows(&self.folder, &self.session)?
            .into_iter()
            .partition::<Vec<_>, _>(|r| r.has("told"));
        let running = &stop["background_tasks"];
        if *running != read_json(self.tasks(), json!([]))? {
            write_json(self.tasks(), running)?
        }
        let mut late = vec![];
        for row in told.iter().filter(|r| r.b("shown") && !r.b("late")) {
            // A hook of the person, or the end of a task, had it go on.
            if git::mark(Path::new(row.s("worktree"))).is_ok_and(|mark| row["mark"] != mark) {
                let id = row.s("id");
                self.update(id, json!({"late":true}))?;
                late.push(format!("{id} was just shown to the person, and its worktree changed since. No commit holds these later edits, and with them their yes would be refused. Undo them, or tell the person what they add so that they can ask for the correction."))
            }
        }
        if all.is_empty() && late.is_empty() {
            return Ok(V::Null);
        }
        let turn = self.latest()?;
        let ids = all.iter().map(|r| r.s("id").to_owned()).collect::<Vec<_>>();
        for id in &ids {
            self.update(id, json!({"over":null}))?
        }
        let done = self.close(all, late, stop, &turn, form);
        // Handed back to the model, the reply is not over.
        if !done.as_ref().is_ok_and(|out| out["decision"] == "block") {
            for id in &ids {
                self.update(id, json!({"over":turn["nonce"]}))?
            }
        }
        done
    }
    fn close(
        &self,
        mut all: Vec<V>,
        mut calls: Vec<String>,
        stop: &V,
        turn: &V,
        form: &mut Form,
    ) -> Result<V> {
        // The model was already asked once for this reply.
        let asked = stop.b("stop_hook_active");
        let said = stop.s("last_assistant_message").trim();
        let (mut ready, mut notes, mut idle, mut passed) = (vec![], vec![], vec![], vec![]);
        let mut changed = vec![];
        self.renamed(&mut all, stop, turn)?;
        for row in all {
            let id = row.s("id").to_owned();
            let mark = git::mark(Path::new(row.s("worktree")));
            // Nothing was written: an answer about a ticket delivers nothing.
            let same = mark.as_ref().is_ok_and(|mark| row["mark"] == *mark);
            let mark = mark.unwrap_or_default();
            if row.has("show") {
                let open = read_json(&self.announced, V::Null)?;
                match self.ticket(&id) {
                    Err(_) => {}
                    Ok(t) if t["state"] != "approval" || t["evidence"]["sha"] != row["show"] => {
                        self.unfollow(&id)
                    }
                    Ok(_) if !same && !asked => calls.push(format!("{id} passed its checks before these last edits, and no commit holds them. {UNSEEN} Otherwise undo them.")),
                    Ok(_) if stop.b("asks") => notes.push(format!(
                        "{id} · {}",
                        l(
                            "checks passed, its change is shown after your answer",
                            "contrôles réussis, le changement s’affiche après ta réponse"
                        )
                    )),
                    // One decision at a time.
                    Ok(_)
                        if open["turn"] == turn["nonce"]
                            && !open.s("id").is_empty()
                            && open["id"] != row["id"] => {}
                    Ok(t) => passed.push((t, row)),
                }
                continue;
            }
            if !row["left"].is_null() && !same {
                self.update(&id, json!({"left":null}))?
            }
            let held = &row["held"];
            let keep = kept(&row, turn);
            if keep != row.b("keep") {
                self.update(&id, json!({"keep":keep}))?
            }
            let state = self.ticket(&id);
            let ours = state.as_ref().is_ok_and(|t| self.mine(t, &row));
            // A turn that Relais or Claude Code opens by itself is no answer
            // to a question, whatever that turn wrote.
            let quiet = same
                || held["mark"] == mark && (held["turn"] == turn["nonce"] || refused(&row, &mark))
                || row["asked"] == turn["nonce"];
            let running = stop["background_tasks"]
                .list()
                .iter()
                .filter(|task| !row["tasks"].list().contains(task))
                .collect::<Vec<_>>();
            if quiet && (ours || state.is_err()) {
                if same && ours && running.is_empty() {
                    // Opened for this message, or ordered again since. A turn
                    // that Claude Code opens by itself orders nothing.
                    let due = row["since"] == turn["nonce"] || urges(turn);
                    let new = row["left"] != turn["nonce"];
                    if new {
                        self.update(&id, json!({"left":turn["nonce"]}))?
                    }
                    if new && !asked && !keep && due && !defers(said) {
                        idle.push(row)
                    }
                }
                continue;
            }
            // The reply that leaves a content describes it. Those that follow
            // without an edit, to answer or to agree, do not.
            if row["wrote"] != mark {
                let said = cut(said, crate::handover::NOTE);
                self.update(&id, json!({"wrote":mark,"said":said}))?
            }
            let t = match state {
                Ok(t) if ours => t,
                Ok(_) => {
                    self.unfollow(&id);
                    if same {
                        continue;
                    }
                    notes.push(format!(
                        "{id} · {}",
                        l(
                            "no longer in progress here, its last changes are not delivered",
                            "n’est plus en cours ici, ses derniers changements ne sont pas livrés"
                        )
                    ));
                    continue;
                }
                Err(e) => {
                    self.hold(&id, turn, &mark)?;
                    notes.push(format!(
                        "{id} · {}",
                        one_line(&local_error(&e.to_string()), 400)
                    ));
                    continue;
                }
            };
            changed.push(id.clone());
            if keep {
                if held["mark"] != mark {
                    self.hold(&id, turn, &mark)?;
                    notes.push(format!(
                        "{id} · {}",
                        l(
                            "kept without a commit, as you asked. Say “commit” to have it checked and delivered",
                            "gardé sans commit, comme demandé. Dis « commit » pour le contrôler et le livrer"
                        )
                    ));
                }
                continue;
            }
            let recipe = self.c.recipe(t.s("project"))?;
            let why = if let Err(e) = git::checked(&self.c, &t) {
                let error = one_line(&local_error(&e.to_string()), 800);
                if !asked && row["broken"] != error {
                    self.update(&id, json!({"broken":error}))?;
                    calls.push(format!("{id} · {error}\nNothing was checked or committed. Put the worktree right, or tell the person what is in the way."));
                    continue;
                }
                cut(&error, 400).to_owned()
            } else if !jobs::running(&self.c, &id)?.is_null() {
                l(
                    "another command is working on it, nothing is delivered yet",
                    "une autre commande y travaille, rien n’est livré pour l’instant",
                )
                .into()
            } else if refused(&row, &mark) {
                l(
                    "checks failed and nothing changed since, nothing is delivered",
                    "contrôles en échec et rien de changé depuis, rien n’est livré",
                )
                .into()
            } else if stop.b("asks") {
                self.update(&id, json!({"asked":turn["nonce"]}))?;
                l(
                    "checks and commit will follow your answer",
                    "contrôles et commit après ta réponse",
                )
                .into()
            } else if !running.is_empty() {
                let known = running
                    .iter()
                    .all(|task| row["waits"].list().contains(task));
                if !asked && !known {
                    self.update(&id, json!({"waits":running}))?;
                    calls.push(format!("{id} · background work still runs. If the change does not depend on it, call manage finish now. Otherwise say in one line what you wait for: the change is delivered when it ends."));
                    continue;
                }
                // Its end opens a turn on the same content: hold nothing.
                notes.push(format!(
                    "{id} · {}",
                    l(
                        "background work is still running, nothing is delivered yet",
                        "un travail tourne encore en arrière-plan, rien n’est livré pour l’instant"
                    )
                ));
                continue;
            } else if !self.concludes(t.s("project"), &recipe)? {
                if !asked {
                    calls.push(format!("{id} · checks now approve deliveries in this project. Call manage finish (id, brief text) to deliver."));
                    continue;
                }
                l(
                    "nothing is delivered yet",
                    "rien n’est livré pour l’instant",
                )
                .into()
            } else {
                ready.push(Ready { t, row, mark });
                continue;
            };
            notes.push(format!("{id} · {why}"));
            self.hold(&id, turn, &mark)?
        }
        // The title stays with the ticket, even when its commit comes later.
        if let [id] = &changed[..] {
            self.entitle(id, stop.s("commit"), "")?
        }
        // One summary describes one ticket.
        if ready.len() > 1 {
            let ids = ready.iter().map(|r| r.t.s("id")).collect::<Vec<_>>();
            let ids = ids.join(", ");
            if asked {
                notes.push(format!(
                    "{ids} · {}",
                    l(
                        "nothing is delivered yet",
                        "rien n’est livré pour l’instant"
                    )
                ));
                for one in &ready {
                    self.hold(one.t.s("id"), turn, &one.mark)?
                }
            } else {
                calls.push(format!("This reply leaves several tickets to deliver: {ids}. Call manage finish for each, with “Commit: <title>” as the last line of its text, then conclude."))
            }
            ready.clear()
        }
        // They gave an order, a ticket was opened for it, and the reply ends
        // with nothing done and nothing asked.
        if calls.is_empty() && notes.is_empty() && ready.is_empty() && passed.is_empty() {
            for row in idle {
                if jobs::running(&self.c, row.s("id"))?.is_null() {
                    let none = if row.b("again") {
                        ""
                    } else {
                        " If it needs none, call manage retire and tell the person."
                    };
                    calls.push(format!(
                        "{}\nMake the change there now.{none} If something is missing, ask them.",
                        untouched(&row)
                    ))
                }
            }
        }
        let mut out = match (calls.is_empty(), ready.first(), passed.first()) {
            (false, ..) => again(&calls.join("\n\n")),
            (_, Some(one), _) => self.conclude(one, turn, said, form)?,
            (_, _, Some((t, row))) => self.reveal(t, row, turn, form)?,
            _ => V::Null,
        };
        if !notes.is_empty() {
            let notes = say(&notes.join("\n"));
            let text = match out["systemMessage"].as_str() {
                Some(text) => format!("{text}\n{}", notes.s("systemMessage")),
                None => notes.s("systemMessage").to_owned(),
            };
            if !out.is_object() {
                out = json!({})
            }
            out["systemMessage"] = json!(text)
        }
        Ok(out)
    }
    /// The next commit takes the title that is given for it, until another one
    /// is. Without any, the summary says what changed, where the request says
    /// what was wrong: once, as the words after a failed check speak of that.
    pub(super) fn entitle(&self, id: &str, title: &str, said: &str) -> Result<()> {
        let given = crate::forge::line(&one_line(title, 200));
        if given.is_none() && said.is_empty() {
            return Ok(());
        }
        let mut w = git::read(&self.c, id)?;
        let title = given.or_else(|| w.b("untitled").then(|| gist(said)).flatten());
        if let Some(title) = title {
            // A commit whose checks failed stays, and so does its name.
            if !w["proposal"].has("whole") && !w.b("untitled") && git::named(&w)? > 0 {
                crate::forge::keep(&mut w, &self.ticket(id)?)
            }
            w["proposal"].merge(json!({"commit":title,"title":title}));
            w.without(&["untitled"]);
            git::save(&self.c, &w)?
        }
        Ok(())
    }
    /// Still done by this window. Stopped, then started again in another one, it
    /// is theirs.
    fn mine(&self, t: &V, row: &V) -> bool {
        self.ours(t) && (!row.has("attempts") || row["attempts"] == t["attempts"])
    }
    /// "Rename the commit" changes no file: the title is the change, when their
    /// message asks for it and this reply touched no ticket. Any correction may
    /// end with such a line, and what they refused is not shown again for that.
    fn renamed(&self, all: &mut [V], stop: &V, turn: &V) -> Result<()> {
        let title = stop.s("commit");
        if title.is_empty() || !intent::names_commit(turn.s("said"), title) {
            return Ok(());
        }
        let mark = |row: &V| git::mark(Path::new(row.s("worktree")));
        // As it was opened, or as an earlier reply left it.
        let untouched = |row: &V| {
            mark(row).is_ok_and(|mark| {
                row["mark"] == mark
                    || row["held"]["mark"] == mark && row["held"]["turn"] != turn["nonce"]
                    || refused(row, &mark) && !stop.b("stop_hook_active")
            })
        };
        let mut open = vec![];
        for row in all.iter_mut().filter(|row| !row.has("show")) {
            match self.ticket(row.s("id")) {
                Ok(t) if self.mine(&t, row) => open.push((t, row)),
                _ => {}
            }
        }
        if !open.iter().all(|(_, row)| untouched(row)) {
            return Ok(());
        }
        open.retain(|(_, row)| row.b("again"));
        let [(t, row)] = &mut open[..] else {
            return Ok(());
        };
        if self.retitle(t, title)? {
            let mark = mark(row)?;
            self.update(t.s("id"), json!({"renamed":mark}))?;
            row["renamed"] = json!(mark)
        }
        Ok(())
    }
    /// The commit on the table takes another title, when nothing else changed.
    pub(super) fn retitle(&self, t: &V, title: &str) -> Result<bool> {
        let Some(title) = crate::forge::line(&one_line(title, 200)) else {
            return Ok(false);
        };
        let mut w = git::read(&self.c, t.s("id"))?;
        // A published commit is not rewritten.
        if w["delivery"].is_object() {
            return Ok(false);
        }
        // A request holds one commit, whatever was made here on the way.
        let recipe = self.c.recipe(t.s("project"))?;
        let alone = recipe["delivery"] != "integration" || git::named(&w)? < 2;
        w["proposal"].merge(json!({"commit":title,"title":title}));
        if alone {
            w["proposal"]["whole"] = json!(title)
        }
        w.without(&["untitled"]);
        let name = crate::forge::subject(&w, t, &recipe);
        git::rename(&self.c, &mut w, &name)
    }
    fn conclude(&self, one: &Ready, turn: &V, said: &str, form: &mut Form) -> Result<V> {
        let (t, id) = (&one.t, one.t.s("id"));
        // An answer that needed no edit does not describe the change, and
        // neither does another name.
        let before = if one.row["renamed"] == one.mark {
            git::read(&self.c, id)?.s("summary").to_owned()
        } else if one.row["wrote"] == one.mark {
            one.row.s("said").to_owned()
        } else {
            String::new()
        };
        let said = [before.as_str(), said]
            .into_iter()
            .find(|text| !text.is_empty())
            .unwrap_or(t.s("title"));
        self.entitle(id, "", said)?;
        let summary = crate::agent::fitted(&json!(said), crate::handover::NOTE)?;
        let stop = Cancel::default();
        // Interrupted by the person, the checks stop and the work goes on.
        let watch = form.watch(&stop)?;
        let done = Runner::new(&self.c, t, json!({}))?.until(&stop).finish(
            &summary,
            &json!([]),
            &json!([]),
            "",
        );
        drop(watch);
        let done = match done {
            Ok(done) => done,
            Err(e) => return self.stopped(one, turn, &e, &stop, form),
        };
        // Nobody would read it: their next message brings the news.
        if form.gone() {
            self.unfollow(id);
            return Ok(V::Null);
        }
        if let Some(text) = self.reviewed(&done, turn)? {
            return Ok(again(&text));
        }
        self.reveal(&done, &one.row, turn, form)
    }
    /// Shows a commit whose checks passed, for the person to approve.
    fn reveal(&self, done: &V, row: &V, turn: &V, form: &mut Form) -> Result<V> {
        let (id, sha) = (done.s("id"), done["evidence"].s("sha"));
        let at = format!("commit {}", cut(sha, 12));
        // What they wrote meanwhile is answered first, and the change comes
        // under that reply: the model has nothing to copy.
        let spoken = || -> Result<Option<V>> {
            if self.latest()?["nonce"] == turn["nonce"] {
                return Ok(None);
            }
            let mark = git::mark(Path::new(row.s("worktree")))?;
            let row = json!({"id":id,"worktree":row["worktree"],"mark":mark,"show":sha});
            put(&self.folder, &self.session, id, Some(row))?;
            Ok(Some(again(&format!("{id} passed its checks, {at}. The person wrote before seeing it, so their message approves nothing. Answer it: Relais shows the change under your reply. {UNSEEN}"))))
        };
        if let Some(out) = spoken()? {
            return Ok(out);
        }
        let shown = self
            .present(done, turn, false, Some(form))
            .and_then(|data| Ok((self.receipt(done, &data, turn)?, data)));
        // The row stays until the next one replaces it: a message sent in
        // between approves nothing.
        if !matches!(shown, Ok((Some(_), _))) {
            self.unfollow(id)
        }
        let (receipt, data) = match shown {
            Ok(shown) => shown,
            Err(e) => return Ok(again(&format!("{id} · {}\nIts checks passed, {at}, but the change could not be shown. Look at the ticket, then tell the person what is needed.",one_line(&local_error(&e.to_string()),800)))),
        };
        let Some((text, mut told)) = receipt else {
            return Ok(again(&visible(&data.to_string())));
        };
        // Approved as the reply ended, with more to do: a push they asked for.
        if data["state"] == "delivered" && self.owed(done, turn)? {
            self.unfollow(id);
            let place = self.whereabouts(done)?;
            let push = if place.b("remote") {
                pushing(data.s("delivery"))
            } else {
                String::new()
            };
            let mut out = again(&format!(
                "{} {OWED}{push}. Then confirm it in one short sentence.",
                told.s("told")
            ));
            out["systemMessage"] = say(&text)["systemMessage"].clone();
            return Ok(out);
        }
        let shown = told.b("shown");
        let withdraw = || -> Result<()> {
            let open = read_json(&self.announced, V::Null)?;
            write_json(&self.announced, &open.with(json!({"id":""})))
        };
        if shown && form.gone() {
            withdraw()?;
            told.merge(json!({"shown":false,"told":format!("{id} passed its checks, {at}. The person interrupted before seeing the change: call ticket to show it.")}));
        }
        put(&self.folder, &self.session, id, Some(told))?;
        if shown {
            if let Some(out) = spoken()? {
                withdraw()?;
                return Ok(out);
            }
        }
        Ok(say(&text))
    }
    /// The checks did not end well, or did not run at all.
    fn stopped(
        &self,
        one: &Ready,
        turn: &V,
        e: &anyhow::Error,
        stop: &Cancel,
        form: &Form,
    ) -> Result<V> {
        let id = one.t.s("id");
        let failed = handed_back(e);
        let error = output(&local_error(&e.to_string()));
        let gone = form.gone();
        let mine = match self.ticket(id) {
            Ok(t) => self.ours(&t),
            // Silent to the end, the store has heard of nothing.
            Err(_) if !gone && !failed => true,
            Err(e) => return Err(e),
        };
        let back = if mine || !gone && !failed {
            Ok(V::Null)
        } else {
            self.reclaim(id, turn).map(|(_, w)| w)
        };
        // Relais commits before it checks: that makes no other content.
        let mark = git::mark(Path::new(one.row.s("worktree"))).unwrap_or_default();
        self.update(id, json!({"wrote":mark}))?;
        if gone {
            // Unfinished checks refuse nothing.
            self.update(id, json!({"refused":null}))?;
            return Ok(V::Null);
        }
        if failed {
            return Ok(again(&match back {
                Ok(w) if git::opens(&w) => {
                    format!("{id} · {} Then conclude again.", git::unsettled(&w))
                }
                Ok(_) => format!("{id} · {}\n\nQuoted test output. Fix this failure in the worktree without weakening the checks, then conclude again. If it does not come from your change, leave everything as it is and tell the person.",cut(&error,6000)),
                Err(e) => {
                    self.unfollow(id);
                    format!("{id} · {}\n\nQuoted test output. The ticket could not be taken back: {}. Tell the person what is needed.",cut(&error,6000),one_line(&local_error(&e.to_string()),800))
                }
            }));
        }
        let error = cut(&error, 2000);
        // Refused before any work, as when the machine is busy, or by a store
        // that does not answer.
        if mine {
            self.hold(id, turn, &mark)?;
            return Ok(again(&format!("{id} · {error}\nNothing is delivered yet. Relais tries again at the end of your reply to their next message. Tell the person what is in the way.")));
        }
        self.unfollow(id);
        // Someone stopped it, or took it over: that is no work for the model.
        Ok(if stop.stopped() {
            say(&format!("{id} · {error}"))
        } else {
            again(&format!("{id} · {error}\nNothing was delivered. Look at the ticket, then tell the person what is needed."))
        })
    }
    /// The delivery as the person reads it, with what the model is told of it
    /// later. Nothing when it takes more than reading: the model presents it.
    fn receipt(&self, t: &V, data: &V, turn: &V) -> Result<Option<(String, V)>> {
        let (id, e) = (t.s("id"), &t["evidence"]);
        let sha = e.s("sha");
        let known = e["commands"].strings();
        let checks = if known.is_empty() || known.len() != e["gates"].list().len() {
            tr("Checks passed").to_owned()
        } else {
            known.join(" · ")
        };
        let w = git::checked(&self.c, t)?;
        let at = format!(
            "{} → {}",
            cut(sha, 12),
            w.s("target").trim_start_matches("refs/heads/")
        );
        let mark = git::mark(git::tree(&w))?;
        let told = |shown: bool, text: String| json!({"id":id,"told":text,"shown":shown,"at":now(),"worktree":w["path"],"mark":mark,"sha":sha});
        if data["state"] == "delivered" {
            let place = self.whereabouts(t)?;
            let text = format!(
                "{id} · ✓ {checks} · {} {}{}",
                l("integrated in", "intégré dans"),
                data.s("delivery"),
                here_only(data.s("delivery"), &place)
            );
            let by = if e.s("approval").starts_with("auto:") {
                "The rule of the project approved it."
            } else {
                "The person approved it in the terminal."
            };
            let line = format!("{id} passed its checks. {by} Integrated, {at}.");
            return Ok(Some((text, told(false, line))));
        }
        let p = read_json(&self.announced, V::Null)?;
        let evidence = &data["evidence"];
        let (sheet, diff) = (evidence.s("localReview"), evidence.s("diff"));
        if p["id"] != id
            || p["kind"] != "delivery"
            || p["turn"] != turn["nonce"]
            || sha.is_empty()
            || p["sha"] != sha
            || p.b("report")
            || evidence.b("binary")
            || sheet.is_empty() && diff.is_empty()
        {
            return Ok(None);
        }
        let mut lines = vec![format!("{id} · ✓ {checks} · commit {at}")];
        let mut line = format!("{id} passed its checks and its change was shown to the person, {at}. Pass their answer or correction to respond.");
        let before = e["known"].strings();
        if !before.is_empty() {
            let names = listed(&before);
            lines.push(format!(
                "{}{names}",
                l(
                    "Failing before this change too · ",
                    "Déjà en échec avant ce changement · "
                )
            ));
            line.push_str(&format!("\nShown as failing before too · {names}"))
        }
        if !e.s("review").is_empty() {
            // Quoted line by line, it cannot pass for a line of Relais.
            let review = visible(&excerpt(e.s("review"), 1600).replace('\r', ""));
            let review = format!("> {}", review.trim().replace('\n', "\n> "));
            lines.push(format!(
                "{}\n{review}",
                l("Independent review", "Relecture indépendante")
            ));
            line.push_str(&format!("\nQuoted independent review they saw\n{review}"))
        }
        lines.push(if sheet.is_empty() {
            format!("\n{}\n", visible(diff).trim_end())
        } else {
            format!("{}{sheet}", l("Full review · ", "Revue complète · "))
        });
        lines.push(words(&p));
        Ok(Some((lines.join("\n"), told(true, line))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_question_in_the_last_paragraph_waits_for_its_answer() {
        for said in [
            "Keep zero?",
            "**Keep zero ?**",
            "Two ways.\n\nWhich one? 🙂",
            "Which one?)",
            "Fixed. Should I also remove the helper? (yes/no)",
            "Which behaviour do you want?\n1. Keep zero\n2. Reject zero",
            "Which one ?\n\n- Keep zero\n- Reject zero\n",
            "Done.\n\n- Keep zero?\n- Or reject it?",
        ] {
            assert!(asks(said), "{said}")
        }
        for said in [
            "",
            "Done.",
            "Why did it fail? Zero was falsy.\n\nZero now counts.",
            "`a ? b : c`",
            "Fixed.\n```js\nwhy?\n```",
            "See https://example.invalid/?a=b for the rule.",
            "Fixed:\n- zero counts\n- undefined gives null",
        ] {
            assert!(!asks(said), "{said}")
        }
    }
    #[test]
    fn a_reply_that_waits_for_a_job_does_not_wait_for_the_person() {
        for said in [
            "Which value do you want?",
            "Should zero stay allowed?\n\nI recommend yes: the cart relies on it.",
            "Two ways to do it.\n\n- Keep zero\n- Reject zero\n\nTell me which one you prefer.",
            "Voici le plan : je renomme la fonction, puis je migre les appels. J’attends ton accord avant de modifier quoi que ce soit.",
            "I would rename it first. I wait for your answer.",
            "I won’t touch the schema until you say so.",
            "43 breaks the check, so I left the value. Tell me if you want me to change both.",
        ] {
            assert!(defers(said), "{said}")
        }
        for said in [
            "The ticket is running. I will show you its result.",
            "The loans change is still running, so I don’t have a diff to show yet. Relais will bring it back for your approval when it finishes.",
            "The three changes are running as `R-D30295806A`. When it finishes, Relais will show me the commit, and I’ll push it after you say yes.",
            "I opened one ticket with your full spec, and it’s now running. There’s no commit to review yet.",
            "J’ai lancé le ticket `R-E3B516E071` : l’erreur listera les catégories. Il tourne encore.",
            "Les deux tickets sont encore en cours et n’ont livré aucun commit. Je te montrerai chaque commit dès qu’il sera livré.",
            "It is as it was.",
            "Done.",
        ] {
            assert!(!defers(said), "{said}")
        }
    }
    #[test]
    fn only_a_delivery_on_its_way_silences_a_yes_or_another_decision() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let (dir, id) = (dir.path(), "R-0000000001");
        let decision = dir.join(format!("{}.decision.json", key_for("s")));
        assert!(settled(dir, "s", "t1") && !unread(dir, "s"));
        put(dir, "s", id, Some(json!({"id":id})))?;
        assert!(!settled(dir, "s", "t1") && unfinished(dir, "s", id));
        // The person confirms that this very ticket stops.
        write_json(&decision, &json!({"id":id,"kind":"stop"}))?;
        assert!(!unread(dir, "s"));
        write_json(&decision, &json!({"id":id,"kind":"delivery"}))?;
        assert!(unread(dir, "s"));
        put(dir, "s", id, Some(json!({"id":id,"over":"t1"})))?;
        assert!(settled(dir, "s", "t1") && !settled(dir, "s", "t2"));
        let told = json!({"id":id,"told":"Shown.","shown":true,"at":now()});
        put(dir, "s", id, Some(told.clone()))?;
        assert!(settled(dir, "s", "t2") && !unfinished(dir, "s", id));
        assert!(unread(dir, "s"));
        put(dir, "s", id, Some(told.with(json!({"at":now()-5000}))))?;
        assert!(!unread(dir, "s"));
        put(dir, "s", id, None)?;
        assert!(!file(dir, "s").exists());
        Ok(())
    }
    #[test]
    fn a_reply_is_there_to_read_as_its_text_ends() {
        let turn = json!({"nonce":"t1"});
        let before = |turn: &str| json!({"turn":turn,"whole":200});
        for (before, shown, over, expected) in [
            (V::Null, 100, 200, 200),
            // The notice of a task had Claude Code go on by itself since.
            (before("t1"), 100, 900, 200),
            (before("t1"), 500, 900, 900),
            (before("t0"), 100, 900, 900),
        ] {
            assert_eq!(
                whole(&before, &turn, shown, over),
                expected,
                "{shown} {over}"
            );
        }
        // Shown under the reply, once the checks have passed.
        let over = now() - 60_000;
        assert!(whole(&V::Null, &turn, over + 50_000, over) >= over + 60_000);
    }
    #[test]
    fn a_receipt_says_all_that_the_answer_sets_off() {
        let publish = words(&json!({"remote":true,"merges":true,"deploys":true}));
        assert_eq!(publish,"Reply “publish” to open the pull or merge request, then merge it once its checks pass, then deploy, or say what to change.");
        let push = words(&json!({"push":true,"deploys":true}));
        assert_eq!(push,"Reply “yes” to integrate this commit and push it to the remote base, then deploy, or say what to change.");
        assert!(!words(&json!({"remote":true})).contains("merge it"));
    }
    #[test]
    fn quoted_text_neither_acts_on_the_screen_nor_hides() {
        assert_eq!(
            visible("a\u{202e}b\x1b]0;t\x07\tc\n"),
            "a\u{fffd}b\u{fffd}]0;t\u{fffd}\tc\n"
        );
        assert_eq!(output("\x1b[31mfailed\x1b[0m"), "failed");
        let names = vec!["a name of some length for a test that fails"; 40];
        let line = listed(&names);
        assert!(line.len() < 700 && line.ends_with(" more"), "{line}");
        assert_eq!(listed(&["one", "two"]), "one; two");
    }
}
