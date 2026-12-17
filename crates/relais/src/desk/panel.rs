//! Capability-scoped, loopback-only browser connection. No account endpoint
//! or dashboard cookie is accepted. Revisiting a spent link grants nothing.
use super::{Event, Tx};
use crate::{client::Client, common::*, process, web};
use axum::{
    extract::{
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
        State,
    },
    http::{HeaderMap, Method, Uri},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use std::{
    collections::{BTreeSet, HashMap},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
};
use tokio::sync::{oneshot, watch, Semaphore};
use tokio::time::{sleep, timeout};

const MAX_AGE: i64 = 8 * 3600 * 1000;
struct Gate {
    host: String,
    /// Lets a joined window read the attachments of the questions it shows.
    media: String,
    invites: Mutex<HashMap<String, i64>>,
    online: AtomicUsize,
    state: watch::Sender<V>,
    events: Tx,
    slots: Arc<Semaphore>,
}
pub(super) struct Panel {
    gate: Arc<Gate>,
    seen: BTreeSet<String>,
    last: i64,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for Panel {
    fn drop(&mut self) {
        self.task.abort()
    }
}
impl Panel {
    pub fn open(runtime: &tokio::runtime::Runtime, events: Tx) -> Result<Self> {
        let (listener, host) = web::listener(0)?;
        let gate = Arc::new(Gate {
            host,
            media: code(32),
            invites: Mutex::new(HashMap::new()),
            online: AtomicUsize::new(0),
            state: watch::channel(json!({"type":"state","online":true,"rows":[]})).0,
            events,
            slots: Arc::new(Semaphore::new(12)),
        });
        let app = Router::new()
            .route("/answers", get(upgrade))
            .fallback(page)
            .with_state(gate.clone());
        let task = runtime.spawn(async move {
            if let Ok(listener) = tokio::net::TcpListener::from_std(listener) {
                let _ = axum::serve(listener, app).await;
            }
        });
        Ok(Self {
            gate,
            seen: BTreeSet::new(),
            last: 0,
            task,
        })
    }
    pub fn connected(&self) -> bool {
        self.gate.online.load(Ordering::Acquire) > 0
    }
    pub fn show(&mut self, force: bool) -> bool {
        if !force && (self.connected() || self.last > now() - 15000) {
            return false;
        }
        let key = code(32);
        {
            let mut keys = self.gate.invites.lock().unwrap();
            keys.retain(|_, expires| *expires > now());
            if keys.len() >= 32 {
                return false;
            }
            keys.insert(key.clone(), now() + 90000);
        }
        let mut url = format!("http://{}/#join={key}", self.gate.host);
        if matches!(envvar("RELAIS_LANG").as_str(), "en" | "fr") {
            url.push_str(&format!("&lang={}", lang()))
        }
        self.last = now();
        if process::browser(&url) {
            return true;
        }
        self.gate.invites.lock().unwrap().remove(&key);
        self.last = 0;
        false
    }
    pub fn update(&mut self, rows: &[V], online: bool, reopen: bool) {
        let snapshot = json!({"type":"state","online":online,"rows":rows});
        self.gate.state.send_if_modified(|old| {
            if *old == snapshot {
                false
            } else {
                *old = snapshot;
                true
            }
        });
        if !online {
            return;
        }
        let seen: BTreeSet<_> = rows
            .iter()
            .map(|s| format!("{}/{}", s.s("id"), s.i("revision")))
            .collect();
        if !seen.is_empty() && (reopen || !seen.is_subset(&self.seen)) && !self.connected() {
            self.show(false);
        }
        self.seen = seen;
    }
}
async fn page(State(gate): State<Arc<Gate>>, h: HeaderMap, method: Method, uri: Uri) -> Response {
    let allowed = method == Method::GET
        && uri.query().is_none()
        && uri.authority().is_none()
        && web::valid(&h, &gate.host, false);
    let attachment = re!(r"^/media/([a-f0-9]{64})/(R-[A-F0-9]{10})/([1-7])$").captures(uri.path());
    let response = match attachment {
        _ if !allowed => web::fail(404, "Page not found"),
        Some(m) if m[1] == gate.media => {
            let (tx, rx) = oneshot::channel();
            let sent =
                gate.events
                    .send(Event::Media(m[2].to_owned(), m[3].parse().unwrap_or(0), tx));
            match (sent, rx.await) {
                (Ok(()), Ok(Ok(found))) => web::media_response(&found)
                    .unwrap_or_else(|_| web::fail(404, "Attachment not found")),
                _ => web::fail(404, "Attachment not found"),
            }
        }
        Some(_) => web::fail(404, "Page not found"),
        None => web::static_page(uri.path(), true),
    };
    web::secure(response, &gate.host)
}
async fn upgrade(
    State(gate): State<Arc<Gate>>,
    h: HeaderMap,
    uri: Uri,
    ws: WebSocketUpgrade,
) -> Response {
    if uri.query().is_some() || uri.authority().is_some() || !web::valid(&h, &gate.host, true) {
        return web::fail(403, "Origin denied");
    }
    let Ok(slot) = gate.slots.clone().try_acquire_owned() else {
        return web::fail(403, "Busy");
    };
    ws.max_message_size(16384)
        .max_frame_size(16384)
        .on_upgrade(move |mut ws| async move {
            let _slot = slot;
            let _ = listen(&gate, &mut ws).await;
        })
        .into_response()
}
struct Visitor<'a> {
    gate: &'a Gate,
    key: String,
    expires: i64,
}
impl Drop for Visitor<'_> {
    fn drop(&mut self) {
        if let Some(t) = self.gate.invites.lock().unwrap().get_mut(&self.key) {
            *t = self.expires.min(now() + 45000)
        }
        if self.gate.online.fetch_sub(1, Ordering::AcqRel) == 1 {
            let _ = self.gate.events.send(Event::Paint);
        }
    }
}
async fn close(ws: &mut WebSocket, code: u16) -> Result<()> {
    ws.send(Message::Close(Some(CloseFrame {
        code,
        reason: "".into(),
    })))
    .await?;
    Ok(())
}
async fn tell(ws: &mut WebSocket, msg: &V) -> Result<()> {
    timeout(
        Duration::from_secs(4),
        ws.send(Message::Text(msg.to_string().into())),
    )
    .await??;
    Ok(())
}
async fn listen(gate: &Gate, ws: &mut WebSocket) -> Result<()> {
    let Some(Ok(Message::Text(line))) = timeout(Duration::from_secs(4), ws.recv()).await? else {
        return Ok(());
    };
    let msg: V = serde_json::from_str(&line)?;
    let issued = msg["type"] == "join"
        && gate
            .invites
            .lock()
            .unwrap()
            .remove(msg.s("key"))
            .is_some_and(|t| t > now());
    if !issued {
        return close(ws, 4001).await;
    }
    let visitor = Visitor {
        gate,
        key: code(32),
        expires: now() + MAX_AGE,
    };
    gate.online.fetch_add(1, Ordering::AcqRel);
    gate.invites
        .lock()
        .unwrap()
        .insert(visitor.key.clone(), visitor.expires);
    let mut state = gate.state.subscribe();
    let _ = gate.events.send(Event::Paint);
    tell(
        ws,
        &json!({"type":"welcome","resume":visitor.key,"media":gate.media}),
    )
    .await?;
    let snapshot = state.borrow_and_update().clone();
    tell(ws, &snapshot).await?;
    let expiry = sleep(Duration::from_millis(MAX_AGE as u64));
    tokio::pin!(expiry);
    loop {
        tokio::select! {
            _=&mut expiry=>return close(ws,4001).await,
            updated=state.changed()=>{
                updated?;
                let snapshot=state.borrow_and_update().clone();
                tell(ws,&snapshot).await?;
            }
            data=ws.recv()=>{
                match data{
                    Some(Ok(Message::Text(text)))=>{
                        let input:V=serde_json::from_str(&text)?;
                        if input["type"]!="answer"||visitor.expires<=now(){return close(ws,1008).await}
                        let (tx,rx)=oneshot::channel();
                        gate.events.send(Event::Answer(input,tx)).map_err(|_|anyhow!("Window closed"))?;
                        let reply=rx.await?;
                        tell(ws,&reply).await?;
                    },
                    Some(Ok(Message::Ping(_)|Message::Pong(_)))=>continue,
                    Some(Ok(Message::Binary(_)))=>return close(ws,1008).await,
                    _=>return Ok(())
                }
            }
        }
    }
}
pub(super) fn answer(
    c: &Client,
    row: &V,
    b: &V,
    authorized: impl FnOnce(&[V]) -> bool,
) -> Result<V> {
    let q = &row["question"];
    check!(
        q.is_object()
            && row["kind"] == "question"
            && row["id"] == ticket_id(b.s("id"))?
            && b["rev"] == row["rev"],
        409
    );
    check!(
        b.as_object().is_some_and(|m| m
            .keys()
            .all(|k| matches!(k.as_str(), "type" | "id" | "rev" | "choice" | "text")))
            && b.has("choice") != b.has("text"),
        400
    );
    let text = if b.has("choice") {
        let idx = integer(&b["choice"], 0, 5)? as usize;
        q["choices"][idx]
            .as_str()
            .ok_or_else(|| fault(400, "Unknown choice"))?
    } else {
        field(&b["text"], 12000, 1)?
    };
    check!(authorized(c.me()?["projects"].list()), 403);
    let t = c.ticket(row.s("id"))?;
    check!(
        t["rev"] == row["rev"]
            && t["project"] == row["project"]
            && t["state"] == "waiting"
            && t["point"]["kind"] == "question"
            && t["point"]["text"] == q["text"]
            && t["point"]["choices"] == q["choices"],
        409
    );
    let result = c.change(
        &t,
        "answer",
        json!({"text":text,"resume":q.b("own")&&q.b("managed")}),
    )?;
    Ok(
        json!({"type":"answered","id":row["id"],"rev":row["rev"],"requested":result.b("resumeRequested")}),
    )
}
