//! All work arrives through hook frames, transcript notifications or a
//! cancellation signal. No terminal scraping and no synthetic keystrokes.
use super::{meter::Meter, tabs, terminals, Run};
use crate::{
    common::*,
    halt,
    ipc::{self, Socket},
};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;

enum Event {
    /// The terminal is open, or what it was expected to be is not.
    Open(Result<V>),
    Host(Socket, V),
    Exit,
    Hook(Socket, V),
    Transcript,
    /// A tool of the launcher that the session called has answered.
    Idle,
    Cancel,
}
/// How long the launcher waits for a turn that should follow the last one.
/// Each wait has an end: a session is never left running without a signal.
const NEXT_TURN: u64 = 30_000;
/// The status line gives the cost of a request after its answer, later still on
/// a busy machine.
const COST: u64 = 4_000;
/// The host asks Claude Code to end, then kills it after three seconds.
const CLOSE: u64 = 8_000;
const BACKGROUND: u64 = 600_000;
/// Turns opened in one session only to keep its cache while a command runs.
/// Together they cover half an hour, the time given to a session that cannot be
/// asked again for its result: a whole suite may be what it waits for.
const WAITS: usize = 8;
/// Said when one request is left to a role that reads and answers.
const LAST_REQUEST: &str = "This session has one request left, so no more tools. Answer now with the JSON object your instructions ask for, from what you have already read. Say in it what you could not check.";
/// A session may work for hours. Without a sign from it for that long, it hangs.
const QUIET: u64 = 1_800_000;
/// How long a session that nobody watches waits at its opening. Claude Code
/// gives no sign while it asks something there, such as whether a repository is
/// trusted, and only a person may answer.
const ANSWER: u64 = 300_000;
fn patience() -> u64 {
    envvar("RELAIS_TEST_ANSWER_MS").parse().unwrap_or(ANSWER)
}
/// No session outlives this, whatever it does.
const LONGEST: u64 = 12 * 3_600_000;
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
/// When a session has quota again, as the status line tells it: once every
/// window at its limit has opened. Its figures may be one request late. With
/// none at its limit, the first to open of those nearly there is worth a try.
fn reset(limits: &V) -> Option<i64> {
    let windows: Vec<(f64, i64)> = ["five_hour", "seven_day", "spend_limit"]
        .iter()
        .map(|k| &limits[*k])
        .filter(|w| w.n("resets_at") > 0.)
        .map(|w| (w.n("used_percentage"), (w.n("resets_at") * 1000.) as i64))
        .collect();
    let opens = |used: f64| windows.iter().filter(move |w| w.0 >= used).map(|w| w.1);
    opens(100.).max().or_else(|| opens(95.).min())
}
/// A turn that only says it waits takes nothing back from the message before it.
fn idle(answer: &str) -> bool {
    re!(r"(?i)^\W*(?:waiting|en attente)\W*$").is_match(answer)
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
    /// The turns opened from the queue when the current one ended. Empty while
    /// the session works.
    ended: Option<usize>,
    /// Tasks the session left running in the background when its turn ended.
    tasks: usize,
    prompt: String,
    answer: String,
    /// The last message that says more than that the session waits.
    said: String,
    failure: String,
    opening: Option<Instant>,
    onboarding: Option<Instant>,
    /// When it is closed, watched by nobody and still not started.
    unanswered: Option<Instant>,
    settle: Option<Instant>,
    /// The end of the wait for a next turn.
    hold: Option<Instant>,
    /// The end of the wait for background work. The turns opened meanwhile to
    /// keep the cache do not extend it. Once the session works, the next wait
    /// has its own.
    patience: Option<Instant>,
    /// A hook of the session that waits to be told to wake it, and when.
    sleeper: Option<(Socket, Instant)>,
    /// Turns opened only for that.
    waits: usize,
    deadline: Instant,
    /// How long it may stay without a sign, when only that bounds it.
    quiet: Option<Duration>,
    /// Its last sign: a hook or a line of its transcript. The status line
    /// repeats by itself and tells nothing.
    sign: Instant,
    /// About when it sent its last request, for the age of its cache.
    last: i64,
    /// It gave no sign, and no person had been asked for anything.
    hung: bool,
    /// No quota left, or no answer from Claude: another session would fail too.
    outage: bool,
    /// When the quota comes back, if it is known.
    reset: Option<i64>,
}
impl Controller<'_> {
    /// When a session that gives no sign is given up. The end of a turn and a
    /// tool of the launcher have limits of their own.
    fn silence(&self) -> Option<Instant> {
        let own = self.hold.is_some() || self.settle.is_some();
        self.quiet.filter(|_| !own).map(|quiet| self.sign + quiet)
    }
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
    /// A turn begins: the previous message was not the last one.
    fn resumed(&mut self) {
        self.ended = None;
        self.tasks = 0;
        self.settle = None;
        self.hold = None;
        self.answer.clear();
        self.meter.receipt = None;
        self.wake(false);
    }
    /// A session that waits for a command sends nothing, and its cache expires
    /// after five minutes. A short turn before that keeps it, for far less than
    /// writing the whole conversation again.
    fn wake(&mut self, due: bool) {
        if let Some((mut socket, _)) = self.sleeper.take() {
            let waits = due
                && self.waits < WAITS
                && self.ended.is_some()
                && self.tasks > 0
                && self.settle.is_none();
            if ipc::send(&mut socket, &json!({"wake":waits})).is_ok() && waits {
                self.waits += 1
            }
        }
    }
    /// The turn is over. Its last message is the answer, unless another turn
    /// is due: a message waits in the queue, or the session ended on a word
    /// without its result because a check or a command still runs.
    fn conclude(&mut self) {
        let Some(turn) = self.ended else { return };
        if self.meter.started() > turn {
            self.resumed();
            return;
        }
        let said = !self.answer.trim().is_empty()
            && if self.run.plain {
                // Only a question has a form that tells it from a pause.
                self.tasks == 0 || crate::handover::heard(&self.answer).has("question")
            } else {
                self.run.role == "consult" || super::parse_answer(&self.answer).is_ok()
            };
        if self.meter.queued() > 0 {
            self.settle = None;
            self.hold.get_or_insert_with(|| after(NEXT_TURN));
        } else if !said && self.run.rpc.as_ref().is_some_and(|m| m.busy()) {
            // The end of the call is an event, and the session has a deadline.
            self.settle = None;
            self.hold = None
        } else if !said && self.tasks > 0 {
            self.settle = None;
            let kept = self.run.plain || self.run.keeps_warm();
            let end = *self.patience.get_or_insert_with(|| {
                after(if kept {
                    WAITS as u64 * super::warm()
                } else {
                    BACKGROUND
                })
            });
            self.hold.get_or_insert(end);
        } else if self.hold.is_none() && self.settle.is_none() {
            // The TUI emits its final price asynchronously. An earlier
            // tool's receipt cannot settle a later request.
            self.settle = Some(after(if self.meter.priced() { 1150 } else { COST }))
        }
    }
    fn read(&mut self) {
        let seen = self.meter.requests();
        self.meter.flush();
        // The last request of the turn is read after its end: its cost is due.
        if self.settle.is_some() && self.meter.requests() > seen && !self.meter.priced() {
            self.settle = Some(after(COST))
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
        self.unanswered = self.run.alone.then(|| after(patience()));
        Ok(())
    }
    /// Jaunt has given it a tab, where tmux was expected.
    fn moved(&mut self, tab: &V) -> Result<()> {
        self.terminal.merge(tab.clone());
        terminals::track(&self.run.state, &self.terminal, self.folder)
    }
    /// Whether Claude Code let this session start: what it asks, it would ask the
    /// next ones of the project too.
    fn opens(&self, starts: bool) {
        let (c, step) = (&self.run.state, halt::Step::Opening);
        let Some(project) = &self.run.project else {
            return;
        };
        let _ = if starts {
            halt::over(c, project, step)
        } else {
            // Those opened side by side meet the same question.
            let began = now() - patience() as i64;
            halt::note(c, project, step, tr(super::UNANSWERED), began)
        };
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
        // It has started. What follows may take its time, such as a hook of the
        // project.
        self.unanswered = None;
        let tx = self.tx.clone();
        self.meter
            .follow(data.s("transcript"), &self.session, move || {
                let _ = tx.send(Event::Transcript);
            });
        self.read();
        let kind = data.s("type");
        let count = self.meter.requests() as i64;
        // Claude can invoke PreToolUse before flushing the assistant row.
        // A new tool in that gap already belongs to one extra request.
        // The tools of a subagent are not requests of this conversation.
        let own = data.s("agent").is_empty();
        let pending = kind == "PreToolUse" && own && !self.meter.saw(data.s("toolId"));
        let over_turns = count + i64::from(pending) >= self.run.turns;
        let over_cost = self.meter.delta().unwrap_or(0.) >= self.run.budget;
        if count > self.run.turns
            || ((over_turns || over_cost) && matches!(kind, "UserPromptSubmit" | "PreToolUse"))
        {
            self.failure = if over_turns { turns() } else { cost_limit() }.into();
            return Some(json!({"stop":true,"text":self.failure}));
        }
        // A session that only reads owes an answer, whatever it has read. One
        // request before the limit, it is asked for it instead of being cut.
        if kind == "PreToolUse"
            && own
            && self.run.turns > 2
            && matches!(self.run.role, "review" | "plan" | "consult")
            && count + i64::from(pending) == self.run.turns - 1
        {
            self.resumed();
            self.clear();
            return Some(json!({"deny":LAST_REQUEST}));
        }
        match kind {
            "Status" => {
                if data["limits"].is_object() {
                    self.reset = reset(&data["limits"])
                }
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
                } else if self.settle.is_some() && self.meter.priced() {
                    self.settle = Some(after(240))
                }
                let cost = spent.map_or_else(|| "…".into(), |x| format!("{x:.4}"));
                return Some(
                    json!({"text":format!("Relais · {} · {count}/{} · {cost} / {:.2} $",self.terminal.s("title"),self.run.turns,self.run.budget)}),
                );
            }
            "UserPromptSubmit" => {
                self.onboarding = None;
                if self.submits == 0 {
                    self.opens(true)
                }
                self.clear();
                self.resumed();
                self.prompt = data.s("prompt").to_owned();
                self.submits += 1;
                // Human follow-ups are ordinary messages. Never reinject the
                // original ticket into subsequent turns.
                return Some(json!({"text":if self.submits==1{self.run.prompt.as_str()}else{""}}));
            }
            "PreToolUse" => {
                // A background subagent may still work once the turn is over.
                if own {
                    self.resumed();
                    self.patience = None
                }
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
                // These say something of this request, not of the next ones.
                self.outage = !matches!(
                    data.s("error"),
                    "invalid_request" | "model_not_found" | "max_output_tokens"
                );
                self.failure = if re!("rate_limit|quota|limit_reached").is_match(data.s("error")) {
                    quota()
                } else {
                    interrupted()
                }
                .into()
            }
            "Stop" => {
                self.clear();
                if !data.s("prompt").is_empty() && self.prompt != data.s("prompt") {
                    self.prompt = data.s("prompt").into();
                    self.meter.receipt = None;
                }
                let answer = data.s("answer");
                self.settle = None;
                self.hold = None;
                self.ended = Some(self.meter.started());
                self.tasks = data.i("tasks").max(0) as usize;
                self.answer = if answer.len() > 4000000 { "" } else { answer }.into();
                if !idle(&self.answer) {
                    self.said = self.answer.clone();
                    self.patience = None
                }
                // Prompts are not counted against Stops: a message slipped into
                // a turn is announced as a prompt and never gets its own.
                self.conclude();
                if self.submits == 0 || self.settle.is_some() && self.answer.trim().is_empty() {
                    self.failure = tr(
                        "Unstructured response. Inspect the local session and resume the ticket.",
                    )
                    .into()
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
            if self.silence().is_some_and(|t| t <= now) {
                if self.run.rpc.as_ref().is_some_and(|m| m.busy()) {
                    self.sign = now;
                    continue;
                }
                self.hung = !self.terminal.has("permission");
                self.failure = l(
                    "The session gave no sign for too long.",
                    "La session n’a plus donné signe de vie.",
                )
                .into();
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
            if self.unanswered.is_some_and(|t| t <= now) {
                self.failure = tr(super::UNANSWERED).into();
                self.opens(false);
                break;
            }
            if self.onboarding.is_some_and(|t| t <= now) {
                self.onboarding = None;
                if !self.terminal.has("permission") {
                    self.attention(l("Claude Code startup", "Ouverture de Claude Code"))
                }
            }
            if self.sleeper.as_ref().is_some_and(|(_, t)| *t <= now) {
                self.wake(true)
            }
            if [self.settle, self.hold]
                .into_iter()
                .flatten()
                .any(|t| t <= now)
            {
                if self.answer.trim().is_empty() {
                    self.failure = tr(
                        "Unstructured response. Inspect the local session and resume the ticket.",
                    )
                    .into()
                }
                break;
            }
            let sleeper = self.sleeper.as_ref().map(|(_, t)| *t);
            let next = [
                self.opening,
                self.onboarding,
                self.unanswered,
                self.settle,
                self.hold,
                sleeper,
                self.silence(),
            ]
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
                    self.host = None;
                    self.hung = tabs::gone(&self.terminal)
                }
                Ok(Event::Host(socket, hello)) => self.attach(socket, &hello, start)?,
                Ok(Event::Open(result)) => {
                    let waits = self.host.is_none();
                    match result {
                        Ok(more) if more.has("tab") => self.moved(&more)?,
                        Err(e) if waits => return Err(e),
                        _ => {}
                    }
                    if waits {
                        self.opening = Some(after(60000))
                    }
                }
                Ok(Event::Hook(socket, data)) if data["type"] == "Wake" => {
                    if data.s("session") == self.session {
                        self.sleeper = Some((socket, after(super::warm())))
                    }
                }
                Ok(Event::Hook(mut socket, data)) => {
                    if data["type"] != "Status" {
                        self.sign = Instant::now()
                    }
                    if data["type"] == "Stop" {
                        self.last = crate::common::now()
                    }
                    if let Some(reply) = self.hook(data) {
                        let _ = ipc::send(&mut socket, &reply);
                    }
                }
                Ok(Event::Transcript) => {
                    self.sign = Instant::now();
                    self.last = crate::common::now();
                    self.read();
                    if self.meter.requests() as i64 > self.run.turns {
                        self.failure = turns().into()
                    }
                    self.conclude()
                }
                Ok(Event::Idle) => {
                    self.sign = Instant::now();
                    // Claude Code now hands the result over in a new turn.
                    if self.ended.is_some() && self.settle.is_none() {
                        self.hold = Some(after(NEXT_TURN))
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
        let mut attached = self.host.is_some();
        if let Some(host) = self.host.as_mut() {
            let _ = ipc::send(host, &json!({"type":"finish"}));
            let expires = after(CLOSE);
            loop {
                match rx.recv_timeout(expires.saturating_duration_since(Instant::now())) {
                    Ok(Event::Exit) => break,
                    Ok(Event::Hook(mut sock, _)) => {
                        let _ = ipc::send(&mut sock, &json!({}));
                    }
                    Ok(_) => {}
                    // The answer is there and the session was told to end: on a
                    // machine that stalls, closing late takes nothing away from
                    // finished work. Its terminal is closed for it.
                    Err(_) => {
                        attached = false;
                        break;
                    }
                }
            }
        }
        terminals::finish(&self.run.state, &self.terminal, attached);
        self.meter.flush();
        let mut usage = self.meter.usage();
        usage["seconds"] = json!((now() - self.meter.since) as f64 / 1000.);
        let (usd, exact) = self.meter.bill();
        usage["usd"] = json!(usd);
        let limited = self.outage && self.meter.requests() == 0;
        let outage = self.outage.then(|| {
            let reset = self.reset.filter(|_| self.failure == quota());
            reset.unwrap_or(0)
        });
        // A cost that stays unknown is marked, and the work goes on. A session
        // closed before its first message has none.
        let unsent = self.failure == tr(super::UNANSWERED);
        let partial = !limited && !unsent && !exact;
        let answer = if idle(&self.answer) && !self.said.is_empty() {
            &self.said
        } else {
            &self.answer
        };
        json!({"response":answer,"session":self.session,"usage":usage,"waits":(self.waits>0).then_some(self.waits),"error":(!self.failure.is_empty()).then_some(&self.failure),"last":self.last,"hung":self.hung.then_some(true),"outage":outage,"partial":partial.then_some(true)}).compact()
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
    let taken = Arc::new(AtomicBool::new(false));
    let owned = taken.clone();
    let _server = ipc::Server::bind(&channel, move |mut sock| {
        let data = ipc::receive(&sock, 10)?;
        if data["type"] == "host" {
            check!(!owned.swap(true, Ordering::SeqCst), 409);
            sock.set_read_timeout(None)?;
            let _ = sender.send(Event::Host(sock.try_clone()?, data));
            let _ = sock.read(&mut [0u8]);
            let _ = sender.send(Event::Exit);
        } else {
            let _ = sender.send(Event::Hook(sock, data));
        }
        Ok(())
    })?;
    if let Some(mcp) = &run.rpc {
        let events = tx.clone();
        mcp.on_idle(move || {
            let _ = events.send(Event::Idle);
        })
    }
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
        ended: None,
        tasks: 0,
        prompt: String::new(),
        answer: String::new(),
        said: String::new(),
        failure: String::new(),
        opening: Some(after(205000)),
        onboarding: None,
        unanswered: None,
        settle: None,
        hold: None,
        patience: None,
        sleeper: None,
        waits: 0,
        deadline: after(run.timeout.unwrap_or(LONGEST)),
        quiet: run.timeout.is_none().then(|| {
            // A command of the project may take that long without a word.
            let checks = run.r.i("timeoutSeconds") as u64 * 3000;
            let test = envvar("RELAIS_TEST_QUIET_MS").parse().ok();
            Duration::from_millis(test.unwrap_or(QUIET.max(checks)))
        }),
        sign: Instant::now(),
        last: now(),
        hung: false,
        outage: false,
        reset: None,
    };
    if !run.stop.stopped() {
        terminals::track(&run.state, &runner.terminal, folder)?;
        let (t, label) = (runner.terminal.clone(), terminals::label(run));
        let (folder, cwd) = (folder.to_owned(), run.cwd.clone());
        let portal = run.portal.clone();
        std::thread::spawn(move || {
            let places = (&*folder, &*cwd, &*portal);
            let _ = tx.send(Event::Open(terminals::open(&t, &label, places, &taken)));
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
        let why = outcome.s("error");
        // What a person refuses in Jaunt is not asked for again.
        if runner.terminal["backend"] == "jaunt" {
            bail!("{why}")
        }
        return Err(fault(super::UNOPENED, why));
    }
    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_wait_ends_when_the_windows_used_up_have_opened() {
        let limits = |five: i64, week: i64| {
            json!({
                "five_hour":{"used_percentage":five,"resets_at":10},
                "seven_day":{"used_percentage":week,"resets_at":900}
            })
        };
        for (five, week, opens) in [
            (100, 40, Some(10_000)),
            (100, 99, Some(10_000)),
            (40, 100, Some(900_000)),
            (100, 100, Some(900_000)),
            (96, 98, Some(10_000)),
            (40, 97, Some(900_000)),
            (40, 60, None),
        ] {
            assert_eq!(reset(&limits(five, week)), opens, "{five} {week}")
        }
    }
}
