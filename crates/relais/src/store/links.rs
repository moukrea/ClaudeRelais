use super::*;
pub(super) const CONFLICT: &str = "State changed. Refresh and retry.";
pub(super) const WITHDRAWN:&str="EXISTS (SELECT 1 FROM json_each(t.data,'$.depends') d JOIN tickets p ON p.id=d.value WHERE json_extract(p.data,'$.state')='retired')";
pub(super) const OUTSTANDING:&str="FROM json_each(t.data,'$.depends') d LEFT JOIN tickets p ON p.id=d.value
  WHERE p.id IS NULL OR json_extract(p.data,'$.state')!='delivered'
    OR EXISTS (SELECT 1 FROM json_each(t.data,'$.conditions') c WHERE json_extract(c.value,'$.id')=d.value
      AND NOT (json_extract(c.value,'$.stage')='merged' AND json_extract(p.data,'$.link') IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM json_each(p.data,'$.milestones') m
        WHERE json_extract(m.value,'$.stage')=json_extract(c.value,'$.stage')))";
/// A request its device still watches asks nothing of anyone.
pub(super) const PENDING:&str="(json_extract(t.data,'$.point') IS NOT NULL AND coalesce(json_extract(t.data,'$.point.until'),0)<=unixepoch()*1000)";
pub(super) fn inbox() -> String {
    format!("({PENDING}
      OR (json_extract(t.data,'$.state')='paused' AND json_extract(t.data,'$.point') IS NULL AND json_extract(t.data,'$.lastAnswer') IS NOT NULL)
      OR (json_extract(t.data,'$.state') IN ('open','paused') AND json_array_length(t.data,'$.depends')>0
      AND ({WITHDRAWN} OR (json_extract(t.data,'$.waitingOnRequest')=1 AND NOT EXISTS (SELECT 1 {OUTSTANDING})))))")
}
pub(super) fn cards(
    db: &Connection,
    ps: &[V],
    consumer: &str,
    providers: &[&str],
) -> Result<Vec<V>> {
    access(ps, slug(consumer)?, "reader")?;
    let mut rows=all(db,"SELECT provider,consumer,space,contract,requests,version FROM interfaces i WHERE consumer=? AND contract!=''
      AND EXISTS(SELECT 1 FROM projects p,json_each(p.spaces) ws WHERE p.id=i.consumer AND ws.value=i.space)
      AND EXISTS(SELECT 1 FROM projects p,json_each(p.spaces) ws WHERE p.id=i.provider AND ws.value=i.space)
      AND (? OR provider IN (SELECT value FROM json_each(?))) ORDER BY provider LIMIT 100",
      params![consumer,providers.is_empty(),json!(providers).to_string()])?;
    for r in &mut rows {
        r["requests"] = json!(r.i("requests") == 1)
    }
    Ok(rows)
}
pub(super) fn interface(db: &Connection, ps: &[V], provider: &str, consumer: &str) -> Result<V> {
    access(ps, slug(provider)?, "manager")?;
    let mut current=one(db,"SELECT provider,consumer,space,contract,requests,version FROM interfaces WHERE provider=? AND consumer=?",[provider,slug(consumer)?])?;
    if current.is_null() {
        return Ok(json!({"version":0,"provider":provider,"consumer":consumer}));
    }
    current["requests"] = json!(current.i("requests") == 1);
    Ok(current)
}
pub(super) fn publish(db: &Connection, ps: &[V], a: &V, b: &V) -> Result<V> {
    let provider = slug(b.s("provider"))?;
    let consumer = slug(b.s("consumer"))?;
    let space = field(&b["space"], 60, 1)?;
    let project = access(ps, provider, "manager")?;
    let revoke = b.b("revoke");
    check!(provider != consumer && a["kind"] == "device", 403);
    if !revoke {
        check!(
            project["spaces"].strings().contains(&space)
                && access(ps, consumer, "reader")?["spaces"]
                    .strings()
                    .contains(&space),
            403,
            "A common workspace is required"
        )
    }
    let previous = interface(db, ps, provider, consumer)?;
    check!(
        previous["version"] == b["version"] && (!revoke || previous.i("version") > 0),
        409,
        CONFLICT
    );
    let version = previous.i("version") + 1;
    let contract = if revoke {
        ""
    } else {
        field(&b["contract"], 1200, 1)?
    };
    db.execute("INSERT INTO interfaces(provider,consumer,space,contract,requests,version,author,updated)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(provider,consumer) DO UPDATE SET space=excluded.space,contract=excluded.contract,requests=excluded.requests,
      version=excluded.version,author=excluded.author,updated=excluded.updated",
      params![provider,consumer,space,contract,!revoke&&b.b("requests"),version,a.s("account"),now()])?;
    Ok(json!({"version":version,"provider":provider,"consumer":consumer,"revoked":revoke}))
}
pub(super) fn validate_uses(db: &Connection, ps: &[V], t: &V, project: &str) -> Result<()> {
    let uses = t["uses"].strings();
    if uses.is_empty() {
        return Ok(());
    }
    let shared = cards(db, ps, project, &uses)?;
    check!(
        shared.len() == uses.len()
            && shared
                .iter()
                .all(|c| !t.has("workspacePlan") || t["workspacePlan"]["space"] == c["space"]),
        409,
        "A required interface is unavailable"
    );
    Ok(())
}
pub(super) fn parents(db: &Connection, ps: &[V], t: &V, project: &str) -> Result<V> {
    if !joint(t) {
        return Ok(json!([]));
    }
    let plan = &t["workspacePlan"];
    let rows=all(db,"SELECT id,project,json_extract(data,'$.state') AS state,json_extract(data,'$.evidence.sha') AS sha
       FROM tickets WHERE json_extract(data,'$.workspacePlan.id')=?
         AND json_extract(data,'$.workspacePlan.position')<? ORDER BY json_extract(data,'$.workspacePlan.position')",params![plan.s("id"),plan.i("size")])?;
    check!(
        rows.len() as i64 == plan.i("size") - 1
            && t["depends"].list().len() == rows.len()
            && rows
                .iter()
                .enumerate()
                .all(|(i, p)| p["id"] == t["depends"][i]
                    && p["state"] == "delivered"
                    && p["sha"].is_string()),
        409,
        "Deliver all workspace steps first"
    );
    check!(
        std::iter::once(project)
            .chain(rows.iter().map(|p| p.s("project")))
            .all(|id| ps
                .iter()
                .any(|p| p["id"] == id && p["spaces"].list().contains(&plan["space"]))),
        403,
        "The final check requires access to every project in the plan"
    );
    Ok(V::Array(
        rows.into_iter()
            .map(|p| json!({"project":p["project"],"sha":p["sha"]}))
            .collect(),
    ))
}
