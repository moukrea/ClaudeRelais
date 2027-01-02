//! One application client for local SQLite and authenticated Workers.
//! Never forward credentials through a redirect. Pin a profile for the
//! entire lifetime of a job even if a different terminal changes the default.
use crate::{
    common::*,
    config::{self, State},
    store,
};
use reqwest::blocking::Client as Http;

#[derive(Clone)]
pub(crate) struct Client {
    pub state: State,
    pub profile: V,
    http: Option<Http>,
}
impl std::ops::Deref for Client {
    type Target = State;
    fn deref(&self) -> &Self::Target {
        &self.state
    }
}
pub(crate) fn tls_provider() -> std::sync::Arc<rustls::crypto::CryptoProvider> {
    use rustls::crypto::{aws_lc_rs, CryptoProvider};
    if CryptoProvider::get_default().is_none() {
        let _ = aws_lc_rs::default_provider().install_default();
    }
    CryptoProvider::get_default()
        .expect("installed TLS provider")
        .clone()
}
pub(crate) fn transport() -> Result<Http> {
    // Use the same provider for authenticated HTTP and the event channel.
    tls_provider();
    let mut builder = Http::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("ClaudeRelais/", env!("CARGO_PKG_VERSION")));
    if let Some(path) = env::var_os("RELAIS_CA_CERT") {
        for cert in reqwest::Certificate::from_pem_bundle(&fs::read(path)?)? {
            builder = builder.add_root_certificate(cert);
        }
    }
    Ok(builder.build()?)
}
/// A request whose connection never opened has sent nothing: it is tried once
/// more. The first name lookup after a machine sat idle can be lost, and a
/// resolver that gives up after five seconds fails where a second try answers
/// at once.
fn twice<T>(mut attempt: impl FnMut() -> reqwest::Result<T>) -> reqwest::Result<T> {
    match attempt() {
        Err(e) if e.is_connect() => attempt(),
        other => other,
    }
}
pub(crate) fn remote(
    http: &Http,
    url: &str,
    token: Option<&str>,
    body: Option<&V>,
    timeout: u64,
) -> Result<V> {
    let res = twice(|| {
        let mut req = if let Some(b) = body {
            http.post(url).json(b)
        } else {
            http.get(url)
        };
        if let Some(secret) = token {
            req = req.bearer_auth(secret)
        }
        req.timeout(Duration::from_millis(timeout)).send()
    })
    .map_err(|e| e.without_url())?;
    let status = res.status();
    let data: V = res.json().map_err(|_| {
        fault(
            status.as_u16(),
            format!("{}{})", tr("Unexpected server response ("), status.as_u16()),
        )
    })?;
    if !status.is_success() {
        return Err(fault(
            status.as_u16(),
            data["error"].as_str().unwrap_or("HTTP error"),
        ));
    }
    Ok(data)
}
pub(crate) fn query(path: &str, values: &V) -> String {
    let mut serializer = url::form_urlencoded::Serializer::new(String::new());
    if let Some(map) = values.as_object() {
        for (k, v) in map {
            let items = if v.is_array() {
                v.list()
            } else {
                std::slice::from_ref(v)
            };
            for val in items {
                if val.is_null() || val == "" {
                    continue;
                }
                if let Some(text) = val.as_str() {
                    serializer.append_pair(k, text);
                } else {
                    serializer.append_pair(k, &val.to_string());
                }
            }
        }
    }
    let params = serializer.finish();
    if params.is_empty() {
        path.into()
    } else {
        format!("{path}?{params}")
    }
}
impl Client {
    pub fn here() -> Result<Self> {
        Self::connect(State::here()?, None)
    }
    pub fn connect(state: State, initial: Option<&str>) -> Result<Self> {
        state.protect()?;
        let (profile, http) = if state.name == "local" {
            (store::local_profile(&state, initial)?, None)
        } else {
            let mut p = read_settings(state.profile_path(), V::Null)?;
            check!(!p.s("url").is_empty(), 401, "Run login for this profile");
            p["url"] = json!(config::origin(p.s("url"))?);
            (p, Some(transport()?))
        };
        check!(
            re!("^[0-9a-f]{64}$").is_match(profile.s("token")) && !profile.s("device").is_empty(),
            401,
            "Sign-in required"
        );
        Ok(Self {
            state,
            profile,
            http,
        })
    }
    pub fn local(&self) -> bool {
        self.http.is_none()
    }
    pub fn device(&self) -> &str {
        self.profile.s("device")
    }
    pub fn url(&self) -> &str {
        self.profile.s("url")
    }
    pub fn token(&self) -> &str {
        self.profile.s("token")
    }
    pub fn bounded(&self, path: &str, body: Option<&V>, timeout: u64) -> Result<V> {
        check!(path.starts_with("/api/"));
        if let Some(http) = &self.http {
            remote(
                http,
                &format!("{}{path}", self.url()),
                Some(self.token()),
                body,
                timeout,
            )
        } else {
            Ok(store::serve(
                &self.db(),
                &store::Request {
                    path,
                    body,
                    token: self.token(),
                    web: false,
                    source: "shared",
                    live: None,
                    owner: None,
                    bootstrap: None,
                    read_only: false,
                },
            )?
            .data)
        }
    }
    pub fn fetch(&self, path: &str) -> Result<V> {
        self.bounded(path, None, 20000)
    }
    pub fn post(&self, path: &str, b: &V) -> Result<V> {
        self.bounded(path, Some(b), 20000)
    }
    pub fn me(&self) -> Result<V> {
        self.fetch("/api/me")
    }
    pub fn get(&self, id: &str) -> Result<V> {
        self.fetch(&format!("/api/tickets/{}", ticket_id(id)?))
    }
    pub fn ticket(&self, id: &str) -> Result<V> {
        Ok(self.get(id)?["ticket"].take())
    }
    pub fn create(&self, b: V) -> Result<V> {
        Ok(self.post("/api/tickets", &b)?["ticket"].take())
    }
    pub fn list(&self, params: V) -> Result<V> {
        self.fetch(&query("/api/tickets", &params))
    }
    /// Stores a file as attachment `n` of the next question of a ticket.
    pub fn attach(&self, id: &str, n: usize, path: &Path, sound: bool) -> Result<V> {
        self.upload(id, "media", Some(n), path, sound)
    }
    /// Stores a file for the next answer, correction or note of this account.
    pub fn join(&self, id: &str, path: &Path, sound: bool) -> Result<V> {
        self.upload(id, "files", None, path, sound)
    }
    /// Only an image or a sound of at most 1 MB is taken.
    fn upload(&self, id: &str, to: &str, n: Option<usize>, path: &Path, sound: bool) -> Result<V> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let size = fs::metadata(path)
            .map_err(|_| fault(400, "The attachment cannot be read."))?
            .len();
        check!(
            size > 0 && size <= MEDIA_BYTES as u64,
            400,
            "An attachment holds at most 1 MB."
        );
        let bytes = fs::read(path).map_err(|_| fault(400, "The attachment cannot be read."))?;
        let kind = sniff(&bytes).unwrap_or_default();
        check!(
            kind.starts_with(if sound { "audio/" } else { "image/" }),
            415,
            if sound {
                "A sound is an MP3, OGG or WAV file."
            } else {
                "An image is a PNG, JPEG, WebP or GIF file."
            }
        );
        let name = path
            .file_name()
            .map(|s| s.to_string_lossy().replace(['"', '\\'], "_"))
            .unwrap_or_default();
        self.post(
            &format!("/api/tickets/{}/{to}", ticket_id(id)?),
            &json!({"n":n,"name":cut(name.trim(),120),"data":STANDARD.encode(bytes)}).compact(),
        )
    }
    /// Writes the attachments of a pending question to files and returns them.
    pub fn media_files(&self, t: &V, dir: &Path) -> Result<Vec<PathBuf>> {
        let shown = t["point"]["media"].list();
        shown
            .iter()
            .map(|m| self.save(t.s("id"), "media", m, dir))
            .collect()
    }
    /// Writes one attachment of a ticket to a folder.
    pub fn save(&self, id: &str, from: &str, m: &V, dir: &Path) -> Result<PathBuf> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let (id, n) = (ticket_id(id)?, m.i("n"));
        // The name comes from another device: keep its last component only.
        let name = Path::new(m.s("name"))
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "attachment".into());
        let file = dir.join(format!("{n}-{name}"));
        let found = self.fetch(&format!("/api/tickets/{id}/{from}/{n}?json=1"))?;
        atomic(&file, STANDARD.decode(found.s("data"))?)?;
        Ok(file)
    }
    /// Puts what people joined to a thread on this device, and names each file
    /// in the entry that shows it. Gives what goes with the last answer.
    pub fn with_files(&self, details: &mut V, dir: &Path) -> Result<String> {
        let id = details["ticket"].s("id").to_owned();
        let files = details["files"].list().to_vec();
        for m in &files {
            let file = self.save(&id, "files", m, dir)?;
            let line = format!(
                "\nAttached {} · {}",
                if m.s("type").starts_with("audio/") {
                    "sound"
                } else {
                    "image"
                },
                file.display()
            );
            if let Some(events) = details["events"].as_array_mut() {
                if let Some(e) = events.iter_mut().find(|e| e["rev"] == m["rev"]) {
                    e["detail"] = json!(format!("{}{line}", e.s("detail")))
                }
            }
        }
        Ok(details["events"]
            .list()
            .iter()
            .filter(|e| matches!(e.s("action"), "answer" | "correct"))
            .max_by_key(|e| e.i("rev"))
            .map(|e| e.s("detail").to_owned())
            .unwrap_or_default())
    }
    pub fn admin(&self, action: &str, params: V) -> Result<V> {
        self.post("/api/admin", &params.with(json!({"action":action})))
    }
    pub fn change(&self, t: &V, action: &str, b: V) -> Result<V> {
        let id = ticket_id(t.s("id"))?;
        let path = format!("/api/tickets/{id}/{action}");
        let mut result = self.post(&path, &b.with(json!({"rev":t["rev"]})))?;
        let changed = result["ticket"].take();
        Ok(self.changed(&changed, action).unwrap_or(changed))
    }
    /// What this device does once it has changed a ticket, which comes back if that
    /// has changed it again.
    pub fn changed(&self, t: &V, action: &str) -> Option<V> {
        let _ = crate::alerts::on_change(self, t, action);
        if envvar("RELAIS_MANAGED") == "1"
            && t.has("workspacePlan")
            && t["state"] == "delivered"
            && matches!(action, "land" | "merged")
        {
            crate::continuation::advance(self, t);
        }
        crate::elsewhere::on_change(self, t, action)
    }
}
pub(crate) fn login(
    url: &str,
    key: &str,
    account: Option<&str>,
    label: Option<&str>,
    expected: &V,
) -> Result<V> {
    let origin = config::origin(url)?;
    let label = match label {
        Some(given) => validate(given, 64, 1)?.to_owned(),
        None => config::label()?,
    };
    let op = if account.is_some() {
        "bootstrap"
    } else {
        "enroll"
    };
    let mut body = json!({"account":account,"code":validate(key,256,1)?,"label":label}).compact();
    if expected.is_object() {
        body["expected"] = json!({"account":expected["account"],"instance":expected["instance"]})
    }
    let mut result = remote(
        &transport()?,
        &format!("{origin}/api/auth/{op}"),
        None,
        Some(&body),
        20000,
    )?;
    check!(
        result["account"].is_string()
            && re!("^[a-f0-9]{32}$").is_match(result.s("instance"))
            && (!expected.is_object()
                || (result["account"] == expected["account"]
                    && result["instance"] == expected["instance"])),
        409,
        "Unexpected profile identity. Check the Worker version and account."
    );
    result["url"] = json!(origin);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    /// Answers one request, with a reply or by hanging up.
    fn server(reply: bool) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 2048];
            if reply && stream.read(&mut request).unwrap_or(0) > 0 {
                let _ = stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\n{}");
            }
        });
        url
    }

    #[test]
    fn a_connection_that_never_opened_is_tried_once_more() -> Result<()> {
        let http = transport()?;
        // Nothing listens any more on a port that was just released.
        let closed = {
            let listener = TcpListener::bind("127.0.0.1:0")?;
            format!("http://{}/", listener.local_addr()?)
        };
        let open = server(true);
        let mut tries = 0;
        let answer = twice(|| {
            tries += 1;
            http.get(if tries == 1 { &closed } else { &open }).send()
        });
        assert_eq!((answer.is_ok(), tries), (true, 2));
        // Nothing is tried a third time.
        tries = 0;
        let refused = twice(|| {
            tries += 1;
            http.get(&closed).send()
        });
        assert_eq!((refused.is_err(), tries), (true, 2));
        // A server that took the request and hung up may have acted on it.
        let hung = server(false);
        tries = 0;
        let cut = twice(|| {
            tries += 1;
            http.get(&hung).send()
        });
        assert_eq!((cut.is_err(), tries), (true, 1));
        Ok(())
    }
}
