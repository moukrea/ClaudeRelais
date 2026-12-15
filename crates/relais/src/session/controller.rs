//! All work arrives through hook frames, transcript notifications or a
//! cancellation signal. No terminal scraping and no synthetic keystrokes.
use super::{meter::Meter, terminals, Run};
use crate::{
    common::*,
    ipc::{self, Socket},
};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};

enum Event {
    Open(Result<()>),
    Host(Socket, V),
    Exit,
    Hook(Socket, V),
    Transcript,
    Cancel,
}
fn missing() -> &'static str {
    tr("Missing Claude Code cost. Check the session before resuming.")
}
fn interrupted() -> &'static str {
    tr("Session interrupted or timed out.")
}
fn cost_limit() -> &'static str {
    tr("Session budget exhausted")
}
fn turns() -> &'static str {
    l(
        "Request limit reached.",
        "Nombre maximal de requêtes atteint.",
    )
}
fn quota() -> &'static str {
    tr("Claude quota exhausted. Resume once it resets. ")
}
fn after(ms: u64) -> Instant {
    Instant::now() + Duration::from_millis(ms)
}
struct Controller<'a> {
    run: &'a Run,
    folder: &'a Path,
    terminal: V,
    host: Option<Socket>,
    tx: Sender<Event>,
    meter: Meter,
    session: String,
    submits: usize,
    completions: usize,
    prompt: String,
    answer: String,
    failure: String,
    opening: Option<Instant>,
    onboarding: Option<Instant>,
    settle: Option<Instant>,
    deadline: Instant,
}
impl Controller<'_> {
    fn attention(&mut self, action: &str) {
        if self.terminal["permission"] == action {
            return;
        }
        self.terminal["permission"] = json!(action);
        let _ = terminals::track(&self.run.state, &self.terminal, self.folder);
        let t = self.terminal.clone();
        std::thread::spawn(move || terminals::attention(t));
    }
    fn clear(&mut self) {
        if self.terminal.has("permission") {
            self.terminal.without(&["permission"]);
            let _ = terminals::track(&self.run.state, &self.terminal, self.folder);
        }
    }
    fn attach(&mut self, mut socket: Socket, data: &V, start: &V) -> Result<()> {
        if self.host.is_some() {
            ipc::close(&socket);
            return Ok(());
        }
        if self.terminal["backend"] == "jaunt"
            && re!("^[a-zA-Z0-9_-]{1,128}$").is_match(data.s("jaunt"))
        {
            self.terminal["jaunt"] = data["jaunt"].clone()
        }
        terminals::track(&self.run.state, &self.terminal, self.folder)?;
        socket.set_write_timeout(Some(Duration::from_secs(8)))?;
        ipc::send(&mut socket, start)?;
        self.host = Some(socket);
        self.opening = None;
        self.onboarding = Some(after(12000));
        Ok(())
    }
    fn hook(&mut self, data: V) -> Option<V> {
        if self.host.is_none() || uuid(data.s("session")).is_err() {
            return None;
        }
        if self.run.fork && self.submits == 0 && self.session == self.run.session {
            self.session = data.s("session").to_owned()
        }
        if data.s("session") != self.session {
            return None;
        }
        let tx = self.tx.clone();
        self.meter
            .follow(data.s("transcript"), &self.session, move || {
                let _ = tx.send(Event::Transcript);
            });
        self.meter.flush();
        let kind = data.s("type");
        let count = self.meter.requests() as i64;
        // Claude can invoke PreToolUse before flushing the assistant row.
        // A new tool in that gap already belongs to one extra request.
        let pending = kind == "PreToolUse" && !self.meter.saw(data.s("toolId"));
        let over_turns = count + i64::from(pending) >= self.run.turns;
        let over_cost = self.meter.delta().unwrap_or(0.) >= self.run.budget;
        if count > self.run.turns
            || ((over_turns || over_cost) && matches!(kind, "UserPromptSubmit" | "PreToolUse"))
        {
            self.failure = if over_turns { turns() } else { cost_limit() }.into();
            return Some(json!({"stop":true,"text":self.failure}));
        }
        match kind {
            "Status" => {
                let known = self.meter.cost(&data["usd"], !data.s("prompt").is_empty());
                if known
                    && !data.s("prompt").is_empty()
                    && (self.prompt.is_empty() || self.prompt == data.s("prompt"))
                    && self.submits > 0
                {
                    self.meter.receipt = Some(self.meter.requests())
                }
                let spent = self.meter.delta();
                if spent.is_some_and(|x| x > self.run.budget) {
                    self.failure = cost_limit().into()
                } else if !self.answer.is_empty() && self.meter.priced() {
                    self.settle = Some(after(240))
                }
                let cost = spent.map_or_else(|| "…".into(), |x| format!("{x:.4}"));
                return Some(
                    json!({"text":format!("Relais · {} · {count}/{} · {cost} / {:.2} $",self.terminal.s("title"),self.run.turns,self.run.budget)}),
                );
            }
            "UserPromptSubmit" => {
                self.onboarding = None;
                self.clear();
                self.settle = None;
                self.answer.clear();
                self.meter.receipt = None;
                self.prompt = data.s("prompt").to_owned();
                self.submits += 1;
                // Human follow-ups are ordinary messages. Never reinject the
                // original ticket into subsequent turns.
                return Some(json!({"text":if self.submits==1{self.run.prompt.as_str()}else{""}}));
            }
            "PreToolUse" => {
                self.meter.receipt = None;
                self.clear()
            }
            "PostToolUse" | "PostToolUseFailure" => self.clear(),
            "SessionStart" => {
                self.clear();
                if let Some(mcp) = &self.run.rpc {
                    mcp.wait_ready(Duration::from_secs(2));
                }
            }
            "PermissionRequest" => {
                let tool = data
                    .s("tool")
                    .chars()
                    .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_'))
                    .take(90)
                    .collect::<String>();
                self.attention(if tool.is_empty() {
                    "Claude Code"
                } else {
                    &tool
                });
                // Empty hook output leaves the native choice with the user.
            }
            "Notification" => match data.s("notification") {
                "permission_prompt" if !self.terminal.has("permission") => {
                    self.attention(terminals::role_title(self.run.role))
                }
                "idle_prompt" if self.answer.is_empty() => {
                    self.attention(l("Waiting for input", "Session en attente"))
                }
                _ => {}
            },
            "StopFailure" => {
                self.failure = if re!("rate_limit|quota|limit_reached").is_match(data.s("error")) {
                    quota()
                } else {
                    interrupted()
                }
                .into()
            }
            "Stop" => {
                self.clear();
                self.completions += 1;
                // When a person queues a message mid-generation, Claude uses
                // the current prompt ID at submission and assigns a fresh ID
                // only when the new turn starts. Wait for its own Stop.
                if self.completions < self.submits {
                    return Some(json!({}));
                }
                if !data.s("prompt").is_empty() && self.prompt != data.s("prompt") {
                    self.prompt = data.s("prompt").into();
                    self.meter.receipt = None;
                }
                let answer = data.s("answer");
                if self.submits == 0 || answer.trim().is_empty() || answer.len() > 4000000 {
                    self.failure = tr(
                        "Unstructured response. Inspect the local session and resume the ticket.",
                    )
                    .into()
                } else {
                    self.answer = answer.into();
                    // The TUI emits its final price asynchronously. An earlier
                    // tool's receipt cannot settle a later request.
                    self.settle = Some(after(if self.meter.priced() { 1150 } else { 4000 }))
                }
            }
            _ => {}
        }
        Some(json!({}))
    }
    fn wait(&mut self, rx: &Receiver<Event>, start: &V) -> Result<()> {
        while self.failure.is_empty() {
            let now = Instant::now();
            if now >= self.deadline || self.run.stop.stopped() {
                self.failure = interrupted().into();
                break;
            }
            if self.opening.is_some_and(|t| t <= now) {
                self.failure = l(
                    "The terminal did not connect.",
                    "Le terminal ne s’est pas connecté.",
                )
                .into();
                break;
            }
            if self.onboarding.is_some_and(|t| t <= now) {
                self.onboarding = None;
                if !self.terminal.has("permission") {
                    self.attention(l("Claude Code startup", "Ouverture de Claude Code"))
                }
            }
            if self.settle.is_some_and(|t| t <= now) {
                break;
            }
            let next = [self.opening, self.onboarding, self.settle]
                .into_iter()
                .flatten()
                .fold(self.deadline, Instant::min);
            match rx.recv_timeout(next.saturating_duration_since(Instant::now())) {
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) | Ok(Event::Cancel) => {
                    self.failure = interrupted().into()
                }
                Ok(Event::Exit) => {
                    self.failure = interrupted().into();
                    self.host = None
                }
                Ok(Event::Host(socket, hello)) => self.attach(socket, &hello, start)?,
                Ok(Event::Open(result)) if self.host.is_none() => {
                    result?;
                    self.opening = Some(after(18000))
                }
                Ok(Event::Open(_)) => {}
                Ok(Event::Hook(mut socket, data)) => {
                    if let Some(reply) = self.hook(data) {
                        let _ = ipc::send(&mut socket, &reply);
                    }
                }
                Ok(Event::Transcript) => {
                    self.meter.flush();
                    if self.meter.requests() as i64 > self.run.turns {
                        self.failure = turns().into()
                    }
                }
            }
        }
        Ok(())
    }
    fn finish(&mut self, rx: &Receiver<Event>) -> V {
        self.clear();
        // A stopped tool can still have a billable first turn. Collect the
        // outstanding local receipt before shutting down the controller.
        if self.failure == turns() && self.host.is_some() {
            let until = after(1000);
            while Instant::now() < until && !self.meter.priced() {
                match rx.recv_timeout(until.saturating_duration_since(Instant::now())) {
                    Ok(Event::Hook(mut sock, data)) if data["type"] == "Status" => {
                        if let Some(reply) = self.hook(data) {
                            let _ = ipc::send(&mut sock, &reply);
                        }
                    }
                    Ok(Event::Hook(mut sock, _)) => {
                        let _ = ipc::send(&mut sock, &json!({"stop":true,"text":turns()}));
                    }
                    Ok(Event::Transcript) => self.meter.flush(),
                    Ok(Event::Exit) => {
                        self.host = None;
                        break;
                    }
                    _ => break,
                }
            }
        }
        if let Some(host) = self.host.as_mut() {
            let _ = ipc::send(host, &json!({"type":"finish"}));
            let expires = after(4700);
            loop {
                match rx.recv_timeout(expires.saturating_duration_since(Instant::now())) {
                    Ok(Event::Exit) => break,
                    Ok(Event::Hook(mut sock, _)) => {
                        let _ = ipc::send(&mut sock, &json!({}));
                    }
                    Ok(_) => {}
                    Err(_) => {
                        if self.failure.is_empty() {
                            self.failure = interrupted().into()
                        }
                        break;
                    }
                }
            }
        }
        terminals::finish(&self.run.state, &self.terminal, self.host.is_some());
        self.meter.flush();
        let mut usage = self.meter.usage();
        usage["seconds"] = json!((now() - self.meter.since) as f64 / 1000.);
        usage["usd"] = json!(self.meter.delta().unwrap_or(0.));
        let limited = self.failure == quota() && self.meter.requests() == 0;
        let partial = !limited && !self.meter.priced();
        if partial && self.failure.is_empty() {
            self.failure = missing().into()
        }
        json!({"response":self.answer,"session":self.session,"usage":usage,"error":(!self.failure.is_empty()).then_some(&self.failure),"partial":partial.then_some(true)}).compact()
    }
}
pub(super) fn execute(run: &Run, mut start: V) -> Result<V> {
    let dir = ipc::temp("cr-run-")?;
    let folder = dir.path();
    let terminal = terminals::identity(run, folder)?;
    let channel = folder.join("control");
    start["env"]["RELAIS_TTY"] = json!(channel);
    let (tx, rx) = mpsc::channel();
    let sender = tx.clone();
    let owned = std::sync::atomic::AtomicBool::new(false);
    let _server = ipc::Server::bind(&channel, move |mut sock| {
        let data = ipc::receive(&sock, 10)?;
        if data["type"] == "host" {
            check!(!owned.swap(true, std::sync::atomic::Ordering::SeqCst), 409);
            sock.set_read_timeout(None)?;
            let _ = sender.send(Event::Host(sock.try_clone()?, data));
            let _ = sock.read(&mut [0u8]);
            let _ = sender.send(Event::Exit);
        } else {
            let _ = sender.send(Event::Hook(sock, data));
        }
        Ok(())
    })?;
    let events = tx.clone();
    run.stop.on_stop(move || {
        let _ = events.send(Event::Cancel);
    });
    let mut runner = Controller {
        run,
        folder,
        terminal,
        host: None,
        tx: tx.clone(),
        session: run.session.clone(),
        meter: Meter::new(now(), run.resume && !run.fork),
        submits: 0,
        completions: 0,
        prompt: String::new(),
        answer: String::new(),
        failure: String::new(),
        opening: Some(after(205000)),
        onboarding: None,
        settle: None,
        deadline: after(
            run.timeout
                .unwrap_or_else(|| (run.r.i("timeoutSeconds") as u64 * 3000).max(300000)),
        ),
    };
    if !run.stop.stopped() {
        terminals::track(&run.state, &runner.terminal, folder)?;
        let (t, folder, cwd, portal) = (
            runner.terminal.clone(),
            folder.to_owned(),
            run.cwd.clone(),
            run.portal.clone(),
        );
        std::thread::spawn(move || {
            let _ = tx.send(Event::Open(terminals::open(&t, &folder, &cwd, &portal)));
        });
    }
    if let Err(e) = runner.wait(&rx, &start) {
        runner.failure = local_error(&e.to_string())
    }
    // No supervisor received the request. This is a startup error. Recording
    // an unpriced model call here would block the very first retry.
    let never_started = runner.opening.is_some();
    let outcome = runner.finish(&rx);
    if never_started {
        bail!("{}", outcome.s("error"))
    }
    Ok(outcome)
}
