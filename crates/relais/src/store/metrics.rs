use super::*;

// These SQL projections also run on D1. The contract test compares their
// text to the worker queries, including the decision and privacy predicates.
const ATTENTION: &str = include_str!("../../queries/attention.sql");
const COSTS: &str = include_str!("../../queries/costs.sql");

pub(super) fn overview(db: &Connection, ps: &[V]) -> Result<Vec<V>> {
    let ids = ps.iter().map(|p| p.s("id")).collect::<Vec<_>>();
    let rows = all(
        db,
        &format!(
            "SELECT project,count(*) AS total,
      sum(CASE WHEN {} THEN 1 ELSE 0 END) AS inbox,
      sum(json_extract(data,'$.state')='delivered') AS delivered,
      sum(json_extract(data,'$.state')='retired') AS retired,
      sum(json_extract(data,'$.state') IN ('working','review','landing')) AS active
      FROM tickets t WHERE project IN (SELECT value FROM json_each(?)) GROUP BY project",
            links::inbox()
        ),
        [json!(ids).to_string()],
    )?;
    let mut groups = BTreeMap::new();
    for mut row in rows {
        let id = row.s("project").to_owned();
        row.without(&["project"]);
        groups.insert(id, row);
    }
    let mut out = ps.to_vec();
    for p in &mut out {
        p["counts"] = groups
            .remove(p.s("id"))
            .unwrap_or_else(|| json!({"total":0,"inbox":0,"retired":0,"delivered":0,"active":0}))
    }
    Ok(out)
}
pub(super) fn attention(db: &Connection, ps: &[V], a: &V, q: &Query) -> Result<V> {
    let observed = now();
    let ids = tickets::selected(ps, q);
    let projects = ps
        .iter()
        .filter(|p| ids.contains(&p.s("id")))
        .collect::<Vec<_>>();
    let versions=all(db,"SELECT project,version FROM project_activity WHERE project IN (SELECT value FROM json_each(?)) ORDER BY project",[json!(ids).to_string()])?;
    let cursor = digest(json!([a["device"], projects, versions]).to_string());
    if q.get("cursor") == cursor || q.has("watch") || a["kind"] == "web" {
        return Ok(json!({"cursor":cursor}));
    }
    let allowed = projects
        .iter()
        .filter(|p| p["role"] != "reader")
        .map(|p| p.s("id"))
        .collect::<Vec<_>>();
    let managers = json!(projects
        .iter()
        .filter(|p| p["role"] == "manager")
        .map(|p| p.s("id"))
        .collect::<Vec<_>>())
    .to_string();
    let account = a.s("account");
    let mut rows = all(
        db,
        ATTENTION,
        params![
            json!(allowed).to_string(),
            managers,
            account,
            account,
            managers,
            account,
            account,
            account,
            managers,
            account,
            // A delivery stays in view for a week. A note added later does not bring it back.
            observed - 7 * DAY,
            observed - 7 * DAY,
            a.s("device"),
            q.get("questions") == "1"
        ],
    )?;
    let more = rows.len() > 500;
    // What its device is at, or was asked to go on with, waits for a person
    // again once its time has passed. Nothing is written then: the cursor stays.
    let next = rows.iter().filter_map(|row| row["later"].as_i64()).min();
    rows.retain(|row| row["later"].is_null());
    rows.truncate(500);
    for row in &mut rows {
        if let Some(raw) = row["payload"].as_str() {
            let payload: V = serde_json::from_str(raw)?;
            let p = &payload["point"];
            row["question"]=json!({"text":p["text"],"choices":p["choices"],"recommendation":p["recommendation"],"audience":p["audience"],"media":p["media"],
            "owner":payload["owner"],"machine":payload["machine"],"own":payload["owner"]==account||payload.i("offered")==1||payload.b("offered"),"managed":payload.i("managed")==1||payload.b("managed")}).compact()
        }
        row.without(&["payload", "later"])
    }
    Ok(json!({"cursor":cursor,"observedAt":observed,"rows":rows,"more":more,"projects":allowed,"next":next}).compact())
}
pub(super) fn costs(db: &Connection, ps: &[V], q: &Query) -> Result<V> {
    let days = q
        .num("days", 0, 0, 3650)
        .map_err(|_| fault(400, "Invalid date range"))?;
    let ids = tickets::selected(ps, q);
    let mut rows = all(
        db,
        COSTS,
        params![
            json!(ids).to_string(),
            if days == 0 { 0 } else { now() - days * DAY }
        ],
    )?;
    for row in &mut rows {
        let mut usage = empty_usage();
        for (k, v) in usage.as_object_mut().unwrap() {
            *v = row[k.as_str()].clone();
            row.without(&[k]);
        }
        let mut coordination = json!({});
        for k in [
            "questions",
            "waiting",
            "returned",
            "deliveredWithQuestion",
            "projectRequests",
            "workspaceSteps",
            "replyRuns",
            "replyPartial",
            "replyRequests",
            "replyTokens",
            "replyCacheReads",
            "replyUsd",
        ] {
            coordination[k] = row[k].clone();
            row.without(&[k]);
        }
        if coordination.i("questions")
            + coordination.i("projectRequests")
            + coordination.i("workspaceSteps")
            > 0
        {
            row["coordination"] = coordination
        }
        row["usage"] = usage;
    }
    Ok(V::Array(rows))
}
