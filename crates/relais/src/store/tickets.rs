use super::*;
use links::{CONFLICT, OUTSTANDING};
use rusqlite::params_from_iter;

// The other tickets of a project that an agent works on now. A ticket a person
// or their conversation does by hand is not one, nor a review left to a person,
// nor a claim whose device gave no sign for ten minutes: it holds no place, and
// finds its work where it left it when it comes back.
macro_rules! running {
    () => {
        "x.project=t.project AND x.id!=t.id AND json_extract(x.data,'$.state') IN ('working','review','landing')
      AND coalesce(json_extract(x.data,'$.claim.manual'),0)=0 AND json_extract(x.data,'$.point') IS NULL
      AND (coalesce(json_extract(x.data,'$.claim.watched'),0)=0 OR max(x.updated,coalesce((SELECT seen FROM activity a
        WHERE a.ticket=x.id AND a.device=json_extract(x.data,'$.claim.device') AND a.session=json_extract(x.data,'$.session')),0))>unixepoch()*1000-600000)"
    };
}
// One that waits for the next ticket, to land with it: nobody works on it, and
// it keeps its files for the time its device has said.
macro_rules! resting {
    () => {
        "x.project=t.project AND x.id!=t.id AND json_extract(x.data,'$.state')='landing'
      AND json_extract(x.data,'$.point.holds')=1 AND json_extract(x.data,'$.point.until')>unixepoch()*1000"
    };
}
// The files and folders of a scope, each as a prefix that ends with a slash.
macro_rules! paths {
    ($of:literal) => {
        concat!(
            "(SELECT rtrim(substr(value,1,instr(value||':',':')-1),'/')||'/' AS p FROM json_each(",
            $of,
            ".data,'$.scope'))"
        )
    };
}
// A project is busy once those tickets fill the places it allows.
const BUSY: &str = concat!(
    "((SELECT count(*) FROM tickets x WHERE ",
    running!(),
    ")>=coalesce((SELECT parallel FROM capacity c WHERE c.project=t.project),1))"
);
// One of them that names a file or a folder this open ticket names too. A
// report changes no file, and a ticket without a scope tells nothing. Nor do
// those it starts from count, which may be left out as long as they rest.
macro_rules! overlap {
    ($left:literal) => {
        concat!(
            "CASE WHEN json_extract(t.data,'$.state')='open' AND json_extract(t.data,'$.proof')!='report' THEN (SELECT x.id FROM tickets x WHERE (",
            running!(),
            " OR ",
            resting!(),
            $left,
            ") AND json_extract(x.data,'$.proof')!='report' AND EXISTS(SELECT 1 FROM ",
            paths!("t"),
            " m,",
            paths!("x"),
            " n WHERE substr(m.p,1,length(n.p))=n.p OR substr(n.p,1,length(m.p))=m.p) ORDER BY x.updated,x.id LIMIT 1) END"
        )
    };
}
const OVERLAP: &str = overlap!("");
const OVERLAP_ON: &str = overlap!(" AND x.id NOT IN (SELECT value FROM json_each(?))");
const STATE: &str = "json_extract(data,'$.state')";
const MISSING: &str = "Ticket not found";
fn fields() -> String {
    format!("id,project,author,created,updated,rev,data,(SELECT count(*) {OUTSTANDING}) AS blocked,
      {BUSY} AS busy, {OVERLAP} AS overlap, (SELECT seen FROM activity a WHERE a.ticket=t.id AND a.device=json_extract(t.data,'$.claim.device')
      AND a.session=json_extract(t.data,'$.session')) AS pulse")
}
pub(super) fn heartbeat(db: &Connection, ps: &[V], a: &V, id: &str, session: &str) -> Result<V> {
    let project = one(db, "SELECT project FROM tickets WHERE id=?", [id])?;
    check!(project.is_object(), 404, MISSING);
    access(ps, project.s("project"), "member")?;
    let now = now();
    let n=db.execute("INSERT OR REPLACE INTO activity(ticket,device,session,seen) SELECT id,?,?,? FROM tickets
    WHERE id=? AND json_extract(data,'$.claim.device')=? AND json_extract(data,'$.session')=? AND json_extract(data,'$.claim.watched')=1
    AND json_extract(data,'$.state') IN ('working','review','landing')",params![a.s("device"),session,now,id,a.s("device"),session])?;
    check!(n == 1, 409, "Inactive claim or session");
    Ok(json!({"seen":now}))
}
fn can_see(ps: &[V], project: &str) -> bool {
    ps.iter().any(|p| p["id"] == project)
}
fn visible(db: &Connection, ps: &[V], mut rows: Vec<V>) -> Result<Vec<V>> {
    let mut ids = BTreeSet::new();
    for row in &mut rows {
        let body = serde_json::from_str::<V>(row.s("data"))?;
        ids.extend(body["depends"].strings().into_iter().map(str::to_owned));
        row.without(&["data"]);
        row.merge(body);
    }
    let mut hidden = BTreeMap::new();
    let mut withdrawn = BTreeSet::new();
    if !ids.is_empty() {
        for d in all(db,"SELECT id,project,json_extract(data,'$.state') AS state,json_extract(data,'$.point.kind') AS point FROM tickets WHERE id IN (SELECT value FROM json_each(?))",[json!(ids).to_string()])?{
            if d["state"]=="retired"{withdrawn.insert(d.s("id").to_owned());}
            if !can_see(ps,d.s("project")){
                hidden.insert(d.s("id").to_owned(),match d.s("state"){"retired"=>"withdrawn","delivered"=>"delivered",_ if d["point"]=="request"=>"pending",_=>"accepted"});
            }
        }
    }
    for t in &mut rows {
        let outside = t["depends"]
            .strings()
            .into_iter()
            .filter_map(|s| hidden.get(s).copied())
            .collect::<Vec<_>>();
        if t["depends"]
            .strings()
            .iter()
            .any(|s| withdrawn.contains(*s))
        {
            t["withdrawn"] = json!(true)
        }
        if let Some(peers) = t
            .get_mut("evidence")
            .and_then(|e| e.get_mut("peers"))
            .and_then(V::as_array_mut)
        {
            peers.retain(|p| can_see(ps, p.s("project")));
        }
        if t["claim"].b("watched") && active(t) {
            let seen = t.i("pulse").max(t.i("updated"));
            t.merge(json!({"lastSeen":seen,"stale":now()-seen>120000}));
        }
        t.without(&["pulse"]);
        // Null says that nothing overlaps, and absent that nothing was compared.
        if t["state"] != "open" {
            t.without(&["overlap"])
        }
        let busy = t.i("busy") == 1;
        let needs = joint(t) && !outside.is_empty();
        let ready = t["state"] == "open"
            && !t.has("point")
            && t.b("started")
            && t.i("notBefore") <= now()
            && !busy
            && t.i("blocked") == 0
            && !needs;
        t.merge(json!({"busy":busy,"ready":ready,"hidden":outside.len()}));
        if !outside.is_empty() {
            t["outside"] = json!(outside);
            if needs {
                t["needsAccess"] = json!(true)
            }
            if let Some(v) = t["depends"].as_array_mut() {
                v.retain(|id| !hidden.contains_key(id.text()))
            }
            if let Some(v) = t.get_mut("conditions").and_then(V::as_array_mut) {
                v.retain(|c| !hidden.contains_key(c.s("id")))
            }
        }
    }
    Ok(rows)
}
pub(super) fn detail(db: &Connection, ps: &[V], id: &str) -> Result<V> {
    history(db, ps, id, 0)
}
/// A ticket with 200 entries of its history: the latest, or those before one.
pub(super) fn history(db: &Connection, ps: &[V], id: &str, before: i64) -> Result<V> {
    let rows = all(
        db,
        &format!("SELECT {} FROM tickets t WHERE id=?", fields()),
        [id],
    )?;
    check!(
        rows.first().is_some_and(|t| can_see(ps, t.s("project"))),
        404,
        MISSING
    );
    let ticket = visible(db, ps, rows)?.remove(0);
    let events=all(db,"SELECT rev,at,actor,device,action,detail FROM events WHERE ticket=? AND rev<=? ORDER BY rev DESC LIMIT 200",params![id,if before>0{ticket.i("rev").min(before-1)}else{ticket.i("rev")}])?;
    let bounds = |e: Option<&V>| e.map_or(0, |e| e.i("rev"));
    let files = all(
        db,
        "SELECT rev,n,type,name,size FROM files WHERE ticket=? AND rev BETWEEN ? AND ? ORDER BY n",
        params![id, bounds(events.last()), bounds(events.first())],
    )?;
    let mut result = json!({"ticket":ticket,"events":events});
    if !files.is_empty() {
        result["files"] = json!(files)
    }
    if !ticket["findings"].list().is_empty() {
        let keys = (1..=ticket["findings"].list().len())
            .map(|n| format!("finding-{id}-{n}"))
            .collect::<Vec<_>>();
        let mut followups = json!({});
        for row in all(db,"SELECT id,json_extract(data,'$.origin') AS origin FROM tickets WHERE project=? AND json_extract(data,'$.origin') IN (SELECT value FROM json_each(?))",params![ticket.s("project"),json!(keys).to_string()])?{
            if let Some(k)=keys.iter().position(|key|key==row.s("origin")){followups[(k+1).to_string()]=row["id"].clone()}
        }
        result["followups"] = followups;
    }
    Ok(result)
}
pub(super) fn selected<'a>(ps: &'a [V], q: &Query) -> Vec<&'a str> {
    let ids = q
        .all("project")
        .into_iter()
        .filter(|x| !x.is_empty())
        .collect::<Vec<_>>();
    ps.iter()
        .filter(|p| {
            (ids.is_empty() || ids.contains(&p.s("id")))
                && (q.get("space").is_empty() || p["spaces"].strings().contains(&q.get("space")))
        })
        .map(|p| p.s("id"))
        .collect()
}
const RECENT: &str = "updated DESC,id";
pub(super) fn search(db: &Connection, ps: &[V], q: &Query) -> Result<V> {
    let mut filters = vec!["project IN (SELECT value FROM json_each(?))".to_owned()];
    use rusqlite::types::Value as Param;
    let mut args = vec![Param::Text(json!(selected(ps, q)).to_string())];
    let days = q.num("days", 0, 0, 3650)?;
    if days > 0 {
        filters.push("created>=?".into());
        args.push(Param::Integer(now() - days * DAY))
    }
    if !q.get("since").is_empty() {
        let since = q.get("since").parse::<i64>().ok().filter(|n| *n >= 0);
        check!(since.is_some(), 400, "Use a time in milliseconds");
        filters.push("updated>=?".into());
        args.push(Param::Integer(since.unwrap_or_default()))
    }
    let term = q.get("q").trim();
    if !term.is_empty() {
        check!(term.encode_utf16().count() < 300);
        // Each word must be found, wherever it stands: a search is typed as a
        // few keywords more often than as the exact phrase.
        for word in term.split_whitespace().take(12) {
            filters.push("instr(lower(t.id||' '||json_extract(data,'$.title')||' '||json_extract(data,'$.criteria')||' '||json_extract(data,'$.external')||' '||json_extract(data,'$.topic')),lower(?))>0".into());
            args.push(Param::Text(word.into()))
        }
    }
    for field in [
        "topic",
        "risk",
        "route",
        "assignee",
        "bundle",
        "workspacePlan",
    ] {
        if !q.get(field).is_empty() {
            let key = if field == "workspacePlan" {
                "workspacePlan.id"
            } else {
                field
            };
            filters.push(format!("json_extract(data,'$.{key}')=?"));
            args.push(Param::Text(q.get(field).into()));
        }
    }
    if !q.get("mine").is_empty() {
        filters.push("(author=? OR json_extract(data,'$.assignee')=? OR json_extract(data,'$.claim.account')=?)".into());
        args.extend(vec![Param::Text(q.get("mine").into()); 3]);
    }
    if q.get("inbox") == "1" {
        filters.push(links::inbox())
    }
    if q.get("findings") == "1" {
        filters.push("json_array_length(data,'$.findings')>0".into())
    }
    if q.get("ready") == "1" {
        filters.push(format!("{STATE}='open' AND json_extract(data,'$.point') IS NULL AND json_extract(data,'$.started')=1 AND coalesce(json_extract(data,'$.notBefore'),0)<={} AND NOT EXISTS(SELECT 1 {OUTSTANDING}) AND NOT {BUSY}", now()))
    }
    let cond = filters.join(" AND ");
    let grouped = all(
        db,
        &format!(
            "SELECT {STATE} AS state,count(*) AS count FROM tickets t WHERE {cond} GROUP BY state"
        ),
        params_from_iter(&args),
    )?;
    let mut counts = json!({});
    let mut states = vec![];
    let mut total = 0;
    for r in &grouped {
        counts[r.s("state")] = r["count"].clone();
        if match q.get("state") {
            "" => true,
            "active" => !closed(r),
            s => s.split(',').any(|s| s == r["state"]),
        } {
            total += r.i("count");
            states.push(r.s("state"))
        }
    }
    let offset = q.get("offset").parse::<i64>().unwrap_or(0).max(0);
    let limit = q.get("limit").parse::<i64>().unwrap_or(40).clamp(1, 100);
    let order = if !q.get("workspacePlan").is_empty() {
        "json_extract(data,'$.workspacePlan.position')"
    } else if !q.get("bundle").is_empty() {
        "json_extract(data,'$.step')"
    } else if q.get("order") == "priority" {
        "json_extract(data,'$.priority'),created,id"
    } else {
        RECENT
    };
    // The cursor of the last ticket read: the next page starts right after it,
    // whatever has moved to the top since.
    let mut cond = cond;
    let after = re!(r"^(\d{1,15})-(R-[A-F0-9]{10})$").captures(q.get("after"));
    check!(
        if after.is_some() {
            order == RECENT && offset == 0
        } else {
            q.get("after").is_empty()
        },
        400,
        "Start again without a cursor"
    );
    if let Some(m) = after {
        let at = m[1].parse::<i64>()?;
        cond.push_str(" AND (updated<? OR (updated=? AND id>?))");
        args.extend([
            Param::Integer(at),
            Param::Integer(at),
            Param::Text(m[2].into()),
        ])
    }
    args.extend([
        Param::Text(json!(states).to_string()),
        Param::Integer(limit + 1),
        Param::Integer(offset),
    ]);
    // The page is chosen first. Only its tickets are then read whole and
    // compared with the others.
    let mut rows = if total == 0 {
        vec![]
    } else {
        all(
            db,
            &format!(
                "SELECT {} FROM tickets t WHERE id IN (
          SELECT id FROM tickets t WHERE {cond} AND {STATE} IN (SELECT value FROM json_each(?))
          ORDER BY {order} LIMIT ? OFFSET ?) ORDER BY {order}",
                fields()
            ),
            params_from_iter(&args),
        )?
    };
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let next = rows
        .last()
        .filter(|_| more && order == RECENT)
        .map(|t| format!("{}-{}", t.i("updated"), t.s("id")));
    Ok(
        json!({"tickets":visible(db,ps,rows)?,"total":total,"offset":offset,"counts":counts,"next":next})
            .compact(),
    )
}
pub(super) fn graph(db: &Connection, ps: &[V], t: &V, id: &str, project: &str) -> Result<()> {
    links::validate_uses(db, ps, t, project)?;
    if t["assignee"] != "*" {
        check!(exists(db,"SELECT 1 FROM accounts a WHERE id=? AND (admin=1 OR EXISTS(SELECT 1 FROM memberships m WHERE m.account=a.id AND project=? AND role IN ('manager','member')))",[t.s("assignee"),project])?,400,"The assignee lacks permission to work on this project");
    }
    if !t["depends"].list().is_empty() {
        let deps = t["depends"].to_string();
        let links=all(db,"SELECT project,json_extract(data,'$.bundle') AS bundle,json_extract(data,'$.step') AS step,json_extract(data,'$.steps') AS steps FROM tickets WHERE id IN (SELECT value FROM json_each(?))",[&deps])?;
        check!(
            links.len() == t["depends"].list().len()
                && links.iter().all(|p| can_see(ps, p.s("project"))),
            404,
            "Inaccessible dependency"
        );
        check!(
            links
                .iter()
                .all(|p| !intermediate(p) || p["bundle"] == t["bundle"]),
            409,
            "Use the final ticket ID of the bundle"
        );
        check!(!exists(db,"WITH RECURSIVE tree(v) AS (SELECT value FROM json_each(?) UNION SELECT j.value FROM tree r JOIN tickets t ON t.id=r.v JOIN json_each(t.data,'$.depends') j)
            SELECT 1 FROM tree WHERE v=? LIMIT 1",[&deps,id])?,409,"Circular dependency");
    }
    Ok(())
}
pub(super) fn new_id() -> String {
    format!("R-{}", code(5).to_ascii_uppercase())
}
pub(super) fn insert(
    db: &Connection,
    a: &V,
    id: &str,
    project: &str,
    body: &V,
    at: i64,
) -> Result<()> {
    db.execute("INSERT INTO tickets(id,project,author,created,updated,data,actor,device,action,detail) VALUES(?,?,?,?,?,?,?,?,'create',?)",params![id,project,a.s("account"),at,at,body.to_string(),a.s("account"),a.s("label"),body.s("title")])?;
    Ok(())
}
pub(super) fn bundle(db: &Connection, ps: &[V], a: &V, b: &V) -> Result<V> {
    let project = slug(b.s("project"))?;
    access(ps, project, "member")?;
    let design = field(&b["design"], 4000, 1)?;
    let topic = field(&b["topic"], 100, 1)?;
    let tasks = b["tasks"].list();
    check!(
        (2..=12).contains(&tasks.len()),
        400,
        "A bundle contains 2 to 12 tickets"
    );
    let ids = tasks.iter().map(|_| new_id()).collect::<Vec<_>>();
    let bundle = &ids[ids.len() - 1];
    let now = now();
    for (i, task) in tasks.iter().enumerate() {
        check!(
            task.is_object()
                && !["depends", "conditions", "assignee", "bundle", "route"]
                    .iter()
                    .any(|k| task.has(k)),
            400,
            "The bundle defines step dependencies and the assignee"
        );
        let body=json!({"proof":"command"}).with(task.clone()).with(json!({"design":design,"topic":topic,"bundle":bundle,"origin":format!("bundle-{bundle}"),"depends":if i==0{b["depends"].clone()}else{json!([ids[i-1]])}}));
        let data = lifecycle::spec(&body, a)?.with(json!({"step":i+1,"steps":ids.len()}));
        graph(db, ps, &data, &ids[i], project)?;
        insert(db, a, &ids[i], project, &data, now)?;
    }
    search(db, ps, &Query::new(&format!("bundle={bundle}")))
}
fn attach_proof(db: &Connection, t: &V, b: &mut V) -> Result<Vec<String>> {
    let rows=all(db,"SELECT id,data FROM tickets WHERE json_extract(data,'$.bundle')=? AND json_extract(data,'$.step')<? ORDER BY json_extract(data,'$.step')",params![t.s("bundle"),t.i("step")])?;
    check!(
        rows.len() as i64 == t.i("steps") - 1,
        409,
        "Incomplete bundle"
    );
    let mut notes = vec![];
    let mut scope = vec![];
    for row in rows {
        let item: V = serde_json::from_str(row.s("data"))?;
        let e = &item["evidence"];
        check!(
            item["state"] == "delivered" && e.is_object(),
            409,
            "Incomplete step"
        );
        if item["risk"] == "high" {
            b["high"] = json!(true)
        }
        if item["proof"] == "visual" || !e.b("complete") {
            b["complete"] = json!(false)
        }
        for note in e["assumptions"].strings() {
            notes.push(cut(&format!("{} · {note}", row.s("id")), 400).to_owned())
        }
        scope.extend(e["files"].strings().into_iter().map(str::to_owned));
    }
    notes.extend(opt_array(&b["assumptions"], 8, 400)?);
    b["assumptions"] = json!(notes);
    Ok(scope)
}
fn follow(db: &Connection, ps: &[V], id: &str, b: &V) -> Result<V> {
    let source = detail(db, ps, id)?;
    let t = &source["ticket"];
    access(ps, t.s("project"), "member")?;
    check!(
        t["rev"] == b["rev"] && t["state"] == "delivered",
        409,
        "Deliver the source ticket before opening a follow-up."
    );
    let index = integer(&b["index"], 1, 12)? as usize;
    let item = t["findings"][index - 1]
        .as_str()
        .ok_or_else(|| fault(404, "Finding not found"))?;
    if let Some(other) = source["followups"][index.to_string()].as_str() {
        return Err(fault(409, format!("Already tracked by {other}")));
    }
    Ok(
        json!({"project":t["project"],"title":value_str(b,"title",cut(item,180))?,"criteria":b["criteria"],"proof":value_str(b,"proof","command")?,
        "scope":b["scope"],"topic":t["topic"],"origin":format!("finding-{id}-{index}"),"depends":[value_str(t,"bundle",id)?]}),
    )
}
pub(super) fn change(
    db: &Connection,
    ps: &[V],
    a: &V,
    action: &str,
    body: &V,
    existing: Option<&str>,
    at: i64,
) -> Result<V> {
    let mut b = body.clone();
    if existing.is_none() || action == "follow" {
        if let Some(id) = existing {
            b = follow(db, ps, id, body)?;
        }
        let id = new_id();
        let project = slug(b.s("project"))?;
        let p = access(ps, project, "member")?;
        let t = lifecycle::spec(&b, a)?;
        check!(
            action == "follow" || !t.s("origin").starts_with("finding-"),
            400,
            "Use follow for a finding"
        );
        check!(!t.has("bundle"), 400, "Use the bundle command");
        check!(
            t["assignee"] == a["account"] || p["role"] == "manager",
            403,
            "Only a manager can assign tickets"
        );
        graph(db, ps, &t, &id, project)?;
        insert(db, a, &id, project, &t, at)?;
        return detail(db, ps, &id);
    }
    let id = existing.unwrap();
    let row = one(
        db,
        "SELECT project,author,rev,data FROM tickets WHERE id=?",
        [id],
    )?;
    let project = row.s("project");
    check!(can_see(ps, project), 404, MISSING);
    let p = access(ps, project, "member")?;
    check!(b["rev"] == row["rev"], 409, CONFLICT);
    let mut t: V = serde_json::from_str(row.s("data"))?;
    let prior = if action == "submit" && finale(&t) {
        attach_proof(db, &t, &mut b)?
    } else {
        vec![]
    };
    let shown = !t["point"]["media"].list().is_empty();
    let joined = if matches!(action, "answer" | "correct" | "note") {
        chosen(db, id, a, &body["files"])?
    } else {
        vec![]
    };
    if action == "ask" {
        b["media"] = bound(db, id, &body["media"])?
    }
    let revision = lifecycle::Revision {
        actor: a,
        author: row.s("author"),
        manager: p["role"] == "manager",
        at,
        questions: p["questions"].as_i64().unwrap_or(2),
        checks: p["approval"] == "checks",
    };
    let text = lifecycle::evolve(&mut t, action, &b, revision, &prior)?;
    if joint(&t)
        && matches!(
            action,
            "claim" | "resume" | "submit" | "approve" | "land" | "published" | "merged"
        )
    {
        let peers = links::parents(db, ps, &t, project)?;
        check!(
            action != "submit" || t["evidence"]["peers"] == peers,
            409,
            "Joint check revisions do not match the delivered commits"
        );
    }
    if action == "edit" {
        graph(db, ps, &t, id, project)?;
    }
    if matches!(action, "claim" | "resume") {
        check!(
            !paused(db)?,
            409,
            "Launches are paused. Lift the pause with claude-relais admin pause --off."
        );
        links::validate_uses(db, ps, &t, project)?;
        check!(
            !exists(
                db,
                &format!("SELECT 1 FROM tickets t WHERE id=? AND EXISTS(SELECT 1 {OUTSTANDING})"),
                [id]
            )?,
            409,
            "Dependencies must be delivered first"
        );
        if t.has("bundle") && t.i("step") > 1 {
            check!(
                exists(
                    db,
                    "SELECT 1 FROM tickets WHERE id=? AND json_extract(data,'$.stageDevice')=?",
                    [t["depends"][0].text(), a.s("device")]
                )?,
                403,
                "Continue on the device that owns the bundle"
            )
        }
    }
    // An agent that starts or goes on needs a free place in its project. A
    // finished commit that only has to land takes none.
    if matches!(action, "claim" | "resume") && t["state"] != "landing" && !t["claim"].b("manual") {
        check!(
            !exists(
                db,
                &format!("SELECT 1 FROM tickets t WHERE id=? AND {BUSY}"),
                [id]
            )?,
            409,
            "This project already runs as many tickets as it allows"
        );
    }
    // Started by itself, never beside a ticket that changes the same files.
    // Asked for by name, it starts all the same.
    if action == "claim" && b.b("auto") {
        let other = one(
            db,
            &format!("SELECT {OVERLAP_ON} AS id FROM tickets t WHERE id=?"),
            [json!(t["on"].list()).to_string().as_str(), id],
        )?;
        check!(
            other["id"].is_null(),
            409,
            format!("Another ticket changes the same files: {}", other.s("id"))
        );
    }
    let raw = t.to_string();
    check!(raw.encode_utf16().count() < 120000, 400, "Ticket too long");
    let n=db.execute("UPDATE tickets SET updated=?,rev=rev+1,data=?,actor=?,device=?,action=?,detail=? WHERE id=? AND rev=?",
        params![at,raw,a.s("account"),a.s("label"),action,text,id,row.i("rev")])?;
    check!(n == 1, 409, CONFLICT);
    if !joined.is_empty() {
        db.execute(
            "UPDATE files SET rev=? WHERE ticket=? AND n IN (SELECT value FROM json_each(?))",
            params![row.i("rev") + 1, id, json!(joined).to_string()],
        )?;
    }
    // A ticket keeps the attachments of its pending question only.
    let keep = t["point"]["media"]
        .list()
        .iter()
        .map(|m| m.i("n"))
        .collect::<Vec<_>>();
    if action == "ask" || (shown && keep.is_empty()) {
        db.execute(
            "DELETE FROM media WHERE ticket=? AND n NOT IN (SELECT value FROM json_each(?))",
            params![id, json!(keep).to_string()],
        )?;
    }
    detail(db, ps, id)
}
/// The attachments a question names, as stored for its ticket.
fn bound(db: &Connection, id: &str, wanted: &V) -> Result<V> {
    if wanted.is_null() {
        return Ok(json!([]));
    }
    let numbers = wanted.list();
    check!(
        wanted.is_array()
            && numbers.len() <= 7
            && numbers
                .iter()
                .enumerate()
                .all(|(i, n)| n.is_i64() && !numbers[..i].contains(n)),
        400,
        "List the attachments by number"
    );
    let chosen = all(
        db,
        "SELECT n,type,name,size FROM media WHERE ticket=? ORDER BY n",
        [id],
    )?
    .into_iter()
    .filter(|r| numbers.contains(&r["n"]))
    .collect::<Vec<_>>();
    check!(
        chosen.len() == numbers.len(),
        400,
        "Upload each attachment before asking"
    );
    let sounds = chosen
        .iter()
        .filter(|m| m.s("type").starts_with("audio/"))
        .count();
    check!(
        sounds <= 1 && chosen.len() - sounds <= 6,
        400,
        "A question shows at most six images and one sound"
    );
    Ok(json!(chosen))
}
/// The files an answer, a correction or a note names, sent by its author and
/// not shown yet.
fn chosen(db: &Connection, id: &str, a: &V, wanted: &V) -> Result<Vec<i64>> {
    if wanted.is_null() {
        return Ok(vec![]);
    }
    let numbers = wanted.list();
    check!(
        wanted.is_array()
            && numbers.len() <= 7
            && numbers
                .iter()
                .enumerate()
                .all(|(i, n)| !numbers[..i].contains(n)),
        400,
        "List the files by number, seven at most"
    );
    let found = all(
        db,
        "SELECT n FROM files WHERE ticket=? AND account=? AND rev IS NULL",
        [id, a.s("account")],
    )?
    .iter()
    .filter(|r| numbers.contains(&r["n"]))
    .map(|r| r.i("n"))
    .collect::<Vec<_>>();
    check!(found.len() == numbers.len(), 400, "Upload each file first");
    Ok(found)
}
/// Type, name and size of an uploaded image or sound, once checked.
fn upload(b: &V) -> Result<(&'static str, &str, i64)> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let name = if b.has("name") {
        field(&b["name"], 120, 1)?
    } else {
        "attachment"
    };
    check!(
        !name.contains(['/', '\\', '"']),
        400,
        "Give a file name without its folder"
    );
    let data = b.s("data");
    let bytes = if data.len() <= MEDIA_BYTES.div_ceil(3) * 4 {
        STANDARD.decode(data).unwrap_or_default()
    } else {
        vec![]
    };
    check!(
        !bytes.is_empty() && bytes.len() <= MEDIA_BYTES,
        400,
        "Expected base64 data of at most 1 MB"
    );
    let kind = sniff(&bytes);
    check!(
        kind.is_some(),
        415,
        "Attach a PNG, JPEG, WebP or GIF image, or an MP3, OGG or WAV sound"
    );
    Ok((kind.unwrap_or_default(), name, bytes.len() as i64))
}
/// Keeps a file for the next answer, correction or note of its author.
pub(super) fn join(db: &Connection, ps: &[V], a: &V, id: &str, b: &V) -> Result<V> {
    let (kind, name, size) = upload(b)?;
    let project = one(db, "SELECT project FROM tickets WHERE id=?", [id])?;
    check!(
        project.is_object() && can_see(ps, project.s("project")),
        404,
        MISSING
    );
    access(ps, project.s("project"), "member")?;
    // Sent, then never shown: the person changed their mind.
    db.execute(
        "DELETE FROM files WHERE ticket=? AND rev IS NULL AND created<?",
        params![id, now() - DAY],
    )?;
    let n = one(
        db,
        "SELECT coalesce(max(n),0)+1 AS n FROM files WHERE ticket=?",
        [id],
    )?
    .i("n");
    check!(
        n <= 40,
        409,
        "This ticket already holds 40 files. Give a link instead."
    );
    db.execute(
        "INSERT INTO files(ticket,n,account,created,type,name,size,data) VALUES(?,?,?,?,?,?,?,?)",
        params![id, n, a.s("account"), now(), kind, name, size, b.s("data")],
    )?;
    Ok(json!({"n":n,"type":kind,"name":name,"size":size}))
}
/// Stores an image or a sound for the next question of a ticket being worked on.
pub(super) fn attach(db: &Connection, ps: &[V], a: &V, id: &str, b: &V) -> Result<V> {
    check!(a["kind"] == "device", 403, "The dashboard is read-only");
    let n = b["n"].as_i64().filter(|n| (1..=7).contains(n));
    check!(n.is_some(), 400, "Number the attachment from 1 to 7");
    let (kind, name, size) = upload(b)?;
    let project = one(db, "SELECT project FROM tickets WHERE id=?", [id])?;
    check!(
        project.is_object() && can_see(ps, project.s("project")),
        404,
        MISSING
    );
    access(ps, project.s("project"), "member")?;
    let stored = db.execute(
        "INSERT INTO media(ticket,n,type,name,size,data) SELECT id,?,?,?,?,? FROM tickets
    WHERE id=? AND json_extract(data,'$.claim.device')=? AND json_extract(data,'$.state')='working'
    ON CONFLICT(ticket,n) DO UPDATE SET type=excluded.type,name=excluded.name,size=excluded.size,data=excluded.data",
        params![n, kind, name, size, b.s("data"), id, a.s("device")],
    )?;
    check!(
        stored == 1,
        409,
        "Only the device working on a ticket attaches to its question"
    );
    Ok(json!({"n":n,"type":kind,"name":name,"size":size}))
}
/// One attachment of a ticket the reader can see, with its bytes in base64.
pub(super) fn media(db: &Connection, ps: &[V], id: &str, n: i64, table: &str) -> Result<V> {
    let mut row = one(
        db,
        &format!("SELECT t.project,m.n,m.type,m.name,m.size,m.data FROM {table} m JOIN tickets t ON t.id=m.ticket WHERE m.ticket=? AND m.n=?"),
        params![id, n],
    )?;
    check!(
        row.is_object() && can_see(ps, row.s("project")),
        404,
        "Attachment not found"
    );
    row.without(&["project"]);
    Ok(row)
}

#[test]
fn a_device_that_went_silent_leaves_its_place() -> Result<()> {
    let mut db = Connection::open_in_memory()?;
    migrate(&mut db)?;
    db.execute_batch(
        "INSERT INTO accounts VALUES('owner',1,1);
         INSERT INTO projects VALUES('shop','Shop','[]','',1);",
    )?;
    let actor = json!({"account":"owner","device":"desktop","label":"Office","kind":"device"});
    let projects = [json!({"id":"shop","role":"manager"})];
    let add = |origin: &str| -> Result<String> {
        let body = json!({"project":"shop","title":origin,"criteria":"Done","scope":["src"],"origin":origin,"proof":"command"});
        let made = change(&db, &projects, &actor, "create", &body, None, now())?;
        Ok(made["ticket"].s("id").to_owned())
    };
    let (gone, next) = (add("first")?, add("second")?);
    let session = "00000000-0000-4000-8000-000000000001";
    let claim = json!({"rev":1,"session":session,"watch":true});
    change(&db, &projects, &actor, "claim", &claim, Some(&gone), now())?;
    heartbeat(&db, &projects, &actor, &gone, session)?;
    let seen = || -> Result<V> {
        let t = detail(&db, &projects, &next)?;
        Ok(json!([t["ticket"]["busy"], t["ticket"]["overlap"]]))
    };
    // Its last sign is eleven minutes old: the lid was closed.
    let old = now() - 660_000;
    db.execute(
        "UPDATE tickets SET updated=?,rev=rev+1 WHERE id=?",
        params![old, gone],
    )?;
    assert_eq!(seen()?, json!([true, gone]));
    db.execute(
        "UPDATE activity SET seen=? WHERE ticket=?",
        params![old, gone],
    )?;
    assert_eq!(seen()?, json!([false, null]));
    Ok(())
}
#[test]
fn attestation_uses_the_same_time_as_its_revision_and_audit_event() -> Result<()> {
    let mut db = Connection::open_in_memory()?;
    migrate(&mut db)?;
    db.execute_batch(
        "INSERT INTO accounts VALUES('owner',1,1);
         INSERT INTO projects VALUES('shop','Shop','[]','',1);",
    )?;
    let actor = json!({"account":"owner","device":"desktop","label":"Office"});
    let projects = [json!({"id":"shop","role":"manager"})];
    let id = "R-123456789A";
    let sha = "a".repeat(40);
    // A fixed time makes an accidental second read of the clock observable
    // even on fast machines where both reads usually share a millisecond.
    let at = 1_760_000_000_009_i64;
    let body = json!({"title":"Shipping","state":"delivered","depends":[],"evidence":{"sha":sha}});
    insert(&db, &actor, id, "shop", &body, at - 1)?;
    let attestation = json!({"rev":1,"sha":sha,"stage":"published","reference":"v2.1.0"});
    let result = change(&db, &projects, &actor, "attest", &attestation, Some(id), at)?;
    assert_eq!(result["ticket"]["updated"], at);
    assert_eq!(
        one(
            &db,
            "SELECT at FROM events WHERE ticket=? AND action='attest'",
            [id]
        )?["at"],
        at
    );
    assert_eq!(result["ticket"]["milestones"][0]["at"], at);
    Ok(())
}
