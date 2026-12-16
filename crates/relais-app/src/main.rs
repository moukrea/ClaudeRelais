//! Claude Relais in its own window: the dashboard of the active profile, a
//! local SQLite store or a team server, in a frame the app draws itself like
//! Claude Bascule and Claude Passerelle. The window knows nothing by itself.
//! It asks the command line installed next to it.
use gtk::prelude::*;
use gtk::{gdk, gdk_pixbuf, gio, glib};
use javascriptcore::ValueExt;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::io::{BufRead, BufReader, Read};
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::rc::Rc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use webkit2gtk::{
    HitTestResultExt, NavigationPolicyDecision, NavigationPolicyDecisionExt, PolicyDecisionExt,
    PolicyDecisionType, SecurityManagerExt, URIRequestExt, URISchemeRequestExt,
    UserContentInjectedFrames, UserContentManager, UserContentManagerExt, UserScript,
    UserScriptInjectionTime, UserStyleLevel, UserStyleSheet, WebContext, WebContextExt, WebView,
    WebViewExt, WebsiteDataManager,
};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const NAME: &str = "claude-relais";
const ICON: &[u8] = include_bytes!("../../../assets/icon-256.png");
const ICON_SVG: &[u8] = include_bytes!("../../../assets/icon.svg");
/// Kept from one launch to the next so the dashboard finds its own settings
/// again, which the browser stores per address.
const PORT: &str = "8789";
/// The window frame, the update button and the About block, added to every
/// page the window shows. The script runs in a world the page cannot reach.
const SHELL: &str = include_str!("../ui/shell.js");
const SHELL_STYLE: &str = include_str!("../ui/shell.css");
const WORLD: &str = "relais";
const BRIDGE: &str = "relaisApp";
/// The app's own page: opening, a failure, the choice of a profile.
const SCHEME: &str = "relais-app";
const STANDBY: &str = "relais-app://shell/standby.html";
const THEMES: [&str; 3] = ["system", "light", "dark"];
const LANGUAGES: [&str; 3] = ["system", "en", "fr"];
const ACCENTS: [&str; 8] = [
    "coral", "amber", "rose", "violet", "blue", "teal", "emerald", "graphite",
];

/// The files of the app's own page. Its look comes from the dashboard build.
fn asset(path: &str) -> Option<(&'static str, &'static [u8])> {
    macro_rules! web {
        ($file:literal) => {
            include_bytes!(concat!("../../../build/web/", $file)).as_slice()
        };
    }
    Some(match path {
        "/standby.html" => ("text/html", include_bytes!("../ui/standby.html").as_slice()),
        "/style.css" => ("text/css", web!("style.css")),
        "/controls.css" => ("text/css", web!("controls.css")),
        "/controls.js" => ("text/javascript", web!("controls.js")),
        "/squircle.svg" => ("image/svg+xml", web!("squircle.svg")),
        "/logo.svg" => ("image/svg+xml", web!("logo.svg")),
        "/fonts/sans-400.woff2" => ("font/woff2", web!("fonts/sans-400.woff2")),
        "/fonts/sans-500.woff2" => ("font/woff2", web!("fonts/sans-500.woff2")),
        "/fonts/sans-600.woff2" => ("font/woff2", web!("fonts/sans-600.woff2")),
        "/fonts/sans-700.woff2" => ("font/woff2", web!("fonts/sans-700.woff2")),
        "/fonts/mono-400.woff2" => ("font/woff2", web!("fonts/mono-400.woff2")),
        "/fonts/mono-500.woff2" => ("font/woff2", web!("fonts/mono-500.woff2")),
        _ => return None,
    })
}

fn french() -> bool {
    let pick = |key: &str| std::env::var(key).ok().filter(|v| !v.is_empty());
    match pick("RELAIS_LANG").as_deref() {
        Some("fr") => return true,
        Some("en") => return false,
        _ => {}
    }
    pick("LC_ALL")
        .or_else(|| pick("LC_MESSAGES"))
        .or_else(|| pick("LANG"))
        .is_some_and(|v| v.to_lowercase().starts_with("fr"))
}
fn t(en: &'static str, fr: &'static str) -> &'static str {
    if french() {
        fr
    } else {
        en
    }
}
fn home() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap_or_default())
}
fn folder(variable: &str, fallback: &str) -> PathBuf {
    std::env::var_os(variable)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home().join(fallback))
}
/// Settings, web storage and the last update log.
fn data() -> PathBuf {
    folder("XDG_DATA_HOME", ".local/share").join("claude-relais/app")
}
/// The link the installer keeps in the bin folder. The running image is the
/// build behind it, which an update leaves in place.
fn installed() -> PathBuf {
    let launched = std::env::args_os().next().map(PathBuf::from);
    if let Some(path) = launched.filter(|p| p.is_absolute() && p.exists()) {
        return path;
    }
    let image = std::env::current_exe().and_then(|p| p.canonicalize());
    let image = image.unwrap_or_else(|_| PathBuf::from("claude-relais-app"));
    let store = image.parent().and_then(|p| p.parent());
    match store.filter(|p| p.file_name().is_some_and(|n| n == ".claude-relais")) {
        Some(store) => store.with_file_name("claude-relais-app"),
        None => image,
    }
}
fn cli() -> Command {
    let beside = std::env::current_exe()
        .and_then(|p| p.canonicalize())
        .ok()
        .and_then(|p| Some(p.parent()?.join(NAME)))
        .filter(|p| p.exists());
    let mut command = Command::new(
        std::env::var_os("RELAIS_CLI")
            .map(PathBuf::from)
            .or(beside)
            .unwrap_or_else(|| PathBuf::from(NAME)),
    );
    command.stdin(Stdio::null());
    command
}
/// What the command line said when it failed, without its own prefix.
fn reason(text: &str) -> String {
    let line = text.lines().rev().find(|l| !l.trim().is_empty());
    let line = line.unwrap_or_default().trim();
    line.strip_prefix("Relais · ").unwrap_or(line).to_owned()
}
fn ask(args: &[&str]) -> Result<Value, String> {
    let out = cli().args(args).output().map_err(|e| {
        format!(
            "{} · {e}",
            t(
                "claude-relais did not start",
                "claude-relais n'a pas démarré"
            )
        )
    })?;
    if !out.status.success() {
        return Err(reason(&String::from_utf8_lossy(&out.stderr)));
    }
    serde_json::from_slice(&out.stdout).map_err(|_| reason(&String::from_utf8_lossy(&out.stdout)))
}
/// `scheme://host[:port]`, the part every page of one dashboard shares.
fn origin(url: &str) -> &str {
    let end = url
        .match_indices('/')
        .nth(2)
        .map_or(url.len(), |(index, _)| index);
    &url[..end]
}
fn logo(size: i32) -> Option<gdk_pixbuf::Pixbuf> {
    let loader = gdk_pixbuf::PixbufLoader::new();
    loader.write(ICON).ok()?;
    loader.close().ok()?;
    loader
        .pixbuf()?
        .scale_simple(size, size, gdk_pixbuf::InterpType::Bilinear)
}

/// The dashboard's own choices, which the app's pages follow.
fn choices(raw: &Value) -> Value {
    let pick = |key: &str, allowed: &[&str]| {
        let value = raw[key].as_str().filter(|v| allowed.contains(v));
        value.unwrap_or(allowed[0]).to_owned()
    };
    json!({
        "theme": pick("theme", &THEMES),
        "accent": pick("accent", &ACCENTS),
        "lang": pick("lang", &LANGUAGES),
    })
}
fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |d| d.as_millis() as u64)
}

#[derive(Default)]
struct State {
    /// The profile picked in the window. None follows the command line.
    profile: Option<String>,
    hourly: bool,
    prefs: Value,
    server: Option<Child>,
    /// The dashboard address, without any sign-in code.
    base: String,
    signed: Option<Instant>,
    /// Bumped by each connection so a slow answer for an older one is dropped.
    round: u64,
    /// What the app's own page shows: opening, error or profiles.
    screen: &'static str,
    reason: String,
    /// The profile the dashboard belongs to, and where it lives.
    active: String,
    local: bool,
    place: String,
    /// Name, address and whether the command line uses it by default.
    profiles: Vec<(String, String, bool)>,
    /// The last answer of `claude-relais update --json`, and when it came.
    update: Value,
    checks: u64,
    installing: bool,
    failed: String,
    maximized: bool,
    square: bool,
}
struct App {
    demo: bool,
    window: gtk::ApplicationWindow,
    web: WebView,
    state: RefCell<State>,
}

impl App {
    fn open(application: &gtk::Application, demo: bool) {
        let window = gtk::ApplicationWindow::builder()
            .application(application)
            .title("Claude Relais")
            .default_width(1180)
            .default_height(760)
            .build();
        window.set_size_request(560, 460);
        window.set_icon(logo(256).as_ref());
        // No system frame: the page draws the window, rounded corners included.
        window.set_decorated(false);
        window.set_app_paintable(true);
        let screen = gdk::Screen::default();
        let composited = screen.as_ref().is_some_and(|s| s.is_composited());
        if let Some(visual) = screen.and_then(|s| s.rgba_visual()) {
            window.set_visual(Some(&visual));
        }

        let manager = if demo {
            WebsiteDataManager::new_ephemeral()
        } else {
            let cache = folder("XDG_CACHE_HOME", ".cache").join("claude-relais/app");
            WebsiteDataManager::builder()
                .base_data_directory(data().join("web").to_string_lossy())
                .base_cache_directory(cache.to_string_lossy())
                .build()
        };
        let context = WebContext::builder().website_data_manager(&manager).build();
        if french() {
            context.set_preferred_languages(&["fr-FR", "fr", "en"]);
        }
        context.register_uri_scheme(SCHEME, |request| {
            let path = request.path().unwrap_or_default();
            match asset(&path) {
                Some((kind, bytes)) => {
                    let stream =
                        gio::MemoryInputStream::from_bytes(&glib::Bytes::from_static(bytes));
                    request.finish(&stream, bytes.len() as i64, Some(kind));
                }
                None => request.finish_error(&mut glib::Error::new(
                    gio::IOErrorEnum::NotFound,
                    "No such page",
                )),
            }
        });
        if let Some(security) = context.security_manager() {
            security.register_uri_scheme_as_secure(SCHEME);
            security.register_uri_scheme_as_cors_enabled(SCHEME);
        }
        let content = UserContentManager::new();
        content.register_script_message_handler_in_world(BRIDGE, WORLD);
        content.add_script(&UserScript::for_world(
            SHELL,
            UserContentInjectedFrames::TopFrame,
            UserScriptInjectionTime::Start,
            WORLD,
            &[],
            &[],
        ));
        content.add_style_sheet(&UserStyleSheet::new(
            SHELL_STYLE,
            UserContentInjectedFrames::TopFrame,
            UserStyleLevel::Author,
            &[],
            &[],
        ));
        let web = WebView::builder()
            .web_context(&context)
            .user_content_manager(&content)
            .build();
        web.set_background_color(&gdk::RGBA::new(0.0, 0.0, 0.0, 0.0));
        window.add(&web);

        let saved: Value = std::fs::read(data().join("settings.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let app = Rc::new(App {
            demo,
            window,
            web,
            state: RefCell::new(State {
                profile: saved["profile"].as_str().map(str::to_owned),
                hourly: saved["hourly"].as_bool().unwrap_or(true),
                prefs: choices(&saved["prefs"]),
                screen: "opening",
                square: !composited,
                ..State::default()
            }),
        });

        let this = app.clone();
        content.connect_script_message_received(Some(BRIDGE), move |_, message| {
            if let Some(text) = message.js_value().map(|value| value.to_str()) {
                this.message(&text);
            }
        });
        let this = app.clone();
        app.web.connect_load_failed(move |_, _, uri, error| {
            let own = !this.state.borrow().base.is_empty()
                && origin(uri) == origin(&this.state.borrow().base);
            if !own
                || error.is::<webkit2gtk::PolicyError>()
                || error.matches(webkit2gtk::NetworkError::Cancelled)
            {
                return false;
            }
            this.fail(&format!(
                "{} {}",
                t(
                    "The dashboard did not answer.",
                    "Le tableau n'a pas répondu."
                ),
                error.message()
            ));
            true
        });
        let this = app.clone();
        app.web.connect_decide_policy(move |_, decision, kind| {
            if !matches!(
                kind,
                PolicyDecisionType::NavigationAction | PolicyDecisionType::NewWindowAction
            ) {
                return false;
            }
            let Some(navigation) = decision.downcast_ref::<NavigationPolicyDecision>() else {
                return false;
            };
            let uri = navigation
                .navigation_action()
                .and_then(|action| action.request())
                .and_then(|request| request.uri())
                .map(|uri| uri.to_string())
                .unwrap_or_default();
            let inside = uri.starts_with("about:")
                || uri.starts_with(STANDBY)
                || origin(&uri) == origin(&this.state.borrow().base);
            if inside && kind == PolicyDecisionType::NavigationAction {
                return false;
            }
            // Anything else belongs in the person's browser, not in this window.
            if uri.starts_with("https://") || uri.starts_with("http://") {
                let _ = gio::AppInfo::launch_default_for_uri(&uri, gio::AppLaunchContext::NONE);
            }
            decision.ignore();
            true
        });
        // A browser's menu (back, reload) has no place here, except to copy or paste.
        app.web.connect_context_menu(|_, _, _, hit| {
            !(hit.context_is_editable() || hit.context_is_selection())
        });
        let this = app.clone();
        app.window.connect_window_state_event(move |_, event| {
            let now = event.new_window_state();
            let full = gdk::WindowState::MAXIMIZED | gdk::WindowState::FULLSCREEN;
            {
                let mut state = this.state.borrow_mut();
                state.maximized = now.intersects(full);
                state.square = !composited || now.intersects(full | gdk::WindowState::TILED);
            }
            this.push();
            glib::Propagation::Proceed
        });
        let this = app.clone();
        app.window.connect_is_active_notify(move |_| this.push());
        let this = app.clone();
        app.window.connect_destroy(move |_| this.stop());

        app.window.show_all();
        app.connect();
        if !demo {
            app.list();
            app.look(false);
            let this = app.clone();
            glib::timeout_add_seconds_local(3600, move || {
                this.look(false);
                glib::ControlFlow::Continue
            });
        }
    }

    fn save(&self) {
        if self.demo {
            return;
        }
        let state = self.state.borrow();
        let _ = std::fs::create_dir_all(data());
        let _ = std::fs::write(
            data().join("settings.json"),
            json!({"profile":state.profile,"hourly":state.hourly,"prefs":state.prefs}).to_string(),
        );
    }
    fn stop(&self) {
        if let Some(mut server) = self.state.borrow_mut().server.take() {
            let _ = server.kill();
            let _ = server.wait();
        }
    }
    fn selection(&self) -> Vec<String> {
        match &self.state.borrow().profile {
            Some(name) if !self.demo => vec!["--profile".into(), name.clone()],
            _ => vec![],
        }
    }
    /// True while the window shows the app's own page.
    fn own(&self) -> bool {
        self.web.uri().is_some_and(|uri| uri.starts_with(STANDBY))
    }

    /// Tell the page what the app knows. The app's own page also gets the
    /// profiles of this device, which a dashboard has no reason to see.
    fn push(&self) {
        let state = self.state.borrow();
        let mut known = json!({
            "version": VERSION,
            "demo": self.demo,
            "update": state.update,
            "checks": state.checks,
            "hourly": state.hourly,
            "maximized": state.maximized,
            "square": state.square,
            "focused": self.window.is_active(),
            "installing": state.installing,
            "failed": state.failed,
            "profile": state.active,
            "local": state.local,
            "where": state.place,
            "switchable": !self.demo && state.profiles.len() > 1,
        });
        if self.own() {
            let chosen = state.profile.as_deref();
            let profiles: Vec<Value> = state
                .profiles
                .iter()
                .map(|(name, url, active)| {
                    let local = !url.contains("://");
                    json!({
                        "name": name,
                        "local": local,
                        "where": if local { "" } else { origin(url).split("//").last().unwrap_or_default() },
                        "current": chosen.map_or(*active, |picked| picked == name),
                    })
                })
                .collect();
            known["screen"] = json!(state.screen);
            known["reason"] = json!(state.reason);
            known["back"] = json!(!state.base.is_empty());
            known["prefs"] = state.prefs.clone();
            known["profiles"] = json!(profiles);
        }
        self.web.run_javascript_in_world(
            &format!("window.relaisHost && window.relaisHost({known})"),
            WORLD,
            gio::Cancellable::NONE,
            |_| {},
        );
    }
    /// Show one of the app's own screens.
    fn show(&self, screen: &'static str) {
        self.state.borrow_mut().screen = screen;
        if self.own() {
            return self.push();
        }
        let prefs = self.state.borrow().prefs.clone();
        let chosen = |key: &str| prefs[key].as_str().unwrap_or_default().to_owned();
        self.web.load_uri(&format!(
            "{STANDBY}#theme={}&accent={}&lang={}",
            chosen("theme"),
            chosen("accent"),
            chosen("lang")
        ));
    }
    fn fail(&self, reason: &str) {
        self.state.borrow_mut().reason = reason.to_owned();
        self.show("error");
    }
    fn pointer(&self) -> Option<(i32, i32)> {
        let pointer = self.window.display().default_seat()?.pointer()?;
        let (_, x, y) = pointer.position();
        Some((x, y))
    }

    /// What the script in the page asks for. Its world is closed to the page,
    /// and the address is checked again for anything beyond the window itself.
    fn message(self: &Rc<Self>, text: &str) {
        if std::env::var_os("RELAIS_APP_TRACE").is_some() {
            eprintln!("page · {}", text.chars().take(60).collect::<String>());
        }
        let edge = |side: &str| {
            Some(match side {
                "North" => gdk::WindowEdge::North,
                "South" => gdk::WindowEdge::South,
                "East" => gdk::WindowEdge::East,
                "West" => gdk::WindowEdge::West,
                "NorthWest" => gdk::WindowEdge::NorthWest,
                "NorthEast" => gdk::WindowEdge::NorthEast,
                "SouthWest" => gdk::WindowEdge::SouthWest,
                "SouthEast" => gdk::WindowEdge::SouthEast,
                _ => return None,
            })
        };
        match text {
            "ready" => return self.push(),
            "min" => return self.window.iconify(),
            "close" => return self.window.close(),
            "max" if self.window.is_maximized() => return self.window.unmaximize(),
            "max" => return self.window.maximize(),
            "drag" => {
                if let Some((x, y)) = self.pointer() {
                    self.window.begin_move_drag(1, x, y, 0);
                }
                return;
            }
            _ => {}
        }
        if let Some(side) = text.strip_prefix("resize:").and_then(edge) {
            if let Some((x, y)) = self.pointer() {
                self.window.begin_resize_drag(side, 1, x, y, 0);
            }
            return;
        }
        let own = self.own();
        let uri = self
            .web
            .uri()
            .map(|uri| uri.to_string())
            .unwrap_or_default();
        let base = self.state.borrow().base.clone();
        if !own && (base.is_empty() || origin(&uri) != origin(&base)) {
            return;
        }
        match text {
            "check" => self.look(true),
            "install" => self.install(),
            "profiles" => self.choose(),
            "browser" => self.sign_in(true),
            "sign-in" if !own => self.sign_in(false),
            "retry" if own => self.connect(),
            "back" if own && !base.is_empty() => self.web.load_uri(&base),
            "hourly:1" | "hourly:0" => {
                self.state.borrow_mut().hourly = text.ends_with('1');
                self.save();
                self.push();
            }
            _ => {
                if let Some(name) = text.strip_prefix("profile:").filter(|_| own) {
                    let known = |profile: &(String, String, bool)| profile.0 == name;
                    if self.state.borrow().profiles.iter().any(known) {
                        self.state.borrow_mut().profile = Some(name.to_owned());
                        self.save();
                        self.connect();
                    }
                } else if let Some(raw) = text.strip_prefix("prefs:") {
                    if let Ok(reported) = serde_json::from_str::<Value>(raw) {
                        self.state.borrow_mut().prefs = choices(&reported);
                        self.save();
                    }
                }
            }
        }
    }

    /// Start over: a local profile gets a fresh loopback server, a team
    /// profile a fresh sign-in code from its server.
    fn connect(self: &Rc<Self>) {
        self.stop();
        let round = {
            let mut state = self.state.borrow_mut();
            state.round += 1;
            state.base.clear();
            state.round
        };
        self.show("opening");
        self.start(round, PORT);
    }
    fn start(self: &Rc<Self>, round: u64, port: &'static str) {
        let mut command = cli();
        command
            .args(if self.demo {
                vec!["demo"]
            } else {
                vec!["dashboard", "--global"]
            })
            .args(["--port", port, "--json"])
            .args(self.selection())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        // The loopback server must not outlive the window. The signal follows
        // the thread that starts the child, so this stays on the main thread.
        unsafe {
            command.pre_exec(|| {
                libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM);
                Ok(())
            });
        }
        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(e) => {
                return self.fail(&format!(
                    "{} {e}",
                    t(
                        "claude-relais did not start.",
                        "claude-relais n'a pas démarré."
                    )
                ))
            }
        };
        let app = self.clone();
        glib::MainContext::default().spawn_local(async move {
            let first = gio::spawn_blocking(move || {
                let mut line = String::new();
                let out = child.stdout.take().expect("piped output");
                let read = BufReader::new(out).read_line(&mut line);
                let answer = serde_json::from_str::<Value>(&line).ok();
                if read.is_err() || answer.is_none() {
                    let mut text = String::new();
                    if let Some(mut err) = child.stderr.take() {
                        let _ = err.read_to_string(&mut text);
                    }
                    let _ = child.wait();
                    return Err(reason(&text));
                }
                Ok((answer.unwrap_or_default(), child))
            })
            .await;
            let (answer, mut child) = match first {
                Ok(Ok(found)) => found,
                Ok(Err(why)) => {
                    if app.state.borrow().round != round {
                        return;
                    }
                    // The usual port is taken: any free one will do.
                    if port != "0" {
                        return app.start(round, "0");
                    }
                    return app.fail(&why);
                }
                Err(_) => return,
            };
            if app.state.borrow().round != round {
                let _ = child.kill();
                let _ = child.wait();
                return;
            }
            let url = answer["url"].as_str().unwrap_or_default().to_owned();
            {
                let mut state = app.state.borrow_mut();
                state.base = url.clone();
                state.signed = Some(Instant::now());
                state.active = answer["profile"].as_str().unwrap_or_default().to_owned();
                state.local = answer["local"] == true;
                state.place = origin(&url)
                    .split("//")
                    .last()
                    .unwrap_or_default()
                    .to_owned();
                if state.local {
                    state.server = Some(child);
                } else {
                    // A team profile only needed the code: the server is remote.
                    std::thread::spawn(move || child.wait());
                }
            }
            app.web.load_uri(&format!(
                "{url}#code={}",
                answer["code"].as_str().unwrap_or_default()
            ));
        });
    }

    /// A fresh single-use code from this device: for the browser, or for the
    /// window when its eight-hour session ends.
    fn sign_in(self: &Rc<Self>, browser: bool) {
        let base = self.state.borrow().base.clone();
        if base.is_empty() {
            return;
        }
        if !browser {
            let recent = |at: Instant| at.elapsed() < Duration::from_secs(15);
            if self.state.borrow().signed.is_some_and(recent) {
                return;
            }
            self.state.borrow_mut().signed = Some(Instant::now());
        }
        let app = self.clone();
        let mut args = vec!["web-code".to_owned(), "--json".to_owned()];
        args.extend(self.selection());
        glib::MainContext::default().spawn_local(async move {
            let asked = gio::spawn_blocking(move || {
                ask(&args.iter().map(String::as_str).collect::<Vec<_>>())
            })
            .await;
            let Ok(Ok(answer)) = asked else { return };
            let Some(code) = answer["code"].as_str() else {
                return;
            };
            if app.state.borrow().base != base || !code.chars().all(|c| c.is_ascii_alphanumeric()) {
                return;
            }
            if browser {
                let link = format!("{base}#code={code}");
                let _ = gio::AppInfo::launch_default_for_uri(&link, gio::AppLaunchContext::NONE);
            } else if !app.own() {
                // The page reads the code when it loads, so a new hash alone is not enough.
                app.web.run_javascript_in_world(
                    &format!("location.hash = 'code={code}'; location.reload();"),
                    WORLD,
                    gio::Cancellable::NONE,
                    |_| {},
                );
            }
        });
    }

    /// The profiles of this device, for the choice the window offers.
    fn list(self: &Rc<Self>) {
        let app = self.clone();
        glib::MainContext::default().spawn_local(async move {
            let Ok(Ok(found)) = gio::spawn_blocking(|| ask(&["profiles", "--json"])).await else {
                return;
            };
            let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
            app.state.borrow_mut().profiles = found
                .as_array()
                .into_iter()
                .flatten()
                .map(|p| (text(&p["name"]), text(&p["url"]), p["active"] == true))
                .collect();
            app.push();
        });
    }
    fn choose(self: &Rc<Self>) {
        if self.demo {
            return;
        }
        self.show("profiles");
        self.list();
    }

    /// Compare this build with the newest release. Nothing installs here.
    fn look(self: &Rc<Self>, asked: bool) {
        if self.demo || (!asked && !self.state.borrow().hourly) {
            return;
        }
        let app = self.clone();
        glib::MainContext::default().spawn_local(async move {
            let Ok(found) = gio::spawn_blocking(|| ask(&["update", "--json"])).await else {
                return;
            };
            {
                let mut state = app.state.borrow_mut();
                // A check that fails keeps what the last good one found.
                let mut next = match found {
                    Ok(release) => release,
                    Err(why) => {
                        let mut last = state.update.take();
                        if !last.is_object() {
                            last = json!({"current": VERSION, "available": false});
                        }
                        last["error"] = json!(why);
                        last
                    }
                };
                next["checkedAt"] = json!(now());
                state.update = next;
                state.checks += 1;
            }
            app.push();
        });
    }
    /// The command line runs the same install command as the README, then
    /// this window starts again on the new build.
    fn install(self: &Rc<Self>) {
        if self.demo || self.state.borrow().installing {
            return;
        }
        {
            let mut state = self.state.borrow_mut();
            state.installing = true;
            state.failed.clear();
        }
        self.push();
        let log = data().join("update.log");
        let app = self.clone();
        glib::MainContext::default().spawn_local(async move {
            let file = log.clone();
            let done = gio::spawn_blocking(move || {
                let _ = std::fs::create_dir_all(data());
                let out = std::fs::File::create(&file)?;
                cli()
                    .args(["update", "--apply"])
                    .stdout(out.try_clone()?)
                    .stderr(out)
                    .status()
            })
            .await;
            let failed = if matches!(done, Ok(Ok(status)) if status.success()) {
                app.stop();
                let error = Command::new(installed()).arg("--updated").exec();
                format!(
                    "{} · {error}",
                    t(
                        "The update is installed. Close this window and open Claude Relais again",
                        "La mise à jour est installée. Fermez cette fenêtre et rouvrez Claude Relais"
                    )
                )
            } else {
                let said = std::fs::read_to_string(&log).unwrap_or_default();
                format!("{} · {}", reason(&said), log.display())
            };
            {
                let mut state = app.state.borrow_mut();
                state.installing = false;
                state.failed = failed;
            }
            app.push();
        });
    }
}

/// One value of a desktop entry's Exec key: quoted for the launcher, then
/// escaped as a desktop-file string.
fn exec_value(path: &str) -> String {
    let mut quoted = String::from("\"");
    for c in path.chars() {
        if matches!(c, '"' | '`' | '$' | '\\') {
            quoted.push('\\');
        }
        quoted.push(c);
    }
    quoted.push('"');
    quoted.replace('\\', "\\\\").replace('%', "%%")
}
fn shared() -> [PathBuf; 3] {
    let base = folder("XDG_DATA_HOME", ".local/share");
    [
        base.join("applications/claude-relais.desktop"),
        base.join("icons/hicolor/256x256/apps/claude-relais.png"),
        base.join("icons/hicolor/scalable/apps/claude-relais.svg"),
    ]
}
/// Put the window in the applications menu, for this user only.
fn register(link: Option<&String>) -> std::io::Result<()> {
    let link = link.map_or_else(installed, PathBuf::from);
    let entry = format!(
        "[Desktop Entry]\nType=Application\nName=Claude Relais\n\
         Comment=Tickets and questions from your Claude Code sessions\n\
         Comment[fr]=Les tickets et les questions de vos sessions Claude Code\n\
         Exec={}\nIcon=claude-relais\nTerminal=false\nCategories=Development;\n\
         StartupNotify=true\nStartupWMClass=claude-relais\n",
        exec_value(&link.to_string_lossy())
    );
    let [desktop, png, svg] = shared();
    for (path, bytes) in [(desktop, entry.as_bytes()), (png, ICON), (svg, ICON_SVG)] {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, bytes)?;
    }
    Ok(())
}

fn main() {
    // The window keeps a session cookie and a log: both stay private.
    unsafe {
        libc::umask(0o077);
    }
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("--version") => return println!("claude-relais-app {VERSION}"),
        Some("--register") => {
            if let Err(e) = register(args.get(1)) {
                eprintln!("Relais · {e}");
                std::process::exit(1)
            }
            return;
        }
        Some("--unregister") => {
            for path in shared() {
                let _ = std::fs::remove_file(path);
            }
            return;
        }
        Some("--demo" | "--updated") | None => {}
        Some(_) => {
            eprintln!(
                "Usage · claude-relais-app [--demo | --version | --register [LINK] | --unregister]"
            );
            std::process::exit(2)
        }
    }
    let demo = args.first().is_some_and(|a| a == "--demo");
    if args.first().is_some_and(|a| a == "--updated") {
        // Started over the old image: let the session bus forget its name first.
        std::thread::sleep(Duration::from_millis(400));
    }
    glib::set_prgname(Some(NAME));
    glib::set_application_name("Claude Relais");
    // The demo runs beside the real window instead of raising it.
    let application = gtk::Application::new(
        Some(if demo {
            "io.github.moukrea.ClaudeRelais.Demo"
        } else {
            "io.github.moukrea.ClaudeRelais"
        }),
        if demo {
            gio::ApplicationFlags::NON_UNIQUE
        } else {
            gio::ApplicationFlags::empty()
        },
    );
    application.connect_startup(|_| gdk::set_program_class(NAME));
    application.connect_activate(move |application| match application.active_window() {
        Some(window) => window.present(),
        None => App::open(application, demo),
    });
    application.run_with_args::<&str>(&[]);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn addresses_and_launcher_values() {
        assert_eq!(
            origin("http://127.0.0.1:8789/?space=a"),
            "http://127.0.0.1:8789"
        );
        assert_eq!(origin("https://relais.example"), "https://relais.example");
        assert_eq!(
            exec_value("/home/new account/bin/app"),
            "\"/home/new account/bin/app\""
        );
        assert_eq!(exec_value("/a$b/100%"), "\"/a\\\\$b/100%%\"");
        assert_eq!(
            reason("warning\nRelais · Run login for this profile\n\n"),
            "Run login for this profile"
        );
    }
}
