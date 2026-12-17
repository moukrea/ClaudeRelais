//! Both browser surfaces bind a random or explicitly selected loopback port.
//! The Questions window has a different listener, origin and authorization
//! protocol. A dashboard cookie has no write access.
use crate::{common::*, store};
use axum::{
    body::{Body, Bytes},
    extract::{
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
        DefaultBodyLimit, State,
    },
    http::{HeaderMap, Method, Uri},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use notify::{RecursiveMode, Watcher};
use std::net::{Ipv4Addr, TcpListener as Local};
use std::sync::Arc;
use tokio::{net::TcpListener, sync::watch};

pub(crate) fn runtime() -> Result<tokio::runtime::Runtime> {
    Ok(tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?)
}
pub(crate) fn listener(port: u16) -> Result<(Local, String)> {
    let l = Local::bind((Ipv4Addr::LOCALHOST, port))?;
    l.set_nonblocking(true)?;
    let host = l.local_addr()?.to_string();
    Ok((l, host))
}

fn asset(path: &str, questions: bool) -> Option<&'static [u8]> {
    macro_rules! assets{
        ($request:expr; $($file:literal),+)=>{match $request{
            $(concat!("/",$file)=>Some(include_bytes!(concat!("../../../build/web/",$file)).as_slice()),)+
            _=>None,
        }}
    }
    let path = match path {
        "/" if questions => "/questions.html",
        "/" => "/index.html",
        "/index.html" | "/app.js" | "/stats.js" | "/ticket.js" | "/joined.js" if questions => {
            return None
        }
        "/questions.html" | "/questions.js" | "/questions.css" if !questions => return None,
        other => other,
    };
    assets!(path; "index.html","style.css","app.js","controls.css","controls.js","icons.js","ui.js","screens.js","ticket.js","joined.js","stats.js","types.js","i18n.js","logo.svg","squircle.svg","icon.svg","icon-256.png","questions.html","questions.css","questions.js","fonts/sans-400.woff2","fonts/sans-500.woff2","fonts/sans-600.woff2","fonts/sans-700.woff2","fonts/mono-400.woff2","fonts/mono-500.woff2")
}
pub(crate) fn valid(headers: &HeaderMap, host: &str, origin_required: bool) -> bool {
    let value = |k: &str| headers.get(k).and_then(|v| v.to_str().ok());
    if value("host") != Some(host) {
        return false;
    }
    if headers.contains_key("origin") {
        return value("origin") == Some(&format!("http://{host}"));
    }
    !origin_required
}
pub(crate) fn static_page(path: &str, questions: bool) -> Response {
    let Some(bytes) = asset(path, questions) else {
        return fail(404, "Page not found");
    };
    let mime = match path.rsplit('.').next().unwrap_or_default() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "css" => "text/css; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "woff2" => "font/woff2",
        _ => "text/html; charset=utf-8",
    };
    ([("content-type", mime)], Body::from(bytes)).into_response()
}
pub(crate) fn secure(mut res: Response, host: &str) -> Response {
    let h = res.headers_mut();
    for (k, v) in [
        ("cache-control", "no-store"),
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
        ("cross-origin-resource-policy", "same-origin"),
        (
            "permissions-policy",
            "camera=(), microphone=(), geolocation=()",
        ),
    ] {
        h.insert(k, v.parse().unwrap());
    }
    let csp=format!("default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self' ws://{host}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    h.insert("content-security-policy", csp.parse().expect("local host"));
    res
}
pub(crate) fn media_response(found: &V) -> Result<Response> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = STANDARD.decode(found.s("data"))?;
    Ok((
        [("content-type", found.s("type").to_owned())],
        Body::from(bytes),
    )
        .into_response())
}
pub(crate) fn fail(status: u16, message: &str) -> Response {
    (
        axum::http::StatusCode::from_u16(status).unwrap(),
        axum::Json(json!({"error":message})),
    )
        .into_response()
}

fn credentials(headers: &HeaderMap) -> (&str, bool) {
    if let Some(auth) = headers.get("authorization") {
        return (
            auth.to_str()
                .ok()
                .and_then(|s| s.strip_prefix("Bearer "))
                .unwrap_or_default(),
            false,
        );
    }
    let secret = headers
        .get("cookie")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(';').find_map(|s| s.trim().strip_prefix("relais=")))
        .unwrap_or_default();
    (secret, true)
}
pub(crate) struct Board {
    pub db: PathBuf,
    pub host: String,
    pub owner: Option<String>,
    pub live: Option<V>,
    pub source: &'static str,
    pub bootstrap: Option<String>,
    pub read_only: bool,
}
struct Mounted {
    board: Board,
    updates: watch::Receiver<()>,
}
fn handle(
    board: &Board,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    raw: Bytes,
) -> Result<Response> {
    let (token, web) = credentials(&headers);
    // A write that carries the cookie must say which page sent it.
    let writes =
        web && !token.is_empty() && method == Method::POST && uri.path() != "/api/auth/logout";
    if !valid(&headers, &board.host, writes)
        || uri.path().starts_with("//")
        || uri.authority().is_some()
    {
        return Ok(fail(403, "Origin denied"));
    }
    if !uri.path().starts_with("/api/") {
        check!(method == Method::GET, 405, "Method not allowed");
        return Ok(static_page(uri.path(), false));
    }
    let b = if method == Method::POST {
        check!(
            headers
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.split(';').next())
                == Some("application/json"),
            415,
            "JSON required"
        );
        Some(serde_json::from_slice::<V>(&raw).map_err(|_| fault(400, "Invalid JSON"))?)
    } else {
        check!(method == Method::GET, 405, "Method not allowed");
        None
    };
    let data = store::serve(
        &board.db,
        &store::Request {
            path: uri.path_and_query().map_or(uri.path(), |u| u.as_str()),
            body: b.as_ref(),
            token,
            web,
            source: board.source,
            live: board.live.as_ref(),
            owner: board.owner.as_deref(),
            bootstrap: board.bootstrap.as_deref(),
            read_only: board.read_only,
        },
    )?;
    // A browser reads an attachment as the image or the sound it is.
    if method == Method::GET
        && uri.query() != Some("json=1")
        && re!(r"^/api/tickets/R-[A-F0-9]{10}/(media/[1-7]|files/[1-9]\d?)$").is_match(uri.path())
    {
        return media_response(&data.data);
    }
    let mut res = (
        axum::http::StatusCode::from_u16(data.status)?,
        axum::Json(data.data),
    )
        .into_response();
    if let Some(cookie) = data.cookie {
        res.headers_mut().insert("set-cookie", cookie.parse()?);
    }
    Ok(res)
}
async fn route(
    State(s): State<Arc<Mounted>>,
    method: Method,
    uri: Uri,
    h: HeaderMap,
    body: Result<Bytes, axum::extract::rejection::BytesRejection>,
) -> Response {
    // A body over the largest limit is refused in the words of the API.
    let Ok(body) = body else {
        return secure(fail(413, "Request too large"), &s.board.host);
    };
    let ctx = s.clone();
    let result =
        tokio::task::spawn_blocking(move || handle(&ctx.board, method, uri, h, body)).await;
    let res = match result {
        Ok(Ok(response)) => response,
        Ok(Err(e)) if status(&e) < 500 => fail(status(&e), &e.to_string()),
        _ => fail(500, "Internal service error"),
    };
    secure(res, &s.board.host)
}
async fn subscribe(
    State(s): State<Arc<Mounted>>,
    h: HeaderMap,
    uri: Uri,
    ws: WebSocketUpgrade,
) -> Response {
    let (secret, web) = credentials(&h);
    if !valid(&h, &s.board.host, web) || uri.query().is_some() {
        return fail(403, "Origin denied");
    }
    let mut updates = s.updates.clone();
    updates.borrow_and_update();
    let auth = || -> Result<_> {
        let db = store::db(&s.board.db)?;
        let a = store::access::identity(&db, secret, web)?;
        let cursor = store::live_cursor(&db, a.s("device"))?.context("Session revoked")?;
        Ok((a.s("device").to_owned(), cursor, a.i("expires")))
    };
    let Ok((id, cursor, expires)) = auth() else {
        return fail(401, "Sign-in required");
    };
    ws.max_message_size(128)
        .max_frame_size(128)
        .on_upgrade(move |sock| stream(sock, s, updates, id, cursor, expires))
}
async fn close(sock: &mut WebSocket, code: u16) {
    let _ = sock
        .send(Message::Close(Some(CloseFrame {
            code,
            reason: "".into(),
        })))
        .await;
}
async fn stream(
    mut sock: WebSocket,
    s: Arc<Mounted>,
    mut updates: watch::Receiver<()>,
    device: String,
    mut cursor: String,
    expires: i64,
) {
    if sock.send(Message::Text("ready".into())).await.is_err() {
        return;
    }
    let expiry = tokio::time::sleep(Duration::from_millis((expires - now()).max(0) as u64));
    tokio::pin!(expiry);
    loop {
        let revoked = tokio::select! {
            _=&mut expiry=>true,
            evt=sock.recv()=>match evt{
                Some(Ok(Message::Ping(_)|Message::Pong(_)))=>continue,
                Some(Ok(Message::Text(_)|Message::Binary(_)))=>return close(&mut sock,1008).await,
                _=>return
            },
            result=updates.changed()=>{
                if result.is_err(){return close(&mut sock,4011).await}
                let path=s.board.db.clone();
                let id=device.clone();
                match tokio::task::spawn_blocking(move||store::live_cursor(&store::db(&path)?,&id)).await{
                    Ok(Ok(Some(next)))=>{
                        if next!=cursor{
                            cursor=next;
                            if sock.send(Message::Text("change".into())).await.is_err(){return}
                        }
                        false
                    },
                    Ok(Ok(None))=>true,
                    _=>return close(&mut sock,4011).await,
                }
            }
        };
        if revoked {
            let _ = sock.send(Message::Text("revoked".into())).await;
            return close(&mut sock, 4001).await;
        }
    }
}

pub(crate) async fn serve(listener: Local, board: Board) -> Result<()> {
    let path = board.db.with_added_extension("changed");
    let (send, updates) = watch::channel(());
    let file = path.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if res.map_or(true, |e| e.paths.is_empty() || e.paths.contains(&file)) {
            let _ = send.send(());
        }
    })?;
    watcher.watch(
        path.parent().context("Missing data folder")?,
        RecursiveMode::NonRecursive,
    )?;
    let mounted = Arc::new(Mounted { board, updates });
    let router = Router::new()
        .route("/api/live", get(subscribe))
        .fallback(route)
        .layer(DefaultBodyLimit::max(IMPORT_BYTES))
        .with_state(mounted);
    axum::serve(TcpListener::from_std(listener)?, router).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    // Run the same HTTP and WebSocket contract used against Wrangler. The
    // bootstrap secret exists only in this test and is never enabled locally.
    #[test]
    #[ignore = "requires the Node development dependencies"]
    fn native_contract() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let path = tmp.path().join("store.sqlite");
        store::migrate(&mut store::db(&path)?)?;
        let secret = code(32);
        let (socket, host) = listener(0)?;
        let url = format!("http://{host}");
        let board = Board {
            db: path.clone(),
            host,
            live: None,
            owner: None,
            source: "shared",
            bootstrap: Some(secret.clone()),
            read_only: false,
        };
        let runtime = runtime()?;
        let server = runtime.spawn(serve(socket, board));
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let exit = Command::new("node")
            .current_dir(root)
            .arg("tests/native-contract.mjs")
            .env("CONTRACT_KEY", secret)
            .env("CONTRACT_URL", url)
            .status()?;
        server.abort();
        ensure!(exit.success(), "Native API contract failed");
        let db = store::db(&path)?;
        assert!(!store::exists(&db, "PRAGMA foreign_key_check", [])?);
        assert!(!store::exists(&db,"SELECT 1 FROM tickets WHERE rev!=(SELECT COUNT(*) FROM events WHERE ticket=tickets.id)",[])?);
        assert_eq!(
            store::one(&db, "PRAGMA integrity_check", [])?["integrity_check"],
            "ok"
        );
        Ok(())
    }
}
