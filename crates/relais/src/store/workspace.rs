use super::*;
pub(super) fn plan(db: &Connection, ps: &[V], a: &V, b: &V) -> Result<V> {
    let space = field(&b["space"], 60, 1)?;
    let topic = field(&b["topic"], 100, 1)?;
    let design = field(&b["design"], 1600, 1)?;
    let tasks = b["tasks"].list();
    let size = tasks.len();
    check!(
        (2..=12).contains(&size),
        400,
        "A workspace plan needs 2 to 12 projects"
    );
    let id = format!("W-{}", code(5).to_ascii_uppercase());
    let mut ids = vec![];
    let mut targets = BTreeSet::new();
    let at = now();
    for (i, task) in tasks.iter().enumerate() {
        let project = slug(task.s("project"))?;
        check!(
            access(ps, project, "member")?["spaces"]
                .strings()
                .contains(&space),
            403,
            "A common workspace is required"
        );
        check!(
            targets.insert(project),
            400,
            "Choose one ticket per project"
        );
        let body=json!({"title":task["title"],"criteria":task["criteria"],"scope":task["scope"],"risk":task["risk"],"keepTests":task["keepTests"],"uses":task["uses"],
            "topic":topic,"design":design,"origin":format!("workspace-{id}"),
            "proof":if i+1==size{"regression"}else{value_str(task,"proof","command")?},
            "depends":if i+1==size{&ids[..]}else{&ids[i.saturating_sub(1)..]}}).compact();
        let data = lifecycle::spec(&body, a)?
            .with(json!({"workspacePlan":{"id":id,"space":space,"position":i+1,"size":size}}));
        let key = tickets::new_id();
        tickets::graph(db, ps, &data, &key, project)?;
        tickets::insert(db, a, &key, project, &data, at)?;
        ids.push(key)
    }
    tickets::search(db, ps, &Query::new(&format!("workspacePlan={id}")))
}

// Keep the original question, device and chat private. Only the explicit
// request goes into the receiving project, with no permission to run it.
pub(super) fn request(db: &Connection, ps: &[V], a: &V, b: &V) -> Result<V> {
    let source = ticket_id(b.s("id"))?;
    let target = slug(b.s("project"))?;
    let row = one(
        db,
        "SELECT data,project,rev,author FROM tickets WHERE id=?",
        [&source],
    )?;
    check!(row.is_object(), 404, "Ticket not found");
    let project = row.s("project");
    let perm = access(ps, project, "member")?;
    check!(
        target != project,
        400,
        "Choose a different project for the request"
    );
    let mut t: V = serde_json::from_str(row.s("data"))?;
    let holder = t["claim"]["account"] == a["account"];
    check!(
        if t.has("claim") {
            holder
        } else {
            row["author"] == a["account"] || perm["role"] == "manager"
        },
        403
    );
    check!(
        t["point"]["audience"] != "manager" || perm["role"] == "manager",
        403
    );
    check!(row["rev"] == b["rev"], 409, links::CONFLICT);
    check!(
        !t.has("workspacePlan")
            && !t.has("bundle")
            && !t.b("waitingOnRequest")
            && t["depends"].list().len() < 16
            && ((t["state"] == "open" && !t.has("point"))
                || (t["state"] == "waiting" && t["point"]["kind"] == "question")
                || (t["state"] == "paused" && t["point"]["kind"] == "pause")),
        409,
        "Choose a draft or a ticket stopped on a question"
    );
    let space = field(&b["space"], 60, 1)?;
    let shared = links::cards(db, ps, project, &[target])?;
    let direct = ps.iter().any(|p| {
        p["id"] == target && p["role"] != "reader" && p["spaces"].strings().contains(&space)
    });
    check!(
        perm["spaces"].strings().contains(&space)
            && (direct
                || shared
                    .iter()
                    .any(|c| c.b("requests") && c["space"] == space)),
        403,
        "No request channel to this project"
    );
    let id = tickets::new_id();
    let now = now();
    let mut body = lifecycle::spec(
        &json!({"title":b["title"],"criteria":field(&b["criteria"],1200,1)?,"topic":value_str(b,"topic","Requests")?,"scope":b["scope"],"assignee":"*","origin":format!("request-{project}"),"proof":"command"}),
        a,
    )?;
    body["point"] =
        json!({"kind":"request","text":body["criteria"],"choices":["Accept","Decline"]});
    t["depends"]
        .as_array_mut()
        .context("Missing dependencies")?
        .push(json!(id));
    if t["state"] != "open" {
        if t["point"]["kind"] == "question" && b.b("resume") && holder {
            t["resumeRequested"] = json!(true)
        }
        t.merge(json!({"state":"paused","waitingOnRequest":true}));
        t.without(&["point", "lastAnswer"]);
    }
    tickets::insert(
        db,
        &a.clone().with(json!({"label":"Relais"})),
        &id,
        target,
        &body,
        now,
    )?;
    check!(db.execute("UPDATE tickets SET updated=?,rev=rev+1,data=?,actor=?,device=?,action='request',detail=? WHERE id=? AND rev=?",
        params![now,t.to_string(),a.s("account"),a.s("label"),target,&source,row.i("rev")])?==1,409,links::CONFLICT);
    let mut out = json!({"source":tickets::detail(db,ps,&source)?["ticket"]});
    if ps.iter().any(|p| p["id"] == target) {
        out["target"] = json!(id)
    }
    Ok(out)
}
