//! Backups and explicit, resumable transfer from local SQLite to a Worker.
//! The source transaction is read-only. Secrets, device claims and local
//! session handles are never included in an import.
use super::Opts;
use crate::{
    client::{self, Client},
    common::*,
    store,
};
use rusqlite::{Connection, OpenFlags};
use std::collections::{BTreeMap, BTreeSet};

fn readonly(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.busy_timeout(Duration::from_secs(10))?;
    Ok(db)
}
fn backup(c: &Client, o: &Opts) -> Result<V> {
    check!(
        c.local(),
        400,
        "This command backs up local stores only. Add --profile local, or see the backup section of docs/cloudflare.md for a shared store."
    );
    let file = absolute(o.need(1, tr("destination path"))?)?;
    check!(
        file.symlink_metadata().is_err(),
        409,
        "Destination already exists"
    );
    let tmp = tempfile::NamedTempFile::new_in(file.parent().context("Invalid destination")?)?;
    store::db(&c.db())?.execute(
        "VACUUM INTO ?",
        [tmp.path().to_str().context("Invalid destination")?],
    )?;
    {
        let copy = readonly(tmp.path())?;
        check!(
            store::one(&copy, "PRAGMA integrity_check", [])?["integrity_check"] == "ok"
                && !store::exists(&copy, "PRAGMA foreign_key_check", [])?,
            500,
            "Verify the backup"
        );
    }
    tmp.as_file().sync_all()?;
    tmp.persist_noclobber(&file)?;
    Ok(json!({"file":file,"integrity":"ok"}))
}
struct Snapshot {
    projects: Vec<V>,
    ordered: Vec<V>,
    cards: Vec<V>,
}

// Before 0.2.2 the body could read the clock a second time during an
// attestation. Recover the timestamp from the SQLite trigger only for the
// matching final revision. Never rewrite the source or relax import checks.
fn align_attestation(row: &V, data: &mut V, events: &[V]) {
    let Some(event) = events.last() else { return };
    if event["action"] != "attest" || event["rev"] != row["rev"] || event["at"] != row["updated"] {
        return;
    }
    let Some(m) = data["milestones"].list().last() else {
        return;
    };
    if m.i("at") <= row.i("updated") || m["by"] != event["actor"] {
        return;
    }
    let detail = format!(
        "{} · {} · {}",
        m.s("stage"),
        m.s("reference"),
        data["evidence"].s("sha")
    );
    if event["detail"] == detail {
        let last = data["milestones"].list().len() - 1;
        data["milestones"][last]["at"] = event["at"].clone();
    }
}

#[test]
fn legacy_export_requires_the_exact_attestation() {
    let row = json!({"updated":5,"rev":3});
    let original = json!({
        "milestones":[{"at":6,"stage":"published","by":"alice","reference":"v1"}],
        "evidence":{"sha":"abc"}
    });
    let audit =
        json!({"at":5,"rev":3,"actor":"alice","action":"attest","detail":"published · v1 · abc"});
    for different in [
        json!({"rev":2}),
        json!({"at":4}),
        json!({"actor":"bob"}),
        json!({"action":"note"}),
        json!({"detail":"deployed · v1 · abc"}),
        json!({"detail":"published · v2 · abc"}),
        json!({"detail":"published · v1 · def"}),
    ] {
        let mut candidate = original.clone();
        align_attestation(&row, &mut candidate, &[audit.clone().with(different)]);
        assert_eq!(candidate, original);
    }
    let mut repaired = original;
    align_attestation(&row, &mut repaired, std::slice::from_ref(&audit));
    assert_eq!(repaired["milestones"][0]["at"], 5);
    repaired["milestones"][0]["at"] = json!(4);
    align_attestation(&row, &mut repaired, &[audit]);
    assert_eq!(repaired["milestones"][0]["at"], 4);
}

fn snapshot(c: &Client, picked: Option<&str>) -> Result<Snapshot> {
    let path = c.home.join("profiles/local/store.sqlite");
    check!(path.is_file(), 404, "No local store to copy");
    let mut db = readonly(&path)?;
    let tx = db.transaction()?;
    let mut projects = store::all(
        &tx,
        "SELECT id,name,spaces,summary FROM projects ORDER BY id",
        [],
    )?;
    if let Some(id) = picked {
        projects.retain(|p| p["id"] == id)
    }
    check!(
        !projects.is_empty(),
        404,
        "Project missing from the local store"
    );
    let mut groups = BTreeMap::<String, V>::new();
    let mut keys = vec![];
    let mut owners = BTreeMap::new();
    for p in &mut projects {
        p["spaces"] = serde_json::from_str(p.s("spaces"))?;
        for entry in store::all(
            &tx,
            "SELECT id,rev,created,updated,data FROM tickets WHERE project=? ORDER BY created,id",
            [p.s("id")],
        )? {
            let id = entry.s("id");
            let mut data: V = serde_json::from_str(entry.s("data"))?;
            check!(
                !data.has("claim") && matches!(data.s("state"), "delivered" | "retired" | "open"),
                409,
                format!(
                    "{}{id}{}",
                    tr("Finish or release the claim on "),
                    tr(" before migrating")
                )
            );
            data.without(&["stageDevice", "session"]);
            if data["point"]["kind"] != "request" {
                data.without(&["point"])
            }
            let key = data["bundle"].as_str().unwrap_or(id).to_owned();
            let events = store::all(
                &tx,
                "SELECT rev,at,actor,device,action,detail FROM events WHERE ticket=? ORDER BY rev",
                [id],
            )?;
            align_attestation(&entry, &mut data, &events);
            owners.insert(id.to_owned(), key.clone());
            let group = groups.entry(key.clone()).or_insert_with(|| {
                keys.push(key);
                json!({"project":p["id"],"records":[]})
            });
            group["records"]
                .as_array_mut()
                .unwrap()
                .push(entry.with(json!({"data":data,"events":events})));
        }
    }
    // A deep dependency chain must not consume the process stack.
    let mut ordered = vec![];
    let mut visiting = BTreeSet::new();
    for key in keys {
        let mut stack = vec![(key, false)];
        while let Some((id, finish)) = stack.pop() {
            if finish {
                let Some(group) = groups.remove(&id) else {
                    continue;
                };
                visiting.remove(&id);
                ordered.push(group);
                continue;
            }
            let Some(group) = groups.get_mut(&id) else {
                continue;
            };
            check!(visiting.insert(id.clone()), 409, "Cycle in the local store");
            let records = group["records"].as_array_mut().unwrap();
            records.sort_by_key(|r| r["data"].i("step"));
            let first = &records[0]["data"];
            if first.has("bundle") {
                check!(
                    records.len() == first.i("steps") as usize
                        && records.iter().all(|r| (r["data"]["state"] == "delivered")
                            == (first["state"] == "delivered")),
                    409,
                    format!("{}{id}{}", tr("Complete bundle "), tr(" before migrating."))
                )
            }
            let deps = first["depends"]
                .strings()
                .into_iter()
                .filter_map(|dep| owners.get(dep))
                .cloned()
                .collect::<Vec<_>>();
            check!(
                serde_json::to_vec(group)?.len() < IMPORT_BYTES - 4096,
                413,
                format!(
                    "{}{id}{}",
                    tr("History exceeds 4 MB for "),
                    tr(". Keep a local backup.")
                )
            );
            stack.push((id, true));
            stack.extend(deps.into_iter().rev().map(|d| (d, false)));
        }
    }
    let mut cards = vec![];
    if picked.is_none()
        && store::exists(
            &tx,
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='interfaces'",
            [],
        )?
    {
        for mut card in store::all(&tx,"SELECT provider,consumer,space,contract,requests,version FROM interfaces WHERE contract!='' ORDER BY provider,consumer",[])?{
            if ["consumer","provider"].iter().all(|key|projects.iter().any(|p|p["id"]==card[*key]&&p["spaces"].list().contains(&card["space"]))){
                card["requests"]=json!(card.i("requests")!=0);
                cards.push(card)
            }
        }
    }
    Ok(Snapshot {
        projects,
        ordered,
        cards,
    })
}
fn migrate(c: &Client, o: &Opts) -> Result<V> {
    check!(
        !c.local(),
        400,
        "Set --profile to the name of the remote store"
    );
    check!(
        o.get("from").unwrap_or("local") == "local",
        400,
        "Migration starts from the local profile"
    );
    check!(
        o.has("project") != o.has("all"),
        400,
        "Choose --project ID or --all"
    );
    let me = c.me()?;
    check!(
        me["actor"].b("admin"),
        403,
        "Destination store administrator required"
    );
    let Snapshot {
        projects,
        ordered,
        cards,
    } = snapshot(c, o.get("project").map(slug).transpose()?)?;
    let known = |id: &str| me["projects"].list().iter().find(|p| p["id"] == id);
    let ids = projects.iter().map(|p| p.s("id")).collect::<Vec<_>>();
    let interfaces = cards
        .iter()
        .map(|x| format!("{} → {}", x.s("provider"), x.s("consumer")))
        .collect::<Vec<_>>();
    let expected = ordered
        .iter()
        .flat_map(|group| group["records"].list().iter().map(|r| r.s("id")))
        .collect::<BTreeSet<_>>();
    let mut result=json!({"interfaces":(!interfaces.is_empty()).then_some(interfaces),"target":c.url(),"projects":ids,"tickets":expected.len(),
        "created":0,"imported":0,"skipped":0,"updated":0,"preview":!o.has("apply")}).compact();
    for p in &projects {
        if let Some(remote) = known(p.s("id")) {
            check!(
                ["name", "spaces", "summary"]
                    .iter()
                    .all(|k| p[*k] == remote[*k]),
                409,
                format!("{}{}", tr("Remote definition differs for "), p.s("id"))
            );
        }
    }
    for g in &ordered {
        for id in g["records"][0]["data"]["depends"].strings() {
            if !expected.contains(id) {
                c.get(id)?;
            }
        }
    }
    let mut publish = vec![];
    for card in cards {
        if known(card.s("provider")).is_some() {
            let remote = c.fetch(&client::query(
                "/api/interfaces",
                &json!({"provider":card["provider"],"consumer":card["consumer"],"manage":1}),
            ))?;
            if remote.i("version") != 0 {
                check!(
                    ["space", "contract", "requests"]
                        .iter()
                        .all(|k| card[*k] == remote[*k]),
                    409,
                    format!(
                        "{}{} → {}",
                        tr("Remote definition differs for "),
                        card.s("provider"),
                        card.s("consumer")
                    )
                );
                continue;
            }
        }
        publish.push(card);
    }
    if result.b("preview") {
        return Ok(result
            .with(json!({"notice":tr("No data written. Review shared fields before --apply.")})));
    }
    for p in &projects {
        if known(p.s("id")).is_none() {
            c.admin("project",json!({"project":p["id"],"name":p["name"],"spaces":p["spaces"],"summary":p["summary"]}))?;
            result["created"] = json!(result.i("created") + 1);
        }
    }
    for mut card in publish {
        card["version"] = json!(0);
        c.post("/api/interfaces", &card)?;
    }
    for group in ordered {
        // A long history takes longer to send than a ticket.
        let reply = c.bounded("/api/admin/import", Some(&group), 120000)?;
        for k in ["imported", "skipped", "updated"] {
            result[k] = json!(result.i(k) + reply.i(k))
        }
    }
    Ok(result)
}
pub(super) fn store(c: &Client, o: &Opts) -> Result<V> {
    match o.arg(0) {
        "backup" => backup(c, o),
        "migrate" => migrate(c, o),
        "deploy" => {
            let root = Path::new(o.get("path").unwrap_or(".")).canonicalize()?;
            check!(
                read_json(root.join("package.json"), V::Null)?["repository"]
                    == "github:moukrea/ClaudeRelais"
                    && root.join("scripts/deploy.mjs").is_file(),
                400,
                l(
                    "Run store deploy in the ClaudeRelais source checkout or specify --path.",
                    "Lancez store deploy depuis les sources de ClaudeRelais ou précisez --path."
                )
            );
            let mut cmd = Command::new("npm");
            cmd.current_dir(root).args(["run", "deploy", "--"]);
            if o.has("dry-run") {
                cmd.arg("--dry-run");
            }
            if o.has("bootstrap") {
                cmd.arg("--bootstrap");
            }
            ensure!(
                cmd.status()?.success(),
                "{}",
                l("Deployment failed", "Échec du déploiement")
            );
            Ok(json!(tr("Operation completed.")))
        }
        _ => Err(fault(400, "Expected store deploy, backup or migrate")),
    }
}
