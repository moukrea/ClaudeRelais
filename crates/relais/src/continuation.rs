//! A store event is never authority to run code. A single-use local grant
//! binds it to the checked-out tree, device, recipe, session and old budget.
use crate::{
    backlog, chain,
    client::Client,
    common::*,
    config::State,
    dossier::{changed, put_off, unsaid},
    git, halt, ipc, jobs, process,
};
use std::collections::BTreeMap;

fn path(c: &State, id: &str) -> Result<PathBuf> {
    Ok(jobs::dir(c, id)?.join("question.json"))
}
fn read(c: &State, id: &str) -> Result<V> {
    read_json(path(c, id)?, V::Null)
}
fn signature(v: &V) -> String {
    // Match JSON.stringify's integer representation for existing devices.
    let mut copy = v.clone();
    fn normalize(v: &mut V) {
        match v {
            V::Object(o) => o.values_mut().for_each(normalize),
            V::Array(a) => a.iter_mut().for_each(normalize),
            V::Number(n) if n.is_f64() && n.as_f64().is_some_and(|x| x.fract() == 0.) => {
                *v = json!(n.as_f64().unwrap() as i64)
            }
            _ => {}
        }
    }
    normalize(&mut copy);
    digest(copy.to_string())
}
/// The recipe as a grant records it. A setting added since the grant was
/// written does not void it while it is unset.
fn settled(r: &V) -> V {
    let mut copy = r.clone();
    for k in ["reviewModel", "reviewEffort", "instructions"] {
        if copy.s(k).is_empty() {
            copy.without(&[k])
        }
    }
    let usual = crate::config::defaults();
    for k in [
        "flow",
        "review",
        "reviewLines",
        "agentTTL",
        "takeOffered",
        "deploySeconds",
        "maxPressure",
        "tidyAfter",
        "chain",
    ] {
        if copy[k] == usual[k] {
            copy.without(&[k])
        }
    }
    // Its default before it depended on who wrote the change.
    if copy["reviewLines"] == 400 {
        copy.without(&["reviewLines"])
    }
    // The usual limit of a reply was lower.
    for k in ["leadOutput", "workerOutput"] {
        if copy[k] == usual[k] {
            copy[k] = json!(20000)
        }
    }
    // Unset, they used to be recorded as these.
    for (k, before) in [
        ("model", json!("opus")),
        ("effort", json!("high")),
        ("leadWindow", json!(400_000)),
        ("workerWindow", json!(250_000)),
        ("sessionTTL", json!("1h")),
        ("subagentTTL", json!("5m")),
    ] {
        if copy[k].is_null() || copy[k] == "" {
            copy[k] = before
        }
    }
    copy
}
/// What a grant may hold for this recipe: as this release records it, then as
/// earlier ones did. The usual output and window of the conversation were
/// lower. They change nothing for the job, which an answer still resumes.
fn recorded(r: &V) -> Vec<V> {
    let usual = crate::config::defaults();
    let now = settled(r);
    let mut all = vec![now.clone()];
    for (output, window) in [(8000, 400_000), (8000, 300_000)] {
        let mut before = now.clone();
        if r["leadOutput"] == usual["leadOutput"] {
            before["leadOutput"] = json!(output)
        }
        if r["leadWindow"].is_null() {
            before["leadWindow"] = json!(window)
        }
        all.push(before)
    }
    all
}
/// Whether the grant of a ticket still holds: it waits for its answer, or has
/// just had it. Notes may have come before or after.
pub(crate) fn held(c: &Client, details: &V) -> Result<bool> {
    let t = &details["ticket"];
    let p = read(c, t.s("id"))?;
    if p["device"] != c.device()
        || p["session"] != t["claim"]["session"]
        || p["device"] != t["claim"]["device"]
    {
        return Ok(false);
    }
    let since = changed(details, p.i("rev"));
    Ok((since == 0
        && t["state"] == "waiting"
        && matches!(t["point"].s("kind"), "question" | "plan"))
        || (since == 1
            && t["state"] == "paused"
            && t.b("resumeRequested")
            && (t.has("lastAnswer") || t.has("waitingOnRequest"))))
}
pub(crate) fn remember(c: &State, t: &V, w: &V, r: &V, limit: Option<f64>) -> Result<()> {
    if t.has("claim") && matches!(t["point"].s("kind"), "question" | "plan") {
        write_json(
            path(c, t.s("id"))?,
            &json!({"rev":t["rev"],"device":t["claim"]["device"],"session":t["claim"]["session"],
            "sha":git::at(git::tree(w),"HEAD")?,"budget":limit.unwrap_or(r.n("budget")).min(r.n("budget")),"recipe":signature(&settled(r)),"parents":t["depends"]}),
        )?;
    }
    Ok(())
}
pub(crate) fn reply_budget(c: &State, t: &V) -> Result<Option<f64>> {
    let p = read(c, t.s("id"))?;
    if !p.is_object()
        || t["state"] != "paused"
        || t.has("point")
        || t["claim"]["device"] != p["device"]
        || t["claim"]["session"] != p["session"]
        || t.b("busy")
        || t.i("blocked") > 0
        || t["usage"].n("usd") + 0.01 > p.n("budget")
    {
        return Ok(None);
    }
    let r = c.recipe(t.s("project"))?;
    if !recorded(&r).iter().any(|r| p["recipe"] == signature(r)) {
        return Ok(None);
    }
    let w = git::checked(c, t)?;
    let mut original = t.clone();
    if t.has("waitingOnRequest") {
        original["depends"] = p["parents"].clone()
    }
    git::assert_recipe(c, &w, &original, &r)?;
    git::assert_clean(c, &w, p.s("sha"))?;
    Ok(Some(p.n("budget")))
}
/// Whether a single-use grant was used, or its launch just refused.
fn waits(c: &Client, t: &V, used: &Path) -> Result<bool> {
    let name = used.file_name().unwrap_or_default().to_string_lossy();
    Ok(jobs::retry(c, t, &name)?.i("at") > now() || used.exists())
}
fn spent(path: &Path, suffix: &str) -> PathBuf {
    let mut file = path.as_os_str().to_os_string();
    file.push(".");
    file.push(suffix);
    file.into()
}
/// When to ask again for a ticket, while none of its project can start.
fn halted(c: &State, t: &V) -> Result<Option<V>> {
    let at = halt::wait(c, t, false)?["at"].as_i64();
    Ok(at.map(|at| json!({"id":t["id"],"at":at.max(now() + 10_000)})))
}
/// What came of a launch that was due. One that did not go comes with the time
/// to try it again: nothing may tell that what held it back is over, and whoever
/// was about to do the same can end without a word.
pub(crate) fn launched(t: &V, tried: Result<Option<jobs::Task>>) -> V {
    let later = json!({"id":t["id"],"at":now()+jobs::pause()});
    match tried {
        Ok(Some(task)) => task.data,
        Ok(None) => later,
        Err(e) => later.with(json!({"why":e.to_string()})),
    }
}
/// The same for an agent, which waits for a place: one that frees up is an event.
fn placed(c: &State, t: &V, tried: Result<Option<jobs::Task>>) -> Result<Option<V>> {
    let waits = matches!(tried, Ok(None)) && !jobs::held(c, t.s("id"))?;
    Ok((!waits).then(|| launched(t, tried)))
}
/// Takes up the tickets that had their answer. One that has to wait comes with
/// the time it is due.
pub(crate) fn resume(c: &Client, rows: &[V], portal: Option<&str>) -> Result<Vec<V>> {
    let mut resumed = vec![];
    for s in rows {
        let id = s.s("id");
        let run = s.i("resume") == 1 || s.b("resume");
        if s["kind"] == "ready" && !run {
            let next = step(c, id, portal);
            resumed.extend(next.unwrap_or_else(|e| Some(launched(s, Err(e)))));
            continue;
        }
        if !run || !matches!(s.s("kind"), "answered" | "ready") || !jobs::running(c, id)?.is_null()
        {
            continue;
        }
        let p = read(c, id)?;
        if p["device"] != c.device() || s.i("rev") <= p.i("rev") {
            continue;
        }
        let mut details = c.get(id)?;
        // The answer is all that came since the question, its notes aside.
        if changed(&details, p.i("rev")) != 1 {
            continue;
        }
        if put_off(&details) {
            resumed.push(json!({"id":id,"at":details["ticket"]["notBefore"]}));
            continue;
        }
        let t = details["ticket"].take();
        let used = spent(
            &path(c, id)?,
            &digest(format!("{}/{}", p.s("device"), p.i("rev"))),
        );
        if waits(c, &t, &used)? {
            continue;
        }
        if t["rev"] != s["rev"]
            || !t.b("resumeRequested")
            || (!t.has("lastAnswer") && !t.has("waitingOnRequest"))
        {
            continue;
        }
        // The grant is kept for the end of a general pause.
        if c.me()?.b("paused") {
            continue;
        }
        if let Some(later) = halted(c, &t)? {
            resumed.push(later);
            continue;
        }
        if let Ok(Some(budget)) = reply_budget(c, &t) {
            let options =
                json!({"budget":budget,"bundle":t.has("bundle"),"portal":portal}).compact();
            let tried = jobs::when_free(c, &t, &used, &options);
            resumed.extend(placed(c, &t, tried)?)
        }
    }
    Ok(resumed)
}
/// The mark of the one attempt that an approved revision has here: a failed
/// delivery waits for the person.
fn attempt(c: &Client, t: &V) -> Result<PathBuf> {
    let rev = format!("{}/{}", c.device(), t.i("rev"));
    Ok(spent(&jobs::dir(c, t.s("id"))?.join("land"), &digest(rev)))
}
/// Whether the delivery of a ticket that has landed already is taken up again by
/// `deliver` once its job is gone.
pub(crate) fn delivers(c: &Client, t: &V) -> Result<bool> {
    Ok(backlog::rests(t) && t["evidence"].has("approval") && !attempt(c, t)?.exists())
}
/// A delivery approved away from this device, from the dashboard for
/// instance, is delivered here: this device holds the verified commit. The
/// runner checks the commit, recipe and base again before it delivers.
pub(crate) fn deliver<'a>(
    c: &Client,
    may: impl Fn(&V) -> bool,
    portal: impl Fn(&V) -> Option<&'a str>,
) -> Result<Vec<V>> {
    let mut started = vec![];
    let mut lists = BTreeMap::new();
    let page = c.list(json!({"state":"landing","limit":100}))?;
    for t in page["tickets"].list() {
        let id = t.s("id");
        if t["claim"]["device"] != c.device()
            || !t["evidence"].has("approval")
            || !may(t)
            || !jobs::running(c, id)?.is_null()
        {
            continue;
        }
        // Refused before it touched anything, it is no attempt.
        let used = attempt(c, t)?;
        if waits(c, t, &used)? {
            continue;
        }
        // It may have another ticket to land with.
        if chain::linked(t) {
            let project = t.s("project");
            if !lists.contains_key(project) {
                lists.insert(project, backlog::open(c, &json!(project))?);
            }
            if !chain::due(c, t, &lists[project])? {
                continue;
            }
        }
        let options = json!({"land":true,"portal":portal(t)}).compact();
        started.push(launched(t, jobs::when_free(c, t, &used, &options)))
    }
    Ok(started)
}
fn next(c: &State, id: &str) -> Result<PathBuf> {
    Ok(jobs::dir(c, id)?.join("next.json"))
}
pub(crate) fn fingerprint(c: &State, project: &str, r: &V) -> Result<String> {
    Ok(fingerprints(c, project, r)?.swap_remove(0))
}
/// The one to remember comes first: it goes by the copy of this checkout, so
/// that what others push stops nothing. Where the project follows its remote, a
/// grant may also go by what the remote had, as an earlier release wrote it.
fn fingerprints(c: &State, project: &str, r: &V) -> Result<Vec<String>> {
    let mut all = vec![];
    for follow in [false, true] {
        if follow && !git::follows(r) {
            break;
        }
        let base = git::base_by(c, project, r, &V::Null, &json!({"follow":follow}))?;
        let origin = git::try_git(
            git::source(&base),
            &["remote", "get-url", "--push", "origin"],
        )?;
        let ordered=json!({"repo":base["repo"],"baseRef":base["baseRef"],"main":base["main"],"target":base["target"],"targetSha":base["targetSha"],"start":base["start"],"stageHead":base["stageHead"],"initial":base["initial"]}).compact();
        let signed = |r: &V| signature(&json!([r, ordered, origin]));
        all.extend(recorded(r).iter().map(signed))
    }
    Ok(all)
}
pub(crate) fn remember_plan(c: &Client, tickets: &[V], expected: &[String]) -> Result<bool> {
    if tickets.len() != expected.len() {
        return Ok(false);
    }
    let mut permits = vec![];
    for (t, hash) in tickets.iter().zip(expected) {
        let project = t.s("project");
        let r = c.recipe(project)?;
        if fingerprint(c, project, &r)? != *hash {
            return Ok(false);
        }
        permits.push(json!({"id":t["id"],"project":project,"plan":t["workspacePlan"]["id"],"device":c.device(),"rev":t["rev"],"fingerprint":hash,"budget":r["budget"]}))
    }
    for p in permits.iter().skip(1) {
        write_json(next(c, p.s("id"))?, p)?
    }
    Ok(true)
}
fn step(c: &Client, id: &str, portal: Option<&str>) -> Result<Option<V>> {
    let file = next(c, id)?;
    let used = spent(&file, "spent");
    if !file.exists() || jobs::running(c, id)?.is_object() {
        return Ok(None);
    }
    let p = read_json(file, V::Null)?;
    if p["device"] != c.device() || p["id"] != id {
        return Ok(None);
    }
    let t = c.ticket(id)?;
    if t["state"] != "open"
        || t["rev"] != p["rev"]
        || t["project"] != p["project"]
        || t["workspacePlan"]["id"] != p["plan"]
        || t.b("busy")
        || t.i("blocked") > 0
        || t.b("started")
        || t.has("point")
        || t.b("needsAccess")
        || t.i("attempts") != 0
        || waits(c, &t, &used)?
    {
        return Ok(None);
    }
    let me = c.me()?;
    if me.b("paused")
        || t["assignee"] != me["actor"]["account"]
        || !me["projects"].list().iter().any(|entry| {
            entry["id"] == t["project"]
                && entry["role"] != "reader"
                && entry["spaces"]
                    .list()
                    .contains(&t["workspacePlan"]["space"])
        })
    {
        return Ok(None);
    }
    if backlog::asked(c, t.s("assignee"))? >= c.recipe(t.s("project"))?.i("maxDecisions") {
        return Ok(None);
    }
    let known = fingerprints(c, t.s("project"), &c.recipe(t.s("project"))?)?;
    if !known.iter().any(|hash| p["fingerprint"] == *hash) {
        return Ok(None);
    }
    if let Some(later) = halted(c, &t)? {
        return Ok(Some(later));
    }
    let options = json!({"budget":p["budget"],"portal":portal}).compact();
    let row = placed(c, &t, jobs::when_free(c, &t, &used, &options))?;
    let begun = json!({"id":id,"project":t["project"],"pending":true});
    Ok(row.map(|row| if row.has("at") { row } else { begun }))
}
/// Starts the next ticket of an accepted plan, once this one is delivered. That is
/// done whatever becomes of the next one, which comes with what stops it, if any.
pub(crate) fn advance(c: &Client, t: &V) -> Option<V> {
    if t["state"] != "delivered" || !t.has("workspacePlan") || joint(t) {
        return None;
    }
    let p = &t["workspacePlan"];
    let rows = c.list(json!({"workspacePlan":p["id"]})).ok()?;
    let follows = |t: &&V| t["workspacePlan"].i("position") == p.i("position") + 1;
    let next = rows["tickets"].list().iter().find(follows)?;
    let row = step(c, next.s("id"), None).unwrap_or_else(|e| Some(launched(next, Err(e))))?;
    if row.has("why") {
        return Some(json!({"id":next["id"],"started":false,"why":row["why"]}));
    }
    (!row.has("at")).then_some(row)
}
fn outage(c: &State) -> PathBuf {
    c.root.join("outage.json")
}
fn cut_short(c: &State, id: &str) -> Result<PathBuf> {
    Ok(jobs::dir(c, id)?.join("outage.json"))
}
/// The account Claude Code is signed in to, as a mark that tells it from the
/// others and names nobody. Empty when Claude Code does not say.
pub(crate) fn account() -> String {
    let mut ask = Command::new(process::claude());
    let told = process::capture(ask.args(["auth", "status", "--json"]), 12, 65536);
    let told = told.map(|said| serde_json::from_str::<V>(&said.out).unwrap_or_default());
    let Some(now) = told.ok().filter(|v| v.b("loggedIn")) else {
        return String::new();
    };
    // The stored one goes with the tokens. The others can lag behind them, but
    // tell apart two people of an organization, or two plans of a person.
    let marks = [
        "storedLoginOrganizationUuid",
        "orgId",
        "email",
        "authMethod",
        "apiProvider",
        "subscriptionType",
        "planTier",
    ];
    digest(json!(marks.map(|key| &now[key])).to_string())
}
/// A session has ended. When Claude had no quota left or did not answer, the
/// next ones would fail the same way on this account: the service holds its
/// starts, then takes this ticket up again. The first answer lifts the wait,
/// whoever got it. `began` is the account the session began on.
pub(crate) fn outcome(c: &State, t: &V, run: &V, began: &str) -> Result<()> {
    let (file, own) = (outage(c), cut_short(c, t.s("id"))?);
    let sent = run["usage"].i("requests") > 0;
    if !run.has("outage") {
        if sent {
            ipc::forget(&file);
            ipc::forget(&own)
        }
        return Ok(());
    }
    // An open session follows the person to another account. Which of the two
    // was refused is then unknown: a start tells it for the one in use.
    let account = account();
    let known = account == began;
    let mut all = read_json(&file, V::Null)?;
    let (prior, at) = (all[&account].take(), now());
    // Jobs that run side by side fail together, and count once.
    let tries = prior.i("tries") + i64::from(prior.i("until") <= at);
    let first = if known { 300_000 } else { 60_000 };
    let first: i64 = envvar("RELAIS_TEST_OUTAGE_MS").parse().unwrap_or(first);
    let until = if known && run.i("outage") > at {
        // The clock of this machine may be a little ahead.
        run.i("outage") + 2000
    } else {
        at + (first << (tries - 1).clamp(0, 10)).min(3_600_000)
    };
    all[&account] = json!({"tries":tries,"until":until.max(prior.i("until"))});
    write_json(&file, &all)?;
    let sent = read_json(&own, V::Null)?.i("sent") + i64::from(sent);
    let again = jobs::permits(c, t.s("id"), "again")?;
    write_json(
        &own,
        &json!({"session":t["claim"]["session"],"sent":sent,"again":again}),
    )
}
/// Marks a ticket whose job ended without its session being at fault: the
/// machine stopped, the store was out of reach, or another delivery came first.
/// The service takes it up again as after an outage, and other starts need not
/// wait. `checks` says that they are all that was left to do.
pub(crate) fn cut(c: &State, t: &V, checks: bool) -> Result<()> {
    let sent = read_json(cut_short(c, t.s("id"))?, V::Null)?.i("sent") + 1;
    let more = json!({"sent":sent,"checks":checks.then_some(true)});
    mark(c, t, more.compact())
}
fn mark(c: &State, t: &V, more: V) -> Result<()> {
    let again = jobs::permits(c, t.s("id"), "again")?;
    let own = json!({"session":t["claim"]["session"],"again":again,"rev":t["rev"]});
    write_json(cut_short(c, t.s("id"))?, &own.with(more))
}
/// The same for the checks that a person asked for again and that got no answer, or
/// no place: the service asks for them in the same words. Their own word counts
/// for none of its tries. Nothing is left of it when it does not.
pub(crate) fn recheck(c: &Client, t: &V) -> Result<bool> {
    mark(c, t, json!({"checks":true}))?;
    let taken = interrupted(c, t)?;
    if !taken {
        ipc::forget(&cut_short(c, t.s("id"))?)
    }
    Ok(taken)
}
/// Whether those checks are all that is left to do for a ticket that the service
/// takes up. What was said of it since is for a session.
pub(crate) fn rechecks(c: &Client, t: &V) -> Result<bool> {
    let own = read_json(cut_short(c, t.s("id"))?, V::Null)?;
    Ok(own.b("checks")
        && (own["rev"] == t["rev"] || unsaid(&c.get(t.s("id"))?, own.i("rev")))
        && interrupted(c, t)?)
}
/// What was cut or answered is left to the person.
pub(crate) fn leave(c: &State, t: &V) -> Result<()> {
    ipc::forget(&cut_short(c, t.s("id"))?);
    ipc::forget(&path(c, t.s("id"))?);
    Ok(())
}
/// Until when the service starts no session. A wait holds the account that was
/// refused: signed in to another one, its own limit is found out by a start.
pub(crate) fn hold(c: &State) -> Result<i64> {
    let all = read_json(outage(c), V::Null)?;
    // Who is signed in only matters while something waits.
    if held_until(&all, "") <= now() {
        return Ok(0);
    }
    Ok(held_until(&all, &account()))
}
/// One that does not say who was refused holds everyone. All of them hold an
/// account that is not known.
fn held_until(all: &V, account: &str) -> i64 {
    let all = all.as_object().into_iter().flatten();
    all.filter(|(who, _)| account.is_empty() || who.is_empty() || *who == account)
        .map(|(_, wait)| wait.i("until"))
        .max()
        .unwrap_or(0)
}
/// Whether an outage or the like is all that stopped this ticket. It is taken
/// up again once for each: a launch that then fails for another reason is left
/// to the person, like sessions cut each time they get somewhere. So is a ticket
/// whose start they took back, or whose request changed since.
pub(crate) fn interrupted(c: &Client, t: &V) -> Result<bool> {
    if t["claim"]["device"] != c.device() || t.i("blocked") > 0 || !t.b("started") {
        return Ok(false);
    }
    let own = read_json(cut_short(c, t.s("id"))?, V::Null)?;
    if !own.is_object()
        || own["session"] != t["claim"]["session"]
        || own.i("sent") > 3
        || own.i("again") != jobs::permits(c, t.s("id"), "again")? as i64
    {
        return Ok(false);
    }
    // A person pauses a ticket too: nothing has changed on this one since, but
    // for the notes it was given. Whoever asks for its checks again knows what
    // stopped it.
    let checks = own.b("checks");
    Ok(match t["point"].s("kind") {
        kind if kind == "pause" || checks => {
            let same = own["rev"] == t["rev"]
                || own.has("rev") && changed(&c.get(t.s("id"))?, own.i("rev")) == 0;
            same && (!checks || untouched(c, t))
        }
        kind => kind == "machine",
    })
}
/// Whether the worktree of a ticket still has the work whose checks are to be played
/// again. Whoever has changed it since knows what comes next.
fn untouched(c: &State, t: &V) -> bool {
    git::read(c, t.s("id")).is_ok_and(|w| {
        let commit = t["evidence"]["sha"].as_str();
        git::holds(&w, commit.unwrap_or(git::handed(&w))).unwrap_or(false)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_others_push_leaves_a_plan_as_it_was_confirmed() -> Result<()> {
        let (tmp, c) = crate::tests::isolated()?;
        let (root, far) = (tmp.path().join("shop"), tmp.path().join("far"));
        let run = |args: &[&str]| git::git(&root, args);
        private_dir(&root)?;
        run(&["init", "-q", "-b", "main"])?;
        run(&["config", "user.name", "Test"])?;
        run(&["config", "user.email", "test@localhost"])?;
        let commit = |name: &str| run(&["commit", "-q", "--allow-empty", "-m", name]);
        commit("Initial")?;
        run(&["clone", "-q", "--bare", ".", &far.to_string_lossy()])?;
        run(&["remote", "add", "origin", &far.to_string_lossy()])?;
        run(&["fetch", "-q", "origin"])?;
        // Someone else pushes, and this checkout only hears of it.
        let theirs = |name: &str| -> Result<()> {
            run(&["checkout", "-q", "--detach", "origin/main"])?;
            commit(name)?;
            run(&["push", "-q", "origin", "HEAD:main"])?;
            run(&["checkout", "-q", "main"]).map(drop)
        };
        theirs("One")?;
        c.bind("shop", &root, true)?;
        let r = crate::config::defaults().with(json!({"base":"main","delivery":"github"}));
        let known = || fingerprints(&c, "shop", &r);
        // By this copy, then by the remote, as an earlier release could.
        let all = known()?;
        let (confirmed, earlier) = (&all[0], &all[all.len() / 2]);
        assert_eq!(fingerprint(&c, "shop", &r)?, *confirmed);
        assert_ne!(confirmed, earlier);
        theirs("Two")?;
        let now = known()?;
        assert!(now.contains(confirmed) && !now.contains(earlier));
        commit("Mine")?;
        assert!(!known()?.contains(confirmed));
        Ok(())
    }
    #[test]
    fn a_wait_holds_the_account_that_was_refused() {
        let held = |all: &V| ["a", "b", "c", ""].map(|who| held_until(all, who));
        let all = json!({"a":{"until":5},"b":{"until":9}});
        assert_eq!(held(&all), [5, 9, 0, 9]);
        // Nobody could say who this one was for.
        assert_eq!(held(&all.with(json!({"":{"until":7}}))), [7, 9, 7, 9]);
        // Nothing waits, or an earlier release wrote it.
        assert_eq!(held(&V::Null), [0; 4]);
        assert_eq!(held(&json!({"tries":1,"until":9})), [0; 4]);
    }
    #[test]
    fn a_grant_outlives_an_update_of_the_defaults() {
        let now = crate::config::defaults();
        let holds = |grant: &V, now: &V| {
            let grant = signature(&settled(grant));
            recorded(now).iter().any(|r| signature(r) == grant)
        };
        // The defaults of 0.17.3 to 0.18.4, of 0.15.0 to 0.17.2, then older ones.
        let recent = json!({"model":"opus","effort":"high","reviewLines":400,"leadOutput":20000,
            "workerOutput":20000,"leadWindow":400000,"workerWindow":250000,
            "sessionTTL":"1h","subagentTTL":"5m"});
        let recent = now.clone().with(recent);
        let older = recent.clone().with(json!({"leadOutput":8000}));
        let oldest = older.clone().with(json!({"leadWindow":300000}));
        let typed = now.clone().with(json!({"reviewLines":400}));
        // Written before these settings were there.
        let mut before = now.clone();
        before.without(&["deploySeconds", "maxPressure", "tidyAfter"]);
        for grant in [&recent, &older, &oldest, &before] {
            assert!(holds(grant, &now) && holds(grant, &typed), "{grant}");
        }
        for chosen in [
            json!({"workerOutput":8000}),
            json!({"leadOutput":15000}),
            json!({"reviewLines":100}),
        ] {
            let chosen = now.clone().with(chosen);
            assert!(
                !holds(&recent, &chosen) && !holds(&chosen, &now),
                "{chosen}"
            );
        }
    }
}
