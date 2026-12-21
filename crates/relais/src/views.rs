//! Browser windows belong to the current conversation. Credentials appear
//! only on a private display, never in the response to a model.
use crate::{
    client::{self, Client},
    commands,
    common::*,
    config::State,
    jobs, process, web,
};
use axum::{
    http::{HeaderMap, Method, Uri},
    response::{IntoResponse, Response},
    Router,
};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}
const STYLE: &str = r#"
:root{color-scheme:dark;--bg:#0f0f10;--card:#1f1f22;--fg:#f2f2f0;--accent:#ff8a65;--add:#59cc8b;--remove:#ff9082}
@media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f1f1ef;--card:#fff;--fg:#141414;--accent:#b43e1d;--add:#167342;--remove:#aa321d}}
body{max-width:1080px;padding:24px 16px;margin:auto;background:var(--bg);color:var(--fg);font:16px/1.5 "IBM Plex Sans",system-ui,sans-serif;overflow-wrap:anywhere}
b,.file{color:var(--accent)}h1{font-size:clamp(24px,4vw,36px);line-height:1.15;letter-spacing:-.03em}
dl,pre,code{background:var(--card);border-radius:16px;padding:20px;white-space:pre-wrap}
dl{display:grid;grid-template-columns:1fr 4fr;gap:12px}dt{font-weight:600}dd{margin:0}
pre{font:14px/1.5 "IBM Plex Mono",monospace}.added{color:var(--add)}.removed{color:var(--remove)}
main{margin:6vh auto;max-width:620px}code{display:block;user-select:all;font:17px/1.55 "IBM Plex Mono",monospace;margin:7px 0 24px}
@media(max-width:600px){dl{grid-template-columns:1fr}dd{margin-top:-6px}}
"#;
const CSP:&str="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none';frame-ancestors 'none'";
fn page(title: &str, body: &str) -> String {
    format!(
        r#"<!doctype html><html lang="{}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Claude Relais · {}</title><style>{STYLE}</style></head><body>{body}</body></html>"#,
        lang(),
        escape(title)
    )
}
pub(crate) fn sheet(
    c: &State,
    t: &V,
    diff: &str,
    branch: &str,
    delivery: &str,
    tree: &Path,
) -> Result<String> {
    let e = &t["evidence"];
    let hash = sha(e.s("sha"))?;
    let file = jobs::dir(c, t.s("id"))?.join(format!("review-{hash}.html"));
    let lines = diff
        .split('\n')
        .map(|s| {
            let class = if s.starts_with("diff --git ") {
                "file"
            } else if s.starts_with('+') && !s.starts_with("++") {
                "added"
            } else if s.starts_with('-') && !s.starts_with("--") {
                "removed"
            } else {
                ""
            };
            if class.is_empty() {
                escape(s)
            } else {
                format!(r#"<span class="{class}">{}</span>"#, escape(s))
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let fields = [
        ("Destination", format!("{delivery} · {branch}")),
        ("Commit", hash.to_string()),
        (
            l("Acceptance criteria", "Critères"),
            t.s("criteria").to_owned(),
        ),
        (l("Checks", "Contrôles"), e["gates"].strings().join("\n")),
        (
            l("Commands", "Commandes"),
            e["commands"].strings().join("\n"),
        ),
        (
            l("Already failing before", "Déjà en échec avant"),
            e["known"].strings().join("\n"),
        ),
        (l("Review", "Revue"), e.s("review").into()),
        (
            l("Assumptions", "Hypothèses"),
            e["assumptions"].strings().join("\n"),
        ),
        (
            l("Inspect files here", "Fichiers à examiner ici"),
            tree.display().to_string(),
        ),
    ]
    .into_iter()
    .filter(|(_, value)| !value.is_empty())
    .map(|(key, value)| format!("<dt>{key}</dt><dd>{}</dd>", escape(&value)))
    .collect::<String>();
    let title = escape(t.s("title"));
    let id = ticket_id(t.s("id"))?;
    let project = escape(t.s("project"));
    let hint=l("This is a read-only local copy. Check binary files and visual changes in the worktree. Give your decision in the conversation.","Copie locale en lecture seule. Vérifie les fichiers binaires et le rendu dans la copie de travail. Donne ta décision dans la conversation.");
    let end = l("End of diff", "Fin des modifications");
    let html=page(&id,&format!("<b>Claude Relais · {project} · {id}</b><h1>{title}</h1><p>{hint}</p><dl>{fields}</dl><pre>{lines}</pre><b>{end} · {}</b>",cut(hash,12)));
    atomic(&file, html)?;
    Ok(url::Url::from_file_path(file)
        .map_err(|_| anyhow!("Invalid review path"))?
        .to_string())
}
fn card(kind: &str, account: &str, code: &str, worker: &str, expires: i64) -> String {
    let (title, how) = if kind == "invite" {
        (l("Device invitation","Invitation d’un poste"),l("Enter the code at the hidden prompt during Relais setup on the new device.","Saisis le code à l’invite masquée pendant la configuration de Relais sur le nouveau poste."))
    } else {
        (
            l("Dashboard access", "Accès au tableau de bord"),
            l(
                "Open this address and paste the code on the dashboard sign-in page.",
                "Ouvre cette adresse et colle le code sur la page de connexion du tableau de bord.",
            ),
        )
    };
    let address = l("Address", "Adresse");
    let label = l(
        "One-time code · expires at",
        "Code à usage unique · expire à",
    );
    let hint = l(
        "This page opens once. Close it after copying the code.",
        "Cette page ne s’ouvre qu’une fois. Ferme-la après avoir copié le code.",
    );
    let time = chrono::DateTime::from_timestamp_millis(expires)
        .map(|d| {
            d.with_timezone(&chrono::Local)
                .format("%H:%M:%S")
                .to_string()
        })
        .unwrap_or_default();
    page(title,&format!("<main><b>Claude Relais · {}</b><h1>{title}</h1><p>{how}</p><strong>{address}</strong><code>{}</code><strong>{label} {time}</strong><code>{}</code><small>{hint}</small></main>",escape(account),escape(worker),escape(code)))
}
struct Invitation {
    host: String,
    path: String,
    body: String,
    spent: AtomicBool,
    close: tokio::sync::watch::Sender<bool>,
}
async fn show(
    axum::extract::State(data): axum::extract::State<Arc<Invitation>>,
    uri: Uri,
    method: Method,
    h: HeaderMap,
) -> Response {
    if method != Method::GET
        || uri.path() != data.path
        || uri.query().is_some()
        || uri.authority().is_some()
        || h.contains_key("origin")
        || !web::valid(&h, &data.host, false)
        || h.get("sec-fetch-site").is_some_and(|s| s != "none")
        || data.spent.swap(true, Ordering::AcqRel)
    {
        return web::fail(404, "Unavailable");
    }
    let _ = data.close.send(true);
    (
        [
            ("content-type", "text/html; charset=utf-8"),
            ("cache-control", "no-store"),
            ("content-security-policy", CSP),
            ("referrer-policy", "no-referrer"),
            ("x-frame-options", "DENY"),
            ("x-content-type-options", "nosniff"),
            ("connection", "close"),
        ],
        data.body.clone(),
    )
        .into_response()
}
#[derive(Default)]
pub(crate) struct Views {
    runtime: Option<tokio::runtime::Runtime>,
    local: String,
    pub live: Option<V>,
}
impl Views {
    pub fn new(live: Option<V>) -> Self {
        Self {
            live,
            ..Self::default()
        }
    }
    fn rt(&mut self) -> Result<&tokio::runtime::Runtime> {
        if self.runtime.is_none() {
            self.runtime = Some(web::runtime()?)
        }
        Ok(self.runtime.as_ref().unwrap())
    }
    fn private(&mut self, html: String, expires: i64) -> Result<bool> {
        let (listener, host) = web::listener(0)?;
        let path = format!("/{}", uid());
        let url = format!("http://{host}{path}");
        let (tx, mut rx) = tokio::sync::watch::channel(false);
        let data = Arc::new(Invitation {
            host,
            path,
            body: html,
            spent: AtomicBool::new(false),
            close: tx,
        });
        let app = Router::new().fallback(show).with_state(data.clone());
        let wait = Duration::from_millis((expires - now()).clamp(1000, 60000) as u64);
        self.rt()?.spawn(async move {
            if let Ok(listener) = tokio::net::TcpListener::from_std(listener) {
                let _ = axum::serve(listener, app)
                    .with_graceful_shutdown(async move {
                        let _ = tokio::time::timeout(wait, rx.changed()).await;
                    })
                    .await;
            }
        });
        if process::browser(&url) || data.spent.swap(true, Ordering::AcqRel) {
            return Ok(true);
        }
        let _ = data.close.send(true);
        Ok(false)
    }
    pub fn reveal(
        &mut self,
        c: &Client,
        kind: &str,
        account: &str,
        code: &str,
        expires: i64,
    ) -> Option<&'static str> {
        if self
            .private(card(kind, account, code, c.url(), expires), expires)
            .unwrap_or_default()
        {
            return Some("browser");
        }
        if io::stderr().is_terminal() && io::stdin().is_terminal() {
            eprintln!("\nClaude Relais · {account} · {}\n{code}\n", c.url());
            return Some("terminal");
        }
        None
    }
    pub fn dashboard(&mut self, c: &Client, filters: V) -> Result<V> {
        if c.local() && self.local.is_empty() {
            let (listener, host) = web::listener(0)?;
            self.local = format!("http://{host}");
            let board = web::Board {
                host,
                live: self.live.clone(),
                db: c.db(),
                owner: Some(c.device().to_owned()),
                source: "local",
                bootstrap: None,
                read_only: false,
            };
            self.rt()?.spawn(web::serve(listener, board));
        }
        let base = if c.local() { &self.local } else { c.url() };
        let url = client::query(&format!("{base}/"), &filters);
        let code = c.post("/api/auth/code", &json!({}))?;
        check!(
            code["code"].is_string(),
            409,
            "Dashboard sign-in unavailable"
        );
        let opened = process::browser(&commands::sign_in(&url, code.s("code")));
        if !opened && io::stderr().is_terminal() {
            eprintln!("\n{url} · {}\n", code.s("code"))
        }
        Ok(json!({"opened":opened,"dashboard":url,"local":c.local(),"hint":(!opened).then_some("No desktop browser. The one-time code is shown only in the interactive terminal.")}).compact())
    }
}
