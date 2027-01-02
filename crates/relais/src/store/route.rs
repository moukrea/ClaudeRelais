use super::*;
pub(super) fn handle(db: &Connection, req: &Request) -> Result<Response> {
    let (path, raw) = req.path.split_once('?').unwrap_or((req.path, ""));
    let q = Query::new(raw);
    let post = req.body.is_some();
    let b = req.body.unwrap_or(&V::Null);
    // Only an attachment or an imported history may weigh more than a ticket.
    let attachment =
        re!(r"^/api/tickets/(R-[A-F0-9]{10})/(media|files)(?:/([1-9]\d?))?$").captures(path);
    if post {
        check!(b.is_object(), 400, "Invalid JSON");
        let limit = if attachment.is_some() {
            1500000
        } else if path == "/api/admin/import" {
            IMPORT_BYTES
        } else {
            196608
        };
        check!(
            serde_json::to_vec(b)?.len() <= limit,
            413,
            "Request too large"
        );
    }
    if !post && path == "/api/health" {
        return Ok(Response::ok(json!({"ok":true,"version":1})));
    }
    if post
        && matches!(
            path,
            "/api/auth/bootstrap" | "/api/auth/login" | "/api/auth/enroll"
        )
    {
        return access::exchange(db, &path[10..], b, req.bootstrap);
    }
    let a = access::identity(db, req.token, req.web)?;
    if post && path == "/api/auth/logout" {
        return access::logout(db, &a);
    }
    // A browser session reads the board and settles what waits for its
    // account: an answer, an approval or a correction on one ticket, or that it
    // goes on. It never creates, starts, administers or signs anything in.
    check!(
        !post
            || a["kind"] == "device"
            || (!req.read_only
                && re!(r"^/api/tickets/R-[A-F0-9]{10}/(answer|approve|correct|launch|files)$")
                    .is_match(path)),
        403,
        "The dashboard is read-only"
    );
    let ps = access::projects(db, &a)?;
    let measure = || -> Result<bool> {
        if let Some(owner) = req.owner {
            if req.source == "local" && req.web && a.b("admin") {
                return exists(db,"SELECT 1 FROM credentials WHERE id=? AND parent=? AND kind='web' AND account=?",params![a.s("device"),owner,a.s("account")]);
            }
        }
        Ok(false)
    };
    if let Some(m) = &attachment {
        let table = if &m[2] == "files" { "files" } else { "media" };
        return match (post, m.get(3)) {
            (true, None) => Ok(Response::created(if table == "files" {
                tickets::join(db, &ps, &a, &m[1], b)?
            } else {
                tickets::attach(db, &ps, &a, &m[1], b)?
            })),
            (false, Some(n)) => Ok(Response::ok(tickets::media(
                db,
                &ps,
                &m[1],
                n.as_str().parse()?,
                table,
            )?)),
            _ => Err(fault(404, "Route not found")),
        };
    }
    let data = match (post, path) {
        (true, "/api/auth/code") => access::web_code(db, &a)?,
        (true, "/api/admin") => access::administer(db, &a, &ps, b)?,
        (false, "/api/me") if q.get("overview") == "1" => {
            let mut v =
                json!({"actor":a,"projects":metrics::overview(db,&ps)?,"source":req.source});
            if q.get("live") == "1" {
                v.merge(metrics::attention(db, &ps, &a, &Query::new("watch=1"))?)
            }
            if measure()? {
                v["deviceUsage"] = json!(true)
            }
            if req.read_only {
                v["readOnly"] = json!(true)
            }
            if paused(db)? {
                v["paused"] = json!(true)
            }
            v
        }
        (false, "/api/me") => {
            // A device lets one ticket start from another only where that is known.
            json!({"actor":a,"projects":ps,"chains":true,"paused":paused(db)?.then_some(true)})
                .compact()
        }
        (false, "/api/attention") => metrics::attention(db, &ps, &a, &q)?,
        (false, "/api/usage") => metrics::costs(db, &ps, &q)?,
        (false, "/api/device-usage") if measure()? => crate::usage::device(&ps, &q, req.live)?,
        (true, "/api/admin/import") => history::import(db, &a, &ps, b)?,
        (true, "/api/bundles") => return Ok(Response::created(tickets::bundle(db, &ps, &a, b)?)),
        (true, "/api/workspace-plans") => {
            return Ok(Response::created(workspace::plan(db, &ps, &a, b)?))
        }
        (true, "/api/requests") => {
            return Ok(Response::created(workspace::request(db, &ps, &a, b)?))
        }
        (true, "/api/interfaces") => links::publish(db, &ps, &a, b)?,
        (false, "/api/interfaces") if q.has("manage") => {
            links::interface(db, &ps, q.get("provider"), q.get("consumer"))?
        }
        (false, "/api/interfaces") => json!(links::cards(
            db,
            &ps,
            q.get("consumer"),
            &q.all("provider")
        )?),
        (false, "/api/tickets") => tickets::search(db, &ps, &q)?,
        (true, "/api/tickets") => {
            return Ok(Response::created(tickets::change(
                db,
                &ps,
                &a,
                "create",
                b,
                None,
                now(),
            )?))
        }
        _ => {
            let m = re!(r"^/api/tickets/(R-[A-F0-9]{10})(?:/([a-z-]+))?$")
                .captures(path)
                .ok_or_else(|| fault(404, "Route not found"))?;
            let id = &m[1];
            match (post, m.get(2).map(|s| s.as_str())) {
                (false, None) => {
                    tickets::history(db, &ps, id, q.num("before", 0, 1, 1_000_000_000)?)?
                }
                (true, Some("pulse")) => tickets::heartbeat(db, &ps, &a, id, b.s("session"))?,
                (true, Some(action)) => tickets::change(db, &ps, &a, action, b, Some(id), now())?,
                _ => return Err(fault(404, "Route not found")),
            }
        }
    };
    Ok(Response::ok(data))
}
