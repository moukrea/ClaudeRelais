//! A store event is never authority to run code. A single-use local grant
//! binds it to the checked-out tree, device, recipe, session and old budget.
use crate::{client::Client, common::*, config::State, git, jobs};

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
    for k in ["flow", "review", "reviewLines", "agentTTL"] {
        if copy[k] == usual[k] {
            copy.without(&[k])
        }
    }
    copy
}
pub(crate) fn held(c: &Client, t: &V) -> Result<bool> {
    let p = read(c, t.s("id"))?;
    if p["device"] != c.device()
        || p["session"] != t["claim"]["session"]
        || p["device"] != t["claim"]["device"]
    {
        return Ok(false);
    }
    Ok((t["rev"] == p["rev"]
        && t["state"] == "waiting"
        && matches!(t["point"].s("kind"), "question" | "plan"))
        || (t.i("rev") == p.i("rev") + 1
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
        || t.b("blocked")
        || t["usage"].n("usd") + 0.01 > p.n("budget")
    {
        return Ok(None);
    }
    let r = c.recipe(t.s("project"))?;
    if p["recipe"] != signature(&settled(&r)) {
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
fn spent(path: &Path, suffix: &str) -> PathBuf {
    let mut file = path.as_os_str().to_os_string();
    file.push(".");
    file.push(suffix);
    file.into()
}
pub(crate) fn resume(c: &Client, rows: &[V], portal: Option<&str>) -> Result<Vec<V>> {
    let mut resumed = vec![];
    for s in rows {
        let id = s.s("id");
        let run = s.i("resume") == 1 || s.b("resume");
        if s["kind"] == "ready" && !run {
            if let Ok(Some(out)) = step(c, id, portal) {
                resumed.push(out)
            }
            continue;
        }
        if !run || !matches!(s.s("kind"), "answered" | "ready") || !jobs::running(c, id)?.is_null()
        {
            continue;
        }
        let p = read(c, id)?;
        if p["device"] != c.device() || s.i("rev") != p.i("rev") + 1 {
            continue;
        }
        let used = spent(
            &path(c, id)?,
            &digest(format!("{}/{}", p.s("device"), p.i("rev"))),
        );
        if used.exists() {
            continue;
        }
        let t = c.ticket(id)?;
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
        if let Ok(Some(budget)) = reply_budget(c, &t) {
            let options =
                json!({"budget":budget,"bundle":t.has("bundle"),"portal":portal}).compact();
            if let Ok(Some(task)) = jobs::when_free(c, &t, &used, &options) {
                resumed.push(task.data)
            }
        }
    }
    Ok(resumed)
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
        // One attempt per approved revision: a failed delivery waits for the person.
        let used = spent(
            &jobs::dir(c, id)?.join("land"),
            &digest(format!("{}/{}", c.device(), t.i("rev"))),
        );
        if used.exists() {
            continue;
        }
        let options = json!({"land":true,"portal":portal(t)}).compact();
        if let Ok(Some(task)) = jobs::when_free(c, t, &used, &options) {
            started.push(task.data)
        }
    }
    Ok(started)
}
fn next(c: &State, id: &str) -> Result<PathBuf> {
    Ok(jobs::dir(c, id)?.join("next.json"))
}
pub(crate) fn fingerprint(c: &State, project: &str, r: &V) -> Result<String> {
    let base = git::current_base(c, project, r, &V::Null)?;
    let origin = git::try_git(
        git::source(&base),
        &["remote", "get-url", "--push", "origin"],
    )?;
    let ordered=json!({"repo":base["repo"],"baseRef":base["baseRef"],"main":base["main"],"target":base["target"],"targetSha":base["targetSha"],"start":base["start"],"stageHead":base["stageHead"],"initial":base["initial"]}).compact();
    Ok(signature(&json!([settled(r), ordered, origin])))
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
    let lock = spent(&file, "spent");
    if !file.exists() || lock.exists() || jobs::running(c, id)?.is_object() {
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
        || t.b("blocked")
        || t.b("started")
        || t.has("point")
        || t.b("needsAccess")
        || t.i("attempts") != 0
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
    if c.list(json!({"inbox":1,"mine":t["assignee"],"limit":1}))?
        .i("total")
        >= c.recipe(t.s("project"))?.i("maxDecisions")
    {
        return Ok(None);
    }
    if p["fingerprint"] != fingerprint(c, t.s("project"), &c.recipe(t.s("project"))?)? {
        return Ok(None);
    }
    let options = json!({"budget":p["budget"],"portal":portal}).compact();
    Ok(jobs::when_free(c, &t, &lock, &options)?
        .map(|_| json!({"id":id,"project":t["project"],"pending":true})))
}
pub(crate) fn advance(c: &Client, t: &V) -> Result<Option<V>> {
    if t["state"] != "delivered" || !t.has("workspacePlan") || joint(t) {
        return Ok(None);
    }
    let p = &t["workspacePlan"];
    let rows = c.list(json!({"workspacePlan":p["id"]}))?;
    if let Some(t) = rows["tickets"]
        .list()
        .iter()
        .find(|t| t["workspacePlan"].i("position") == p.i("position") + 1)
    {
        step(c, t.s("id"), None)
    } else {
        Ok(None)
    }
}
