//! One companion per profile and device. An open lead registers the projects
//! it follows. A managed wait can outlive that lead, for one ticket only.
//! All changes and replies are serialized on this thread. Neither the file
//! watchers nor the UI call Claude or insert text into a conversation.
mod attach;
mod events;
mod panel;
pub(crate) mod service;
use crate::{
    alerts, chain,
    client::Client,
    common::*,
    continuation,
    ipc::{self, Socket},
    jobs,
    notify::{self, clean},
    process::Cancel,
    session::terminals,
    web,
};
pub(crate) use attach::{attach, retain, show};
use panel::Panel;
use std::collections::{BTreeMap, BTreeSet};
use std::os::unix::fs::FileTypeExt;
use std::sync::mpsc::{self, Sender};
type Tx = Sender<Event>;
enum Event {
    Register(String, V, Socket),
    Left(String),
    Answer(V, tokio::sync::oneshot::Sender<V>),
    /// An attachment of a question the window shows.
    Media(String, i64, tokio::sync::oneshot::Sender<Result<V>>),
    Paint,
    Refresh,
    Offline(bool),
    Profile,
    Stop,
}

fn bind(c: &Client, tx: &Tx) -> Result<Option<ipc::Server>> {
    let path = attach::path(c)?;
    let lease = rusqlite::Connection::open(c.root.join("desk.sqlite"))?;
    lease.busy_timeout(Duration::from_secs(5))?;
    lease.execute_batch("BEGIN IMMEDIATE")?;
    if let Ok(info) = path.symlink_metadata() {
        check!(info.file_type().is_socket() && ipc::trusted(&path), 403);
        match Socket::connect(&path) {
            Ok(_) => return Ok(None),
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::ConnectionRefused | io::ErrorKind::NotFound
                ) =>
            {
                ipc::forget(&path)
            }
            Err(e) => return Err(e.into()),
        }
    }
    let sender = tx.clone();
    let server = ipc::Server::bind(&path, move |socket| {
        let id = uid();
        socket.set_write_timeout(Some(Duration::from_secs(1)))?;
        let mut reader = BufReader::new(&socket);
        while let Ok(msg) = ipc::frame(&mut reader, 64000) {
            if sender
                .send(Event::Register(id.clone(), msg, socket.try_clone()?))
                .is_err()
            {
                break;
            }
        }
        let _ = sender.send(Event::Left(id));
        Ok(())
    })?;
    Ok(Some(server))
}
/// When to read again what comes back to a person later, on the clock of this
/// device: the store goes by its own.
fn again(data: &V, now: i64) -> Option<i64> {
    let seen = data["observedAt"].as_i64().unwrap_or(now);
    let next = data["next"].as_i64()?;
    Some(now + (next - seen).max(0) + 1000)
}
/// What could not be done since a time when all was, how many times it was tried
/// since something new was among it, and when it is next.
#[derive(Default)]
struct Patience {
    known: BTreeSet<String>,
    times: u32,
    at: i64,
}
impl Patience {
    /// When to try these again, if any: this long from now at first, then twice as
    /// long each time up to that many, and no sooner for what happens meanwhile.
    fn next(&mut self, stuck: BTreeSet<String>, now: i64, first: i64, most: u32) -> Option<i64> {
        if stuck.is_empty() {
            *self = Self::default();
            return None;
        }
        if !stuck.is_subset(&self.known) {
            self.known.extend(stuck);
            (self.times, self.at) = (0, now)
        }
        // The clock of this machine may be set back.
        self.at = self.at.min(now + (first << most));
        if now >= self.at {
            self.at = now + (first << self.times);
            self.times = (self.times + 1).min(most)
        }
        Some(self.at)
    }
}
fn preview(s: &V) -> String {
    let q = &s["question"];
    if q.is_null() {
        return String::new();
    }
    let choices = q["choices"]
        .strings()
        .iter()
        .enumerate()
        .map(|(i, s)| format!("{}. {}", i + 1, clean(s, 400)))
        .collect::<Vec<_>>()
        .join("  ·  ");
    let mut text = format!("{}\n{choices}\n", clean(q.s("text"), 4000));
    if q.has("recommendation") {
        text.push_str(&format!(
            "{}{}\n",
            l("Suggested · ", "Conseil · "),
            clean(q.s("recommendation"), 600)
        ))
    }
    let attached = q["media"].list().len();
    if attached > 0 {
        text.push_str(&format!(
            "{}{attached}{}\n",
            l("Attached · ", "Pièces jointes · "),
            l(
                " · open the Questions window to see them",
                " · ouvre la fenêtre Questions pour les voir"
            )
        ))
    }
    text
}
struct Owner {
    params: V,
    socket: Socket,
}
impl Owner {
    fn includes(&self, p: &V) -> bool {
        self.params["projects"].list().contains(&p["id"])
            && (!self.params.has("space") || p["spaces"].list().contains(&self.params["space"]))
    }
    fn covers(&self, s: &V, ps: &[V]) -> bool {
        ps.iter()
            .any(|p| p["id"] == s["project"] && self.includes(p))
    }
    fn tell(&self, msg: &V) -> bool {
        self.socket
            .try_clone()
            .is_ok_and(|mut s| ipc::send(&mut s, msg).is_ok())
    }
}
struct Desk {
    c: Client,
    events: Tx,
    rt: tokio::runtime::Runtime,
    owners: BTreeMap<String, Owner>,
    held: BTreeMap<String, V>,
    panel: Option<Panel>,
    ps: Vec<V>,
    rows: Vec<V>,
    questions: Vec<V>,
    /// Deliveries seen waiting for an approval. None until the first look.
    deliveries: Option<BTreeSet<String>>,
    scope: V,
    since: BTreeMap<String, i64>,
    offline: bool,
    more: bool,
    reopen: bool,
    cursor: String,
    /// When to ask the store again without it.
    next: Option<i64>,
    until: Option<Instant>,
    retry: Option<Instant>,
    /// When the first ticket that was put off is due, by the time of day.
    due: Option<i64>,
    /// The launches that cannot go.
    stuck: Patience,
    failures: u32,
    missed: u32,
}
impl Desk {
    fn schedule(&mut self) {
        if self.owners.is_empty() && self.held.is_empty() {
            self.until
                .get_or_insert_with(|| Instant::now() + Duration::from_secs(4));
        } else {
            self.until = None
        }
    }
    fn relevant(&self, s: &V) -> bool {
        self.held.contains_key(s.s("id")) || self.owners.values().any(|o| o.covers(s, &self.ps))
    }
    fn can_launch(&self, s: &V) -> bool {
        self.held.contains_key(s.s("id"))
            || self
                .owners
                .values()
                .any(|o| o.params.b("delegate") && o.covers(s, &self.ps))
    }
    fn window(&self, s: &V, ps: &[V]) -> bool {
        self.held
            .get(s.s("id"))
            .is_some_and(|o| o["mode"] == "window")
            || self
                .owners
                .values()
                .any(|o| o.params["mode"] == "window" && o.covers(s, ps))
    }
    fn portal(&self, s: &V) -> Option<&str> {
        self.held
            .get(s.s("id"))
            .into_iter()
            .chain(
                self.owners
                    .values()
                    .filter(|o| o.params.b("delegate") && o.covers(s, &self.ps))
                    .map(|o| &o.params),
            )
            .filter_map(|v| v["portal"].as_str())
            .find(|p| ipc::trusted(Path::new(p)))
    }
    fn paint(&self) {
        let ps = self.ps.iter().map(|p| p.s("id")).collect::<Vec<_>>();
        let agents = terminals::terminals(&self.c, &ps).unwrap_or_default();
        for owner in self.owners.values() {
            let mine = self
                .rows
                .iter()
                .filter(|s| owner.covers(s, &self.ps))
                .cloned()
                .collect::<Vec<_>>();
            let mut line = String::new();
            for agent in agents
                .iter()
                .filter(|a| a.has("permission") && owner.covers(a, &self.ps))
            {
                line.push_str(&format!(
                    "Relais · {} · {} · {}\n",
                    l("Permission", "Autorisation"),
                    clean(agent.s("permission"), 50),
                    clean(&terminals::describe(agent), 160)
                ));
            }
            if self.offline {
                line.push_str(l(
                    "Relais · Updates unavailable\n",
                    "Relais · Suivi indisponible\n",
                ))
            } else {
                line.push_str(&alerts::line(&mine, self.more));
                if owner.params["mode"] != "off"
                    && (owner.params["mode"] == "terminal"
                        || !self.panel.as_ref().is_some_and(Panel::connected))
                {
                    if let Some(first) = mine.iter().find(|s| s.has("question")) {
                        line.push_str(&preview(first))
                    }
                }
            }
            owner.tell(&json!({"type":"line","value":line}));
        }
    }
    fn register(&mut self, key: String, mut params: V, mut socket: Socket) -> Result<bool> {
        if params.has("hold") {
            let id = ticket_id(params.s("hold"))?;
            let details = self.c.get(&id)?;
            check!(continuation::held(&self.c, &details)?, 403);
            params["project"] = details["ticket"]["project"].clone();
            self.held.insert(id, params);
            self.schedule();
            ipc::send(&mut socket, &json!({"type":"held"}))?;
            return Ok(true);
        }
        check!(
            params["projects"].is_array()
                && params["projects"]
                    .list()
                    .iter()
                    .all(|p| slug(p.text()).is_ok())
        );
        if params.b("show") {
            let available = self
                .questions
                .iter()
                .any(|q| params["projects"].list().contains(&q["project"]));
            let opened = available && self.panel.as_mut().is_some_and(|p| p.show(true));
            ipc::send(&mut socket, &json!({"opened":opened,"available":available}))?;
            return Ok(false);
        }
        if params.has("space") {
            validate(params.s("space"), 60, 1)?;
        }
        if params["mode"] == "window" && !self.owners.contains_key(&key) {
            self.reopen = true
        }
        self.owners.insert(key, Owner { params, socket });
        // A new lead may allow a delivery that nobody could start before.
        self.deliveries = None;
        self.schedule();
        Ok(true)
    }
    /// Only what a question on screen shows can be read through the window.
    fn media(&self, id: &str, n: i64) -> Result<V> {
        check!(!self.offline, 503);
        check!(
            self.questions.iter().any(|s| s["id"] == id
                && s["question"]["media"].list().iter().any(|m| m["n"] == n)),
            404,
            "Attachment not found"
        );
        self.c.fetch(&format!("/api/tickets/{id}/media/{n}?json=1"))
    }
    fn answer(&self, input: &V) -> Result<V> {
        check!(!self.offline, 503);
        let row = self
            .questions
            .iter()
            .find(|s| s["id"] == input["id"] && s["rev"] == input["rev"])
            .ok_or_else(|| fault(409, "Unknown question"))?;
        panel::answer(&self.c, row, input, |ps| {
            self.window(row, ps)
                && ps
                    .iter()
                    .any(|p| p["id"] == row["project"] && p["role"] != "reader")
        })
    }
    fn send(&self, s: &V, title: &str, body: &str) -> bool {
        let owner = self
            .owners
            .values()
            .find(|o| o.params.b("notify") && o.covers(s, &self.ps));
        if owner.is_none() && !self.held.get(s.s("id")).is_some_and(|o| o.b("notify")) {
            return true;
        }
        if notify::mode() == "auto" {
            if let Some(id) = owner.and_then(|o| o.params["jaunt"].as_str()) {
                if notify::jaunt(id, title, body) {
                    return true;
                }
            }
        }
        if notify::alert(title, body) {
            return true;
        }
        owner.is_some_and(|o| o.tell(&json!({"type":"alert","title":title,"body":body})))
    }
    fn unavailable(&mut self, revoked: bool) {
        self.offline = true;
        self.rows.clear();
        self.cursor.clear();
        self.questions.clear();
        self.retry = None;
        self.due = None;
        self.more = false;
        if let Some(p) = &mut self.panel {
            p.update(&[], false, false)
        }
        if revoked {
            for o in self.owners.values() {
                o.tell(&json!({"type":"revoked"}));
            }
        } else {
            self.paint()
        }
    }
    fn permissions(&mut self) -> Result<()> {
        let me = self.c.bounded("/api/me", None, 4500)?;
        self.ps = me["projects"]
            .as_array()
            .context("Missing project permissions")?
            .clone();
        self.held.retain(|_, h| {
            self.ps
                .iter()
                .any(|p| p["id"] == h["project"] && p["role"] != "reader")
        });
        let ids = self
            .ps
            .iter()
            .filter(|p| {
                self.owners.values().any(|o| o.includes(p))
                    || self.held.values().any(|h| h["project"] == p["id"])
            })
            .map(|p| p.s("id"))
            .collect::<Vec<_>>();
        let scope = json!({"projects":ids});
        if scope != self.scope {
            self.scope = scope;
            self.rows.clear();
            self.cursor.clear();
            self.more = false;
        }
        Ok(())
    }
    fn release(&mut self) -> Result<()> {
        let mut released = vec![];
        for id in self.held.keys() {
            if self
                .rows
                .iter()
                .any(|s| s["id"] == *id && matches!(s.s("kind"), "question" | "plan"))
            {
                continue;
            }
            match self.c.get(id) {
                Ok(details) => {
                    if !continuation::held(&self.c, &details)? {
                        released.push(id.clone())
                    }
                }
                Err(e) if matches!(status(&e), 403 | 404) => released.push(id.clone()),
                Err(e) => return Err(e),
            }
        }
        for id in released {
            self.held.remove(&id);
        }
        Ok(())
    }
    fn update(&mut self) -> Result<()> {
        self.retry = None;
        self.due = None;
        self.permissions()?;
        let requested = now();
        // Nothing has changed in the store, and something waits for a person.
        if self.next.is_some_and(|at| at <= requested) {
            self.cursor.clear()
        }
        let data = alerts::feed(&self.c, &self.cursor, 4500, &self.scope, true)?;
        if data.has("rows") {
            let visible = self.scope["projects"].list();
            self.rows = data["rows"]
                .list()
                .iter()
                .filter(|s| visible.contains(&s["project"]))
                .cloned()
                .collect();
            self.more = data.b("more");
            let at = data["observedAt"].as_i64().unwrap_or_else(now) - (now() - requested).max(0);
            let projects = if data["projects"].is_array() {
                &data["projects"]
            } else {
                &self.scope["projects"]
            };
            alerts::observe(&self.c, &mut self.since, projects, at)?;
            self.cursor = data.s("cursor").to_owned();
            self.next = again(&data, now());
        }
        self.offline = false;
        self.release()?;
        let recent = self
            .rows
            .iter()
            .filter(|s| self.relevant(s))
            .collect::<Vec<_>>();
        self.questions = recent
            .iter()
            .filter(|s| {
                s["kind"] == "question" && s["question"].is_object() && self.window(s, &self.ps)
            })
            .map(|&s| {
                let mut item = s.clone();
                if !self.can_launch(s) {
                    item["question"]["managed"] = json!(false)
                }
                item
            })
            .collect();
        if self.panel.is_none() && !self.questions.is_empty() {
            self.panel = Panel::open(&self.rt, self.events.clone()).ok()
        }
        if let Some(p) = &mut self.panel {
            p.update(&self.questions, true, self.reopen)
        }
        self.reopen = false;
        self.paint();
        let (mut due, mut stuck) = (vec![], BTreeSet::new());
        for row in &recent {
            if (row["kind"] == "ready" || row.i("resume") == 1 || row.b("resume"))
                && self.can_launch(row)
            {
                let one = std::slice::from_ref(*row);
                for task in continuation::resume(&self.c, one, self.portal(row))? {
                    if task.has("why") {
                        stuck.insert(task.s("id").to_owned());
                    } else {
                        due.extend(task["at"].as_i64())
                    }
                }
            }
        }
        // An approval given elsewhere takes its delivery out of the feed.
        let waiting: BTreeSet<String> = recent
            .iter()
            .filter(|s| s["kind"] == "delivery")
            .map(|s| s.s("id").to_owned())
            .collect();
        let settled = self
            .deliveries
            .as_ref()
            .is_none_or(|seen| !seen.is_subset(&waiting));
        self.deliveries = Some(waiting);
        let serves = service::runs(&self.c);
        if settled {
            // The service first starts what goes on from a work at rest.
            let may = |t: &V| !(serves && chain::linked(t)) && self.can_launch(t);
            for task in continuation::deliver(&self.c, may, |t| self.portal(t))? {
                if !task.has("at") {
                    continue;
                }
                if task.has("why") {
                    stuck.insert(task.s("id").to_owned());
                } else {
                    due.push(task.i("at"))
                }
                // Nothing else would have it look at them again then.
                self.deliveries = None
            }
        }
        // The service comes back to what cannot go, and says why.
        if serves {
            stuck.clear()
        }
        due.extend(self.stuck.next(stuck, now(), jobs::pause(), 5));
        // With no service, only this comes back to a launch that was refused, and
        // frees a ticket that a job which died still holds.
        if !serves {
            if !due.is_empty() {
                let _ = jobs::sweep(&self.c);
            }
            for (_, launch) in jobs::refused(&self.c)? {
                due.push(launch.i("at"));
                self.deliveries = None
            }
        }
        let announce = recent
            .into_iter()
            .filter(|s| {
                alerts::pending(s)
                    || s.i("updated") >= *self.since.get(s.s("project")).unwrap_or(&requested)
            })
            .cloned()
            .collect::<Vec<_>>();
        let (failed, more) = alerts::alert(&self.c, &announce, |s, t, b| self.send(s, t, b))?;
        self.missed = if failed {
            self.missed.saturating_add(1)
        } else {
            0
        };
        self.due = due.into_iter().chain(self.next).min();
        if failed || more {
            self.retry = Some(
                Instant::now()
                    + Duration::from_millis(if failed {
                        60000.min(2500 << self.missed.min(5))
                    } else {
                        1500
                    }),
            );
        }
        self.schedule();
        Ok(())
    }
    fn run(&mut self, rx: mpsc::Receiver<Event>) -> Result<()> {
        self.schedule();
        loop {
            if self.until.is_some_and(|t| t <= Instant::now()) {
                return Ok(());
            }
            let wait = self.until.into_iter().chain(self.retry).min();
            let wait = wait.map(|at| at.saturating_duration_since(Instant::now()));
            // Such a wait stops with the machine when it sleeps: the time of day
            // is read again every minute.
            let due = self
                .due
                .map(|at| Duration::from_millis((at - now()).clamp(0, 60_000) as u64));
            let event = if let Some(wait) = wait.into_iter().chain(due).min() {
                match rx.recv_timeout(wait) {
                    Ok(e) => e,
                    Err(mpsc::RecvTimeoutError::Disconnected) => return Ok(()),
                    Err(_) if self.until.is_some_and(|t| t <= Instant::now()) => return Ok(()),
                    Err(_)
                        if self.retry.is_none_or(|t| t > Instant::now())
                            && self.due.is_none_or(|at| at > now()) =>
                    {
                        continue;
                    }
                    Err(_) => Event::Refresh,
                }
            } else {
                rx.recv()?
            };
            let mut paint = false;
            let mut update = false;
            for ev in std::iter::once(event).chain(rx.try_iter().take(128)) {
                match ev {
                    Event::Refresh => update = true,
                    Event::Paint => paint = true,
                    Event::Profile if !attach::current(&self.c) => {
                        self.unavailable(true);
                        return Ok(());
                    }
                    Event::Profile => {}
                    Event::Stop => return Ok(()),
                    Event::Offline(revoked) => {
                        self.unavailable(revoked);
                        if revoked {
                            return Ok(());
                        }
                        update = false;
                    }
                    Event::Register(id, data, socket) => {
                        if let Ok(changed) = self.register(id, data, socket) {
                            update |= changed
                        }
                    }
                    Event::Left(id) => {
                        if self.owners.remove(&id).is_some() {
                            self.schedule();
                            update = true
                        }
                    }
                    Event::Media(id, n, ack) => {
                        let _ = ack.send(self.media(&id, n));
                    }
                    Event::Answer(data, ack) => {
                        let result = self
                            .answer(&data)
                            .unwrap_or_else(|e| json!({"type":"failed","status":status(&e)}));
                        let _ = ack.send(result);
                        update = true;
                    }
                }
            }
            if update {
                match self.update() {
                    Ok(()) => self.failures = 0,
                    Err(e) => {
                        let revoked = status(&e) == 401;
                        self.unavailable(revoked);
                        if revoked {
                            return Ok(());
                        }
                        self.retry = Some(
                            Instant::now() + Duration::from_secs(60.min(1 << self.failures.min(6))),
                        );
                        self.failures = self.failures.saturating_add(1);
                    }
                }
            } else if paint {
                self.paint()
            }
        }
    }
}
pub(crate) fn serve(c: Client) -> Result<()> {
    let (tx, rx) = mpsc::channel();
    let _server = bind(&c, &tx)?;
    if _server.is_none() {
        println!("ready");
        return Ok(());
    }
    let rt = web::runtime()?;
    let _watch = events::watch(&c, &tx, &rt)?;
    let cancel = Cancel::default();
    let _signals = cancel.signals()?;
    let stop = tx.clone();
    cancel.on_stop(move || {
        let _ = stop.send(Event::Stop);
    });
    println!("ready");
    io::stdout().flush()?;
    let mut desk = Desk {
        c,
        events: tx,
        rt,
        owners: BTreeMap::new(),
        held: BTreeMap::new(),
        panel: None,
        ps: vec![],
        rows: vec![],
        questions: vec![],
        deliveries: None,
        scope: V::Null,
        since: BTreeMap::new(),
        offline: false,
        more: false,
        reopen: false,
        cursor: String::new(),
        next: None,
        until: None,
        retry: None,
        due: None,
        stuck: Patience::default(),
        failures: 0,
        missed: 0,
    };
    desk.run(rx)
}
#[cfg(test)]
mod tests {
    #[test]
    fn what_comes_back_later_is_read_by_the_clock_of_the_store() {
        let at = 1_800_000_000_000;
        let data = |next: i64| serde_json::json!({"observedAt":at,"next":next});
        // This device is an hour ahead, then an hour behind.
        for here in [at + 3_600_000, at - 3_600_000] {
            assert_eq!(super::again(&data(at + 60_000), here), Some(here + 61_000));
            assert_eq!(super::again(&data(at - 5), here), Some(here + 1000));
        }
        assert_eq!(
            super::again(&serde_json::json!({"observedAt":at}), at),
            None
        );
    }
    #[test]
    fn what_cannot_go_is_tried_less_and_less_often() {
        let (mut stuck, mut now) = (super::Patience::default(), 0);
        let mut wait = |names: &[&str]| {
            let all = || names.iter().map(|name| name.to_string()).collect();
            let Some(at) = stuck.next(all(), now, 2000, 8) else {
                return 0;
            };
            // Something else happens before that.
            assert_eq!(stuck.next(all(), now + 1, 2000, 8), Some(at));
            (at - std::mem::replace(&mut now, at)) / 1000
        };
        let turns = ["a", "b", "a", "b", "a"].map(|name| wait(&[name]));
        assert_eq!(turns, [2, 2, 4, 8, 16]);
        assert_eq!([wait(&["a", "c"]), wait(&["c"])], [2, 4]);
        assert_eq!([wait(&[]), wait(&["a"])], [0, 2]);
        assert_eq!((0..9).map(|_| wait(&["a"])).max(), Some(512));
        // Two hours back.
        let before = now - 7_200_000;
        let next = stuck.next(["a".to_owned()].into(), before, 2000, 8);
        assert_eq!(next, Some(before + 512_000));
    }
    #[test]
    fn safe_preview() {
        let text = super::preview(
            &serde_json::json!({"question":{"text":"What?\n\u{001b}]9;leak\u{0007}","choices":["one","\n two"],"recommendation":"one\u{202e}"}}),
        );
        assert_eq!(text.lines().count(), 3);
        assert!(text.contains("1. one  ·  2. two"));
        assert!(!text.contains(['\x1b', '\x07', '\u{202e}']));
    }
}
