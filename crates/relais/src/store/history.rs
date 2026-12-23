//! Snapshot import revalidates every public field. It can only create
//! inactive tickets with complete evidence and contiguous event histories.
use super::*;
const MAX: i64 = 9_007_199_254_740_991;
struct Record {
    id: String,
    body: V,
    created: i64,
    events: Vec<V>,
}
fn normalize(row: &V, a: &V, previous: &[String]) -> Result<Record> {
    let id = ticket_id(row.s("id"))?;
    let data = &row["data"];
    check!(data.is_object());
    let created = integer(&row["created"], 0, MAX)?;
    let updated = integer(&row["updated"], created, MAX)?;
    let assignee = if data["assignee"] == "*" || data.b("offered") {
        "*"
    } else {
        a.s("account")
    };
    let mut t = lifecycle::spec(&data.clone().with(json!({"assignee":assignee})), a)?;
    check!(
        !data.has("claim"),
        409,
        "Release all claims before migrating"
    );
    t["state"] = json!(choice(data.s("state"), &["open", "retired", "delivered"])?);
    if data.has("workspacePlan") {
        let p = &data["workspacePlan"];
        let key = field(&p["id"], 12, 1)?;
        let space = field(&p["space"], 60, 1)?;
        let size = integer(&p["size"], 2, 12)?;
        let position = integer(&p["position"], 1, size)?;
        check!(
            re!("^W-[0-9A-F]{10}$").is_match(key)
                && t.has("design")
                && !t.has("bundle")
                && t["origin"] == format!("workspace-{key}"),
            409,
            "Invalid workspace plan"
        );
        t["workspacePlan"] = json!({"id":key,"space":space,"size":size,"position":position});
        check!(
            !joint(&t) || t["proof"] == "regression",
            409,
            "A joint regression check is required"
        )
    }
    if data.has("point") {
        check!(
            t["state"] == "open"
                && t.s("origin").starts_with("request-")
                && data["point"]["kind"] == "request"
                && t["assignee"] == "*"
        );
        t["point"] = json!({"kind":"request","text":t["criteria"],"choices":["Accept","Decline"]});
    }
    if data.b("declined") && t.s("origin").starts_with("request-") && t["state"] == "retired" {
        t["declined"] = json!(true)
    }
    if t.has("bundle") {
        t["step"] = json!(integer(&data["step"], 1, 12)?);
        t["steps"] = json!(integer(&data["steps"], 2, 12)?);
    }
    for k in ["questions", "attempts", "reviews"] {
        if data.has(k) {
            t[k] = json!(integer(&data[k], 0, 1_000_000_000)?)
        }
    }
    t["usage"] = lifecycle::usage(&data["usage"])?;
    if data.has("afterReply") {
        let raw = &data["afterReply"];
        let runs = integer(&raw["runs"], 1, t.i("questions").min(100))?;
        let partial = integer(&raw["partial"], 0, runs)?;
        let usage = lifecycle::usage(&raw["usage"])?;
        check!(
            usage
                .as_object()
                .unwrap()
                .keys()
                .all(|k| usage.n(k) <= t["usage"].n(k) + 1e-8),
            400,
            "Invalid post-reply usage"
        );
        t["afterReply"] = json!({"runs":runs,"partial":partial,"usage":usage})
    }
    if data.has("findings") {
        t["findings"] = json!(array(&data["findings"], 12, 400)?)
    }
    if data.has("calls") {
        check!(data["calls"].is_object());
        let mut counts = lifecycle::counts();
        for (k, v) in counts.as_object_mut().unwrap() {
            if data["calls"].has(k) {
                *v = json!(integer(&data["calls"][k.as_str()], 0, 1_000_000_000)?)
            }
        }
        t["calls"] = counts
    }
    if data.has("costs") {
        check!(data["costs"].is_object());
        let mut costs = json!({});
        for role in lifecycle::ROLES {
            let cost = &data["costs"][role];
            if !cost.is_null() {
                let requests = integer(&cost["requests"], 0, 1_000_000_000)?;
                let waits = if cost.has("waits") {
                    integer(&cost["waits"], 0, requests)?
                } else {
                    0
                };
                costs[role] = json!({"requests":requests,"usd":number(&cost["usd"],0.,1e9)?,"waits":(waits>0).then_some(waits)}).compact()
            }
        }
        t["costs"] = costs
    }
    if data.has("lastAnswer") {
        t["lastAnswer"] = json!(field(&data["lastAnswer"], 12000, 1)?)
    }
    if t["state"] == "delivered" {
        if data.has("milestones") {
            let ms = data["milestones"].list();
            check!(data["milestones"].is_array() && ms.len() <= 3 && !intermediate(&t));
            let mut list = vec![];
            for m in ms {
                list.push(json!({"stage":choice(m.s("stage"),&["merged","published","deployed"])?,"reference":field(&m["reference"],100,1)?,"by":slug(m.s("by"))?,"at":integer(&m["at"],0,updated)?,"auto":m.b("auto").then_some(true)}).compact())
            }
            t["milestones"] = json!(list)
        }
        if data.has("plan") {
            t["plan"] = json!(field(&data["plan"], 1600, 1)?)
        }
        let e = &data["evidence"];
        let mut proof = lifecycle::proof(&mut t, e, integer(&e["checkedAt"], 0, MAX)?, previous)?;
        if e.has("review") {
            proof["review"] = json!(field(&e["review"], 1600, 1)?)
        }
        if e.has("approval") {
            let by = e.s("approval");
            proof["approval"] = json!(if lifecycle::ruled(by).is_some() {
                by
            } else {
                slug(by)?
            })
        }
        check!(
            t["risk"] != "high"
                || (proof.has("review") && (intermediate(&t) || proof.has("approval"))),
            409,
            "Missing historical review"
        );
        check!(
            intermediate(&t)
                || proof.has("approval")
                || (proof.b("complete")
                    && proof["assumptions"].list().is_empty()
                    && t["proof"] != "visual"),
            409,
            "Missing historical approval"
        );
        t["evidence"] = proof;
        t["delivery"] = json!(field(&data["delivery"], 500, 1)?);
        if data.has("link") {
            let link = field(&data["link"], 500, 1)?;
            check!(re!(r"^https://\S+$").is_match(link));
            t["link"] = json!(link)
        }
    }
    let raw = row["events"].list();
    check!(
        !raw.is_empty() && row.i("rev") == raw.len() as i64,
        400,
        "Incomplete history"
    );
    let mut events = vec![];
    for (i, e) in raw.iter().enumerate() {
        check!(e.i("rev") == i as i64 + 1 && e["action"] != "migrate");
        events.push(json!({"rev":i+1,"at":integer(&e["at"],0,MAX)?,"actor":slug(e.s("actor"))?,"device":field(&e["device"],64,1)?,
            "action":field(&e["action"],40,1)?,"detail":verbatim(&e["detail"],12000)?}));
    }
    Ok(Record {
        id,
        body: t,
        created,
        events,
    })
}
fn validate_plan(db: &Connection, ps: &[V], project: &str, t: &V, grown: bool) -> Result<()> {
    let plan = &t["workspacePlan"];
    // The steps before this one. A ticket being extended is already among the stored ones.
    let rows=all(db,"SELECT project,id,data FROM tickets WHERE json_extract(data,'$.workspacePlan.id')=? AND (?=0 OR json_extract(data,'$.workspacePlan.position')<?) ORDER BY json_extract(data,'$.workspacePlan.position')",params![plan.s("id"),grown,plan.i("position")])?;
    let error = "Incomplete workspace plan";
    check!(
        access(ps, project, "reader")?["spaces"]
            .list()
            .contains(&plan["space"])
            && rows.len() as i64 == plan.i("position") - 1,
        409,
        error
    );
    let mut ids = vec![];
    for (i, r) in rows.iter().enumerate() {
        let body: V = serde_json::from_str(r.s("data"))?;
        let p = &body["workspacePlan"];
        check!(
            r["project"] != project
                && p.i("position") == i as i64 + 1
                && p["size"] == plan["size"]
                && p["space"] == plan["space"]
                && body["topic"] == t["topic"]
                && body["design"] == t["design"],
            409,
            error
        );
        ids.push(r.s("id"))
    }
    check!(
        t["depends"]
            == json!(if joint(t) {
                &ids[..]
            } else {
                &ids[ids.len().saturating_sub(1)..]
            }),
        409,
        error
    );
    if joint(t) && t["state"] == "delivered" {
        check!(
            links::parents(db, ps, t, project)? == t["evidence"]["peers"],
            409,
            "Joint check revisions do not match the delivered commits"
        );
    }
    Ok(())
}
pub(super) fn import(db: &Connection, a: &V, ps: &[V], body: &V) -> Result<V> {
    check!(
        a.b("admin") && a["kind"] == "device",
        403,
        "Only the administrator can migrate tickets"
    );
    let project = slug(body.s("project"))?;
    access(ps, project, "manager")?;
    let rows = body["records"].list();
    check!((1..=12).contains(&rows.len()));
    let mut previous = vec![];
    let mut parsed = vec![];
    for row in rows {
        let item = normalize(row, a, &previous)?;
        previous.extend(
            item.body["evidence"]["files"]
                .strings()
                .into_iter()
                .map(str::to_owned),
        );
        parsed.push(item)
    }
    let first = &parsed[0];
    let last = &parsed[parsed.len() - 1];
    if first.body.has("bundle") {
        let complete = first.body["state"] == "delivered";
        for (i, item) in parsed.iter().enumerate() {
            let t = &item.body;
            check!(
                t["bundle"] == last.id
                    && t.i("step") == i as i64 + 1
                    && t.i("steps") == rows.len() as i64
                    && (t["state"] == "delivered") == complete
                    && ["assignee", "design", "topic"]
                        .into_iter()
                        .all(|k| t[k] == first.body[k]),
                409,
                "Incomplete bundle"
            );
            if i > 0 {
                check!(
                    t["depends"] == json!([parsed[i - 1].id]),
                    409,
                    "Invalid bundle order"
                )
            }
        }
    } else {
        check!(rows.len() == 1)
    }
    let ids = parsed.iter().map(|r| r.id.as_str()).collect::<Vec<_>>();
    check!(ids.iter().collect::<BTreeSet<_>>().len() == ids.len(), 409);
    let hash = digest(json!({"project":project,"rows":rows}).to_string());
    let known=all(db,"SELECT t.id,t.project,e.detail AS hash FROM tickets t LEFT JOIN events e ON e.ticket=t.id AND e.action='migrate' WHERE t.id IN (SELECT value FROM json_each(?))",[json!(ids).to_string()])?;
    // A ticket already imported is only ever extended, and only alone: the
    // history known here must be the beginning of the new one, and nothing may
    // have happened to the ticket in this store since.
    let different = "This ID already has a different history. No data was overwritten.";
    let mut grown = None;
    if !known.is_empty() {
        check!(
            known.len() == ids.len() && known.iter().all(|r| r["project"] == project),
            409,
            different
        );
        if known.iter().all(|r| r["hash"] == hash) {
            return Ok(json!({"imported":0,"skipped":known.len(),"updated":0}));
        }
        check!(parsed.len() == 1, 409, different);
        let row = &all(
            db,
            "SELECT rev,created,action,detail FROM tickets WHERE id=?",
            [&first.id],
        )?[0];
        check!(
            row["action"] == "migrate",
            409,
            "This ticket changed here since its import. No data was overwritten."
        );
        let stored = all(
            db,
            "SELECT rev,at,actor,device,action,detail FROM events WHERE ticket=? AND rev<? ORDER BY rev",
            params![first.id, row.i("rev")],
        )?;
        check!(
            row.i("created") == first.created
                && stored.len() as i64 == row.i("rev") - 1
                && stored.len() < first.events.len()
                && stored.iter().zip(&first.events).all(|(e, f)| {
                    ["rev", "at", "actor", "device", "action"]
                        .iter()
                        .all(|k| e[*k] == f[*k])
                        // Earlier versions trimmed each event on import.
                        && (e["detail"] == f["detail"] || e.s("detail") == f.s("detail").trim())
                }),
            409,
            different
        );
        grown = Some((row.i("rev"), row.s("detail").to_owned()));
    }
    if first.body.has("workspacePlan") {
        validate_plan(db, ps, project, &first.body, grown.is_some())?;
    }
    let mut check_body = first.body.clone();
    check_body.without(&["uses"]);
    tickets::graph(db, ps, &check_body, &first.id, project)?;
    let now = now();
    if let Some((rev, old)) = grown {
        let events = json!(first.events[rev as usize - 1..]).to_string();
        db.execute(
            "DELETE FROM events WHERE ticket=? AND rev=? AND action='migrate'",
            params![first.id, rev],
        )?;
        db.execute("INSERT INTO events SELECT ?,json_extract(value,'$.rev'),json_extract(value,'$.at'),json_extract(value,'$.actor'),json_extract(value,'$.device'),json_extract(value,'$.action'),json_extract(value,'$.detail') FROM json_each(?)",params![first.id,events])?;
        let changed=db.execute("UPDATE tickets SET updated=?,rev=?,data=?,actor=?,device=?,action='migrate',detail=? WHERE id=? AND rev=? AND action='migrate' AND detail=?",
            params![now,first.events.len()+1,first.body.to_string(),a.s("account"),a.s("label"),hash,first.id,rev,old])?;
        // An error leaves the store as it was: the request runs in one transaction.
        check!(changed == 1, 409, "State changed. Refresh and retry.");
        db.execute(
            "INSERT INTO access_log(at,actor,action,detail) VALUES(?,?,'migrate',?)",
            params![now, a.s("account"), format!("{project} {}", ids.join(" "))],
        )?;
        return Ok(json!({"imported":0,"skipped":0,"updated":1}));
    }
    for row in &parsed {
        db.execute("INSERT INTO tickets(id,project,author,created,updated,rev,data,actor,device,action,detail) VALUES(?,?,?,?,?,?,?,?,?,'migrate',?)",params![row.id,project,a.s("account"),row.created,now,row.events.len()+1,row.body.to_string(),a.s("account"),a.s("label"),hash])?;
        db.execute("INSERT INTO events SELECT ?,json_extract(value,'$.rev'),json_extract(value,'$.at'),json_extract(value,'$.actor'),json_extract(value,'$.device'),json_extract(value,'$.action'),json_extract(value,'$.detail') FROM json_each(?)",params![row.id,json!(row.events).to_string()])?;
    }
    db.execute(
        "INSERT INTO access_log(at,actor,action,detail) VALUES(?,?,'migrate',?)",
        params![now, a.s("account"), format!("{project} {}", ids.join(" "))],
    )?;
    Ok(json!({"imported":ids.len(),"skipped":0,"updated":0}))
}
