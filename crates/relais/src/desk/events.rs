//! Wait on the local commit marker or the remote store's authenticated
//! event channel. Reconnect after transport errors, never ask while idle.
use super::{Event, Tx};
use crate::{client::Client, common::*, ipc};
use futures_util::StreamExt;
use std::{os::fd::AsRawFd, sync::Arc};
use tokio::{
    net::TcpStream,
    time::{sleep, timeout},
};
use tokio_tungstenite::{
    connect_async_tls_with_config,
    tungstenite::{
        client::IntoClientRequest, protocol::WebSocketConfig, Error as WsError, Message,
    },
    Connector, MaybeTlsStream,
};

/// Has the system ask the other end, once a minute, whether it is still there.
/// After a sleep of this machine, or once a router has forgotten the
/// connection, nothing else tells that no event comes any more.
fn keep_alive(stream: &MaybeTlsStream<TcpStream>) {
    #[cfg(target_os = "macos")]
    const IDLE: libc::c_int = libc::TCP_KEEPALIVE;
    #[cfg(not(target_os = "macos"))]
    const IDLE: libc::c_int = libc::TCP_KEEPIDLE;
    let socket = match stream {
        MaybeTlsStream::Plain(socket) => socket,
        MaybeTlsStream::Rustls(tls) => tls.get_ref().0,
        _ => return,
    };
    let options: [(libc::c_int, libc::c_int, libc::c_int); 4] = [
        (libc::SOL_SOCKET, libc::SO_KEEPALIVE, 1),
        (libc::IPPROTO_TCP, IDLE, 60),
        (libc::IPPROTO_TCP, libc::TCP_KEEPINTVL, 15),
        (libc::IPPROTO_TCP, libc::TCP_KEEPCNT, 4),
    ];
    for (level, name, value) in options {
        let size = std::mem::size_of_val(&value) as libc::socklen_t;
        // Refused, the connection works as it did without it.
        unsafe {
            libc::setsockopt(
                socket.as_raw_fd(),
                level,
                name,
                (&raw const value).cast(),
                size,
            );
        }
    }
}
fn tls() -> Result<Option<Connector>> {
    use rustls::pki_types::{pem::PemObject, CertificateDer};
    let Some(path) = env::var_os("RELAIS_CA_CERT") else {
        return Ok(None);
    };
    let mut store = rustls::RootCertStore::empty();
    store.add_parsable_certificates(rustls_native_certs::load_native_certs().certs);
    for cert in CertificateDer::pem_file_iter(path)? {
        store.add(cert?)?
    }
    let cfg = rustls::ClientConfig::builder_with_provider(crate::client::tls_provider())
        .with_safe_default_protocol_versions()?
        .with_root_certificates(store)
        .with_no_client_auth();
    Ok(Some(Connector::Rustls(Arc::new(cfg))))
}
async fn stream(url: &str, key: &str, tx: &Tx, retry: &mut u32) -> Result<bool> {
    let mut req = url.into_client_request()?;
    req.headers_mut()
        .insert("authorization", format!("Bearer {key}").parse()?);
    let options = WebSocketConfig::default()
        .max_message_size(Some(128))
        .max_frame_size(Some(256));
    let connection = connect_async_tls_with_config(req, Some(options), true, tls()?);
    let (mut socket, _) = match timeout(Duration::from_secs(8), connection).await? {
        Err(WsError::Http(r)) if matches!(r.status().as_u16(), 401 | 403) => return Ok(true),
        other => other?,
    };
    keep_alive(socket.get_ref());
    let mut ready = false;
    loop {
        let msg = if ready {
            socket.next().await
        } else {
            timeout(Duration::from_secs(8), socket.next()).await?
        };
        match msg.transpose()? {
            Some(Message::Text(s)) if s == "revoked" => return Ok(true),
            Some(Message::Text(s)) if s == "ready" || s == "change" => {
                *retry = 0;
                ready = true;
                if tx.send(Event::Refresh).is_err() {
                    return Ok(true);
                }
            }
            Some(Message::Close(frame)) => {
                return Ok(frame.is_some_and(|f| u16::from(f.code) == 4001))
            }
            None => return Ok(false),
            _ => {}
        }
    }
}
async fn remote(url: String, key: String, tx: Tx) {
    let mut retry = 0;
    loop {
        let revoked = stream(&url, &key, &tx, &mut retry).await.unwrap_or(false);
        if tx.send(Event::Offline(revoked)).is_err() || revoked {
            break;
        }
        sleep(Duration::from_millis(60000.min(500 << retry.min(7)))).await;
        retry = retry.saturating_add(1)
    }
}
pub(super) fn watch(
    c: &Client,
    tx: &Tx,
    rt: &tokio::runtime::Runtime,
) -> Result<Vec<notify::RecommendedWatcher>> {
    let mut watchers = vec![];
    if c.local() {
        let sender = tx.clone();
        watchers.push(ipc::listen(
            &c.db().with_added_extension("changed"),
            move || {
                let _ = sender.send(Event::Refresh);
            },
        )?);
    } else {
        let mut url = url::Url::parse(c.url())?.join("/api/live")?;
        url.set_scheme(if url.scheme() == "https" { "wss" } else { "ws" })
            .map_err(|_| anyhow!("Invalid server URL"))?;
        rt.spawn(remote(url.to_string(), c.token().to_owned(), tx.clone()));
    }
    let sender = tx.clone();
    watchers.push(ipc::listen(&c.home.join("capacity.changed"), move || {
        let _ = sender.send(Event::Refresh);
    })?);
    let sender = tx.clone();
    watchers.push(ipc::listen(&c.root.join("agents.changed"), move || {
        let _ = sender.send(Event::Paint);
    })?);
    let sender = tx.clone();
    watchers.push(ipc::listen(&c.profile_path(), move || {
        let _ = sender.send(Event::Profile);
    })?);
    Ok(watchers)
}
