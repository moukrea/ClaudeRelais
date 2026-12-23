use super::*;
const DENIED: &str = "Invalid, used or expired code";
const MEMBER: &str = "Member account not found";

pub(crate) fn identity(db: &Connection, secret: &str, web: bool) -> Result<V> {
    check!(
        re!("^[0-9a-f]{64}$").is_match(secret),
        401,
        "Sign-in required"
    );
    let now = now();
    let mut row = one(
        db,
        "SELECT c.id AS device,c.label,c.account,c.expires,c.kind,a.admin
      FROM credentials c JOIN accounts a ON c.account=a.id
      WHERE c.digest=? AND c.kind=? AND c.expires>? AND (c.parent IS NULL OR EXISTS(
      SELECT 1 FROM credentials p WHERE p.id=c.parent AND p.expires>? AND p.kind='device'))",
        params![digest(secret), if web { "web" } else { "device" }, now, now],
    )?;
    check!(row.is_object(), 401, "Session expired or revoked");
    row["admin"] = json!(row.i("admin") == 1);
    Ok(row)
}
pub(crate) fn projects(db: &Connection, a: &V) -> Result<Vec<V>> {
    let mut rows = all(
        db,
        "SELECT p.id,p.name,p.summary,p.spaces,CASE WHEN ?=1 THEN 'manager' ELSE m.role END AS role,
      coalesce((SELECT parallel FROM capacity c WHERE c.project=p.id),1) AS parallel,
      coalesce((SELECT questions FROM capacity c WHERE c.project=p.id),2) AS questions,
      coalesce((SELECT approval FROM capacity c WHERE c.project=p.id),'person') AS approval
      FROM projects p LEFT JOIN memberships m ON m.project=p.id AND m.account=?
      WHERE ?=1 OR m.account IS NOT NULL ORDER BY p.name COLLATE NOCASE,p.id",
        params![a.b("admin"), a.s("account"), a.b("admin")],
    )?;
    for p in &mut rows {
        p["spaces"] = serde_json::from_str(p.s("spaces"))?;
    }
    Ok(rows)
}
pub(super) fn access<'a>(ps: &'a [V], id: &str, role: &str) -> Result<&'a V> {
    let p = ps
        .iter()
        .find(|p| p["id"] == id)
        .ok_or_else(|| fault(404, "Project not found"))?;
    check!(
        role == "reader" || p["role"] == "manager" || p["role"] == role,
        403,
        "Insufficient permissions"
    );
    Ok(p)
}
fn cookie(value: &str, ttl: i64) -> String {
    format!("relais={value}; Path=/; Max-Age={ttl}; HttpOnly; SameSite=Strict")
}
pub(super) fn exchange(
    db: &Connection,
    op: &str,
    b: &V,
    bootstrap: Option<&str>,
) -> Result<Response> {
    let now = now();
    let (secret, id) = (code(32), code(12));
    let instance = one(db, "SELECT instance FROM installation WHERE id=1", [])?;
    if op == "bootstrap" {
        check!(
            !b.has("expected"),
            409,
            "Use a new profile to initialise a store."
        );
        let s = field(&b["code"], 256, 32)?;
        check!(
            bootstrap.is_some_and(|x| x.len() >= 32 && digest(x) == digest(s)),
            403,
            "Initialisation denied"
        );
        let account = slug(b.s("account"))?;
        let label = field(&b["label"], 64, 1)?;
        check!(
            db.execute(
                "INSERT OR IGNORE INTO accounts VALUES(?,1,?)",
                params![account, now]
            )? == 1,
            409,
            "Instance already initialised"
        );
        db.execute(
            "INSERT INTO credentials VALUES(?,?,?,'device',?,NULL,?,?)",
            params![id, account, label, digest(&secret), now, now + 365 * DAY],
        )?;
        db.execute(
            "INSERT INTO access_log(at,actor,action,detail) VALUES(?,?,'bootstrap',?)",
            params![now, account, label],
        )?;
        return Ok(Response::created(
            json!({"token":secret,"device":id,"account":account}).with(instance),
        ));
    }
    let login = op == "login";
    let input = field(&b["code"], 128, 1)?;
    check!(re!("^[a-f0-9]{48}$").is_match(input), 401, DENIED);
    let label = if login {
        "Browser"
    } else {
        field(&b["label"], 64, 1)?
    };
    let expected = &b["expected"];
    let mut denied = DENIED.to_owned();
    let (account, store) = if b.has("expected") {
        check!(expected.is_object());
        denied.push_str(
            " or intended for a different account or store. Choose another profile name if needed.",
        );
        (
            Some(slug(expected.s("account"))?),
            Some(field(&expected["instance"], 32, 32)?),
        )
    } else {
        (None, None)
    };
    let expires = now + if login { 8 * 3600000 } else { 365 * DAY };
    let changes=db.execute("UPDATE credentials SET id=?,kind=?,digest=?,label=?,created=?,expires=?,parent=CASE WHEN kind='invite' THEN NULL ELSE parent END
       WHERE digest=? AND kind=? AND expires>? AND (parent IS NULL OR EXISTS(
       SELECT 1 FROM credentials p WHERE p.id=credentials.parent AND p.kind='device' AND p.expires>?))
       AND (? IS NULL OR (account=? AND (SELECT instance FROM installation WHERE id=1)=?))",
       params![id,if login{"web"}else{"device"},digest(&secret),label,now,expires,digest(input),if login{"code"}else{"invite"},now,now,account,account,store])?;
    check!(changes == 1, 401, denied);
    if login {
        return Ok(Response {
            data: json!({"ok":true}),
            status: 200,
            cookie: Some(cookie(&secret, 8 * 3600)),
        });
    }
    let identity = one(db, "SELECT account FROM credentials WHERE id=?", [&id])?;
    Ok(Response::ok(
        json!({"token":secret,"device":id})
            .with(identity)
            .with(instance),
    ))
}
pub(super) fn logout(db: &Connection, a: &V) -> Result<Response> {
    let changed=db.execute("DELETE FROM credentials WHERE id=? AND (?=0 OR EXISTS(
      SELECT 1 FROM credentials other WHERE other.account=? AND other.kind='device' AND other.id<>? AND other.expires>?))",
      params![a.s("device"),a.b("admin")&&a["kind"]=="device",a.s("account"),a.s("device"),now()])?;
    check!(
        changed > 0,
        409,
        "Last administrator device. Connect a second device before signing out."
    );
    Ok(Response {
        data: json!({"ok":true}),
        status: 200,
        cookie: Some(cookie("", 0)),
    })
}
pub(super) fn web_code(db: &Connection, a: &V) -> Result<V> {
    let now = now();
    let secret = code(24);
    db.execute("DELETE FROM credentials WHERE expires<=?", [now])?;
    db.execute(
        "INSERT INTO credentials VALUES(?,?,'Web','code',?,?,?,?)",
        params![
            code(12),
            a.s("account"),
            digest(&secret),
            a.s("device"),
            now,
            now + 300000
        ],
    )?;
    Ok(json!({"code":secret,"expires":now+300000}))
}
pub(super) fn administer(db: &Connection, a: &V, ps: &[V], b: &V) -> Result<V> {
    let action = field(&b["action"], 180, 1)?;
    let admin = a.b("admin");
    let actor = a.s("account");
    let target = b.s("account");
    let project = b.s("project");
    let now = now();
    if matches!(
        action,
        "web-code" | "invite" | "grant" | "revoke" | "account"
    ) {
        slug(target)?;
        if matches!(action, "grant" | "revoke") {
            access(ps, slug(project)?, "manager")?;
        } else {
            check!(
                admin || (action == "invite" && actor == target),
                403,
                "Access denied"
            )
        }
        check!(
            !exists(db, "SELECT 1 FROM departures WHERE account=?", [target])?,
            409,
            "Account removed. Use a new ID."
        );
    }
    let log = |detail: &str| -> Result<()> {
        db.execute(
            "INSERT INTO access_log(at,actor,action,detail) VALUES(?,?,?,?)",
            params![now, actor, action, detail],
        )?;
        Ok(())
    };
    match action {
        "web-code"|"invite"=>{
            let invite=action=="invite";
            if invite{
                db.execute("INSERT OR IGNORE INTO accounts VALUES(?,0,?)",params![target,now])?;
            }else{
                check!(admin,403,"Administrator access required");
                check!(exists(db,"SELECT 1 FROM accounts WHERE id=? AND admin=0",[target])?,404,MEMBER)
            }
            let expires=now+if invite{900000}else{300000};
            let secret=code(24);let id=code(12);
            let (label,kind)=if invite{("Invitation","invite")}else{("Web","code")};
            db.execute("INSERT INTO credentials VALUES(?,?,?,?,?,?,?,?)",
                params![id,target,label,kind,digest(&secret),a.s("device"),now,expires])?;
            if invite{log(&format!("{target} {id}"))?}else{log(target)?}
            Ok(json!({"id":id,"account":target,"code":secret,"expires":expires}))
        }
        "devices"=>Ok(json!(all(db,"SELECT id,account,label,kind,created,expires FROM credentials WHERE (?=1 OR account=?) AND expires>? ORDER BY created",params![admin,actor,now])?)),
        "revoke-device"=>{
            let device=field(&b["device"],180,1)?;
            check!(a["device"]!=device,409,"Use logout for this device");
            check!(db.execute("DELETE FROM credentials WHERE id=? AND (account=? OR ?=1)",params![device,actor,admin])?>0,404,"Unknown device");
            log(device)?;Ok(json!({"ok":true}))
        }
        "members"=>{
            access(ps,slug(project)?,"manager")?;
            Ok(json!(all(db,"SELECT account,role FROM memberships WHERE project=? ORDER BY account",[project])?))
        }
        "grant"|"revoke"=>{
            check!(exists(db,"SELECT 1 FROM accounts WHERE id=? AND admin=0",[target])?,404,MEMBER);
            let role=if action=="grant"{
                let role=choice(b.s("role"),&["reader","member","manager"])?;
                db.execute("INSERT INTO memberships VALUES(?,?,?) ON CONFLICT(account,project) DO UPDATE SET role=excluded.role",params![target,project,role])?;
                role
            }else{
                check!(db.execute("DELETE FROM memberships WHERE account=? AND project=?",[target,project])?>0,409,"Permissions changed or access already removed");
                "none"
            };
            log(&format!("{target} {project} {role}"))?;Ok(json!({"ok":true}))
        }
        _ if !admin=>Err(fault(403,"Insufficient permissions")),
        "remove-account"=>{
            let target=slug(target)?;
            let info=one(db,"SELECT (SELECT count(*) FROM memberships WHERE account=a.id) AS projects,
            (SELECT count(*) FROM credentials WHERE account=a.id AND expires>?) AS credentials,
            (SELECT count(*) FROM tickets WHERE json_extract(data,'$.claim.account')=a.id) AS claims
            FROM accounts a WHERE a.id=? AND a.admin=0 AND NOT EXISTS(SELECT 1 FROM departures WHERE account=a.id)",params![now,target])?;
            check!(!info.is_null(),404,"Member account not found. The administrator account is protected.");
            if !b.b("apply"){return Ok(info.with(json!({"account":target,"removed":false,"notice":"Add --apply to revoke all access and permanently reserve this ID. Tickets and history will be preserved."})))}
            db.execute("INSERT INTO departures VALUES(?,?)",params![target,now])?;
            log(target)?;
            Ok(json!({"account":target,"removed":true,"claims":info["claims"],"notice":"Access revoked. Review outstanding claims and reassign remaining tickets."}))
        }
        "pause"=>{
            let on=b["on"]!=false;
            db.execute("UPDATE installation SET paused=? WHERE id=1",[on])?;
            log(if on{"on"}else{"off"})?;
            // Every client and board is told: the pause shows, and the work that waited resumes when it ends.
            db.execute("INSERT INTO project_activity SELECT id,1 FROM projects WHERE true ON CONFLICT(project) DO UPDATE SET version=version+1",[])?;
            Ok(json!({"paused":on}))
        }
        "account"=>{
            check!(db.execute("INSERT OR IGNORE INTO accounts VALUES(?,0,?)",params![target,now])?==1,409,"Account already exists or permissions changed.");
            log(target)?; Ok(json!({"account":target}))
        }
        "project"|"update-project"=>{
            let id=slug(project)?;
            let name=if b.has("name"){Some(field(&b["name"],100,1)?)}else{None};
            let summary=if b.has("summary"){Some(field(&b["summary"],400,0)?)}else{None};
            let spaces=if b.has("spaces"){
                let spaces=array(&b["spaces"],12,60)?;
                check!(!spaces.is_empty(),400,"A workspace is required");Some(json!(spaces).to_string())
            }else{None};
            if action=="project"{
                check!(db.execute("INSERT OR IGNORE INTO projects VALUES(?,?,?,?,?)",params![id,name.unwrap_or(id),spaces.as_deref().unwrap_or(r#"["default"]"#),summary.unwrap_or(""),now])?==1,409,"Project already exists");
            }else{
                check!(db.execute("UPDATE projects SET name=coalesce(?,name),spaces=coalesce(?,spaces),summary=coalesce(?,summary) WHERE id=?",params![name,spaces,summary,id])?>0,404,"Project not found");
            }
            if b.has("parallel"){
                let n=b["parallel"].as_i64().filter(|n|(1..=8).contains(n));
                check!(n.is_some(),400,"Choose between 1 and 8 tickets at once");
                db.execute("INSERT INTO capacity(project,parallel) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET parallel=excluded.parallel",params![id,n])?;
            }
            if b.has("questions"){
                let n=b["questions"].as_i64().filter(|n|(1..=100).contains(n));
                check!(n.is_some(),400,"Choose between 1 and 100 questions per ticket");
                db.execute("INSERT INTO capacity(project,parallel,questions) VALUES(?,1,?) ON CONFLICT(project) DO UPDATE SET questions=excluded.questions",params![id,n])?;
            }
            if b.has("approval"){
                let by=choice(b.s("approval"),&["person","checks"])?;
                db.execute("INSERT INTO capacity(project,parallel,approval) VALUES(?,1,?) ON CONFLICT(project) DO UPDATE SET approval=excluded.approval",params![id,by])?;
            }
            if action=="update-project"{
                // More places or another approver let work go on: every client is told.
                db.execute("INSERT INTO project_activity VALUES(?,1) ON CONFLICT(project) DO UPDATE SET version=version+1",[id])?;
            }
            log(id)?;Ok(json!({"id":id}))
        }
        "accounts"=>Ok(json!(all(db,"SELECT id,admin,created FROM accounts WHERE NOT EXISTS(SELECT 1 FROM departures WHERE account=accounts.id) ORDER BY id",[])?)),
        "log"=>Ok(json!(all(db,"SELECT at,actor,action,detail FROM access_log ORDER BY id DESC LIMIT 200",[])?)),
        _=>Err(fault(404,"Unknown operation"))
    }
}
