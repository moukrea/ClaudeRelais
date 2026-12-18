//! Native SQLite implementation of the same ticket protocol as the Worker.
//! A write takes the lock *before* resolving a principal or reading a ticket.
//! Authorization, dependency checks, the mutation and audit share a snapshot.
use crate::{common::*, config};
use access::access;
use rusqlite::{params, types::ValueRef, Connection, Params, TransactionBehavior};
use std::collections::{BTreeMap, BTreeSet};
pub(crate) mod access;
mod history;
pub(crate) mod lifecycle;
mod links;
mod metrics;
mod route;
pub(crate) mod sample;
mod tickets;
mod workspace;

const MIGRATIONS: &[(&str, &str)] = &[
    (
        "0001_store.sql",
        include_str!("../../../../migrations/0001_store.sql"),
    ),
    (
        "0002_activity.sql",
        include_str!("../../../../migrations/0002_activity.sql"),
    ),
    (
        "0003_instance.sql",
        include_str!("../../../../migrations/0003_instance.sql"),
    ),
    (
        "0004_departures.sql",
        include_str!("../../../../migrations/0004_departures.sql"),
    ),
    (
        "0005_attention.sql",
        include_str!("../../../../migrations/0005_attention.sql"),
    ),
    (
        "0006_links.sql",
        include_str!("../../../../migrations/0006_links.sql"),
    ),
    (
        "0007_capacity.sql",
        include_str!("../../../../migrations/0007_capacity.sql"),
    ),
    (
        "0008_questions.sql",
        include_str!("../../../../migrations/0008_questions.sql"),
    ),
    (
        "0009_pause.sql",
        include_str!("../../../../migrations/0009_pause.sql"),
    ),
    (
        "0010_approval.sql",
        include_str!("../../../../migrations/0010_approval.sql"),
    ),
    (
        "0011_files.sql",
        include_str!("../../../../migrations/0011_files.sql"),
    ),
];

pub(crate) fn db(path: &Path) -> Result<Connection> {
    let db = Connection::open(path)?;
    db.busy_timeout(Duration::from_secs(10))?;
    db.execute_batch("PRAGMA foreign_keys=ON;")?;
    light(&db)?;
    Ok(db)
}
/// A write no longer waits for the disk to confirm it. On a disk busy with a
/// build each wait can last seconds, and a command makes many. A power cut
/// may lose the last writes, never the file; a crash of Relais loses nothing.
pub(crate) fn light(db: &Connection) -> Result<()> {
    use rusqlite::config::DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE;
    let mode: String = db
        .query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0))
        .unwrap_or_default();
    if mode == "wal" {
        db.execute_batch("PRAGMA synchronous=NORMAL;")?;
        // A command is often alone on its database. Folding the journal back
        // each time it leaves would bring the same wait at every command; the
        // journal is folded back when it has grown instead.
        db.set_db_config(SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)?;
    }
    Ok(())
}

pub(crate) fn migrate(conn: &mut Connection) -> Result<()> {
    conn.execute_batch("PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS applied (file TEXT PRIMARY KEY NOT NULL);")?;
    for (name, sql) in MIGRATIONS {
        if exists(conn, "SELECT 1 FROM applied WHERE file=?", [name])? {
            continue;
        }
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if !exists(&tx, "SELECT 1 FROM applied WHERE file=?", [name])? {
            tx.execute_batch(sql)?;
            tx.execute("INSERT INTO applied VALUES(?)", [name])?;
        }
        tx.commit()?;
    }
    Ok(())
}
pub(crate) fn local_profile(state: &config::State, initial: Option<&str>) -> Result<V> {
    let mut conn = db(&state.db())?;
    migrate(&mut conn)?;
    let path = state.profile_path();
    let label = config::label()?;
    if !path.exists() {
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if !path.exists() {
            let user = config::user();
            let account = slug(initial.unwrap_or(&user))?;
            let admin = one(&tx, "SELECT id FROM accounts WHERE admin=1", [])?;
            let account = admin["id"].as_str().unwrap_or(account);
            let now = now();
            let (id, secret) = (code(12), code(32));
            tx.execute(
                "INSERT OR IGNORE INTO accounts VALUES(?,1,?)",
                params![account, now],
            )?;
            tx.execute(
                "INSERT INTO credentials VALUES(?,?,?,'device',?,NULL,?,?)",
                params![&id, account, &label, digest(&secret), now, now + 3650 * DAY],
            )?;
            write_json(&path, &json!({"token":secret,"device":id}))?;
        }
        tx.commit()?;
    }
    let p = read_json(&path, V::Null)?;
    check!(!p.has("url"), 400, "The local profile is reserved");
    if conn.execute(
        "UPDATE credentials SET label=? WHERE id=? AND label<>? AND kind='device'",
        params![&label, p.s("device"), &label],
    )? > 0
    {
        signal(&state.db())
    }
    Ok(p)
}

pub(crate) fn signal(path: &Path) {
    let _ = fs::write(path.with_added_extension("changed"), b"1");
}

pub(crate) fn all(db: &Connection, q: &str, p: impl Params) -> Result<Vec<V>> {
    let mut stmt = db.prepare_cached(q)?;
    let mut cursor = stmt.query(p)?;
    let mut rows = vec![];
    while let Some(row) = cursor.next()? {
        let mut obj = serde_json::Map::new();
        for (i, col) in row.as_ref().column_names().into_iter().enumerate() {
            let val = match row.get_ref(i)? {
                ValueRef::Null => V::Null,
                ValueRef::Text(s) => json!(std::str::from_utf8(s)?),
                ValueRef::Integer(n) => json!(n),
                ValueRef::Real(n) => json!(n),
                ValueRef::Blob(_) => bail!("Unexpected binary column"),
            };
            obj.insert(col.into(), val);
        }
        rows.push(V::Object(obj));
    }
    Ok(rows)
}
pub(crate) fn one(db: &Connection, q: &str, p: impl Params) -> Result<V> {
    Ok(all(db, q, p)?.into_iter().next().unwrap_or_default())
}
pub(crate) fn exists(db: &Connection, q: &str, p: impl Params) -> Result<bool> {
    Ok(db.prepare_cached(q)?.exists(p)?)
}
pub(crate) struct Request<'a> {
    pub path: &'a str,
    pub body: Option<&'a V>,
    pub token: &'a str,
    pub web: bool,
    pub source: &'a str,
    pub live: Option<&'a V>,
    pub owner: Option<&'a str>,
    pub bootstrap: Option<&'a str>,
    /// Keep browser sessions from deciding anything.
    pub read_only: bool,
}
pub(crate) struct Response {
    pub data: V,
    pub status: u16,
    pub cookie: Option<String>,
}
impl Response {
    fn ok(data: V) -> Self {
        Self {
            data,
            status: 200,
            cookie: None,
        }
    }
    fn created(data: V) -> Self {
        Self {
            data,
            status: 201,
            cookie: None,
        }
    }
}
pub(crate) fn serve(path: &Path, req: &Request) -> Result<Response> {
    let mut conn = db(path)?;
    let tx = conn.transaction_with_behavior(if req.body.is_none() {
        TransactionBehavior::Deferred
    } else {
        TransactionBehavior::Immediate
    })?;
    let result = route::handle(&tx, req)?;
    let changes = tx.total_changes();
    tx.commit()?;
    let p = req.path;
    if changes > 0
        && !p.ends_with("/pulse")
        && (!p.starts_with("/api/auth/") || p == "/api/auth/logout")
    {
        signal(path)
    }
    Ok(result)
}
pub(crate) struct Query(Vec<(String, String)>);
impl Query {
    pub fn new(params: &str) -> Self {
        Self(
            url::form_urlencoded::parse(params.as_bytes())
                .into_owned()
                .collect(),
        )
    }
    pub fn get(&self, key: &str) -> &str {
        self.0.iter().find(|(k, _)| k == key).map_or("", |(_, v)| v)
    }
    pub fn all(&self, key: &str) -> Vec<&str> {
        self.0
            .iter()
            .filter(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
            .collect()
    }
    pub fn has(&self, key: &str) -> bool {
        self.0.iter().any(|(k, _)| k == key)
    }
    pub fn num(&self, key: &str, default: i64, lo: i64, hi: i64) -> Result<i64> {
        if self.get(key).is_empty() {
            return Ok(default);
        }
        let v = self
            .get(key)
            .parse::<i64>()
            .map_err(|_| fault(400, "Number out of range"))?;
        check!((lo..=hi).contains(&v), 400, "Number out of range");
        Ok(v)
    }
}
pub(crate) fn live_cursor(db: &Connection, device: &str) -> Result<Option<String>> {
    let now = now();
    let row = one(
        db,
        include_str!("../../queries/live.sql"),
        params![json!([device]).to_string(), now, now],
    )?;
    Ok(row["scope"].as_str().map(digest))
}
/// Whether the administrator paused every launch and resumption.
pub(crate) fn paused(db: &Connection) -> Result<bool> {
    exists(db, "SELECT 1 FROM installation WHERE id=1 AND paused=1", [])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_write_does_not_wait_for_the_disk() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let conn = db(&dir.path().join("store.sqlite"))?;
        let journal: String = conn.query_row("PRAGMA journal_mode", [], |row| row.get(0))?;
        let waits: i64 = conn.query_row("PRAGMA synchronous", [], |row| row.get(0))?;
        assert_eq!((journal.as_str(), waits), ("wal", 1));
        // Leaving does not fold the journal back into the database.
        conn.execute_batch("CREATE TABLE kept(id INTEGER);")?;
        drop(conn);
        assert!(dir.path().join("store.sqlite-wal").metadata()?.len() > 0);
        Ok(())
    }
}
